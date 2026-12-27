/**
 * LIMS 3.0 — periodic audit-trail review. A reviewer states the module and the
 * period covered, the system counts the audit-trail entries in it, and the
 * review is signed. Reviews are append-only; a period is reviewed once.
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { commitSignature, refuse, SIGN_REASON_MIN, verifySigner } from '../../lib/lims-kit';

const DAY = 86_400_000;
export const REVIEW_INTERVAL_DAYS = 30;
export const SCOPES = ['LIMS', 'QMS', 'DMS', 'LMS', 'WORKFLOW', 'ADMIN', 'SECURITY'] as const;

export const ListSchema = z.object({ scope: z.enum(SCOPES).optional() });
export const PreviewSchema = z.object({ scope: z.enum(SCOPES), period_start: z.string().min(1), period_end: z.string().min(1) });
export const CreateSchema = PreviewSchema.extend({
  outcome: z.enum(['NO_ISSUES', 'ISSUES_RAISED']),
  findings: z.string().trim().max(4000).optional().nullable(),
  credential: z.string().optional().nullable(),
  reason: z.string().optional().nullable(),
});

const period = (startIso: string, endIso: string) => {
  const start = new Date(startIso); const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw refuse('DATE_INVALID', 'The period dates are not valid.');
  if (end <= start) throw refuse('PERIOD_INVALID', 'The period must end after it starts.');
  if (end.getTime() > Date.now() + 60_000) throw refuse('PERIOD_IN_FUTURE', 'A review cannot cover a period that has not ended.');
  return { start, end };
};

/** What the reviewer is about to sign for: how many entries, and the ones that deserve a look. */
export const preview = async (q: z.infer<typeof PreviewSchema>) => {
  const { start, end } = period(q.period_start, q.period_end);
  const where = { module: q.scope, createdAt: { gte: start, lt: end } };
  const [total, byAction, withReason, critical, deletes] = await Promise.all([
    prisma.auditTrailEntry.count({ where }),
    prisma.auditTrailEntry.groupBy({ by: ['action'], where, _count: true }),
    prisma.auditTrailEntry.count({ where: { ...where, reason: { not: null } } }),
    prisma.auditTrailEntry.count({ where: { ...where, criticality: 'CRITICAL' } }),
    prisma.auditTrailEntry.count({ where: { ...where, action: 'DELETE' } }),
  ]);
  return { scope: q.scope, period_start: start, period_end: end, event_count: total, by_action: byAction.map((a) => ({ action: a.action, count: a._count })).sort((a, b) => b.count - a.count), with_reason: withReason, critical, deletes };
};

type Row = Awaited<ReturnType<typeof prisma.auditTrailReview.findFirstOrThrow>>;
const serialize = (r: Row) => ({ id: r.id, scope: r.scope, period_start: r.periodStart, period_end: r.periodEnd, event_count: r.eventCount, outcome: r.outcome, findings: r.findings, reviewer: r.reviewerName, signature_id: r.signatureId, reviewed_at: r.reviewedAt });

export const list = async (q: z.infer<typeof ListSchema>) => ({ data: (await prisma.auditTrailReview.findMany({ where: { scope: q.scope }, orderBy: { periodEnd: 'desc' }, take: 300 })).map(serialize) });

/** For each module: up to when it has been reviewed, and whether the next review is overdue. */
export const status = async () => {
  const rows = await prisma.auditTrailReview.groupBy({ by: ['scope'], _max: { periodEnd: true } });
  return {
    interval_days: REVIEW_INTERVAL_DAYS,
    data: SCOPES.map((scope) => {
      const upTo = rows.find((r) => r.scope === scope)?._max.periodEnd ?? null;
      const dueAt = upTo ? new Date(upTo.getTime() + REVIEW_INTERVAL_DAYS * DAY) : null;
      return { scope, reviewed_up_to: upTo, next_due_at: dueAt, overdue: !dueAt || dueAt.getTime() < Date.now() };
    }),
  };
};

export const create = async (input: z.infer<typeof CreateSchema>, userId?: string) => {
  const { start, end } = period(input.period_start, input.period_end);
  const findings = (input.findings ?? '').trim();
  if (input.outcome === 'ISSUES_RAISED' && findings.length < SIGN_REASON_MIN) throw refuse('FINDINGS_REQUIRED', `Describe the issues found (at least ${SIGN_REASON_MIN} characters).`);
  const overlap = await prisma.auditTrailReview.findFirst({ where: { scope: input.scope, periodStart: { lt: end }, periodEnd: { gt: start } } });
  if (overlap) throw refuse('PERIOD_ALREADY_REVIEWED', `Part of this period was already reviewed (up to ${overlap.periodEnd.toISOString().slice(0, 10)}).`, 409);
  const signer = await verifySigner(input, userId);
  const eventCount = await prisma.auditTrailEntry.count({ where: { module: input.scope, createdAt: { gte: start, lt: end } } });
  // The review and its signature are saved together.
  const r = await prisma.$transaction(async (tx) => {
    const row = await tx.auditTrailReview.create({ data: { scope: input.scope, periodStart: start, periodEnd: end, eventCount, findings: findings || null, outcome: input.outcome, reviewerId: signer.userId, reviewerName: signer.userName } });
    await commitSignature({ entityType: 'AuditTrailReview', entityId: row.id, meaning: input.outcome === 'NO_ISSUES' ? 'Audit trail reviewed: no issues' : 'Audit trail reviewed: issues raised', reason: input.reason ?? '' }, signer, { tx });
    return row;
  }, { timeout: 20_000 });
  return serialize(r);
};
