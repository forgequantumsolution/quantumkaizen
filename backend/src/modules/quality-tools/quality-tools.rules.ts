/**
 * Quality tools on CAPA, change control and deviation records: the rules.
 *
 * Pure: no database and no clock of its own, so every branch is covered by
 * unit tests (tests/unit/quality-tools.test.ts). The service reads the rows and
 * asks here what they mean.
 */

// ─────────────────────────── Which record gets which panels ───────────────────────────

export type Kind = 'deviation' | 'capa' | 'change';
export type Panel = 'investigation' | 'deviation' | 'change' | 'capa';

/** Licensed sub-module of the ticket's workflow type → the kind of record it is. */
export const KIND_BY_MODULE: Record<string, Kind> = {
  'qms.deviation': 'deviation',
  'qms.capa': 'capa',
  'qms.change_control': 'change',
};

export const PANELS: Record<Kind, Panel[]> = {
  deviation: ['investigation', 'deviation'],
  capa: ['investigation', 'capa'],
  change: ['change'],
};

export const kindForModule = (moduleKey: string | null | undefined): Kind | null => (moduleKey ? KIND_BY_MODULE[moduleKey] ?? null : null);
export const panelsForModule = (moduleKey: string | null | undefined): Panel[] => {
  const kind = kindForModule(moduleKey);
  return kind ? PANELS[kind] : [];
};

// ─────────────────────────── What may still be edited ───────────────────────────

export type Section =
  | 'investigation' | 'classification' | 'batches' | 'containment' | 'recurrence'
  | 'impact' | 'plan' | 'review' | 'actions' | 'effectiveness';

export interface TicketState { completed: boolean; rejected: boolean }

/** Recorded after the record itself is closed: the post-implementation review and the effectiveness check. */
const AFTER_CLOSURE: Section[] = ['review', 'effectiveness'];

/** A rejected record is frozen; a closed one accepts only the checks that are made after closure. */
export const sectionEditable = (section: Section, t: TicketState): boolean => {
  if (t.rejected) return false;
  if (t.completed) return AFTER_CLOSURE.includes(section);
  return true;
};

// ─────────────────────────── Lists ───────────────────────────

export const CLASSES = ['CRITICAL', 'MAJOR', 'MINOR'] as const;
export type QualityClass = (typeof CLASSES)[number];

/** The 6M of a fishbone diagram. A record may use its own list instead. */
export const FISHBONE_DEFAULT = ['Man', 'Machine', 'Method', 'Material', 'Measurement', 'Environment'] as const;
export const FISHBONE_MAX_CATEGORIES = 8;
export const CAUSE_MARKS = ['CONTRIBUTING', 'ROOT', 'RULED_OUT'] as const;
export type CauseMark = (typeof CAUSE_MARKS)[number];
export const CAUSE_MARK_NAMES: Record<CauseMark, string> = { CONTRIBUTING: 'Contributing', ROOT: 'Root cause', RULED_OUT: 'Ruled out' };

export const ROOT_CAUSE_CATEGORIES = [
  'HUMAN_ERROR', 'PROCEDURE', 'TRAINING', 'EQUIPMENT', 'MATERIAL', 'METHOD', 'MEASUREMENT', 'ENVIRONMENT',
  'DESIGN', 'SUPPLIER', 'COMPUTER_SYSTEM', 'NOT_DETERMINED',
] as const;
export type RootCauseCategory = (typeof ROOT_CAUSE_CATEGORIES)[number];
export const ROOT_CAUSE_NAMES: Record<RootCauseCategory, string> = {
  HUMAN_ERROR: 'Human error', PROCEDURE: 'Procedure or instruction', TRAINING: 'Training', EQUIPMENT: 'Equipment or facility',
  MATERIAL: 'Material', METHOD: 'Process or method', MEASUREMENT: 'Measurement or testing', ENVIRONMENT: 'Environment',
  DESIGN: 'Design', SUPPLIER: 'Supplier', COMPUTER_SYSTEM: 'Computer system', NOT_DETERMINED: 'Not determined',
};

export const DISPOSITIONS = ['PENDING', 'NO_IMPACT', 'HOLD', 'REJECT', 'REWORK'] as const;
export type Disposition = (typeof DISPOSITIONS)[number];
export const DISPOSITION_NAMES: Record<Disposition, string> = { PENDING: 'Not decided', NO_IMPACT: 'No impact', HOLD: 'Hold', REJECT: 'Reject', REWORK: 'Rework' };

// ─────────────────────────── Investigation ───────────────────────────

export interface InvestigationFacts {
  status?: string | null;
  rootCauseStatement?: string | null;
  rootCauseCategory?: string | null;
  conclusion?: string | null;
}

const filled = (s: string | null | undefined, min = 1) => (s ?? '').trim().length >= min;

/** What an investigation still lacks before it can be signed as completed. */
export const investigationMissing = (i: InvestigationFacts | null | undefined): string[] => {
  const missing: string[] = [];
  if (!filled(i?.rootCauseStatement, 10)) missing.push('write the root cause statement');
  if (!filled(i?.rootCauseCategory)) missing.push('choose the root cause category');
  if (!filled(i?.conclusion, 10)) missing.push('write the investigation conclusion');
  return missing;
};

/** In a 5-why chain the last answer is the root cause. */
export const rootCauseStepIndex = (count: number): number => (count > 0 ? count - 1 : -1);

// ─────────────────────────── Deviation classification ───────────────────────────

export const DEVIATION_QUESTIONS = [
  { key: 'patient_safety', label: 'Could it affect patient safety?' },
  { key: 'product_quality', label: 'Could it affect product quality (identity, strength, purity, sterility)?' },
  { key: 'data_integrity', label: 'Does it affect the integrity of GxP data or records?' },
  { key: 'regulatory_filing', label: 'Does it depart from a registered detail or a regulatory commitment?' },
  { key: 'validated_state', label: 'Does it affect a validated or qualified state (process, equipment, method, system)?' },
  { key: 'batch_released', label: 'Has an affected batch already been released?' },
] as const;
export type DeviationQuestion = (typeof DEVIATION_QUESTIONS)[number]['key'];
export type DeviationAnswers = Partial<Record<DeviationQuestion, boolean | null>>;

export interface Classification {
  /** Null until every question is answered. */
  class: QualityClass | null;
  /** Why, in plain words: one line per rule that applied. */
  reasons: string[];
  /** Questions (or areas) not answered yet. */
  unanswered: string[];
}

/**
 * Deviation class from the impact questions.
 *   Critical: patient safety may be affected; or product quality is affected on a
 *             batch already released; or data integrity is affected on a batch
 *             already released.
 *   Major:    any other "yes".
 *   Minor:    every answer is "no".
 */
export const classifyDeviation = (answers: DeviationAnswers | null | undefined): Classification => {
  const a = answers ?? {};
  const unanswered = DEVIATION_QUESTIONS.filter((q) => typeof a[q.key] !== 'boolean').map((q) => q.key as string);
  if (unanswered.length) return { class: null, reasons: [], unanswered };

  const critical: string[] = [];
  if (a.patient_safety) critical.push('Patient safety could be affected.');
  if (a.product_quality && a.batch_released) critical.push('Product quality could be affected on a batch that is already released.');
  if (a.data_integrity && a.batch_released) critical.push('Data integrity is affected for a batch that is already released.');
  if (critical.length) return { class: 'CRITICAL', reasons: critical, unanswered: [] };

  const major: string[] = [];
  if (a.product_quality) major.push('Product quality could be affected (no affected batch has been released).');
  if (a.data_integrity) major.push('The integrity of GxP data or records is affected.');
  if (a.regulatory_filing) major.push('It departs from a registered detail or a regulatory commitment.');
  if (a.validated_state) major.push('A validated or qualified state is affected.');
  if (a.batch_released) major.push('An affected batch has already been released.');
  if (major.length) return { class: 'MAJOR', reasons: major, unanswered: [] };

  return { class: 'MINOR', reasons: ['No impact on patient safety, product quality, data integrity, registered details or the validated state, and no released batch is affected.'], unanswered: [] };
};

/** The class that counts: QA's override when there is one, else the computed class. */
export const effectiveClass = (computed: string | null | undefined, override: string | null | undefined): QualityClass | null =>
  ((override || computed) as QualityClass | null | undefined) ?? null;

export const REASON_MIN = 10;

/** An override needs a class that differs from the computed one, and a reason. */
export const checkOverride = (computed: string | null | undefined, to: string, reason: string | null | undefined): string | null => {
  if (!computed) return 'Answer every question first: there is no computed classification to override.';
  if (!(CLASSES as readonly string[]).includes(to)) return 'Choose critical, major or minor.';
  if (to === computed) return 'The override is the same as the computed classification.';
  if ((reason ?? '').trim().length < REASON_MIN) return `Give a reason of at least ${REASON_MIN} characters.`;
  return null;
};

// ─────────────────────────── Recurrence ───────────────────────────

export interface RecurrenceSubject { rootCauseCategory?: string | null; equipment?: string | null; product?: string | null; area?: string | null }
export interface RecurrenceCandidate extends RecurrenceSubject { ticketId: string; occurredAt: Date }
export type RecurrenceField = 'root cause category' | 'equipment' | 'product' | 'area';
export interface RecurrenceMatch { ticketId: string; occurredAt: Date; matchedOn: RecurrenceField[] }

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const same = (a: string | null | undefined, b: string | null | undefined) => !!norm(a) && norm(a) === norm(b);

/** `months` calendar months before `now`. */
export const monthsBefore = (now: Date, months: number): Date => {
  const d = new Date(now);
  d.setMonth(d.getMonth() - months);
  return d;
};

/**
 * Earlier records that look like this one: within the last 12 months and the
 * same root cause category, equipment, product or area. Only details that are
 * known on both records are compared; a "not determined" root cause matches nothing.
 */
export const matchRecurrence = (subject: RecurrenceSubject, candidates: RecurrenceCandidate[], now: Date, months = 12): RecurrenceMatch[] => {
  const since = monthsBefore(now, months).getTime();
  const out: RecurrenceMatch[] = [];
  for (const c of candidates) {
    const at = c.occurredAt.getTime();
    if (at < since || at > now.getTime()) continue;
    const matchedOn: RecurrenceField[] = [];
    if (same(subject.rootCauseCategory, c.rootCauseCategory) && norm(subject.rootCauseCategory) !== 'not_determined') matchedOn.push('root cause category');
    if (same(subject.equipment, c.equipment)) matchedOn.push('equipment');
    if (same(subject.product, c.product)) matchedOn.push('product');
    if (same(subject.area, c.area)) matchedOn.push('area');
    if (matchedOn.length) out.push({ ticketId: c.ticketId, occurredAt: c.occurredAt, matchedOn });
  }
  return out.sort((x, y) => y.matchedOn.length - x.matchedOn.length || y.occurredAt.getTime() - x.occurredAt.getTime());
};

/** A recurrence decision always carries its justification. */
export const checkRecurrenceDecision = (recurrence: boolean | null | undefined, justification: string | null | undefined): string | null => {
  if (typeof recurrence !== 'boolean') return 'Decide whether this is a recurrence: yes or no.';
  if ((justification ?? '').trim().length < REASON_MIN) return `Justify the decision in at least ${REASON_MIN} characters.`;
  return null;
};

// ─────────────────────────── Change control: impact assessment ───────────────────────────

export const IMPACT_AREAS = [
  { key: 'documents', label: 'Documents', hint: 'SOPs, specifications, batch records, drawings that must be revised.' },
  { key: 'training', label: 'Training', hint: 'People who must be trained before the change takes effect.' },
  { key: 'validation', label: 'Validation and qualification', hint: 'Process, cleaning, method or equipment (re)validation.' },
  { key: 'regulatory', label: 'Regulatory filing', hint: 'Variation or notification to an authority.' },
  { key: 'suppliers', label: 'Suppliers', hint: 'Supplier approval, quality agreements, material specifications.' },
  { key: 'stability', label: 'Stability', hint: 'New or extended stability studies.' },
  { key: 'cleaning', label: 'Cleaning', hint: 'Cleaning procedures and cleaning validation.' },
  { key: 'computer_systems', label: 'Computer systems', hint: 'Configuration, master data, computer system validation.' },
  { key: 'ehs', label: 'Environment, health and safety', hint: 'Safety, waste, emissions, permits.' },
] as const;
export type ImpactAreaKey = (typeof IMPACT_AREAS)[number]['key'];
export const IMPACT_AREA_KEYS = IMPACT_AREAS.map((a) => a.key) as ImpactAreaKey[];
export const IMPACT_ANSWERS = ['YES', 'NO', 'NA'] as const;
export type ImpactAnswer = (typeof IMPACT_ANSWERS)[number];

export interface ImpactAreaFacts { area: string; impacted?: string | null; assessorId?: string | null; assessment?: string | null }

const areaLabel = (key: string) => IMPACT_AREAS.find((a) => a.key === key)?.label ?? key;

/**
 * The areas that still stand between the assessment and its signature, each
 * with what is missing. An area is answered when it says yes / no / not
 * applicable and names its assessor; a "yes" also needs the assessment text.
 */
export const unansweredAreas = (areas: ImpactAreaFacts[]): { area: string; label: string; missing: string }[] => {
  const byKey = new Map(areas.map((a) => [a.area, a]));
  const out: { area: string; label: string; missing: string }[] = [];
  for (const key of IMPACT_AREA_KEYS) {
    const a = byKey.get(key);
    const label = areaLabel(key);
    if (!a || !(IMPACT_ANSWERS as readonly string[]).includes(a.impacted ?? '')) out.push({ area: key, label, missing: 'not answered' });
    else if (!a.assessorId) out.push({ area: key, label, missing: 'no assessor named' });
    else if (a.impacted === 'YES' && !filled(a.assessment, 10)) out.push({ area: key, label, missing: 'the impact is not described' });
  }
  return out;
};

export const allAreasAnswered = (areas: ImpactAreaFacts[]): boolean => unansweredAreas(areas).length === 0;

/** Areas whose impact reaches the product or the registered state. */
const GXP_AREAS: ImpactAreaKey[] = ['validation', 'stability', 'cleaning', 'computer_systems', 'suppliers'];

/**
 * Change class from the impact assessment.
 *   Critical: a regulatory filing is impacted; or three or more of validation,
 *             stability, cleaning, computer systems and suppliers are impacted.
 *   Major:    one or two of those areas are impacted.
 *   Minor:    only documents, training or EHS are impacted, or nothing is.
 * Null until every area says yes / no / not applicable.
 */
export const classifyChange = (areas: Pick<ImpactAreaFacts, 'area' | 'impacted'>[]): Classification => {
  const byKey = new Map(areas.map((a) => [a.area, a.impacted ?? null]));
  const unanswered = IMPACT_AREA_KEYS.filter((k) => !(IMPACT_ANSWERS as readonly string[]).includes(byKey.get(k) ?? ''));
  if (unanswered.length) return { class: null, reasons: [], unanswered };

  const yes = (k: ImpactAreaKey) => byKey.get(k) === 'YES';
  const gxp = GXP_AREAS.filter(yes);
  const names = gxp.map((k) => areaLabel(k).toLowerCase()).join(', ');

  const critical: string[] = [];
  if (yes('regulatory')) critical.push('A regulatory filing is impacted.');
  if (gxp.length >= 3) critical.push(`Three or more product-related areas are impacted: ${names}.`);
  if (critical.length) return { class: 'CRITICAL', reasons: critical, unanswered: [] };

  if (gxp.length) return { class: 'MAJOR', reasons: [`Impacted: ${names}.`], unanswered: [] };

  const light = (['documents', 'training', 'ehs'] as ImpactAreaKey[]).filter(yes).map((k) => areaLabel(k).toLowerCase());
  return {
    class: 'MINOR',
    reasons: [light.length ? `Only ${light.join(', ')} ${light.length === 1 ? 'is' : 'are'} impacted.` : 'No area is impacted.'],
    unanswered: [],
  };
};

export interface ReviewFacts { effective?: boolean | null; unintendedEffects?: boolean | null; unintendedDetails?: string | null; summary?: string | null }

/** What a post-implementation review still lacks before it can be signed. */
export const reviewMissing = (r: ReviewFacts | null | undefined): string[] => {
  const missing: string[] = [];
  if (typeof r?.effective !== 'boolean') missing.push('say whether the change was effective');
  if (typeof r?.unintendedEffects !== 'boolean') missing.push('say whether there were unintended effects');
  if (r?.unintendedEffects === true && !filled(r.unintendedDetails, 10)) missing.push('describe the unintended effects');
  if (!filled(r?.summary, 10)) missing.push('write the review summary');
  return missing;
};

// ─────────────────────────── Actions ───────────────────────────

export const ACTION_KINDS = ['CONTAINMENT', 'CHANGE_PRE', 'CHANGE_POST', 'CORRECTIVE', 'PREVENTIVE'] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];
export const ACTION_KIND_NAMES: Record<ActionKind, string> = {
  CONTAINMENT: 'Immediate action', CHANGE_PRE: 'Before implementation', CHANGE_POST: 'After implementation', CORRECTIVE: 'Corrective', PREVENTIVE: 'Preventive',
};
export const ACTION_KINDS_FOR: Record<Kind, ActionKind[]> = {
  deviation: ['CONTAINMENT'],
  change: ['CHANGE_PRE', 'CHANGE_POST'],
  capa: ['CORRECTIVE', 'PREVENTIVE'],
};
/** The section an action belongs to, for the "may it still be edited" check. */
export const ACTION_SECTION: Record<ActionKind, Section> = {
  CONTAINMENT: 'containment', CHANGE_PRE: 'plan', CHANGE_POST: 'plan', CORRECTIVE: 'actions', PREVENTIVE: 'actions',
};

export const ACTION_STATUSES = ['OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];
export const ACTION_STATUS_NAMES: Record<ActionStatus, string> = { OPEN: 'Open', IN_PROGRESS: 'In progress', DONE: 'Done', CANCELLED: 'Cancelled' };
const ACTION_MOVES: Record<ActionStatus, ActionStatus[]> = {
  OPEN: ['IN_PROGRESS', 'DONE', 'CANCELLED'],
  IN_PROGRESS: ['OPEN', 'DONE', 'CANCELLED'],
  DONE: ['IN_PROGRESS'],
  CANCELLED: ['OPEN'],
};

export interface ActionFacts {
  kind: string; status: string; ownerId?: string | null; doneById?: string | null; dueDate?: Date | null;
  evidence?: string | null; verifiedAt?: Date | null;
}

/** CAPA actions are checked by a second person; containment and change actions are not. */
export const needsVerification = (kind: string): boolean => kind === 'CORRECTIVE' || kind === 'PREVENTIVE';
/** A CAPA or change action is closed with a note of the evidence; an immediate action may be closed without one. */
export const needsEvidence = (kind: string): boolean => kind !== 'CONTAINMENT';

export type Refusal = { code: string; message: string };

export const checkActionMove = (a: ActionFacts, to: ActionStatus, input: { evidence?: string | null; reason?: string | null }): Refusal | null => {
  const from = a.status as ActionStatus;
  if (!ACTION_MOVES[from]?.includes(to)) {
    return { code: 'TRANSITION_NOT_ALLOWED', message: `An action that is "${ACTION_STATUS_NAMES[from] ?? from}" cannot be set to "${ACTION_STATUS_NAMES[to] ?? to}".` };
  }
  if (a.verifiedAt) return { code: 'ACTION_VERIFIED', message: 'This action has been verified and can no longer be changed.' };
  if (to === 'DONE' && needsEvidence(a.kind) && !filled(input.evidence ?? a.evidence, 5)) {
    return { code: 'EVIDENCE_REQUIRED', message: 'Note the evidence that the action was carried out.' };
  }
  // Cancelling, and taking back a "done" or a "cancelled", is a correction: it needs a reason.
  if ((to === 'CANCELLED' || from === 'DONE' || from === 'CANCELLED') && (input.reason ?? '').trim().length < REASON_MIN) {
    return { code: 'REASON_REQUIRED', message: `Give a reason of at least ${REASON_MIN} characters.` };
  }
  return null;
};

/** Verification is by a second person: not the owner of the action and not whoever marked it done. */
export const checkVerification = (a: ActionFacts, verifierId: string): Refusal | null => {
  if (!needsVerification(a.kind)) return { code: 'VERIFICATION_NOT_NEEDED', message: 'This kind of action is not verified.' };
  if (a.status !== 'DONE') return { code: 'ACTION_NOT_DONE', message: 'An action is verified after it is done.' };
  if (a.verifiedAt) return { code: 'ACTION_VERIFIED', message: 'This action has already been verified.' };
  if (verifierId === a.ownerId) return { code: 'SAME_PERSON', message: 'The owner of an action cannot verify it: verification is by a second person.' };
  if (verifierId === a.doneById) return { code: 'SAME_PERSON', message: 'Whoever marked the action as done cannot verify it: verification is by a second person.' };
  return null;
};

export const isActionOpen = (a: Pick<ActionFacts, 'status'>): boolean => a.status === 'OPEN' || a.status === 'IN_PROGRESS';
export const isActionOverdue = (a: Pick<ActionFacts, 'status' | 'dueDate'>, now: Date): boolean => isActionOpen(a) && !!a.dueDate && a.dueDate.getTime() < now.getTime();

// ─────────────────────────── CAPA effectiveness check ───────────────────────────

export const DUE_TYPES = ['DATE', 'BATCHES'] as const;
export type DueType = (typeof DUE_TYPES)[number];
export const CONCLUSIONS = ['EFFECTIVE', 'NOT_EFFECTIVE'] as const;
export type Conclusion = (typeof CONCLUSIONS)[number];
export const FOLLOW_UPS = ['REOPEN', 'NEW_CAPA'] as const;
export type FollowUp = (typeof FOLLOW_UPS)[number];
export const FOLLOW_UP_NAMES: Record<FollowUp, string> = { REOPEN: 'Re-open this CAPA', NEW_CAPA: 'Raise a new CAPA' };

export interface EffectivenessFacts {
  measure?: string | null; successCriteria?: string | null;
  dueType?: string | null; dueDate?: Date | null; afterBatches?: number | null;
  result?: string | null; conclusion?: string | null;
  followUpType?: string | null; followUpReference?: string | null;
}

/** What the plan of a check still lacks: what is measured, what counts as success, and when. */
export const effectivenessPlanMissing = (c: EffectivenessFacts | null | undefined): string[] => {
  const missing: string[] = [];
  if (!filled(c?.measure, 5)) missing.push('say what will be measured');
  if (!filled(c?.successCriteria, 5)) missing.push('give the success criteria');
  if (c?.dueType === 'DATE') { if (!c.dueDate) missing.push('give the date of the check'); }
  else if (c?.dueType === 'BATCHES') { if (!c.afterBatches || c.afterBatches < 1) missing.push('give the number of batches after which the check is made'); }
  else missing.push('say when the check is made: on a date or after a number of batches');
  return missing;
};

/**
 * What stands between a check and its signed conclusion. "Not effective" must
 * record the follow-up: re-open this CAPA (with a note) or the reference of the
 * new CAPA.
 */
export const effectivenessConclusionMissing = (c: EffectivenessFacts, conclusion: string | null | undefined, followUp: { type?: string | null; reference?: string | null }): string[] => {
  const missing = effectivenessPlanMissing(c);
  if (!filled(c.result, 5)) missing.push('record the result of the check');
  if (!(CONCLUSIONS as readonly string[]).includes(conclusion ?? '')) missing.push('conclude: effective or not effective');
  if (conclusion === 'NOT_EFFECTIVE') {
    if (!(FOLLOW_UPS as readonly string[]).includes(followUp.type ?? '')) missing.push('record the follow-up: re-open this CAPA or raise a new one');
    else if (!filled(followUp.reference, 3)) missing.push(followUp.type === 'NEW_CAPA' ? 'give the number of the new CAPA' : 'note what is re-opened and why');
  }
  return missing;
};

export type EffectivenessState = 'PLANNING' | 'PLANNED' | 'DUE_SOON' | 'OVERDUE' | 'EFFECTIVE' | 'NOT_EFFECTIVE';
export const EFFECTIVENESS_STATE_NAMES: Record<EffectivenessState, string> = {
  PLANNING: 'Plan incomplete', PLANNED: 'Planned', DUE_SOON: 'Due soon', OVERDUE: 'Overdue', EFFECTIVE: 'Effective', NOT_EFFECTIVE: 'Not effective',
};
const DAY = 86_400_000;
export const DUE_SOON_DAYS = 14;

/** Where a check stands. A check that waits for a number of batches has no date to be late against. */
export const effectivenessState = (c: EffectivenessFacts, now: Date): EffectivenessState => {
  if (c.conclusion === 'EFFECTIVE') return 'EFFECTIVE';
  if (c.conclusion === 'NOT_EFFECTIVE') return 'NOT_EFFECTIVE';
  if (effectivenessPlanMissing(c).length) return 'PLANNING';
  if (c.dueType === 'DATE' && c.dueDate) {
    const days = (c.dueDate.getTime() - now.getTime()) / DAY;
    if (days < 0) return 'OVERDUE';
    if (days <= DUE_SOON_DAYS) return 'DUE_SOON';
  }
  return 'PLANNED';
};

// ─────────────────────────── Ready to close ───────────────────────────

export interface ReadinessFacts {
  investigation?: InvestigationFacts | null;
  /** Deviation */
  deviation?: { computedClass?: string | null; overrideClass?: string | null; recurrence?: boolean | null } | null;
  batches?: { disposition: string }[];
  /** Change */
  areas?: ImpactAreaFacts[];
  change?: { impactSignedAt?: Date | null; reviewSignedAt?: Date | null } | null;
  /** All kinds: the actions of the record that have not been cancelled or removed. */
  actions?: ActionFacts[];
  /** CAPA: the latest effectiveness check. */
  check?: EffectivenessFacts | null;
}

export interface ReadinessItem { key: string; label: string; done: boolean; /** What is missing, when it is not done. */ detail: string | null }

const item = (key: string, label: string, done: boolean, detail: string | null = null): ReadinessItem => ({ key, label, done, detail: done ? null : detail });
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const investigationItem = (i: InvestigationFacts | null | undefined): ReadinessItem => {
  const signed = i?.status === 'COMPLETED';
  const missing = investigationMissing(i);
  return item('investigation_signed', 'Investigation completed and signed', signed, missing.length ? `Still to do: ${missing.join('; ')}.` : 'The investigation is ready to be signed.');
};

const actionItems = (actions: ActionFacts[], what: string, verify: boolean, requireOne: boolean): ReadinessItem[] => {
  const live = actions.filter((a) => a.status !== 'CANCELLED');
  const open = live.filter(isActionOpen);
  const out: ReadinessItem[] = [];
  if (requireOne) out.push(item('actions_planned', `At least one ${what} planned`, live.length > 0, `No ${what} has been planned.`));
  out.push(item('actions_done', `Every ${what} done`, open.length === 0, `${count(open.length, what)} still open.`));
  if (verify) {
    const unverified = live.filter((a) => a.status === 'DONE' && needsVerification(a.kind) && !a.verifiedAt);
    out.push(item('actions_verified', 'Every action verified by a second person', unverified.length === 0, `${count(unverified.length, 'action')} done but not verified.`));
  }
  return out;
};

/**
 * The checklist a record should satisfy before it is closed, by kind. Advisory:
 * nothing here blocks the workflow; the ticket page shows it, and a workflow
 * stage criterion can call it later.
 */
export const readinessItems = (kind: Kind, f: ReadinessFacts): ReadinessItem[] => {
  const actions = f.actions ?? [];
  if (kind === 'deviation') {
    const pending = (f.batches ?? []).filter((b) => b.disposition === 'PENDING').length;
    return [
      item('classified', 'Deviation classified', !!effectiveClass(f.deviation?.computedClass, f.deviation?.overrideClass), 'Answer the impact questions.'),
      investigationItem(f.investigation),
      item('batches_decided', 'Disposition decided for every affected batch', pending === 0, `${count(pending, 'batch', 'batches')} without a disposition decision.`),
      ...actionItems(actions, 'immediate action', false, false),
      item('recurrence_decided', 'Recurrence check decided', typeof f.deviation?.recurrence === 'boolean', 'Decide whether this is a recurrence, with the justification.'),
    ];
  }
  if (kind === 'capa') {
    const c = f.check ?? null;
    const concluded = !!c && (CONCLUSIONS as readonly string[]).includes(c.conclusion ?? '');
    return [
      investigationItem(f.investigation),
      ...actionItems(actions, 'action', true, true),
      item('effectiveness_concluded', 'Effectiveness check concluded and signed', concluded, !c ? 'No effectiveness check has been planned.' : 'The effectiveness check has no signed conclusion yet.'),
    ];
  }
  const open = unansweredAreas(f.areas ?? []);
  return [
    item('areas_answered', 'Every impact area answered', open.length === 0, `Still open: ${open.map((a) => `${a.label} (${a.missing})`).join('; ')}.`),
    item('impact_signed', 'Impact assessment signed', !!f.change?.impactSignedAt, 'The impact assessment has not been signed.'),
    ...actionItems(actions, 'implementation action', false, false),
    item('review_signed', 'Post-implementation review signed', !!f.change?.reviewSignedAt, 'The post-implementation review has not been signed.'),
  ];
};

export const readinessSummary = (items: ReadinessItem[]) => ({
  ready: items.every((i) => i.done),
  missing: items.filter((i) => !i.done),
  items,
});
