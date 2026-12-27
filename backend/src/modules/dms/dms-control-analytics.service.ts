/**
 * DMS — document-control figures for the dashboard: copies outstanding and
 * overdue, open change requests, versions waiting for their effective date and
 * recent prints. Kept apart from dms-overview.service so the existing
 * dashboard keeps answering before these tables exist.
 */
import { prisma } from '../../lib/prisma';
import { isCopyOverdue, reconcileCopies, COPY_STATUSES, DCR_STATUSES } from './dms-control.rules';
import { docLabels, guarded, siteWhere } from './dms-control.shared';

const DAY = 86_400_000;
const DCR_LATE_DAYS = 14;

export const controlOverview = (userId?: string) =>
  guarded(async () => {
    const now = new Date();
    const site = await siteWhere(userId);
    const [copies, dcrs, scheduled, prints30] = await Promise.all([
      prisma.documentControlledCopy.findMany({
        where: { AND: [site] },
        select: { id: true, documentId: true, status: true, copyNumber: true, holderName: true, location: true, versionLabel: true, retrievalDueAt: true, requestedAt: true },
      }),
      prisma.documentChangeRequest.findMany({
        where: { AND: [site] },
        select: { id: true, dcrNumber: true, title: true, status: true, changeType: true, submittedAt: true, createdAt: true, decidedAt: true },
      }),
      prisma.documentEffectivity.findMany({ where: { status: 'SCHEDULED' }, orderBy: { effectiveAt: 'asc' }, take: 50 }),
      prisma.documentPrintLog.groupBy({ by: ['action', 'stamped'], where: { createdAt: { gte: new Date(now.getTime() - 30 * DAY) } }, _count: { _all: true } }),
    ]);
    const docs = await docLabels([...copies.map((c) => c.documentId), ...scheduled.map((s) => s.documentId)]);

    const overdue = copies.filter((c) => isCopyOverdue(c, now));
    const due = copies.filter((c) => c.status === 'RETRIEVAL_DUE');
    const waiting = copies.filter((c) => c.status === 'REQUESTED' || c.status === 'APPROVED');
    const copyRow = (c: (typeof copies)[number]) => ({
      id: c.id, document_id: c.documentId, doc_number: docs.get(c.documentId)?.doc_number ?? null, title: docs.get(c.documentId)?.title ?? null,
      copy_number: c.copyNumber, holder_name: c.holderName, location: c.location, version_label: c.versionLabel, status: c.status,
      retrieval_due_at: c.retrievalDueAt, requested_at: c.requestedAt, overdue: isCopyOverdue(c, now),
    });

    const open = dcrs.filter((r) => ['DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED'].includes(r.status));
    const awaiting = dcrs.filter((r) => r.status === 'SUBMITTED');
    const age = (d: Date | null) => (d ? Math.floor((now.getTime() - d.getTime()) / DAY) : 0);
    const printCount = (f: (p: (typeof prints30)[number]) => boolean) => prints30.filter(f).reduce((n, p) => n + p._count._all, 0);

    return {
      generated_at: now,
      copies: {
        ...reconcileCopies(copies, now),
        by_status: COPY_STATUSES.map((s) => ({ key: s, count: copies.filter((c) => c.status === s).length })),
        // Copies that need someone to act: overdue and recalled first, then requests waiting.
        list: [...overdue, ...due.filter((c) => !overdue.includes(c)), ...waiting].slice(0, 25).map(copyRow),
      },
      change_requests: {
        open: open.length,
        awaiting_approval: awaiting.length,
        late_days: DCR_LATE_DAYS,
        awaiting_over_late_days: awaiting.filter((r) => age(r.submittedAt) > DCR_LATE_DAYS).length,
        approved_not_implemented: dcrs.filter((r) => r.status === 'APPROVED').length,
        by_status: DCR_STATUSES.map((s) => ({ key: s, count: dcrs.filter((r) => r.status === s).length })),
        list: open
          .map((r) => ({ id: r.id, dcr_number: r.dcrNumber, title: r.title, status: r.status, change_type: r.changeType, since: r.submittedAt ?? r.createdAt, age_days: age(r.submittedAt ?? r.createdAt) }))
          .sort((a, b) => b.age_days - a.age_days)
          .slice(0, 25),
      },
      scheduled: scheduled.map((s) => ({ id: s.id, document_id: s.documentId, doc_number: docs.get(s.documentId)?.doc_number ?? null, title: docs.get(s.documentId)?.title ?? null, version_label: s.versionLabel, effective_at: s.effectiveAt })),
      prints_30d: {
        total: printCount(() => true),
        printed: printCount((p) => p.action === 'PRINT'),
        downloaded: printCount((p) => p.action === 'DOWNLOAD'),
        not_stamped: printCount((p) => !p.stamped),
      },
    };
  });
