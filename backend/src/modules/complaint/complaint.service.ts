/**
 * Market complaints (docs/PHARMA-feature-completion-plan.md, item 2).
 *
 * The rules live in complaint.rules.ts; this file reads and writes. Every
 * status change goes through `transition()`. Products, batches, retained
 * samples, tickets and recalls are linked by id, never copied.
 */
import type { Complaint, Prisma } from '@prisma/client';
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
  DEFAULT_DUE_RULES, INVESTIGATION_PENDING, OPEN_STATUSES, SECTION_PERMISSION, STATUS_NAMES, TRANSITIONS,
  canEditSection, complaintDueDates, detectRepeats, overdueFlags,
  type ComplaintStatus, type Section, type Severity,
} from './complaint.rules';
import type {
  AcknowledgeInput, ClassifyInput, CreateInput, InvestigationInput, LinkInput, ListInput, ReportabilityInput, ResponseInput,
  TransitionInput, UpdateIntakeInput,
} from './complaint.schema';

export const ENTITY = 'Complaint';

// ─────────────────────────── Access ───────────────────────────

const inScope = (scope: SiteScope, siteId: string | null) => scope.all || (!!siteId && scope.siteIds.includes(siteId));

/** The complaint, if it exists and belongs to a site the user may see. */
const load = async (id: string, userId: string): Promise<Complaint> => {
  const c = await prisma.complaint.findUnique({ where: { id } });
  if (!c || !inScope(await resolveSiteScope(userId), c.siteId)) throw NotFound('Complaint not found');
  return c;
};

/** Refuse an edit to a part of the record that is locked in its present status. */
const assertEditable = (c: Complaint, section: Section) => {
  if (!canEditSection(c.status, section)) {
    throw refuse('SECTION_LOCKED', `This part of the complaint cannot be changed while it is "${STATUS_NAMES[c.status as ComplaintStatus] ?? c.status}".`, 409);
  }
};

const stamp = (userId: string) => ({ updatedById: userId });

// ─────────────────────────── Product and batch ───────────────────────────

interface ProductBatchInput {
  product_id?: string | null; product_name?: string | null; strength?: string | null;
  batch_id?: string | null; batch_no?: string | null; expiry_date?: Date | null;
}

/**
 * Resolve the product and batch of a complaint. An id must point at a record
 * that exists; the name, strength, batch number and expiry are then taken from
 * that record. Without an id the typed text is kept as it is.
 */
const resolveProductBatch = async (input: ProductBatchInput) => {
  let productId = input.product_id ?? null;
  let productName = input.product_name ?? null;
  let strength = input.strength ?? null;
  let batchNo = input.batch_no ?? null;
  let expiryDate = input.expiry_date ?? null;
  const batchId = input.batch_id ?? null;

  if (batchId) {
    const b = await findBatch(batchId);
    if (!b) throw BadRequest('The selected batch was not found');
    if (productId && productId !== b.productId) throw BadRequest('The selected batch does not belong to the selected product');
    productId = b.productId;
    productName = b.product.name;
    strength = strength ?? b.product.strength;
    batchNo = b.batchNo;
    expiryDate = b.expDate;
  } else if (productId) {
    const p = await findProduct(productId);
    if (!p) throw BadRequest('The selected product was not found');
    productName = p.name;
    strength = strength ?? p.strength;
  }
  if (!productName) throw BadRequest('Choose a product or type its name');
  return { productId, productName, strength, batchId, batchNo, expiryDate };
};

// ─────────────────────────── Repeats ───────────────────────────

/** Earlier complaints about the same batch, or the same product and defect. */
const findRepeats = async (c: Pick<Complaint, 'id' | 'productId' | 'productName' | 'batchId' | 'batchNo' | 'category' | 'defectType' | 'receivedAt'>) => {
  const or: Prisma.ComplaintWhereInput[] = [];
  if (c.productId) or.push({ productId: c.productId });
  or.push({ productName: { equals: c.productName, mode: 'insensitive' } });
  if (c.batchId) or.push({ batchId: c.batchId });
  const earlier = await prisma.complaint.findMany({
    where: { id: { not: c.id }, status: { not: 'CANCELLED' }, receivedAt: { lte: c.receivedAt }, OR: or },
    select: { id: true, status: true, productId: true, productName: true, batchId: true, batchNo: true, category: true, defectType: true, receivedAt: true },
    orderBy: { receivedAt: 'desc' },
    take: 500,
  });
  return detectRepeats(c, earlier);
};

const refreshRepeats = async (c: Complaint) => {
  const r = await findRepeats(c);
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  if (r.isRepeat === c.isRepeat && same(r.sameBatch, c.repeatSameBatch) && same(r.sameDefect, c.repeatSameDefect)) return c;
  return prisma.complaint.update({ where: { id: c.id }, data: { isRepeat: r.isRepeat, repeatSameBatch: r.sameBatch, repeatSameDefect: r.sameDefect } });
};

// ─────────────────────────── Output ───────────────────────────

const listRow = (c: Complaint, names: Map<string, string>, sites: Map<string, string>, now: Date) => ({
  ...snake(c),
  status_name: STATUS_NAMES[c.status as ComplaintStatus] ?? c.status,
  owner_name: c.ownerId ? names.get(c.ownerId) ?? null : null,
  site_name: c.siteId ? sites.get(c.siteId) ?? null : null,
  overdue: overdueFlags(c, now),
});

const detail = async (c: Complaint, userId: string) => {
  const keys = await getEffectivePermissionKeys(userId);
  const [names, sites, links, repeats] = await Promise.all([
    userNames([c.ownerId, c.createdById, c.classifiedById, c.acknowledgedById, c.investigationCompletedBy, c.reportabilityDecidedBy, c.respondedById, c.closedById]),
    siteNames([c.siteId]),
    prisma.complaintLink.findMany({ where: { complaintId: c.id }, orderBy: { createdAt: 'asc' } }),
    prisma.complaint.findMany({
      where: { id: { in: [...new Set([...c.repeatSameBatch, ...c.repeatSameDefect])] } },
      select: { id: true, complaintNo: true, receivedAt: true, status: true, category: true, batchNo: true },
      orderBy: { receivedAt: 'desc' },
    }),
  ]);
  const tickets = await describeTickets(links.filter((l) => l.entityType === 'TICKET').map((l) => l.entityId));
  const recallIds = links.filter((l) => l.entityType === 'RECALL').map((l) => l.entityId);
  const recalls = recallIds.length
    ? await prisma.recall.findMany({ where: { id: { in: recallIds } }, select: { id: true, recallNo: true, title: true, status: true, isMock: true } })
    : [];
  const name = (id: string | null) => (id ? names.get(id) ?? null : null);
  const sections = Object.keys(SECTION_PERMISSION) as Section[];

  return {
    ...listRow(c, names, sites, new Date()),
    created_by_name: name(c.createdById),
    classified_by_name: name(c.classifiedById),
    acknowledged_by_name: name(c.acknowledgedById),
    investigation_completed_by_name: name(c.investigationCompletedBy),
    reportability_decided_by_name: name(c.reportabilityDecidedBy),
    responded_by_name: name(c.respondedById),
    closed_by_name: name(c.closedById),
    /** What the user may do next, and what is still missing for each move. */
    moves: availableMoves(TRANSITIONS, c.status as ComplaintStatus, c, keys),
    /** Which parts of the record this user may edit in the present status. */
    editable: Object.fromEntries(sections.map((s) => [s, canEditSection(c.status, s) && keys.has(SECTION_PERMISSION[s])])) as Record<Section, boolean>,
    due_rules: { ack_working_days: DEFAULT_DUE_RULES.ackWorkingDays, investigation_days: DEFAULT_DUE_RULES.investigationDays },
    links: links.map((l) => {
      const t = l.entityType === 'TICKET' ? tickets.get(l.entityId) : undefined;
      const r = l.entityType === 'RECALL' ? recalls.find((x) => x.id === l.entityId) : undefined;
      return {
        id: l.id, entity_type: l.entityType, entity_id: l.entityId, relation: l.relation, created_at: l.createdAt,
        number: t?.number ?? r?.recallNo ?? l.label ?? null,
        title: t?.title ?? r?.title ?? null,
        state: t?.state ?? r?.status ?? null,
        record_type: t?.type ?? (r ? (r.isMock ? 'Mock recall' : 'Recall') : null),
        path: l.entityType === 'TICKET' ? `/tickets/${l.entityId}` : `/recalls/${l.entityId}`,
      };
    }),
    repeats: repeats.map((r) => ({
      id: r.id, complaint_no: r.complaintNo, received_at: r.receivedAt, status: r.status, category: r.category, batch_no: r.batchNo,
      same_batch: c.repeatSameBatch.includes(r.id), same_defect: c.repeatSameDefect.includes(r.id),
    })),
  };
};

// ─────────────────────────── List ───────────────────────────

const overdueWhere = (now: Date): Prisma.ComplaintWhereInput => ({
  OR: [
    { status: { in: OPEN_STATUSES }, acknowledgedAt: null, ackDueAt: { lt: now } },
    { status: { in: INVESTIGATION_PENDING }, investigationDueAt: { lt: now } },
    { status: { in: OPEN_STATUSES }, reportable: true, reportSubmittedAt: null, reportDeadline: { lt: now } },
  ],
});

const buildWhere = async (q: Omit<ListInput, 'page' | 'page_size'>, userId: string, now: Date) => {
  const site = siteFilterFor(await resolveSiteScope(userId), q.site_id);
  const and: Prisma.ComplaintWhereInput[] = [];
  if (site) and.push({ siteId: site });
  if (q.severity) and.push({ severity: q.severity });
  if (q.category) and.push({ category: q.category });
  if (q.source) and.push({ source: q.source });
  if (q.product_id) and.push({ productId: q.product_id });
  if (q.batch_no) and.push({ batchNo: { equals: q.batch_no, mode: 'insensitive' } });
  if (q.owner_id) and.push({ ownerId: q.owner_id === 'me' ? userId : q.owner_id });
  if (q.repeat !== undefined) and.push({ isRepeat: q.repeat });
  if (q.reportable !== undefined) and.push({ reportable: q.reportable });
  if (q.from) and.push({ receivedAt: { gte: q.from } });
  if (q.to) and.push({ receivedAt: { lte: q.to } });
  if (q.q) {
    const c = { contains: q.q, mode: 'insensitive' as const };
    and.push({ OR: [{ complaintNo: c }, { productName: c }, { batchNo: c }, { reporterName: c }, { reporterOrganisation: c }, { description: c }] });
  }
  const base: Prisma.ComplaintWhereInput = { AND: and };
  const status: Prisma.ComplaintWhereInput =
    q.status === 'OPEN' ? { status: { in: OPEN_STATUSES } } : q.status === 'OVERDUE' ? overdueWhere(now) : q.status ? { status: q.status } : {};
  return { base, where: { AND: [base, status] } as Prisma.ComplaintWhereInput };
};

export const list = async (q: ListInput, userId: string) => {
  const now = new Date();
  const { base, where } = await buildWhere(q, userId, now);
  const [rows, total, byStatus, open, overdue, all] = await Promise.all([
    prisma.complaint.findMany({ where, orderBy: { receivedAt: 'desc' }, skip: (q.page - 1) * q.page_size, take: q.page_size }),
    prisma.complaint.count({ where }),
    prisma.complaint.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    prisma.complaint.count({ where: { AND: [base, { status: { in: OPEN_STATUSES } }] } }),
    prisma.complaint.count({ where: { AND: [base, overdueWhere(now)] } }),
    prisma.complaint.count({ where: base }),
  ]);
  const [names, sites] = await Promise.all([userNames(rows.map((r) => r.ownerId)), siteNames(rows.map((r) => r.siteId))]);
  return {
    data: rows.map((r) => listRow(r, names, sites, now)),
    total, page: q.page, page_size: q.page_size,
    /** Counts for the status tabs, under the same filters but ignoring the status filter. */
    counts: { ALL: all, OPEN: open, OVERDUE: overdue, ...Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])) } as Record<string, number>,
  };
};

/** Every row under the filters, for the export. Capped, and written to the audit trail. */
export const exportRows = async (q: ListInput, userId: string) => {
  const now = new Date();
  const { where } = await buildWhere(q, userId, now);
  const rows = await prisma.complaint.findMany({ where, orderBy: { receivedAt: 'desc' }, take: 5000 });
  const [names, sites] = await Promise.all([userNames(rows.map((r) => r.ownerId)), siteNames(rows.map((r) => r.siteId))]);
  await recordAudit({ entityType: ENTITY, entityId: 'list', action: 'EXPORT', module: 'QMS', newValue: `${rows.length} complaints` }, { userId });
  return { data: rows.map((r) => listRow(r, names, sites, now)), capped: rows.length === 5000 };
};

export const getById = async (id: string, userId: string) => detail(await load(id, userId), userId);

// ─────────────────────────── Intake ───────────────────────────

export const create = async (input: CreateInput, userId: string) => {
  const scope = await resolveSiteScope(userId);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { siteId: true } });
  if (input.site_id && !inScope(scope, input.site_id)) throw BadRequest('You cannot record a complaint for that site');
  const pb = await resolveProductBatch(input);
  const due = complaintDueDates(input.received_at, (input.severity ?? null) as Severity | null);

  const complaintNo = await nextNumber('CMP', {
    perYear: true,
    existing: async (startsWith) => (await prisma.complaint.findMany({ where: { complaintNo: { startsWith } }, select: { complaintNo: true } })).map((r) => r.complaintNo),
  });
  const created = await prisma.complaint.create({
    data: {
      complaintNo,
      siteId: input.site_id ?? user?.siteId ?? null,
      receivedAt: input.received_at,
      source: input.source,
      channel: input.channel ?? null,
      reporterName: input.reporter_name,
      reporterOrganisation: input.reporter_organisation,
      reporterEmail: input.reporter_email,
      reporterPhone: input.reporter_phone,
      country: input.country,
      ...pb,
      packSize: input.pack_size,
      description: input.description,
      sampleAvailable: input.sample_available,
      sampleReceivedAt: input.sample_received_at ?? null,
      severity: input.severity ?? null,
      category: input.category ?? null,
      defectType: input.defect_type,
      ackDueAt: due.ackDueAt,
      investigationDueAt: due.investigationDueAt,
      createdById: userId,
      updatedById: userId,
    },
  });
  // Flagged on intake: the person recording the complaint sees at once that it is not the first.
  return detail(await refreshRepeats(created), userId);
};

export const updateIntake = async (id: string, input: UpdateIntakeInput, userId: string) => {
  const c = await load(id, userId);
  assertEditable(c, 'intake');
  const pb = await resolveProductBatch(input);
  const due = complaintDueDates(input.received_at, (c.severity ?? null) as Severity | null);
  const updated = await prisma.complaint.update({
    where: { id },
    data: {
      receivedAt: input.received_at,
      source: input.source,
      channel: input.channel ?? null,
      reporterName: input.reporter_name,
      reporterOrganisation: input.reporter_organisation,
      reporterEmail: input.reporter_email,
      reporterPhone: input.reporter_phone,
      country: input.country,
      ...pb,
      packSize: input.pack_size,
      description: input.description,
      sampleAvailable: input.sample_available,
      sampleReceivedAt: input.sample_received_at ?? null,
      ackDueAt: due.ackDueAt,
      investigationDueAt: due.investigationDueAt,
      ...stamp(userId),
    },
  });
  return detail(await refreshRepeats(updated), userId);
};

// ─────────────────────────── Classification, owner, acknowledgement ───────────────────────────

export const classify = async (id: string, input: ClassifyInput, userId: string) => {
  const c = await load(id, userId);
  assertEditable(c, 'classification');
  const due = complaintDueDates(c.receivedAt, input.severity);
  const updated = await prisma.complaint.update({
    where: { id },
    data: {
      severity: input.severity, category: input.category, defectType: input.defect_type,
      classifiedAt: new Date(), classifiedById: userId,
      investigationDueAt: due.investigationDueAt,
      ...stamp(userId),
    },
  });
  await refreshRepeats(updated);
  // Classifying a newly received complaint is what moves it on.
  if (updated.status === 'RECEIVED') return transition(id, { to: 'CLASSIFIED', reason: null, credential: null, closure_summary: null }, userId);
  return getById(id, userId);
};

export const assign = async (id: string, ownerId: string, userId: string) => {
  const c = await load(id, userId);
  if (!OPEN_STATUSES.includes(c.status as ComplaintStatus)) throw refuse('SECTION_LOCKED', 'The owner of a closed complaint cannot be changed.', 409);
  const owner = await prisma.user.findFirst({ where: { id: ownerId, isActive: true }, select: { id: true } });
  if (!owner) throw BadRequest('The selected owner was not found');
  await prisma.complaint.update({ where: { id }, data: { ownerId, ...stamp(userId) } });
  if (ownerId !== c.ownerId && ownerId !== userId) {
    // Telling the owner is a courtesy: a failed notification must not undo the assignment.
    await notify({ userId: ownerId, type: 'TASK_ASSIGNED', title: `Complaint ${c.complaintNo} is assigned to you`, body: c.productName, entityType: ENTITY, entityId: id }).catch(() => undefined);
  }
  return getById(id, userId);
};

export const acknowledge = async (id: string, input: AcknowledgeInput, userId: string) => {
  const c = await load(id, userId);
  assertEditable(c, 'acknowledgement');
  if (input.acknowledged_at.getTime() < c.receivedAt.getTime() - 86_400_000) throw BadRequest('The acknowledgement cannot be dated before the complaint was received');
  await prisma.complaint.update({
    where: { id },
    data: { acknowledgedAt: input.acknowledged_at, acknowledgedById: userId, ackMethod: input.method, ackNotes: input.notes, ...stamp(userId) },
  });
  return getById(id, userId);
};

// ─────────────────────────── Investigation, reportability, response ───────────────────────────

export const saveInvestigation = async (id: string, input: InvestigationInput, userId: string) => {
  const c = await load(id, userId);
  assertEditable(c, 'investigation');
  if (input.retained_sample_id) {
    const rs = await prisma.retainedSample.findUnique({ where: { id: input.retained_sample_id }, select: { batchId: true } }).catch(() => null);
    if (!rs) throw BadRequest('The selected retained sample was not found');
    if (c.batchId && rs.batchId !== c.batchId) throw BadRequest('The selected retained sample belongs to another batch');
  }
  await prisma.complaint.update({
    where: { id },
    data: {
      batchRecordReview: input.batch_record_review ?? null,
      batchRecordNotes: input.batch_record_notes,
      retainedSampleId: input.retained_sample_id,
      retainedSampleResult: input.retained_sample_result ?? null,
      retainedSampleNotes: input.retained_sample_notes,
      labReference: input.lab_reference,
      rootCause: input.root_cause,
      rootCauseCategory: input.root_cause_category,
      justified: input.justified ?? null,
      investigationSummary: input.investigation_summary,
      otherBatchesAffected: input.other_batches_affected ?? null,
      otherMarketsAffected: input.other_markets_affected ?? null,
      impactAssessment: input.impact_assessment,
      ...stamp(userId),
    },
  });
  return getById(id, userId);
};

/** Record the decision a person has made; nothing here decides reportability. */
export const saveReportability = async (id: string, input: ReportabilityInput, userId: string) => {
  const c = await load(id, userId);
  assertEditable(c, 'reportability');
  const decisionChanged = c.reportable !== input.reportable;
  await prisma.complaint.update({
    where: { id },
    data: {
      reportable: input.reportable,
      reportAuthority: input.reportable ? input.report_authority : null,
      reportDeadline: input.reportable ? input.report_deadline ?? null : null,
      reportSubmittedAt: input.reportable ? input.report_submitted_at ?? null : null,
      reportReference: input.reportable ? input.report_reference : null,
      reportabilityNotes: input.reportability_notes,
      ...(decisionChanged ? { reportabilityDecidedAt: new Date(), reportabilityDecidedBy: userId } : {}),
      ...stamp(userId),
    },
  });
  return getById(id, userId);
};

export const saveResponse = async (id: string, input: ResponseInput, userId: string) => {
  const c = await load(id, userId);
  assertEditable(c, 'response');
  if (input.responded_at.getTime() < c.receivedAt.getTime() - 86_400_000) throw BadRequest('The response cannot be dated before the complaint was received');
  await prisma.complaint.update({
    where: { id },
    data: { respondedAt: input.responded_at, responseSummary: input.response_summary, respondedById: userId, ...stamp(userId) },
  });
  return getById(id, userId);
};

// ─────────────────────────── Status flow ───────────────────────────

const REFUSAL_STATUS = { TRANSITION_NOT_ALLOWED: 409, PERMISSION_DENIED: 403, RECORD_INCOMPLETE: 400, REASON_REQUIRED: 400, SIGNATURE_REQUIRED: 400 } as const;

/**
 * The one place a complaint changes status. Checks the move, the permission and
 * what the record still lacks; verifies the signature before anything is
 * written; writes the change and its audit entry together; then records the
 * signature.
 */
export const transition = async (id: string, input: TransitionInput, userId: string) => {
  const c = await load(id, userId);
  const from = c.status as ComplaintStatus;
  const reason = (input.reason ?? '').trim();
  const check = checkTransition(TRANSITIONS, from, input.to, c, {
    permissions: await getEffectivePermissionKeys(userId), reason, hasCredential: !!input.credential,
  }, STATUS_NAMES);
  if (!check.ok) throw refuse(check.code, check.message, REFUSAL_STATUS[check.code]);
  const { rule } = check;
  const signer = rule.signed ? await verifySigner({ credential: input.credential, reason }, userId) : null;

  const now = new Date();
  const data: Prisma.ComplaintUpdateInput = { status: rule.to, updatedById: userId };
  if (rule.to === 'INVESTIGATED') Object.assign(data, { investigationCompletedAt: now, investigationCompletedBy: userId });
  if (rule.to === 'CLOSED') Object.assign(data, { closedAt: now, closedById: userId, closureSummary: input.closure_summary ?? reason });
  if (rule.to === 'CANCELLED') Object.assign(data, { cancelReason: reason, closedAt: now, closedById: userId });
  if (from === 'CLOSED') Object.assign(data, { reopenedAt: now, reopenReason: reason, reopenCount: { increment: 1 }, closedAt: null, closedById: null });

  // Unintercepted client inside one transaction: the status change and its
  // TRANSITION entry commit together, and the change is not also recorded as a
  // plain field edit.
  await prismaBase.$transaction(async (tx) => {
    await tx.complaint.update({ where: { id }, data });
    await recordAudit(
      {
        entityType: ENTITY, entityId: id, entityLabel: c.complaintNo, action: 'TRANSITION', module: 'QMS', field: 'status',
        oldValue: STATUS_NAMES[from], newValue: STATUS_NAMES[rule.to], reason: reason || null,
      },
      { tx, userId },
    );
  });
  if (signer && rule.meaning) await commitSignature({ entityType: ENTITY, entityId: id, meaning: rule.meaning, reason }, signer);
  return getById(id, userId);
};

// ─────────────────────────── Links ───────────────────────────

export const addLink = async (id: string, input: LinkInput, userId: string) => {
  const c = await load(id, userId);
  assertEditable(c, 'links');
  let label: string | null = null;
  if (input.entity_type === 'TICKET') {
    const t = (await describeTickets([input.entity_id])).get(input.entity_id);
    if (!t) throw BadRequest('The selected record was not found');
    label = t.number;
  } else {
    const r = await prisma.recall.findUnique({ where: { id: input.entity_id }, select: { recallNo: true } });
    if (!r) throw BadRequest('The selected recall was not found');
    label = r.recallNo;
  }
  const exists = await prisma.complaintLink.findUnique({ where: { complaintId_entityType_entityId: { complaintId: id, entityType: input.entity_type, entityId: input.entity_id } } });
  if (exists) throw refuse('ALREADY_LINKED', `${label} is already linked to this complaint.`, 409);
  await prisma.complaintLink.create({
    data: { complaintId: id, siteId: c.siteId, entityType: input.entity_type, entityId: input.entity_id, relation: input.relation, label, createdById: userId, updatedById: userId },
  });
  await recordAudit({ entityType: ENTITY, entityId: id, entityLabel: c.complaintNo, action: 'UPDATE', module: 'QMS', field: 'linked record', newValue: `${label} (${input.relation.toLowerCase()})` }, { userId });
  return getById(id, userId);
};

export const removeLink = async (id: string, linkId: string, userId: string) => {
  const c = await load(id, userId);
  assertEditable(c, 'links');
  const link = await prisma.complaintLink.findFirst({ where: { id: linkId, complaintId: id } });
  if (!link) throw NotFound('Link not found');
  // Only the pointer is removed; the linked record is untouched, and the trail keeps what was linked.
  await prisma.complaintLink.delete({ where: { id: linkId } });
  await recordAudit({ entityType: ENTITY, entityId: id, entityLabel: c.complaintNo, action: 'UPDATE', module: 'QMS', field: 'linked record', oldValue: `${link.label ?? link.entityId} (${link.relation.toLowerCase()})`, newValue: 'unlinked' }, { userId });
  return getById(id, userId);
};

// ─────────────────────────── History and signatures ───────────────────────────

export const history = async (id: string, userId: string) => {
  await load(id, userId);
  const rows = await prisma.auditTrailEntry.findMany({
    where: { entityType: ENTITY, entityId: id },
    orderBy: { createdAt: 'desc' },
    take: 500,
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

/** For the routes that hang files off a complaint: checks the user may see it. */
export const assertReadable = async (id: string, userId: string) => { await load(id, userId); };
export const assertFilesEditable = async (id: string, userId: string) => {
  const c = await load(id, userId);
  if (!OPEN_STATUSES.includes(c.status as ComplaintStatus)) throw refuse('SECTION_LOCKED', 'Files cannot be changed on a closed complaint. Reopen it first.', 409);
};
