/**
 * Regulatory inspection management (docs/PHARMA-feature-completion-plan.md, item 8).
 *
 * The rules live in inspection.rules.ts; this file reads and writes. Every
 * status change goes through `transition()`. Users, sites, documents and
 * tickets are linked by id, never copied. Nothing is deleted: an observation
 * is withdrawn and a commitment is cancelled, each with a reason.
 */
import type { Inspection, InspectionCommitment, InspectionObservation, InspectionReadinessItem, InspectionRequest, Prisma } from '@prisma/client';
import { prisma, prismaBase } from '../../lib/prisma';
import { BadRequest, Forbidden, NotFound } from '../../lib/httpError';
import { commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';
import { recordAudit } from '../../lib/audit';
import { snake } from '../../lib/snake';
import { availableMoves, checkTransition } from '../../lib/record-transition';
import { describeTickets, siteNames, userNames } from '../../lib/record-lookups';
import { moduleActive } from '../../lib/modules/state';
import { getEffectivePermissionKeys, resolveSiteScope, siteFilterFor, type SiteScope } from '../../middleware/permissions';
import { notify } from '../escalation/notify';
import {
  AUTHORITIES, CLASSIFICATION_NAMES, COMMITMENT_DUE_SOON_DAYS, DEFAULT_READINESS_TEMPLATE, DEFAULT_RESPONSE_RULES, INSPECTION_TYPES, OPEN_STATUSES, OUTCOME_NAMES,
  READINESS_AREA_NAMES, READINESS_AREAS, READINESS_STATUS_NAMES, READINESS_STATUSES, REQUEST_PENDING, REQUEST_STATUS_NAMES, RESPONSE_PENDING, SECTION_PERMISSION,
  STATUS_NAMES, TRANSITIONS, TYPE_NAMES,
  authorityDef, authorityName, canEditSection, commitmentChangeNeedsReason, commitmentNotice, commitmentState, dailyRequestSummary, daysUntil, outcomesFor,
  readinessRollup, requestAge, requestGaps, responseDueDate, responseGaps, responseOverdue, responseRuleFor,
  type Classification, type InspectionFacts, type InspectionStatus, type ReadinessArea, type ReadinessStatus, type RequestStatus, type Section,
} from './inspection.rules';
import type {
  CommitmentCompleteInput, CommitmentCreateInput, CommitmentListInput, CommitmentUpdateInput, CreateInput, ListInput, ObservationInput, ObservationResponseInput,
  OutcomeInput, ReadinessCreateInput, ReadinessUpdateInput, RequestCreateInput, RequestUpdateInput, SignInput, SubmissionInput, TransitionInput, UpdateInput,
} from './inspection.schema';

export const ENTITY = 'Inspection';
const DAY = 86_400_000;

// ─────────────────────────── Access ───────────────────────────

const INCLUDE = {
  requests: { orderBy: { requestNo: 'asc' } },
  observations: { orderBy: { observationNo: 'asc' } },
  commitments: { orderBy: { commitmentNo: 'asc' } },
  readinessItems: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
} satisfies Prisma.InspectionInclude;
type Full = Prisma.InspectionGetPayload<{ include: typeof INCLUDE }>;

const inScope = (scope: SiteScope, siteId: string | null) => scope.all || (!!siteId && scope.siteIds.includes(siteId));

/** The inspection, if it exists and belongs to a site the user may see. */
const load = async (id: string, userId: string): Promise<Inspection> => {
  const i = await prisma.inspection.findUnique({ where: { id } });
  if (!i || !inScope(await resolveSiteScope(userId), i.siteId)) throw NotFound('Inspection not found');
  return i;
};
const loadFull = async (id: string, userId: string): Promise<Full> => {
  const i = await prisma.inspection.findUnique({ where: { id }, include: INCLUDE });
  if (!i || !inScope(await resolveSiteScope(userId), i.siteId)) throw NotFound('Inspection not found');
  return i;
};

/** Refuse an edit to a part of the record that is locked in its present status. */
const assertEditable = (i: Inspection, section: Section) => {
  if (!canEditSection(i.status, section)) {
    throw refuse('SECTION_LOCKED', `This part of the inspection cannot be changed while it is "${STATUS_NAMES[i.status as InspectionStatus] ?? i.status}".`, 409);
  }
};

const assertUser = async (id: string | null | undefined, what: string) => {
  if (!id) return;
  const u = await prisma.user.findFirst({ where: { id, isActive: true }, select: { id: true } });
  if (!u) throw BadRequest(`The selected ${what} was not found`);
};

/** A line in the inspection's own history for a change to one of its parts. */
const trail = (i: Pick<Inspection, 'id' | 'inspectionNo'>, userId: string, field: string, oldValue: string | null, newValue: string | null, reason?: string | null) =>
  recordAudit({ entityType: ENTITY, entityId: i.id, entityLabel: i.inspectionNo, action: 'UPDATE', module: 'QMS', field, oldValue, newValue, reason: reason ?? null }, { userId });

/** Create a numbered line; if two people add one at the same moment the second takes the next number. */
const numbered = async <T>(next: () => Promise<number>, create: (no: number) => Promise<T>): Promise<T> => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await create(await next());
    } catch (e) {
      if ((e as { code?: string } | null)?.code !== 'P2002' || attempt >= 3) throw e;
    }
  }
};

const short = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n)}…` : s);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

// ─────────────────────────── Facts ───────────────────────────

const gapsOf = (i: Pick<Full, 'observations' | 'commitments'>) =>
  responseGaps(i.observations.map((o) => ({
    observationNo: o.observationNo, classification: o.classification, isWithdrawn: o.isWithdrawn, rootCauseSummary: o.rootCauseSummary, responseText: o.responseText,
    commitments: i.commitments.filter((c) => c.observationId === o.id && c.status !== 'CANCELLED').length,
  })));

const factsOf = (i: Full): InspectionFacts => ({
  openRequests: i.requests.filter((r) => REQUEST_PENDING.includes(r.status as RequestStatus)).length,
  observations: i.observations.filter((o) => !o.isWithdrawn).length,
  responseGaps: gapsOf(i),
  responseApprovedAt: i.responseApprovedAt,
  responseSubmittedAt: i.responseSubmittedAt,
  openCommitments: i.commitments.filter((c) => c.status === 'OPEN').length,
  outcome: i.outcome,
});

// ─────────────────────────── Output ───────────────────────────

const named = (i: Inspection) => ({
  status_name: STATUS_NAMES[i.status as InspectionStatus] ?? i.status,
  authority_label: authorityName(i.authority),
  type_name: TYPE_NAMES[i.inspectionType as keyof typeof TYPE_NAMES] ?? i.inspectionType,
  outcome_name: i.outcome ? OUTCOME_NAMES[i.outcome] ?? i.outcome : null,
});

interface RowCounts { requests_open: number; observations: number; commitments_open: number; commitments_overdue: number }
const NO_COUNTS: RowCounts = { requests_open: 0, observations: 0, commitments_open: 0, commitments_overdue: 0 };

const listRow = (i: Inspection, names: Map<string, string>, sites: Map<string, string>, counts: RowCounts, now: Date) => ({
  ...snake(i),
  ...named(i),
  host_name: i.hostId ? names.get(i.hostId) ?? null : null,
  site_name: i.siteId ? sites.get(i.siteId) ?? null : null,
  response_overdue: responseOverdue(i, now),
  counts,
});

const commitmentOut = (c: InspectionCommitment, names: Map<string, string>, tickets: Awaited<ReturnType<typeof describeTickets>>, now: Date) => {
  const t = c.ticketId ? tickets.get(c.ticketId) : undefined;
  return {
    ...snake(c),
    owner_name: c.ownerId ? names.get(c.ownerId) ?? null : null,
    completed_by_name: c.completedById ? names.get(c.completedById) ?? null : null,
    state: commitmentState(c, now),
    days_left: daysUntil(c.dueAt, now),
    ticket: c.ticketId ? { id: c.ticketId, number: t?.number ?? c.ticketNumber, title: t?.title ?? null, state: t?.state ?? null, type: t?.type ?? null } : null,
  };
};

const detail = async (i: Full, userId: string, tzOffset = 0) => {
  const now = new Date();
  const keys = await getEffectivePermissionKeys(userId);
  const { requests, observations, commitments, readinessItems, ...own } = i;
  const [names, sites, tickets] = await Promise.all([
    userNames([
      i.hostId, i.coordinatorId, i.scribeId, i.backRoomLeadId, i.createdById, i.closedById, i.responseApprovedById,
      ...requests.flatMap((r) => [r.assignedToId, r.reviewedById]),
      ...commitments.flatMap((c) => [c.ownerId, c.completedById]),
      ...readinessItems.map((r) => r.ownerId),
    ]),
    siteNames([i.siteId]),
    describeTickets([...new Set(commitments.map((c) => c.ticketId).filter((x): x is string => !!x))]),
  ]);
  const name = (id: string | null) => (id ? names.get(id) ?? null : null);
  const sections = Object.keys(SECTION_PERMISSION) as Section[];
  const rule = responseRuleFor(i.authority, { days: i.responseDays, workingDays: i.responseWorkingDays });
  const requestNo = new Map(requests.map((r) => [r.id, r.requestNo]));
  const open = commitments.filter((c) => c.status === 'OPEN');

  return {
    ...listRow(own, names, sites, {
      requests_open: requests.filter((r) => REQUEST_PENDING.includes(r.status as RequestStatus)).length,
      observations: observations.filter((o) => !o.isWithdrawn).length,
      commitments_open: open.length,
      commitments_overdue: open.filter((c) => commitmentState(c, now) === 'OVERDUE').length,
    }, now),
    coordinator_name: name(i.coordinatorId),
    scribe_name: name(i.scribeId),
    back_room_lead_name: name(i.backRoomLeadId),
    created_by_name: name(i.createdById),
    closed_by_name: name(i.closedById),
    /** What the user may do next, and what is still missing for each move. */
    moves: availableMoves(TRANSITIONS, i.status as InspectionStatus, factsOf(i), keys),
    /** Which parts of the record this user may edit in the present status. */
    editable: Object.fromEntries(sections.map((s) => [s, canEditSection(i.status, s) && keys.has(SECTION_PERMISSION[s])])) as Record<Section, boolean>,
    response: {
      rule: { days: rule.days, working_days: rule.workingDays, own: i.responseDays !== null || i.responseWorkingDays !== null },
      due_at: i.responseDueAt,
      overdue: responseOverdue(i, now),
      /** What the response package still lacks before it can be approved. */
      gaps: gapsOf(i),
      approved_at: i.responseApprovedAt,
      approved_by_name: name(i.responseApprovedById),
      can_approve: i.status === 'RESPONSE_DUE' && !i.responseApprovedAt && keys.has('reg_inspection.approve'),
      submitted_at: i.responseSubmittedAt,
      reference: i.responseReference,
      /** After submission a commitment's owner and date change only with a reason. */
      commitment_change_needs_reason: commitmentChangeNeedsReason(i.status),
    },
    requests: requests.map((r) => {
      const age = requestAge(r, now, i.requestTargetMinutes);
      return {
        ...snake(r),
        status_name: REQUEST_STATUS_NAMES[r.status as RequestStatus] ?? r.status,
        assigned_to_name: name(r.assignedToId),
        reviewed_by_name: name(r.reviewedById),
        open: age.open, age_minutes: age.minutes, over_target: age.overTarget,
      };
    }),
    request_summary: dailyRequestSummary(requests, now, i.requestTargetMinutes, tzOffset),
    observations: observations.map((o) => ({
      ...snake(o),
      classification_name: CLASSIFICATION_NAMES[o.classification as Classification] ?? o.classification,
      requests: o.requestIds.filter((x) => requestNo.has(x)).map((x) => ({ id: x, request_no: requestNo.get(x)! })),
      commitments: commitments.filter((c) => c.observationId === o.id).map((c) => commitmentOut(c, names, tickets, now)),
    })),
    readiness: {
      items: readinessItems.map((r) => ({
        ...snake(r),
        area_name: READINESS_AREA_NAMES[r.area as ReadinessArea] ?? r.area,
        status_name: READINESS_STATUS_NAMES[r.status as ReadinessStatus] ?? r.status,
        owner_name: name(r.ownerId),
      })),
      ...readinessRollup(readinessItems),
    },
  };
};

export const getById = async (id: string, userId: string, tzOffset = 0) => detail(await loadFull(id, userId), userId, tzOffset);

/** The lists the forms choose from. They are kept in inspection.rules.ts. */
export const options = () => ({
  authorities: AUTHORITIES.map((a) => ({ code: a.code, name: a.name, named: a.named, outcomes: a.outcomes.map((o) => ({ code: o, name: OUTCOME_NAMES[o] ?? o })) })),
  types: INSPECTION_TYPES.map((t) => ({ code: t, name: TYPE_NAMES[t] })),
  readiness_areas: READINESS_AREAS.map((a) => ({ code: a, name: READINESS_AREA_NAMES[a] })),
  readiness_statuses: READINESS_STATUSES.map((s) => ({ code: s, name: READINESS_STATUS_NAMES[s] })),
  readiness_template: DEFAULT_READINESS_TEMPLATE,
  response_rules: {
    default: { days: DEFAULT_RESPONSE_RULES.default.days, working_days: DEFAULT_RESPONSE_RULES.default.workingDays },
    by_authority: Object.fromEntries(Object.entries(DEFAULT_RESPONSE_RULES.byAuthority).map(([k, r]) => [k, { days: r!.days, working_days: r!.workingDays }])),
  },
  request_target_minutes: 30,
});

// ─────────────────────────── List ───────────────────────────

const overdueWhere = (now: Date): Prisma.InspectionWhereInput => ({ status: { in: RESPONSE_PENDING }, responseSubmittedAt: null, responseDueAt: { lt: now } });

const buildWhere = async (q: Omit<ListInput, 'page' | 'page_size'>, userId: string, now: Date) => {
  const site = siteFilterFor(await resolveSiteScope(userId), q.site_id);
  const and: Prisma.InspectionWhereInput[] = [];
  if (site) and.push({ siteId: site });
  if (q.authority) and.push({ authority: q.authority });
  if (q.inspection_type) and.push({ inspectionType: q.inspection_type });
  if (q.outcome) and.push({ outcome: q.outcome });
  if (q.mine) and.push({ OR: [{ hostId: userId }, { coordinatorId: userId }, { scribeId: userId }, { backRoomLeadId: userId }] });
  if (q.from) and.push({ plannedStart: { gte: q.from } });
  if (q.to) and.push({ plannedStart: { lte: q.to } });
  if (q.q) {
    const c = { contains: q.q, mode: 'insensitive' as const };
    and.push({ OR: [{ inspectionNo: c }, { title: c }, { authorityName: c }, { leadInspector: c }, { authorityReference: c }] });
  }
  const base: Prisma.InspectionWhereInput = { AND: and };
  const status: Prisma.InspectionWhereInput =
    q.status === 'OPEN' ? { status: { in: OPEN_STATUSES } }
      : q.status === 'UPCOMING' ? { status: 'PLANNED' }
        : q.status === 'RESPONSE_OVERDUE' ? overdueWhere(now)
          : q.status ? { status: q.status } : {};
  return { base, where: { AND: [base, status] } as Prisma.InspectionWhereInput };
};

/** Open requests, observations and commitments of each inspection on a page. */
const countsFor = async (ids: string[], now: Date) => {
  const out = new Map<string, RowCounts>(ids.map((id) => [id, { ...NO_COUNTS }]));
  if (!ids.length) return out;
  const [requests, observations, commitments] = await Promise.all([
    prisma.inspectionRequest.groupBy({ by: ['inspectionId'], where: { inspectionId: { in: ids }, status: { in: REQUEST_PENDING } }, _count: { _all: true } }),
    prisma.inspectionObservation.groupBy({ by: ['inspectionId'], where: { inspectionId: { in: ids }, isWithdrawn: false }, _count: { _all: true } }),
    prisma.inspectionCommitment.findMany({ where: { inspectionId: { in: ids }, status: 'OPEN' }, select: { inspectionId: true, dueAt: true, status: true } }),
  ]);
  for (const r of requests) out.get(r.inspectionId)!.requests_open = r._count._all;
  for (const o of observations) out.get(o.inspectionId)!.observations = o._count._all;
  for (const c of commitments) {
    const row = out.get(c.inspectionId)!;
    row.commitments_open += 1;
    if (commitmentState(c, now) === 'OVERDUE') row.commitments_overdue += 1;
  }
  return out;
};

const rowsOut = async (rows: Inspection[], now: Date) => {
  const [names, sites, counts] = await Promise.all([userNames(rows.map((r) => r.hostId)), siteNames(rows.map((r) => r.siteId)), countsFor(rows.map((r) => r.id), now)]);
  return rows.map((r) => listRow(r, names, sites, counts.get(r.id) ?? NO_COUNTS, now));
};

export const list = async (q: ListInput, userId: string) => {
  const now = new Date();
  const { base, where } = await buildWhere(q, userId, now);
  const [rows, total, byStatus, open, overdue, all] = await Promise.all([
    prisma.inspection.findMany({ where, orderBy: { plannedStart: 'desc' }, skip: (q.page - 1) * q.page_size, take: q.page_size }),
    prisma.inspection.count({ where }),
    prisma.inspection.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    prisma.inspection.count({ where: { AND: [base, { status: { in: OPEN_STATUSES } }] } }),
    prisma.inspection.count({ where: { AND: [base, overdueWhere(now)] } }),
    prisma.inspection.count({ where: base }),
  ]);
  const status = Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])) as Record<string, number>;
  return {
    data: await rowsOut(rows, now),
    total, page: q.page, page_size: q.page_size,
    /** Counts for the status tabs, under the same filters but ignoring the status filter. */
    counts: { ALL: all, OPEN: open, UPCOMING: status.PLANNED ?? 0, RESPONSE_OVERDUE: overdue, ...status } as Record<string, number>,
  };
};

/** Every row under the filters, for the export. Capped, and written to the audit trail. */
export const exportRows = async (q: ListInput, userId: string) => {
  const now = new Date();
  const { where } = await buildWhere(q, userId, now);
  const rows = await prisma.inspection.findMany({ where, orderBy: { plannedStart: 'desc' }, take: 5000 });
  await recordAudit({ entityType: ENTITY, entityId: 'list', action: 'EXPORT', module: 'QMS', newValue: `${rows.length} inspections` }, { userId });
  return { data: await rowsOut(rows, now), capped: rows.length === 5000 };
};

// ─────────────────────────── Inspection record ───────────────────────────

const assertAuthority = (authority: string, authorityNameText: string | null) => {
  if (authorityDef(authority)?.named && !authorityNameText) throw BadRequest('Name the member state, customer or body that inspects');
};

const assertTeam = async (input: Pick<CreateInput, 'host_id' | 'coordinator_id' | 'scribe_id' | 'back_room_lead_id'>) => {
  await assertUser(input.host_id, 'host');
  await assertUser(input.coordinator_id, 'coordinator');
  await assertUser(input.scribe_id, 'scribe');
  await assertUser(input.back_room_lead_id, 'back room lead');
};

const detailsData = (input: UpdateInput) => ({
  title: input.title,
  authority: input.authority,
  authorityName: input.authority_name,
  inspectionType: input.inspection_type,
  announced: input.announced,
  scopeSites: input.scope_sites,
  scopeProducts: input.scope_products,
  scopeSystems: input.scope_systems,
  scopeNotes: input.scope_notes,
  plannedStart: input.planned_start,
  plannedEnd: input.planned_end ?? null,
  actualStart: input.actual_start ?? null,
  actualEnd: input.actual_end ?? null,
  leadInspector: input.lead_inspector,
  inspectors: input.inspectors,
  hostId: input.host_id,
  coordinatorId: input.coordinator_id,
  scribeId: input.scribe_id,
  backRoomLeadId: input.back_room_lead_id,
  requestTargetMinutes: input.request_target_minutes,
  responseDays: input.response_days ?? null,
  responseWorkingDays: input.response_working_days ?? null,
  // The response clock starts at close-out; before that there is no due date.
  responseDueAt: input.actual_end ? responseDueDate(input.actual_end, input.authority, { days: input.response_days, workingDays: input.response_working_days }) : null,
});

/** Tell the people named on the inspection team, other than the person who named them. */
const notifyTeam = async (i: Inspection, userIds: (string | null)[], actorId: string) => {
  const to = [...new Set(userIds.filter((x): x is string => !!x && x !== actorId))];
  // A courtesy: a failed notification must not undo the change.
  await Promise.all(to.map((userId) =>
    notify({ userId, type: 'TASK_ASSIGNED', title: `You are on the team for inspection ${i.inspectionNo}`, body: `${i.title} (${authorityName(i.authority)}), from ${ymd(i.plannedStart)}`, entityType: ENTITY, entityId: i.id }).catch(() => undefined)));
};

export const create = async (input: CreateInput, userId: string) => {
  const scope = await resolveSiteScope(userId);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { siteId: true } });
  if (input.site_id && !inScope(scope, input.site_id)) throw BadRequest('You cannot record an inspection for that site');
  assertAuthority(input.authority, input.authority_name);
  await assertTeam(input);

  const inspectionNo = await nextNumber('INS', {
    perYear: true,
    existing: async (startsWith) => (await prisma.inspection.findMany({ where: { inspectionNo: { startsWith } }, select: { inspectionNo: true } })).map((r) => r.inspectionNo),
  });
  const created = await prisma.inspection.create({
    data: { inspectionNo, siteId: input.site_id ?? user?.siteId ?? null, ...detailsData(input), createdById: userId, updatedById: userId },
  });
  await notifyTeam(created, [created.hostId, created.coordinatorId, created.scribeId, created.backRoomLeadId], userId);
  return getById(created.id, userId);
};

export const updateDetails = async (id: string, input: UpdateInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'details');
  assertAuthority(input.authority, input.authority_name);
  await assertTeam(input);
  if (input.authority !== i.authority && i.outcome && !outcomesFor(input.authority).includes(i.outcome)) {
    throw BadRequest('The recorded outcome does not belong to that authority. Clear the outcome first.');
  }
  const updated = await prisma.inspection.update({ where: { id }, data: { ...detailsData(input), updatedById: userId } });
  const before = new Set([i.hostId, i.coordinatorId, i.scribeId, i.backRoomLeadId]);
  await notifyTeam(updated, [updated.hostId, updated.coordinatorId, updated.scribeId, updated.backRoomLeadId].filter((x) => !before.has(x)), userId);
  return getById(id, userId);
};

/** Record the classification the authority gave; nothing here decides it. */
export const saveOutcome = async (id: string, input: OutcomeInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'outcome');
  if (input.outcome && !outcomesFor(i.authority).includes(input.outcome)) throw BadRequest(`That outcome is not one ${authorityName(i.authority)} uses`);
  await prisma.inspection.update({ where: { id }, data: { outcome: input.outcome, outcomeNotes: input.outcome_notes, authorityReference: input.authority_reference, updatedById: userId } });
  return getById(id, userId);
};

// ─────────────────────────── Response package ───────────────────────────

/**
 * A change to the response after it was approved withdraws the approval: what
 * goes to the authority must be what was signed.
 */
const withdrawApproval = async (i: Inspection, userId: string, why: string) => {
  if (i.status !== 'RESPONSE_DUE' || !i.responseApprovedAt) return;
  await prisma.inspection.update({ where: { id: i.id }, data: { responseApprovedAt: null, responseApprovedById: null, responseSubmittedAt: null, responseReference: null, updatedById: userId } });
  await trail(i, userId, 'response approval', 'Approved', 'Withdrawn', why);
};

export const approveResponse = async (id: string, input: SignInput, userId: string) => {
  const i = await loadFull(id, userId);
  if (i.status !== 'RESPONSE_DUE') throw refuse('SECTION_LOCKED', 'The response package is approved while the response is due.', 409);
  if (i.responseApprovedAt) throw refuse('ALREADY_APPROVED', 'The response package is already approved.', 409);
  const gaps = gapsOf(i);
  if (gaps.length) throw refuse('RECORD_INCOMPLETE', `Before the response package can be approved: ${gaps.join('; ')}.`);
  // Verified before anything is written, so a wrong password leaves nothing behind.
  const signer = await verifySigner({ credential: input.credential, reason: input.reason }, userId);
  const now = new Date();
  await prismaBase.$transaction(async (tx) => {
    await tx.inspection.update({ where: { id }, data: { responseApprovedAt: now, responseApprovedById: userId, updatedById: userId } });
    await recordAudit(
      { entityType: ENTITY, entityId: id, entityLabel: i.inspectionNo, action: 'UPDATE', module: 'QMS', field: 'response approval', oldValue: 'Not approved', newValue: 'Approved', reason: input.reason },
      { tx, userId },
    );
  });
  await commitSignature({ entityType: ENTITY, entityId: id, meaning: 'Response package approved', reason: input.reason }, signer);
  return getById(id, userId);
};

export const saveSubmission = async (id: string, input: SubmissionInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'submission');
  if (!i.responseApprovedAt) throw refuse('RESPONSE_NOT_APPROVED', 'Have the response package approved and signed before recording its submission.');
  if (input.response_submitted_at.getTime() > Date.now() + DAY) throw BadRequest('The submission date cannot be in the future');
  if (i.actualEnd && input.response_submitted_at.getTime() < i.actualEnd.getTime() - DAY) throw BadRequest('The response cannot be dated before the close-out of the inspection');
  await prisma.inspection.update({ where: { id }, data: { responseSubmittedAt: input.response_submitted_at, responseReference: input.response_reference, updatedById: userId } });
  return getById(id, userId);
};

// ─────────────────────────── Status flow ───────────────────────────

const REFUSAL_STATUS = { TRANSITION_NOT_ALLOWED: 409, PERMISSION_DENIED: 403, RECORD_INCOMPLETE: 400, REASON_REQUIRED: 400, SIGNATURE_REQUIRED: 400 } as const;

/**
 * The one place an inspection changes status. Checks the move, the permission
 * and what the record still lacks; verifies the signature before anything is
 * written; writes the change and its audit entry together; then records the
 * signature.
 */
export const transition = async (id: string, input: TransitionInput, userId: string) => {
  const i = await loadFull(id, userId);
  const from = i.status as InspectionStatus;
  const reason = (input.reason ?? '').trim();
  const check = checkTransition(TRANSITIONS, from, input.to, factsOf(i), {
    permissions: await getEffectivePermissionKeys(userId), reason, hasCredential: !!input.credential,
  }, STATUS_NAMES);
  if (!check.ok) throw refuse(check.code, check.message, REFUSAL_STATUS[check.code]);
  const { rule } = check;
  const signer = rule.signed ? await verifySigner({ credential: input.credential, reason }, userId) : null;

  const now = new Date();
  const data: Prisma.InspectionUpdateInput = { status: rule.to, updatedById: userId };
  if (rule.to === 'IN_PROGRESS') Object.assign(data, { actualStart: i.actualStart ?? now });
  if (rule.to === 'CLOSED_OUT') {
    const closedOut = i.actualEnd ?? now;
    Object.assign(data, { actualEnd: closedOut, responseDueAt: responseDueDate(closedOut, i.authority, { days: i.responseDays, workingDays: i.responseWorkingDays }) });
  }
  // Reopening the response: it is approved and submitted afresh.
  if (from === 'RESPONSE_SUBMITTED' && rule.to === 'RESPONSE_DUE') Object.assign(data, { responseApprovedAt: null, responseApprovedById: null, responseSubmittedAt: null, responseReference: null });
  if (rule.to === 'CLOSED') Object.assign(data, { closedAt: now, closedById: userId, closureSummary: reason });
  if (rule.to === 'CANCELLED') Object.assign(data, { cancelReason: reason, closedAt: now, closedById: userId });
  if (from === 'CLOSED') Object.assign(data, { reopenedAt: now, reopenReason: reason, closedAt: null, closedById: null });

  // Unintercepted client inside one transaction: the status change and its
  // TRANSITION entry commit together, and the change is not also recorded as a
  // plain field edit.
  await prismaBase.$transaction(async (tx) => {
    await tx.inspection.update({ where: { id }, data });
    await recordAudit(
      {
        entityType: ENTITY, entityId: id, entityLabel: i.inspectionNo, action: 'TRANSITION', module: 'QMS', field: 'status',
        oldValue: STATUS_NAMES[from], newValue: STATUS_NAMES[rule.to], reason: reason || null,
      },
      { tx, userId },
    );
  });
  if (signer && rule.meaning) await commitSignature({ entityType: ENTITY, entityId: id, meaning: rule.meaning, reason }, signer);
  return getById(id, userId);
};

// ─────────────────────────── Request log ───────────────────────────

const keep = <T>(sent: T | undefined, held: T): T => (sent === undefined ? held : sent);
const blank = (s: string | null) => (s && s.trim() ? s : null);

/** The number of a controlled document, when the document module can be read. */
const documentNumber = async (id: string): Promise<string> => {
  if (!(await moduleActive('dms'))) throw BadRequest('Document management is not available: type the document number instead');
  const d = await prisma.document.findFirst({ where: { id, isDeleted: false }, select: { docNumber: true } });
  if (!d) throw BadRequest('The selected document was not found');
  return d.docNumber;
};

const notifyAssignee = (i: Inspection, r: InspectionRequest, actorId: string) =>
  r.assignedToId && r.assignedToId !== actorId
    ? notify({ userId: r.assignedToId, type: 'TASK_ASSIGNED', title: `Inspection request ${r.requestNo} is assigned to you`, body: `${i.inspectionNo}: ${short(r.description, 160)}`, entityType: ENTITY, entityId: i.id }).catch(() => undefined)
    : Promise.resolve();

export const addRequest = async (id: string, input: RequestCreateInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'requests');
  await assertUser(input.assigned_to_id, 'person');
  const askedAt = input.asked_at ?? new Date();
  if (askedAt.getTime() > Date.now() + 5 * 60_000) throw BadRequest('The time asked cannot be in the future');
  const r = await numbered(
    async () => ((await prisma.inspectionRequest.aggregate({ where: { inspectionId: id }, _max: { requestNo: true } }))._max.requestNo ?? 0) + 1,
    (requestNo) => prisma.inspectionRequest.create({
      data: {
        inspectionId: id, siteId: i.siteId, requestNo, askedAt, inspectorName: input.inspector_name, description: input.description,
        assignedToId: input.assigned_to_id, notes: input.notes, createdById: userId, updatedById: userId,
      },
    }),
  );
  await trail(i, userId, `request ${r.requestNo}`, null, short(r.description));
  await notifyAssignee(i, r, userId);
  return getById(id, userId);
};

export const updateRequest = async (id: string, requestId: string, input: RequestUpdateInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'requests');
  const r = await prisma.inspectionRequest.findFirst({ where: { id: requestId, inspectionId: id } });
  if (!r) throw NotFound('Request not found');

  const status = (input.status ?? r.status) as RequestStatus;
  const assignedToId = blank(keep(input.assigned_to_id, r.assignedToId));
  const reviewedById = blank(keep(input.reviewed_by_id, r.reviewedById));
  if (assignedToId !== r.assignedToId) await assertUser(assignedToId, 'person');
  if (reviewedById !== r.reviewedById) await assertUser(reviewedById, 'reviewer');

  // A document picked from the list is stored by id with its number; one that is not is typed.
  const documentId = blank(keep(input.document_id, r.documentId));
  const documentNo = documentId
    ? documentId === r.documentId ? r.documentNumber : await documentNumber(documentId)
    : blank(input.document_number === undefined ? (r.documentId ? null : r.documentNumber) : input.document_number);

  const next = {
    askedAt: input.asked_at ?? r.askedAt,
    inspectorName: blank(keep(input.inspector_name, r.inspectorName)),
    description: input.description ?? r.description,
    assignedToId,
    notes: blank(keep(input.notes, r.notes)),
    status,
    providedDescription: blank(keep(input.provided_description, r.providedDescription)),
    documentId,
    documentNumber: documentNo,
    reviewedById,
    reviewedAt: reviewedById ? (reviewedById === r.reviewedById ? r.reviewedAt : new Date()) : null,
    declineReason: blank(keep(input.decline_reason, r.declineReason)),
  };
  const gaps = requestGaps(status, next);
  if (gaps.length) throw refuse('REQUEST_INCOMPLETE', `Before request ${r.requestNo} can be marked "${REQUEST_STATUS_NAMES[status].toLowerCase()}": ${gaps.join('; ')}.`);

  const now = new Date();
  const providedAt = status === 'PROVIDED' ? input.provided_at ?? r.providedAt ?? now : null;
  if (providedAt && providedAt.getTime() < next.askedAt.getTime()) throw BadRequest('The time provided cannot be before the time asked');
  if (providedAt && providedAt.getTime() > now.getTime() + 5 * 60_000) throw BadRequest('The time provided cannot be in the future');
  const declinedAt = status === 'DECLINED' ? r.declinedAt ?? now : null;

  const updated = await prisma.inspectionRequest.update({ where: { id: requestId }, data: { ...next, providedAt, declinedAt, updatedById: userId } });
  if (status !== r.status) {
    await trail(i, userId, `request ${r.requestNo}`, REQUEST_STATUS_NAMES[r.status as RequestStatus] ?? r.status, REQUEST_STATUS_NAMES[status], status === 'DECLINED' ? next.declineReason : null);
  }
  if (assignedToId !== r.assignedToId) await notifyAssignee(i, updated, userId);
  return getById(id, userId);
};

// ─────────────────────────── Observations ───────────────────────────

const assertRequestsBelong = async (inspectionId: string, requestIds: string[]) => {
  if (!requestIds.length) return;
  const found = await prisma.inspectionRequest.count({ where: { inspectionId, id: { in: requestIds } } });
  if (found !== new Set(requestIds).size) throw BadRequest('A linked request does not belong to this inspection');
};

const loadObservation = async (inspectionId: string, observationId: string): Promise<InspectionObservation> => {
  const o = await prisma.inspectionObservation.findFirst({ where: { id: observationId, inspectionId } });
  if (!o) throw NotFound('Observation not found');
  if (o.isWithdrawn) throw refuse('OBSERVATION_WITHDRAWN', 'This observation was withdrawn and cannot be changed.', 409);
  return o;
};

export const addObservation = async (id: string, input: ObservationInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'observations');
  await assertRequestsBelong(id, input.request_ids);
  const o = await numbered(
    async () => ((await prisma.inspectionObservation.aggregate({ where: { inspectionId: id }, _max: { observationNo: true } }))._max.observationNo ?? 0) + 1,
    (observationNo) => prisma.inspectionObservation.create({
      data: {
        inspectionId: id, siteId: i.siteId, observationNo, text: input.text, classification: input.classification, authorityReference: input.authority_reference,
        area: input.area, requestIds: [...new Set(input.request_ids)], createdById: userId, updatedById: userId,
      },
    }),
  );
  await trail(i, userId, `observation ${o.observationNo}`, null, `${CLASSIFICATION_NAMES[input.classification]}: ${short(o.text)}`);
  // A new observation has no response yet, so an approved package is no longer complete.
  await withdrawApproval(i, userId, `Observation ${o.observationNo} was added`);
  return getById(id, userId);
};

export const updateObservation = async (id: string, observationId: string, input: ObservationInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'observations');
  const o = await loadObservation(id, observationId);
  await assertRequestsBelong(id, input.request_ids);
  await prisma.inspectionObservation.update({
    where: { id: observationId },
    data: { text: input.text, classification: input.classification, authorityReference: input.authority_reference, area: input.area, requestIds: [...new Set(input.request_ids)], updatedById: userId },
  });
  if (o.classification !== input.classification) {
    await trail(i, userId, `observation ${o.observationNo} classification`, CLASSIFICATION_NAMES[o.classification as Classification] ?? o.classification, CLASSIFICATION_NAMES[input.classification]);
  }
  if (o.text !== input.text) await trail(i, userId, `observation ${o.observationNo} text`, short(o.text), short(input.text));
  if (o.classification !== input.classification || o.text !== input.text) await withdrawApproval(i, userId, `Observation ${o.observationNo} was changed`);
  return getById(id, userId);
};

export const saveObservationResponse = async (id: string, observationId: string, input: ObservationResponseInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'response');
  const o = await loadObservation(id, observationId);
  await prisma.inspectionObservation.update({
    where: { id: observationId },
    data: { rootCauseSummary: input.root_cause_summary, responseText: input.response_text, responseUpdatedAt: new Date(), responseUpdatedById: userId, updatedById: userId },
  });
  if (o.rootCauseSummary !== input.root_cause_summary || o.responseText !== input.response_text) {
    await trail(i, userId, `observation ${o.observationNo} response`, o.responseText ? short(o.responseText) : null, input.response_text ? short(input.response_text) : null);
    await withdrawApproval(i, userId, `The response to observation ${o.observationNo} was changed`);
  }
  return getById(id, userId);
};

/** An observation recorded in error. It stays on the record, marked withdrawn. */
export const withdrawObservation = async (id: string, observationId: string, reason: string, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'observations');
  const o = await loadObservation(id, observationId);
  const open = await prisma.inspectionCommitment.count({ where: { observationId, status: 'OPEN' } });
  if (open) throw refuse('OBSERVATION_HAS_COMMITMENTS', `Cancel the ${open === 1 ? 'commitment' : `${open} commitments`} of this observation first.`, 409);
  await prisma.inspectionObservation.update({ where: { id: observationId }, data: { isWithdrawn: true, withdrawnReason: reason, withdrawnAt: new Date(), withdrawnById: userId, updatedById: userId } });
  await trail(i, userId, `observation ${o.observationNo}`, short(o.text), 'withdrawn', reason);
  await withdrawApproval(i, userId, `Observation ${o.observationNo} was withdrawn`);
  return getById(id, userId);
};

// ─────────────────────────── Commitments ───────────────────────────

const ticketNumber = async (ticketId: string | null): Promise<string | null> => {
  if (!ticketId) return null;
  const t = (await describeTickets([ticketId])).get(ticketId);
  if (!t) throw BadRequest('The selected CAPA was not found');
  return t.number;
};

const loadCommitment = async (inspectionId: string, commitmentId: string): Promise<InspectionCommitment> => {
  const c = await prisma.inspectionCommitment.findFirst({ where: { id: commitmentId, inspectionId } });
  if (!c) throw NotFound('Commitment not found');
  if (c.status !== 'OPEN') throw refuse('COMMITMENT_CLOSED', `This commitment is ${c.status === 'COMPLETED' ? 'completed' : 'cancelled'} and cannot be changed.`, 409);
  return c;
};

const notifyOwner = (i: Inspection, c: InspectionCommitment, actorId: string) =>
  c.ownerId && c.ownerId !== actorId
    ? notify({ userId: c.ownerId, type: 'TASK_ASSIGNED', title: `An inspection commitment is assigned to you, due ${ymd(c.dueAt)}`, body: `${i.inspectionNo}: ${short(c.description, 160)}`, entityType: ENTITY, entityId: i.id }).catch(() => undefined)
    : Promise.resolve();

export const addCommitment = async (id: string, observationId: string, input: CommitmentCreateInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'commitments');
  const o = await loadObservation(id, observationId);
  await assertUser(input.owner_id, 'owner');
  const number = await ticketNumber(input.ticket_id);
  const c = await numbered(
    async () => ((await prisma.inspectionCommitment.aggregate({ where: { inspectionId: id }, _max: { commitmentNo: true } }))._max.commitmentNo ?? 0) + 1,
    (commitmentNo) => prisma.inspectionCommitment.create({
      data: {
        inspectionId: id, observationId, siteId: i.siteId, commitmentNo, kind: input.kind, description: input.description, ownerId: input.owner_id, dueAt: input.due_at,
        ticketId: input.ticket_id, ticketNumber: number, createdById: userId, updatedById: userId,
      },
    }),
  );
  await trail(i, userId, `commitment ${c.commitmentNo}`, null, `Observation ${o.observationNo}, due ${ymd(c.dueAt)}: ${short(c.description)}`);
  await withdrawApproval(i, userId, `Commitment ${c.commitmentNo} was added`);
  await notifyOwner(i, c, userId);
  return getById(id, userId);
};

export const updateCommitment = async (id: string, commitmentId: string, input: CommitmentUpdateInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'commitments');
  const c = await loadCommitment(id, commitmentId);
  const fixed = commitmentChangeNeedsReason(i.status);
  const reason = (input.reason ?? '').trim();
  if (fixed && (input.kind !== c.kind || input.description !== c.description)) {
    throw refuse('COMMITMENT_FIXED', 'The wording of a commitment cannot be changed after the response has been submitted. Cancel it and add a new one.', 409);
  }
  const dueChanged = input.due_at.getTime() !== c.dueAt.getTime();
  const ownerChanged = input.owner_id !== c.ownerId;
  const ticketChanged = (input.ticket_id ?? null) !== c.ticketId;
  if (fixed && (dueChanged || ownerChanged) && reason.length < 10) throw refuse('REASON_REQUIRED', 'Give a reason of at least 10 characters for changing the owner or the due date.');
  if (ownerChanged) await assertUser(input.owner_id, 'owner');
  const number = ticketChanged ? await ticketNumber(input.ticket_id) : c.ticketNumber;

  const updated = await prisma.inspectionCommitment.update({
    where: { id: commitmentId },
    data: {
      kind: input.kind, description: input.description, ownerId: input.owner_id, dueAt: input.due_at, ticketId: input.ticket_id, ticketNumber: number,
      // A new date starts the reminders again.
      ...(dueChanged ? { lastNoticeKey: null, lastNoticeAt: null } : {}),
      updatedById: userId,
    },
  });
  if (dueChanged) await trail(i, userId, `commitment ${c.commitmentNo} due date`, ymd(c.dueAt), ymd(input.due_at), reason || null);
  if (ownerChanged) {
    const names = await userNames([c.ownerId, input.owner_id]);
    await trail(i, userId, `commitment ${c.commitmentNo} owner`, c.ownerId ? names.get(c.ownerId) ?? null : null, names.get(input.owner_id) ?? null, reason || null);
    await notifyOwner(i, updated, userId);
  }
  if (input.kind !== c.kind || input.description !== c.description || dueChanged) await withdrawApproval(i, userId, `Commitment ${c.commitmentNo} was changed`);
  return getById(id, userId);
};

/** The owner of a commitment may complete it; so may anyone who manages the response. */
export const completeCommitment = async (id: string, commitmentId: string, input: CommitmentCompleteInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'commitments');
  const c = await loadCommitment(id, commitmentId);
  const keys = await getEffectivePermissionKeys(userId);
  if (c.ownerId !== userId && !keys.has('reg_inspection.respond')) throw Forbidden('Only the owner of the commitment, or someone who manages the response, can complete it');
  const completedAt = input.completed_at ?? new Date();
  if (completedAt.getTime() > Date.now() + DAY) throw BadRequest('The completion date cannot be in the future');
  await prisma.inspectionCommitment.update({ where: { id: commitmentId }, data: { status: 'COMPLETED', completedAt, completedById: userId, completionNote: input.completion_note, updatedById: userId } });
  await trail(i, userId, `commitment ${c.commitmentNo}`, 'Open', `Completed ${ymd(completedAt)}`, input.completion_note);
  return getById(id, userId);
};

export const cancelCommitment = async (id: string, commitmentId: string, reason: string, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'commitments');
  const c = await loadCommitment(id, commitmentId);
  await prisma.inspectionCommitment.update({ where: { id: commitmentId }, data: { status: 'CANCELLED', cancelReason: reason, updatedById: userId } });
  await trail(i, userId, `commitment ${c.commitmentNo}`, 'Open', 'Cancelled', reason);
  await withdrawApproval(i, userId, `Commitment ${c.commitmentNo} was cancelled`);
  return getById(id, userId);
};

// ─────────────────────────── Commitment tracker ───────────────────────────

const startOfToday = (now: Date) => new Date(Math.floor(now.getTime() / DAY) * DAY);

/** Commitments across every inspection the user may see. */
export const listCommitments = async (q: CommitmentListInput, userId: string) => {
  const now = new Date();
  const today = startOfToday(now);
  const soon = new Date(today.getTime() + (COMMITMENT_DUE_SOON_DAYS + 1) * DAY);
  const site = siteFilterFor(await resolveSiteScope(userId), q.site_id);
  const and: Prisma.InspectionCommitmentWhereInput[] = [{ inspection: { status: { not: 'CANCELLED' }, ...(q.authority ? { authority: q.authority } : {}) } }];
  if (site) and.push({ siteId: site });
  if (q.kind) and.push({ kind: q.kind });
  if (q.mine) and.push({ ownerId: userId });
  if (q.q) {
    const c = { contains: q.q, mode: 'insensitive' as const };
    and.push({ OR: [{ description: c }, { ticketNumber: c }, { inspection: { inspectionNo: c } }, { inspection: { title: c } }] });
  }
  const base: Prisma.InspectionCommitmentWhereInput = { AND: and };
  const overdue: Prisma.InspectionCommitmentWhereInput = { status: 'OPEN', dueAt: { lt: today } };
  const dueSoon: Prisma.InspectionCommitmentWhereInput = { status: 'OPEN', dueAt: { gte: today, lt: soon } };
  const status: Prisma.InspectionCommitmentWhereInput =
    q.status === 'ALL' ? {} : q.status === 'OVERDUE' ? overdue : q.status === 'DUE_SOON' ? dueSoon : { status: q.status };
  const where: Prisma.InspectionCommitmentWhereInput = { AND: [base, status] };
  const count = (w: Prisma.InspectionCommitmentWhereInput) => prisma.inspectionCommitment.count({ where: { AND: [base, w] } });

  const [rows, total, all, open, late, near, completed, cancelled] = await Promise.all([
    prisma.inspectionCommitment.findMany({
      where, orderBy: [{ dueAt: 'asc' }, { commitmentNo: 'asc' }], skip: (q.page - 1) * q.page_size, take: q.page_size,
      include: {
        inspection: { select: { id: true, inspectionNo: true, title: true, authority: true, status: true } },
        observation: { select: { observationNo: true, classification: true, authorityReference: true } },
      },
    }),
    prisma.inspectionCommitment.count({ where }),
    count({}), count({ status: 'OPEN' }), count(overdue), count(dueSoon), count({ status: 'COMPLETED' }), count({ status: 'CANCELLED' }),
  ]);
  const [names, tickets] = await Promise.all([
    userNames(rows.flatMap((r) => [r.ownerId, r.completedById])),
    describeTickets([...new Set(rows.map((r) => r.ticketId).filter((x): x is string => !!x))]),
  ]);
  return {
    data: rows.map(({ inspection, observation, ...c }) => ({
      ...commitmentOut(c, names, tickets, now),
      inspection: { id: inspection.id, inspection_no: inspection.inspectionNo, title: inspection.title, authority_label: authorityName(inspection.authority), status_name: STATUS_NAMES[inspection.status as InspectionStatus] ?? inspection.status },
      observation: { observation_no: observation.observationNo, classification: observation.classification, classification_name: CLASSIFICATION_NAMES[observation.classification as Classification] ?? observation.classification, authority_reference: observation.authorityReference },
    })),
    total, page: q.page, page_size: q.page_size,
    counts: { ALL: all, OPEN: open, OVERDUE: late, DUE_SOON: near, COMPLETED: completed, CANCELLED: cancelled } as Record<string, number>,
  };
};

export const exportCommitments = async (q: CommitmentListInput, userId: string) => {
  const out = await listCommitments({ ...q, page: 1, page_size: 5000 }, userId);
  await recordAudit({ entityType: ENTITY, entityId: 'commitments', action: 'EXPORT', module: 'QMS', newValue: `${out.data.length} commitments` }, { userId });
  return { data: out.data, capped: out.total > out.data.length };
};

/**
 * Daily sweep: remind the owner of each open commitment at 14, 7 and 1 days
 * before it is due, on the first day it is late and every seventh day after.
 */
export const sweepCommitmentNotices = async (now = new Date()) => {
  const rows = await prisma.inspectionCommitment.findMany({
    where: { status: 'OPEN', inspection: { status: { not: 'CANCELLED' } } },
    include: { inspection: { select: { id: true, inspectionNo: true, title: true } } },
  });
  const owners = new Set((await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.ownerId).filter((x): x is string => !!x))] }, isActive: true }, select: { id: true } })).map((u) => u.id));
  let notices = 0;
  let unaddressed = 0;
  for (const c of rows) {
    const due = commitmentNotice(c, now);
    if (!due) continue;
    if (c.ownerId && owners.has(c.ownerId)) {
      const days = `${due.days} day${due.days === 1 ? '' : 's'}`;
      await notify({
        userId: c.ownerId, type: due.type,
        title: due.type === 'OVERDUE' ? `Inspection commitment overdue by ${days}: ${c.inspection.inspectionNo}` : due.days === 0 ? `Inspection commitment due today: ${c.inspection.inspectionNo}` : `Inspection commitment due in ${days}: ${c.inspection.inspectionNo}`,
        body: `Commitment ${c.commitmentNo} of ${c.inspection.inspectionNo} (${c.inspection.title}), due ${ymd(c.dueAt)}: ${short(c.description, 200)}`,
        entityType: ENTITY, entityId: c.inspection.id,
      });
      notices += 1;
    } else unaddressed += 1;
    // Machine state, written past the audit interceptor so reminders do not fill the record's history.
    // Marked even when nobody could be told, so the step is not retried daily; the commitment still shows as late on screen.
    await prismaBase.inspectionCommitment.update({ where: { id: c.id }, data: { lastNoticeKey: due.key, lastNoticeAt: now } });
  }
  return { checked: rows.length, notices, unaddressed };
};

// ─────────────────────────── Readiness checklist ───────────────────────────

/** Copy the checklist template onto an inspection that has no checklist yet. */
export const startReadiness = async (id: string, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'readiness');
  if (await prisma.inspectionReadinessItem.count({ where: { inspectionId: id } })) throw refuse('CHECKLIST_EXISTS', 'This inspection already has a readiness checklist.', 409);
  await prisma.inspectionReadinessItem.createMany({
    data: DEFAULT_READINESS_TEMPLATE.map((t, n) => ({ inspectionId: id, siteId: i.siteId, area: t.area, item: t.item, sortOrder: n, createdById: userId, updatedById: userId })),
  });
  await trail(i, userId, 'readiness checklist', null, `Started with ${DEFAULT_READINESS_TEMPLATE.length} items`);
  return getById(id, userId);
};

export const addReadinessItem = async (id: string, input: ReadinessCreateInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'readiness');
  await assertUser(input.owner_id, 'owner');
  const last = (await prisma.inspectionReadinessItem.aggregate({ where: { inspectionId: id }, _max: { sortOrder: true } }))._max.sortOrder ?? -1;
  await prisma.inspectionReadinessItem.create({ data: { inspectionId: id, siteId: i.siteId, area: input.area, item: input.item, ownerId: input.owner_id, sortOrder: last + 1, createdById: userId, updatedById: userId } });
  return getById(id, userId);
};

export const updateReadinessItem = async (id: string, itemId: string, input: ReadinessUpdateInput, userId: string) => {
  const i = await load(id, userId);
  assertEditable(i, 'readiness');
  const r: InspectionReadinessItem | null = await prisma.inspectionReadinessItem.findFirst({ where: { id: itemId, inspectionId: id } });
  if (!r) throw NotFound('Checklist item not found');
  const ownerId = blank(keep(input.owner_id, r.ownerId));
  if (ownerId !== r.ownerId) await assertUser(ownerId, 'owner');
  const status = input.status ?? r.status;
  await prisma.inspectionReadinessItem.update({
    where: { id: itemId },
    data: { area: input.area ?? r.area, item: input.item ?? r.item, ownerId, status, evidenceNote: blank(keep(input.evidence_note, r.evidenceNote)), updatedById: userId },
  });
  if (status !== r.status) {
    await trail(i, userId, `readiness: ${short(r.item, 60)}`, READINESS_STATUS_NAMES[r.status as ReadinessStatus] ?? r.status, READINESS_STATUS_NAMES[status as ReadinessStatus] ?? status);
  }
  return getById(id, userId);
};

// ─────────────────────────── Pickers ───────────────────────────

/** Controlled documents, for the "what was provided" picker. Not available when document management is off or the user cannot read it. */
export const lookupDocuments = async (userId: string, q?: string) => {
  try {
    if (!(await moduleActive('dms')) || !(await getEffectivePermissionKeys(userId)).has('document.read')) return { available: false, data: [] };
    const c = q ? { contains: q, mode: 'insensitive' as const } : undefined;
    const rows = await prisma.document.findMany({
      where: { isDeleted: false, ...(c ? { OR: [{ docNumber: c }, { title: c }] } : {}) },
      orderBy: { docNumber: 'asc' }, take: 25, select: { id: true, docNumber: true, title: true, status: true },
    });
    return { available: true, data: rows.map((d) => ({ id: d.id, number: d.docNumber, title: d.title, state: d.status })) };
  } catch {
    return { available: false, data: [] };
  }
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

/** For the routes that hang files and the readiness figures off an inspection: checks the user may see it. */
export const assertReadable = async (id: string, userId: string) => load(id, userId);
export const assertFilesEditable = async (id: string, userId: string) => {
  const i = await load(id, userId);
  if (!canEditSection(i.status, 'files')) throw refuse('SECTION_LOCKED', 'Files cannot be changed on a closed inspection. Reopen it first.', 409);
};
