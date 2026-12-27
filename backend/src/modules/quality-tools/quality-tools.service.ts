/**
 * Quality tools on CAPA, change control and deviation records
 * (docs/PHARMA-feature-completion-plan.md, item 5).
 *
 * Companion data keyed by ticket id: the workflow engine and the ticket tables
 * are not touched. The rules live in quality-tools.rules.ts; this file reads
 * and writes. Every change answers with the whole set of tools of the ticket
 * (`bundle`), so the page always shows one consistent state.
 *
 * Trail: row changes are recorded by the automatic audit interceptor under the
 * row's own model; signatures, overrides and reopenings are also written as
 * entries on the entity `QualityTools` / <ticket id>, with their reason.
 */
import type { Prisma, QtAction, QtEffectivenessCheck } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, NotFound } from '../../lib/httpError';
import { commitSignature, refuse, verifySigner } from '../../lib/lims-kit';
import { recordAudit } from '../../lib/audit';
import { isMissingTable } from '../../lib/feature-setup';
import { describeTickets, userNames } from '../../lib/record-lookups';
import { moduleActive, moduleSnapshot } from '../../lib/modules/state';
import { resolveSiteScope, ticketReadScope } from '../../middleware/permissions';
import { openTicket, readTicket, ticketKind, type TicketAccess, type ToolAccess } from './quality-tools.access';
import {
  ACTION_KINDS_FOR, ACTION_KIND_NAMES, ACTION_SECTION, ACTION_STATUS_NAMES, CAUSE_MARK_NAMES, CLASSES, DEVIATION_QUESTIONS, DISPOSITION_NAMES,
  EFFECTIVENESS_STATE_NAMES, FISHBONE_DEFAULT, FOLLOW_UP_NAMES, IMPACT_AREAS, PANELS, ROOT_CAUSE_CATEGORIES, ROOT_CAUSE_NAMES,
  checkActionMove, checkOverride, checkRecurrenceDecision, checkVerification, classifyChange, classifyDeviation, effectiveClass,
  effectivenessConclusionMissing, effectivenessState, investigationMissing, isActionOverdue, matchRecurrence, monthsBefore, needsEvidence,
  needsVerification, readinessItems, readinessSummary, reviewMissing, rootCauseStepIndex, sectionEditable, unansweredAreas,
  type ActionKind, type ActionStatus, type DeviationAnswers, type Kind, type ReadinessFacts, type Section,
} from './quality-tools.rules';
import type {
  ActionInput, ActionStatusInput, AreaInput, BatchInput, CauseInput, ClassificationInput, ConcludeInput, EffectivenessInput, InvestigationInput,
  OverrideInput, RecurrenceInput, ReviewInput, SignInput, WhyInput,
} from './quality-tools.schema';

/** Entity of the signatures and of the hand-written trail entries: one per ticket. */
export const ENTITY = 'QualityTools';
const ROW_MODELS = ['QtInvestigation', 'QtWhyStep', 'QtFishboneCause', 'QtDeviationAssessment', 'QtBatchImpact', 'QtAction', 'QtImpactArea', 'QtChangeAssessment', 'QtEffectivenessCheck'];

// ─────────────────────────── Reading ───────────────────────────

const loadRows = async (ticketId: string, kind: Kind) => {
  const [investigation, deviation, batches, actions, areas, change, checks] = await Promise.all([
    kind === 'change' ? null : prisma.qtInvestigation.findUnique({
      where: { ticketId },
      include: { whySteps: { where: { removedAt: null }, orderBy: { position: 'asc' } }, causes: { where: { removedAt: null }, orderBy: { createdAt: 'asc' } } },
    }),
    kind === 'deviation' ? prisma.qtDeviationAssessment.findUnique({ where: { ticketId } }) : null,
    kind === 'deviation' ? prisma.qtBatchImpact.findMany({ where: { ticketId, removedAt: null }, orderBy: { createdAt: 'asc' } }) : [],
    prisma.qtAction.findMany({ where: { ticketId, kind: { in: ACTION_KINDS_FOR[kind] } }, orderBy: { createdAt: 'asc' } }),
    kind === 'change' ? prisma.qtImpactArea.findMany({ where: { ticketId } }) : [],
    kind === 'change' ? prisma.qtChangeAssessment.findUnique({ where: { ticketId } }) : null,
    kind === 'capa' ? prisma.qtEffectivenessCheck.findMany({ where: { ticketId }, orderBy: { round: 'asc' } }) : [],
  ]);
  return { investigation, deviation, batches, actions, areas, change, checks };
};
type Rows = Awaited<ReturnType<typeof loadRows>>;

const factsOf = (r: Rows): ReadinessFacts => ({
  investigation: r.investigation,
  deviation: r.deviation,
  batches: r.batches,
  areas: r.areas,
  change: r.change,
  actions: r.actions,
  check: r.checks.length ? r.checks[r.checks.length - 1]! : null,
});

/**
 * What a record still lacks before it should be closed. Read-only and without
 * a permission check, so a workflow stage criterion or a job can call it:
 *
 *   const r = await readinessToClose(ticketId);
 *   if (r.applicable && !r.ready) → block or warn, listing r.missing[].label / .detail
 *
 * A ticket whose record type has no quality tools, or a database where the
 * migration is not applied yet, answers `applicable: false` (nothing to wait for).
 */
export const readinessToClose = async (ticketId: string) => {
  const none = { applicable: false, kind: null as Kind | null, ...readinessSummary([]) };
  try {
    const found = await ticketKind(ticketId);
    if (!found?.kind) return none;
    return { applicable: true, kind: found.kind as Kind | null, ...readinessSummary(readinessItems(found.kind, factsOf(await loadRows(ticketId, found.kind)))) };
  } catch (e) {
    if (isMissingTable(e)) return none;
    throw e;
  }
};

const named = (pairs: Record<string, string>) => Object.entries(pairs).map(([value, label]) => ({ value, label }));

/** What the ticket page needs to decide which tabs to show. Never refuses a ticket for having no tools. */
const contextOf = (a: TicketAccess) => {
  const available = !!a.kind && a.moduleState !== 'off';
  const sections: Section[] = ['investigation', 'classification', 'batches', 'containment', 'recurrence', 'impact', 'plan', 'review', 'actions', 'effectiveness'];
  return {
    ticket_id: a.ticket.id,
    number: a.ticket.number,
    kind: available ? a.kind : null,
    panels: available && a.kind ? PANELS[a.kind] : [],
    module_key: a.moduleKey,
    module_state: a.moduleState,
    closed: a.state.completed,
    rejected: a.state.rejected,
    can_edit: a.canEdit,
    can_sign: a.canSign,
    can_override: a.canOverride,
    /** Which parts this user may change now: permission, licence and the state of the record together. */
    editable: Object.fromEntries(sections.map((s) => [s, a.canEdit && sectionEditable(s, a.state)])) as Record<Section, boolean>,
  };
};

export const context = async (ticketId: string, userId: string) => contextOf(await readTicket(ticketId, userId));

const LISTS = {
  root_cause_categories: named(ROOT_CAUSE_NAMES),
  cause_marks: named(CAUSE_MARK_NAMES),
  fishbone_default: [...FISHBONE_DEFAULT],
  deviation_questions: DEVIATION_QUESTIONS.map((q) => ({ key: q.key, label: q.label })),
  dispositions: named(DISPOSITION_NAMES),
  impact_areas: IMPACT_AREAS.map((x) => ({ key: x.key, label: x.label, hint: x.hint })),
  action_kinds: named(ACTION_KIND_NAMES),
  action_statuses: named(ACTION_STATUS_NAMES),
  follow_ups: named(FOLLOW_UP_NAMES),
  classes: [...CLASSES],
};

const actionOut = (x: QtAction, names: Map<string, string>, a: TicketAccess, now: Date) => {
  const editable = a.canEdit && sectionEditable(ACTION_SECTION[x.kind as ActionKind], a.state);
  return {
    id: x.id, kind: x.kind, kind_name: ACTION_KIND_NAMES[x.kind as ActionKind] ?? x.kind, description: x.description,
    owner_id: x.ownerId, owner_name: x.ownerId ? names.get(x.ownerId) ?? null : null,
    due_date: x.dueDate, status: x.status, status_name: ACTION_STATUS_NAMES[x.status as ActionStatus] ?? x.status,
    overdue: isActionOverdue(x, now), evidence: x.evidence, status_reason: x.statusReason,
    done_at: x.doneAt, done_by_name: x.doneById ? names.get(x.doneById) ?? null : null,
    needs_verification: needsVerification(x.kind), needs_evidence: needsEvidence(x.kind),
    verified_at: x.verifiedAt, verified_by_name: x.verifiedById ? names.get(x.verifiedById) ?? null : null, verification_note: x.verificationNote,
    /** False for the owner and for whoever marked it done: verification is by a second person. */
    can_verify: editable && !checkVerification(x, a.userId),
    created_at: x.createdAt,
  };
};

const checkOut = (c: QtEffectivenessCheck, names: Map<string, string>, now: Date) => {
  const state = effectivenessState(c, now);
  return {
    id: c.id, round: c.round, measure: c.measure, success_criteria: c.successCriteria, due_type: c.dueType, due_date: c.dueDate, after_batches: c.afterBatches,
    result: c.result, conclusion: c.conclusion, follow_up_type: c.followUpType, follow_up_reference: c.followUpReference,
    concluded_at: c.concludedAt, concluded_by_name: c.concludedById ? names.get(c.concludedById) ?? null : null,
    state, state_name: EFFECTIVENESS_STATE_NAMES[state],
  };
};

/** Other deviations of the last 12 months that share the root cause category, equipment, product or area. */
const recurrenceCandidates = async (a: ToolAccess, r: Rows, now: Date) => {
  const subject = { rootCauseCategory: r.investigation?.rootCauseCategory, equipment: r.deviation?.equipment, product: r.deviation?.productName, area: r.deviation?.area };
  if (!Object.values(subject).some((v) => (v ?? '').trim())) return [];
  const since = monthsBefore(now, 12);
  const site = await resolveSiteScope(a.userId);
  const { typeModule } = await moduleSnapshot();
  const typeIds = ticketReadScope(a.keys).typeIds.filter((t) => typeModule.get(t) === a.moduleKey);
  const others = await prisma.ticket.findMany({
    where: {
      id: { not: a.ticket.id }, isDeleted: false, createdAt: { gte: since },
      // Deviations only, and only those this user may read.
      flows: { some: { workflow: { typeId: { in: typeIds } } } },
      ...(site.all ? {} : { OR: [{ siteId: null }, { siteId: { in: site.siteIds } }] }),
    },
    orderBy: { createdAt: 'desc' },
    take: 1000,
    select: { id: true, createdAt: true },
  });
  if (!others.length) return [];
  const ids = others.map((t) => t.id);
  const [devs, invs] = await Promise.all([
    prisma.qtDeviationAssessment.findMany({ where: { ticketId: { in: ids } }, select: { ticketId: true, equipment: true, productName: true, area: true } }),
    prisma.qtInvestigation.findMany({ where: { ticketId: { in: ids } }, select: { ticketId: true, rootCauseCategory: true } }),
  ]);
  const dev = new Map(devs.map((d) => [d.ticketId, d]));
  const inv = new Map(invs.map((i) => [i.ticketId, i]));
  const matches = matchRecurrence(subject, others.map((t) => ({
    ticketId: t.id, occurredAt: t.createdAt,
    rootCauseCategory: inv.get(t.id)?.rootCauseCategory, equipment: dev.get(t.id)?.equipment, product: dev.get(t.id)?.productName, area: dev.get(t.id)?.area,
  })), now).slice(0, 25);
  const described = await describeTickets(matches.map((m) => m.ticketId));
  return matches.map((m) => {
    const t = described.get(m.ticketId);
    return { ticket_id: m.ticketId, number: t?.number ?? null, title: t?.title ?? null, state: t?.state ?? null, raised_at: m.occurredAt, matched_on: m.matchedOn };
  });
};

const build = async (a: ToolAccess) => {
  const now = new Date();
  const r = await loadRows(a.ticket.id, a.kind);
  const names = await userNames([
    r.investigation?.completedById, r.investigation?.reopenedById,
    r.deviation?.classifiedById, r.deviation?.overriddenById, r.deviation?.recurrenceDecidedById,
    ...r.batches.map((b) => b.decidedById),
    ...r.actions.flatMap((x) => [x.ownerId, x.doneById, x.verifiedById]),
    ...r.areas.map((x) => x.assessorId),
    r.change?.overriddenById, r.change?.impactSignedById, r.change?.reviewSignedById,
    ...r.checks.map((c) => c.concludedById),
  ]);
  const name = (id: string | null | undefined) => (id ? names.get(id) ?? null : null);
  const actions = r.actions.map((x) => actionOut(x, names, a, now));
  const has = (p: string) => PANELS[a.kind].includes(p as never);

  const inv = r.investigation;
  const investigation = !has('investigation') ? null : {
    status: inv?.status ?? 'IN_PROGRESS',
    locked: inv?.status === 'COMPLETED',
    fishbone_categories: inv?.fishboneCategories.length ? inv.fishboneCategories : [...FISHBONE_DEFAULT],
    fault_tree_notes: inv?.faultTreeNotes ?? null,
    root_cause_statement: inv?.rootCauseStatement ?? null,
    root_cause_category: inv?.rootCauseCategory ?? null,
    conclusion: inv?.conclusion ?? null,
    completed_at: inv?.completedAt ?? null, completed_by_name: name(inv?.completedById),
    reopened_at: inv?.reopenedAt ?? null, reopen_reason: inv?.reopenReason ?? null, reopen_count: inv?.reopenCount ?? 0,
    why_steps: (inv?.whySteps ?? []).map((s, i, all) => ({ id: s.id, number: i + 1, why: s.why, because: s.because, evidence: s.evidence, is_root_cause: i === rootCauseStepIndex(all.length) })),
    causes: (inv?.causes ?? []).map((c) => ({ id: c.id, category: c.category, cause: c.cause, mark: c.mark, evidence: c.evidence })),
    missing: investigationMissing(inv),
  };

  const d = r.deviation;
  const deviation = !has('deviation') ? null : {
    answers: (d?.answers ?? {}) as DeviationAnswers,
    computed_class: d?.computedClass ?? null,
    computed_reasons: d?.computedReasons ?? [],
    unanswered: classifyDeviation((d?.answers ?? {}) as DeviationAnswers).unanswered,
    override_class: d?.overrideClass ?? null, override_reason: d?.overrideReason ?? null, overridden_at: d?.overriddenAt ?? null, overridden_by_name: name(d?.overriddenById),
    class: effectiveClass(d?.computedClass, d?.overrideClass),
    classified_at: d?.classifiedAt ?? null, classified_by_name: name(d?.classifiedById),
    equipment: d?.equipment ?? null, product_name: d?.productName ?? null, area: d?.area ?? null,
    recurrence: d?.recurrence ?? null, recurrence_justification: d?.recurrenceJustification ?? null,
    recurrence_decided_at: d?.recurrenceDecidedAt ?? null, recurrence_decided_by_name: name(d?.recurrenceDecidedById),
    similar: await recurrenceCandidates(a, r, now),
    batches: r.batches.map((b) => ({
      id: b.id, batch_id: b.batchId, batch_no: b.batchNo, product_id: b.productId, product_name: b.productName,
      disposition: b.disposition, disposition_name: DISPOSITION_NAMES[b.disposition as keyof typeof DISPOSITION_NAMES] ?? b.disposition,
      rationale: b.rationale, decided_at: b.decidedAt, decided_by_name: name(b.decidedById),
    })),
    actions,
  };

  const c = r.change;
  const byArea = new Map(r.areas.map((x) => [x.area, x]));
  const change = !has('change') ? null : {
    areas: IMPACT_AREAS.map((def) => {
      const x = byArea.get(def.key);
      return {
        area: def.key, label: def.label, hint: def.hint,
        impacted: x?.impacted ?? null, assessor_id: x?.assessorId ?? null, assessor_name: name(x?.assessorId), assessment: x?.assessment ?? null,
        detail: x?.detail ?? null, documents: (x?.documents ?? []) as { id: string | null; number: string; title: string | null }[], assessed_at: x?.assessedAt ?? null,
      };
    }),
    unanswered: unansweredAreas(r.areas),
    computed_class: c?.computedClass ?? null, computed_reasons: c?.computedReasons ?? [],
    override_class: c?.overrideClass ?? null, override_reason: c?.overrideReason ?? null, overridden_at: c?.overriddenAt ?? null, overridden_by_name: name(c?.overriddenById),
    class: effectiveClass(c?.computedClass, c?.overrideClass),
    impact_signed_at: c?.impactSignedAt ?? null, impact_signed_by_name: name(c?.impactSignedById),
    impact_reopened_at: c?.impactReopenedAt ?? null, impact_reopen_reason: c?.impactReopenReason ?? null,
    review: {
      effective: c?.reviewEffective ?? null, unintended_effects: c?.reviewUnintendedEffects ?? null, unintended_details: c?.reviewUnintendedDetails ?? null,
      summary: c?.reviewSummary ?? null, signed_at: c?.reviewSignedAt ?? null, signed_by_name: name(c?.reviewSignedById),
      missing: reviewMissing({ effective: c?.reviewEffective, unintendedEffects: c?.reviewUnintendedEffects, unintendedDetails: c?.reviewUnintendedDetails, summary: c?.reviewSummary }),
    },
    actions,
  };

  const last = r.checks[r.checks.length - 1];
  const capa = !has('capa') ? null : {
    actions,
    checks: r.checks.map((x) => checkOut(x, names, now)),
    /** A check can be planned when there is none, or the last one concluded "not effective". */
    can_plan_check: !last || last.conclusion === 'NOT_EFFECTIVE',
  };

  return {
    context: contextOf(a),
    lists: LISTS,
    investigation, deviation, change, capa,
    readiness: readinessSummary(readinessItems(a.kind, factsOf(r))),
  };
};

export const bundle = async (ticketId: string, userId: string) => build(await openTicket(ticketId, userId));

export const readiness = async (ticketId: string, userId: string) => {
  await openTicket(ticketId, userId);
  return readinessToClose(ticketId);
};

// ─────────────────────────── Shared pieces ───────────────────────────

const by = (a: TicketAccess) => ({ createdById: a.userId, updatedById: a.userId });
const base = (a: TicketAccess) => ({ ticketId: a.ticket.id, siteId: a.ticket.siteId, ...by(a) });

/** A hand-written entry on the ticket's quality tools: a decision with its reason. */
const trail = (a: TicketAccess, field: string, oldValue: string | null, newValue: string | null, reason: string | null) =>
  recordAudit({ entityType: ENTITY, entityId: a.ticket.id, entityLabel: a.ticket.number, action: 'UPDATE', module: 'QMS', field, oldValue, newValue, reason }, { userId: a.userId });

const sign = async (a: TicketAccess, meaning: string, input: SignInput) => {
  const signer = await verifySigner({ credential: input.credential, reason: input.reason, entityType: ENTITY, entityId: a.ticket.id, meaning }, a.userId);
  return () => commitSignature({ entityType: ENTITY, entityId: a.ticket.id, meaning, reason: input.reason }, signer);
};

// ─────────────────────────── Investigation ───────────────────────────

const investigationOf = async (a: ToolAccess, forWrite = true) => {
  const found = await prisma.qtInvestigation.findUnique({ where: { ticketId: a.ticket.id } });
  const inv = found ?? await prisma.qtInvestigation.create({ data: { ...base(a), fishboneCategories: [...FISHBONE_DEFAULT] } });
  if (forWrite && inv.status === 'COMPLETED') throw refuse('INVESTIGATION_SIGNED', 'The investigation is signed. Reopen it, with a reason, to change it.', 409);
  return inv;
};

export const saveInvestigation = async (ticketId: string, input: InvestigationInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'investigation', section: 'investigation' });
  const inv = await investigationOf(a);
  const data: Prisma.QtInvestigationUpdateInput = { updatedById: userId };
  if (input.root_cause_statement !== undefined) data.rootCauseStatement = input.root_cause_statement;
  if (input.root_cause_category !== undefined) data.rootCauseCategory = input.root_cause_category;
  if (input.conclusion !== undefined) data.conclusion = input.conclusion;
  if (input.fault_tree_notes !== undefined) data.faultTreeNotes = input.fault_tree_notes;
  if (input.fishbone_categories) {
    const next = [...new Set(input.fishbone_categories)];
    if (next.length < 2) throw BadRequest('A fishbone needs at least two different branches');
    const used = await prisma.qtFishboneCause.findMany({ where: { investigationId: inv.id, removedAt: null }, select: { category: true } });
    const orphan = [...new Set(used.map((u) => u.category))].filter((cat) => !next.includes(cat));
    if (orphan.length) throw refuse('BRANCH_IN_USE', `Move or remove the causes on "${orphan.join('", "')}" before taking that branch away.`, 409);
    data.fishboneCategories = next;
  }
  await prisma.qtInvestigation.update({ where: { id: inv.id }, data });
  return build(a);
};

export const addWhy = async (ticketId: string, input: WhyInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'investigation', section: 'investigation' });
  const inv = await investigationOf(a);
  const last = await prisma.qtWhyStep.findFirst({ where: { investigationId: inv.id }, orderBy: { position: 'desc' }, select: { position: true } });
  await prisma.qtWhyStep.create({ data: { ...base(a), investigationId: inv.id, position: (last?.position ?? 0) + 1, why: input.why, because: input.because, evidence: input.evidence } });
  return build(a);
};

const whyOf = async (a: ToolAccess, rowId: string) => {
  await investigationOf(a);
  const row = await prisma.qtWhyStep.findFirst({ where: { id: rowId, ticketId: a.ticket.id, removedAt: null } });
  if (!row) throw NotFound('Step not found');
  return row;
};

export const updateWhy = async (ticketId: string, rowId: string, input: WhyInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'investigation', section: 'investigation' });
  const row = await whyOf(a, rowId);
  await prisma.qtWhyStep.update({ where: { id: row.id }, data: { why: input.why, because: input.because, evidence: input.evidence, updatedById: userId } });
  return build(a);
};

/** The step leaves the chain; its row and its history stay. */
export const removeWhy = async (ticketId: string, rowId: string, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'investigation', section: 'investigation' });
  const row = await whyOf(a, rowId);
  await prisma.qtWhyStep.update({ where: { id: row.id }, data: { removedAt: new Date(), removedById: userId, updatedById: userId } });
  return build(a);
};

const assertBranch = (categories: string[], category: string) => {
  if (!categories.includes(category)) throw BadRequest(`"${category}" is not a branch of this fishbone`);
};

export const addCause = async (ticketId: string, input: CauseInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'investigation', section: 'investigation' });
  const inv = await investigationOf(a);
  assertBranch(inv.fishboneCategories, input.category);
  await prisma.qtFishboneCause.create({ data: { ...base(a), investigationId: inv.id, category: input.category, cause: input.cause, mark: input.mark, evidence: input.evidence } });
  return build(a);
};

const causeOf = async (a: ToolAccess, rowId: string) => {
  const inv = await investigationOf(a);
  const row = await prisma.qtFishboneCause.findFirst({ where: { id: rowId, ticketId: a.ticket.id, removedAt: null } });
  if (!row) throw NotFound('Cause not found');
  return { inv, row };
};

export const updateCause = async (ticketId: string, rowId: string, input: CauseInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'investigation', section: 'investigation' });
  const { inv, row } = await causeOf(a, rowId);
  assertBranch(inv.fishboneCategories, input.category);
  await prisma.qtFishboneCause.update({ where: { id: row.id }, data: { category: input.category, cause: input.cause, mark: input.mark, evidence: input.evidence, updatedById: userId } });
  return build(a);
};

export const removeCause = async (ticketId: string, rowId: string, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'investigation', section: 'investigation' });
  const { row } = await causeOf(a, rowId);
  await prisma.qtFishboneCause.update({ where: { id: row.id }, data: { removedAt: new Date(), removedById: userId, updatedById: userId } });
  return build(a);
};

/** Sign the investigation as completed. Checked first, signature verified next, then written. */
export const completeInvestigation = async (ticketId: string, input: SignInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'investigation', section: 'investigation', sign: true });
  const inv = await investigationOf(a);
  const missing = investigationMissing(inv);
  if (missing.length) throw refuse('RECORD_INCOMPLETE', `Before the investigation can be signed: ${missing.join('; ')}.`);
  const commit = await sign(a, 'Investigation completed', input);
  await prisma.qtInvestigation.update({ where: { id: inv.id }, data: { status: 'COMPLETED', completedAt: new Date(), completedById: userId, updatedById: userId } });
  const signatureId = await commit();
  await prisma.qtInvestigation.update({ where: { id: inv.id }, data: { signatureId } });
  return build(a);
};

export const reopenInvestigation = async (ticketId: string, reason: string, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'investigation', section: 'investigation', sign: true });
  const inv = await investigationOf(a, false);
  if (inv.status !== 'COMPLETED') throw refuse('NOT_SIGNED', 'The investigation is not signed, so there is nothing to reopen.', 409);
  await prisma.qtInvestigation.update({
    where: { id: inv.id },
    data: { status: 'IN_PROGRESS', reopenedAt: new Date(), reopenedById: userId, reopenReason: reason, reopenCount: { increment: 1 }, updatedById: userId },
  });
  await trail(a, 'investigation', 'Completed', 'Reopened', reason);
  return build(a);
};

// ─────────────────────────── Deviation ───────────────────────────

const deviationOf = async (a: ToolAccess) =>
  (await prisma.qtDeviationAssessment.findUnique({ where: { ticketId: a.ticket.id } })) ?? prisma.qtDeviationAssessment.create({ data: base(a) });

export const saveClassification = async (ticketId: string, input: ClassificationInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'deviation', section: 'classification' });
  const d = await deviationOf(a);
  const answers = { ...((d.answers ?? {}) as DeviationAnswers), ...input.answers };
  const result = classifyDeviation(answers);
  const changed = result.class !== d.computedClass;
  await prisma.qtDeviationAssessment.update({
    where: { id: d.id },
    data: {
      answers: answers as Prisma.InputJsonValue, computedClass: result.class, computedReasons: result.reasons, updatedById: userId,
      ...(changed ? { classifiedAt: result.class ? new Date() : null, classifiedById: result.class ? userId : null } : {}),
      // An override was a judgement on the earlier result: it does not carry over to a different one.
      ...(changed && d.overrideClass ? { overrideClass: null, overrideReason: null, overriddenAt: null, overriddenById: null } : {}),
    },
  });
  if (changed && d.overrideClass) await trail(a, 'classification override', d.overrideClass, 'withdrawn', 'The answers changed and the computed classification is now different.');
  return build(a);
};

export const overrideDeviationClass = async (ticketId: string, input: OverrideInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'deviation', section: 'classification', override: true });
  const d = await deviationOf(a);
  const refusal = checkOverride(d.computedClass, input.class, input.reason);
  if (refusal) throw refuse('OVERRIDE_REFUSED', refusal);
  await prisma.qtDeviationAssessment.update({ where: { id: d.id }, data: { overrideClass: input.class, overrideReason: input.reason, overriddenAt: new Date(), overriddenById: userId, updatedById: userId } });
  await trail(a, 'classification override', effectiveClass(d.computedClass, d.overrideClass), input.class, input.reason);
  return build(a);
};

export const withdrawDeviationOverride = async (ticketId: string, reason: string, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'deviation', section: 'classification', override: true });
  const d = await deviationOf(a);
  if (!d.overrideClass) throw refuse('NO_OVERRIDE', 'There is no override to withdraw.', 409);
  await prisma.qtDeviationAssessment.update({ where: { id: d.id }, data: { overrideClass: null, overrideReason: null, overriddenAt: null, overriddenById: null, updatedById: userId } });
  await trail(a, 'classification override', d.overrideClass, d.computedClass, reason);
  return build(a);
};

export const saveRecurrence = async (ticketId: string, input: RecurrenceInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'deviation', section: 'recurrence' });
  const d = await deviationOf(a);
  const data: Prisma.QtDeviationAssessmentUpdateInput = { updatedById: userId };
  if (input.equipment !== undefined) data.equipment = input.equipment;
  if (input.product_name !== undefined) data.productName = input.product_name;
  if (input.area !== undefined) data.area = input.area;
  if (typeof input.recurrence === 'boolean') {
    const refusal = checkRecurrenceDecision(input.recurrence, input.recurrence_justification);
    if (refusal) throw BadRequest(refusal);
    Object.assign(data, { recurrence: input.recurrence, recurrenceJustification: input.recurrence_justification });
    if (input.recurrence !== d.recurrence || !d.recurrenceDecidedAt) Object.assign(data, { recurrenceDecidedAt: new Date(), recurrenceDecidedById: userId });
  }
  await prisma.qtDeviationAssessment.update({ where: { id: d.id }, data });
  return build(a);
};

const batchData = (input: BatchInput, userId: string, was?: { disposition: string }) => ({
  batchId: input.batch_id, batchNo: input.batch_no, productId: input.product_id, productName: input.product_name,
  disposition: input.disposition, rationale: input.rationale, updatedById: userId,
  ...(input.disposition !== (was?.disposition ?? 'PENDING')
    ? { decidedAt: input.disposition === 'PENDING' ? null : new Date(), decidedById: input.disposition === 'PENDING' ? null : userId }
    : {}),
});

export const addBatch = async (ticketId: string, input: BatchInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'deviation', section: 'batches' });
  const dup = await prisma.qtBatchImpact.findFirst({ where: { ticketId, removedAt: null, batchNo: { equals: input.batch_no, mode: 'insensitive' } }, select: { id: true } });
  if (dup) throw refuse('ALREADY_LISTED', `Batch ${input.batch_no} is already on the list.`, 409);
  await prisma.qtBatchImpact.create({ data: { ...base(a), ...batchData(input, userId) } });
  return build(a);
};

const batchOf = async (a: ToolAccess, rowId: string) => {
  const row = await prisma.qtBatchImpact.findFirst({ where: { id: rowId, ticketId: a.ticket.id, removedAt: null } });
  if (!row) throw NotFound('Batch not found on this record');
  return row;
};

export const updateBatch = async (ticketId: string, rowId: string, input: BatchInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'deviation', section: 'batches' });
  const row = await batchOf(a, rowId);
  await prisma.qtBatchImpact.update({ where: { id: row.id }, data: batchData(input, userId, row) });
  return build(a);
};

export const removeBatch = async (ticketId: string, rowId: string, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'deviation', section: 'batches' });
  const row = await batchOf(a, rowId);
  await prisma.qtBatchImpact.update({ where: { id: row.id }, data: { removedAt: new Date(), removedById: userId, updatedById: userId } });
  return build(a);
};

// ─────────────────────────── Actions (all kinds) ───────────────────────────

const assertUser = async (id: string | null | undefined, what: string) => {
  if (!id) return;
  if (!(await prisma.user.findFirst({ where: { id, isActive: true }, select: { id: true } }))) throw BadRequest(`The selected ${what} was not found`);
};

export const addAction = async (ticketId: string, input: ActionInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { section: ACTION_SECTION[input.kind] });
  if (!ACTION_KINDS_FOR[a.kind].includes(input.kind)) throw BadRequest('This kind of action does not belong on this type of record');
  await assertUser(input.owner_id, 'owner');
  await prisma.qtAction.create({ data: { ...base(a), kind: input.kind, description: input.description, ownerId: input.owner_id, dueDate: input.due_date ?? null, evidence: input.evidence } });
  return build(a);
};

const actionOf = async (ticketId: string, rowId: string, userId: string) => {
  const row = await prisma.qtAction.findFirst({ where: { id: rowId, ticketId } });
  // The access check runs even when the row is missing, so a ticket the user cannot read never says whether a row exists.
  const a = await openTicket(ticketId, userId, { section: row ? ACTION_SECTION[row.kind as ActionKind] : 'actions' });
  if (!row || !ACTION_KINDS_FOR[a.kind].includes(row.kind as ActionKind)) throw NotFound('Action not found');
  return { a, row };
};

export const updateAction = async (ticketId: string, rowId: string, input: ActionInput, userId: string) => {
  const { a, row } = await actionOf(ticketId, rowId, userId);
  if (row.status === 'DONE' || row.status === 'CANCELLED') throw refuse('ACTION_CLOSED', 'An action that is done or cancelled cannot be edited. Set it back to in progress first.', 409);
  if (!ACTION_KINDS_FOR[a.kind].includes(input.kind)) throw BadRequest('This kind of action does not belong on this type of record');
  await assertUser(input.owner_id, 'owner');
  await prisma.qtAction.update({
    where: { id: row.id },
    data: { kind: input.kind, description: input.description, ownerId: input.owner_id, dueDate: input.due_date ?? null, evidence: input.evidence, updatedById: userId },
  });
  return build(a);
};

export const setActionStatus = async (ticketId: string, rowId: string, input: ActionStatusInput, userId: string) => {
  const { a, row } = await actionOf(ticketId, rowId, userId);
  const refusal = checkActionMove(row, input.status, input);
  if (refusal) throw refuse(refusal.code, refusal.message, refusal.code === 'TRANSITION_NOT_ALLOWED' || refusal.code === 'ACTION_VERIFIED' ? 409 : 400);
  const done = input.status === 'DONE';
  if (done && input.done_at && input.done_at.getTime() > Date.now() + 60_000) throw BadRequest('The done time cannot be in the future');
  await prisma.qtAction.update({
    where: { id: row.id },
    data: {
      status: input.status, statusReason: input.reason, updatedById: userId,
      ...(input.evidence ? { evidence: input.evidence } : {}),
      doneAt: done ? input.done_at ?? new Date() : null,
      doneById: done ? userId : null,
    },
  });
  return build(a);
};

/** Verification by a second person: refused for the owner and for whoever marked the action done. */
export const verifyAction = async (ticketId: string, rowId: string, note: string, userId: string) => {
  const { a, row } = await actionOf(ticketId, rowId, userId);
  const refusal = checkVerification(row, userId);
  if (refusal) throw refuse(refusal.code, refusal.message, refusal.code === 'SAME_PERSON' ? 403 : 409);
  await prisma.qtAction.update({ where: { id: row.id }, data: { verifiedAt: new Date(), verifiedById: userId, verificationNote: note, updatedById: userId } });
  return build(a);
};

// ─────────────────────────── Change control ───────────────────────────

const changeOf = async (a: ToolAccess) =>
  (await prisma.qtChangeAssessment.findUnique({ where: { ticketId: a.ticket.id } })) ?? prisma.qtChangeAssessment.create({ data: base(a) });

export const saveArea = async (ticketId: string, area: string, input: AreaInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'change', section: 'impact' });
  const c = await changeOf(a);
  if (c.impactSignedAt) throw refuse('IMPACT_SIGNED', 'The impact assessment is signed. Reopen it, with a reason, to change it.', 409);
  // Whoever answers an area is its assessor unless another person is named.
  const assessorId = input.assessor_id ?? (input.impacted ? userId : null);
  await assertUser(assessorId, 'assessor');
  const data = {
    impacted: input.impacted ?? null, assessorId, assessment: input.assessment, detail: input.detail,
    documents: (input.documents ?? []) as Prisma.InputJsonValue, assessedAt: input.impacted ? new Date() : null, updatedById: userId,
  };
  const row = await prisma.qtImpactArea.findUnique({ where: { ticketId_area: { ticketId, area } }, select: { id: true } });
  if (row) await prisma.qtImpactArea.update({ where: { id: row.id }, data });
  else await prisma.qtImpactArea.create({ data: { ...base(a), area, ...data } });

  const result = classifyChange(await prisma.qtImpactArea.findMany({ where: { ticketId }, select: { area: true, impacted: true } }));
  if (result.class !== c.computedClass || result.reasons.join('|') !== c.computedReasons.join('|')) {
    const dropOverride = result.class !== c.computedClass && !!c.overrideClass;
    await prisma.qtChangeAssessment.update({
      where: { id: c.id },
      data: {
        computedClass: result.class, computedReasons: result.reasons, updatedById: userId,
        ...(dropOverride ? { overrideClass: null, overrideReason: null, overriddenAt: null, overriddenById: null } : {}),
      },
    });
    if (dropOverride) await trail(a, 'classification override', c.overrideClass, 'withdrawn', 'The assessment changed and the computed classification is now different.');
  }
  return build(a);
};

export const signImpact = async (ticketId: string, input: SignInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'change', section: 'impact', sign: true });
  const c = await changeOf(a);
  if (c.impactSignedAt) throw refuse('IMPACT_SIGNED', 'The impact assessment is already signed.', 409);
  const open = unansweredAreas(await prisma.qtImpactArea.findMany({ where: { ticketId } }));
  if (open.length) throw refuse('RECORD_INCOMPLETE', `Every area must be answered before the assessment is signed. Still open: ${open.map((o) => `${o.label} (${o.missing})`).join('; ')}.`);
  const commit = await sign(a, 'Impact assessment approved', input);
  await prisma.qtChangeAssessment.update({ where: { id: c.id }, data: { impactSignedAt: new Date(), impactSignedById: userId, updatedById: userId } });
  await prisma.qtChangeAssessment.update({ where: { id: c.id }, data: { impactSignatureId: await commit() } });
  return build(a);
};

export const reopenImpact = async (ticketId: string, reason: string, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'change', section: 'impact', sign: true });
  const c = await changeOf(a);
  if (!c.impactSignedAt) throw refuse('NOT_SIGNED', 'The impact assessment is not signed, so there is nothing to reopen.', 409);
  if (c.reviewSignedAt) throw refuse('REVIEW_SIGNED', 'The post-implementation review is signed: the impact assessment can no longer be reopened.', 409);
  await prisma.qtChangeAssessment.update({
    where: { id: c.id },
    data: { impactSignedAt: null, impactSignedById: null, impactSignatureId: null, impactReopenedAt: new Date(), impactReopenReason: reason, updatedById: userId },
  });
  await trail(a, 'impact assessment', 'Signed', 'Reopened', reason);
  return build(a);
};

export const overrideChangeClass = async (ticketId: string, input: OverrideInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'change', section: 'impact', override: true });
  const c = await changeOf(a);
  const refusal = checkOverride(c.computedClass, input.class, input.reason);
  if (refusal) throw refuse('OVERRIDE_REFUSED', refusal);
  await prisma.qtChangeAssessment.update({ where: { id: c.id }, data: { overrideClass: input.class, overrideReason: input.reason, overriddenAt: new Date(), overriddenById: userId, updatedById: userId } });
  await trail(a, 'classification override', effectiveClass(c.computedClass, c.overrideClass), input.class, input.reason);
  return build(a);
};

export const withdrawChangeOverride = async (ticketId: string, reason: string, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'change', section: 'impact', override: true });
  const c = await changeOf(a);
  if (!c.overrideClass) throw refuse('NO_OVERRIDE', 'There is no override to withdraw.', 409);
  await prisma.qtChangeAssessment.update({ where: { id: c.id }, data: { overrideClass: null, overrideReason: null, overriddenAt: null, overriddenById: null, updatedById: userId } });
  await trail(a, 'classification override', c.overrideClass, c.computedClass, reason);
  return build(a);
};

export const saveReview = async (ticketId: string, input: ReviewInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'change', section: 'review' });
  const c = await changeOf(a);
  if (c.reviewSignedAt) throw refuse('REVIEW_SIGNED', 'The post-implementation review is signed and can no longer be changed.', 409);
  await prisma.qtChangeAssessment.update({
    where: { id: c.id },
    data: {
      reviewEffective: input.effective ?? null, reviewUnintendedEffects: input.unintended_effects ?? null,
      reviewUnintendedDetails: input.unintended_effects ? input.unintended_details : null, reviewSummary: input.summary, updatedById: userId,
    },
  });
  return build(a);
};

export const signReview = async (ticketId: string, input: SignInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'change', section: 'review', sign: true });
  const c = await changeOf(a);
  if (c.reviewSignedAt) throw refuse('REVIEW_SIGNED', 'The post-implementation review is already signed.', 409);
  const missing = [
    ...(c.impactSignedAt ? [] : ['sign the impact assessment']),
    ...reviewMissing({ effective: c.reviewEffective, unintendedEffects: c.reviewUnintendedEffects, unintendedDetails: c.reviewUnintendedDetails, summary: c.reviewSummary }),
  ];
  if (missing.length) throw refuse('RECORD_INCOMPLETE', `Before the review can be signed: ${missing.join('; ')}.`);
  const commit = await sign(a, c.reviewEffective ? 'Post-implementation review: change effective' : 'Post-implementation review: change not effective', input);
  await prisma.qtChangeAssessment.update({ where: { id: c.id }, data: { reviewSignedAt: new Date(), reviewSignedById: userId, updatedById: userId } });
  await prisma.qtChangeAssessment.update({ where: { id: c.id }, data: { reviewSignatureId: await commit() } });
  return build(a);
};

// ─────────────────────────── CAPA effectiveness ───────────────────────────

const checkData = (input: EffectivenessInput, userId: string) => ({
  measure: input.measure, successCriteria: input.success_criteria, dueType: input.due_type ?? null,
  dueDate: input.due_type === 'DATE' ? input.due_date ?? null : null,
  afterBatches: input.due_type === 'BATCHES' ? input.after_batches ?? null : null,
  result: input.result, updatedById: userId,
});

/** Plan a check: the first one, or the next round after one that concluded "not effective". */
export const planCheck = async (ticketId: string, input: EffectivenessInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'capa', section: 'effectiveness' });
  const last = await prisma.qtEffectivenessCheck.findFirst({ where: { ticketId }, orderBy: { round: 'desc' } });
  if (last && !last.conclusion) throw refuse('CHECK_OPEN', 'There is already an effectiveness check that has not been concluded.', 409);
  if (last?.conclusion === 'EFFECTIVE') throw refuse('CHECK_EFFECTIVE', 'The effectiveness check concluded "effective": no further check is needed.', 409);
  await prisma.qtEffectivenessCheck.create({ data: { ...base(a), round: (last?.round ?? 0) + 1, ...checkData(input, userId) } });
  return build(a);
};

const checkOf = async (a: ToolAccess, rowId: string) => {
  const row = await prisma.qtEffectivenessCheck.findFirst({ where: { id: rowId, ticketId: a.ticket.id } });
  if (!row) throw NotFound('Effectiveness check not found');
  if (row.conclusion) throw refuse('CHECK_CONCLUDED', 'This effectiveness check is signed and can no longer be changed.', 409);
  return row;
};

export const updateCheck = async (ticketId: string, rowId: string, input: EffectivenessInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'capa', section: 'effectiveness' });
  const row = await checkOf(a, rowId);
  await prisma.qtEffectivenessCheck.update({ where: { id: row.id }, data: checkData(input, userId) });
  return build(a);
};

export const concludeCheck = async (ticketId: string, rowId: string, input: ConcludeInput, userId: string) => {
  const a = await openTicket(ticketId, userId, { panel: 'capa', section: 'effectiveness', sign: true });
  const row = await checkOf(a, rowId);
  const followUp = input.conclusion === 'NOT_EFFECTIVE' ? { type: input.follow_up_type ?? null, reference: input.follow_up_reference } : { type: null, reference: null };
  const missing = effectivenessConclusionMissing(row, input.conclusion, followUp);
  if (missing.length) throw refuse('RECORD_INCOMPLETE', `Before the check can be concluded: ${missing.join('; ')}.`);
  const commit = await sign(a, input.conclusion === 'EFFECTIVE' ? 'Effectiveness check: effective' : 'Effectiveness check: not effective', input);
  await prisma.qtEffectivenessCheck.update({
    where: { id: row.id },
    data: { conclusion: input.conclusion, followUpType: followUp.type, followUpReference: followUp.reference, concludedAt: new Date(), concludedById: userId, updatedById: userId },
  });
  await prisma.qtEffectivenessCheck.update({ where: { id: row.id }, data: { signatureId: await commit() } });
  return build(a);
};

// ─────────────────────────── History and signatures ───────────────────────────

export const history = async (ticketId: string, userId: string) => {
  const a = await openTicket(ticketId, userId);
  const where = { ticketId: a.ticket.id };
  const select = { id: true };
  const ids = (await Promise.all([
    prisma.qtInvestigation.findMany({ where, select }), prisma.qtWhyStep.findMany({ where, select }), prisma.qtFishboneCause.findMany({ where, select }),
    prisma.qtDeviationAssessment.findMany({ where, select }), prisma.qtBatchImpact.findMany({ where, select }), prisma.qtAction.findMany({ where, select }),
    prisma.qtImpactArea.findMany({ where, select }), prisma.qtChangeAssessment.findMany({ where, select }), prisma.qtEffectivenessCheck.findMany({ where, select }),
  ])).flat().map((r) => r.id);
  const [entries, signatures] = await Promise.all([
    prisma.auditTrailEntry.findMany({
      where: { OR: [{ entityType: ENTITY, entityId: a.ticket.id }, ...(ids.length ? [{ entityType: { in: ROW_MODELS }, entityId: { in: ids } }] : [])] },
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: { id: true, entityType: true, action: true, field: true, oldValue: true, newValue: true, reason: true, userName: true, userRole: true, createdAt: true },
    }),
    prisma.eSignature.findMany({
      where: { entityType: ENTITY, entityId: a.ticket.id },
      orderBy: { signedAt: 'asc' },
      select: { id: true, meaning: true, userName: true, signedAt: true, invalidatedAt: true, auditEntryId: true },
    }),
  ]);
  const signed = await prisma.auditTrailEntry.findMany({ where: { id: { in: signatures.map((s) => s.auditEntryId).filter((x): x is string => !!x) } }, select: { id: true, reason: true } });
  const reasons = new Map(signed.map((e) => [e.id, e.reason]));
  return {
    entries: entries.map((e) => ({ id: e.id, part: e.entityType, action: e.action, field: e.field, old_value: e.oldValue, new_value: e.newValue, reason: e.reason, user_name: e.userName, user_role: e.userRole, created_at: e.createdAt })),
    signatures: signatures.map((s) => ({ id: s.id, meaning: s.meaning, user_name: s.userName, signed_at: s.signedAt, invalidated_at: s.invalidatedAt, reason: s.auditEntryId ? reasons.get(s.auditEntryId) ?? null : null })),
  };
};

// ─────────────────────────── Pickers ───────────────────────────

/** Controlled documents for the "documents" impact area. Not available when DMS is off or the user cannot read documents. */
export const lookupDocuments = async (userId: string, keys: Set<string>, q?: string) => {
  try {
    if (!keys.has('document.read') || !(await moduleActive('dms'))) return { available: false, data: [] };
    const contains = (s: string) => ({ contains: s, mode: 'insensitive' as const });
    const rows = await prisma.document.findMany({
      where: { isDeleted: false, ...(q ? { OR: [{ docNumber: contains(q) }, { title: contains(q) }] } : {}) },
      orderBy: { docNumber: 'asc' },
      take: 25,
      select: { id: true, docNumber: true, title: true, status: true },
    });
    return { available: true, data: rows.map((d) => ({ id: d.id, number: d.docNumber, title: d.title, state: d.status as string })) };
  } catch {
    return { available: false, data: [] };
  }
};
