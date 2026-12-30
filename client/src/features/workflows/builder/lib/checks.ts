/**
 * Live checks on the draft. Mirrors the server's publish validation so problems
 * show while editing, each tied to the node it concerns.
 */
import { actionRefs, policyAt } from './actions';
import { conditionProblem, isOtherwise } from './conditions';
import { downstream, type Graph } from './graphOps';
import { sequenceOf } from './wording';
import type { StageNodeData } from '../builder.types';

export interface CheckIssue {
  id: string;
  nodeId: string | null;
  severity: 'error' | 'warning';
  message: string;
}

const MOVES_FORWARD = 'FORWARD';

export const checkGraph = (g: Graph): CheckIssue[] => {
  const issues: CheckIssue[] = [];
  const report = (severity: CheckIssue['severity'], nodeId: string | null, message: string) =>
    issues.push({ id: `${nodeId ?? 'all'}:${message}`, nodeId, severity, message });
  const error = (nodeId: string | null, m: string) => report('error', nodeId, m);
  const warn = (nodeId: string | null, m: string) => report('warning', nodeId, m);

  const { nodes, edges } = g;
  if (nodes.length === 0) {
    error(null, 'Add at least one stage.');
    return issues;
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const starts = nodes.filter((n) => (n.data as StageNodeData).is_initial_stage);
  if (starts.length === 0) error(null, 'Choose the stage where tickets start.');
  if (starts.length > 1)
    for (const s of starts) error(s.id, 'Only one stage can be the start. Several are marked.');

  const names = new Map<string, number>();
  for (const n of nodes)
    if (n.type === 'stage') {
      const k = n.data.label.trim().toLowerCase();
      names.set(k, (names.get(k) ?? 0) + 1);
    }

  const reachable = starts.length === 1 ? downstream(edges, starts[0]!.id) : null;

  for (const n of nodes) {
    const label = n.data.label.trim();
    const name = label || 'This item';
    const out = edges.filter((e) => e.source === n.id);
    const inc = edges.filter((e) => e.target === n.id);

    if (!label) error(n.id, 'Give it a name.');
    else if (n.type === 'stage' && (names.get(label.toLowerCase()) ?? 0) > 1)
      error(n.id, `Another stage is also called "${label}". Names must be different.`);

    if (nodes.length > 1) {
      const isStart = (n.data as StageNodeData).is_initial_stage === true;
      if (inc.length + out.length === 0) error(n.id, `"${name}" is not connected to anything.`);
      else if (isStart && out.length === 0) error(n.id, `Nothing follows the start stage "${name}".`);
      else if (reachable && !reachable.has(n.id))
        error(n.id, `A ticket can never reach "${name}". Connect it from an earlier stage.`);
    }

    if (n.type === 'stage') checkStage(n.id, name, n.data as StageNodeData, out.length, error, warn);

    if (n.type === 'fork') {
      if (inc.length !== 1) error(n.id, `"${name}" needs exactly one arrow coming in.`);
      if (out.length < 2) error(n.id, `"${name}" needs at least two branches.`);
      for (const e of out) {
        const reach = downstream(edges, e.target);
        if (![...reach].some((id) => byId.get(id)?.type === 'join'))
          error(n.id, `The branch "${byId.get(e.target)?.data.label ?? ''}" never reaches a "Wait for all".`);
      }
    }
    if (n.type === 'join') {
      if (inc.length < 2) error(n.id, `"${name}" needs at least two branches coming in.`);
      if (out.length !== 1) error(n.id, `"${name}" needs exactly one arrow going out.`);
    }
    if (n.type === 'decision') {
      if (inc.length === 0) error(n.id, `"${name}" needs an arrow coming in.`);
      if (out.length < 2) error(n.id, `"${name}" needs at least two paths.`);
      const otherwise = out.filter((e) => isOtherwise(e.data?.condition)).length;
      if (out.length > 0 && otherwise === 0)
        error(n.id, `"${name}" needs an "Otherwise" path for tickets that match no rule.`);
      if (otherwise > 1) error(n.id, `"${name}" can have only one "Otherwise" path.`);
      for (const e of out) {
        const problem = isOtherwise(e.data?.condition) ? null : conditionProblem(e.data!.condition!);
        if (problem)
          error(n.id, `Path to "${byId.get(e.target)?.data.label ?? ''}": ${problem}.`);
      }
    }
  }

  const count = (t: string) => nodes.filter((n) => n.type === t).length;
  if (count('fork') !== count('join'))
    error(null, 'Every "Parallel work" needs its own "Wait for all".');

  if (hasLoop(g))
    error(null, 'The arrows form a loop. Remove one. To send work back, use a Return action instead.');

  return issues;
};

type Report = (nodeId: string, message: string) => void;

const checkStage = (
  id: string,
  name: string,
  d: StageNodeData,
  outCount: number,
  error: Report,
  warn: Report,
) => {
  if (outCount > 1)
    error(id, `"${name}" has ${outCount} arrows going out. Use "Parallel work" or "Choose a path" to split.`);

  const refs = actionRefs(d);
  if (refs.length === 0) error(id, `"${name}" has no actions, so a ticket would stop here.`);
  else if (outCount > 0 && !refs.some((r) => r.action.behavior === MOVES_FORWARD))
    warn(id, `"${name}" has no action that moves the ticket forward.`);

  const seen = new Set<string>();
  for (const r of refs) {
    const label = r.action.stage_status_name ?? 'This action';
    if (seen.has(r.action.stage_status_id)) error(id, `"${label}" is on "${name}" twice.`);
    seen.add(r.action.stage_status_id);

    const p = policyAt(d, r.kind, r.index);
    if (p) {
      const people = p.approverRoleIds.length + p.approverUserIds.length;
      if (p.mode === 'SEQUENTIAL') {
        const steps = sequenceOf(p);
        if (steps.length === 0 || steps.some((s) => !s.roleId && !s.userId))
          error(id, `"${label}" on "${name}" needs approval, but nobody is chosen to approve.`);
      } else if (people === 0) {
        error(id, `"${label}" on "${name}" needs approval, but nobody is chosen to approve.`);
      } else if (
        p.mode === 'QUORUM' &&
        p.approverRoleIds.length === 0 &&
        p.requiredCount > p.approverUserIds.length
      ) {
        error(id, `"${label}" on "${name}" needs ${p.requiredCount} approvals but lists ${people}.`);
      }
    } else if (!(r.action.roles_id?.length || r.action.employees_id?.length)) {
      warn(id, `Anyone who can move tickets can use "${label}" on "${name}".`);
    }
  }
};

const hasLoop = ({ nodes, edges }: Graph): boolean => {
  const degree = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) if (degree.has(e.target)) degree.set(e.target, degree.get(e.target)! + 1);
  const queue = nodes.filter((n) => degree.get(n.id) === 0).map((n) => n.id);
  let visited = 0;
  while (queue.length) {
    const cur = queue.shift()!;
    visited++;
    for (const e of edges)
      if (e.source === cur && degree.has(e.target)) {
        const d = degree.get(e.target)! - 1;
        degree.set(e.target, d);
        if (d === 0) queue.push(e.target);
      }
  }
  return visited < nodes.length;
};
