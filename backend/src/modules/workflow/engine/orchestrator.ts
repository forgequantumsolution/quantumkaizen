import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { BadRequest, Conflict, Forbidden, NotFound } from '../../../lib/httpError';
import { assertCanPerformAction } from './access.layer';
import { assertRiskCriteria, isRiskCriteriaKind } from '../../../lib/stage-criteria/risk-criteria';
import {
  closeStageTracking,
  openStageTracking,
  setHoldOnActiveTracking,
} from './tracking.layer';
import { advanceFlow } from './transition.layer';
import { graphStageSelect, routeOnward, type GraphStage } from './graph.layer';
import { cancelBranchesContaining } from './parallel.handler';
import { loadConditionVars, openBlockingChildren } from './context.layer';
import { setOwner } from './owner.layer';
import { emitAuditEvent } from './audit.emitter';
import * as approvalLayer from './approval.layer';
import { actionRequiresSignature, esignOnApproval, isApprovalAction, signatureMeaning } from './esign.policy';
import { commitSignature, verifySigner } from '../../../lib/lims-kit';
import { findUnsatisfiedRequiredForms } from './form.layer';
import { onTicketHeld, onTicketResumed } from './sla.handler';
import { resolveLatestVersion } from '../workflow.versioning';
import { ensureDefaultSite } from '../../../lib/site-defaults';
import { syncTicketComplianceFindings } from '../../audit/audit-compliance-sync.service';
import { syncTicketFindingsOnComplete } from '../../finding/finding-sync.service';
import { syncCapaFromTicketId } from '../../audit/capa.service';
import { emitEvent } from '../../integration/webhook.dispatch';
import { notifyAfterMove, notifyRaised } from './notifications';
import type {
  ActorContext,
  PerformActionPayload,
  PerformActionPayloadWithApproval,
  PerformActionResult,
} from './types';

type Tx = Prisma.TransactionClient;

const TX_OPTIONS = { timeout: 30_000, maxWait: 5_000 };

// ─── Ticket ID generation ───────────────────────────────────────────────────

/**
 * Generate a unique ticket ID like `DOC-FQS-001` per workflow.
 * Concurrent raises are serialised by the surrounding transaction's row lock
 * on the workflow row (acquired via `SELECT FOR UPDATE` below).
 */
const generateUniqueTicketId = async (
  tx: Tx,
  workflowId: string,
  prefix: string
): Promise<string> => {
  // Serialise per-workflow ticket-id allocation. Locking the workflow row
  // means two concurrent raises against the same workflow queue up; raises
  // against different workflows still run in parallel.
  await tx.$queryRaw`SELECT id FROM "Workflow" WHERE id = ${workflowId} FOR UPDATE`;

  // Look up the highest existing ticket with this prefix across ALL workflows
  // (not just `workflowId`). Multiple workflows can share a `codePrefix`
  // (e.g. several workflows of the same WorkflowType), and uniqueId is
  // GLOBALLY unique — so scoping per-workflow would let a new workflow
  // collide with already-allocated ids on a sibling workflow.
  //
  // Child tickets raised under a parent (e.g. a CAPA spawned from a finding)
  // draw from the same numeric sequence, so they must be counted too —
  // excluding them leaves the counter pointing at already-taken ids. Only
  // non-numeric tails (`{parent}-SLA` escalation children) are skipped.
  const [row] = await tx.$queryRaw<{ max: number | null }[]>`
    SELECT MAX(SPLIT_PART("uniqueId", '-FQS-', 2)::int) AS max
    FROM "Ticket"
    WHERE "uniqueId" LIKE ${`${prefix}-FQS-%`}
      AND SPLIT_PART("uniqueId", '-FQS-', 2) ~ '^[0-9]+$'
  `;
  let next = (row?.max ?? 0) + 1;

  for (let i = 0; i < 5; i++) {
    const candidate = `${prefix}-FQS-${String(next).padStart(3, '0')}`;
    const exists = await tx.ticket.findUnique({
      where: { uniqueId: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
    next++;
  }
  throw Conflict('Could not allocate a unique ticket id');
};

// ─── raiseTicket ────────────────────────────────────────────────────────────

export interface RaiseTicketInput {
  workflowId: string;
  title: string;
  description?: string;
  ticketReason?: string;
  priorityId?: string | null;
  departmentId?: string | null;
  siteId?: string | null;
  severityId?: string | null;
  dueDate?: string | Date | null;
  classification?:
    | 'PRODUCT'
    | 'PROCESS'
    | 'SYSTEM'
    | 'EQUIPMENT'
    | 'DOCUMENTATION'
    | 'TRAINING'
    | 'OTHER'
    | null;
  parentTicketId?: string | null;
  parentTicketStageId?: string | null;
  customFields?: Record<string, unknown>;
  /** The person responsible. Left out: the initial stage's default owner, if it has one. */
  assigneeId?: string | null;
}

export const raiseTicket = async (
  input: RaiseTicketInput,
  actor: ActorContext
): Promise<{ ticketId: string; flowId: string; uniqueId: string }> => {
  const raised = await prisma.$transaction(async (tx) => {
    // Resolve the latest version in this workflow's lineage. If the caller
    // happened to pass an older version's id (e.g. from a stale FE cache),
    // we silently advance to the head — tickets always start on the most
    // recent definition.
    const latestId = await resolveLatestVersion(tx, input.workflowId);

    const workflow = await tx.workflow.findUnique({
      where: { id: latestId },
      select: {
        id: true,
        name: true,
        version: true,
        isDeleted: true,
        workflowStatus: true,
        type: { select: { codePrefix: true } },
      },
    });
    if (!workflow) throw NotFound('Workflow not found');
    if (workflow.isDeleted) throw BadRequest('Workflow is deleted');
    if (workflow.workflowStatus !== 'ACTIVE')
      throw BadRequest(`Workflow is ${workflow.workflowStatus}; only ACTIVE workflows accept tickets`);

    // Find the initial stage
    const initial = await tx.workflowStage.findFirst({
      where: { workflowId: workflow.id, isInitialStage: true, isDeleted: false },
      select: { id: true, name: true, workflowId: true },
    });
    if (!initial) throw BadRequest('Workflow has no initial stage');

    const prefix = workflow.type?.codePrefix?.toUpperCase() || 'WF';
    const uniqueId = await generateUniqueTicketId(tx, workflow.id, prefix);

    // Site is mandatory for scoping — a site-less ticket falls outside every
    // user's scope and becomes invisible once enforcement is on. Resolve in
    // order: explicit siteId → parent ticket's site (child/CAPA/OOS spawns) →
    // the actor's own site → the default HQ site.
    let resolvedSiteId = input.siteId ?? null;
    if (!resolvedSiteId && input.parentTicketId) {
      const parent = await tx.ticket.findUnique({
        where: { id: input.parentTicketId },
        select: { siteId: true },
      });
      resolvedSiteId = parent?.siteId ?? null;
    }
    if (!resolvedSiteId) {
      const actorUser = await tx.user.findUnique({
        where: { id: actor.id },
        select: { siteId: true },
      });
      resolvedSiteId = actorUser?.siteId ?? null;
    }
    if (!resolvedSiteId) resolvedSiteId = await ensureDefaultSite();

    const ticket = await tx.ticket.create({
      data: {
        uniqueId,
        title: input.title,
        description: input.description ?? null,
        ticketReason: input.ticketReason ?? null,
        priorityId: input.priorityId ?? null,
        departmentId: input.departmentId ?? null,
        siteId: resolvedSiteId,
        severityId: input.severityId ?? null,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        classification: input.classification ?? null,
        parentTicketId: input.parentTicketId ?? null,
        parentTicketStageId: input.parentTicketStageId ?? null,
        customFields: input.customFields
          ? (input.customFields as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        createdById: actor.id,
      },
      select: { id: true },
    });

    const flow = await tx.ticketFlow.create({
      data: {
        ticketId: ticket.id,
        workflowId: workflow.id,
        workflowName: workflow.name,
        workflowVersion: workflow.version,
        currentStages: { connect: [{ id: initial.id }] },
      },
      select: { id: true },
    });

    await openStageTracking(tx, ticket.id, initial, actor);
    if (input.assigneeId) {
      const assignee = await tx.user.findUnique({ where: { id: input.assigneeId }, select: { isActive: true } });
      if (!assignee?.isActive) throw BadRequest('The person you chose is not an active user');
      await setOwner(tx, ticket.id, input.assigneeId, 'Chosen when the record was raised');
    }

    await emitAuditEvent(
      tx,
      { ticketId: ticket.id, workflowId: workflow.id, flowId: flow.id },
      'TICKET_RAISED',
      { uniqueId, title: input.title, initialStageId: initial.id },
      actor
    );

    return { ticketId: ticket.id, flowId: flow.id, uniqueId };
  }, TX_OPTIONS);

  // Post-commit and not awaited: outbound webhooks never delay or fail the raise.
  void emitEvent('ticket.created', () => ticketEventData(raised.ticketId));
  void notifyRaised(raised.ticketId, actor);
  return raised;
};

/** What a webhook says about a ticket. Read only when an endpoint subscribes. */
const ticketEventData = async (ticketId: string) => {
  const t = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { uniqueId: true, title: true, parentTicketId: true, createdAt: true, flows: { select: { workflowName: true }, take: 1 } },
  });
  return { ticket_id: ticketId, number: t?.uniqueId ?? null, title: t?.title ?? null, workflow: t?.flows[0]?.workflowName ?? null, parent_ticket_id: t?.parentTicketId ?? null, raised_at: t?.createdAt ?? null };
};

// ─── after the move ─────────────────────────────────────────────────────────

/** Everything that follows a committed move. Nothing here may fail the move itself. */
const afterMove = async (result: PerformActionResult, actor: ActorContext): Promise<void> => {
  const { ticketId } = result;
  // Post-commit, best-effort: when an audit ticket completes, roll its checklist
  // compliance dispositions up into Findings / Non-Conformances. Never let this
  // failing break the (already-committed) transition. A rejected ticket is
  // terminal-but-not-completed — skip the completion roll-ups for it.
  if (result.isCompleted && result.status === 'completed') {
    try {
      await syncTicketComplianceFindings(ticketId);
    } catch (err) {
      console.error('[audit] compliance sync failed for ticket', ticketId, err);
    }
    // Generic (non-audit) findings-enabled modules: same roll-up into the
    // generic Finding table. Best-effort + idempotent.
    try {
      await syncTicketFindingsOnComplete(ticketId);
    } catch (err) {
      console.error('[finding] finding sync failed for ticket', ticketId, err);
    }
  }

  // Post-commit, best-effort: keep a CAPA driven by this ticket in step with the
  // stage it just moved to (status mirror, implementedAt/closedAt, NC roll-up),
  // so completing/advancing from the ticket side updates the CAPA + list views
  // immediately — without waiting for the CAPA detail page to be opened.
  try {
    await syncCapaFromTicketId(ticketId);
  } catch (err) {
    console.error('[capa] status sync failed for ticket', ticketId, err);
  }

  // Post-commit and not awaited: the ticket reached the end of its workflow.
  if (result.isCompleted) {
    void emitEvent('ticket.closed', async () => ({ ...(await ticketEventData(ticketId)), outcome: result.status === 'completed' ? 'completed' : 'rejected' }));
  }


  void notifyAfterMove(result, actor);
};

// ─── performAction ──────────────────────────────────────────────────────────

export const performAction = async (
  ticketId: string,
  actionId: string,
  actor: ActorContext,
  payload: PerformActionPayloadWithApproval = {}
): Promise<PerformActionResult> => {
  const result = await prisma.$transaction<PerformActionResult>(async (tx) => {
    // Lock the ticket row to serialise concurrent transitions
    await tx.$queryRaw`SELECT id FROM "Ticket" WHERE id = ${ticketId} FOR UPDATE`;

    const ticket = await tx.ticket.findUnique({
      where: { id: ticketId },
      select: {
        id: true,
        // Human reference, so a blocked transition can name the ticket.
        uniqueId: true,
        isDeleted: true,
        isOnHold: true,
        createdById: true,
        flows: {
          select: {
            id: true,
            isCompleted: true,
            workflowId: true,
            currentStages: { select: graphStageSelect },
          },
        },
      },
    });
    if (!ticket) throw NotFound('Ticket not found');
    if (ticket.isDeleted) throw BadRequest('Ticket has been deleted');
    const flow = ticket.flows[0];
    if (!flow) throw BadRequest('Ticket has no active flow');
    if (flow.isCompleted) throw Conflict('Ticket flow is already completed');

    const action = await tx.workflowStageAction.findUnique({
      where: { id: actionId },
      select: {
        id: true,
        workflowStageId: true,
        isDeleted: true,
        workflowAction: { select: { behavior: true, name: true } },
        allowedRoles: { select: { id: true } },
        allowedUsers: { select: { id: true } },
        // Evaluable stage criteria (risk gate). `kind` is null on every
        // pre-existing criterion, which the evaluator treats as a pass.
        criteria: { select: { id: true, name: true, kind: true, config: true, isDeleted: true } },
      },
    });
    if (!action || action.isDeleted) throw NotFound('Action not found');
    const behavior = action.workflowAction.behavior;
    const rejecting = payload.approvalDecision === 'REJECTED';
    // Resuming is the one thing that can be done to a held ticket.
    if (ticket.isOnHold && behavior !== 'UNHOLD') throw Conflict('Ticket is on hold; resume before transitioning');
    if (!ticket.isOnHold && behavior === 'UNHOLD') throw Conflict('Ticket is not on hold');

    const currentStage = flow.currentStages.find(
      (s) => s.id === action.workflowStageId
    );
    if (!currentStage) {
      throw BadRequest('Action does not belong to a stage the ticket is currently on');
    }

    // An action that needs approval belongs to its approvers; the action's own
    // role and user limits govern actions without a policy.
    const policy = await approvalLayer.getPolicy(tx, currentStage.id, action.id);
    if (rejecting && !policy) throw BadRequest('This action does not need approval, so there is nothing to reject');
    if (!policy) await assertCanPerformAction(tx, action, actor.id);

    const note = (payload.reason ?? payload.approvalComment ?? payload.remarks ?? '').trim();
    if (!note && (rejecting || behavior === 'REJECT' || behavior === 'RETURN' || behavior === 'HOLD')) {
      throw BadRequest('Say why: a reason is required for this step', { code: 'REASON_REQUIRED' });
    }

    // ── Risk gate ─────────────────────────────────────────────────────────
    // Evaluated after access and BEFORE the approval intercept: a change that
    // has not had its risk assessed must not consume an approval decision on
    // the way to being refused. Only criteria carrying a `kind` block; the
    // label-only rows every workflow already has are inert.
    if (!rejecting && action.criteria && !action.criteria.isDeleted && isRiskCriteriaKind(action.criteria.kind)) {
      await assertRiskCriteria(
        tx,
        action.criteria.kind,
        action.criteria.config,
        ticket.id,
        ticket.uniqueId,
        { overridden: payload.riskGateOverride === true },
      );
    }

    // ── Is the stage's own work finished? ─────────────────────────────────
    // Only for moving forward: a record with a form missing can still be
    // rejected, sent back or put on hold. Checked before anyone signs, so an
    // approval is never given on incomplete work.
    if (behavior === 'FORWARD' && !rejecting) {
      const unmetForms = await findUnsatisfiedRequiredForms(tx, ticket.id, currentStage.id);
      if (unmetForms.length > 0) {
        throw BadRequest('Required forms not submitted', { formsRequired: unmetForms });
      }
      const children = await openBlockingChildren(tx, ticket.id, currentStage.id);
      if (children.length > 0) {
        throw BadRequest(`Close ${children.map((c) => c.uniqueId).join(', ')} first`, { code: 'CHILD_RECORDS_OPEN', childRecords: children });
      }
    }

    const checked = policy ? await approvalLayer.assertMayDecide(tx, ticket.id, policy, actor.id, ticket.createdById) : null;

    // ── Electronic signature on approval-type actions ─────────────────────
    // After access and the risk gate, so a step that would be refused anyway
    // does not cost the user a signature attempt; before anything is written.
    // The credential check runs outside this transaction (lib/esign.ts), so a
    // wrong password is audited and counted even though the transition rolls
    // back. The signature itself is written inside it (signIfRequired), with
    // the hash of the ticket as this action leaves it.
    const signatureRequired = actionRequiresSignature({
      name: action.workflowAction.name,
      hasApprovalPolicy: !!policy,
    });
    const signMeaning = signatureMeaning(action.workflowAction.name, currentStage.name, payload.approvalDecision);
    const signReason = note;
    const signer = signatureRequired
      ? await verifySigner({ credential: payload.credential, reason: signReason, entityType: 'Ticket', entityId: ticket.id, meaning: signMeaning }, actor.id)
      : null;
    const signIfRequired = async () => {
      if (signer) await commitSignature({ entityType: 'Ticket', entityId: ticket.id, meaning: signMeaning, reason: signReason }, signer, { tx });
    };

    if (policy && checked) {
      const decideResult = await approvalLayer.decide(tx, {
        ticketId: ticket.id,
        policy,
        checked,
        creatorId: ticket.createdById,
        decision: payload.approvalDecision ?? 'APPROVED',
        comment: note || null,
        actor,
      });
      if (decideResult.status === 'rejected') {
        // Approval rejected → terminate the ticket (clear stages + mark the
        // flow rejected). Reject means stop — no walk-back to a prior stage.
        const { exitedStages } = await terminateTicketAsRejected(tx, {
          ticketId: ticket.id,
          actor,
          actionId: action.id,
          remarks: note || null,
        });
        await signIfRequired();
        return {
          status: 'rejected',
          ticketId: ticket.id,
          flowId: flow.id,
          enteredStages: [],
          exitedStages,
          isCompleted: true,
          approval: { instanceId: decideResult.instanceId },
        };
      }
      if (decideResult.status === 'pending') {
        await signIfRequired();
        return {
          status: 'pending_approval',
          ticketId: ticket.id,
          flowId: flow.id,
          enteredStages: [],
          exitedStages: [],
          isCompleted: false,
          approval: {
            instanceId: decideResult.instanceId,
            remaining: decideResult.remaining,
          },
        };
      }
      // status === 'satisfied' — fall through to the existing behavior path.
    }

    let result: PerformActionResult;

    if (behavior === 'FORWARD') {
      result = await forwardAction(tx, {
        flowId: flow.id,
        ticketId: ticket.id,
        actorId: actor.id,
        actionId: action.id,
        currentStage,
        remarks: note || null,
      }, actor);
    } else if (behavior === 'REJECT') {
      result = await rejectAction(tx, {
        flowId: flow.id,
        ticketId: ticket.id,
        actorId: actor.id,
        actionId: action.id,
        currentStage,
        remarks: note || null,
      }, actor);
    } else if (behavior === 'HOLD') {
      result = await holdViaAction(tx, {
        flowId: flow.id,
        ticketId: ticket.id,
        actorId: actor.id,
        actionId: action.id,
        currentStage,
        remarks: note || null,
      }, actor);
    } else if (behavior === 'UNHOLD') {
      result = await unholdViaAction(tx, {
        flowId: flow.id,
        ticketId: ticket.id,
      }, actor);
    } else if (behavior === 'RETURN') {
      if (!payload.returnToStageId) throw BadRequest('returnToStageId is required for RETURN');
      result = await returnAction(tx, {
        flowId: flow.id,
        ticketId: ticket.id,
        actorId: actor.id,
        actionId: action.id,
        currentStage,
        returnToStageId: payload.returnToStageId,
        remarks: note || null,
      }, actor);
    } else if (behavior === 'REASSIGN') {
      if (!payload.reassignToUserId) throw BadRequest('Choose the person to hand this record to');
      const target = await tx.user.findUnique({ where: { id: payload.reassignToUserId }, select: { isActive: true } });
      if (!target?.isActive) throw BadRequest('The person you chose is not an active user');
      await setOwner(tx, ticket.id, payload.reassignToUserId, note || null);
      result = {
        status: 'reassigned',
        ticketId: ticket.id,
        flowId: flow.id,
        enteredStages: [],
        exitedStages: [],
        isCompleted: false,
      };
      await emitAuditEvent(
        tx,
        { ticketId: ticket.id, flowId: flow.id },
        'STAGE_REASSIGNED',
        {
          stageId: currentStage.id,
          reassignToUserId: payload.reassignToUserId,
          remarks: note || null,
        },
        actor
      );
    } else {
      throw BadRequest(`Unsupported behavior: ${behavior}`);
    }

    await emitAuditEvent(
      tx,
      { ticketId: ticket.id, flowId: flow.id },
      'ACTION_PERFORMED',
      {
        actionId: action.id,
        actionName: action.workflowAction.name,
        behavior,
        stageId: currentStage.id,
        // The actor's remarks are the reason for the move: without this they
        // were kept on the stage history only and never reached the audit trail.
        ...(note ? { remarks: note } : {}),
      },
      actor
    );

    // Closing a ticket is its own (critical) audit event. TICKET_COMPLETED was
    // declared and mapped in audit.emitter.ts but never emitted, so a closure
    // could not be told apart from any other stage action in the trail.
    if (result.isCompleted && result.status === 'completed') {
      await emitAuditEvent(
        tx,
        { ticketId: ticket.id, flowId: flow.id },
        'TICKET_COMPLETED',
        { actionId: action.id, actionName: action.workflowAction.name, stageId: currentStage.id },
        actor
      );
    }

    await signIfRequired();
    return result;
  }, TX_OPTIONS);

  await afterMove(result, actor);
  return result;
};

// ─── action behaviors ───────────────────────────────────────────────────────

interface BehaviorContext {
  flowId: string;
  ticketId: string;
  actorId: string;
  actionId: string;
  currentStage: GraphStage;
  remarks?: string | null;
}

const forwardAction = async (tx: Tx, ctx: BehaviorContext, actor: ActorContext): Promise<PerformActionResult> => {
  await closeStageTracking(tx, {
    ticketId: ctx.ticketId,
    stageId: ctx.currentStage.id,
    performedById: ctx.actorId,
    postActionId: ctx.actionId,
    remarks: ctx.remarks ?? null,
  });

  const { entered, cancelled } = await routeOnward(tx, {
    ticketId: ctx.ticketId,
    from: ctx.currentStage,
    vars: await loadConditionVars(tx, ctx.ticketId),
    actor,
  });

  const { isCompleted } = await advanceFlow(tx, ctx.flowId, {
    disconnectStageIds: [ctx.currentStage.id, ...cancelled.map((c) => c.id)],
    connectStageIds: entered.map((e) => e.id),
  });

  return {
    status: isCompleted ? 'completed' : 'transitioned',
    ticketId: ctx.ticketId,
    flowId: ctx.flowId,
    exitedStages: [{ id: ctx.currentStage.id, name: ctx.currentStage.name }, ...cancelled],
    enteredStages: entered,
    isCompleted,
  };
};

/**
 * Terminal rejection. Clears every current stage of the ticket's active flow,
 * closes their tracking rows, and marks the flow rejected (and completed — no
 * current stages left). Once terminal, the ticket is no longer fillable or
 * actionable: the stage-form layer returns no bindings and the action bar shows
 * no stages. Shared by the REJECT-behavior action and approval rejection.
 */
export const terminateTicketAsRejected = async (
  tx: Tx,
  params: {
    ticketId: string;
    actor: ActorContext;
    actionId?: string | null;
    remarks?: string | null;
    reason?: string | null;
  }
): Promise<{ flowId: string; exitedStages: { id: string; name: string }[] }> => {
  const flow = await tx.ticketFlow.findFirst({
    where: { ticketId: params.ticketId, isCompleted: false },
    select: { id: true, currentStages: { select: { id: true, name: true } } },
  });
  if (!flow) throw BadRequest('Ticket has no active flow to reject');

  for (const stage of flow.currentStages) {
    await closeStageTracking(tx, {
      ticketId: params.ticketId,
      stageId: stage.id,
      performedById: params.actor.id,
      postActionId: params.actionId ?? null,
      remarks: params.remarks ?? null,
    });
  }

  // Disconnect all current stages → advanceFlow sees an empty set and flips the
  // flow to completed. We then stamp the rejection so status reads "Rejected".
  await advanceFlow(tx, flow.id, {
    disconnectStageIds: flow.currentStages.map((s) => s.id),
    connectStageIds: [],
  });
  await tx.ticketFlow.update({
    where: { id: flow.id },
    data: { isRejected: true, rejectedAt: new Date() },
  });
  await cancelBranchesContaining(tx, params.ticketId, null);

  await emitAuditEvent(
    tx,
    { ticketId: params.ticketId, flowId: flow.id },
    'TICKET_REJECTED',
    {
      exitedStageIds: flow.currentStages.map((s) => s.id),
      reason: params.reason ?? null,
      remarks: params.remarks ?? null,
    },
    params.actor
  );

  return { flowId: flow.id, exitedStages: flow.currentStages };
};

const rejectAction = async (
  tx: Tx,
  ctx: BehaviorContext,
  actor: ActorContext
): Promise<PerformActionResult> => {
  const { exitedStages } = await terminateTicketAsRejected(tx, {
    ticketId: ctx.ticketId,
    actor,
    actionId: ctx.actionId,
    remarks: ctx.remarks ?? null,
  });

  return {
    status: 'rejected',
    ticketId: ctx.ticketId,
    flowId: ctx.flowId,
    exitedStages,
    enteredStages: [],
    isCompleted: true,
  };
};

const holdViaAction = async (tx: Tx, ctx: BehaviorContext, actor: ActorContext): Promise<PerformActionResult> => {
  await putOnHold(tx, ctx.ticketId, ctx.remarks ?? null, actor);
  return { status: 'held', ticketId: ctx.ticketId, flowId: ctx.flowId, exitedStages: [], enteredStages: [], isCompleted: false };
};

const unholdViaAction = async (tx: Tx, ctx: { flowId: string; ticketId: string }, actor: ActorContext): Promise<PerformActionResult> => {
  await takeOffHold(tx, ctx.ticketId, actor);
  return { status: 'transitioned', ticketId: ctx.ticketId, flowId: ctx.flowId, exitedStages: [], enteredStages: [], isCompleted: false };
};

const returnAction = async (
  tx: Tx,
  ctx: Omit<BehaviorContext, 'actionId'> & { actionId: string | null; returnToStageId: string },
  actor: ActorContext,
): Promise<PerformActionResult> => {
  if (ctx.returnToStageId === ctx.currentStage.id) throw BadRequest('The record is already on this stage');
  const visited = await tx.ticketStageTracking.findFirst({
    where: { ticketId: ctx.ticketId, stageId: ctx.returnToStageId },
    select: { id: true },
  });
  if (!visited) throw BadRequest('Cannot return to a stage the ticket has not visited');

  const target = await tx.workflowStage.findUnique({
    where: { id: ctx.returnToStageId },
    select: { id: true, name: true, workflowId: true, stageType: true },
  });
  if (!target) throw NotFound('Target stage not found');
  if (target.stageType !== 'STAGE' && target.stageType !== 'AUDIT_FORMS') throw BadRequest('Choose a stage where work is done');

  await closeStageTracking(tx, {
    ticketId: ctx.ticketId,
    stageId: ctx.currentStage.id,
    performedById: ctx.actorId,
    postActionId: ctx.actionId,
    remarks: ctx.remarks ?? null,
    returnedFromStageId: ctx.currentStage.id,
  });

  // Out of a set of parallel branches: the whole set starts again later, so
  // the work open on the other branches is closed. Within a branch the others go on.
  const others: { id: string; name: string }[] = [];
  const branch = await tx.parallelBranchTracking.findMany({ where: { ticketId: ctx.ticketId, status: 'ACTIVE' }, select: { branchPath: true } });
  const inPath = (p: Prisma.JsonValue, id: string) => Array.isArray(p) && p.includes(id);
  const staysInBranch = branch.some((b) => inPath(b.branchPath, ctx.currentStage.id) && inPath(b.branchPath, target.id));
  if (!staysInBranch && branch.some((b) => inPath(b.branchPath, ctx.currentStage.id))) {
    const affected = await cancelBranchesContaining(tx, ctx.ticketId, ctx.currentStage.id);
    const flow = await tx.ticketFlow.findUniqueOrThrow({ where: { id: ctx.flowId }, select: { currentStages: { select: { id: true, name: true } } } });
    for (const s of flow.currentStages) {
      if (s.id === ctx.currentStage.id || !affected.includes(s.id)) continue;
      await closeStageTracking(tx, {
        ticketId: ctx.ticketId, stageId: s.id, performedById: ctx.actorId, remarks: `Sent back to "${target.name}" from another branch`,
      });
      others.push(s);
    }
  }

  // The target may be one of the stages just closed, so connect after disconnect.
  await openStageTracking(tx, ctx.ticketId, target, actor);
  await advanceFlow(tx, ctx.flowId, {
    disconnectStageIds: [ctx.currentStage.id, ...others.map((o) => o.id)].filter((id) => id !== target.id),
    connectStageIds: [target.id],
  });
  await emitAuditEvent(
    tx,
    { ticketId: ctx.ticketId, flowId: ctx.flowId },
    'STAGE_RETURNED',
    { fromStageId: ctx.currentStage.id, fromStage: ctx.currentStage.name, toStageId: target.id, toStage: target.name, remarks: ctx.remarks ?? null },
    actor,
  );

  return {
    status: 'returned',
    ticketId: ctx.ticketId,
    flowId: ctx.flowId,
    exitedStages: [{ id: ctx.currentStage.id, name: ctx.currentStage.name }, ...others],
    enteredStages: [{ id: target.id, name: target.name }],
    isCompleted: false,
  };
};

// ─── send back ──────────────────────────────────────────────────────────────

/**
 * Can this person send the record back from this stage? Shared with the ticket
 * page. Where the stage names approvers it is theirs to decide; where it does
 * not, whoever may perform its decision (Approve, Close…) may also send back.
 */
export const maySendBack = (f: {
  hasApprovers: boolean;
  mayDecideHere: boolean;
  actions: { name: string; behavior: string; mayPerform: boolean }[];
}): boolean =>
  f.mayDecideHere ||
  f.actions.some((a) => a.mayPerform && (a.behavior === 'RETURN' || (!f.hasApprovers && isApprovalAction({ name: a.name, hasApprovalPolicy: false }))));

/**
 * The third answer to "approve or reject?": correct this and come back. Open to
 * whoever may decide on the stage, without the workflow having to define a
 * return action. Signed like the other two decisions.
 */
export const sendBack = async (
  ticketId: string,
  input: { returnToStageId: string; reason: string; credential?: string; stageId?: string },
  actor: ActorContext,
): Promise<PerformActionResult> => {
  const result = await prisma.$transaction<PerformActionResult>(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Ticket" WHERE id = ${ticketId} FOR UPDATE`;
    const ticket = await tx.ticket.findUnique({
      where: { id: ticketId },
      select: {
        id: true, isDeleted: true, isOnHold: true, createdById: true,
        flows: { select: { id: true, isCompleted: true, currentStages: { select: graphStageSelect } } },
      },
    });
    if (!ticket || ticket.isDeleted) throw NotFound('Ticket not found');
    if (ticket.isOnHold) throw Conflict('Ticket is on hold; resume before sending it back');
    const flow = ticket.flows[0];
    if (!flow || flow.isCompleted) throw Conflict('Ticket flow is already completed');

    const candidates = input.stageId ? flow.currentStages.filter((s) => s.id === input.stageId) : flow.currentStages;
    let from: GraphStage | null = null;
    for (const stage of candidates) {
      if (await maySendBackFrom(tx, ticket.id, stage.id, ticket.createdById, actor.id)) { from = stage; break; }
    }
    if (!from) throw Forbidden('Only the people who decide on this stage can send the record back');

    const reason = input.reason.trim();
    const meaning = signatureMeaning('Send back', from.name);
    const signer = esignOnApproval()
      ? await verifySigner({ credential: input.credential, reason, entityType: 'Ticket', entityId: ticket.id, meaning }, actor.id)
      : null;
    const moved = await returnAction(tx, {
      flowId: flow.id, ticketId: ticket.id, actorId: actor.id, actionId: null, currentStage: from, returnToStageId: input.returnToStageId, remarks: reason,
    }, actor);
    if (signer) await commitSignature({ entityType: 'Ticket', entityId: ticket.id, meaning, reason }, signer, { tx });
    return moved;
  }, TX_OPTIONS);

  await afterMove(result, actor);
  return result;
};

const maySendBackFrom = async (tx: Tx, ticketId: string, stageId: string, creatorId: string | null, actorId: string): Promise<boolean> => {
  const [policies, voter, actions] = await Promise.all([
    approvalLayer.activePoliciesFor(tx, [stageId]),
    approvalLayer.loadVoter(tx, actorId),
    tx.workflowStageAction.findMany({
      where: { workflowStageId: stageId, isDeleted: false },
      select: { id: true, workflowAction: { select: { name: true, behavior: true } }, allowedRoles: { select: { id: true } }, allowedUsers: { select: { id: true } } },
    }),
  ]);
  const dir = await approvalLayer.loadDirectory(tx, policies);
  const open = await tx.approvalInstance.findMany({
    where: { ticketId, status: 'PENDING', policyId: { in: policies.map((p) => p.id) } },
    select: { policyId: true, records: { select: { approverId: true, decision: true, sequenceOrder: true } } },
  });
  const mayDecideHere = policies.some((p) => {
    const records = open.find((o) => o.policyId === p.id)?.records ?? [];
    return approvalLayer.eligibility(p, approvalLayer.evaluateApproval(p, records, dir, creatorId), records, voter, creatorId).ok;
  });
  const withPolicy = new Set(policies.map((p) => p.actionId));
  return maySendBack({
    hasApprovers: policies.length > 0,
    mayDecideHere,
    actions: actions
      .filter((a) => !withPolicy.has(a.id))
      .map((a) => ({
        name: a.workflowAction.name, behavior: a.workflowAction.behavior,
        mayPerform: (a.allowedRoles.length === 0 && a.allowedUsers.length === 0)
          || a.allowedUsers.some((u) => u.id === actorId) || a.allowedRoles.some((r) => r.id === voter.roleId),
      })),
  });
};

// ─── hold / resume ──────────────────────────────────────────────────────────

const putOnHold = async (tx: Tx, ticketId: string, reason: string | null, actor: ActorContext): Promise<void> => {
  await tx.ticket.update({ where: { id: ticketId }, data: { isOnHold: true, holdReason: reason, heldAt: new Date(), heldById: actor.id } });
  await setHoldOnActiveTracking(tx, ticketId, true, reason);
  // Pause the stage's timer, where its policy says so.
  await onTicketHeld(tx, ticketId, actor);
  await emitAuditEvent(tx, { ticketId }, 'TICKET_HELD', { reason }, actor);
};

const takeOffHold = async (tx: Tx, ticketId: string, actor: ActorContext): Promise<void> => {
  await tx.ticket.update({ where: { id: ticketId }, data: { isOnHold: false, holdReason: null, heldAt: null, heldById: null } });
  await setHoldOnActiveTracking(tx, ticketId, false);
  await onTicketResumed(tx, ticketId, actor);
  await emitAuditEvent(tx, { ticketId }, 'TICKET_RESUMED', {}, actor);
};

/** Load and lock a ticket whose hold state is about to change. */
const lockForHold = async (tx: Tx, ticketId: string) => {
  await tx.$queryRaw`SELECT id FROM "Ticket" WHERE id = ${ticketId} FOR UPDATE`;
  const ticket = await tx.ticket.findUnique({ where: { id: ticketId }, select: { isDeleted: true, isOnHold: true, flows: { select: { isCompleted: true } } } });
  if (!ticket) throw NotFound('Ticket not found');
  if (ticket.isDeleted) throw BadRequest('Ticket is deleted');
  return ticket;
};

export const holdTicket = async (ticketId: string, reason: string, actor: ActorContext): Promise<void> => {
  await prisma.$transaction(async (tx) => {
    const ticket = await lockForHold(tx, ticketId);
    if (ticket.isOnHold) throw Conflict('Ticket is already on hold');
    if (ticket.flows.length > 0 && ticket.flows.every((f) => f.isCompleted)) throw Conflict('A closed ticket cannot be put on hold');
    await putOnHold(tx, ticketId, reason, actor);
  }, TX_OPTIONS);
};

export const resumeTicket = async (ticketId: string, actor: ActorContext): Promise<void> => {
  await prisma.$transaction(async (tx) => {
    const ticket = await lockForHold(tx, ticketId);
    if (!ticket.isOnHold) throw Conflict('Ticket is not on hold');
    await takeOffHold(tx, ticketId, actor);
  }, TX_OPTIONS);
};
