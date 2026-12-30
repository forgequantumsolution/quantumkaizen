/**
 * Approval-deadline expiration sweep. Runs every 30 min in production
 * (independent of `checkSlaTimers` since it targets approvals, not timers).
 *
 * Finds `ApprovalInstance` rows where `status = PENDING AND deadlineAt <= now()`
 * and flips them to `EXPIRED`. The ticket stays in its stage and can still be
 * approved: the next decision opens a new approval, and earlier decisions on
 * the expired one do not count towards it.
 *
 * People hear about it twice: once when less than REMIND_BEFORE_HOURS are left
 * (only those whose approval is missing), and once when it has expired (they
 * and the person who raised the record).
 */
import { prisma } from '../../lib/prisma';
import { approversWaitedFor } from '../../modules/workflow/engine/notifications';
import { notify } from '../../modules/escalation/notify';

const REMIND_BEFORE_HOURS = 24;

export interface ApprovalDeadlineResult {
  inspected: number;
  expired: number;
  reminded: number;
  errors: { instanceId: string; message: string }[];
}

const log = (msg: string, extra?: Record<string, unknown>) => {
  // eslint-disable-next-line no-console
  console.info(`[approval-deadlines] ${msg}`, extra ? JSON.stringify(extra) : '');
};

const ticketSelect = { id: true, uniqueId: true, title: true, siteId: true, createdById: true } as const;

/** Tell the approvers still waited for that time is running out. Once per approval and person. */
const remind = async (now: Date, errors: ApprovalDeadlineResult['errors']): Promise<number> => {
  const soon = await prisma.approvalInstance.findMany({
    where: {
      status: 'PENDING',
      deadlineAt: { gt: now, lte: new Date(now.getTime() + REMIND_BEFORE_HOURS * 3_600_000) },
      ticket: { isDeleted: false, isOnHold: false },
    },
    select: { id: true, startedAt: true, deadlineAt: true, ticket: { select: ticketSelect }, policy: { select: { stageId: true } } },
  });
  let reminded = 0;
  for (const i of soon) {
    // A deadline shorter than the reminder period: wait until half of it has gone.
    if (now.getTime() - i.startedAt.getTime() < (i.deadlineAt!.getTime() - i.startedAt.getTime()) / 2) continue;
    try {
      const waiting = await approversWaitedFor(i.ticket, [i.policy.stageId]);
      const told = await prisma.notification.findMany({
        where: { userId: { in: waiting }, type: 'EXPIRING', entityType: 'ticket_approval', entityId: i.ticket.id, createdAt: { gte: i.startedAt } },
        select: { userId: true },
      });
      const done = new Set(told.map((t) => t.userId));
      for (const userId of waiting.filter((u) => !done.has(u))) {
        await notify({ userId, type: 'EXPIRING', title: `Approval due soon: ${i.ticket.uniqueId}`, body: i.ticket.title, entityType: 'ticket_approval', entityId: i.ticket.id });
        reminded += 1;
      }
    } catch (err) {
      errors.push({ instanceId: i.id, message: err instanceof Error ? err.message : String(err) });
    }
  }
  return reminded;
};

export const checkApprovalDeadlines = async (): Promise<ApprovalDeadlineResult> => {
  const errors: ApprovalDeadlineResult['errors'] = [];
  const now = new Date();

  const candidates = await prisma.approvalInstance.findMany({
    where: {
      status: 'PENDING',
      deadlineAt: { lte: now },
    },
    select: { id: true, ticket: { select: ticketSelect }, policy: { select: { stageId: true } } },
  });

  let expired = 0;
  for (const c of candidates) {
    try {
      // Who is late has to be worked out while the approval is still open.
      const late = await approversWaitedFor(c.ticket, [c.policy.stageId]);
      const flipped = await prisma.$transaction(async (tx) => {
        // `ApprovalInstance.id` is declared `String @default(uuid())` in
        // Prisma — the underlying column is TEXT, not UUID. Casting `c.id`
        // to `::uuid` produces "operator does not exist: text = uuid" at
        // runtime (same class as the SlaTimer bug fixed in P3.6).
        await tx.$queryRaw`SELECT id FROM "ApprovalInstance" WHERE id = ${c.id} FOR UPDATE`;
        const inst = await tx.approvalInstance.findUnique({
          where: { id: c.id },
          select: { id: true, status: true, deadlineAt: true },
        });
        if (!inst || inst.status !== 'PENDING') return false;
        if (!inst.deadlineAt || inst.deadlineAt.getTime() > Date.now()) return false;

        await tx.approvalInstance.update({
          where: { id: c.id },
          data: { status: 'EXPIRED', completedAt: new Date() },
        });
        return true;
      });
      if (!flipped) continue;
      expired += 1;
      const people = new Set([...late, ...(c.ticket.createdById ? [c.ticket.createdById] : [])]);
      for (const userId of people) {
        await notify({ userId, type: 'OVERDUE', title: `Approval overdue: ${c.ticket.uniqueId}`, body: c.ticket.title, entityType: 'ticket_approval', entityId: c.ticket.id });
      }
    } catch (err) {
      errors.push({
        instanceId: c.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const reminded = await remind(now, errors);
  const result = { inspected: candidates.length, expired, reminded, errors };
  log('checkApprovalDeadlines complete', result);
  return result;
};
