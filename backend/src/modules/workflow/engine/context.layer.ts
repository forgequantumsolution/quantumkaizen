/** Facts about a ticket that both the engine and the ticket page need. */
import type { Prisma } from '@prisma/client';
import type { ConditionVars } from './decision.layer';

type Db = Prisma.TransactionClient;

/** Everything a decision step may ask about the ticket (decision.layer.ts lists the variables). */
export const loadConditionVars = async (db: Db, ticketId: string): Promise<ConditionVars> => {
  const [ticket, submissions] = await Promise.all([
    db.ticket.findUniqueOrThrow({
      where: { id: ticketId },
      select: {
        customFields: true, classification: true,
        priority: { select: { name: true } }, severity: { select: { name: true } }, department: { select: { name: true } },
      },
    }),
    db.formSubmission.findMany({
      where: { ticketId, status: { in: ['SUBMITTED', 'APPROVED'] } },
      orderBy: { submittedAt: 'asc' },
      select: { responses: true },
    }),
  ]);
  // { section: { field: value } }, later submissions over earlier ones.
  const form: Record<string, unknown> = {};
  for (const s of submissions) {
    if (!s.responses || typeof s.responses !== 'object' || Array.isArray(s.responses)) continue;
    for (const [key, value] of Object.entries(s.responses)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) Object.assign(form, value);
      else form[key] = value;
    }
  }
  return {
    priority: ticket.priority?.name ?? null,
    severity: ticket.severity?.name ?? null,
    classification: ticket.classification,
    department: ticket.department?.name ?? null,
    customFields: (ticket.customFields ?? null) as Record<string, unknown> | null,
    form,
  };
};

export interface BlockingChild { id: string; uniqueId: string; title: string; workflowName: string }

/**
 * Child tickets that must be closed before the parent may move on: raised from
 * this stage, still open, for a workflow the stage marks as blocking. Matched
 * by workflow lineage, since a workflow gets a new id with every version.
 */
export const openBlockingChildren = async (db: Db, ticketId: string, stageId: string): Promise<BlockingChild[]> => {
  const triggers = await db.childWorkflowTrigger.findMany({
    where: { parentStageId: stageId, isBlocking: true },
    select: { childWorkflow: { select: { id: true, parentWorkflowId: true } } },
  });
  if (triggers.length === 0) return [];
  const roots = new Set(triggers.map((t) => t.childWorkflow.parentWorkflowId ?? t.childWorkflow.id));
  const children = await db.ticket.findMany({
    where: { parentTicketId: ticketId, parentTicketStageId: stageId, isDeleted: false, flows: { some: { isCompleted: false } } },
    select: {
      id: true, uniqueId: true, title: true,
      flows: { take: 1, orderBy: { createdAt: 'asc' }, select: { workflowName: true, workflow: { select: { id: true, parentWorkflowId: true } } } },
    },
  });
  return children
    .filter((c) => {
      const wf = c.flows[0]?.workflow;
      return !!wf && roots.has(wf.parentWorkflowId ?? wf.id);
    })
    .map((c) => ({ id: c.id, uniqueId: c.uniqueId, title: c.title, workflowName: c.flows[0]!.workflowName }));
};

export interface ReturnTarget { id: string; name: string; lastPerson: string | null }

/** Stages the ticket has been worked on before, latest first: where it can be sent back to. */
export const returnTargets = async (db: Db, ticketId: string, currentStageIds: string[]): Promise<ReturnTarget[]> => {
  const rows = await db.ticketStageTracking.findMany({
    where: {
      ticketId, isActive: false,
      stage: { is: { isDeleted: false, stageType: { in: ['STAGE', 'AUDIT_FORMS'] }, id: { notIn: currentStageIds } } },
    },
    orderBy: { enteredAt: 'desc' },
    select: { stageId: true, stageName: true, performedBy: { select: { name: true } } },
  });
  const seen = new Map<string, ReturnTarget>();
  for (const r of rows) {
    if (r.stageId && !seen.has(r.stageId)) seen.set(r.stageId, { id: r.stageId, name: r.stageName, lastPerson: r.performedBy?.name ?? null });
  }
  return [...seen.values()];
};
