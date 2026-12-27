/** The recall board: one request returns every figure, chart series and the worklist. */
import { prisma } from '../../lib/prisma';
import { resolveSiteScope, siteFilterFor } from '../../middleware/permissions';
import { userNames } from '../../lib/record-lookups';
import { OPEN_STATUSES, STATUS_NAMES, summariseRecalls, timeToTraceHours, type RecallStatus } from './recall.rules';
import { countsOf, reconciliationOf } from './recall.service';
import type { AnalyticsInput } from './recall.schema';

export const overview = async (q: AnalyticsInput, userId: string) => {
  const now = new Date();
  const site = siteFilterFor(await resolveSiteScope(userId), q.site_id);
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (q.months - 1), 1));
  // Recalls are few: read each with what is under it and work the figures out here.
  const rows = await prisma.recall.findMany({
    where: {
      ...(site ? { siteId: site } : {}),
      status: { not: 'CANCELLED' },
      OR: [{ initiatedAt: { gte: start } }, { closedAt: { gte: start } }, { status: { in: OPEN_STATUSES } }],
    },
    include: { batches: true, distributions: true, returns: true, authorities: true },
    orderBy: { initiatedAt: 'desc' },
  });
  const names = await userNames(rows.map((r) => r.coordinatorId));

  const measured = rows.map((r) => {
    const rec = reconciliationOf(r);
    const c = countsOf(r, now);
    return { r, rec, c };
  });
  const summary = summariseRecalls(
    measured.map(({ r, rec, c }) => ({
      id: r.id, isMock: r.isMock, status: r.status, recallClass: r.recallClass, triggerType: r.triggerType, initiatedAt: r.initiatedAt, closedAt: r.closedAt,
      traceCompletedAt: r.traceCompletedAt, accountedPct: rec.overall?.accounted_pct ?? null, notNotified: c.notNotified, authoritiesOverdue: c.authoritiesOverdue,
    })),
    now,
    q.months,
  );

  const open = measured.filter(({ r }) => OPEN_STATUSES.includes(r.status as RecallStatus));
  const row = ({ r, rec, c }: (typeof measured)[number]) => ({
    id: r.id, recall_no: r.recallNo, title: r.title, is_mock: r.isMock, status: r.status, status_name: STATUS_NAMES[r.status as RecallStatus],
    recall_class: r.recallClass, product_name: r.productName, coordinator_name: r.coordinatorId ? names.get(r.coordinatorId) ?? null : null,
    initiated_at: r.initiatedAt, target_completion_at: r.targetCompletionAt,
    late: (!!r.targetCompletionAt && r.targetCompletionAt.getTime() < now.getTime()) || c.authoritiesOverdue > 0,
    consignees: c.lineCount, consignees_not_notified: c.notNotified, consignees_not_acknowledged: c.notAcknowledged,
    authorities_pending: c.authoritiesPending, authorities_overdue: c.authoritiesOverdue,
    accounted_pct: rec.overall?.accounted_pct ?? null,
    time_to_trace_hours: timeToTraceHours(r.initiatedAt, r.traceCompletedAt),
  });

  return {
    generated_at: now,
    months: q.months,
    ...summary,
    /** Open real recalls with their reconciliation, for the progress chart and the worklist. */
    open_recalls: open.filter(({ r }) => !r.isMock).map(row),
    /** Mock recalls in the period, newest first: an exercise, never counted above. */
    mock_recalls: measured.filter(({ r }) => r.isMock).slice(0, 20).map(row),
  };
};
