/** The inspections board: one request returns every figure, chart series and the worklist. */
import { prisma } from '../../lib/prisma';
import { resolveSiteScope, siteFilterFor } from '../../middleware/permissions';
import { userNames } from '../../lib/record-lookups';
import {
  ADVERSE_OUTCOMES, CLASSIFICATIONS, OPEN_STATUSES, OUTCOME_NAMES, REQUEST_PENDING, RESPONSE_PENDING, STATUS_NAMES,
  authorityName, commitmentState, daysUntil, requestAge, responseOverdue,
  type InspectionStatus,
} from './inspection.rules';
import type { AnalyticsInput } from './inspection.schema';

const DAY = 86_400_000;
const monthKey = (d: Date) => d.toISOString().slice(0, 7);
const tally = <T>(rows: T[], key: (r: T) => string | null | undefined, top?: number) => {
  const m = new Map<string, number>();
  for (const r of rows) { const k = key(r) || 'Not set'; m.set(k, (m.get(k) ?? 0) + 1); }
  const out = [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return top ? out.slice(0, top) : out;
};

export const overview = async (q: AnalyticsInput, userId: string) => {
  const now = new Date();
  const site = siteFilterFor(await resolveSiteScope(userId), q.site_id);
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (q.months - 1), 1));
  const bySite = site ? { siteId: site } : {};

  // Inspections planned in the period, plus whatever is still open from before it.
  const inspections = await prisma.inspection.findMany({
    where: { ...bySite, status: { not: 'CANCELLED' }, OR: [{ plannedStart: { gte: start } }, { status: { in: OPEN_STATUSES } }] },
    select: {
      id: true, inspectionNo: true, title: true, status: true, authority: true, outcome: true, plannedStart: true, actualEnd: true, hostId: true,
      responseDueAt: true, responseSubmittedAt: true, requestTargetMinutes: true,
    },
    orderBy: { plannedStart: 'asc' },
  });
  const byId = new Map(inspections.map((i) => [i.id, i]));
  const ids = inspections.map((i) => i.id);
  const inPeriod = inspections.filter((i) => i.plannedStart.getTime() >= start.getTime());
  const periodIds = new Set(inPeriod.map((i) => i.id));

  const [requests, observations, commitments] = await Promise.all([
    ids.length
      ? prisma.inspectionRequest.findMany({ where: { inspectionId: { in: ids }, status: { in: REQUEST_PENDING } }, select: { id: true, inspectionId: true, requestNo: true, description: true, askedAt: true, status: true, assignedToId: true } })
      : Promise.resolve([]),
    ids.length
      ? prisma.inspectionObservation.findMany({ where: { inspectionId: { in: ids }, isWithdrawn: false }, select: { inspectionId: true, classification: true, area: true } })
      : Promise.resolve([]),
    // Commitments are tracked across every inspection, whenever it took place.
    prisma.inspectionCommitment.findMany({
      where: { ...bySite, status: { not: 'CANCELLED' }, inspection: { status: { not: 'CANCELLED' } } },
      select: { id: true, inspectionId: true, commitmentNo: true, description: true, status: true, dueAt: true, completedAt: true, ownerId: true, inspection: { select: { inspectionNo: true } } },
    }),
  ]);

  // Requests only count as waiting while the inspectors are on site.
  const liveRequests = requests.filter((r) => byId.get(r.inspectionId)?.status === 'IN_PROGRESS');
  const lateRequests = liveRequests.filter((r) => requestAge(r, now, byId.get(r.inspectionId)!.requestTargetMinutes).overTarget);
  const periodObservations = observations.filter((o) => periodIds.has(o.inspectionId));
  const open = commitments.filter((c) => c.status === 'OPEN');
  const overdue = open.filter((c) => commitmentState(c, now) === 'OVERDUE');
  const responses = inspections.filter((i) => RESPONSE_PENDING.includes(i.status as InspectionStatus) && !i.responseSubmittedAt);
  const responsesLate = responses.filter((i) => responseOverdue(i, now));
  const upcoming = inspections.filter((i) => i.status === 'PLANNED');
  const withOutcome = inPeriod.filter((i) => i.outcome);

  // Commitments by the month they fall due, against those completed in that month:
  // from six months back to five months ahead, so the load to come is visible.
  const byMonth: { month: string; due: number; closed: number }[] = [];
  for (let n = -6; n <= 5; n += 1) {
    const key = monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + n, 1)));
    byMonth.push({
      month: key,
      due: commitments.filter((c) => monthKey(c.dueAt) === key).length,
      closed: commitments.filter((c) => c.status === 'COMPLETED' && c.completedAt && monthKey(c.completedAt) === key).length,
    });
  }

  // Worklist: what is late, then what falls due in the next 14 days.
  const names = await userNames([...open.map((c) => c.ownerId), ...inspections.map((i) => i.hostId), ...lateRequests.map((r) => r.assignedToId)]);
  const who = (id: string | null) => (id ? names.get(id) ?? null : null);
  const soon = now.getTime() + 14 * DAY;
  type Item = { id: string; inspection_id: string; inspection_no: string; task: string; detail: string; owner_name: string | null; status_name: string; due_at: Date; late: boolean; tab: string | null };
  const worklist: Item[] = [
    ...lateRequests.map((r) => {
      const i = byId.get(r.inspectionId)!;
      return { id: `request:${r.id}`, inspection_id: i.id, inspection_no: i.inspectionNo, task: 'Answer request', detail: `Request ${r.requestNo}: ${r.description.slice(0, 90)}`, owner_name: who(r.assignedToId), status_name: 'Past the target', due_at: new Date(r.askedAt.getTime() + i.requestTargetMinutes * 60_000), late: true, tab: 'requests' };
    }),
    ...responses.filter((i) => i.responseDueAt && (responseOverdue(i, now) || i.responseDueAt.getTime() <= soon)).map((i) => (
      { id: `response:${i.id}`, inspection_id: i.id, inspection_no: i.inspectionNo, task: 'Submit response', detail: `${i.title} · ${authorityName(i.authority)}`, owner_name: who(i.hostId), status_name: STATUS_NAMES[i.status as InspectionStatus], due_at: i.responseDueAt!, late: responseOverdue(i, now), tab: 'response' }
    )),
    ...open.filter((c) => daysUntil(c.dueAt, now) <= 14).map((c) => (
      { id: `commitment:${c.id}`, inspection_id: c.inspectionId, inspection_no: c.inspection.inspectionNo, task: 'Complete commitment', detail: `Commitment ${c.commitmentNo}: ${c.description.slice(0, 90)}`, owner_name: who(c.ownerId), status_name: commitmentState(c, now) === 'OVERDUE' ? 'Overdue' : 'Due soon', due_at: c.dueAt, late: commitmentState(c, now) === 'OVERDUE', tab: 'response' }
    )),
    ...upcoming.filter((i) => i.plannedStart.getTime() <= now.getTime() + 30 * DAY).map((i) => (
      { id: `prepare:${i.id}`, inspection_id: i.id, inspection_no: i.inspectionNo, task: 'Prepare for inspection', detail: `${i.title} · ${authorityName(i.authority)}`, owner_name: who(i.hostId), status_name: 'Planned', due_at: i.plannedStart, late: i.plannedStart.getTime() < now.getTime(), tab: 'readiness' }
    )),
  ].sort((a, b) => Number(b.late) - Number(a.late) || a.due_at.getTime() - b.due_at.getTime()).slice(0, 100);

  const next = upcoming.find((i) => i.plannedStart.getTime() >= now.getTime()) ?? upcoming[0];
  return {
    generated_at: now,
    months: q.months,
    kpis: {
      upcoming: upcoming.length,
      next_inspection: next ? { id: next.id, inspection_no: next.inspectionNo, planned_start: next.plannedStart, authority_label: authorityName(next.authority) } : null,
      in_progress: inspections.filter((i) => i.status === 'IN_PROGRESS').length,
      open_requests: liveRequests.length,
      requests_over_target: lateRequests.length,
      observations_in_period: periodObservations.length,
      critical_in_period: periodObservations.filter((o) => o.classification === 'CRITICAL').length,
      major_in_period: periodObservations.filter((o) => o.classification === 'MAJOR').length,
      commitments_open: open.length,
      commitments_overdue: overdue.length,
      responses_due: responses.length,
      responses_overdue: responsesLate.length,
      inspections_in_period: inPeriod.length,
      adverse_outcomes_in_period: inPeriod.filter((i) => i.outcome && ADVERSE_OUTCOMES.includes(i.outcome)).length,
    },
    observations_by_classification: CLASSIFICATIONS.map((c) => ({ name: c as string, count: periodObservations.filter((o) => o.classification === c).length })),
    observations_by_area: tally(periodObservations, (o) => o.area, 8),
    commitments_by_month: byMonth,
    inspections_by_authority: tally(inPeriod, (i) => authorityName(i.authority), 8),
    inspections_by_outcome: [
      ...tally(withOutcome, (i) => OUTCOME_NAMES[i.outcome!] ?? i.outcome).map((r) => ({ ...r, adverse: withOutcome.some((i) => (OUTCOME_NAMES[i.outcome!] ?? i.outcome) === r.name && ADVERSE_OUTCOMES.includes(i.outcome!)) })),
      ...(inPeriod.length > withOutcome.length ? [{ name: 'No outcome yet', count: inPeriod.length - withOutcome.length, adverse: false }] : []),
    ],
    by_status: (Object.keys(STATUS_NAMES) as InspectionStatus[]).filter((s) => s !== 'CANCELLED').map((s) => ({ name: STATUS_NAMES[s], count: inspections.filter((i) => i.status === s).length })),
    worklist,
  };
};
