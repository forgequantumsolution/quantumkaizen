import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, Conflict, HttpError, NotFound } from '../../lib/httpError';
import type { TicketTypeScope, SiteScope } from '../../middleware/permissions';
import { resolveSiteScope } from '../../middleware/permissions';
import { env } from '../../config/env';
import { recordAudit } from '../../lib/audit';
import { mailEnabled } from '../../lib/mailer';
import { isApprovalAction } from './engine/esign.policy';
import { findWorkflowIssues, type WorkflowIssue } from './workflow.validator';
import { applyWorkflowSettings, buildWorkflowGraph } from './workflow.builder';
import { cloneIntoNewVersion } from './workflow.versioning';
import { SaveWorkflowBodySchema } from './workflow.schema';
import type {
  CreateWorkflowShellInput,
  ListWorkflowsQuery,
  SaveWorkflowBody,
  WorkflowNode,
} from './workflow.schema';

export class WorkflowValidationError extends Error {
  readonly errors: string[];
  constructor(public issues: WorkflowIssue[]) {
    super('Workflow validation failed');
    this.errors = issues.map((i) => i.message);
    this.name = 'WorkflowValidationError';
  }
}

const workflowSummarySelect = {
  id: true,
  name: true,
  status: true,
  workflowStatus: true,
  version: true,
  isDeleted: true,
  createdAt: true,
  updatedAt: true,
  type: { select: { id: true, name: true } },
  site: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, name: true, email: true } },
  _count: { select: { stages: true, transitions: true } },
} satisfies Prisma.WorkflowSelect;

const workflowDetailSelect = {
  id: true,
  name: true,
  status: true,
  workflowStatus: true,
  maxExecutionsPerDay: true,
  timeoutSeconds: true,
  totalExecutions: true,
  successfulExecutions: true,
  failedExecutions: true,
  lastExecutedAt: true,
  isDeleted: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
  type: { select: { id: true, name: true } },
  site: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, name: true, email: true } },
  stages: {
    where: { isDeleted: false },
    select: {
      id: true,
      name: true,
      canonicalId: true,
      isInitialStage: true,
      stageType: true,
      splitType: true,
      joinType: true,
      joinPointId: true,
      sendEmail: true,
      additionalData: true,
      actions: {
        where: { isDeleted: false },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          isPrimary: true,
          criteriaId: true,
          workflowAction: { select: { id: true, name: true, behavior: true } },
          allowedRoles: { select: { id: true, name: true } },
          allowedUsers: { select: { id: true, name: true, email: true } },
          // Phase 3.5+ — approval policies on this action
          approvalPolicies: {
            where: { isDeleted: false },
            select: {
              id: true,
              mode: true,
              requiredCount: true,
              strictRoleMatch: true,
              allowSelfApproval: true,
              requireUniqueApprovers: true,
              approvalSequence: true,
              approvalSlaHours: true,
              isActive: true,
              approverRoles: { select: { id: true } },
              approverUsers: { select: { id: true } },
            },
          },
        },
      },
      // Phase 3.5+ — embedded policies on this stage
      slaPolicy: {
        where: { isDeleted: false },
        select: {
          id: true,
          duration: true,
          calendarId: true,
          escalationWorkflowId: true,
          pauseOnHold: true,
          pauseOnExtensionPending: true,
          thresholds: {
            orderBy: { percentage: 'asc' },
            select: {
              id: true,
              name: true,
              percentage: true,
              targetSlaStage: { select: { id: true, canonicalId: true } },
            },
          },
        },
      },
      formBindings: {
        where: { isDeleted: false, isActive: true },
        orderBy: { position: 'asc' },
        select: {
          id: true,
          formId: true,
          isRestricted: true,
          isRequired: true,
          position: true,
          // Hydrate the form's display name + version so the builder
          // inspector can render "{title} (v{n})" without a separate
          // round-trip. Form is a Restrict FK so this row always exists.
          form: { select: { title: true, version: true } },
          // Per-form access control — round-trip so editing + re-publishing
          // preserves the audience instead of wiping it.
          fillMode: true,
          allowedFillRoles: { select: { id: true, name: true } },
          allowedFillUsers: { select: { id: true, name: true } },
          allowedViewRoles: { select: { id: true, name: true } },
          allowedViewUsers: { select: { id: true, name: true } },
        },
      },
      // Phase 6 — child-workflow triggers on this stage (round-trip so editing
      // + re-publishing preserves them). Child workflow name hydrated for the
      // inspector chip.
      childTriggers: {
        orderBy: { order: 'asc' },
        select: {
          id: true,
          childWorkflowId: true,
          triggerMode: true,
          isBlocking: true,
          allowMultiple: true,
          order: true,
          childWorkflow: { select: { name: true } },
        },
      },
    },
  },
  transitions: {
    where: { isDeleted: false },
    select: {
      id: true,
      sourcePort: true,
      targetPort: true,
      branchName: true,
      condition: true,
      branchOrder: true,
      fromStage: { select: { id: true, canonicalId: true } },
      toStage: { select: { id: true, canonicalId: true } },
    },
  },
} satisfies Prisma.WorkflowSelect;

type WorkflowDetail = Prisma.WorkflowGetPayload<{ select: typeof workflowDetailSelect }>;

const toFlowJson = (wf: WorkflowDetail) => {
  const stageById = new Map(wf.stages.map((s) => [s.id, s]));
  const nodes = wf.stages.map((stage) => {
    const primaryActions = stage.actions.filter((a) => a.isPrimary);
    const secondaryActions = stage.actions.filter((a) => !a.isPrimary);

    // Phase 3.5+ — derive `approvalPolicies` array keyed by (actionType, idx)
    // so the canvas inspector can render policies against the right action.
    const embeddedApprovalPolicies: Array<{
      actionType: 'primary' | 'secondary';
      actionIndex: number;
      mode: string;
      requiredCount: number;
      strictRoleMatch: boolean;
      allowSelfApproval: boolean;
      requireUniqueApprovers: boolean;
      approverRoleIds: string[];
      approverUserIds: string[];
      approvalSlaHours: number | null;
      isActive: boolean;
      approvalSequence: unknown;
    }> = [];
    primaryActions.forEach((a, idx) => {
      for (const p of a.approvalPolicies) {
        embeddedApprovalPolicies.push({
          actionType: 'primary',
          actionIndex: idx,
          mode: p.mode,
          requiredCount: p.requiredCount,
          strictRoleMatch: p.strictRoleMatch,
          allowSelfApproval: p.allowSelfApproval,
          requireUniqueApprovers: p.requireUniqueApprovers,
          approverRoleIds: p.approverRoles.map((r) => r.id),
          approverUserIds: p.approverUsers.map((u) => u.id),
          approvalSlaHours: p.approvalSlaHours,
          isActive: p.isActive,
          approvalSequence: p.approvalSequence,
        });
      }
    });
    secondaryActions.forEach((a, idx) => {
      for (const p of a.approvalPolicies) {
        embeddedApprovalPolicies.push({
          actionType: 'secondary',
          actionIndex: idx,
          mode: p.mode,
          requiredCount: p.requiredCount,
          strictRoleMatch: p.strictRoleMatch,
          allowSelfApproval: p.allowSelfApproval,
          requireUniqueApprovers: p.requireUniqueApprovers,
          approverRoleIds: p.approverRoles.map((r) => r.id),
          approverUserIds: p.approverUsers.map((u) => u.id),
          approvalSlaHours: p.approvalSlaHours,
          isActive: p.isActive,
          approvalSequence: p.approvalSequence,
        });
      }
    });

    return {
    id: stage.canonicalId || stage.id,
    type: stage.stageType.toLowerCase(),
    data: {
      label: stage.name,
      nodeType: stage.stageType.toLowerCase(),
      persistedStageId: stage.id,
      basic_details: {
        is_initial_stage: stage.isInitialStage,
        email_notification: stage.sendEmail,
      },
      primary_actions: primaryActions.map((a) => ({
          id: a.id,
          stage_status_id: a.workflowAction.id,
          stage_status_name: a.workflowAction.name,
          behavior: a.workflowAction.behavior,
          action_criteria_id: a.criteriaId,
          roles_id: a.allowedRoles.map((r) => r.id),
          employees_id: a.allowedUsers.map((u) => u.id),
        })),
      secondary_actions: secondaryActions.map((a) => ({
          id: a.id,
          stage_status_id: a.workflowAction.id,
          stage_status_name: a.workflowAction.name,
          behavior: a.workflowAction.behavior,
          type: 'secondary',
          action_criteria_id: a.criteriaId,
          roles_id: a.allowedRoles.map((r) => r.id),
          employees_id: a.allowedUsers.map((u) => u.id),
        })),
      // Phase 3.5+ embedded policy intent — round-trips so the canvas can
      // edit attached policies without an extra API call.
      formBindings: stage.formBindings.map((fb) => ({
        formId: fb.formId,
        isRequired: fb.isRequired,
        isRestricted: fb.isRestricted,
        position: fb.position,
        formTitle: fb.form.title,
        formVersion: fb.form.version,
        // Per-form access control — ids drive editing, labels drive display.
        fillMode: fb.fillMode,
        fillRoleIds: fb.allowedFillRoles.map((r) => r.id),
        fillUserIds: fb.allowedFillUsers.map((u) => u.id),
        viewRoleIds: fb.allowedViewRoles.map((r) => r.id),
        viewUserIds: fb.allowedViewUsers.map((u) => u.id),
        fillRoleLabels: fb.allowedFillRoles.map((r) => ({ id: r.id, name: r.name })),
        fillUserLabels: fb.allowedFillUsers.map((u) => ({ id: u.id, name: u.name })),
        viewRoleLabels: fb.allowedViewRoles.map((r) => ({ id: r.id, name: r.name })),
        viewUserLabels: fb.allowedViewUsers.map((u) => ({ id: u.id, name: u.name })),
      })),
      sla: stage.slaPolicy
        ? {
            duration: stage.slaPolicy.duration,
            calendarId: stage.slaPolicy.calendarId,
            escalationWorkflowId: stage.slaPolicy.escalationWorkflowId,
            pauseOnHold: stage.slaPolicy.pauseOnHold,
            pauseOnExtensionPending: stage.slaPolicy.pauseOnExtensionPending,
            thresholds: stage.slaPolicy.thresholds.map((t) => ({
              name: t.name,
              percentage: t.percentage,
              targetStageCanonicalId: t.targetSlaStage?.canonicalId ?? null,
            })),
          }
        : null,
      approvalPolicies: embeddedApprovalPolicies,
      // Phase 6 — child-workflow triggers round-trip. `childWorkflowName` drives
      // the inspector chip; only the id is re-materialised on save.
      childTriggers: stage.childTriggers.map((ct) => ({
        childWorkflowId: ct.childWorkflowId,
        childWorkflowName: ct.childWorkflow.name,
        triggerMode: ct.triggerMode,
        isBlocking: ct.isBlocking,
        allowMultiple: ct.allowMultiple,
        order: ct.order,
      })),
      parallelConfig:
        stage.stageType !== 'STAGE' && stage.stageType !== 'AUDIT_FORMS'
          ? {
              branchCount: wf.transitions.filter((t) => (stage.stageType === 'JOIN' ? t.toStage : t.fromStage).id === stage.id).length,
              splitType: stage.splitType ?? undefined,
              joinType: stage.joinType ?? undefined,
              joinStageId: (stage.joinPointId && stageById.get(stage.joinPointId)?.canonicalId) || undefined,
            }
          : undefined,
      additional_data: stage.additionalData,
    },
    };
  });

  const edges = wf.transitions.map((t) => ({
    id: t.id,
    source: t.fromStage.canonicalId || t.fromStage.id,
    target: t.toStage.canonicalId || t.toStage.id,
    sourceHandle: t.sourcePort,
    targetHandle: t.targetPort,
    label: t.branchName ?? undefined,
    branchInfo: {
      branchName: t.branchName ?? undefined,
      condition: t.condition ?? undefined,
      order: t.branchOrder,
    },
  }));

  return { nodes, edges };
};

export const list = async (
  query: ListWorkflowsQuery,
  scope: TicketTypeScope = { all: false, typeIds: [] },
  userId: string | null = null,
  siteScope: SiteScope = { all: true, siteIds: [] },
) => {
  const where: Prisma.WorkflowWhereInput = {};
  if (query.includeDeleted !== 'true') where.isDeleted = false;
  // Versioning: by default we only show the head of each lineage so the list
  // doesn't grow by N every time someone re-saves. Pass `includeAllVersions`
  // to see the full history.
  if (query.includeAllVersions !== 'true') where.isLatestVersion = true;
  if (query.status) where.workflowStatus = query.status;
  if (query.search) {
    where.name = { contains: query.search, mode: 'insensitive' };
  }

  const and: Prisma.WorkflowWhereInput[] = [];

  // Per-type scoping (docs/access-control-data-scoping-plan.md, Phase 1): restrict
  // to the workflow types the caller can read (SUPER_ADMIN holds every
  // `wf_type.*.read` key, so its scope covers all types). A caller-chosen `typeId`
  // may only NARROW within that scope, never widen it. Typeless workflows have no
  // per-type key that governs them — they surface only to their own author (an
  // in-progress draft before a type is assigned), never to other users.
  if (query.typeId) {
    if (!scope.typeIds.includes(query.typeId)) {
      return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
    }
    and.push({ typeId: query.typeId });
  } else {
    const typeOr: Prisma.WorkflowWhereInput[] = [{ typeId: { in: scope.typeIds } }];
    if (userId) typeOr.push({ typeId: null, createdById: userId });
    and.push({ OR: typeOr });
  }

  // Per-site scoping (docs/workflow-site-ownership-plan.md): a caller sees GLOBAL
  // workflows (siteId null) plus those owned by a site they may see. `site.view_all`
  // (Super Admin) skips the constraint entirely.
  if (!siteScope.all) {
    and.push({ OR: [{ siteId: null }, { siteId: { in: siteScope.siteIds } }] });
  }

  if (and.length > 0) where.AND = and;

  const [items, total] = await Promise.all([
    prisma.workflow.findMany({
      where,
      select: workflowSummarySelect,
      orderBy: [{ updatedAt: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.workflow.count({ where }),
  ]);

  return {
    items: items.map((w) => ({
      id: w.id,
      name: w.name,
      status: w.status,
      workflowStatus: w.workflowStatus,
      version: w.version,
      type: w.type,
      site: w.site,
      stageCount: w._count.stages,
      transitionCount: w._count.transitions,
      createdAt: w.createdAt.toISOString(),
      updatedAt: w.updatedAt.toISOString(),
      createdBy: w.createdBy,
    })),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
};

/** The working steps in the order a ticket meets them (routing nodes left out). */
export const stepsInOrder = <S extends { id: string; stageType: string; isInitialStage: boolean }>(
  stages: S[],
  transitions: { fromStageId: string; toStageId: string }[],
): S[] => {
  const byId = new Map(stages.map((s) => [s.id, s]));
  const queue = stages.filter((s) => s.isInitialStage).map((s) => s.id);
  const seen = new Set(queue);
  const steps: S[] = [];
  while (queue.length > 0) {
    const s = byId.get(queue.shift()!);
    if (!s) continue;
    if (!['FORK', 'JOIN', 'DECISION'].includes(s.stageType)) steps.push(s);
    for (const t of transitions) {
      if (t.fromStageId === s.id && !seen.has(t.toStageId)) { seen.add(t.toStageId); queue.push(t.toStageId); }
    }
  }
  return steps;
};

/**
 * Lightweight picker directory of ACTIVE, latest-version workflows. Readable by
 * any authenticated user (see workflow.routes) — used by operational forms that
 * only need to choose a workflow, not inspect its definition.
 *
 * Per-type scoping (docs/access-control-data-scoping-plan.md, Phase 1): the picker
 * only lists workflows whose type the caller can read. An optional `typeId`
 * narrows to one type (e.g. the ticket drawer scoped to a module) but only if it
 * is inside the caller's readable scope — a type outside scope yields nothing (the
 * picker can't be used to widen access). Typeless workflows are excluded entirely:
 * no per-type key can grant a ticket on them, so they'd be unraisable anyway.
 *
 * Per-site scoping (docs/workflow-site-ownership-plan.md): also restricts to GLOBAL
 * workflows (siteId null) + those owned by a site the caller may see; `site.view_all`
 * skips the site constraint.
 */
export const directory = async (
  typeId: string | undefined,
  scope: TicketTypeScope = { all: false, typeIds: [] },
  siteScope: SiteScope = { all: true, siteIds: [] },
) => {
  if (typeId && !scope.typeIds.includes(typeId)) return { items: [] };
  const where: Prisma.WorkflowWhereInput = {
    isDeleted: false,
    isLatestVersion: true,
    workflowStatus: 'ACTIVE',
    typeId: typeId ? typeId : { in: scope.typeIds },
  };
  if (!siteScope.all) {
    where.OR = [{ siteId: null }, { siteId: { in: siteScope.siteIds } }];
  }
  const items = await prisma.workflow.findMany({
    where,
    select: {
      id: true,
      name: true,
      version: true,
      workflowStatus: true,
      type: { select: { id: true, name: true } },
      site: { select: { id: true, code: true, name: true } },
      stages: { where: { isDeleted: false }, select: { id: true, name: true, stageType: true, isInitialStage: true } },
      transitions: { where: { isDeleted: false }, orderBy: { branchOrder: 'asc' }, select: { fromStageId: true, toStageId: true } },
    },
    orderBy: [{ name: 'asc' }],
  });
  return { items: items.map(({ stages, transitions, ...w }) => ({ ...w, steps: stepsInOrder(stages, transitions).map((s) => s.name) })) };
};

export const getById = async (id: string) => {
  const wf = await prisma.workflow.findUnique({
    where: { id },
    select: workflowDetailSelect,
  });
  if (!wf) throw NotFound(`Workflow ${id} not found`);

  return {
    workflow: {
      id: wf.id,
      name: wf.name,
      status: wf.status,
      workflowStatus: wf.workflowStatus,
      type: wf.type,
      site: wf.site,
      createdBy: wf.createdBy,
      createdAt: wf.createdAt.toISOString(),
      updatedAt: wf.updatedAt.toISOString(),
      isDeleted: wf.isDeleted,
      deletedAt: wf.deletedAt ? wf.deletedAt.toISOString() : null,
      settings: {
        maxExecutionsPerDay: wf.maxExecutionsPerDay,
        timeoutSeconds: wf.timeoutSeconds,
      },
      executions: {
        total: wf.totalExecutions,
        successful: wf.successfulExecutions,
        failed: wf.failedExecutions,
        lastAt: wf.lastExecutedAt ? wf.lastExecutedAt.toISOString() : null,
      },
    },
    flow_json: toFlowJson(wf),
    meta: { warnings: [] as string[] },
  };
};

export const createShell = async (
  input: CreateWorkflowShellInput,
  createdById: string | null
) => {
  if (input.typeId) {
    const type = await prisma.workflowType.findUnique({
      where: { id: input.typeId },
      select: { id: true, isDeleted: true },
    });
    if (!type || type.isDeleted) throw NotFound('Workflow type not found');
  }

  // Site ownership (docs/workflow-site-ownership-plan.md):
  //  - Super Admin / `site.view_all` → honour the requested site: null = GLOBAL
  //    (visible everywhere), or a specific real site to build on its behalf.
  //  - Everyone else → the workflow belongs to the creator's OWN site; any client
  //    `siteId` is ignored (a scoped user can't create for another site).
  const siteScope = createdById
    ? await resolveSiteScope(createdById)
    : { all: false, siteIds: [] as string[] };
  let siteId: string | null;
  if (siteScope.all) {
    if (input.siteId) {
      const site = await prisma.site.findUnique({ where: { id: input.siteId }, select: { id: true } });
      if (!site) throw NotFound('Site not found');
      siteId = input.siteId;
    } else {
      siteId = null; // global
    }
  } else {
    siteId = siteScope.siteIds[0] ?? null; // own site (null only if user is siteless)
  }

  const wf = await prisma.workflow.create({
    data: {
      name: input.name,
      typeId: input.typeId ?? null,
      siteId,
      createdById,
    },
    select: workflowDetailSelect,
  });

  return {
    workflow: {
      id: wf.id,
      name: wf.name,
      status: wf.status,
      workflowStatus: wf.workflowStatus,
      type: wf.type,
      site: wf.site,
      createdAt: wf.createdAt.toISOString(),
    },
  };
};

/** Marks the audit entry that says who published a version, and why. */
const PUBLISH_FIELD = 'workflowPublish';

/** Worth knowing, but no reason to refuse. */
const publishWarnings = (nodes: WorkflowNode[]): string[] => {
  const out: string[] = [];
  const names = (list: string[]) => list.map((n) => `'${n}'`).join(', ');
  const isStage = (n: WorkflowNode) => !['fork', 'join', 'decision'].includes(n.type ?? n.data.nodeType ?? 'stage');
  const stuck = nodes.filter((n) => isStage(n) && (n.data.primary_actions ?? []).length + (n.data.secondary_actions ?? []).length === 0);
  if (stuck.length > 0) out.push(`No actions on ${names(stuck.map((n) => n.data.label))}: a record that gets there cannot be moved on or closed`);

  const open: string[] = [];
  for (const n of nodes) {
    (['primary', 'secondary'] as const).forEach((kind) => {
      (n.data[`${kind}_actions`] ?? []).forEach((a, i) => {
        const name = (a as { stage_status_name?: unknown }).stage_status_name;
        const limited = (a.roles_id?.length ?? 0) + (a.employees_id?.length ?? 0) > 0;
        const approved = (n.data.approvalPolicies ?? []).some((p) => p.actionType === kind && p.actionIndex === i && p.isActive !== false);
        if (typeof name === 'string' && !limited && !approved && isApprovalAction({ name, hasApprovalPolicy: false })) open.push(`${name} (${n.data.label})`);
      });
    });
  }
  if (open.length > 0) out.push(`Anyone who can work on these records can do this: ${open.join(', ')}`);
  if (!mailEnabled() && nodes.some((n) => n.data.basic_details?.email_notification === true)) {
    out.push('E-mail is not set up on this server, so stages with e-mail switched on send in-app notifications only');
  }
  return out;
};

export const save = async (
  id: string,
  body: SaveWorkflowBody,
  userId: string | null
) => {
  // With publish review on, what is published is the reviewed draft as it was
  // submitted, never what the publisher's browser happens to send.
  const reviewed = env.WORKFLOW_PUBLISH_REVIEW === 'true' ? await loadReviewed(id, userId) : null;
  const flowJson = reviewed?.flowJson ?? body.flow_json;
  const changeReason = (reviewed?.reason ?? body.change_reason ?? '').trim();
  body = { ...body, flow_json: flowJson };

  // Step 1 — structural validation (outside the transaction)
  const issues = findWorkflowIssues(flowJson.nodes, flowJson.edges);
  if (issues.length > 0) throw new WorkflowValidationError(issues);
  const notes = publishWarnings(flowJson.nodes);

  const recordPublish = (tx: Prisma.TransactionClient, workflowId: string) =>
    recordAudit(
      {
        entityType: 'Workflow', entityId: workflowId, action: 'UPDATE', module: 'WORKFLOW', criticality: 'CRITICAL',
        field: PUBLISH_FIELD, newValue: 'PUBLISHED', reason: changeReason || null,
        diff: { previousVersionId: workflowId === id ? null : id, submittedForReviewBy: reviewed?.requestedById ?? null } as Prisma.InputJsonValue,
      },
      { tx, userId: userId ?? undefined },
    );

  // Step 2 — transaction
  return prisma.$transaction(
    async (tx) => {
      const existing = await tx.workflow.findUnique({
        where: { id },
        select: {
          id: true,
          isDeleted: true,
          isLatestVersion: true,
          _count: { select: { stages: true } },
        },
      });
      if (!existing) throw NotFound(`Workflow ${id} not found`);
      if (existing.isDeleted) throw BadRequest('Cannot save a deleted workflow');
      if (!existing.isLatestVersion)
        throw BadRequest(
          'Cannot edit an older workflow version. Open the latest version of this workflow.',
        );

      // Versioning policy: first save (the workflow is still an empty shell —
      // no stages yet) updates this row in place. Any subsequent save (the
      // workflow has stages) creates a new version row and pins the old one
      // as `isLatestVersion = false`. Live tickets reference the old stages
      // via FK, so we must NOT delete the old row's stage graph.
      if (existing._count.stages === 0) {
        await applyWorkflowSettings(tx, id, body.workflow_settings);
        const { warnings: graphWarnings } = await buildWorkflowGraph(
          tx,
          id,
          body.flow_json.nodes,
          body.flow_json.edges,
        );

        await recordPublish(tx, id);
        await tx.temporaryWorkflow.deleteMany({ where: { workflowId: id } });

        const warnings = [...notes, ...graphWarnings];
        if ((body.workflow_roles ?? []).length > 0) {
          warnings.push('Participant roles deferred to compliance phase');
        }

        return {
          status: true,
          msg: 'Workflow saved',
          workflow: { id },
          meta: { warnings, versionBumped: false },
        };
      }

      if (changeReason.length < 5) {
        throw BadRequest('Say in a few words why the workflow is changed', { code: 'CHANGE_REASON_REQUIRED' });
      }
      const { newWorkflowId, warnings } = await cloneIntoNewVersion(
        tx,
        id,
        body,
        userId,
      );

      await recordPublish(tx, newWorkflowId);
      await tx.temporaryWorkflow.deleteMany({ where: { workflowId: id } });

      return {
        status: true,
        msg: 'Workflow saved as new version',
        workflow: { id: newWorkflowId, previousVersionId: id },
        meta: { warnings: [...notes, ...warnings], versionBumped: true },
      };
    },
    { timeout: 30_000, maxWait: 5_000 }
  );
};

/**
 * Status-only update — flips `Workflow.workflowStatus` without re-running the
 * builder. `save()` rebuilds the entire stage graph from `flow_json` (and
 * cascades approval/SLA/form policies), so we explicitly avoid that path for
 * a pure status change like "Activate".
 *
 * A workflow with zero stages can be saved but cannot be ACTIVE — guard that.
 */
export const setStatus = async (
  id: string,
  status: 'ACTIVE' | 'INACTIVE' | 'DRAFT' | 'DRAFT_UPDATE',
) => {
  const wf = await prisma.workflow.findUnique({
    where: { id },
    select: {
      id: true,
      isDeleted: true,
      workflowStatus: true,
      _count: { select: { stages: true } },
    },
  });
  if (!wf) throw NotFound(`Workflow ${id} not found`);
  if (wf.isDeleted) throw BadRequest('Cannot change status of a deleted workflow');
  if (status === 'ACTIVE' && wf._count.stages === 0) {
    throw BadRequest('Cannot activate a workflow with no stages');
  }

  return prisma.workflow.update({
    where: { id },
    data: { workflowStatus: status },
    select: { id: true, workflowStatus: true },
  });
};

export const softDelete = async (id: string, userId: string | null) => {
  const wf = await prisma.workflow.findUnique({
    where: { id },
    select: { id: true, isDeleted: true },
  });
  if (!wf) throw NotFound(`Workflow ${id} not found`);
  if (wf.isDeleted) throw BadRequest('Workflow already deleted');

  await prisma.workflow.update({
    where: { id },
    data: {
      isDeleted: true,
      deletedAt: new Date(),
      deletedById: userId,
    },
  });
};

// ─── TemporaryWorkflow autosave ───────────────────────────────────────────────

export const upsertDraft = async (workflowId: string, flowJson: unknown) => {
  const wf = await prisma.workflow.findUnique({
    where: { id: workflowId },
    select: { id: true, isDeleted: true },
  });
  if (!wf) throw NotFound(`Workflow ${workflowId} not found`);
  if (wf.isDeleted) throw BadRequest('Cannot draft a deleted workflow');

  const jsonValue =
    flowJson === undefined || flowJson === null
      ? Prisma.JsonNull
      : (flowJson as Prisma.InputJsonValue);

  await prisma.temporaryWorkflow.upsert({
    where: { workflowId },
    update: { flowJson: jsonValue },
    create: { workflowId, flowJson: jsonValue },
  });
  return { status: true, msg: 'Draft saved' };
};

interface DraftReview { requestedById: string; requestedAt: string; reason: string }
/** The review request is kept inside the draft, so any later change to the draft withdraws it. */
const REVIEW_KEY = '_review';

const splitDraft = (json: Prisma.JsonValue | null | undefined): { flowJson: Record<string, unknown> | null; review: DraftReview | null } => {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { flowJson: null, review: null };
  const { [REVIEW_KEY]: review, ...flowJson } = json as Record<string, unknown>;
  return { flowJson, review: (review as DraftReview | undefined) ?? null };
};

export const getDraft = async (workflowId: string) => {
  const wf = await prisma.workflow.findUnique({
    where: { id: workflowId },
    select: { id: true },
  });
  if (!wf) throw NotFound(`Workflow ${workflowId} not found`);

  const draft = await prisma.temporaryWorkflow.findUnique({ where: { workflowId } });
  const { flowJson, review } = splitDraft(draft?.flowJson);
  const requestedBy = review ? await prisma.user.findUnique({ where: { id: review.requestedById }, select: { name: true } }) : null;
  return {
    flow_json: flowJson,
    updatedAt: draft?.updatedAt.toISOString() ?? null,
    review: review ? { ...review, requestedByName: requestedBy?.name ?? 'Unknown user' } : null,
  };
};

const parseFlow = (json: unknown): SaveWorkflowBody['flow_json'] => {
  const parsed = SaveWorkflowBodySchema.shape.flow_json.safeParse(json);
  if (!parsed.success) throw BadRequest('The draft is not complete yet', { issues: parsed.error.issues.slice(0, 20) });
  return parsed.data;
};

/** Ask a second person to check the draft and publish it. The draft must already be publishable. */
export const submitDraft = async (workflowId: string, reason: string, userId: string) => {
  const draft = await prisma.temporaryWorkflow.findUnique({ where: { workflowId } });
  const { flowJson } = splitDraft(draft?.flowJson);
  if (!flowJson) throw BadRequest('There are no unpublished changes to submit');
  const flow = parseFlow(flowJson);
  const issues = findWorkflowIssues(flow.nodes, flow.edges);
  if (issues.length > 0) throw new WorkflowValidationError(issues);

  const review: DraftReview = { requestedById: userId, requestedAt: new Date().toISOString(), reason };
  await prisma.$transaction(async (tx) => {
    await tx.temporaryWorkflow.update({ where: { workflowId }, data: { flowJson: { ...flowJson, [REVIEW_KEY]: review } as unknown as Prisma.InputJsonValue } });
    await recordAudit(
      { entityType: 'Workflow', entityId: workflowId, action: 'UPDATE', module: 'WORKFLOW', field: PUBLISH_FIELD, newValue: 'SUBMITTED_FOR_REVIEW', reason },
      { tx, userId },
    );
  });
  return getDraft(workflowId);
};

const loadReviewed = async (workflowId: string, userId: string | null) => {
  const draft = await prisma.temporaryWorkflow.findUnique({ where: { workflowId } });
  const { flowJson, review } = splitDraft(draft?.flowJson);
  if (!flowJson || !review) throw new HttpError(403, 'Submit the changes for review first; a second person then publishes them.', { code: 'REVIEW_REQUIRED' });
  if (review.requestedById === userId) throw new HttpError(403, 'You submitted these changes, so a second person has to publish them.', { code: 'SECOND_PERSON_REQUIRED' });
  return { flowJson: parseFlow(flowJson), reason: review.reason, requestedById: review.requestedById };
};

/**
 * Drop the TemporaryWorkflow row for this workflow. Used after a successful
 * Publish so the builder stops preferring the stale draft over the
 * just-rebuilt graph. Idempotent — no-ops when no draft exists.
 */
export const deleteDraft = async (workflowId: string) => {
  await prisma.temporaryWorkflow.deleteMany({ where: { workflowId } });
};


// ─── Name, copies, versions, insights ─────────────────────────────────────────

export const capabilities = () => ({ email: mailEnabled(), publishReview: env.WORKFLOW_PUBLISH_REVIEW === 'true' });

/** Every version of the workflow that `id` is one of, newest first. */
const lineage = async (id: string) => {
  const wf = await prisma.workflow.findUnique({ where: { id }, select: { id: true, parentWorkflowId: true } });
  if (!wf) throw NotFound(`Workflow ${id} not found`);
  const rootId = wf.parentWorkflowId ?? wf.id;
  return prisma.workflow.findMany({
    where: { isDeleted: false, OR: [{ id: rootId }, { parentWorkflowId: rootId }] },
    orderBy: { version: 'desc' },
    select: {
      id: true, version: true, workflowStatus: true, isLatestVersion: true, createdAt: true, createdBy: { select: { id: true, name: true } },
      _count: { select: { flows: { where: { isCompleted: false, ticket: { isDeleted: false } } } } },
    },
  });
};

export const updateDetails = async (id: string, input: { name?: string; typeId?: string }) => {
  const wf = await prisma.workflow.findUnique({ where: { id }, select: { isDeleted: true, isLatestVersion: true, typeId: true } });
  if (!wf || wf.isDeleted) throw NotFound(`Workflow ${id} not found`);
  if (!wf.isLatestVersion) throw BadRequest('Only the latest version can be changed');
  if (input.typeId && input.typeId !== wf.typeId) {
    const type = await prisma.workflowType.findUnique({ where: { id: input.typeId }, select: { isDeleted: true } });
    if (!type || type.isDeleted) throw NotFound('Workflow type not found');
    // A record's module, and who may see it, follow from its workflow's type.
    const versions = await lineage(id);
    const used = await prisma.ticketFlow.count({ where: { workflowId: { in: versions.map((v) => v.id) } } });
    if (used > 0) throw Conflict('Records have been raised on this workflow, so its module cannot change. Make a copy instead.');
  }
  return prisma.workflow.update({
    where: { id },
    data: { ...(input.name ? { name: input.name } : {}), ...(input.typeId ? { typeId: input.typeId } : {}) },
    select: { id: true, name: true, type: { select: { id: true, name: true } } },
  });
};

/** A new workflow whose unpublished draft is a copy of this one as published (or of its draft, if never published). */
export const duplicate = async (id: string, name: string, userId: string | null) => {
  const source = await getById(id);
  if (source.workflow.isDeleted) throw NotFound(`Workflow ${id} not found`);
  const flow = source.flow_json.nodes.length > 0 ? source.flow_json : (await getDraft(id)).flow_json;
  const copy = await createShell({ name, typeId: source.workflow.type?.id ?? null, siteId: source.workflow.site?.id ?? null }, userId);
  if (flow) {
    // Ids of the original's rows mean nothing in the copy.
    const clean = JSON.parse(JSON.stringify(flow, (key, value) => (key === 'persistedStageId' ? undefined : value)));
    await upsertDraft(copy.workflow.id, clean);
  }
  return copy;
};

export const versions = async (id: string) => {
  const rows = await lineage(id);
  const reasons = await prisma.auditTrailEntry.findMany({
    where: { entityType: 'Workflow', entityId: { in: rows.map((r) => r.id) }, field: PUBLISH_FIELD, newValue: 'PUBLISHED' },
    orderBy: { seq: 'desc' }, select: { entityId: true, reason: true },
  });
  return {
    items: rows.map((r) => ({
      id: r.id, version: r.version, workflowStatus: r.workflowStatus, isLatestVersion: r.isLatestVersion,
      createdAt: r.createdAt.toISOString(), createdBy: r.createdBy,
      changeReason: reasons.find((x) => x.entityId === r.id)?.reason ?? null,
      openTickets: r._count.flows,
    })),
  };
};

/** Where records wait, over all versions: a stage keeps its identity from one version to the next. */
export const insights = async (id: string) => {
  const ids = (await lineage(id)).map((v) => v.id);
  const live = { isDeleted: false };
  const [stages, tracking, overdue] = await Promise.all([
    prisma.workflowStage.findMany({
      where: { workflowId: { in: ids }, isDeleted: false, stageType: { in: ['STAGE', 'AUDIT_FORMS'] } },
      orderBy: { workflow: { version: 'desc' } }, // the current name of a renamed stage wins
      select: {
        id: true, name: true, canonicalId: true,
        _count: { select: { currentForFlows: { where: { isCompleted: false, ticket: live } } } },
      },
    }),
    prisma.ticketStageTracking.groupBy({
      by: ['stageId'], where: { stage: { is: { workflowId: { in: ids } } }, ticket: live }, _count: { _all: true, durationSec: true }, _sum: { durationSec: true },
    }),
    prisma.slaTimer.groupBy({
      by: ['stageId'],
      where: { stage: { workflowId: { in: ids } }, ticket: live, completedAt: null, OR: [{ status: 'BREACHED' }, { status: { in: ['RUNNING', 'EXTENDED'] }, deadline: { lt: new Date() } }] },
      _count: { _all: true },
    }),
  ]);
  const byStage = new Map(tracking.map((t) => [t.stageId, t]));
  const lateBy = new Map(overdue.map((o) => [o.stageId, o._count._all]));
  const out = new Map<string, { canonicalId: string; name: string; openCount: number; overdueCount: number; visits: number; sec: number; finished: number }>();
  for (const s of stages) {
    const key = s.canonicalId || s.id;
    const row = out.get(key) ?? { canonicalId: key, name: s.name, openCount: 0, overdueCount: 0, visits: 0, sec: 0, finished: 0 };
    const t = byStage.get(s.id);
    row.openCount += s._count.currentForFlows;
    row.overdueCount += lateBy.get(s.id) ?? 0;
    row.visits += t?._count._all ?? 0;
    row.finished += t?._count.durationSec ?? 0;
    row.sec += t?._sum.durationSec ?? 0;
    out.set(key, row);
  }
  return {
    stages: [...out.values()].map(({ sec, finished, ...r }) => ({ ...r, avgHours: finished > 0 ? Math.round((sec / finished / 3600) * 10) / 10 : null })),
  };
};
