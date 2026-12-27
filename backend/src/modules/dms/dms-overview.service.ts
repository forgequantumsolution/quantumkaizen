/**
 * DMS overview: every figure of the document dashboard in one read-only call.
 * All of it is derived from Document, DocumentVersion, DocumentReadReceipt and
 * the status transitions in the audit trail; nothing is stored.
 */
import { prisma } from '../../lib/prisma';

const DAY = 86_400_000;
const round1 = (n: number) => Math.round(n * 10) / 10;
const ym = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const STATUSES = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'EFFECTIVE', 'SUPERSEDED', 'RETIRED'] as const;

/** Days a document may wait for approval before it counts as late. */
const APPROVAL_LATE_DAYS = 14;
/** Days without a change after which a draft counts as idle. */
const DRAFT_IDLE_DAYS = 60;
/** Days a read acknowledgement may stay pending before it counts as late. */
const READ_LATE_DAYS = 14;

const AGE_BUCKETS: [string, number][] = [['0–3 d', 3], ['4–7 d', 7], ['8–14 d', 14], ['15–30 d', 30], ['> 30 d', Infinity]];
const IN_FORCE_BUCKETS: [string, number][] = [['< 6 mo', 182], ['6–12 mo', 365], ['1–2 yr', 730], ['> 2 yr', Infinity]];
const bucket = (spec: [string, number][], values: number[]) => {
  const out = spec.map(([name]) => ({ bucket: name, count: 0 }));
  for (const v of values) out[spec.findIndex(([, max]) => v <= max)].count += 1;
  return out;
};
const stats = (days: number[]) => {
  const s = [...days].sort((a, b) => a - b);
  return {
    count: s.length,
    avg_days: s.length ? round1(s.reduce((a, b) => a + b, 0) / s.length) : null,
    p90_days: s.length ? round1(s[Math.min(s.length - 1, Math.floor(s.length * 0.9))]) : null,
  };
};

export interface DmsOverviewFilter { days: number; year?: number; type?: string; departmentId?: string }

export const overview = async (filter: DmsOverviewFilter) => {
  const now = new Date();
  const thisYear = now.getUTCFullYear();
  const { year } = filter;
  const since = year ? new Date(Date.UTC(year, 0, 1)) : new Date(now.getTime() - filter.days * DAY);
  const until = year && year !== thisYear ? new Date(Date.UTC(year + 1, 0, 1)) : new Date(now.getTime() + 1);
  const inPeriod = (d: Date | null | undefined): d is Date => !!d && d >= since && d < until;

  // The whole library, without content: versions carry only their dates.
  const all = await prisma.document.findMany({
    where: { isDeleted: false },
    select: {
      id: true, docNumber: true, title: true, type: true, status: true, departmentId: true, ownerId: true, currentVersionId: true,
      effectiveDate: true, reviewDueDate: true, createdAt: true, updatedAt: true,
      versions: { select: { id: true, version: true, createdAt: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 10_000,
  });

  // Filter choices come from the whole library, so a choice never removes itself.
  const deptIds = [...new Set(all.map((d) => d.departmentId).filter((x): x is string => !!x))];
  const depts = deptIds.length ? await prisma.department.findMany({ where: { id: { in: deptIds } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }) : [];
  const deptName = new Map(depts.map((d) => [d.id, d.name]));
  const firstYear = Math.min(thisYear, ...all.flatMap((d) => [d.createdAt.getUTCFullYear(), ...(d.effectiveDate ? [d.effectiveDate.getUTCFullYear()] : [])]));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i);
  const types = [...new Set(all.map((d) => d.type))].sort();

  const docs = all.filter((d) => (!filter.type || d.type === filter.type) && (!filter.departmentId || d.departmentId === filter.departmentId));
  const ids = docs.map((d) => d.id);
  const effective = docs.filter((d) => d.status === 'EFFECTIVE');
  const inReview = docs.filter((d) => d.status === 'IN_REVIEW');
  const drafts = docs.filter((d) => d.status === 'DRAFT');

  const [owners, receipts, trail] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(docs.map((d) => d.ownerId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } }),
    effective.length
      ? prisma.documentReadReceipt.findMany({ where: { documentId: { in: effective.map((d) => d.id) } }, select: { documentId: true, versionId: true, status: true, assignedAt: true, acknowledgedAt: true } })
      : Promise.resolve([]),
    // Submissions and approvals, oldest first. A year of slack before the period
    // so an approval inside it still finds the submission that preceded it.
    ids.length
      ? prisma.auditTrailEntry.findMany({
          where: { entityType: 'Document', action: 'TRANSITION', field: 'status', newValue: { in: ['IN_REVIEW', 'EFFECTIVE'] }, entityId: { in: ids }, createdAt: { gte: new Date(since.getTime() - 365 * DAY) } },
          select: { entityId: true, oldValue: true, newValue: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
          take: 50_000,
        })
      : Promise.resolve([]),
  ]);
  const ownerName = new Map(owners.map((u) => [u.id, u.name]));
  const dept = (d: { departmentId: string | null }) => (d.departmentId ? deptName.get(d.departmentId) ?? null : null);
  const owner = (d: { ownerId: string | null }) => (d.ownerId ? ownerName.get(d.ownerId) ?? null : null);

  // Months of the period, oldest first.
  const months: { month: string; created: number; effective: number; avg_days_to_effective: number | null }[] = [];
  const last = new Date(until.getTime() - 1);
  for (let y = since.getUTCFullYear(), m = since.getUTCMonth(); y < last.getUTCFullYear() || (y === last.getUTCFullYear() && m <= last.getUTCMonth()); m === 11 ? (y += 1, m = 0) : (m += 1)) {
    months.push({ month: ym(new Date(Date.UTC(y, m, 1))), created: 0, effective: 0, avg_days_to_effective: null });
  }
  const monthOf = (d: Date) => months.find((x) => x.month === ym(d));

  // Time from the start of a revision's draft to the day it took effect. Only the
  // revision now in force is known, so each document counts once.
  const toEffective: number[] = [];
  const toEffectiveByMonth = new Map<string, number[]>();
  for (const d of docs) {
    if (inPeriod(d.createdAt)) { const m = monthOf(d.createdAt); if (m) m.created += 1; }
    if (!inPeriod(d.effectiveDate)) continue;
    const m = monthOf(d.effectiveDate);
    if (m) m.effective += 1;
    const current = d.versions.find((v) => v.id === d.currentVersionId);
    if (!current || d.effectiveDate < current.createdAt) continue;
    const days = (+d.effectiveDate - +current.createdAt) / DAY;
    toEffective.push(days);
    toEffectiveByMonth.set(ym(d.effectiveDate), [...(toEffectiveByMonth.get(ym(d.effectiveDate)) ?? []), days]);
  }
  for (const m of months) { const v = toEffectiveByMonth.get(m.month); if (v) m.avg_days_to_effective = round1(v.reduce((a, b) => a + b, 0) / v.length); }

  // Approval step, from the audit trail: submission → approval.
  const submittedAt = new Map<string, Date>();
  const approvalDays: number[] = [];
  for (const t of trail) {
    if (t.newValue === 'IN_REVIEW') submittedAt.set(t.entityId, t.createdAt);
    else if (t.oldValue === 'IN_REVIEW') {
      const sub = submittedAt.get(t.entityId);
      if (sub && inPeriod(t.createdAt)) approvalDays.push((+t.createdAt - +sub) / DAY);
      submittedAt.delete(t.entityId);
    }
  }
  // Waiting since the recorded submission; where the trail has none, since the last change.
  const waiting = inReview.map((d) => {
    const since = submittedAt.get(d.id) ?? d.updatedAt;
    return { d, since, age: Math.max(0, (+now - +since) / DAY) };
  }).sort((a, b) => +a.since - +b.since);

  // Periodic review.
  const in30 = new Date(now.getTime() + 30 * DAY);
  const overdue = effective.filter((d) => d.reviewDueDate && d.reviewDueDate < now);
  const dueSoon = effective.filter((d) => d.reviewDueDate && d.reviewDueDate >= now && d.reviewDueDate <= in30);
  const noReviewDate = effective.filter((d) => !d.reviewDueDate);
  const reviewsByMonth: { month: string; due: number }[] = [{ month: 'Overdue', due: overdue.length }];
  for (let i = 0; i < 6; i++) reviewsByMonth.push({ month: ym(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1))), due: 0 });
  for (const d of effective) {
    if (!d.reviewDueDate || d.reviewDueDate < now) continue;
    const row = reviewsByMonth.find((r) => r.month === ym(d.reviewDueDate!));
    if (row) row.due += 1;
  }

  // Read and understood: receipts of the revision now in force.
  const currentOf = new Map(effective.map((d) => [d.id, d.currentVersionId]));
  const live = receipts.filter((r) => currentOf.get(r.documentId) === r.versionId);
  const acknowledged = live.filter((r) => r.status === 'ACKNOWLEDGED').length;
  const pendingReads = live.filter((r) => r.status === 'PENDING');
  const readsByDoc = new Map<string, { total: number; pending: number; oldest: Date | null }>();
  for (const r of live) {
    const x = readsByDoc.get(r.documentId) ?? { total: 0, pending: 0, oldest: null };
    x.total += 1;
    if (r.status === 'PENDING') { x.pending += 1; if (!x.oldest || r.assignedAt < x.oldest) x.oldest = r.assignedAt; }
    readsByDoc.set(r.documentId, x);
  }

  const byType = new Map<string, { total: number; effective: number }>();
  const byDept = new Map<string, number>();
  for (const d of docs) {
    const t = byType.get(d.type) ?? { total: 0, effective: 0 };
    t.total += 1; if (d.status === 'EFFECTIVE') t.effective += 1;
    byType.set(d.type, t);
    const name = dept(d) ?? 'No department';
    byDept.set(name, (byDept.get(name) ?? 0) + 1);
  }
  const idleDrafts = drafts.filter((d) => (+now - +d.updatedAt) / DAY > DRAFT_IDLE_DAYS);
  const row = (d: (typeof docs)[number]) => ({ id: d.id, doc_number: d.docNumber, title: d.title, type: d.type, owner: owner(d), department: dept(d) });
  const count = (s: string) => docs.filter((d) => d.status === s).length;

  return {
    generated_at: now,
    period_days: year ? null : filter.days,
    year: year ?? null,
    years,
    types,
    departments: depts,
    total: docs.length,
    by_status: STATUSES.map((key) => ({ key, count: count(key) })),
    created_in_period: docs.filter((d) => inPeriod(d.createdAt)).length,
    effective_in_period: docs.filter((d) => inPeriod(d.effectiveDate)).length,
    monthly: months,
    time_to_effective: stats(toEffective),
    approval: {
      waiting: inReview.length,
      late_days: APPROVAL_LATE_DAYS,
      over_14_days: waiting.filter((w) => w.age > APPROVAL_LATE_DAYS).length,
      over_30_days: waiting.filter((w) => w.age > 30).length,
      ageing: bucket(AGE_BUCKETS, waiting.map((w) => w.age)),
      /** Submission to approval, for approvals signed in the period (from the audit trail). */
      cycle: stats(approvalDays),
      list: waiting.slice(0, 15).map((w) => ({ ...row(w.d), since: w.since, age_days: Math.floor(w.age) })),
    },
    drafts: {
      total: drafts.length,
      idle_days: DRAFT_IDLE_DAYS,
      idle: idleDrafts.length,
      list: [...drafts].sort((a, b) => +a.updatedAt - +b.updatedAt).slice(0, 10).map((d) => ({ ...row(d), updated_at: d.updatedAt, idle_days: Math.floor((+now - +d.updatedAt) / DAY) })),
    },
    review: {
      overdue: overdue.length,
      due_30d: dueSoon.length,
      no_review_date: noReviewDate.length,
      on_schedule_pct: effective.length - noReviewDate.length ? round1(((effective.length - noReviewDate.length - overdue.length) / (effective.length - noReviewDate.length)) * 100) : null,
      by_month: reviewsByMonth,
      list: [...overdue, ...dueSoon].sort((a, b) => +a.reviewDueDate! - +b.reviewDueDate!).slice(0, 15).map((d) => ({ ...row(d), review_due_date: d.reviewDueDate!, overdue: d.reviewDueDate! < now })),
    },
    acknowledgement: {
      assigned: live.length,
      acknowledged,
      pending: pendingReads.length,
      pct: live.length ? round1((acknowledged / live.length) * 100) : null,
      late_days: READ_LATE_DAYS,
      pending_over_14_days: pendingReads.filter((r) => (+now - +r.assignedAt) / DAY > READ_LATE_DAYS).length,
      by_document: effective.filter((d) => readsByDoc.get(d.id)?.pending).map((d) => {
        const x = readsByDoc.get(d.id)!;
        return { ...row(d), pending: x.pending, total: x.total, oldest_assigned_at: x.oldest! };
      }).sort((a, b) => +a.oldest_assigned_at - +b.oldest_assigned_at).slice(0, 10),
    },
    by_type: [...byType.entries()].map(([key, v]) => ({ key, total: v.total, effective: v.effective, other: v.total - v.effective })).sort((a, b) => b.total - a.total),
    by_department: [...byDept.entries()].map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count).slice(0, 8),
    in_force_age: bucket(IN_FORCE_BUCKETS, effective.filter((d) => d.effectiveDate).map((d) => Math.max(0, (+now - +d.effectiveDate!) / DAY))),
    library: {
      without_owner: docs.filter((d) => !d.ownerId && d.status !== 'RETIRED' && d.status !== 'SUPERSEDED').length,
      revised: docs.filter((d) => d.versions.length > 1).length,
      revisions_in_period: docs.reduce((a, d) => a + d.versions.filter((v) => v.version > 1 && inPeriod(v.createdAt)).length, 0),
    },
  };
};
