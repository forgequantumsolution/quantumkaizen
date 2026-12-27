/**
 * LIMS 3.0 — usage decision and batch release.
 *
 *   readiness      what still stands between the batch and a decision
 *   QC decision    Head of QC approves or rejects on the test evidence (signed)
 *   QA release     a different person releases a finished product to a market (signed)
 *
 * Received materials (RM / PM) are closed by the QC decision: approval makes the
 * stock unrestricted. Finished and in-process material needs the QA release too.
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { emitEvent } from '../integration/webhook.dispatch';
import { actorName, assertOtherPerson, commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';

const Sign = { credential: z.string().optional().nullable(), reason: z.string().optional().nullable() };
export const QcDecisionSchema = z.object({ decision: z.enum(['APPROVE', 'REJECT']), remarks: z.string().max(1000).optional().nullable(), ...Sign });
export const ReleaseSchema = z.object({ market: z.string().min(1).max(120), qty_released: z.coerce.number().positive(), unit: z.string().max(40).optional().nullable(), ...Sign });
export const ListSchema = z.object({ status: z.string().optional(), batch_id: z.string().optional() });
export type QcDecisionInput = z.infer<typeof QcDecisionSchema>;
export type ReleaseInput = z.infer<typeof ReleaseSchema>;

export interface ReadinessLine { item: string; reference: string; status: string; ok: boolean }

/** The checks behind a usage decision, one line each. */
export const batchReadiness = async (batchId: string) => {
  const b = await prisma.batch.findFirst({
    where: { id: batchId, isDeleted: false },
    include: {
      product: true,
      retained: { where: { status: { not: 'DESTROYED' } }, select: { code: true } },
      components: { include: { component: { include: { product: true } } } },
      samples: {
        where: { isDeleted: false, status: { not: 'CANCELLED' } },
        include: {
          sampleTests: { where: { status: { not: 'CANCELLED' } }, select: { reviewStatus: true, overallResult: true } },
          oosInvestigations: { select: { code: true, status: true, kind: true } },
          coas: { where: { isDeleted: false }, select: { coaNumber: true, status: true } },
        },
      },
    },
  });
  if (!b) throw NotFound('Batch not found');
  const lines: ReadinessLine[] = [];
  if (!b.samples.length) lines.push({ item: 'QC sample registered', reference: '—', status: 'No sample', ok: false });
  for (const s of b.samples) {
    const t = s.sampleTests;
    const reviewed = t.filter((x) => x.reviewStatus === 'APPROVED').length;
    lines.push({ item: 'All tests reviewed and approved', reference: s.sampleNumber, status: t.length ? `${reviewed} of ${t.length}` : 'No tests', ok: t.length > 0 && reviewed === t.length });
    const failing = t.filter((x) => x.overallResult === 'OOS' || x.overallResult === 'FAIL').length;
    lines.push({ item: 'All results within specification', reference: s.sampleNumber, status: failing ? `${failing} out of specification` : 'Complies', ok: failing === 0 });
    const open = s.oosInvestigations.filter((o) => o.status !== 'CLOSED');
    lines.push({ item: 'No open OOS / OOT investigation', reference: open.map((o) => o.code).join(', ') || s.sampleNumber, status: open.length ? `${open.length} open` : 'None open', ok: open.length === 0 });
    const coa = s.coas.find((c) => c.status === 'ISSUED');
    lines.push({ item: 'Certificate of Analysis issued', reference: coa?.coaNumber ?? s.sampleNumber, status: coa ? 'Issued' : s.coas.some((c) => c.status === 'DRAFT') ? 'Draft' : 'Not generated', ok: !!coa });
  }
  for (const c of b.components) {
    const okStatus = c.component.status === 'QC_APPROVED' || c.component.status === 'RELEASED';
    lines.push({ item: `Component approved — ${c.component.product.name}`, reference: c.component.batchNo, status: c.component.status.replace(/_/g, ' '), ok: okStatus });
  }
  const excursions = await prisma.monitoringResult.findMany({ where: { batchId: b.id, excursionStatus: 'OPEN' }, select: { code: true } });
  if (excursions.length || (await prisma.monitoringResult.count({ where: { batchId: b.id } }))) {
    lines.push({ item: 'No open environmental or water excursion', reference: excursions.map((e) => e.code).join(', ') || b.batchNo, status: excursions.length ? `${excursions.length} open` : 'None open', ok: excursions.length === 0 });
  }
  lines.push({ item: 'Batch within expiry', reference: b.batchNo, status: b.expDate < new Date() ? 'Expired' : 'In date', ok: b.expDate >= new Date() });
  if (b.product.materialType === 'FP') {
    lines.push({ item: 'Retained (control) sample kept', reference: b.retained.map((r) => r.code).join(', ') || b.batchNo, status: b.retained.length ? 'Kept' : 'Not recorded', ok: b.retained.length > 0 });
  }
  return { batch_id: b.id, batch_no: b.batchNo, product_name: b.product.name, material_type: b.product.materialType, status: b.status, lines, ready: lines.every((l) => l.ok) };
};

const INCLUDE = { batch: { include: { product: true } } } as const;
type Row = Prisma.BatchReleaseGetPayload<{ include: typeof INCLUDE }>;
const serialize = async (r: Row) => ({
  id: r.id, cert_no: r.certNo, batch_id: r.batchId, batch_no: r.batch.batchNo, product_name: r.batch.product.name, product_code: r.batch.product.code,
  material_type: r.batch.product.materialType, batch_size: r.batch.size, batch_unit: r.batch.unit, mfg_date: r.batch.mfgDate, exp_date: r.batch.expDate,
  status: r.status, market: r.market, qty_released: r.qtyReleased, unit: r.unit, remarks: r.remarks,
  qc_decision_by: await actorName(r.qcDecisionById), qc_decision_at: r.qcDecisionAt,
  released_by: await actorName(r.releasedById), released_at: r.releasedAt,
  rejected_by: await actorName(r.rejectedById), rejected_at: r.rejectedAt, reject_reason: r.rejectReason,
  created_at: r.createdAt,
});

export const listReleases = async (q: z.infer<typeof ListSchema>) => {
  const rows = await prisma.batchRelease.findMany({ where: { ...(q.status ? { status: q.status } : {}), ...(q.batch_id ? { batchId: q.batch_id } : {}) }, include: INCLUDE, orderBy: { createdAt: 'desc' }, take: 300 });
  return { data: await Promise.all(rows.map(serialize)) };
};

export const getRelease = async (id: string) => {
  const r = await prisma.batchRelease.findUnique({ where: { id }, include: INCLUDE });
  if (!r) throw NotFound('Release record not found');
  return { ...(await serialize(r)), readiness: (await batchReadiness(r.batchId)).lines };
};

/** Head of QC usage decision on the batch. */
export const qcDecision = async (batchId: string, input: QcDecisionInput, userId?: string) => {
  const ready = await batchReadiness(batchId);
  if (!['QUARANTINE', 'UNDER_TEST'].includes(ready.status)) throw refuse('BATCH_ALREADY_DECIDED', `A decision is already recorded for this batch (${ready.status.replace(/_/g, ' ').toLowerCase()}).`);
  const approve = input.decision === 'APPROVE';
  if (approve && !ready.ready) {
    const open = ready.lines.filter((l) => !l.ok);
    throw refuse('BATCH_NOT_READY', `The batch is not ready: ${open.slice(0, 4).map((l) => `${l.item} (${l.status})`).join('; ')}${open.length > 4 ? '…' : ''}.`);
  }
  const reason = input.reason ?? input.remarks;
  const signer = await verifySigner({ credential: input.credential, reason }, userId);
  const incoming = ready.material_type === 'RM' || ready.material_type === 'PM';
  const certNo = await nextNumber(incoming ? 'UD' : 'BRC', { perYear: true });
  const now = new Date();
  const r = await prisma.$transaction(async (tx) => {
    await tx.batch.update({
      where: { id: batchId },
      data: approve
        ? { status: 'QC_APPROVED', stockStatus: incoming ? 'UNRESTRICTED' : 'QUALITY_INSPECTION' }
        : { status: 'REJECTED', stockStatus: 'BLOCKED' },
    });
    return tx.batchRelease.create({
      data: approve
        ? { certNo, batchId, status: 'QC_APPROVED', remarks: input.remarks ?? null, qcDecisionById: signer.userId, qcDecisionAt: now, createdById: signer.userId }
        : { certNo, batchId, status: 'REJECTED', remarks: input.remarks ?? null, rejectedById: signer.userId, rejectedAt: now, rejectReason: reason ?? null, createdById: signer.userId },
      include: INCLUDE,
    });
  });
  await commitSignature({ entityType: 'BatchRelease', entityId: r.id, meaning: approve ? 'Usage decision: approved (Head of QC)' : 'Usage decision: rejected', reason }, signer);
  return serialize(r);
};

/** QA release of a QC-approved batch to a market, by a different person. */
export const releaseBatch = async (id: string, input: ReleaseInput, userId?: string) => {
  const r = await prisma.batchRelease.findUnique({ where: { id }, include: INCLUDE });
  if (!r) throw NotFound('Release record not found');
  if (r.status !== 'QC_APPROVED') throw refuse('RELEASE_NOT_PENDING', `This record is ${r.status.replace(/_/g, ' ').toLowerCase()}; only a QC-approved batch can be released.`);
  const mt = r.batch.product.materialType;
  if (mt === 'RM' || mt === 'PM') throw refuse('RELEASE_NOT_APPLICABLE', 'Received materials are closed by the QC usage decision; there is no market release.');
  assertOtherPerson(userId, [r.qcDecisionById], 'RELEASE_SAME_PERSON', 'QA release must be done by a different person from the one who gave the QC decision.');
  if (r.batch.expDate < new Date()) throw refuse('BATCH_EXPIRED', 'The batch has expired.');
  if (input.qty_released > r.batch.size) throw refuse('QTY_EXCEEDS_BATCH', `Quantity released cannot exceed the batch size (${r.batch.size} ${r.batch.unit}).`);
  const markets = (r.batch.markets ?? r.batch.product.markets ?? '').split(',').map((m) => m.trim().toLowerCase()).filter(Boolean);
  if (markets.length && !markets.includes(input.market.trim().toLowerCase())) throw refuse('MARKET_NOT_ON_BATCH', `${input.market} is not a market of this batch.`);
  const ready = await batchReadiness(r.batchId);
  if (!ready.ready) throw refuse('BATCH_NOT_READY', `The batch is no longer ready: ${ready.lines.filter((l) => !l.ok).slice(0, 4).map((l) => l.item).join('; ')}.`);
  const signer = await verifySigner(input, userId);
  const u = await prisma.$transaction(async (tx) => {
    await tx.batch.update({ where: { id: r.batchId }, data: { status: 'RELEASED', stockStatus: 'UNRESTRICTED' } });
    return tx.batchRelease.update({ where: { id }, data: { status: 'RELEASED', market: input.market.trim(), qtyReleased: input.qty_released, unit: input.unit ?? r.batch.unit, releasedById: signer.userId, releasedAt: new Date() }, include: INCLUDE });
  });
  await commitSignature({ entityType: 'BatchRelease', entityId: id, meaning: 'Batch released (QA)', reason: input.reason }, signer);
  // Outbound webhooks: not awaited, never fails the release.
  void emitEvent('batch.released', {
    release_id: u.id, cert_no: u.certNo, batch_id: u.batchId, batch_no: u.batch.batchNo, product_code: u.batch.product.code, product_name: u.batch.product.name,
    market: u.market, qty_released: u.qtyReleased, unit: u.unit, released_at: u.releasedAt,
  });
  return serialize(u);
};
