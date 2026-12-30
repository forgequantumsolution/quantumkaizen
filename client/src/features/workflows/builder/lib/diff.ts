/** Readable list of differences between two versions of a workflow. */
import { actionRefs, policyAt } from './actions';
import { describeCondition } from './conditions';
import type { Graph } from './graphOps';
import { formatHours, KIND_LABEL, NO_NAMES, summarisePolicy, type NameLookup } from './wording';
import type {
  JoinNodeData,
  StageNodeData,
  WorkflowFlowNode,
} from '../builder.types';

export interface WorkflowChange {
  kind: 'added' | 'removed' | 'changed';
  /** Node in the newer graph (older one when removed). */
  nodeId: string | null;
  title: string;
  details: string[];
}

const who = (roles: string[] = [], users: string[] = [], names: NameLookup): string => {
  const list = [
    ...roles.map((id) => names.role(id) ?? 'a role'),
    ...users.map((id) => names.user(id) ?? 'a person'),
  ].sort();
  return list.length ? list.join(', ') : 'anyone who can move tickets';
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (a: string[] = []) => [...a].sort();

/** Pair nodes by id, then by the saved stage id, then by type and name. */
const pairNodes = (before: WorkflowFlowNode[], after: WorkflowFlowNode[]) => {
  const pairs = new Map<string, WorkflowFlowNode>(); // after.id → before
  const left = new Set(before);
  const match = (test: (a: WorkflowFlowNode, b: WorkflowFlowNode) => boolean) => {
    for (const a of after) {
      if (pairs.has(a.id)) continue;
      const b = [...left].find((x) => x.type === a.type && test(a, x));
      if (b) {
        pairs.set(a.id, b);
        left.delete(b);
      }
    }
  };
  match((a, b) => a.id === b.id);
  match((a, b) => {
    const id = (a.data as StageNodeData).persistedStageId;
    return !!id && id === (b.data as StageNodeData).persistedStageId;
  });
  match((a, b) => a.data.label.trim().toLowerCase() === b.data.label.trim().toLowerCase());
  return { pairs, removed: [...left] };
};

const stageDetails = (a: StageNodeData, b: StageNodeData, names: NameLookup): string[] => {
  const out: string[] = [];
  if (!!a.is_initial_stage !== !!b.is_initial_stage)
    out.push(b.is_initial_stage ? 'Is now the start' : 'Is no longer the start');
  if (!!a.email_notification !== !!b.email_notification)
    out.push(`E-mail on arrival switched ${b.email_notification ? 'on' : 'off'}`);
  if ((a.additional_data?.description ?? '') !== (b.additional_data?.description ?? ''))
    out.push('Description changed');
  const ownerA = a.additional_data?.defaultAssigneeId;
  const ownerB = b.additional_data?.defaultAssigneeId;
  if ((ownerA ?? null) !== (ownerB ?? null))
    out.push(
      ownerB
        ? `Default owner is now ${b.additional_data?.defaultAssigneeName ?? names.user(ownerB) ?? 'a different person'}`
        : 'Default owner removed',
    );

  const actsA = new Map(actionRefs(a).map((r) => [r.action.stage_status_id, r]));
  const actsB = new Map(actionRefs(b).map((r) => [r.action.stage_status_id, r]));
  const label = (r: { action: { stage_status_name?: string } }) => r.action.stage_status_name ?? 'Action';
  for (const [id, r] of actsA) if (!actsB.has(id)) out.push(`Action "${label(r)}" removed`);
  for (const [id, r] of actsB) {
    const old = actsA.get(id);
    const p = policyAt(b, r.kind, r.index);
    if (!old) {
      out.push(`Action "${label(r)}" added`);
      if (p) out.push(`"${label(r)}" needs approval. ${summarisePolicy(p, names)}`);
      continue;
    }
    const q = policyAt(a, old.kind, old.index);
    if (
      !same(sorted(old.action.roles_id), sorted(r.action.roles_id)) ||
      !same(sorted(old.action.employees_id), sorted(r.action.employees_id))
    )
      out.push(`"${label(r)}" can now be used by ${who(r.action.roles_id, r.action.employees_id, names)}`);
    if ((old.action.action_criteria_id ?? null) !== (r.action.action_criteria_id ?? null))
      out.push(`"${label(r)}" has a different condition for use`);
    if (q && !p) out.push(`"${label(r)}" no longer needs approval`);
    else if (!q && p) out.push(`"${label(r)}" now needs approval. ${summarisePolicy(p, names)}`);
    else if (q && p) {
      const before = summarisePolicy(q, names);
      const now = summarisePolicy(p, names);
      if (before !== now) out.push(`Approval of "${label(r)}": ${before} → ${now}`);
      else if (
        !same(sorted(q.approverRoleIds), sorted(p.approverRoleIds)) ||
        !same(sorted(q.approverUserIds), sorted(p.approverUserIds))
      )
        out.push(`Approvers of "${label(r)}" changed`);
      if (q.allowSelfApproval !== p.allowSelfApproval)
        out.push(
          `The person who raised the ticket ${p.allowSelfApproval ? 'may now' : 'may no longer'} approve "${label(r)}"`,
        );
      if ((q.approvalSlaHours ?? null) !== (p.approvalSlaHours ?? null))
        out.push(
          p.approvalSlaHours
            ? `Approval of "${label(r)}" is due within ${formatHours(p.approvalSlaHours)}`
            : `Approval of "${label(r)}" has no time limit`,
        );
      if (q.requireUniqueApprovers !== p.requireUniqueApprovers)
        out.push(
          p.requireUniqueApprovers
            ? `Each person may approve "${label(r)}" only once`
            : `One person may approve "${label(r)}" more than once`,
        );
    }
  }
  if (
    same(new Set(actsA.keys()).size, actsB.size) &&
    [...actsA.keys()].every((k) => actsB.has(k)) &&
    !same(actionRefs(a).map((r) => [r.kind, r.action.stage_status_id]), actionRefs(b).map((r) => [r.kind, r.action.stage_status_id]))
  )
    out.push('Order of the actions changed');

  const formsA = new Map((a.formBindings ?? []).map((f) => [f.formId, f]));
  const formsB = new Map((b.formBindings ?? []).map((f) => [f.formId, f]));
  for (const [id, f] of formsA) if (!formsB.has(id)) out.push(`Form "${f.formTitle ?? 'Untitled'}" removed`);
  for (const [id, f] of formsB) {
    const old = formsA.get(id);
    const title = f.formTitle ?? 'Untitled';
    if (!old) {
      out.push(`Form "${title}" added (${f.isRequired ? 'required' : 'optional'})`);
      continue;
    }
    if (old.isRequired !== f.isRequired)
      out.push(`Form "${title}" is now ${f.isRequired ? 'required' : 'optional'}`);
    const access = (x: typeof f) => [
      x.fillMode ?? 'ANYONE',
      ...[x.fillRoleIds, x.fillUserIds, x.viewRoleIds, x.viewUserIds].map((l) => sorted(l).join()),
    ];
    if (!same(access(old), access(f))) out.push(`Who fills or sees form "${title}" changed`);
  }
  if ([...formsA.keys()].every((k) => formsB.has(k)) && formsA.size === formsB.size && !same([...formsA.keys()], [...formsB.keys()]))
    out.push('Order of the forms changed');

  const [slaA, slaB] = [a.sla ?? null, b.sla ?? null];
  if (slaA && !slaB) out.push('Time limit removed');
  else if (slaB && !slaA) out.push(`Time limit added: ${formatHours(slaB.duration / 3600)}`);
  else if (slaA && slaB) {
    if (slaA.duration !== slaB.duration)
      out.push(`Time limit: ${formatHours(slaA.duration / 3600)} → ${formatHours(slaB.duration / 3600)}`);
    const rest = (s: typeof slaA) => [
      s.calendarId ?? null,
      s.pauseOnHold,
      s.pauseOnExtensionPending,
      s.thresholds.map((t) => [t.name, t.percentage]),
    ];
    if (!same(rest(slaA), rest(slaB))) out.push('Working hours, pauses or reminders changed');
  }

  const kidsA = new Map((a.childTriggers ?? []).map((t) => [t.childWorkflowId, t]));
  const kidsB = new Map((b.childTriggers ?? []).map((t) => [t.childWorkflowId, t]));
  for (const [id, t] of kidsA)
    if (!kidsB.has(id)) out.push(`Child ticket "${t.childWorkflowName ?? 'workflow'}" removed`);
  for (const [id, t] of kidsB) {
    const old = kidsA.get(id);
    const n = t.childWorkflowName ?? old?.childWorkflowName ?? 'workflow';
    if (!old) out.push(`Child ticket "${n}" allowed`);
    else if (old.isBlocking !== t.isBlocking || old.allowMultiple !== t.allowMultiple)
      out.push(`Rules for child ticket "${n}" changed`);
  }
  return out;
};

export const diffWorkflows = (
  before: Graph,
  after: Graph,
  names: NameLookup = NO_NAMES,
): WorkflowChange[] => {
  const { pairs, removed } = pairNodes(before.nodes, after.nodes);
  const changes: WorkflowChange[] = [];

  for (const n of after.nodes) {
    const old = pairs.get(n.id);
    const title = `${KIND_LABEL[n.type]} "${n.data.label}"`;
    if (!old) {
      const details =
        n.type === 'stage'
          ? stageDetails({ label: '' }, n.data as StageNodeData, names)
          : [];
      changes.push({ kind: 'added', nodeId: n.id, title, details });
      continue;
    }
    const details: string[] = [];
    if (old.data.label !== n.data.label) details.push(`Renamed from "${old.data.label}"`);
    if (n.type === 'stage')
      details.push(...stageDetails(old.data as StageNodeData, n.data as StageNodeData, names));
    if (n.type === 'join') {
      const [x, y] = [(old.data as JoinNodeData).joinType, (n.data as JoinNodeData).joinType];
      if (x !== y)
        details.push(y === 'OR' ? 'Continues when the first branch finishes' : 'Continues when every branch finishes');
    }
    if (details.length) changes.push({ kind: 'changed', nodeId: n.id, title, details });
  }
  for (const n of removed)
    changes.push({ kind: 'removed', nodeId: n.id, title: `${KIND_LABEL[n.type]} "${n.data.label}"`, details: [] });

  // Arrows, compared through the paired nodes.
  const toAfter = new Map([...pairs].map(([afterId, b]) => [b.id, afterId]));
  const label = (g: Graph, id: string) => g.nodes.find((n) => n.id === id)?.data.label ?? '?';
  const oldEdges = new Map(
    before.edges.map((e) => [
      `${toAfter.get(e.source) ?? `-${e.source}`}>${toAfter.get(e.target) ?? `-${e.target}`}`,
      e,
    ]),
  );
  const paths: string[] = [];
  const newKeys = new Set<string>();
  for (const e of after.edges) {
    const key = `${e.source}>${e.target}`;
    newKeys.add(key);
    const old = oldEdges.get(key);
    const text = `${label(after, e.source)} → ${label(after, e.target)}`;
    const isPath = after.nodes.find((n) => n.id === e.source)?.type === 'decision';
    if (!old) paths.push(`New: ${text}${isPath ? ` (${describeCondition(e.data?.condition)})` : ''}`);
    else if (isPath && (old.data?.condition ?? '') !== (e.data?.condition ?? ''))
      paths.push(
        `Rule for ${text}: ${describeCondition(old.data?.condition)} → ${describeCondition(e.data?.condition)}`,
      );
  }
  for (const [key, e] of oldEdges)
    if (!newKeys.has(key)) paths.push(`Removed: ${label(before, e.source)} → ${label(before, e.target)}`);
  if (paths.length) changes.push({ kind: 'changed', nodeId: null, title: 'Order of stages', details: paths });

  return changes;
};
