/**
 * LIMS 2.0 — L11 TAT/workload + L12 dashboard & data-review. All derived from
 * existing tables, no new schema.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { AuditReviewQuery } from './lims-analytics.schema';

const DAY = 86_400_000;

/** L12 — LIMS dashboard KPIs. */
export const dashboard = async () => {
  const now = new Date();
  const in30 = new Date(now.getTime() + 30 * DAY);
  const since30 = new Date(now.getTime() - 30 * DAY);

  const [sampleByStatus, pendingReviews, openOos, totalSamples30, oosSamples30, qcRejects30, stabilityDue, equipmentOverdue, certsExpiring, coasIssued, samplesInTesting] = await Promise.all([
    prisma.sample.groupBy({ by: ['status'], where: { isDeleted: false }, _count: true }),
    prisma.sampleTest.count({ where: { status: 'COMPLETED', reviewStatus: 'PENDING' } }),
    prisma.oosInvestigation.count({ where: { status: { not: 'CLOSED' } } }),
    prisma.sample.count({ where: { isDeleted: false, createdAt: { gte: since30 } } }),
    prisma.sampleTest.count({ where: { overallResult: 'OOS', createdAt: { gte: since30 } } }),
    prisma.qcResult.count({ where: { status: 'REJECT', createdAt: { gte: since30 } } }),
    prisma.stabilityPull.count({ where: { status: 'DUE' } }),
    prisma.equipment.count({ where: { isDeleted: false, calibrationDueAt: { lt: now } } }),
    prisma.certification.count({ where: { isDeleted: false, expiryDate: { lte: in30 } } }),
    prisma.coa.count({ where: { isDeleted: false, status: 'ISSUED' } }),
    prisma.sample.count({ where: { isDeleted: false, status: 'IN_TESTING' } }),
  ]);

  return {
    samples_by_status: sampleByStatus.map((s) => ({ status: s.status, count: s._count })),
    kpis: {
      samples_in_testing: samplesInTesting,
      pending_reviews: pendingReviews,
      open_oos: openOos,
      oos_rate_30d: totalSamples30 ? Math.round((oosSamples30 / totalSamples30) * 1000) / 10 : 0,
      qc_rejects_30d: qcRejects30,
      stability_due_pulls: stabilityDue,
      equipment_overdue: equipmentOverdue,
      certs_expiring_30d: certsExpiring,
      coas_issued: coasIssued,
    },
  };
};

/** L11 — turnaround time over released samples. */
export const tat = async () => {
  const released = await prisma.sample.findMany({ where: { isDeleted: false, status: 'RELEASED', releasedAt: { not: null }, receivedAt: { not: null } }, select: { receivedAt: true, releasedAt: true }, take: 500, orderBy: { releasedAt: 'desc' } });
  const days = released.map((s) => (+s.releasedAt! - +s.receivedAt!) / DAY).filter((d) => d >= 0);
  const avg = days.length ? days.reduce((a, b) => a + b, 0) / days.length : 0;
  const sorted = [...days].sort((a, b) => a - b);
  const p90 = sorted.length ? sorted[Math.floor(sorted.length * 0.9)] : 0;
  const overdue = await prisma.sample.count({ where: { isDeleted: false, status: 'IN_TESTING', receivedAt: { lt: new Date(Date.now() - 10 * DAY) } } });
  return { released_count: days.length, avg_tat_days: Math.round(avg * 10) / 10, p90_tat_days: Math.round(p90 * 10) / 10, overdue_in_testing: overdue };
};

/** L11 — analyst workload + backlog. */
export const workload = async () => {
  const byStatus = await prisma.sampleTest.groupBy({ by: ['status'], _count: true });
  const byAnalyst = await prisma.sampleTest.groupBy({ by: ['analystName'], where: { status: { in: ['PENDING', 'IN_PROGRESS', 'COMPLETED'] } }, _count: true });
  return {
    by_status: byStatus.map((s) => ({ status: s.status, count: s._count })),
    by_analyst: byAnalyst.map((a) => ({ analyst: a.analystName ?? 'Unassigned', count: a._count })).sort((a, b) => b.count - a.count),
    open_worklists: await prisma.worklist.count({ where: { isDeleted: false, status: { not: 'CLOSED' } } }),
  };
};

/** L12 — data-review: filterable audit-trail feed. */
export const auditReview = async (q: AuditReviewQuery) => {
  const where: Prisma.AuditTrailEntryWhereInput = {};
  if (q.entity_type) where.entityType = q.entity_type;
  if (q.action) where.action = q.action;
  if (q.user) where.userName = { contains: q.user, mode: 'insensitive' };
  if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
  if (q.search) where.OR = [{ entityType: { contains: q.search, mode: 'insensitive' } }, { newValue: { contains: q.search, mode: 'insensitive' } }, { reason: { contains: q.search, mode: 'insensitive' } }];
  const take = q.page_size ?? 100;
  const [total, rows] = await Promise.all([
    prisma.auditTrailEntry.count({ where }),
    prisma.auditTrailEntry.findMany({ where, orderBy: { createdAt: 'desc' }, take, skip: ((q.page ?? 1) - 1) * take }),
  ]);
  return {
    total, page: q.page ?? 1, page_size: take,
    data: rows.map((t) => ({ id: t.id, entity_type: t.entityType, entity_id: t.entityId, action: t.action, field: t.field, old_value: t.oldValue, new_value: t.newValue, reason: t.reason, user_name: t.userName, created_at: t.createdAt })),
  };
};

/** Distinct entity types present in the trail — for the review filter. */
export const auditEntityTypes = async () => {
  const rows = await prisma.auditTrailEntry.findMany({ distinct: ['entityType'], select: { entityType: true }, orderBy: { entityType: 'asc' } });
  return { data: rows.map((r) => r.entityType) };
};

// ─── Module overview (the LIMS dashboard) ────────────────────────────────────
// One call returns a block per LIMS module. A block is only computed and sent
// when the caller holds that module's read permission, so the dashboard can
// never show figures from a module the user may not open.
//
// Two filters: a look-back period (for everything counted "in the period") and
// a product. The product narrows the blocks that hang off a product (samples,
// tests, investigations, batches, certificates, retained samples, stability);
// QC runs, monitoring, lab resources and data integrity are lab-wide.

export interface OverviewFilter { days: number; /** A calendar year; when given it replaces `days`. */ year?: number; productId?: string }
/** `since` to `until` is the reporting window; `now` is used for what is open or due today. */
interface F { now: Date; since: Date; until: Date; productId?: string }
const within = (f: F) => ({ gte: f.since, lt: f.until });

const OPEN_SAMPLE = ['REGISTERED', 'IN_TESTING', 'IN_REVIEW'] as const;
const groupCount = <T extends string>(rows: { _count: number }[], key: (r: any) => T) =>
  rows.map((r) => ({ key: key(r), count: r._count }));
const round1 = (n: number) => Math.round(n * 10) / 10;
/** Monday 00:00 UTC of the week holding `d`. */
const weekStart = (d: Date) => {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x;
};
/** Weekly buckets covering the period: the x axis of every trend chart. */
const weekly = <T extends object>(f: F, zero: () => T) => {
  const last = weekStart(new Date(f.until.getTime() - 1));
  const weeksN = Math.min(54, Math.max(4, Math.round((last.getTime() - weekStart(f.since).getTime()) / (7 * DAY)) + 1));
  const from = new Date(last.getTime() - (weeksN - 1) * 7 * DAY);
  const rows = Array.from({ length: weeksN }, (_, i) => ({ week: new Date(from.getTime() + i * 7 * DAY).toISOString().slice(0, 10), ...zero() }));
  const at = (d: Date): (typeof rows)[number] | undefined => rows[Math.floor((weekStart(d).getTime() - from.getTime()) / (7 * DAY))];
  return { from, rows, at };
};
/** Ageing buckets for open records: how long each has been open, in days. */
const AGE_BUCKETS: [string, number][] = [['0–3 d', 3], ['4–7 d', 7], ['8–14 d', 14], ['15–30 d', 30], ['> 30 d', Infinity]];
const ageing = (now: Date, opened: Date[]) => {
  const out = AGE_BUCKETS.map(([bucket]) => ({ bucket, count: 0 }));
  for (const d of opened) {
    const age = (+now - +d) / DAY;
    out[AGE_BUCKETS.findIndex(([, max]) => age <= max)].count += 1;
  }
  return out;
};
const ahead = (f: F, days: number) => new Date(f.now.getTime() + days * DAY);

const samplesBlock = async (f: F) => {
  const { now } = f;
  const base: Prisma.SampleWhereInput = { isDeleted: false, ...(f.productId ? { productId: f.productId } : {}) };
  const wk = weekly(f, () => ({ registered: 0, released: 0, avg_tat_days: null as number | null }));
  const [openDates, byStatus, overdue, dueSoon, registered, released, tatRows, oldest] = await Promise.all([
    prisma.sample.findMany({ where: { ...base, status: { in: [...OPEN_SAMPLE] } }, select: { createdAt: true }, take: 5000 }),
    prisma.sample.groupBy({ by: ['status'], where: base, _count: true }),
    prisma.sample.count({ where: { ...base, status: { in: [...OPEN_SAMPLE] }, dueAt: { lt: now } } }),
    prisma.sample.count({ where: { ...base, status: { in: [...OPEN_SAMPLE] }, dueAt: { gte: now, lte: ahead(f, 3) } } }),
    prisma.sample.findMany({ where: { ...base, createdAt: within(f) }, select: { createdAt: true } }),
    prisma.sample.findMany({ where: { ...base, releasedAt: within(f) }, select: { releasedAt: true, receivedAt: true, dueAt: true } }),
    prisma.sample.findMany({ where: { ...base, status: 'RELEASED', releasedAt: within(f), receivedAt: { not: null } }, select: { receivedAt: true, releasedAt: true } }),
    prisma.sample.findMany({
      where: { ...base, status: { in: [...OPEN_SAMPLE] } },
      orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      take: 10,
      select: { id: true, sampleNumber: true, productName: true, batchNo: true, status: true, dueAt: true, createdAt: true },
    }),
  ]);
  const weeks = wk.rows;
  const tatSum = new Map<string, { sum: number; n: number }>();
  for (const r of registered) { const w = wk.at(r.createdAt); if (w) w.registered += 1; }
  for (const r of released) {
    const w = wk.at(r.releasedAt!);
    if (!w) continue;
    w.released += 1;
    if (r.receivedAt && r.releasedAt! >= r.receivedAt) {
      const t = tatSum.get(w.week) ?? { sum: 0, n: 0 };
      t.sum += (+r.releasedAt! - +r.receivedAt) / DAY; t.n += 1; tatSum.set(w.week, t);
    }
  }
  for (const w of weeks) { const t = tatSum.get(w.week); if (t) w.avg_tat_days = round1(t.sum / t.n); }
  const days = tatRows.map((s) => (+s.releasedAt! - +s.receivedAt!) / DAY).filter((d) => d >= 0).sort((a, b) => a - b);
  const count = (s: string) => byStatus.find((r) => r.status === s)?._count ?? 0;
  return {
    by_status: groupCount(byStatus, (r) => r.status),
    open: OPEN_SAMPLE.reduce((a, s) => a + count(s), 0),
    awaiting_testing: count('REGISTERED'),
    in_testing: count('IN_TESTING'),
    in_review: count('IN_REVIEW'),
    overdue,
    due_in_3_days: dueSoon,
    ageing: ageing(now, openDates.map((o) => o.createdAt)),
    on_time: (() => {
      const due = released.filter((r) => r.dueAt);
      const ok = due.filter((r) => r.releasedAt! <= r.dueAt!).length;
      return { with_due_date: due.length, on_time: ok, pct: due.length ? round1((ok / due.length) * 100) : null };
    })(),
    registered_in_period: registered.length,
    released_in_period: released.length,
    weekly: weeks,
    tat: {
      released: days.length,
      avg_days: days.length ? round1(days.reduce((a, b) => a + b, 0) / days.length) : null,
      p90_days: days.length ? round1(days[Math.min(days.length - 1, Math.floor(days.length * 0.9))]) : null,
    },
    oldest_open: oldest.map((s) => ({ id: s.id, number: s.sampleNumber, product: s.productName, batch_no: s.batchNo, status: s.status, due_at: s.dueAt, created_at: s.createdAt })),
  };
};

const testingBlock = async (f: F) => {
  const base: Prisma.SampleTestWhereInput = f.productId ? { sample: { productId: f.productId } } : {};
  const wk = weekly(f, () => ({ pass: 0, not_pass: 0 }));
  const [done, byStatus, byAnalyst, pendingReview, worklists] = await Promise.all([
    prisma.sampleTest.findMany({ where: { ...base, completedAt: within(f), overallResult: { not: null } }, select: { completedAt: true, overallResult: true } }),
    prisma.sampleTest.groupBy({ by: ['status'], where: base, _count: true }),
    prisma.sampleTest.groupBy({ by: ['analystName'], where: { ...base, status: { in: ['PENDING', 'IN_PROGRESS'] } }, _count: true }),
    prisma.sampleTest.count({ where: { ...base, status: 'COMPLETED', reviewStatus: 'PENDING' } }),
    prisma.worklist.groupBy({ by: ['status'], where: { isDeleted: false }, _count: true }),
  ]);
  const n = (s: string) => byStatus.find((r) => r.status === s)?._count ?? 0;
  for (const t of done) { const w = wk.at(t.completedAt!); if (w) { if (t.overallResult === 'PASS') w.pass += 1; else w.not_pass += 1; } }
  return {
    weekly_results: wk.rows,
    by_status: groupCount(byStatus, (r) => r.status),
    pending: n('PENDING'),
    in_progress: n('IN_PROGRESS'),
    pending_review: pendingReview,
    by_analyst: byAnalyst.map((a) => ({ analyst: a.analystName ?? 'Unassigned', count: a._count })).sort((a, b) => b.count - a.count).slice(0, 8),
    open_worklists: worklists.filter((w) => w.status !== 'CLOSED').reduce((a, w) => a + w._count, 0),
  };
};

const oosBlock = async (f: F) => {
  const { now } = f;
  const base: Prisma.OosInvestigationWhereInput = f.productId ? { sample: { productId: f.productId } } : {};
  const tests: Prisma.SampleTestWhereInput = f.productId ? { sample: { productId: f.productId } } : {};
  const wk = weekly(f, () => ({ opened: 0, closed: 0 }));
  const [moved, open, byPhase, testsDone, oosTests, opened, closed] = await Promise.all([
    prisma.oosInvestigation.findMany({ where: { ...base, OR: [{ openedAt: within(f) }, { closedAt: within(f) }] }, select: { openedAt: true, closedAt: true } }),
    prisma.oosInvestigation.findMany({ where: { ...base, status: { not: 'CLOSED' } }, orderBy: { openedAt: 'asc' }, select: { id: true, code: true, title: true, kind: true, phase: true, openedAt: true } }),
    prisma.oosInvestigation.groupBy({ by: ['phase'], where: { ...base, status: { not: 'CLOSED' } }, _count: true }),
    prisma.sampleTest.count({ where: { ...tests, completedAt: within(f) } }),
    prisma.sampleTest.count({ where: { ...tests, overallResult: 'OOS', completedAt: within(f) } }),
    prisma.oosInvestigation.count({ where: { ...base, openedAt: within(f) } }),
    prisma.oosInvestigation.count({ where: { ...base, closedAt: within(f) } }),
  ]);
  for (const o of moved) {
    const a = wk.at(o.openedAt); if (a) a.opened += 1;
    const b = o.closedAt ? wk.at(o.closedAt) : undefined; if (b) b.closed += 1;
  }
  return {
    weekly: wk.rows,
    ageing: ageing(now, open.map((o) => o.openedAt)),
    open: open.length,
    open_oos: open.filter((o) => o.kind !== 'OOT').length,
    open_oot: open.filter((o) => o.kind === 'OOT').length,
    open_over_30_days: open.filter((o) => +now - +o.openedAt > 30 * DAY).length,
    by_phase: groupCount(byPhase, (r) => r.phase),
    opened_in_period: opened,
    closed_in_period: closed,
    tests_completed: testsDone,
    oos_tests: oosTests,
    oos_rate: testsDone ? round1((oosTests / testsDone) * 100) : null,
    oldest_open: open.slice(0, 10).map((o) => ({ id: o.id, code: o.code, title: o.title, kind: o.kind, phase: o.phase, age_days: Math.floor((+now - +o.openedAt) / DAY) })),
  };
};

const qcBlock = async (f: F) => {
  const [rows, last] = await Promise.all([
    prisma.qcResult.groupBy({ by: ['status'], where: { measuredAt: within(f) }, _count: true }),
    prisma.qcResult.findMany({ where: { measuredAt: within(f), zScore: { not: null } }, orderBy: { measuredAt: 'desc' }, take: 60, select: { measuredAt: true, zScore: true, status: true, qcMaterial: { select: { name: true } } } }),
  ]);
  const n = (s: string) => rows.find((r) => r.status === s)?._count ?? 0;
  return { points: last.reverse().map((r) => ({ at: r.measuredAt, z: round1(r.zScore!), status: r.status, material: r.qcMaterial.name })), runs: rows.reduce((a, r) => a + r._count, 0), accept: n('ACCEPT'), warn: n('WARN'), reject: n('REJECT') };
};

const batchesBlock = async (f: F) => {
  const { now } = f;
  const base: Prisma.BatchWhereInput = { isDeleted: false, ...(f.productId ? { productId: f.productId } : {}) };
  const [byStatus, retest, expiring, awaiting] = await Promise.all([
    prisma.batch.groupBy({ by: ['status'], where: base, _count: true }),
    prisma.batch.count({ where: { ...base, status: { not: 'REJECTED' }, retestDate: { lte: ahead(f, 30) } } }),
    prisma.batch.count({ where: { ...base, status: { not: 'REJECTED' }, expDate: { gte: now, lte: ahead(f, 90) } } }),
    prisma.batch.findMany({ where: { ...base, status: 'QC_APPROVED' }, orderBy: { updatedAt: 'asc' }, take: 10, select: { id: true, batchNo: true, product: { select: { name: true } }, updatedAt: true } }),
  ]);
  const n = (s: string) => byStatus.find((r) => r.status === s)?._count ?? 0;
  return {
    by_status: groupCount(byStatus, (r) => r.status),
    in_progress: n('QUARANTINE') + n('UNDER_TEST') + n('QC_APPROVED'),
    quarantine: n('QUARANTINE'),
    under_test: n('UNDER_TEST'),
    awaiting_release: n('QC_APPROVED'),
    released: n('RELEASED'),
    rejected: n('REJECTED'),
    retest_due_30d: retest,
    expiring_90d: expiring,
    awaiting_release_list: awaiting.map((b) => ({ id: b.id, batch_no: b.batchNo, product: b.product?.name ?? '', since: b.updatedAt })),
  };
};

const coaBlock = async (f: F) => {
  const base: Prisma.CoaWhereInput = { isDeleted: false, ...(f.productId ? { sample: { productId: f.productId } } : {}) };
  const [byStatus, issued] = await Promise.all([
    prisma.coa.groupBy({ by: ['status'], where: base, _count: true }),
    prisma.coa.count({ where: { ...base, status: 'ISSUED', issuedAt: within(f) } }),
  ]);
  const n = (s: string) => byStatus.find((r) => r.status === s)?._count ?? 0;
  return { draft: n('DRAFT'), issued: n('ISSUED'), revoked: n('REVOKED'), issued_in_period: issued };
};

const retainedBlock = async (f: F) => {
  const base: Prisma.RetainedSampleWhereInput = f.productId ? { batch: { productId: f.productId } } : {};
  const [byStatus, pastRetention, due90] = await Promise.all([
    prisma.retainedSample.groupBy({ by: ['status'], where: base, _count: true }),
    prisma.retainedSample.count({ where: { ...base, status: 'RETAINED', retainUntil: { lt: f.now } } }),
    prisma.retainedSample.count({ where: { ...base, status: 'RETAINED', retainUntil: { gte: f.now, lte: ahead(f, 90) } } }),
  ]);
  const n = (s: string) => byStatus.find((r) => r.status === s)?._count ?? 0;
  return { retained: n('RETAINED'), on_hold: n('ON_HOLD'), destroyed: n('DESTROYED'), past_retention: pastRetention, retention_ends_90d: due90 };
};

const stabilityBlock = async (f: F) => {
  const { now } = f;
  const in30 = ahead(f, 30);
  const pending = { in: ['SCHEDULED', 'DUE'] };
  const studyWhere: Prisma.StabilityStudyWhereInput = { isDeleted: false, ...(f.productId ? { productId: f.productId } : {}) };
  const activeStudy = { study: { ...studyWhere, status: 'ACTIVE' } };
  const [byStatus, overdue, upcoming, awaitingTest, excursions, next] = await Promise.all([
    prisma.stabilityStudy.groupBy({ by: ['status'], where: studyWhere, _count: true }),
    prisma.stabilityPull.count({ where: { ...activeStudy, status: pending, scheduledDate: { lt: now } } }),
    prisma.stabilityPull.count({ where: { ...activeStudy, status: pending, scheduledDate: { gte: now, lte: in30 } } }),
    prisma.stabilityPull.count({ where: { ...activeStudy, status: 'PULLED' } }),
    prisma.stabilityExcursion.count({ where: { status: 'OPEN', study: studyWhere } }),
    prisma.stabilityPull.findMany({
      where: { ...activeStudy, status: pending, scheduledDate: { lte: in30 } },
      orderBy: { scheduledDate: 'asc' }, take: 10,
      select: { id: true, timepointLabel: true, conditionName: true, scheduledDate: true, study: { select: { id: true, code: true, productName: true } } },
    }),
  ]);
  const n = (s: string) => byStatus.find((r) => r.status === s)?._count ?? 0;
  // Pulls still to do, by calendar month, for the next six months (overdue ones sit in "Overdue").
  const horizon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 6, 1));
  const ahead6 = await prisma.stabilityPull.findMany({ where: { ...activeStudy, status: pending, scheduledDate: { lt: horizon } }, select: { scheduledDate: true } });
  const months = [{ month: 'Overdue', pulls: 0 }, ...Array.from({ length: 6 }, (_, i) => ({ month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)).toISOString().slice(0, 7), pulls: 0 }))];
  for (const p of ahead6) {
    const key = p.scheduledDate < now ? 'Overdue' : p.scheduledDate.toISOString().slice(0, 7);
    const m = months.find((x) => x.month === key); if (m) m.pulls += 1;
  }
  return {
    pulls_by_month: months,
    active_studies: n('ACTIVE'), draft_studies: n('DRAFT'), completed_studies: n('COMPLETED'),
    pulls_overdue: overdue, pulls_due_30d: upcoming, pulls_awaiting_test: awaitingTest, open_excursions: excursions,
    next_pulls: next.map((p) => ({ id: p.id, study_id: p.study.id, study_code: p.study.code, product: p.study.productName, timepoint: p.timepointLabel, condition: p.conditionName, scheduled: p.scheduledDate, overdue: p.scheduledDate < now })),
  };
};

const monitoringBlock = async (f: F) => {
  const wk = weekly(f, () => ({ within: 0, alert: 0, action: 0 }));
  const [results, rows, openExcursions, points, fillsDue, fillsIncubating] = await Promise.all([
    prisma.monitoringResult.findMany({ where: { sampledAt: within(f) }, select: { sampledAt: true, status: true } }),
    prisma.monitoringResult.groupBy({ by: ['kind', 'status'], where: { sampledAt: within(f) }, _count: true }),
    prisma.monitoringResult.count({ where: { excursionStatus: 'OPEN' } }),
    prisma.monitoringPoint.count({ where: { isActive: true } }),
    prisma.mediaFill.count({ where: { nextDue: { lte: ahead(f, 30) } } }),
    prisma.mediaFill.count({ where: { status: 'INCUBATING' } }),
  ]);
  const kind = (k: string) => {
    const of = (s: string) => rows.find((r) => r.kind === k && r.status === s)?._count ?? 0;
    return { within: of('WITHIN'), alert: of('ALERT'), action: of('ACTION') };
  };
  for (const r of results) { const w = wk.at(r.sampledAt); if (w) { if (r.status === 'ACTION') w.action += 1; else if (r.status === 'ALERT') w.alert += 1; else w.within += 1; } }
  return { weekly: wk.rows, active_points: points, open_excursions: openExcursions, em: kind('EM'), water: kind('WATER'), media_fills_due_30d: fillsDue, media_fills_incubating: fillsIncubating };
};

/** Expired / expiring-in-30-days counts for one stock register. */
const expiry = async (count: (where: any) => Promise<number>, live: object, now: Date) => {
  const [expired, soon] = await Promise.all([
    count({ ...live, expiryAt: { lt: now } }),
    count({ ...live, expiryAt: { gte: now, lte: new Date(now.getTime() + 30 * DAY) } }),
  ]);
  return { expired, expiring_30d: soon };
};

const resourcesBlock = async (keys: Set<string>, now: Date) => {
  const out: Record<string, unknown> = {};
  const jobs: Promise<void>[] = [];
  const add = (perm: string, name: string, fn: () => Promise<unknown>) => {
    if (keys.has(perm)) jobs.push(fn().then((v) => { out[name] = v; }));
  };
  add('reagent.read', 'reagents', () => expiry((where) => prisma.reagent.count({ where }), { isDeleted: false, status: { in: ['QUARANTINE', 'IN_USE'] } }, now));
  add('ref_standard.read', 'reference_standards', () => expiry((where) => prisma.referenceStandard.count({ where }), { isDeleted: false, status: { in: ['QUARANTINE', 'RELEASED'] } }, now));
  add('working_standard.read', 'working_standards', async () => ({
    ...(await expiry((where) => prisma.workingStandard.count({ where }), { isDeleted: false, status: { in: ['PENDING_VERIFICATION', 'RELEASED'] } }, now)),
    pending_verification: await prisma.workingStandard.count({ where: { isDeleted: false, status: 'PENDING_VERIFICATION' } }),
  }));
  add('solution.read', 'solutions', () => expiry((where) => prisma.solution.count({ where }), { isDeleted: false, status: 'IN_USE' }, now));
  add('lab_column.read', 'columns', async () => {
    const cols = await prisma.labColumn.findMany({ where: { isDeleted: false, status: { in: ['AVAILABLE', 'IN_USE'] } }, select: { injections: true, maxInjections: true } });
    return { active: cols.length, near_limit: cols.filter((c) => c.maxInjections > 0 && c.injections >= c.maxInjections * 0.9).length };
  });
  add('analyst_auth.read', 'analyst_authorisations', async () => {
    const [expired, soon] = await Promise.all([
      prisma.analystAuthorisation.count({ where: { status: 'AUTHORISED', validUntil: { lt: now } } }),
      prisma.analystAuthorisation.count({ where: { status: 'AUTHORISED', validUntil: { gte: now, lte: new Date(now.getTime() + 30 * DAY) } } }),
    ]);
    return { expired, expiring_30d: soon };
  });
  add('equipment.read', 'equipment', async () => {
    const [overdue, soon, total] = await Promise.all([
      prisma.equipment.count({ where: { isDeleted: false, calibrationDueAt: { lt: now } } }),
      prisma.equipment.count({ where: { isDeleted: false, calibrationDueAt: { gte: now, lte: new Date(now.getTime() + 30 * DAY) } } }),
      prisma.equipment.count({ where: { isDeleted: false } }),
    ]);
    return { total, calibration_overdue: overdue, calibration_due_30d: soon };
  });
  await Promise.all(jobs);
  return Object.keys(out).length ? out : undefined;
};

const complianceBlock = async (now: Date) => {
  const [lastReview, draftFormulas, certs] = await Promise.all([
    prisma.auditTrailReview.findFirst({ orderBy: { reviewedAt: 'desc' }, select: { reviewedAt: true, periodEnd: true, reviewerName: true, outcome: true } }),
    prisma.calcFormula.count({ where: { status: 'DRAFT' } }),
    prisma.certification.count({ where: { isDeleted: false, isActive: true, expiryDate: { lte: new Date(now.getTime() + 30 * DAY) } } }),
  ]);
  return {
    last_audit_review: lastReview ? { reviewed_at: lastReview.reviewedAt, period_end: lastReview.periodEnd, reviewer: lastReview.reviewerName, outcome: lastReview.outcome, days_ago: Math.floor((+now - +lastReview.reviewedAt) / DAY) } : null,
    formulas_awaiting_approval: draftFormulas,
    certifications_expiring_30d: certs,
  };
};

/** Products that have a sample or a batch: the choices of the product filter. */
const productChoices = async () => {
  const rows = await prisma.product.findMany({
    where: { OR: [{ samples: { some: { isDeleted: false } } }, { batches: { some: { isDeleted: false } } }] },
    orderBy: { name: 'asc' }, take: 300, select: { id: true, code: true, name: true },
  });
  return rows;
};

export const overview = async (keys: Set<string>, filter: OverviewFilter) => {
  const now = new Date();
  const year = filter.year;
  const f: F = year
    ? { now, since: new Date(Date.UTC(year, 0, 1)), until: year === now.getUTCFullYear() ? new Date(now.getTime() + 1) : new Date(Date.UTC(year + 1, 0, 1)), productId: filter.productId }
    : { now, since: new Date(now.getTime() - filter.days * DAY), until: new Date(now.getTime() + 1), productId: filter.productId };
  // Years on offer: from the first sample on record to this year.
  const first = await prisma.sample.findFirst({ where: { isDeleted: false }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } });
  const firstYear = Math.min(now.getUTCFullYear(), first?.createdAt.getUTCFullYear() ?? now.getUTCFullYear());
  const years = Array.from({ length: now.getUTCFullYear() - firstYear + 1 }, (_, i) => now.getUTCFullYear() - i);
  const when = <T>(perm: string | string[], fn: () => Promise<T>): Promise<T | undefined> =>
    ([] as string[]).concat(perm).some((p) => keys.has(p)) ? fn() : Promise.resolve(undefined);
  const [samples, testing, oos, qc, batches, coa, retained, stability, monitoring, resources, compliance, products] = await Promise.all([
    when('sample.read', () => samplesBlock(f)),
    when(['result.read', 'worklist.read'], () => testingBlock(f)),
    when('oos.read', () => oosBlock(f)),
    when('qc.read', () => qcBlock(f)),
    when('batch.read', () => batchesBlock(f)),
    when('coa.read', () => coaBlock(f)),
    when('retained.read', () => retainedBlock(f)),
    when('stability.read', () => stabilityBlock(f)),
    when('monitoring.read', () => monitoringBlock(f)),
    resourcesBlock(keys, now),
    when('data_review.read', () => complianceBlock(now)),
    when(['sample.read', 'batch.read'], productChoices),
  ]);
  return { generated_at: now, period_days: year ? null : filter.days, year: year ?? null, years, product_id: filter.productId ?? null, products: products ?? [], samples, testing, oos, qc, batches, coa, retained, stability, monitoring, resources, compliance };
};
