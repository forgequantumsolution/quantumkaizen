/**
 * Walk a pretend ticket through a draft. Nothing is sent to the server and no
 * record is created.
 */
import type { StageActionBehavior } from '@/lib/api/workflow';
import { evaluateCondition, isOtherwise, parseCondition } from './conditions';
import type { Graph } from './graphOps';
import type { JoinNodeData, StageNodeData } from '../builder.types';

export interface SimToken {
  stageId: string;
  /** The stage this one was reached from: where a Return goes. */
  from: string | null;
}

export interface SimState {
  /** Stages the ticket is at now; more than one during parallel work. */
  at: SimToken[];
  status: 'open' | 'on_hold' | 'completed' | 'rejected' | 'stuck';
  /** Waiting for answers before a "Choose a path" can continue. */
  asking: { decisionId: string; variables: string[]; from: string } | null;
  answers: Record<string, string>;
  /** Branches that have arrived at each "Wait for all". */
  arrived: Record<string, string[]>;
  passedJoins: string[];
  visited: string[];
  log: string[];
}

const label = (g: Graph, id: string) => g.nodes.find((n) => n.id === id)?.data.label ?? '?';

export const startSimulation = (g: Graph): SimState => {
  const start = g.nodes.find((n) => (n.data as StageNodeData).is_initial_stage);
  const base: SimState = {
    at: [],
    status: 'open',
    asking: null,
    answers: {},
    arrived: {},
    passedJoins: [],
    visited: [],
    log: [],
  };
  if (!start) return { ...base, status: 'stuck', log: ['No start stage is chosen.'] };
  return enter(g, { ...base, log: ['Ticket raised'] }, start.id, null, null);
};

const settle = (s: SimState): SimState =>
  s.status === 'open' && s.at.length === 0 && !s.asking
    ? Object.keys(s.arrived).some((id) => !s.passedJoins.includes(id))
      ? { ...s, status: 'stuck', log: [...s.log, 'A "Wait for all" never received every branch.'] }
      : { ...s, status: 'completed', log: [...s.log, 'Ticket completed'] }
    : s;

/** Arrive at a node; pass straight through anything that is not a stage. */
const enter = (
  g: Graph,
  s: SimState,
  id: string,
  from: string | null,
  via: string | null,
): SimState => {
  const node = g.nodes.find((n) => n.id === id);
  if (!node) return { ...s, status: 'stuck', log: [...s.log, 'An arrow leads nowhere.'] };
  const out = g.edges.filter((e) => e.source === id);

  if (node.type === 'stage')
    return {
      ...s,
      at: [...s.at, { stageId: id, from }],
      visited: s.visited.includes(id) ? s.visited : [...s.visited, id],
      log: [...s.log, `Arrived at ${node.data.label}`],
    };

  if (node.type === 'fork')
    return out.reduce((acc, e) => enter(g, acc, e.target, from, id), {
      ...s,
      log: [...s.log, `${node.data.label}: ${out.length} branches start`],
    });

  if (node.type === 'join') {
    if (s.passedJoins.includes(id)) return s;
    const arrived = [...(s.arrived[id] ?? []), via ?? ''];
    const total = g.edges.filter((e) => e.target === id).length;
    const next = { ...s, arrived: { ...s.arrived, [id]: arrived } };
    const first = (node.data as JoinNodeData).joinType === 'OR';
    if (!first && arrived.length < total)
      return { ...next, log: [...s.log, `${node.data.label}: ${arrived.length} of ${total} branches done`] };
    const passed = {
      ...next,
      passedJoins: [...s.passedJoins, id],
      log: [...s.log, `${node.data.label}: continues`],
    };
    return out[0]
      ? enter(g, passed, out[0].target, from, id)
      : { ...passed, status: 'stuck', log: [...passed.log, `Nothing follows ${node.data.label}.`] };
  }

  // Choose a path
  const variables = [
    ...new Set(out.map((e) => parseCondition(e.data?.condition)?.variable).filter((v): v is string => !!v)),
  ];
  if (variables.some((v) => !(v in s.answers)))
    return { ...s, asking: { decisionId: id, variables, from: from ?? '' } };
  const ordered = [...out].sort((a, b) => (a.data?.order ?? 0) - (b.data?.order ?? 0));
  const hit =
    ordered.find((e) => !isOtherwise(e.data?.condition) && evaluateCondition(e.data?.condition, s.answers)) ??
    ordered.find((e) => isOtherwise(e.data?.condition));
  if (!hit)
    return { ...s, status: 'stuck', log: [...s.log, `${node.data.label}: no path matches and there is no "Otherwise".`] };
  return enter(
    g,
    { ...s, log: [...s.log, `${node.data.label}: goes to ${label(g, hit.target)}`] },
    hit.target,
    from,
    id,
  );
};

export const answer = (g: Graph, s: SimState, values: Record<string, string>): SimState => {
  if (!s.asking) return s;
  const { decisionId, from } = s.asking;
  const blank = Object.fromEntries(s.asking.variables.map((v) => [v, '']));
  return settle(
    enter(g, { ...s, asking: null, answers: { ...s.answers, ...blank, ...values } }, decisionId, from, null),
  );
};

export const act = (
  g: Graph,
  s: SimState,
  stageId: string,
  behavior: StageActionBehavior,
): SimState => {
  const token = s.at.find((t) => t.stageId === stageId);
  if (!token || s.asking) return s;
  const name = label(g, stageId);
  if (behavior === 'UNHOLD')
    return s.status === 'on_hold' ? { ...s, status: 'open', log: [...s.log, 'Resumed'] } : s;
  if (s.status !== 'open') return s;

  const rest = s.at.filter((t) => t !== token);
  switch (behavior) {
    case 'HOLD':
      return { ...s, status: 'on_hold', log: [...s.log, `Paused at ${name}`] };
    case 'REASSIGN':
      return { ...s, log: [...s.log, `${name}: given to someone else`] };
    case 'REJECT':
      return { ...s, at: [], status: 'rejected', log: [...s.log, `Rejected at ${name}`] };
    case 'RETURN':
      if (!token.from) return { ...s, log: [...s.log, `${name} is the first stage: nowhere to return to`] };
      // Going back out of parallel work abandons the other branches.
      return {
        ...s,
        at: [{ stageId: token.from, from: previousOf(g, token.from) }],
        arrived: {},
        passedJoins: [],
        // Asked again on the way forward: the answers may change.
        answers: {},
        log: [...s.log, `Sent back to ${label(g, token.from)}`],
      };
    case 'FORWARD': {
      const out = g.edges.filter((e) => e.source === stageId);
      const moved = { ...s, at: rest, log: [...s.log, `${name} done`] };
      return settle(out[0] ? enter(g, moved, out[0].target, stageId, stageId) : moved);
    }
  }
};

/** Nearest stage before this one. */
const previousOf = (g: Graph, id: string): string | null => {
  const queue = [id];
  const seen = new Set(queue);
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of g.edges) {
      if (e.target !== cur || seen.has(e.source)) continue;
      if (g.nodes.find((n) => n.id === e.source)?.type === 'stage') return e.source;
      seen.add(e.source);
      queue.push(e.source);
    }
  }
  return null;
};
