/**
 * Product recall and mock recall (docs/PHARMA-feature-completion-plan.md, item 3).
 *
 * The rules live in recall.rules.ts; this file reads and writes. Every status
 * change goes through `transition()`. A mock recall is the same record with
 * `isMock` set: same flow, same checks, labelled as an exercise in every
 * answer (`is_mock`) and kept out of the real figures by the board.
 */
import type { Prisma } from '@prisma/client';
import { prisma, prismaBase } from '../../lib/prisma';
import { BadRequest, NotFound } from '../../lib/httpError';
import { commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';
import { recordAudit } from '../../lib/audit';
import { snake } from '../../lib/snake';
import { availableMoves, checkTransition } from '../../lib/record-transition';
import { describeTickets, findBatch, findProduct, siteNames, userNames } from '../../lib/record-lookups';
import { getEffectivePermissionKeys, resolveSiteScope, siteFilterFor, type SiteScope } from '../../middleware/permissions';
import { notify } from '../escalation/notify';
import {
  OPEN_STATUSES, SECTIONS, STATUS_NAMES, TRANSITIONS, canEditSection, reconcile, timeToTraceHours,
  type RecallFacts, type RecallStatus, type Section,
} from './recall.rules';
import type {
  AuthorityInput, BatchInput, ClosureInput, CoordinationInput, CreateInput, DistributionBulkInput, DistributionInput, EffectivenessInput,
  LinkInput, ListInput, NotificationInput, ReturnInput, TransitionInput, UpdateDetailsInput,
} from './recall.schema';

export const ENTITY = 'Recall';

const FULL = {
  batches: { orderBy: { createdAt: 'asc' } },
  distributions: { orderBy: { createdAt: 'asc' } },
  returns: { orderBy: { recordedOn: 'asc' } },
  authorities: { orderBy: { createdAt: 'asc' } },
  effectiveness: { orderBy: { checkedAt: 'asc' } },
  links: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.RecallInclude;
export type FullRecall = Prisma.RecallGetPayload<{ include: typeof FULL }>;

// ─────────────────────────── Access ───────────────────────────

const inScope = (scope: SiteScope, siteId: string | null) => scope.all || (!!siteId && scope.siteIds.includes(siteId));

/** The recall with everything under it, if it exists and belongs to a site the user may see. */
const load = async (id: string, userId: string): Promise<FullRecall> => {
  const r = await prisma.recall.findUnique({ where: { id }, include: FULL });
  if (!r || !inScope(await resolveSiteScope(userId), r.siteId)) throw NotFound('Recall not found');
  return r;
};

const assertEditable = (r: { status: string }, section: Section) => {
  if (!canEditSection(r.status, section)) {
    throw refuse('SECTION_LOCKED', `This part of the recall cannot be changed while it is "${STATUS_NAMES[r.status as RecallStatus] ?? r.status}".`, 409);
  }
};

/** A change under the recall (a batch, a consignee, a return…), written to the recall's own history. */
const note = (r: { id: string; recallNo: string }, field: string, newValue: string, userId: string, extra: { oldValue?: string; reason?: string } = {}) =>
  recordAudit({ entityType: ENTITY, entityId: r.id, entityLabel: r.recallNo, action: 'UPDATE', module: 'QMS', field, newValue, oldValue: extra.oldValue ?? null, reason: extra.reason ?? null }, { userId });

// ─────────────────────────── Facts and figures ───────────────────────────

type Counted = Pick<FullRecall, 'batches' | 'distributions' | 'returns' | 'authorities'>;

export const reconciliationOf = (r: Pick<FullRecall, 'batches' | 'distributions' | 'returns'>) => reconcile(r.batches, r.distributions, r.returns);

export const countsOf = (r: Counted, now: Date = new Date()) => {
  const lines = r.distributions.filter((d) => !d.isWithdrawn);
  return {
    lineCount: lines.length,
    notNotified: lines.filter((d) => !d.notifiedAt).length,
    notAcknowledged: lines.filter((d) => d.notifiedAt && !d.acknowledgedAt).length,
    authoritiesPending: r.authorities.filter((a) => !a.submittedAt).length,
    authoritiesOverdue: r.authorities.filter((a) => !a.submittedAt && a.deadlineAt && a.deadlineAt.getTime() < now.getTime()).length,
  };
};

const factsOf = (r: FullRecall): RecallFacts => {
  const c = countsOf(r);
  return {
    recallClass: r.recallClass, depth: r.depth, recallType: r.recallType, healthHazardSummary: r.healthHazardSummary,
    batchCount: r.batches.length, lineCount: c.lineCount, notNotified: c.notNotified, traceCompletedAt: r.traceCompletedAt,
    authoritiesPending: c.authoritiesPending, effectivenessChecks: r.effectiveness.length,
    unaccounted: reconciliationOf(r).unaccounted_any, unaccountedJustification: r.unaccountedJustification, closureSummary: r.closureSummary,
  };
};

// ─────────────────────────── Output ───────────────────────────

type ListRecall = Prisma.RecallGetPayload<{ include: { batches: true; distributions: true; returns: true; authorities: true } }>;

const summaryRow = (r: ListRecall | FullRecall, names: Map<string, string>, sites: Map<string, string>, now: Date) => {
  // Children are returned under their own keys by `detail`, never inside the summary.
  const { batches, distributions, returns, authorities, effectiveness: _effectiveness, links: _links, ...base } = r as ListRecall & Partial<Pick<FullRecall, 'effectiveness' | 'links'>>;
  const rec = reconcile(batches, distributions, returns);
  const c = countsOf({ batches, distributions, returns, authorities }, now);
  const open = OPEN_STATUSES.includes(r.status as RecallStatus);
  return {
    ...snake(base),
    status_name: STATUS_NAMES[r.status as RecallStatus] ?? r.status,
    coordinator_name: r.coordinatorId ? names.get(r.coordinatorId) ?? null : null,
    site_name: r.siteId ? sites.get(r.siteId) ?? null : null,
    batch_numbers: batches.map((b) => b.batchNo),
    consignees: c.lineCount,
    consignees_not_notified: c.notNotified,
    consignees_not_acknowledged: c.notAcknowledged,
    authorities_pending: c.authoritiesPending,
    authorities_overdue: c.authoritiesOverdue,
    accounted_pct: rec.overall?.accounted_pct ?? null,
    time_to_trace_hours: timeToTraceHours(r.initiatedAt, r.traceCompletedAt),
    overdue: open && ((!!r.targetCompletionAt && r.targetCompletionAt.getTime() < now.getTime()) || c.authoritiesOverdue > 0),
  };
};

const detail = async (r: FullRecall, userId: string) => {
  const keys = await getEffectivePermissionKeys(userId);
  const now = new Date();
  const [names, sites, complaintLinks] = await Promise.all([
    userNames([r.coordinatorId, r.createdById, r.decidedById, r.closedById, r.traceCompletedBy]),
    siteNames([r.siteId]),
    // Complaints point at a recall from their own side.
    prisma.complaintLink.findMany({
      where: { entityType: 'RECALL', entityId: r.id },
      select: { id: true, createdAt: true, complaint: { select: { id: true, complaintNo: true, productName: true, status: true, batchNo: true } } },
    }),
  ]);
  const tickets = await describeTickets(r.links.filter((l) => l.entityType === 'TICKET').map((l) => l.entityId));
  const rec = reconciliationOf(r);
  const lineRec = new Map(rec.lines.map((l) => [l.id, l]));
  const batchNo = new Map(r.batches.map((b) => [b.id, b.batchNo]));
  const batchUnit = new Map(r.batches.map((b) => [b.id, b.unit]));
  const consignee = new Map(r.distributions.map((d) => [d.id, d]));
  const name = (id: string | null) => (id ? names.get(id) ?? null : null);
  const canUpdate = keys.has('recall.update');

  return {
    ...summaryRow(r, names, sites, now),
    created_by_name: name(r.createdById),
    decided_by_name: name(r.decidedById),
    closed_by_name: name(r.closedById),
    trace_completed_by_name: name(r.traceCompletedBy),
    moves: availableMoves(TRANSITIONS, r.status as RecallStatus, factsOf(r), keys),
    editable: Object.fromEntries(SECTIONS.map((s) => [s, canUpdate && canEditSection(r.status, s)])) as Record<Section, boolean>,
    reconciliation: { batches: rec.batches, overall: rec.overall, mixed_units: rec.mixed_units },
    batches: r.batches.map((b) => ({ ...snake(b), lines: r.distributions.filter((d) => d.recallBatchId === b.id && !d.isWithdrawn).length })),
    distributions: r.distributions.map((d) => ({
      ...snake(d),
      batch_no: batchNo.get(d.recallBatchId) ?? null,
      unit: batchUnit.get(d.recallBatchId) ?? null,
      returned: lineRec.get(d.id)?.returned ?? 0,
      destroyed: lineRec.get(d.id)?.destroyed ?? 0,
      outstanding: lineRec.get(d.id)?.outstanding ?? 0,
      over_returned: lineRec.get(d.id)?.over_returned ?? 0,
    })),
    returns: r.returns.map((x) => {
      const d = consignee.get(x.distributionId);
      return { ...snake(x), consignee_name: d?.consigneeName ?? null, batch_no: d ? batchNo.get(d.recallBatchId) ?? null : null, unit: d ? batchUnit.get(d.recallBatchId) ?? null : null };
    }),
    authorities: r.authorities.map((a) => ({ ...snake(a), overdue: !a.submittedAt && !!a.deadlineAt && a.deadlineAt.getTime() < now.getTime() })),
    effectiveness: r.effectiveness.map((e) => ({ ...snake(e), contacted_pct: e.consigneesTotal ? Math.round((e.consigneesContacted / e.consigneesTotal) * 100) : null })),
    links: [
      ...r.links.map((l) => {
        const t = tickets.get(l.entityId);
        return {
          id: l.id, entity_type: l.entityType, entity_id: l.entityId, relation: l.relation, created_at: l.createdAt,
          number: t?.number ?? l.label ?? null, title: t?.title ?? null, state: t?.state ?? null, record_type: t?.type ?? null, path: `/tickets/${l.entityId}`,
        };
      }),
      ...complaintLinks.map((l) => ({
        id: l.id, entity_type: 'COMPLAINT', entity_id: l.complaint.id, relation: 'COMPLAINT', created_at: l.createdAt,
        number: l.complaint.complaintNo, title: [l.complaint.productName, l.complaint.batchNo].filter(Boolean).join(' · '), state: l.complaint.status,
        record_type: 'Market complaint', path: `/complaints/${l.complaint.id}`,
      })),
    ],
  };
};

// ─────────────────────────── List ───────────────────────────

const buildWhere = async (q: Omit<ListInput, 'page' | 'page_size'>, userId: string) => {
  const site = siteFilterFor(await resolveSiteScope(userId), q.site_id);
  const and: Prisma.RecallWhereInput[] = [];
  if (site) and.push({ siteId: site });
  if (q.kind !== 'all') and.push({ isMock: q.kind === 'mock' });
  if (q.recall_class) and.push({ recallClass: q.recall_class });
  if (q.trigger_type) and.push({ triggerType: q.trigger_type });
  if (q.q) {
    const c = { contains: q.q, mode: 'insensitive' as const };
    and.push({ OR: [{ recallNo: c }, { title: c }, { productName: c }, { batches: { some: { batchNo: c } } }] });
  }
  const base: Prisma.RecallWhereInput = { AND: and };
  const status: Prisma.RecallWhereInput = q.status === 'OPEN' ? { status: { in: OPEN_STATUSES } } : q.status ? { status: q.status } : {};
  return { base, where: { AND: [base, status] } as Prisma.RecallWhereInput };
};

const LIST_INCLUDE = { batches: true, distributions: true, returns: true, authorities: true } as const;

export const list = async (q: ListInput, userId: string) => {
  const now = new Date();
  const { base, where } = await buildWhere(q, userId);
  const [rows, total, byStatus, all] = await Promise.all([
    prisma.recall.findMany({ where, include: LIST_INCLUDE, orderBy: { initiatedAt: 'desc' }, skip: (q.page - 1) * q.page_size, take: q.page_size }),
    prisma.recall.count({ where }),
    prisma.recall.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    prisma.recall.count({ where: base }),
  ]);
  const [names, sites] = await Promise.all([userNames(rows.map((r) => r.coordinatorId)), siteNames(rows.map((r) => r.siteId))]);
  const counts: Record<string, number> = { ALL: all, ...Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])) };
  counts.OPEN = OPEN_STATUSES.reduce((a, s) => a + (counts[s] ?? 0), 0);
  return { data: rows.map((r) => summaryRow(r, names, sites, now)), total, page: q.page, page_size: q.page_size, counts };
};

export const exportRows = async (q: ListInput, userId: string) => {
  const now = new Date();
  const { where } = await buildWhere(q, userId);
  const rows = await prisma.recall.findMany({ where, include: LIST_INCLUDE, orderBy: { initiatedAt: 'desc' }, take: 2000 });
  const [names, sites] = await Promise.all([userNames(rows.map((r) => r.coordinatorId)), siteNames(rows.map((r) => r.siteId))]);
  await recordAudit({ entityType: ENTITY, entityId: 'list', action: 'EXPORT', module: 'QMS', newValue: `${rows.length} recalls` }, { userId });
  return { data: rows.map((r) => summaryRow(r, names, sites, now)), capped: rows.length === 2000 };
};

export const getById = async (id: string, userId: string) => detail(await load(id, userId), userId);

// ─────────────────────────── Create and edit ───────────────────────────

const resolveProduct = async (input: { product_id?: string | null; product_name?: string | null }) => {
  if (input.product_id) {
    const p = await findProduct(input.product_id);
    if (!p) throw BadRequest('The selected product was not found');
    return { productId: p.id, productName: p.name };
  }
  if (!input.product_name) throw BadRequest('Choose a product or type its name');
  return { productId: null, productName: input.product_name };
};

const assertUser = async (id: string | null | undefined, what: string) => {
  if (!id) return;
  if (!(await prisma.user.findFirst({ where: { id, isActive: true }, select: { id: true } }))) throw BadRequest(`The selected ${what} was not found`);
};

export const create = async (input: CreateInput, userId: string) => {
  const scope = await resolveSiteScope(userId);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { siteId: true } });
  if (input.site_id && !inScope(scope, input.site_id)) throw BadRequest('You cannot start a recall for that site');
  const product = await resolveProduct(input);
  await assertUser(input.coordinator_id, 'coordinator');
  const complaint = input.complaint_id
    ? await prisma.complaint.findUnique({ where: { id: input.complaint_id }, select: { id: true, complaintNo: true, siteId: true } })
    : null;
  if (input.complaint_id && (!complaint || !inScope(scope, complaint.siteId))) throw BadRequest('The selected complaint was not found');

  // Mock recalls have their own number series, so an exercise can never be mistaken for a recall by its number.
  const prefix = input.is_mock ? 'MRC' : 'RCL';
  const recallNo = await nextNumber(prefix, {
    perYear: true,
    existing: async (startsWith) => (await prisma.recall.findMany({ where: { recallNo: { startsWith } }, select: { recallNo: true } })).map((r) => r.recallNo),
  });
  const created = await prisma.recall.create({
    data: {
      recallNo,
      siteId: input.site_id ?? user?.siteId ?? null,
      isMock: input.is_mock,
      title: input.title,
      triggerType: input.trigger_type,
      triggerReference: input.trigger_reference ?? complaint?.complaintNo ?? null,
      recallClass: input.recall_class ?? null,
      depth: input.depth ?? null,
      recallType: input.recall_type ?? null,
      ...product,
      reason: input.reason,
      healthHazardSummary: input.health_hazard_summary,
      markets: input.markets,
      coordinatorId: input.coordinator_id ?? userId,
      initiatedAt: input.initiated_at,
      targetCompletionAt: input.target_completion_at ?? null,
      createdById: userId,
      updatedById: userId,
    },
  });
  if (complaint) {
    await prisma.complaintLink.create({
      data: { complaintId: complaint.id, siteId: complaint.siteId, entityType: 'RECALL', entityId: created.id, relation: 'RECALL', label: recallNo, createdById: userId, updatedById: userId },
    });
    await recordAudit({ entityType: 'Complaint', entityId: complaint.id, entityLabel: complaint.complaintNo, action: 'UPDATE', module: 'QMS', field: 'linked record', newValue: `${recallNo} (recall)` }, { userId });
  }
  if (created.coordinatorId && created.coordinatorId !== userId) {
    await notify({ userId: created.coordinatorId, type: 'TASK_ASSIGNED', title: `${input.is_mock ? 'Mock recall' : 'Recall'} ${recallNo} is assigned to you`, body: input.title, entityType: ENTITY, entityId: created.id }).catch(() => undefined);
  }
  return getById(created.id, userId);
};

export const updateDetails = async (id: string, input: UpdateDetailsInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'details');
  const product = await resolveProduct(input);
  await prisma.recall.update({
    where: { id },
    data: {
      title: input.title, triggerType: input.trigger_type, triggerReference: input.trigger_reference,
      recallClass: input.recall_class ?? null, depth: input.depth ?? null, recallType: input.recall_type ?? null,
      ...product, reason: input.reason, healthHazardSummary: input.health_hazard_summary, initiatedAt: input.initiated_at, updatedById: userId,
    },
  });
  return getById(id, userId);
};

export const updateCoordination = async (id: string, input: CoordinationInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'coordination');
  await assertUser(input.coordinator_id, 'coordinator');
  await prisma.recall.update({
    where: { id },
    data: { markets: input.markets, coordinatorId: input.coordinator_id, targetCompletionAt: input.target_completion_at ?? null, updatedById: userId },
  });
  if (input.coordinator_id && input.coordinator_id !== r.coordinatorId && input.coordinator_id !== userId) {
    await notify({ userId: input.coordinator_id, type: 'TASK_ASSIGNED', title: `${r.isMock ? 'Mock recall' : 'Recall'} ${r.recallNo} is assigned to you`, body: r.title, entityType: ENTITY, entityId: id }).catch(() => undefined);
  }
  return getById(id, userId);
};

export const updateClosure = async (id: string, input: ClosureInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'closure');
  await prisma.recall.update({ where: { id }, data: { closureSummary: input.closure_summary, unaccountedJustification: input.unaccounted_justification, updatedById: userId } });
  return getById(id, userId);
};

// ─────────────────────────── Batches ───────────────────────────

const resolveBatch = async (input: BatchInput) => {
  if (input.batch_id) {
    const b = await findBatch(input.batch_id);
    if (!b) throw BadRequest('The selected batch was not found');
    return { batchId: b.id, batchNo: b.batchNo, expiryDate: b.expDate };
  }
  return { batchId: null, batchNo: input.batch_no!, expiryDate: input.expiry_date ?? null };
};

export const addBatch = async (id: string, input: BatchInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'batches');
  const b = await resolveBatch(input);
  if (r.batches.some((x) => x.batchNo.toLowerCase() === b.batchNo.toLowerCase())) throw refuse('BATCH_ALREADY_ADDED', `Batch ${b.batchNo} is already in this recall.`, 409);
  await prisma.recallBatch.create({
    data: {
      recallId: id, siteId: r.siteId, ...b, qtyManufactured: input.qty_manufactured, qtyDistributed: input.qty_distributed,
      qtyInStock: input.qty_in_stock, unit: input.unit, remarks: input.remarks, createdById: userId, updatedById: userId,
    },
  });
  await note(r, 'affected batch', `${b.batchNo}: manufactured ${input.qty_manufactured}, distributed ${input.qty_distributed} ${input.unit}`, userId);
  return getById(id, userId);
};

export const updateBatch = async (id: string, batchRowId: string, input: BatchInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'batches');
  const row = r.batches.find((b) => b.id === batchRowId);
  if (!row) throw NotFound('Batch not found in this recall');
  const b = await resolveBatch(input);
  if (r.batches.some((x) => x.id !== batchRowId && x.batchNo.toLowerCase() === b.batchNo.toLowerCase())) throw refuse('BATCH_ALREADY_ADDED', `Batch ${b.batchNo} is already in this recall.`, 409);
  await prisma.recallBatch.update({
    where: { id: batchRowId },
    data: { ...b, qtyManufactured: input.qty_manufactured, qtyDistributed: input.qty_distributed, qtyInStock: input.qty_in_stock, unit: input.unit, remarks: input.remarks, updatedById: userId },
  });
  await note(r, 'affected batch', `${b.batchNo}: manufactured ${input.qty_manufactured}, distributed ${input.qty_distributed} ${input.unit}`, userId, {
    oldValue: `${row.batchNo}: manufactured ${row.qtyManufactured}, distributed ${row.qtyDistributed} ${row.unit}`,
  });
  return getById(id, userId);
};

/** A batch added by mistake can be taken out only before the decision is signed and while nothing hangs off it. */
export const removeBatch = async (id: string, batchRowId: string, userId: string) => {
  const r = await load(id, userId);
  if (r.status !== 'INITIATED') throw refuse('SECTION_LOCKED', 'A batch cannot be removed once the recall decision is signed.', 409);
  const row = r.batches.find((b) => b.id === batchRowId);
  if (!row) throw NotFound('Batch not found in this recall');
  if (r.distributions.some((d) => d.recallBatchId === batchRowId)) throw refuse('BATCH_IN_USE', 'This batch has distribution lines. Withdraw them first.', 409);
  await prisma.recallBatch.delete({ where: { id: batchRowId } });
  await note(r, 'affected batch', 'removed', userId, { oldValue: row.batchNo });
  return getById(id, userId);
};

// ─────────────────────────── Distribution list and notifications ───────────────────────────

const lineData = (r: FullRecall, l: DistributionInput, userId: string) => {
  if (!r.batches.some((b) => b.id === l.recall_batch_id)) throw BadRequest('Choose one of the batches in this recall');
  return {
    recallId: r.id, recallBatchId: l.recall_batch_id, siteId: r.siteId, consigneeName: l.consignee_name, consigneeType: l.consignee_type ?? null,
    country: l.country, contact: l.contact, qtyShipped: l.qty_shipped, shippedAt: l.shipped_at ?? null, remarks: l.remarks, createdById: userId, updatedById: userId,
  };
};

export const addDistribution = async (id: string, input: DistributionInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'distribution');
  await prisma.recallDistribution.create({ data: lineData(r, input, userId) });
  await note(r, 'distribution list', `${input.consignee_name}: ${input.qty_shipped} shipped`, userId);
  return getById(id, userId);
};

export const addDistributions = async (id: string, input: DistributionBulkInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'distribution');
  const data = input.lines.map((l) => lineData(r, l, userId));
  await prisma.recallDistribution.createMany({ data });
  await note(r, 'distribution list', `${data.length} consignees added`, userId);
  return getById(id, userId);
};

export const updateDistribution = async (id: string, lineId: string, input: DistributionInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'distribution');
  const row = r.distributions.find((d) => d.id === lineId && !d.isWithdrawn);
  if (!row) throw NotFound('Distribution line not found');
  const { createdById: _c, recallId: _r, siteId: _s, ...data } = lineData(r, input, userId);
  await prisma.recallDistribution.update({ where: { id: lineId }, data });
  await note(r, 'distribution list', `${input.consignee_name}: ${input.qty_shipped} shipped`, userId, { oldValue: `${row.consigneeName}: ${row.qtyShipped} shipped` });
  return getById(id, userId);
};

export const withdrawDistribution = async (id: string, lineId: string, reason: string, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'distribution');
  const row = r.distributions.find((d) => d.id === lineId && !d.isWithdrawn);
  if (!row) throw NotFound('Distribution line not found');
  if (r.returns.some((x) => x.distributionId === lineId && !x.isWithdrawn)) throw refuse('LINE_HAS_RETURNS', 'Returns are recorded against this consignee. Withdraw them first.', 409);
  await prisma.recallDistribution.update({ where: { id: lineId }, data: { isWithdrawn: true, withdrawnReason: reason, updatedById: userId } });
  await note(r, 'distribution list', 'withdrawn', userId, { oldValue: `${row.consigneeName}: ${row.qtyShipped} shipped`, reason });
  return getById(id, userId);
};

/** Confirm the distribution list is complete. The first confirmation fixes the time taken to trace. */
export const completeTrace = async (id: string, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'distribution');
  if (r.traceCompletedAt) throw refuse('ALREADY_CONFIRMED', 'The distribution list is already confirmed complete.', 409);
  if (!r.distributions.some((d) => !d.isWithdrawn)) throw refuse('NO_DISTRIBUTION', 'Add the distribution list before confirming it is complete.');
  await prisma.recall.update({ where: { id }, data: { traceCompletedAt: new Date(), traceCompletedBy: userId, updatedById: userId } });
  return getById(id, userId);
};

export const recordNotifications = async (id: string, input: NotificationInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'notifications');
  const rows = r.distributions.filter((d) => input.line_ids.includes(d.id) && !d.isWithdrawn);
  if (rows.length !== new Set(input.line_ids).size) throw BadRequest('One or more consignees were not found in this recall');
  for (const d of rows) {
    const notifiedAt = input.notified_at ?? d.notifiedAt;
    if (input.acknowledged_at && !notifiedAt) throw BadRequest(`${d.consigneeName} cannot acknowledge a notification that has not been sent`);
    if (input.acknowledged_at && notifiedAt && input.acknowledged_at.getTime() < notifiedAt.getTime() - 86_400_000) throw BadRequest(`${d.consigneeName}: the acknowledgement cannot be dated before the notification`);
  }
  for (const d of rows) {
    await prisma.recallDistribution.update({
      where: { id: d.id },
      data: {
        ...(input.notified_at ? { notifiedAt: input.notified_at, notifyChannel: input.notify_channel ?? d.notifyChannel } : {}),
        ...(input.acknowledged_at ? { acknowledgedAt: input.acknowledged_at } : {}),
        updatedById: userId,
      },
    });
  }
  await note(r, 'consignee notification', `${rows.length} ${rows.length === 1 ? 'consignee' : 'consignees'}: ${[input.notified_at && 'sent', input.acknowledged_at && 'acknowledged'].filter(Boolean).join(' and ')}`, userId);
  return getById(id, userId);
};

// ─────────────────────────── Returns ───────────────────────────

export const addReturn = async (id: string, input: ReturnInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'returns');
  const line = r.distributions.find((d) => d.id === input.distribution_id && !d.isWithdrawn);
  if (!line) throw BadRequest('Choose a consignee from the distribution list');
  if (input.recorded_on.getTime() > Date.now() + 86_400_000) throw BadRequest('The date cannot be in the future');
  await prisma.recallReturn.create({
    data: {
      recallId: id, distributionId: line.id, siteId: r.siteId, kind: input.kind, quantity: input.quantity, recordedOn: input.recorded_on,
      reference: input.reference, remarks: input.remarks, createdById: userId, updatedById: userId,
    },
  });
  // An over-return is recorded, not refused: the stock did come back. Reconciliation shows it.
  await note(r, input.kind === 'RETURNED' ? 'return' : 'destruction at consignee', `${line.consigneeName}: ${input.quantity}`, userId);
  return getById(id, userId);
};

export const withdrawReturn = async (id: string, returnId: string, reason: string, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'returns');
  const row = r.returns.find((x) => x.id === returnId && !x.isWithdrawn);
  if (!row) throw NotFound('Return not found');
  await prisma.recallReturn.update({ where: { id: returnId }, data: { isWithdrawn: true, withdrawnReason: reason, updatedById: userId } });
  await note(r, 'return', 'withdrawn', userId, { oldValue: String(row.quantity), reason });
  return getById(id, userId);
};

// ─────────────────────────── Authorities and effectiveness ───────────────────────────

const authorityData = (input: AuthorityInput) => ({
  authority: input.authority, country: input.country, deadlineAt: input.deadline_at ?? null, submittedAt: input.submitted_at ?? null,
  reference: input.reference, method: input.method, remarks: input.remarks,
});

export const addAuthority = async (id: string, input: AuthorityInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'authorities');
  await prisma.recallAuthorityNotification.create({ data: { recallId: id, siteId: r.siteId, ...authorityData(input), createdById: userId, updatedById: userId } });
  await note(r, 'authority notification', `${input.authority}${input.submitted_at ? ': submitted' : ''}`, userId);
  return getById(id, userId);
};

export const updateAuthority = async (id: string, rowId: string, input: AuthorityInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'authorities');
  const row = r.authorities.find((a) => a.id === rowId);
  if (!row) throw NotFound('Authority notification not found');
  await prisma.recallAuthorityNotification.update({ where: { id: rowId }, data: { ...authorityData(input), updatedById: userId } });
  await note(r, 'authority notification', `${input.authority}${input.submitted_at ? ': submitted' : ''}`, userId, { oldValue: `${row.authority}${row.submittedAt ? ': submitted' : ''}` });
  return getById(id, userId);
};

export const addEffectiveness = async (id: string, input: EffectivenessInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'effectiveness');
  await prisma.recallEffectivenessCheck.create({
    data: {
      recallId: id, siteId: r.siteId, level: input.level, checkedAt: input.checked_at, consigneesTotal: input.consignees_total,
      consigneesContacted: input.consignees_contacted, consigneesConfirmed: input.consignees_confirmed, result: input.result,
      method: input.method, remarks: input.remarks, createdById: userId, updatedById: userId,
    },
  });
  await note(r, 'effectiveness check', `Level ${input.level}: ${input.consignees_contacted} of ${input.consignees_total} contacted, ${input.result.toLowerCase().replace(/_/g, ' ')}`, userId);
  return getById(id, userId);
};

// ─────────────────────────── Status flow ───────────────────────────

const REFUSAL_STATUS = { TRANSITION_NOT_ALLOWED: 409, PERMISSION_DENIED: 403, RECORD_INCOMPLETE: 400, REASON_REQUIRED: 400, SIGNATURE_REQUIRED: 400 } as const;

/**
 * The one place a recall changes status. Checks the move, the permission and
 * what the record still lacks; verifies the signature before anything is
 * written; writes the change and its audit entry together; then records the
 * signature. The decision and the closure are both signed.
 */
export const transition = async (id: string, input: TransitionInput, userId: string) => {
  const r = await load(id, userId);
  const from = r.status as RecallStatus;
  const reason = (input.reason ?? '').trim();
  const check = checkTransition(TRANSITIONS, from, input.to, factsOf(r), {
    permissions: await getEffectivePermissionKeys(userId), reason, hasCredential: !!input.credential,
  }, STATUS_NAMES);
  if (!check.ok) throw refuse(check.code, check.message, REFUSAL_STATUS[check.code]);
  const { rule } = check;
  const signer = rule.signed ? await verifySigner({ credential: input.credential, reason }, userId) : null;

  const now = new Date();
  const data: Prisma.RecallUpdateInput = { status: rule.to, updatedById: userId };
  if (from === 'INITIATED') Object.assign(data, { decidedAt: now, decidedById: userId, decisionRationale: reason });
  if (rule.to === 'CANCELLED') Object.assign(data, { cancelReason: reason });
  if (rule.to === 'CLOSED') Object.assign(data, { closedAt: now, closedById: userId });
  if (from === 'CLOSED') Object.assign(data, { reopenedAt: now, reopenReason: reason, closedAt: null, closedById: null });

  await prismaBase.$transaction(async (tx) => {
    await tx.recall.update({ where: { id }, data });
    await recordAudit(
      {
        entityType: ENTITY, entityId: id, entityLabel: r.recallNo, action: 'TRANSITION', module: 'QMS', field: 'status',
        oldValue: STATUS_NAMES[from], newValue: STATUS_NAMES[rule.to], reason: reason || null,
      },
      { tx, userId },
    );
  });
  if (signer && rule.meaning) {
    await commitSignature({ entityType: ENTITY, entityId: id, meaning: r.isMock ? `${rule.meaning} (mock recall)` : rule.meaning, reason }, signer);
  }
  return getById(id, userId);
};

// ─────────────────────────── Links ───────────────────────────

export const addLink = async (id: string, input: LinkInput, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'links');
  if (input.entity_type === 'COMPLAINT') {
    const scope = await resolveSiteScope(userId);
    const c = await prisma.complaint.findUnique({ where: { id: input.entity_id }, select: { id: true, complaintNo: true, siteId: true } });
    if (!c || !inScope(scope, c.siteId)) throw BadRequest('The selected complaint was not found');
    const exists = await prisma.complaintLink.findUnique({ where: { complaintId_entityType_entityId: { complaintId: c.id, entityType: 'RECALL', entityId: id } } });
    if (exists) throw refuse('ALREADY_LINKED', `${c.complaintNo} is already linked to this recall.`, 409);
    await prisma.complaintLink.create({ data: { complaintId: c.id, siteId: c.siteId, entityType: 'RECALL', entityId: id, relation: 'RECALL', label: r.recallNo, createdById: userId, updatedById: userId } });
    await recordAudit({ entityType: 'Complaint', entityId: c.id, entityLabel: c.complaintNo, action: 'UPDATE', module: 'QMS', field: 'linked record', newValue: `${r.recallNo} (recall)` }, { userId });
    await note(r, 'linked record', `${c.complaintNo} (complaint)`, userId);
    return getById(id, userId);
  }
  const t = (await describeTickets([input.entity_id])).get(input.entity_id);
  if (!t) throw BadRequest('The selected record was not found');
  if (r.links.some((l) => l.entityType === 'TICKET' && l.entityId === input.entity_id)) throw refuse('ALREADY_LINKED', `${t.number} is already linked to this recall.`, 409);
  await prisma.recallLink.create({ data: { recallId: id, siteId: r.siteId, entityType: 'TICKET', entityId: input.entity_id, relation: input.relation, label: t.number, createdById: userId, updatedById: userId } });
  await note(r, 'linked record', `${t.number} (${input.relation.toLowerCase()})`, userId);
  return getById(id, userId);
};

/** Removes the pointer only. A complaint's link to this recall is removed from the complaint. */
export const removeLink = async (id: string, linkId: string, userId: string) => {
  const r = await load(id, userId);
  assertEditable(r, 'links');
  const link = r.links.find((l) => l.id === linkId);
  if (!link) throw NotFound('Link not found');
  await prisma.recallLink.delete({ where: { id: linkId } });
  await note(r, 'linked record', 'unlinked', userId, { oldValue: `${link.label ?? link.entityId} (${link.relation.toLowerCase()})` });
  return getById(id, userId);
};

// ─────────────────────────── History and signatures ───────────────────────────

export const history = async (id: string, userId: string) => {
  await load(id, userId);
  const rows = await prisma.auditTrailEntry.findMany({
    where: { entityType: ENTITY, entityId: id },
    orderBy: { createdAt: 'desc' },
    take: 1000,
    select: { id: true, action: true, field: true, oldValue: true, newValue: true, reason: true, userName: true, userRole: true, createdAt: true },
  });
  return { data: rows.map((r) => snake(r)) };
};

export const signatures = async (id: string, userId: string) => {
  await load(id, userId);
  const rows = await prisma.eSignature.findMany({
    where: { entityType: ENTITY, entityId: id },
    orderBy: { signedAt: 'asc' },
    select: { id: true, meaning: true, userName: true, signedAt: true, invalidatedAt: true, auditEntryId: true },
  });
  const entries = await prisma.auditTrailEntry.findMany({ where: { id: { in: rows.map((r) => r.auditEntryId).filter((x): x is string => !!x) } }, select: { id: true, reason: true } });
  const reasons = new Map(entries.map((e) => [e.id, e.reason]));
  return { data: rows.map((r) => ({ id: r.id, meaning: r.meaning, user_name: r.userName, signed_at: r.signedAt, invalidated_at: r.invalidatedAt, reason: r.auditEntryId ? reasons.get(r.auditEntryId) ?? null : null })) };
};

export const assertReadable = async (id: string, userId: string) => { await load(id, userId); };
export const assertFilesEditable = async (id: string, userId: string) => {
  const r = await load(id, userId);
  if (!OPEN_STATUSES.includes(r.status as RecallStatus)) throw refuse('SECTION_LOCKED', 'Files cannot be changed on a closed recall. Reopen it first.', 409);
};
