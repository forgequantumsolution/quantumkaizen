/**
 * Edits to a stage's actions. Approval policies point at an action by position
 * (type + index), so every edit here moves the policies with their action and
 * returns one complete new stage: callers apply it in a single update.
 */
import type { WorkflowStageStatus } from '@/lib/api/workflowLookups';
import type { EmbeddedApprovalPolicy, NodeAction, StageNodeData } from '../builder.types';

export type ActionKind = 'primary' | 'secondary';

export interface ActionRef {
  kind: ActionKind;
  index: number;
  action: NodeAction;
}

const listOf = (d: StageNodeData, kind: ActionKind): NodeAction[] =>
  (kind === 'primary' ? d.primary_actions : d.secondary_actions) ?? [];

export const actionRefs = (d: StageNodeData): ActionRef[] =>
  (['primary', 'secondary'] as const).flatMap((kind) =>
    listOf(d, kind).map((action, index) => ({ kind, index, action })),
  );

export const policyAt = (
  d: StageNodeData,
  kind: ActionKind,
  index: number,
): EmbeddedApprovalPolicy | undefined =>
  (d.approvalPolicies ?? []).find((p) => p.actionType === kind && p.actionIndex === index);

type Entry = { action: NodeAction; policies: EmbeddedApprovalPolicy[] };

const toEntries = (d: StageNodeData, kind: ActionKind): Entry[] =>
  listOf(d, kind).map((action, i) => ({
    action,
    policies: (d.approvalPolicies ?? []).filter((p) => p.actionType === kind && p.actionIndex === i),
  }));

const fromEntries = (d: StageNodeData, primary: Entry[], secondary: Entry[]): StageNodeData => {
  const policies = (list: Entry[], kind: ActionKind) =>
    list.flatMap((e, i) => e.policies.map((p) => ({ ...p, actionType: kind, actionIndex: i })));
  return {
    ...d,
    primary_actions: primary.map((e) => ({ ...e.action, type: 'primary' })),
    secondary_actions: secondary.map((e) => ({ ...e.action, type: 'secondary' })),
    approvalPolicies: [...policies(primary, 'primary'), ...policies(secondary, 'secondary')],
  };
};

const edit = (
  d: StageNodeData,
  fn: (lists: Record<ActionKind, Entry[]>) => void,
): StageNodeData => {
  const lists = { primary: toEntries(d, 'primary'), secondary: toEntries(d, 'secondary') };
  fn(lists);
  return fromEntries(d, lists.primary, lists.secondary);
};

export const makeAction = (s: WorkflowStageStatus): NodeAction => ({
  stage_status_id: s.id,
  stage_status_name: s.name,
  behavior: s.behavior,
  roles_id: [],
  employees_id: [],
});

/** Statuses this stage does not use yet: each may appear once per stage. */
export const unusedStatuses = (
  d: StageNodeData,
  all: WorkflowStageStatus[],
): WorkflowStageStatus[] => {
  const used = new Set(actionRefs(d).map((r) => r.action.stage_status_id));
  return all.filter((s) => !s.isDeleted && !used.has(s.id));
};

export const addAction = (d: StageNodeData, kind: ActionKind, s: WorkflowStageStatus) =>
  actionRefs(d).some((r) => r.action.stage_status_id === s.id)
    ? d
    : edit(d, (l) => void l[kind].push({ action: makeAction(s), policies: [] }));

export const updateAction = (
  d: StageNodeData,
  kind: ActionKind,
  index: number,
  patch: Partial<NodeAction>,
) =>
  edit(d, (l) => {
    const e = l[kind][index];
    if (e) l[kind][index] = { ...e, action: { ...e.action, ...patch } };
  });

export const removeAction = (d: StageNodeData, kind: ActionKind, index: number) => {
  const removed = listOf(d, kind)[index];
  const next = edit(d, (l) => void l[kind].splice(index, 1));
  return removed ? setCustomApproval(next, removed.stage_status_id, false) : next;
};

/** Move an action within its group, or into the other group. */
export const moveAction = (
  d: StageNodeData,
  from: { kind: ActionKind; index: number },
  to: { kind: ActionKind; index: number },
) =>
  edit(d, (l) => {
    const [e] = l[from.kind].splice(from.index, 1);
    if (!e) return;
    l[to.kind].splice(Math.max(0, Math.min(to.index, l[to.kind].length)), 0, e);
  });

// ─── Approvals: one shared rule per stage, with explicit exceptions ──────────

export const emptyPolicy = (kind: ActionKind, index: number): EmbeddedApprovalPolicy => ({
  actionType: kind,
  actionIndex: index,
  mode: 'ANY',
  requiredCount: 1,
  strictRoleMatch: false,
  allowSelfApproval: false,
  requireUniqueApprovers: true,
  approverRoleIds: [],
  approverUserIds: [],
  approvalSlaHours: null,
  isActive: true,
});

const ruleKey = (p: EmbeddedApprovalPolicy): string =>
  JSON.stringify([
    p.mode === 'SINGLE' ? 'ANY' : p.mode,
    p.mode === 'QUORUM' ? p.requiredCount : 1,
    p.allowSelfApproval,
    p.requireUniqueApprovers,
    [...p.approverRoleIds].sort(),
    [...p.approverUserIds].sort(),
    p.approvalSlaHours ?? null,
    p.isActive,
    p.approvalSequence ?? null,
  ]);

const markedCustom = (d: StageNodeData, statusId: string) =>
  (d.additional_data?.customApprovalFor ?? []).includes(statusId);

const setCustomApproval = (d: StageNodeData, statusId: string, on: boolean): StageNodeData => {
  const cur = d.additional_data?.customApprovalFor ?? [];
  if (cur.includes(statusId) === on) return d;
  return {
    ...d,
    additional_data: {
      ...d.additional_data,
      customApprovalFor: on ? [...cur, statusId] : cur.filter((x) => x !== statusId),
    },
  };
};

/** The rule shared by the stage's actions, or null when none needs approval. */
export const stagePolicy = (d: StageNodeData): EmbeddedApprovalPolicy | null => {
  for (const r of actionRefs(d)) {
    const p = policyAt(d, r.kind, r.index);
    if (p && !markedCustom(d, r.action.stage_status_id)) return p;
  }
  return null;
};

/** True when this action has its own rule rather than the stage's. Workflows
 *  saved before the marker existed are recognised by the rule being different. */
export const hasOwnPolicy = (d: StageNodeData, r: ActionRef): boolean => {
  const p = policyAt(d, r.kind, r.index);
  if (!p) return false;
  if (markedCustom(d, r.action.stage_status_id)) return true;
  const shared = stagePolicy(d);
  return !!shared && ruleKey(shared) !== ruleKey(p);
};

const putPolicy = (
  d: StageNodeData,
  kind: ActionKind,
  index: number,
  p: EmbeddedApprovalPolicy | null,
): StageNodeData => ({
  ...d,
  approvalPolicies: [
    ...(d.approvalPolicies ?? []).filter(
      (x) => !(x.actionType === kind && x.actionIndex === index),
    ),
    ...(p ? [{ ...p, actionType: kind, actionIndex: index }] : []),
  ],
});

export const setNeedsApproval = (d: StageNodeData, r: ActionRef, on: boolean): StageNodeData => {
  if (!on) {
    return setCustomApproval(putPolicy(d, r.kind, r.index, null), r.action.stage_status_id, false);
  }
  if (policyAt(d, r.kind, r.index)) return d;
  return putPolicy(d, r.kind, r.index, stagePolicy(d) ?? emptyPolicy(r.kind, r.index));
};

/** Change the shared rule: applies to every action that follows the stage. */
export const setStagePolicy = (d: StageNodeData, rule: EmbeddedApprovalPolicy): StageNodeData =>
  actionRefs(d)
    .filter((r) => policyAt(d, r.kind, r.index) && !hasOwnPolicy(d, r))
    .reduce((acc, r) => putPolicy(acc, r.kind, r.index, rule), d);

export const setOwnPolicy = (
  d: StageNodeData,
  r: ActionRef,
  rule: EmbeddedApprovalPolicy,
): StageNodeData =>
  setCustomApproval(putPolicy(d, r.kind, r.index, rule), r.action.stage_status_id, true);

/** Go back to the stage's shared rule. */
export const followStagePolicy = (d: StageNodeData, r: ActionRef): StageNodeData => {
  const others = { ...d, approvalPolicies: putPolicy(d, r.kind, r.index, null).approvalPolicies };
  const shared = stagePolicy(others) ?? policyAt(d, r.kind, r.index) ?? null;
  return setCustomApproval(putPolicy(d, r.kind, r.index, shared), r.action.stage_status_id, false);
};

/** Move an item in a list; used for forms and approver order. */
export const moveItem = <T,>(list: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};
