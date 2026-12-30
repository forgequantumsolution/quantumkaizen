import type { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/** The person a stage hands its tickets to, set in the builder. Kept in the stage's additional data. */
export const defaultAssigneeOf = (additionalData: Prisma.JsonValue | null): string | null => {
  if (!additionalData || typeof additionalData !== 'object' || Array.isArray(additionalData)) return null;
  const v = (additionalData as Record<string, unknown>).defaultAssigneeId;
  return typeof v === 'string' && v ? v : null;
};

/** Change the person responsible, with the event the assignment history shows. No-op when nothing changes. */
export const setOwner = async (tx: Tx, ticketId: string, toUserId: string | null, detail: string | null): Promise<boolean> => {
  const ticket = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId }, select: { assigneeId: true, escalationLevel: true } });
  if (ticket.assigneeId === toUserId) return false;
  await tx.ticket.update({ where: { id: ticketId }, data: { assigneeId: toUserId } });
  await tx.escalationEvent.create({
    data: { ticketId, fromUserId: ticket.assigneeId, toUserId, reason: 'MANUAL', levelOrder: ticket.escalationLevel, detail },
  });
  return true;
};

/** On entry to a stage with a default owner, hand the ticket over. A deactivated user is skipped. */
export const applyDefaultOwner = async (tx: Tx, ticketId: string, stageId: string): Promise<void> => {
  const stage = await tx.workflowStage.findUnique({ where: { id: stageId }, select: { name: true, additionalData: true } });
  const ownerId = defaultAssigneeOf(stage?.additionalData ?? null);
  if (!ownerId) return;
  const user = await tx.user.findUnique({ where: { id: ownerId }, select: { isActive: true } });
  if (!user?.isActive) return;
  await setOwner(tx, ticketId, ownerId, `Set by the workflow on entering "${stage!.name}"`);
};
