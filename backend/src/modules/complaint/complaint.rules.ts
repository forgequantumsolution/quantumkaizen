/**
 * Market complaints: the rules, with no database behind them so each one is
 * unit-tested (tests/unit/complaint-rules.test.ts).
 *
 *  - due dates from the received date and the severity
 *  - repeat complaints on the same batch or the same defect
 *  - the status flow
 *  - which part of the record may be edited in which status
 *  - the figures on the complaints board
 */
import type { TransitionRule } from '../../lib/record-transition';

export const STATUSES = ['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION', 'INVESTIGATED', 'RESPONDED', 'CLOSED', 'CANCELLED'] as const;
export type ComplaintStatus = (typeof STATUSES)[number];
export const OPEN_STATUSES: ComplaintStatus[] = ['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION', 'INVESTIGATED', 'RESPONDED'];
/** Statuses in which the investigation is still owed. */
export const INVESTIGATION_PENDING: ComplaintStatus[] = ['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION'];

export const STATUS_NAMES: Record<ComplaintStatus, string> = {
  RECEIVED: 'Received',
  CLASSIFIED: 'Classified',
  UNDER_INVESTIGATION: 'Under investigation',
  INVESTIGATED: 'Investigation complete',
  RESPONDED: 'Response sent',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
};

export const SOURCES = ['CUSTOMER', 'PATIENT', 'HEALTHCARE_PROFESSIONAL', 'DISTRIBUTOR', 'AUTHORITY'] as const;
export const CHANNELS = ['PHONE', 'EMAIL', 'LETTER', 'WEB', 'IN_PERSON', 'OTHER'] as const;
export const SEVERITIES = ['CRITICAL', 'MAJOR', 'MINOR'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const CATEGORIES = ['QUALITY_DEFECT', 'ADVERSE_EVENT', 'COUNTERFEIT_SUSPECT', 'PACKAGING', 'SERVICE'] as const;
export const BATCH_RECORD_REVIEWS = ['NO_ANOMALY', 'ANOMALY_FOUND', 'NOT_APPLICABLE'] as const;
export const RETAINED_RESULTS = ['CONFORMS', 'DOES_NOT_CONFORM', 'NOT_AVAILABLE', 'NOT_APPLICABLE'] as const;
export const JUSTIFIED = ['JUSTIFIED', 'NOT_JUSTIFIED', 'INCONCLUSIVE'] as const;
export const LINK_RELATIONS = ['DEVIATION', 'CAPA', 'RECALL', 'OTHER'] as const;

// ─────────────────────────── Due dates ───────────────────────────

export interface DueRules {
  /** Working days allowed to acknowledge the complaint to the complainant. */
  ackWorkingDays: number;
  /** Calendar days allowed to complete the investigation, by severity. */
  investigationDays: Record<Severity, number>;
  /** Days of the week that are not working days (0 = Sunday … 6 = Saturday). */
  weekend: number[];
  /** Public holidays as YYYY-MM-DD, skipped like weekend days. */
  holidays: string[];
}

/** The defaults. Change them here, or pass other rules to `complaintDueDates`. */
export const DEFAULT_DUE_RULES: DueRules = {
  ackWorkingDays: 2,
  investigationDays: { CRITICAL: 30, MAJOR: 45, MINOR: 60 },
  weekend: [0, 6],
  holidays: [],
};

const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The date `n` working days after `from` (the day of receipt does not count). Dates are handled in UTC. */
export const addWorkingDays = (from: Date, n: number, rules: Pick<DueRules, 'weekend' | 'holidays'> = DEFAULT_DUE_RULES): Date => {
  // A calendar with no working day at all would never end; fall back to calendar days.
  if (rules.weekend.length >= 7) return new Date(from.getTime() + n * DAY);
  let d = new Date(from.getTime());
  let left = Math.max(0, Math.floor(n));
  while (left > 0) {
    d = new Date(d.getTime() + DAY);
    if (!rules.weekend.includes(d.getUTCDay()) && !rules.holidays.includes(ymd(d))) left -= 1;
  }
  return d;
};

/**
 * Due dates of a complaint. The acknowledgement is always due; the
 * investigation is due once the severity is known.
 */
export const complaintDueDates = (
  receivedAt: Date,
  severity: Severity | null | undefined,
  rules: DueRules = DEFAULT_DUE_RULES,
): { ackDueAt: Date; investigationDueAt: Date | null } => ({
  ackDueAt: addWorkingDays(receivedAt, rules.ackWorkingDays, rules),
  investigationDueAt: severity ? new Date(receivedAt.getTime() + rules.investigationDays[severity] * DAY) : null,
});

// ─────────────────────────── Repeat complaints ───────────────────────────

export interface RepeatFacts {
  id?: string;
  status?: string;
  productId?: string | null;
  productName: string;
  batchId?: string | null;
  batchNo?: string | null;
  category?: string | null;
  defectType?: string | null;
  receivedAt: Date;
}

const norm = (s?: string | null) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const sameProduct = (a: RepeatFacts, b: RepeatFacts) =>
  a.productId && b.productId ? a.productId === b.productId : norm(a.productName) !== '' && norm(a.productName) === norm(b.productName);
const sameBatch = (a: RepeatFacts, b: RepeatFacts) => {
  if (a.batchId && b.batchId) return a.batchId === b.batchId;
  return norm(a.batchNo) !== '' && norm(a.batchNo) === norm(b.batchNo) && sameProduct(a, b);
};

/** Days back that an earlier complaint about the same defect still counts as a repeat. */
export const REPEAT_WINDOW_DAYS = 365;

/**
 * Earlier complaints this one repeats: on the same batch (any date), or about
 * the same product and defect category within the window. Cancelled complaints
 * and the complaint itself are left out. When both complaints name a defect
 * type, the types must match as well.
 */
export const detectRepeats = (
  c: RepeatFacts,
  earlier: (RepeatFacts & { id: string })[],
  windowDays: number = REPEAT_WINDOW_DAYS,
): { isRepeat: boolean; sameBatch: string[]; sameDefect: string[] } => {
  const others = earlier.filter((e) => e.id !== c.id && e.status !== 'CANCELLED' && e.receivedAt.getTime() <= c.receivedAt.getTime());
  const batch = others.filter((e) => sameBatch(c, e)).map((e) => e.id);
  const since = c.receivedAt.getTime() - windowDays * DAY;
  const defect = others
    .filter((e) =>
      !!c.category && c.category === e.category && sameProduct(c, e) && e.receivedAt.getTime() >= since
      && (!norm(c.defectType) || !norm(e.defectType) || norm(c.defectType) === norm(e.defectType)))
    .map((e) => e.id);
  return { isRepeat: batch.length > 0 || defect.length > 0, sameBatch: batch, sameDefect: defect };
};

// ─────────────────────────── Status flow ───────────────────────────

/** What the flow needs to know about a complaint. */
export interface ComplaintFacts {
  severity?: string | null;
  category?: string | null;
  ownerId?: string | null;
  acknowledgedAt?: Date | null;
  batchRecordReview?: string | null;
  retainedSampleResult?: string | null;
  rootCause?: string | null;
  justified?: string | null;
  otherBatchesAffected?: boolean | null;
  reportable?: boolean | null;
  reportSubmittedAt?: Date | null;
  respondedAt?: Date | null;
  responseSummary?: string | null;
}

const need = (ok: unknown, text: string) => (ok ? [] : [text]);
const filled = (s?: string | null) => !!s && s.trim().length > 0;

export const TRANSITIONS: TransitionRule<ComplaintStatus, ComplaintFacts>[] = [
  {
    from: ['RECEIVED'], to: 'CLASSIFIED', label: 'Confirm classification', permission: 'complaint.update', signed: false, reasonRequired: false,
    missing: (c) => [...need(c.severity, 'set the severity'), ...need(c.category, 'set the category')],
  },
  {
    from: ['CLASSIFIED'], to: 'UNDER_INVESTIGATION', label: 'Start investigation', permission: 'complaint.investigate', signed: false, reasonRequired: false,
    missing: (c) => need(c.ownerId, 'assign an investigation owner'),
  },
  {
    from: ['UNDER_INVESTIGATION'], to: 'INVESTIGATED', label: 'Complete investigation', permission: 'complaint.investigate', signed: false, reasonRequired: false,
    missing: (c) => [
      ...need(c.batchRecordReview, 'record the batch record review'),
      ...need(c.retainedSampleResult, 'record the retained sample check'),
      ...need(filled(c.rootCause), 'record the root cause'),
      ...need(c.justified, 'decide whether the complaint is justified'),
      ...need(c.otherBatchesAffected !== null && c.otherBatchesAffected !== undefined, 'assess the impact on other batches'),
      ...need(c.reportable !== null && c.reportable !== undefined, 'record the reportability decision'),
    ],
  },
  {
    from: ['INVESTIGATED'], to: 'UNDER_INVESTIGATION', label: 'Return to investigation', permission: 'complaint.investigate', signed: false, reasonRequired: true,
  },
  {
    from: ['INVESTIGATED'], to: 'RESPONDED', label: 'Record response sent', permission: 'complaint.update', signed: false, reasonRequired: false,
    missing: (c) => [
      ...need(c.acknowledgedAt, 'record the acknowledgement to the complainant'),
      ...need(c.respondedAt && filled(c.responseSummary), 'record the response date and summary'),
    ],
  },
  {
    from: ['RESPONDED'], to: 'CLOSED', label: 'Close complaint', permission: 'complaint.close', signed: true, reasonRequired: true, meaning: 'Complaint closed',
    missing: (c) => need(!(c.reportable === true && !c.reportSubmittedAt), 'record the date the report was submitted to the authority'),
  },
  {
    from: ['CLOSED'], to: 'UNDER_INVESTIGATION', label: 'Reopen complaint', permission: 'complaint.reopen', signed: true, reasonRequired: true, meaning: 'Complaint reopened',
  },
  {
    from: ['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION'], to: 'CANCELLED', label: 'Cancel complaint', permission: 'complaint.close', signed: true, reasonRequired: true, meaning: 'Complaint cancelled',
  },
];

// ─────────────────────────── Editing ───────────────────────────

export type Section = 'intake' | 'classification' | 'acknowledgement' | 'investigation' | 'reportability' | 'response' | 'links';

const EDITABLE: Record<Section, ComplaintStatus[]> = {
  intake: ['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION'],
  classification: ['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION'],
  acknowledgement: OPEN_STATUSES,
  investigation: ['UNDER_INVESTIGATION'],
  // The submission date is often known only after the response has gone out.
  reportability: ['UNDER_INVESTIGATION', 'INVESTIGATED', 'RESPONDED'],
  response: ['INVESTIGATED'],
  links: OPEN_STATUSES,
};

export const SECTION_PERMISSION: Record<Section, string> = {
  intake: 'complaint.update',
  classification: 'complaint.update',
  acknowledgement: 'complaint.update',
  investigation: 'complaint.investigate',
  reportability: 'complaint.investigate',
  response: 'complaint.update',
  links: 'complaint.update',
};

export const canEditSection = (status: string, section: Section): boolean => EDITABLE[section].includes(status as ComplaintStatus);

// ─────────────────────────── Overdue ───────────────────────────

export interface DueFacts {
  status: string;
  ackDueAt?: Date | null;
  acknowledgedAt?: Date | null;
  investigationDueAt?: Date | null;
  reportable?: boolean | null;
  reportDeadline?: Date | null;
  reportSubmittedAt?: Date | null;
}

const isOpen = (status: string) => OPEN_STATUSES.includes(status as ComplaintStatus);
const past = (d: Date | null | undefined, now: Date) => !!d && d.getTime() < now.getTime();

export const overdueFlags = (c: DueFacts, now: Date = new Date()) => {
  const ack = isOpen(c.status) && !c.acknowledgedAt && past(c.ackDueAt, now);
  const investigation = INVESTIGATION_PENDING.includes(c.status as ComplaintStatus) && past(c.investigationDueAt, now);
  const report = isOpen(c.status) && c.reportable === true && !c.reportSubmittedAt && past(c.reportDeadline, now);
  return { ack, investigation, report, any: ack || investigation || report };
};

// ─────────────────────────── Board figures ───────────────────────────

export interface BoardRow extends DueFacts {
  id: string;
  complaintNo: string;
  receivedAt: Date;
  closedAt?: Date | null;
  severity?: string | null;
  category?: string | null;
  productName: string;
  country?: string | null;
  justified?: string | null;
  isRepeat: boolean;
}

const monthKey = (d: Date) => d.toISOString().slice(0, 7);
const countBy = (rows: BoardRow[], key: (r: BoardRow) => string | null | undefined, top?: number) => {
  const m = new Map<string, number>();
  for (const r of rows) { const k = key(r) || 'Not set'; m.set(k, (m.get(k) ?? 0) + 1); }
  const out = [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return top ? out.slice(0, top) : out;
};

/**
 * Everything the complaints board shows. "In the period" means received in the
 * last `months` calendar months including the current one; cancelled
 * complaints are left out of every figure.
 */
export const summariseComplaints = (all: BoardRow[], now: Date = new Date(), months = 12) => {
  const rows = all.filter((r) => r.status !== 'CANCELLED');
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
  const inPeriod = rows.filter((r) => r.receivedAt.getTime() >= start.getTime());
  const open = rows.filter((r) => isOpen(r.status));
  const flags = new Map(open.map((r) => [r.id, overdueFlags(r, now)]));
  const closedInPeriod = rows.filter((r) => r.status === 'CLOSED' && r.closedAt && r.closedAt.getTime() >= start.getTime());
  const daysToClose = closedInPeriod.map((r) => (r.closedAt!.getTime() - r.receivedAt.getTime()) / DAY);
  const decided = inPeriod.filter((r) => r.justified === 'JUSTIFIED' || r.justified === 'NOT_JUSTIFIED');

  const byMonth: { month: string; received: number; closed: number }[] = [];
  for (let i = 0; i < months; i += 1) {
    const key = monthKey(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1)));
    byMonth.push({
      month: key,
      received: rows.filter((r) => monthKey(r.receivedAt) === key).length,
      closed: rows.filter((r) => r.status === 'CLOSED' && r.closedAt && monthKey(r.closedAt) === key).length,
    });
  }

  return {
    kpis: {
      open: open.length,
      critical_open: open.filter((r) => r.severity === 'CRITICAL').length,
      overdue_acknowledgement: open.filter((r) => flags.get(r.id)!.ack).length,
      overdue_investigation: open.filter((r) => flags.get(r.id)!.investigation).length,
      reports_pending: open.filter((r) => r.reportable === true && !r.reportSubmittedAt).length,
      reports_overdue: open.filter((r) => flags.get(r.id)!.report).length,
      received_in_period: inPeriod.length,
      closed_in_period: closedInPeriod.length,
      repeats_in_period: inPeriod.filter((r) => r.isRepeat).length,
      avg_days_to_close: daysToClose.length ? Math.round((daysToClose.reduce((a, b) => a + b, 0) / daysToClose.length) * 10) / 10 : null,
      justified_pct: decided.length ? Math.round((decided.filter((r) => r.justified === 'JUSTIFIED').length / decided.length) * 100) : null,
    },
    by_month: byMonth,
    by_status: STATUSES.filter((s) => s !== 'CANCELLED').map((s) => ({ name: s, count: rows.filter((r) => r.status === s).length })),
    by_severity: SEVERITIES.map((s) => ({ name: s as string, count: inPeriod.filter((r) => r.severity === s).length }))
      .concat([{ name: 'NOT_SET', count: inPeriod.filter((r) => !r.severity).length }]),
    by_category: countBy(inPeriod, (r) => r.category),
    by_product: countBy(inPeriod, (r) => r.productName, 8),
    by_market: countBy(inPeriod, (r) => r.country, 8),
  };
};
