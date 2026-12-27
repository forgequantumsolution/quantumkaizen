/** The complaints board: one request returns every figure, chart series and the worklist. */
import { prisma } from '../../lib/prisma';
import { resolveSiteScope, siteFilterFor } from '../../middleware/permissions';
import { userNames } from '../../lib/record-lookups';
import { OPEN_STATUSES, STATUS_NAMES, overdueFlags, summariseComplaints, type ComplaintStatus } from './complaint.rules';
import type { AnalyticsInput } from './complaint.schema';

const DAY = 86_400_000;

export const overview = async (q: AnalyticsInput, userId: string) => {
  const now = new Date();
  const site = siteFilterFor(await resolveSiteScope(userId), q.site_id);
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (q.months - 1), 1));
  // Everything received or closed in the period, plus whatever is still open from before it.
  const rows = await prisma.complaint.findMany({
    where: {
      ...(site ? { siteId: site } : {}),
      status: { not: 'CANCELLED' },
      OR: [{ receivedAt: { gte: start } }, { closedAt: { gte: start } }, { status: { in: OPEN_STATUSES } }],
    },
    select: {
      id: true, complaintNo: true, status: true, receivedAt: true, closedAt: true, severity: true, category: true, productName: true, country: true,
      justified: true, isRepeat: true, ackDueAt: true, acknowledgedAt: true, investigationDueAt: true, reportable: true, reportDeadline: true,
      reportSubmittedAt: true, ownerId: true, batchNo: true,
    },
  });
  const summary = summariseComplaints(rows, now, q.months);

  // Worklist: what is late, then what falls due in the next 14 days.
  const soon = now.getTime() + 14 * DAY;
  const names = await userNames(rows.map((r) => r.ownerId));
  const worklist = rows
    .filter((r) => OPEN_STATUSES.includes(r.status as ComplaintStatus))
    .flatMap((r) => {
      const f = overdueFlags(r, now);
      const base = { id: r.id, complaint_no: r.complaintNo, product_name: r.productName, batch_no: r.batchNo, severity: r.severity, status: r.status, status_name: STATUS_NAMES[r.status as ComplaintStatus], owner_name: r.ownerId ? names.get(r.ownerId) ?? null : null };
      const out: (typeof base & { task: string; due_at: Date; late: boolean })[] = [];
      if (!r.acknowledgedAt && r.ackDueAt && (f.ack || r.ackDueAt.getTime() <= soon)) out.push({ ...base, task: 'Acknowledge', due_at: r.ackDueAt, late: f.ack });
      if (['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION'].includes(r.status) && r.investigationDueAt && (f.investigation || r.investigationDueAt.getTime() <= soon)) out.push({ ...base, task: 'Complete investigation', due_at: r.investigationDueAt, late: f.investigation });
      if (r.reportable && !r.reportSubmittedAt && r.reportDeadline && (f.report || r.reportDeadline.getTime() <= soon)) out.push({ ...base, task: 'Report to authority', due_at: r.reportDeadline, late: f.report });
      return out;
    })
    .sort((a, b) => Number(b.late) - Number(a.late) || a.due_at.getTime() - b.due_at.getTime())
    .slice(0, 100);

  return { generated_at: now, months: q.months, ...summary, worklist };
};
