/**
 * Product recall: the rules, with no database behind them so each one is
 * unit-tested (tests/unit/recall-rules.test.ts).
 *
 *  - the status flow (the same for a real and a mock recall)
 *  - which part of the record may be edited in which status
 *  - quantity reconciliation
 *  - the figures on the recall board, with mock recalls kept out of the real ones
 */
import type { TransitionRule } from '../../lib/record-transition';

export const STATUSES = ['INITIATED', 'NOTIFYING', 'RETRIEVING', 'EFFECTIVENESS_CHECK', 'CLOSED', 'CANCELLED'] as const;
export type RecallStatus = (typeof STATUSES)[number];
export const OPEN_STATUSES: RecallStatus[] = ['INITIATED', 'NOTIFYING', 'RETRIEVING', 'EFFECTIVENESS_CHECK'];

export const STATUS_NAMES: Record<RecallStatus, string> = {
  INITIATED: 'Initiated',
  NOTIFYING: 'Notifying consignees',
  RETRIEVING: 'Retrieving stock',
  EFFECTIVENESS_CHECK: 'Effectiveness check',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
};

export const TRIGGERS = ['COMPLAINT', 'DEVIATION', 'STABILITY', 'AUTHORITY', 'OTHER'] as const;
export const CLASSES = ['I', 'II', 'III'] as const;
export const DEPTHS = ['WHOLESALE', 'RETAIL', 'PATIENT'] as const;
export const TYPES = ['VOLUNTARY', 'MANDATED'] as const;
export const CONSIGNEE_TYPES = ['WHOLESALER', 'DISTRIBUTOR', 'RETAILER', 'PHARMACY', 'HOSPITAL', 'PATIENT', 'OTHER'] as const;
export const NOTIFY_CHANNELS = ['EMAIL', 'PHONE', 'LETTER', 'VISIT', 'PUBLIC_NOTICE', 'OTHER'] as const;
export const RETURN_KINDS = ['RETURNED', 'DESTROYED'] as const;
export const EFFECTIVENESS_LEVELS = ['A', 'B', 'C', 'D', 'E'] as const;
export const EFFECTIVENESS_RESULTS = ['EFFECTIVE', 'PARTLY_EFFECTIVE', 'NOT_EFFECTIVE'] as const;
export const LINK_RELATIONS = ['DEVIATION', 'CAPA', 'COMPLAINT', 'OTHER'] as const;

// ─────────────────────────── Status flow ───────────────────────────

/** What the flow needs to know about a recall. */
export interface RecallFacts {
  recallClass?: string | null;
  depth?: string | null;
  recallType?: string | null;
  healthHazardSummary?: string | null;
  batchCount: number;
  /** Distribution lines that have not been withdrawn. */
  lineCount: number;
  /** Of those, the lines with no notification date. */
  notNotified: number;
  traceCompletedAt?: Date | null;
  /** Authority notifications with no submission date. */
  authoritiesPending: number;
  effectivenessChecks: number;
  /** Quantity distributed and neither returned nor destroyed, over all batches. */
  unaccounted: number;
  unaccountedJustification?: string | null;
  closureSummary?: string | null;
}

const need = (ok: unknown, text: string) => (ok ? [] : [text]);
const filled = (s?: string | null) => !!s && s.trim().length > 0;

export const TRANSITIONS: TransitionRule<RecallStatus, RecallFacts>[] = [
  {
    from: ['INITIATED'], to: 'NOTIFYING', label: 'Sign recall decision', permission: 'recall.decide', signed: true, reasonRequired: true, meaning: 'Recall decided',
    missing: (r) => [
      ...need(r.recallClass, 'set the recall class'),
      ...need(r.depth, 'set the recall depth'),
      ...need(r.recallType, 'say whether the recall is voluntary or mandated'),
      ...need(filled(r.healthHazardSummary), 'summarise the health hazard assessment'),
      ...need(r.batchCount > 0, 'add at least one affected batch'),
    ],
  },
  {
    from: ['INITIATED'], to: 'CANCELLED', label: 'Decide that no recall is needed', permission: 'recall.decide', signed: true, reasonRequired: true, meaning: 'Recall not required',
  },
  {
    from: ['NOTIFYING'], to: 'RETRIEVING', label: 'Start retrieval', permission: 'recall.update', signed: false, reasonRequired: false,
    missing: (r) => [
      ...need(r.lineCount > 0, 'add the distribution list'),
      ...need(r.traceCompletedAt, 'confirm that the distribution list is complete'),
      ...need(r.lineCount === 0 || r.notNotified === 0, `record the notification of every consignee (${r.notNotified} not yet notified)`),
    ],
  },
  {
    from: ['RETRIEVING'], to: 'NOTIFYING', label: 'Return to notification', permission: 'recall.update', signed: false, reasonRequired: true,
  },
  {
    from: ['RETRIEVING'], to: 'EFFECTIVENESS_CHECK', label: 'Start effectiveness check', permission: 'recall.update', signed: false, reasonRequired: false,
    missing: (r) => need(r.authoritiesPending === 0, `record the submission of every authority notification (${r.authoritiesPending} not yet submitted)`),
  },
  {
    from: ['EFFECTIVENESS_CHECK'], to: 'RETRIEVING', label: 'Return to retrieval', permission: 'recall.update', signed: false, reasonRequired: true,
  },
  {
    from: ['EFFECTIVENESS_CHECK'], to: 'CLOSED', label: 'Close recall', permission: 'recall.close', signed: true, reasonRequired: true, meaning: 'Recall closed',
    missing: (r) => [
      ...need(r.effectivenessChecks > 0, 'record at least one effectiveness check'),
      ...need(filled(r.closureSummary), 'write the closure summary'),
      ...need(r.unaccounted <= 0 || filled(r.unaccountedJustification), 'justify the quantity that is not accounted for'),
    ],
  },
  {
    from: ['CLOSED'], to: 'EFFECTIVENESS_CHECK', label: 'Reopen recall', permission: 'recall.close', signed: true, reasonRequired: true, meaning: 'Recall reopened',
  },
];

// ─────────────────────────── Editing ───────────────────────────

export type Section = 'details' | 'coordination' | 'batches' | 'distribution' | 'notifications' | 'returns' | 'authorities' | 'effectiveness' | 'closure' | 'links';

const EDITABLE: Record<Section, RecallStatus[]> = {
  // Class, depth, type and hazard assessment are what the decision signature covers: locked once signed.
  details: ['INITIATED'],
  coordination: OPEN_STATUSES,
  batches: ['INITIATED', 'NOTIFYING', 'RETRIEVING'],
  distribution: ['INITIATED', 'NOTIFYING', 'RETRIEVING'],
  notifications: ['NOTIFYING', 'RETRIEVING'],
  returns: ['RETRIEVING', 'EFFECTIVENESS_CHECK'],
  authorities: OPEN_STATUSES,
  effectiveness: ['RETRIEVING', 'EFFECTIVENESS_CHECK'],
  closure: ['EFFECTIVENESS_CHECK'],
  links: OPEN_STATUSES,
};
export const SECTIONS = Object.keys(EDITABLE) as Section[];
export const canEditSection = (status: string, section: Section): boolean => EDITABLE[section].includes(status as RecallStatus);

// ─────────────────────────── Reconciliation ───────────────────────────

export interface BatchQty { id: string; batchNo: string; unit: string; qtyManufactured: number; qtyDistributed: number; qtyInStock: number }
export interface LineQty { id: string; recallBatchId: string; qtyShipped: number; isWithdrawn?: boolean }
export interface ReturnQty { distributionId: string; kind: string; quantity: number; isWithdrawn?: boolean }

const round = (n: number, places = 2) => { const f = 10 ** places; return Math.round((n + Number.EPSILON) * f) / f; };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export interface Reconciled {
  distributed: number;
  /** Quantity on the distribution list (shipped to named consignees). */
  traced: number;
  /** Share of the distributed quantity that is on the distribution list; null when nothing was distributed. */
  traced_pct: number | null;
  returned: number;
  destroyed: number;
  /** Returned plus destroyed at the consignee. */
  accounted: number;
  /** Share of the distributed quantity accounted for, never above 100; null when nothing was distributed. */
  accounted_pct: number | null;
  /** Distributed and not accounted for; never below zero. */
  unaccounted: number;
  /** More came back than was distributed: the amount over. A sign that a quantity is wrong. */
  over_returned: number;
}

const reconcileQty = (distributed: number, traced: number, returned: number, destroyed: number): Reconciled => {
  const accounted = returned + destroyed;
  return {
    distributed: round(distributed),
    traced: round(traced),
    traced_pct: distributed > 0 ? Math.min(100, round((traced / distributed) * 100, 1)) : null,
    returned: round(returned),
    destroyed: round(destroyed),
    accounted: round(accounted),
    accounted_pct: distributed > 0 ? Math.min(100, round((accounted / distributed) * 100, 1)) : null,
    unaccounted: round(Math.max(0, distributed - accounted)),
    over_returned: round(Math.max(0, accounted - distributed)),
  };
};

/**
 * Quantity reconciliation of a recall, per consignee, per batch and overall.
 * Withdrawn lines and withdrawn returns are ignored. The overall figures are
 * given only when every batch uses the same unit: tablets and bottles cannot
 * be added together.
 */
export const reconcile = (batches: BatchQty[], lines: LineQty[], returns: ReturnQty[]) => {
  const liveLines = lines.filter((l) => !l.isWithdrawn);
  const liveReturns = returns.filter((r) => !r.isWithdrawn);
  const got = (lineId: string, kind: string) => sum(liveReturns.filter((r) => r.distributionId === lineId && r.kind === kind).map((r) => r.quantity));

  const perLine = liveLines.map((l) => {
    const returned = got(l.id, 'RETURNED');
    const destroyed = got(l.id, 'DESTROYED');
    return {
      id: l.id, recall_batch_id: l.recallBatchId, shipped: round(l.qtyShipped), returned: round(returned), destroyed: round(destroyed),
      outstanding: round(Math.max(0, l.qtyShipped - returned - destroyed)),
      over_returned: round(Math.max(0, returned + destroyed - l.qtyShipped)),
    };
  });

  const perBatch = batches.map((b) => {
    const mine = perLine.filter((l) => l.recall_batch_id === b.id);
    return {
      id: b.id, batch_no: b.batchNo, unit: b.unit, manufactured: round(b.qtyManufactured), in_stock: round(b.qtyInStock),
      consignees: mine.length,
      ...reconcileQty(b.qtyDistributed, sum(mine.map((l) => l.shipped)), sum(mine.map((l) => l.returned)), sum(mine.map((l) => l.destroyed))),
    };
  });

  const units = [...new Set(batches.map((b) => b.unit.trim().toLowerCase()))];
  const sameUnit = units.length <= 1;
  const overall = sameUnit
    ? {
      unit: batches[0]?.unit ?? null,
      ...reconcileQty(sum(perBatch.map((b) => b.distributed)), sum(perBatch.map((b) => b.traced)), sum(perBatch.map((b) => b.returned)), sum(perBatch.map((b) => b.destroyed))),
    }
    : null;

  return {
    lines: perLine,
    batches: perBatch,
    /** Null when the batches use different units. */
    overall,
    mixed_units: !sameUnit,
    /** Used by the closure check: any quantity still out, in any unit. */
    unaccounted_any: round(sum(perBatch.map((b) => b.unaccounted))),
  };
};

/** Hours from the start of a recall to the confirmed-complete distribution list. */
export const timeToTraceHours = (initiatedAt: Date, traceCompletedAt?: Date | null): number | null =>
  traceCompletedAt ? round(Math.max(0, traceCompletedAt.getTime() - initiatedAt.getTime()) / 3_600_000, 1) : null;

// ─────────────────────────── Board figures ───────────────────────────

export interface BoardRow {
  id: string;
  isMock: boolean;
  status: string;
  recallClass?: string | null;
  triggerType: string;
  initiatedAt: Date;
  closedAt?: Date | null;
  traceCompletedAt?: Date | null;
  /** From `reconcile`; null when nothing was distributed or the units differ. */
  accountedPct?: number | null;
  notNotified: number;
  authoritiesOverdue: number;
}

const DAY = 86_400_000;
const monthKey = (d: Date) => d.toISOString().slice(0, 7);
const avg = (xs: number[], places = 1) => (xs.length ? round(sum(xs) / xs.length, places) : null);
const isOpen = (s: string) => OPEN_STATUSES.includes(s as RecallStatus);

/**
 * Everything the recall board shows. Real figures never include a mock recall;
 * mock recalls are reported in their own block. Cancelled records ("no recall
 * needed") are left out of both.
 */
export const summariseRecalls = (all: BoardRow[], now: Date = new Date(), months = 12) => {
  const live = all.filter((r) => r.status !== 'CANCELLED');
  const real = live.filter((r) => !r.isMock);
  const mock = live.filter((r) => r.isMock);
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
  const since = (d?: Date | null) => !!d && d.getTime() >= start.getTime();

  const open = real.filter((r) => isOpen(r.status));
  const closed = real.filter((r) => r.status === 'CLOSED' && since(r.closedAt));
  const mockInPeriod = mock.filter((r) => since(r.initiatedAt));
  const traced = mockInPeriod.map((r) => timeToTraceHours(r.initiatedAt, r.traceCompletedAt)).filter((h): h is number => h !== null);
  const lastMock = [...mock].sort((a, b) => b.initiatedAt.getTime() - a.initiatedAt.getTime())[0];

  const byMonth: { month: string; recalls: number; mock_recalls: number }[] = [];
  for (let i = 0; i < months; i += 1) {
    const key = monthKey(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1)));
    byMonth.push({
      month: key,
      recalls: real.filter((r) => monthKey(r.initiatedAt) === key).length,
      mock_recalls: mock.filter((r) => monthKey(r.initiatedAt) === key).length,
    });
  }
  const realInPeriod = real.filter((r) => since(r.initiatedAt));

  return {
    kpis: {
      open: open.length,
      class_i_open: open.filter((r) => r.recallClass === 'I').length,
      started_in_period: realInPeriod.length,
      closed_in_period: closed.length,
      avg_days_to_close: avg(closed.map((r) => (r.closedAt!.getTime() - r.initiatedAt.getTime()) / DAY)),
      consignees_not_notified: sum(open.filter((r) => r.status !== 'INITIATED').map((r) => r.notNotified)),
      authority_notifications_overdue: sum(open.map((r) => r.authoritiesOverdue)),
      avg_accounted_pct: avg(open.map((r) => r.accountedPct).filter((p): p is number => p !== null && p !== undefined)),
    },
    mock: {
      open: mock.filter((r) => isOpen(r.status)).length,
      run_in_period: mockInPeriod.length,
      last_started_at: lastMock?.initiatedAt ?? null,
      last_trace_hours: lastMock ? timeToTraceHours(lastMock.initiatedAt, lastMock.traceCompletedAt) : null,
      avg_trace_hours: avg(traced),
    },
    by_month: byMonth,
    by_status: OPEN_STATUSES.concat(['CLOSED']).map((s) => ({ name: s as string, count: real.filter((r) => r.status === s).length })),
    by_class: CLASSES.map((c) => ({ name: c as string, count: realInPeriod.filter((r) => r.recallClass === c).length }))
      .concat([{ name: 'NOT_SET', count: realInPeriod.filter((r) => !r.recallClass).length }]),
    by_trigger: TRIGGERS.map((t) => ({ name: t as string, count: realInPeriod.filter((r) => r.triggerType === t).length })),
  };
};
