/**
 * Who hears about a move: the people who can now do something, and the person
 * who raised the record when it ends. Runs after the move has been committed;
 * a failure here is logged and never undoes or delays the move.
 *
 * One message per person per move. Whoever made the move is not told about it.
 */
import { prisma } from '../../../lib/prisma';
import { logger } from '../../../lib/logger';
import { mailEnabled, sendMail, ticketLink } from '../../../lib/mailer';
import { notify } from '../../escalation/notify';
import { bindingAccessSelect } from '../../stage-form/stage-form.access';
import { activePoliciesFor, evaluateApproval, loadDirectory, type RecordRef } from './approval.layer';
import type { ActorContext, PerformActionResult } from './types';

/** `ticket_approval` opens the ticket on its approval; `ticket` just opens it. */
export type TicketEntity = 'ticket' | 'ticket_approval';

interface Message { title: string; body: string; entityType: TicketEntity }

const ticketSelect = {
  id: true, uniqueId: true, title: true, siteId: true, createdById: true, assigneeId: true, isDeleted: true,
} as const;
type TicketFacts = NonNullable<Awaited<ReturnType<typeof loadTicket>>>;
const loadTicket = (id: string) => prisma.ticket.findUnique({ where: { id }, select: ticketSelect });

/**
 * People reached through a role are limited to the ticket's site, so a role
 * held at ten plants does not ring at all of them. If nobody at the site holds
 * it, everybody who does is told. People named personally are always told.
 */
export const limitToSite = async (userIds: string[], namedIds: Set<string>, siteId: string | null): Promise<string[]> => {
  const viaRole = userIds.filter((id) => !namedIds.has(id));
  if (!siteId || viaRole.length === 0) return userIds;
  const atSite = await prisma.user.findMany({ where: { id: { in: viaRole }, siteId }, select: { id: true } });
  if (atSite.length === 0) return userIds;
  return [...userIds.filter((id) => namedIds.has(id)), ...atSite.map((u) => u.id)];
};

/** Everyone whose approval is awaited on these stages now. */
export const approversWaitedFor = async (ticket: Pick<TicketFacts, 'id' | 'siteId' | 'createdById'>, stageIds: string[]): Promise<string[]> => {
  const policies = await activePoliciesFor(prisma, stageIds);
  if (policies.length === 0) return [];
  const [dir, open] = await Promise.all([
    loadDirectory(prisma, policies),
    prisma.approvalInstance.findMany({
      where: { ticketId: ticket.id, status: 'PENDING', policyId: { in: policies.map((p) => p.id) } },
      select: { policyId: true, records: { select: { approverId: true, decision: true, sequenceOrder: true } } },
    }),
  ]);
  const able = new Set<string>();
  const named = new Set<string>();
  for (const p of policies) {
    const records = (open.find((o) => o.policyId === p.id)?.records ?? []) as RecordRef[];
    evaluateApproval(p, records, dir, ticket.createdById).able.forEach((id) => able.add(id));
    p.approverUsers.forEach((u) => named.add(u.id));
  }
  return limitToSite([...able], named, ticket.siteId);
};

const formFillers = async (ticket: TicketFacts, stageId: string): Promise<string[]> => {
  const bindings = await prisma.stageFormBinding.findMany({
    where: { stageId, isRequired: true, isActive: true, isDeleted: false, isRestricted: true },
    select: bindingAccessSelect,
  });
  const named = new Set(bindings.flatMap((b) => b.allowedFillUsers.map((u) => u.id)));
  const roleIds = [...new Set(bindings.flatMap((b) => b.allowedFillRoles.map((r) => r.id)))];
  if (named.size + roleIds.length === 0) return [];
  const users = await prisma.user.findMany({ where: { isActive: true, OR: [{ id: { in: [...named] } }, { roleId: { in: roleIds } }] }, select: { id: true } });
  return limitToSite(users.map((u) => u.id), named, ticket.siteId);
};

const deliver = async (ticket: TicketFacts, messages: Map<string, Message>, byEmail: boolean): Promise<void> => {
  for (const [userId, m] of messages) {
    await notify({ userId, type: 'TASK_ASSIGNED', title: m.title.slice(0, 190), body: m.body, entityType: m.entityType, entityId: ticket.id });
  }
  if (!byEmail || !mailEnabled() || messages.size === 0) return;
  const users = await prisma.user.findMany({ where: { id: { in: [...messages.keys()] }, isActive: true }, select: { id: true, email: true } });
  for (const u of users) {
    const m = messages.get(u.id)!;
    await sendMail({ to: u.email, subject: m.title, text: `${m.body}\n\n${ticketLink(ticket.id)}` });
  }
};

const tellStage = async (ticket: TicketFacts, stage: { id: string; name: string }, actorId: string, sentBack: string | null): Promise<void> => {
  const row = await prisma.workflowStage.findUnique({ where: { id: stage.id }, select: { sendEmail: true } });
  const about = `${ticket.title} — ${stage.name}`;
  const out = new Map<string, Message>();
  // The first message a person qualifies for is the one they get.
  const add = (ids: (string | null)[], m: Message) => ids.forEach((id) => { if (id && id !== actorId && !out.has(id)) out.set(id, m); });

  if (sentBack !== null) {
    const last = await prisma.ticketStageTracking.findFirst({
      where: { ticketId: ticket.id, stageId: stage.id, isActive: false, performedById: { not: null } }, orderBy: { exitedAt: 'desc' }, select: { performedById: true },
    });
    add([last?.performedById ?? ticket.createdById, ticket.assigneeId], {
      title: `Sent back to you: ${ticket.uniqueId}`, body: sentBack ? `${about}\nReason: ${sentBack}` : about, entityType: 'ticket',
    });
  }
  add(await approversWaitedFor(ticket, [stage.id]), { title: `Approval needed: ${ticket.uniqueId}`, body: about, entityType: 'ticket_approval' });
  add(await formFillers(ticket, stage.id), { title: `Form to fill in: ${ticket.uniqueId}`, body: about, entityType: 'ticket' });
  add([ticket.assigneeId], { title: `Your record moved on: ${ticket.uniqueId}`, body: about, entityType: 'ticket' });
  await deliver(ticket, out, row?.sendEmail === true);
};

// ─── entry points ──────────────────────────────────────────────────────────

let queue: Promise<void> = Promise.resolve();
/** One after another, so the messages of two quick moves arrive in order. */
const enqueue = (ticketId: string, job: () => Promise<void>): Promise<void> => {
  queue = queue.then(job).catch((err: unknown) => {
    logger.error({ err, ticketId }, 'ticket notifications failed');
  });
  return queue;
};
/** For tests and shutdown: resolves when everything queued so far has been sent. */
export const notificationsSettled = (): Promise<void> => queue;

export const notifyRaised = (ticketId: string, actor: ActorContext): Promise<void> =>
  enqueue(ticketId, async () => {
    const ticket = await loadTicket(ticketId);
    const flow = await prisma.ticketFlow.findFirst({ where: { ticketId }, select: { currentStages: { select: { id: true, name: true } } } });
    if (!ticket || !flow) return;
    if (ticket.assigneeId && ticket.assigneeId !== actor.id) {
      await deliver(ticket, new Map([[ticket.assigneeId, { title: `Assigned: ${ticket.uniqueId}`, body: ticket.title, entityType: 'ticket' }]]), false);
    }
    // The owner has just been told once.
    for (const s of flow.currentStages) await tellStage({ ...ticket, assigneeId: null }, s, actor.id, null);
  });

export const notifyAfterMove = (result: PerformActionResult, actor: ActorContext): Promise<void> =>
  enqueue(result.ticketId, async () => {
    if (result.status === 'held') return;
    const ticket = await loadTicket(result.ticketId);
    if (!ticket || ticket.isDeleted) return;

    if (result.status === 'reassigned') {
      if (ticket.assigneeId && ticket.assigneeId !== actor.id) {
        await deliver(ticket, new Map([[ticket.assigneeId, { title: `Assigned: ${ticket.uniqueId}`, body: ticket.title, entityType: 'ticket' }]]), false);
      }
      return;
    }
    if (result.isCompleted) {
      const title = result.status === 'rejected' ? `Rejected: ${ticket.uniqueId}` : `Completed: ${ticket.uniqueId}`;
      const people = [ticket.createdById, ticket.assigneeId].filter((id): id is string => !!id && id !== actor.id);
      await deliver(ticket, new Map(people.map((id) => [id, { title, body: ticket.title, entityType: 'ticket' }])), false);
      return;
    }
    if (result.status === 'pending_approval') {
      // In a fixed order the next person's turn starts now. In the other modes
      // everyone was told when the record arrived.
      const inst = await prisma.approvalInstance.findUnique({
        where: { id: result.approval!.instanceId }, select: { policy: { select: { mode: true, stage: { select: { id: true, name: true } } } } },
      });
      if (inst?.policy.mode === 'SEQUENTIAL') await tellStage({ ...ticket, assigneeId: null }, inst.policy.stage, actor.id, null);
      return;
    }
    const reason = result.status === 'returned'
      ? (await prisma.ticketStageTracking.findFirst({
          where: { ticketId: ticket.id, returnedFromStageId: { not: null } }, orderBy: { exitedAt: 'desc' }, select: { remarks: true },
        }))?.remarks ?? ''
      : null;
    for (const s of result.enteredStages) await tellStage(ticket, s, actor.id, reason);
  });
