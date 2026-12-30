/**
 * What is there to do? The two questions the ticket screens ask:
 *   stageWork  on one ticket: what happens next here, who can do it, what is missing
 *   myWork     across tickets: what is waiting for me
 * Both use the engine's own rules (approval.layer, form.layer), so a screen
 * never offers a step the engine would refuse, or the other way round.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, NotFound } from '../../lib/httpError';
import { getEffectivePermissionKeys, hasTicketAction, siteFilterFor, ticketReadScope, type SiteScope } from '../../middleware/permissions';
import {
  activePoliciesFor, eligibility, evaluateApproval, loadDirectory, loadVoter, sequenceOf, type RecordRef,
} from '../workflow/engine/approval.layer';
import { loadConditionVars, openBlockingChildren, returnTargets } from '../workflow/engine/context.layer';
import type { ConditionVars } from '../workflow/engine/decision.layer';
import { actionRequiresSignature, esignOnApproval } from '../workflow/engine/esign.policy';
import { findUnsatisfiedRequiredForms } from '../workflow/engine/form.layer';
import { choosePaths, graphStageSelect, isRoutingStage, type GraphStage, type Path } from '../workflow/engine/graph.layer';
import { maySendBack } from '../workflow/engine/orchestrator';

// ─── One ticket ─────────────────────────────────────────────────────────────

interface Graph { stages: Map<string, GraphStage>; out: Map<string, Path[]> }

const loadGraph = async (workflowId: string): Promise<Graph> => {
  const [stages, transitions] = await Promise.all([
    prisma.workflowStage.findMany({ where: { workflowId, isDeleted: false }, select: graphStageSelect }),
    prisma.workflowTransition.findMany({
      where: { workflowId, isDeleted: false }, orderBy: { branchOrder: 'asc' },
      select: { fromStageId: true, toStageId: true, branchName: true, condition: true },
    }),
  ]);
  const out = new Map<string, Path[]>();
  for (const t of transitions) {
    out.set(t.fromStageId, [...(out.get(t.fromStageId) ?? []), { stageId: t.toStageId, branchName: t.branchName, condition: t.condition }]);
  }
  return { stages: new Map(stages.map((s) => [s.id, s])), out };
};

/** Where a forward step would lead now. Nothing is written; an unanswerable decision gives an empty list. */
export const previewNext = (g: Graph, fromId: string, vars: ConditionVars): { nextStages: { id: string; name: string }[]; endsTicket: boolean } => {
  const found = new Map<string, string>();
  const seen = new Set<string>();
  let unknown = false;
  const walk = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const stage = g.stages.get(id);
    if (!stage) return;
    let chosen: Path[] = [];
    try { chosen = choosePaths(stage, g.out.get(id) ?? [], vars); } catch { unknown = true; }
    for (const p of chosen) {
      const next = g.stages.get(p.stageId);
      if (!next) continue;
      if (isRoutingStage(next.stageType)) walk(next.id);
      else found.set(next.id, next.name);
    }
  };
  walk(fromId);
  return { nextStages: [...found].map(([id, name]) => ({ id, name })), endsTicket: found.size === 0 && !unknown };
};

export const stageWork = async (ticketId: string, userId: string) => {
  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: {
      id: true, isDeleted: true, createdById: true,
      flows: {
        select: {
          isCompleted: true, workflowId: true, workflow: { select: { typeId: true } },
          currentStages: {
            select: {
              id: true, name: true, canonicalId: true, stageType: true,
              actions: {
                where: { isDeleted: false }, orderBy: { createdAt: 'asc' },
                select: {
                  id: true, isPrimary: true, workflowAction: { select: { name: true, behavior: true } },
                  allowedRoles: { select: { id: true, name: true } }, allowedUsers: { select: { id: true, name: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!ticket) throw NotFound('Ticket not found');
  if (ticket.isDeleted) throw BadRequest('Ticket has been deleted');
  const stages = ticket.flows.flatMap((f) => f.currentStages.map((s) => ({ ...s, workflowId: f.workflowId })));
  if (stages.length === 0) return [];

  const stageIds = stages.map((s) => s.id);
  const [keys, voter, policies, vars, targets] = await Promise.all([
    getEffectivePermissionKeys(userId),
    loadVoter(prisma, userId),
    activePoliciesFor(prisma, stageIds),
    loadConditionVars(prisma, ticketId),
    returnTargets(prisma, ticketId, stageIds),
  ]);
  const typeId = ticket.flows[0]?.workflow.typeId ?? null;
  const canMove = hasTicketAction(keys, typeId, 'transition');
  const canDecide = keys.has('approval.decide');
  const dir = await loadDirectory(prisma, policies);
  const instances = policies.length
    ? await prisma.approvalInstance.findMany({
        where: { ticketId, status: 'PENDING', policyId: { in: policies.map((p) => p.id) } },
        select: {
          id: true, policyId: true, startedAt: true, deadlineAt: true,
          records: { orderBy: { decidedAt: 'asc' }, select: { approverId: true, decision: true, sequenceOrder: true, decidedAt: true, comment: true, approver: { select: { name: true } } } },
        },
      })
    : [];
  const graphs = new Map(await Promise.all([...new Set(stages.map((s) => s.workflowId))].map(async (id) => [id, await loadGraph(id)] as const)));

  return Promise.all(
    stages.map(async (stage) => {
      const [unmetForms, blockingChildren] = await Promise.all([
        findUnsatisfiedRequiredForms(prisma, ticketId, stage.id),
        openBlockingChildren(prisma, ticketId, stage.id),
      ]);
      const forward = previewNext(graphs.get(stage.workflowId)!, stage.id, vars);

      const approvals = policies.filter((p) => p.stageId === stage.id).map((p) => {
        const inst = instances.find((i) => i.policyId === p.id);
        const records = (inst?.records ?? []) as RecordRef[];
        const state = evaluateApproval(p, records, dir, ticket.createdById);
        return {
          mine: eligibility(p, state, records, voter, ticket.createdById),
          view: {
            instanceId: inst?.id ?? null,
            actionId: p.actionId,
            actionName: stage.actions.find((a) => a.id === p.actionId)?.workflowAction.name ?? '',
            status: 'PENDING' as const,
            mode: p.mode,
            approvedCount: state.approvedCount,
            requiredCount: state.requiredCount,
            approvedBy: (inst?.records ?? []).filter((r) => r.decision === 'APPROVED')
              .map((r) => ({ name: r.approver.name, at: r.decidedAt.toISOString(), comment: r.comment })),
            waitingOn: state.waitingOn,
            startedAt: inst?.startedAt.toISOString() ?? null,
            deadlineAt: inst?.deadlineAt?.toISOString() ?? null,
          },
        };
      });

      const noMove = 'You can view this record, but not move it on';
      const actions = stage.actions.map((a) => {
        const { name, behavior } = a.workflowAction;
        const approval = approvals.find((x) => x.view.actionId === a.id);
        let canPerform: boolean;
        let reason: string | undefined;
        if (approval) {
          const viaDecision = canDecide && !!approval.view.instanceId;
          canPerform = approval.mine.ok && (canMove || viaDecision);
          reason = approval.mine.ok ? (canPerform ? undefined : noMove) : approval.mine.reason;
        } else {
          const open = a.allowedRoles.length + a.allowedUsers.length === 0;
          const listed = open || a.allowedUsers.some((u) => u.id === userId) || a.allowedRoles.some((r) => r.id === voter.roleId);
          canPerform = canMove && listed;
          reason = canPerform ? undefined : !listed ? `Only ${[...a.allowedUsers, ...a.allowedRoles].map((x) => x.name).join(', ')} can do this` : noMove;
        }
        const missing = unmetForms.map((f) => f.title);
        const blockedReason = behavior !== 'FORWARD' ? null
          : missing.length > 0 ? `Fill in ${missing.join(', ')} first`
          : blockingChildren.length > 0 ? `Close ${blockingChildren.map((c) => c.uniqueId).join(', ')} first`
          : null;
        return {
          id: a.id, name, behavior, isPrimary: a.isPrimary,
          canPerform,
          canPerformReason: reason,
          requiresSignature: actionRequiresSignature({ name, hasApprovalPolicy: !!approval }),
          requiresApproval: !!approval,
          isApprover: approval?.mine.ok ?? false,
          alreadyDecided: approval ? !approval.mine.ok && approval.mine.code === 'ALREADY_DECIDED' : false,
          /** Set when this person must go through POST /approvals/:id/decide (they may decide, but not move records). */
          decideInstanceId: approval?.mine.ok && !canMove && canDecide ? approval.view.instanceId : null,
          blockedReason,
          ...(behavior === 'FORWARD' ? forward : { nextStages: [], endsTicket: behavior === 'REJECT' }),
        };
      });

      return {
        stageId: stage.id, stageName: stage.name, stageCanonicalId: stage.canonicalId, stageType: stage.stageType,
        actions,
        approvals: approvals.map((x) => x.view),
        unmetForms,
        blockingChildren,
        returnTargets: targets,
        sendBackNeedsSignature: esignOnApproval(),
        canSendBack: canMove && targets.length > 0 && maySendBack({
          hasApprovers: approvals.length > 0,
          mayDecideHere: approvals.some((x) => x.mine.ok),
          actions: actions.filter((a) => !a.requiresApproval).map((a) => ({ name: a.name, behavior: a.behavior, mayPerform: a.canPerform })),
        }),
      };
    }),
  );
};

// ─── My work ────────────────────────────────────────────────────────────────

const LIMIT = 200;

const itemSelect = {
  id: true, uniqueId: true, title: true, dueDate: true, createdAt: true, createdById: true, assigneeId: true, isOnHold: true,
  priority: { select: { name: true } },
  createdBy: { select: { name: true } },
  assignee: { select: { name: true } },
  flows: {
    where: { isCompleted: false }, take: 1,
    select: {
      workflowName: true, workflow: { select: { type: { select: { name: true } } } },
      currentStages: { select: { id: true, name: true } },
    },
  },
  stageTracking: { where: { isActive: true }, select: { stageId: true, enteredAt: true } },
} satisfies Prisma.TicketSelect;
type ItemRow = Prisma.TicketGetPayload<{ select: typeof itemSelect }>;

export interface WorkItem {
  ticketId: string; uniqueId: string; title: string; module: string | null; workflowName: string | null;
  stageName: string; waitingSince: string; dueAt: string | null; priority: string | null;
  raisedBy: string | null; assignee: string | null; isOnHold: boolean;
  /** What to do, in words: the approval's or the forms' names. */
  detail: string | null;
}

const toItem = (t: ItemRow, stageId: string | null, detail: string | null, dueAt: Date | null): WorkItem => {
  const flow = t.flows[0];
  const stage = stageId ? flow?.currentStages.find((s) => s.id === stageId) : undefined;
  const entered = t.stageTracking.filter((s) => !stageId || s.stageId === stageId).map((s) => s.enteredAt.getTime());
  return {
    ticketId: t.id, uniqueId: t.uniqueId, title: t.title,
    module: flow?.workflow.type?.name ?? null, workflowName: flow?.workflowName ?? null,
    stageName: stage?.name ?? flow?.currentStages.map((s) => s.name).join(', ') ?? '',
    waitingSince: new Date(entered.length ? Math.min(...entered) : t.createdAt.getTime()).toISOString(),
    dueAt: (dueAt ?? t.dueDate)?.toISOString() ?? null,
    priority: t.priority?.name ?? null, raisedBy: t.createdBy?.name ?? null, assignee: t.assignee?.name ?? null, isOnHold: t.isOnHold,
    detail,
  };
};

/** Due first (soonest at the top), then the longest waiting. */
const byUrgency = (a: WorkItem, b: WorkItem) =>
  (a.dueAt ? Date.parse(a.dueAt) : Infinity) - (b.dueAt ? Date.parse(b.dueAt) : Infinity) || Date.parse(a.waitingSince) - Date.parse(b.waitingSince) || 0;

export const myWork = async (userId: string, siteScope: SiteScope, siteId?: string) => {
  const [keys, voter] = await Promise.all([getEffectivePermissionKeys(userId), loadVoter(prisma, userId)]);
  const site = siteFilterFor(siteScope, siteId);
  const inScope = (stage?: Prisma.WorkflowStageWhereInput): Prisma.TicketWhereInput => ({
    isDeleted: false,
    ...(site ? { siteId: site } : {}),
    flows: { some: { isCompleted: false, workflow: { typeId: { in: ticketReadScope(keys).typeIds } }, ...(stage ? { currentStages: { some: stage } } : {}) } },
  });
  const fetch = (where: Prisma.TicketWhereInput) =>
    prisma.ticket.findMany({ where, select: itemSelect, orderBy: { createdAt: 'asc' }, take: LIMIT });

  // Listed as an approver by name, by role, or somewhere in a sequence (which is
  // JSON, so those are narrowed below).
  const myPolicies: Prisma.ApprovalPolicyWhereInput = {
    isActive: true, isDeleted: false,
    OR: [
      { approverUsers: { some: { id: userId } } },
      ...(voter.roleId ? [{ approverRoles: { some: { id: voter.roleId } } }] : []),
      { mode: 'SEQUENTIAL' as const },
    ],
  };
  const fillers: Prisma.StageFormBindingWhereInput[] = [
    { allowedFillUsers: { some: { id: userId } } },
    ...(voter.roleId ? [{ allowedFillRoles: { some: { id: voter.roleId } } }] : []),
  ];
  const myForms: Prisma.StageFormBindingWhereInput = { isActive: true, isDeleted: false, isRequired: true, OR: fillers };
  // A form open to everybody is the owner's to fill, not the whole company's.
  const openForms: Prisma.StageFormBindingWhereInput = { isActive: true, isDeleted: false, isRequired: true, isRestricted: false };

  const [approvalRows, formRows, assignedRows, raisedRows] = await Promise.all([
    fetch({ ...inScope({ approvalPolicies: { some: myPolicies } }), isOnHold: false }),
    fetch({
      isOnHold: false,
      OR: [inScope({ formBindings: { some: myForms } }), { ...inScope({ formBindings: { some: openForms } }), assigneeId: userId }],
    }),
    fetch({ ...inScope(), assigneeId: userId }),
    fetch({ ...inScope(), createdById: userId }),
  ]);

  // ── Approvals ──
  const approvalStageIds = [...new Set(approvalRows.flatMap((t) => t.flows[0]?.currentStages.map((s) => s.id) ?? []))];
  const policies = approvalStageIds.length ? await activePoliciesFor(prisma, approvalStageIds) : [];
  const [dir, instances] = await Promise.all([
    loadDirectory(prisma, policies),
    prisma.approvalInstance.findMany({
      where: { status: 'PENDING', ticketId: { in: approvalRows.map((t) => t.id) }, policyId: { in: policies.map((p) => p.id) } },
      select: { ticketId: true, policyId: true, deadlineAt: true, records: { select: { approverId: true, decision: true, sequenceOrder: true } } },
    }),
  ]);
  const approvals: WorkItem[] = [];
  for (const t of approvalRows) {
    for (const s of t.flows[0]?.currentStages ?? []) {
      for (const p of policies.filter((x) => x.stageId === s.id)) {
        const listed = p.approverUsers.some((u) => u.id === userId) || p.approverRoles.some((r) => r.id === voter.roleId)
          || sequenceOf(p.approvalSequence).some((x) => x.userId === userId || (!!x.roleId && x.roleId === voter.roleId));
        if (!listed) continue; // an administrator can approve anything; that is not their to-do list
        const inst = instances.find((i) => i.ticketId === t.id && i.policyId === p.id);
        const records = (inst?.records ?? []) as RecordRef[];
        const state = evaluateApproval(p, records, dir, t.createdById);
        if (!eligibility(p, state, records, voter, t.createdById).ok) continue;
        approvals.push(toItem(t, s.id, state.requiredCount > 1 ? `${state.approvedCount} of ${state.requiredCount} approvals given` : null, inst?.deadlineAt ?? null));
      }
    }
  }

  // ── Forms ──
  const formStageIds = [...new Set(formRows.flatMap((t) => t.flows[0]?.currentStages.map((s) => s.id) ?? []))];
  const [bindings, submissions] = await Promise.all([
    prisma.stageFormBinding.findMany({
      where: { stageId: { in: formStageIds }, OR: [myForms, openForms] },
      select: { stageId: true, formId: true, fillMode: true, isRestricted: true, form: { select: { title: true } } },
    }),
    prisma.formSubmission.findMany({
      where: { ticketId: { in: formRows.map((t) => t.id) }, stageId: { in: formStageIds }, status: 'SUBMITTED' },
      select: { ticketId: true, stageId: true, formId: true, submittedById: true, submittedAt: true },
    }),
  ]);
  const forms: WorkItem[] = [];
  for (const t of formRows) {
    for (const s of t.flows[0]?.currentStages ?? []) {
      const since = t.stageTracking.find((x) => x.stageId === s.id)?.enteredAt ?? new Date(0);
      const missing = bindings.filter((b) => {
        if (b.stageId !== s.id || (!b.isRestricted && t.assigneeId !== userId)) return false;
        return !submissions.some((x) =>
          x.ticketId === t.id && x.stageId === s.id && x.formId === b.formId && !!x.submittedAt && x.submittedAt >= since &&
          (b.fillMode === 'ANYONE' || !b.isRestricted || x.submittedById === userId));
      });
      if (missing.length > 0) forms.push(toItem(t, s.id, missing.map((b) => b.form.title).join(', '), null));
    }
  }

  const plain = (rows: ItemRow[]) => rows.map((t) => toItem(t, null, null, null)).sort(byUrgency);
  const items = { approvals: approvals.sort(byUrgency), forms: forms.sort(byUrgency), assigned: plain(assignedRows), raised: plain(raisedRows) };
  // One record can be on several lists; the badge counts records that need this person.
  const actionable = new Set([...items.approvals, ...items.forms, ...items.assigned.filter((i) => !i.isOnHold)].map((i) => i.ticketId));
  return {
    counts: { approvals: approvals.length, forms: forms.length, assigned: items.assigned.length, raised: items.raised.length, actionable: actionable.size },
    items,
  };
};
