/**
 * Supplier scorecards, one per supplier and period.
 *
 * Where the figures come from:
 *   lots received / rejected   counted from LIMS batch records (Batch.supplierId,
 *                              received in the period; rejected = status REJECTED).
 *                              When the supplier has no batch in the period the
 *                              figure is entered by hand.
 *   open / overdue SCARs       counted from this module's SCARs as at the period end.
 *   audit findings             counted from the audits linked to the supplier
 *                              whose planned date falls in the period.
 *   complaints                 entered by hand (no complaint record carries a supplier yet).
 *   on-time delivery           entered by hand (no purchase order or expected-date data exists).
 *
 * `suggest` returns the counted figures; the person saving may overwrite any of
 * them, and `sources` records which were counted and which were typed.
 * The score itself is rules.computeScore.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { computeScore, quarterOf, type ScoreInput, type ScoreWeights } from './supplier-quality.rules';
import { loadConfig, mustSupplier, siteWhere, type Ctx } from './supplier-quality.shared';
import { findingsByAudit } from './supplier-quality.service';
import type { SaveScorecardInput } from './supplier-quality.schema';

const serialize = (c: Prisma.SupplierScorecardGetPayload<object>) => ({
  id: c.id, period_label: c.periodLabel, period_start: c.periodStart, period_end: c.periodEnd,
  lots_received: c.lotsReceived, lots_rejected: c.lotsRejected, complaints: c.complaints, scars_open: c.scarsOpen, scars_overdue: c.scarsOverdue,
  audit_findings_critical: c.auditFindingsCritical, audit_findings_major: c.auditFindingsMajor, audit_findings_minor: c.auditFindingsMinor,
  deliveries_total: c.deliveriesTotal, deliveries_on_time: c.deliveriesOnTime,
  rejection_rate: c.lotsReceived ? Math.round((1000 * (c.lotsRejected ?? 0)) / c.lotsReceived) / 10 : null,
  on_time_rate: c.deliveriesTotal && c.deliveriesOnTime !== null ? Math.round((1000 * c.deliveriesOnTime) / c.deliveriesTotal) / 10 : null,
  sources: (c.sources as Record<string, string> | null) ?? {},
  weights: (c.weights as ScoreWeights | null) ?? null,
  components: (c.components as Record<string, number | null> | null) ?? null,
  score: c.score, grade: c.grade, notes: c.notes, updated_at: c.updatedAt,
});

export const listScorecards = async (supplierId: string) => {
  await mustSupplier(supplierId);
  const [rows, config] = await Promise.all([prisma.supplierScorecard.findMany({ where: { supplierId }, orderBy: { periodStart: 'asc' } }), loadConfig()]);
  return { data: rows.map(serialize), weights: config.scoreWeights, current_period: (() => { const q = quarterOf(new Date()); return { label: q.label, start: q.start, end: q.end }; })() };
};

/** Figures the system can count for a period, with where each came from. Null means "enter by hand". */
export const suggest = async (supplierId: string, from: Date, to: Date, ctx: Ctx) => {
  await mustSupplier(supplierId);
  const now = new Date();
  const asAt = to < now ? to : now;
  const inPeriod = { gte: from, lte: to };
  const [batches, scars, links] = await Promise.all([
    prisma.batch.findMany({ where: { supplierId, isDeleted: false, OR: [{ receivedAt: inPeriod }, { receivedAt: null, createdAt: inPeriod }] }, select: { status: true } }),
    prisma.supplierCorrectiveAction.findMany({ where: { AND: [{ supplierId, status: { not: 'CANCELLED' }, issuedAt: { lte: to } }, siteWhere(ctx.scope)] }, select: { dueDate: true, closedAt: true } }),
    prisma.supplierAuditLink.findMany({ where: { supplierId, removedAt: null }, select: { auditRegisterId: true } }),
  ]);
  const openAtEnd = scars.filter((s) => !s.closedAt || s.closedAt > to);
  const { registers, findings } = await findingsByAudit(links.map((l) => l.auditRegisterId));
  const audits = registers.filter((r) => r.plannedDate >= from && r.plannedDate <= to);
  const found = audits.flatMap((r) => findings.get(r.id) ?? []);
  const count = (sev: string) => found.filter((f) => f.severity === sev).length;
  const figures: ScoreInput = {
    lotsReceived: batches.length ? batches.length : null,
    lotsRejected: batches.length ? batches.filter((b) => b.status === 'REJECTED').length : null,
    complaints: null,
    scarsOpen: openAtEnd.length,
    scarsOverdue: openAtEnd.filter((s) => s.dueDate < asAt).length,
    auditFindingsCritical: audits.length ? count('CRITICAL') : null,
    auditFindingsMajor: audits.length ? count('MAJOR') : null,
    auditFindingsMinor: audits.length ? count('MINOR') : null,
    deliveriesTotal: null,
    deliveriesOnTime: null,
  };
  return {
    lots_received: figures.lotsReceived, lots_rejected: figures.lotsRejected, complaints: null,
    scars_open: figures.scarsOpen, scars_overdue: figures.scarsOverdue,
    audit_findings_critical: figures.auditFindingsCritical, audit_findings_major: figures.auditFindingsMajor, audit_findings_minor: figures.auditFindingsMinor,
    deliveries_total: null, deliveries_on_time: null,
    sources: {
      lots: batches.length ? 'BATCH_RECORDS' : 'MANUAL',
      complaints: 'MANUAL',
      scars: 'SCAR_RECORDS',
      audit: audits.length ? 'LINKED_AUDITS' : 'MANUAL',
      delivery: 'MANUAL',
    },
    audits_in_period: audits.map((a) => a.registerNumber),
  };
};

export const saveScorecard = async (supplierId: string, input: SaveScorecardInput, ctx: Ctx) => {
  await mustSupplier(supplierId);
  const config = await loadConfig();
  const figures: ScoreInput = {
    lotsReceived: input.lots_received ?? null, lotsRejected: input.lots_rejected ?? null, complaints: input.complaints ?? null,
    scarsOpen: input.scars_open ?? null, scarsOverdue: input.scars_overdue ?? null,
    auditFindingsCritical: input.audit_findings_critical ?? null, auditFindingsMajor: input.audit_findings_major ?? null, auditFindingsMinor: input.audit_findings_minor ?? null,
    deliveriesTotal: input.deliveries_total ?? null, deliveriesOnTime: input.deliveries_on_time ?? null,
  };
  const result = computeScore(figures, config.scoreWeights);
  const data = {
    periodStart: input.period_start, periodEnd: input.period_end, ...figures,
    sources: (input.sources ?? {}) as Prisma.InputJsonValue, weights: config.scoreWeights as unknown as Prisma.InputJsonValue,
    components: result.components as unknown as Prisma.InputJsonValue, score: result.score, grade: result.grade, notes: input.notes || null, updatedById: ctx.userId,
  };
  const existing = await prisma.supplierScorecard.findUnique({ where: { supplierId_periodLabel: { supplierId, periodLabel: input.period_label } }, select: { id: true } });
  const row = existing
    ? await prisma.supplierScorecard.update({ where: { id: existing.id }, data })
    : await prisma.supplierScorecard.create({ data: { ...data, supplierId, periodLabel: input.period_label, createdById: ctx.userId } });
  return serialize(row);
};
