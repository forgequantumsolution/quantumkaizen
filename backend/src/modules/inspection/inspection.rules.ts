/**
 * Regulatory inspection management: the rules, with no database behind them so
 * each one is unit-tested (tests/unit/inspection-rules.test.ts).
 *
 *  - the lists a site may want to change: authorities and their outcome
 *    classifications, inspection types, readiness checklist template
 *  - the status flow of an inspection
 *  - which part of the record may be edited in which status
 *  - the response due date from the authority's rule
 *  - the request log: what a status needs, ageing against the target, daily summary
 *  - commitments: overdue, due soon, and when the owner is told
 *  - what the response package still lacks, and the readiness roll-up
 */
import type { TransitionRule } from '../../lib/record-transition';
import { addWorkingDays } from '../complaint/complaint.rules';

const DAY = 86_400_000;
const MINUTE = 60_000;

// ─────────────────────────── Lists ───────────────────────────

export const STATUSES = ['PLANNED', 'IN_PROGRESS', 'CLOSED_OUT', 'RESPONSE_DUE', 'RESPONSE_SUBMITTED', 'COMMITMENTS_IN_PROGRESS', 'CLOSED', 'CANCELLED'] as const;
export type InspectionStatus = (typeof STATUSES)[number];
export const OPEN_STATUSES: InspectionStatus[] = ['PLANNED', 'IN_PROGRESS', 'CLOSED_OUT', 'RESPONSE_DUE', 'RESPONSE_SUBMITTED', 'COMMITMENTS_IN_PROGRESS'];
/** Statuses in which the written response is still owed to the authority. */
export const RESPONSE_PENDING: InspectionStatus[] = ['CLOSED_OUT', 'RESPONSE_DUE'];

export const STATUS_NAMES: Record<InspectionStatus, string> = {
  PLANNED: 'Planned',
  IN_PROGRESS: 'In progress',
  CLOSED_OUT: 'Closed out on site',
  RESPONSE_DUE: 'Response due',
  RESPONSE_SUBMITTED: 'Response submitted',
  COMMITMENTS_IN_PROGRESS: 'Commitments in progress',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
};

const COMPLIANCE = ['COMPLIANT', 'COMPLIANT_WITH_OBSERVATIONS', 'NON_COMPLIANT'];

/**
 * Who inspects, and how each one classifies the outcome. Change the list here;
 * nothing else in the module names an authority. `named` means the record also
 * asks for the name (which customer, which member state, which body).
 */
export const AUTHORITIES = [
  { code: 'FDA', name: 'US FDA', outcomes: ['NAI', 'VAI', 'OAI'], named: false },
  { code: 'EMA_MEMBER_STATE', name: 'EU / EEA member state authority', outcomes: COMPLIANCE, named: true },
  { code: 'MHRA', name: 'MHRA (United Kingdom)', outcomes: COMPLIANCE, named: false },
  { code: 'WHO', name: 'WHO prequalification', outcomes: COMPLIANCE, named: false },
  { code: 'CDSCO', name: 'CDSCO (India)', outcomes: COMPLIANCE, named: false },
  { code: 'STATE_FDA', name: 'State FDA / state drug control', outcomes: COMPLIANCE, named: true },
  { code: 'TGA', name: 'TGA (Australia)', outcomes: COMPLIANCE, named: false },
  { code: 'HEALTH_CANADA', name: 'Health Canada', outcomes: COMPLIANCE, named: false },
  { code: 'ANVISA', name: 'ANVISA (Brazil)', outcomes: COMPLIANCE, named: false },
  { code: 'CUSTOMER_AUDIT', name: 'Customer audit', outcomes: ['ACCEPTABLE', 'CONDITIONALLY_ACCEPTABLE', 'NOT_ACCEPTABLE'], named: true },
  { code: 'NOTIFIED_BODY', name: 'Notified body / certification body', outcomes: ['NO_NONCONFORMITY', 'MINOR_NONCONFORMITY', 'MAJOR_NONCONFORMITY'], named: true },
  { code: 'OTHER', name: 'Other authority', outcomes: COMPLIANCE, named: true },
] as const;
export type Authority = (typeof AUTHORITIES)[number]['code'];
export const AUTHORITY_CODES = AUTHORITIES.map((a) => a.code) as [Authority, ...Authority[]];
export const authorityDef = (code: string) => AUTHORITIES.find((a) => a.code === code);
export const authorityName = (code: string) => authorityDef(code)?.name ?? code;
export const outcomesFor = (code: string): readonly string[] => authorityDef(code)?.outcomes ?? COMPLIANCE;

export const OUTCOME_NAMES: Record<string, string> = {
  NAI: 'NAI: no action indicated',
  VAI: 'VAI: voluntary action indicated',
  OAI: 'OAI: official action indicated',
  COMPLIANT: 'Compliant',
  COMPLIANT_WITH_OBSERVATIONS: 'Compliant, with observations',
  NON_COMPLIANT: 'Non-compliant',
  ACCEPTABLE: 'Acceptable',
  CONDITIONALLY_ACCEPTABLE: 'Conditionally acceptable',
  NOT_ACCEPTABLE: 'Not acceptable',
  NO_NONCONFORMITY: 'No nonconformity',
  MINOR_NONCONFORMITY: 'Minor nonconformities',
  MAJOR_NONCONFORMITY: 'Major nonconformity',
};
/** Outcomes that count against the site on the board. */
export const ADVERSE_OUTCOMES = ['OAI', 'NON_COMPLIANT', 'NOT_ACCEPTABLE', 'MAJOR_NONCONFORMITY'];

export const INSPECTION_TYPES = ['PRE_APPROVAL', 'ROUTINE_GMP', 'FOR_CAUSE', 'FOLLOW_UP', 'REMOTE_DESKTOP'] as const;
export const TYPE_NAMES: Record<(typeof INSPECTION_TYPES)[number], string> = {
  PRE_APPROVAL: 'Pre-approval',
  ROUTINE_GMP: 'Routine GMP',
  FOR_CAUSE: 'For cause',
  FOLLOW_UP: 'Follow-up',
  REMOTE_DESKTOP: 'Remote / desktop',
};

export const REQUEST_STATUSES = ['OPEN', 'RETRIEVING', 'UNDER_REVIEW', 'PROVIDED', 'DECLINED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS_NAMES: Record<RequestStatus, string> = {
  OPEN: 'Open', RETRIEVING: 'Being retrieved', UNDER_REVIEW: 'Under review', PROVIDED: 'Provided', DECLINED: 'Declined',
};
export const REQUEST_PENDING: RequestStatus[] = ['OPEN', 'RETRIEVING', 'UNDER_REVIEW'];

export const CLASSIFICATIONS = ['CRITICAL', 'MAJOR', 'MINOR', 'RECOMMENDATION'] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];
export const CLASSIFICATION_NAMES: Record<Classification, string> = { CRITICAL: 'Critical', MAJOR: 'Major', MINOR: 'Minor', RECOMMENDATION: 'Recommendation' };

export const COMMITMENT_KINDS = ['CORRECTIVE', 'PREVENTIVE'] as const;
export const COMMITMENT_STATUSES = ['OPEN', 'COMPLETED', 'CANCELLED'] as const;

export const READINESS_AREAS = ['DOCUMENTS', 'TRAINING', 'FACILITY', 'DATA_INTEGRITY', 'OPEN_CAPAS', 'PREVIOUS_COMMITMENTS', 'OTHER'] as const;
export type ReadinessArea = (typeof READINESS_AREAS)[number];
export const READINESS_AREA_NAMES: Record<ReadinessArea, string> = {
  DOCUMENTS: 'Documents', TRAINING: 'Training records', FACILITY: 'Facility', DATA_INTEGRITY: 'Data integrity',
  OPEN_CAPAS: 'Open CAPAs', PREVIOUS_COMMITMENTS: 'Previous commitments', OTHER: 'Other',
};
export const READINESS_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'READY', 'NOT_READY', 'NOT_APPLICABLE'] as const;
export type ReadinessStatus = (typeof READINESS_STATUSES)[number];
export const READINESS_STATUS_NAMES: Record<ReadinessStatus, string> = {
  NOT_STARTED: 'Not started', IN_PROGRESS: 'In progress', READY: 'Ready', NOT_READY: 'Not ready', NOT_APPLICABLE: 'Not applicable',
};

/** The checklist an inspection starts from. Items can be added and edited on each inspection. */
export const DEFAULT_READINESS_TEMPLATE: { area: ReadinessArea; item: string }[] = [
  { area: 'DOCUMENTS', item: 'Site master file is current and approved' },
  { area: 'DOCUMENTS', item: 'No effective procedure is past its periodic review date' },
  { area: 'DOCUMENTS', item: 'Organisation chart and job descriptions are current' },
  { area: 'DOCUMENTS', item: 'Validation master plan and product quality reviews are available' },
  { area: 'TRAINING', item: 'No GMP training is overdue for staff who will meet the inspectors' },
  { area: 'TRAINING', item: 'Training files of key staff are complete and retrievable' },
  { area: 'TRAINING', item: 'Front room, back room, scribes and runners are briefed' },
  { area: 'FACILITY', item: 'Walk-through of production, warehouse and laboratories is done and findings are closed' },
  { area: 'FACILITY', item: 'Equipment status labels, calibration and maintenance are current' },
  { area: 'FACILITY', item: 'Cleaning records and logbooks are up to date' },
  { area: 'FACILITY', item: 'Front room and back room are set up' },
  { area: 'DATA_INTEGRITY', item: 'Audit trail reviews are current for computerised systems in scope' },
  { area: 'DATA_INTEGRITY', item: 'User access lists are reviewed and shared log-ins are removed' },
  { area: 'DATA_INTEGRITY', item: 'Backup and restore of GxP data has been tested' },
  { area: 'OPEN_CAPAS', item: 'Overdue CAPAs and deviations are closed or have an approved extension' },
  { area: 'OPEN_CAPAS', item: 'Open investigations in scope have a current status summary' },
  { area: 'PREVIOUS_COMMITMENTS', item: 'Every commitment from earlier inspections is complete, with evidence at hand' },
  { area: 'PREVIOUS_COMMITMENTS', item: 'The previous inspection report and responses are available in the back room' },
];

// ─────────────────────────── Status flow ───────────────────────────

/** What the flow needs to know about an inspection. */
export interface InspectionFacts {
  /** Requests not yet provided or declined. */
  openRequests?: number;
  /** Observations recorded and not withdrawn. */
  observations?: number;
  /** What the response package still lacks (see `responseGaps`). */
  responseGaps?: string[];
  responseApprovedAt?: Date | null;
  responseSubmittedAt?: Date | null;
  /** Commitments neither completed nor cancelled. */
  openCommitments?: number;
  outcome?: string | null;
}

const need = (ok: unknown, text: string) => (ok ? [] : [text]);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const P = {
  update: 'reg_inspection.update',
  respond: 'reg_inspection.respond',
  close: 'reg_inspection.close',
} as const;

export const TRANSITIONS: TransitionRule<InspectionStatus, InspectionFacts>[] = [
  { from: ['PLANNED'], to: 'IN_PROGRESS', label: 'Start inspection', permission: P.update, signed: false, reasonRequired: false },
  {
    from: ['IN_PROGRESS'], to: 'CLOSED_OUT', label: 'Record close-out on site', permission: P.update, signed: false, reasonRequired: false,
    missing: (f) => need(!f.openRequests, `provide or decline the ${plural(f.openRequests ?? 0, 'request')} still open`),
  },
  {
    from: ['CLOSED_OUT'], to: 'RESPONSE_DUE', label: 'Start the response', permission: P.respond, signed: false, reasonRequired: false,
    missing: (f) => need((f.observations ?? 0) > 0, 'record the observations the inspectors left'),
  },
  {
    from: ['CLOSED_OUT'], to: 'CLOSED', label: 'Close without observations', permission: P.close, signed: true, reasonRequired: true, meaning: 'Inspection closed without observations',
    missing: (f) => [
      ...need(!f.observations, 'an inspection with observations is closed after the response and its commitments'),
      ...need(f.outcome, 'record the outcome given by the authority'),
    ],
  },
  {
    from: ['RESPONSE_DUE'], to: 'RESPONSE_SUBMITTED', label: 'Record response submitted', permission: P.respond, signed: false, reasonRequired: false,
    missing: (f) => [
      ...need(f.responseApprovedAt, 'have the response package approved and signed'),
      ...need(f.responseSubmittedAt, 'record the date the response was submitted'),
    ],
  },
  { from: ['RESPONSE_SUBMITTED'], to: 'RESPONSE_DUE', label: 'Reopen the response', permission: P.respond, signed: false, reasonRequired: true },
  { from: ['RESPONSE_SUBMITTED'], to: 'COMMITMENTS_IN_PROGRESS', label: 'Track commitments', permission: P.respond, signed: false, reasonRequired: false },
  {
    from: ['COMMITMENTS_IN_PROGRESS'], to: 'CLOSED', label: 'Close inspection', permission: P.close, signed: true, reasonRequired: true, meaning: 'Inspection closed',
    missing: (f) => [
      ...need(!f.openCommitments, `complete or cancel the ${plural(f.openCommitments ?? 0, 'commitment')} still open`),
      ...need(f.outcome, 'record the outcome given by the authority'),
    ],
  },
  { from: ['CLOSED'], to: 'COMMITMENTS_IN_PROGRESS', label: 'Reopen inspection', permission: P.close, signed: true, reasonRequired: true, meaning: 'Inspection reopened' },
  { from: ['PLANNED'], to: 'CANCELLED', label: 'Cancel inspection', permission: P.close, signed: true, reasonRequired: true, meaning: 'Inspection cancelled' },
];

// ─────────────────────────── Editing ───────────────────────────

export type Section = 'details' | 'outcome' | 'requests' | 'observations' | 'response' | 'commitments' | 'submission' | 'readiness' | 'files';

const EDITABLE: Record<Section, InspectionStatus[]> = {
  details: ['PLANNED', 'IN_PROGRESS', 'CLOSED_OUT'],
  // The classification often arrives weeks after the inspectors have left.
  outcome: ['CLOSED_OUT', 'RESPONSE_DUE', 'RESPONSE_SUBMITTED', 'COMMITMENTS_IN_PROGRESS'],
  // Requests can arrive with the announcement, before the inspectors do.
  requests: ['PLANNED', 'IN_PROGRESS'],
  observations: ['IN_PROGRESS', 'CLOSED_OUT', 'RESPONSE_DUE'],
  response: ['CLOSED_OUT', 'RESPONSE_DUE'],
  commitments: ['CLOSED_OUT', 'RESPONSE_DUE', 'RESPONSE_SUBMITTED', 'COMMITMENTS_IN_PROGRESS'],
  submission: ['RESPONSE_DUE'],
  readiness: ['PLANNED', 'IN_PROGRESS'],
  files: OPEN_STATUSES,
};

export const SECTION_PERMISSION: Record<Section, string> = {
  details: 'reg_inspection.update',
  outcome: 'reg_inspection.update',
  requests: 'reg_inspection.request',
  observations: 'reg_inspection.update',
  response: 'reg_inspection.respond',
  commitments: 'reg_inspection.respond',
  submission: 'reg_inspection.respond',
  readiness: 'reg_inspection.update',
  files: 'reg_inspection.update',
};

export const canEditSection = (status: string, section: Section): boolean => EDITABLE[section].includes(status as InspectionStatus);
/** After the response has gone to the authority a commitment's wording is fixed; its owner and date change only with a reason. */
export const commitmentChangeNeedsReason = (status: string): boolean => status === 'RESPONSE_SUBMITTED' || status === 'COMMITMENTS_IN_PROGRESS';

// ─────────────────────────── Response due date ───────────────────────────

export interface ResponseRule {
  /** Days allowed for the written response, counted from the close-out date. */
  days: number;
  /** Count working days (weekends and holidays skipped) instead of calendar days. */
  workingDays: boolean;
}
export interface ResponseRules {
  default: ResponseRule;
  /** Authorities whose rule differs from the default. */
  byAuthority: Partial<Record<Authority, ResponseRule>>;
  /** Days of the week that are not working days (0 = Sunday … 6 = Saturday). */
  weekend: number[];
  /** Public holidays as YYYY-MM-DD, skipped like weekend days. */
  holidays: string[];
}

/**
 * The defaults: 15 working days, the time allowed to answer a Form 483. QA sets
 * the rule of any other authority here, or on the single inspection.
 */
export const DEFAULT_RESPONSE_RULES: ResponseRules = {
  default: { days: 15, workingDays: true },
  byAuthority: { FDA: { days: 15, workingDays: true } },
  weekend: [0, 6],
  holidays: [],
};

/** The rule that applies: the inspection's own, else the authority's, else the default. */
export const responseRuleFor = (authority: string, override?: { days?: number | null; workingDays?: boolean | null } | null, rules: ResponseRules = DEFAULT_RESPONSE_RULES): ResponseRule => {
  const base = rules.byAuthority[authority as Authority] ?? rules.default;
  return { days: override?.days ?? base.days, workingDays: override?.workingDays ?? base.workingDays };
};

/** The date the written response is due. The close-out day itself does not count. Dates are handled in UTC. */
export const responseDueDate = (
  closedOutAt: Date,
  authority: string,
  override?: { days?: number | null; workingDays?: boolean | null } | null,
  rules: ResponseRules = DEFAULT_RESPONSE_RULES,
): Date => {
  const rule = responseRuleFor(authority, override, rules);
  return rule.workingDays ? addWorkingDays(closedOutAt, rule.days, rules) : new Date(closedOutAt.getTime() + Math.max(0, Math.floor(rule.days)) * DAY);
};

export const responseOverdue = (i: { status: string; responseDueAt?: Date | null; responseSubmittedAt?: Date | null }, now: Date = new Date()): boolean =>
  RESPONSE_PENDING.includes(i.status as InspectionStatus) && !i.responseSubmittedAt && !!i.responseDueAt && i.responseDueAt.getTime() < now.getTime();

// ─────────────────────────── Request log ───────────────────────────

export const DEFAULT_REQUEST_TARGET_MINUTES = 30;

export interface RequestFacts {
  providedDescription?: string | null;
  documentId?: string | null;
  documentNumber?: string | null;
  reviewedById?: string | null;
  declineReason?: string | null;
}

const filled = (s?: string | null) => !!s && s.trim().length > 0;

/** What a request still lacks before it can take a status, in plain words. */
export const requestGaps = (to: RequestStatus, r: RequestFacts): string[] => {
  if (to === 'PROVIDED') {
    return [
      ...need(filled(r.providedDescription) || filled(r.documentId) || filled(r.documentNumber), 'say what was provided, or name the document'),
      ...need(r.reviewedById, 'record who reviewed it before release'),
    ];
  }
  if (to === 'DECLINED') return need((r.declineReason ?? '').trim().length >= 10, 'give the reason for declining in at least 10 characters');
  return [];
};

export interface RequestTimes { askedAt: Date; status: string; providedAt?: Date | null; declinedAt?: Date | null }

/**
 * How long a request has waited (still open) or took (provided or declined),
 * in whole minutes, and whether that is past the target.
 */
export const requestAge = (r: RequestTimes, now: Date = new Date(), targetMinutes: number = DEFAULT_REQUEST_TARGET_MINUTES) => {
  const open = REQUEST_PENDING.includes(r.status as RequestStatus);
  const end = open ? now : r.providedAt ?? r.declinedAt ?? now;
  const minutes = Math.max(0, Math.floor((end.getTime() - r.askedAt.getTime()) / MINUTE));
  return { open, minutes, overTarget: minutes > targetMinutes };
};

/**
 * The request log day by day. A day is a calendar day at the site:
 * `tzOffsetMinutes` is the site's offset from UTC (330 for India).
 */
export const dailyRequestSummary = (requests: RequestTimes[], now: Date = new Date(), targetMinutes: number = DEFAULT_REQUEST_TARGET_MINUTES, tzOffsetMinutes = 0) => {
  const dayOf = (d: Date) => new Date(d.getTime() + tzOffsetMinutes * MINUTE).toISOString().slice(0, 10);
  const days = new Map<string, { asked: number; provided: number; declined: number; open: number; overTarget: number; turnaround: number[] }>();
  for (const r of requests) {
    const key = dayOf(r.askedAt);
    const d = days.get(key) ?? { asked: 0, provided: 0, declined: 0, open: 0, overTarget: 0, turnaround: [] };
    const age = requestAge(r, now, targetMinutes);
    d.asked += 1;
    if (age.open) d.open += 1;
    else if (r.status === 'DECLINED') d.declined += 1;
    else { d.provided += 1; d.turnaround.push(age.minutes); }
    if (age.overTarget && r.status !== 'DECLINED') d.overTarget += 1;
    days.set(key, d);
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, d]) => ({
    day, asked: d.asked, provided: d.provided, declined: d.declined, open: d.open, over_target: d.overTarget,
    avg_minutes: d.turnaround.length ? Math.round(d.turnaround.reduce((a, b) => a + b, 0) / d.turnaround.length) : null,
  }));
};

// ─────────────────────────── Response package ───────────────────────────

export interface ObservationFacts {
  observationNo: number;
  classification: string;
  isWithdrawn?: boolean;
  rootCauseSummary?: string | null;
  responseText?: string | null;
  /** Commitments of this observation that are not cancelled. */
  commitments: number;
}

/**
 * What the response package still lacks. Every observation needs a response;
 * a critical or major one also needs a root cause and at least one commitment.
 */
export const responseGaps = (observations: ObservationFacts[]): string[] =>
  observations.filter((o) => !o.isWithdrawn).flatMap((o) => {
    const serious = o.classification === 'CRITICAL' || o.classification === 'MAJOR';
    return [
      ...need(filled(o.responseText), `write the response to observation ${o.observationNo}`),
      ...need(!serious || filled(o.rootCauseSummary), `record the root cause of observation ${o.observationNo}`),
      ...need(!serious || o.commitments > 0, `add a commitment to observation ${o.observationNo}`),
    ];
  });

// ─────────────────────────── Commitments ───────────────────────────

/** Days before the due date at which the owner is reminded. */
export const COMMITMENT_NOTICE_DAYS = [14, 7, 1];
/** Days before the due date from which a commitment shows as due soon. */
export const COMMITMENT_DUE_SOON_DAYS = 14;

export interface CommitmentFacts { status: string; dueAt: Date; lastNoticeKey?: string | null }

const utcDay = (d: Date) => Math.floor(d.getTime() / DAY);
/** Whole days from today to the due date: 0 on the day, negative once it has passed. A commitment is due by the end of its day. */
export const daysUntil = (dueAt: Date, now: Date = new Date()): number => utcDay(dueAt) - utcDay(now);

export type CommitmentState = 'COMPLETED' | 'CANCELLED' | 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK';
export const commitmentState = (c: CommitmentFacts, now: Date = new Date()): CommitmentState => {
  if (c.status === 'COMPLETED' || c.status === 'CANCELLED') return c.status;
  const days = daysUntil(c.dueAt, now);
  return days < 0 ? 'OVERDUE' : days <= COMMITMENT_DUE_SOON_DAYS ? 'DUE_SOON' : 'ON_TRACK';
};

/**
 * The notice the owner of a commitment is owed today, if any. Before the due
 * date: one at each of 14, 7 and 1 days. After it: one on the first day late
 * and one every seventh day after that. `key` is stored on the commitment so
 * the same notice is never sent twice, however often the sweep runs.
 */
export const commitmentNotice = (
  c: CommitmentFacts,
  now: Date = new Date(),
  noticeDays: number[] = COMMITMENT_NOTICE_DAYS,
): { key: string; type: 'EXPIRING' | 'OVERDUE'; days: number } | null => {
  if (c.status !== 'OPEN') return null;
  const days = daysUntil(c.dueAt, now);
  if (days < 0) {
    const late = -days;
    const key = `OVERDUE:${Math.floor((late - 1) / 7)}`;
    return key === c.lastNoticeKey ? null : { key, type: 'OVERDUE', days: late };
  }
  // The nearest threshold already reached: at 5 days left that is the 7-day notice.
  const step = [...noticeDays].sort((a, b) => a - b).find((t) => days <= t);
  if (step === undefined) return null;
  const key = `DUE:${step}`;
  return key === c.lastNoticeKey ? null : { key, type: 'EXPIRING', days };
};

// ─────────────────────────── Readiness ───────────────────────────

export interface ReadinessFacts { area: string; status: string }

/**
 * The checklist rolled up by area and overall. An item that does not apply is
 * left out of the percentage; an area is "not ready" as soon as one item is.
 */
export const readinessRollup = (items: ReadinessFacts[]) => {
  const count = (rows: ReadinessFacts[]) => {
    const n = (s: ReadinessStatus) => rows.filter((r) => r.status === s).length;
    const applicable = rows.length - n('NOT_APPLICABLE');
    const ready = n('READY');
    const state: 'EMPTY' | 'READY' | 'NOT_READY' | 'IN_PROGRESS' | 'NOT_STARTED' =
      applicable === 0 ? 'EMPTY' : n('NOT_READY') > 0 ? 'NOT_READY' : ready === applicable ? 'READY' : ready + n('IN_PROGRESS') > 0 ? 'IN_PROGRESS' : 'NOT_STARTED';
    return {
      total: rows.length, applicable, ready, in_progress: n('IN_PROGRESS'), not_ready: n('NOT_READY'), not_started: n('NOT_STARTED'), not_applicable: n('NOT_APPLICABLE'),
      ready_pct: applicable ? Math.round((ready / applicable) * 100) : null,
      state,
    };
  };
  return {
    overall: count(items),
    by_area: READINESS_AREAS.filter((a) => items.some((i) => i.area === a)).map((a) => ({ area: a as string, name: READINESS_AREA_NAMES[a], ...count(items.filter((i) => i.area === a)) })),
  };
};
