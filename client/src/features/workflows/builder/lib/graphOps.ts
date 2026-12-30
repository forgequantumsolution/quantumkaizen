/** Structural edits to the graph. Pure: every function returns a new graph. */
import type { WorkflowStageStatus } from '@/lib/api/workflowLookups';
import { makeAction } from './actions';
import type {
  NodeKind,
  StageNodeData,
  WorkflowFlowEdge,
  WorkflowFlowNode,
  WorkflowNodeData,
} from '../builder.types';

export interface Graph {
  nodes: WorkflowFlowNode[];
  edges: WorkflowFlowEdge[];
}

export interface OpResult extends Graph {
  /** The node to select afterwards. */
  selectId: string | null;
}

/** Vertical and horizontal distance between neighbouring nodes. */
export const ROW = 170;
export const COL = 280;

let counter = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++counter}`;

const makeEdge = (source: string, target: string, data = {}): WorkflowFlowEdge => ({
  id: uid('edge'),
  source,
  target,
  sourceHandle: null,
  targetHandle: null,
  data,
});

export const uniqueLabel = (nodes: WorkflowFlowNode[], base: string): string => {
  const used = new Set(nodes.map((n) => n.data.label.trim().toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  let i = 2;
  while (used.has(`${base} ${i}`.toLowerCase())) i++;
  return `${base} ${i}`;
};

const makeNode = (
  nodes: WorkflowFlowNode[],
  kind: NodeKind,
  position: { x: number; y: number },
  forward?: WorkflowStageStatus,
): WorkflowFlowNode => {
  let data: WorkflowNodeData;
  if (kind === 'fork')
    data = { label: uniqueLabel(nodes, 'Parallel work'), branchCount: 2, splitType: 'AND', joinStageId: null };
  else if (kind === 'join')
    data = { label: uniqueLabel(nodes, 'Wait for all'), branchCount: 2, joinType: 'AND' };
  else if (kind === 'decision')
    data = { label: uniqueLabel(nodes, 'Choose a path'), branchCount: 2 };
  else
    data = {
      label: uniqueLabel(nodes, 'New stage'),
      // The first stage is where tickets start.
      is_initial_stage: !nodes.some((n) => n.type === 'stage'),
      email_notification: false,
      primary_actions: forward ? [{ ...makeAction(forward), type: 'primary' }] : [],
      secondary_actions: [],
      formBindings: [],
      sla: null,
      approvalPolicies: [],
      childTriggers: [],
    } satisfies StageNodeData;
  return { id: uid('node'), type: kind, position, data };
};

/** The node and everything after it. */
export const downstream = (edges: WorkflowFlowEdge[], from: string): Set<string> => {
  const seen = new Set<string>([from]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of edges)
      if (e.source === cur && !seen.has(e.target)) {
        seen.add(e.target);
        queue.push(e.target);
      }
  }
  return seen;
};

const shiftDown = (g: Graph, from: string, dy: number): WorkflowFlowNode[] => {
  const ids = downstream(g.edges, from);
  return g.nodes.map((n) =>
    ids.has(n.id) ? { ...n, position: { x: n.position.x, y: n.position.y + dy } } : n,
  );
};

export type ConnectProblem = 'same' | 'duplicate' | 'loop' | null;

export const connectProblem = (g: Graph, source: string, target: string): ConnectProblem => {
  if (source === target) return 'same';
  if (g.edges.some((e) => e.source === source && e.target === target)) return 'duplicate';
  if (downstream(g.edges, target).has(source)) return 'loop';
  return null;
};

export const connect = (g: Graph, source: string, target: string): Graph =>
  connectProblem(g, source, target)
    ? g
    : { nodes: g.nodes, edges: [...g.edges, makeEdge(source, target)] };

export const disconnect = (g: Graph, edgeId: string): Graph => ({
  nodes: g.nodes,
  edges: g.edges.filter((e) => e.id !== edgeId),
});

export type AddKind = 'stage' | 'parallel' | 'decision' | 'join';
type Where = { edgeId?: string; afterId?: string };

/**
 * Add something to the graph:
 *  - on an arrow (`edgeId`): it goes between the two ends;
 *  - after a node (`afterId`): it goes on that node's only arrow, or at its end;
 *  - neither: it follows the last stage, so a new workflow grows as a chain.
 */
export const add = (
  g: Graph,
  kind: AddKind,
  where: Where,
  forward?: WorkflowStageStatus,
): OpResult => {
  let edge = where.edgeId ? g.edges.find((e) => e.id === where.edgeId) : undefined;
  let after = where.afterId ? g.nodes.find((n) => n.id === where.afterId) : undefined;

  if (!edge && !after) {
    const ends = g.nodes.filter((n) => !g.edges.some((e) => e.source === n.id));
    // Only when there is exactly one end is "last" unambiguous.
    if (ends.length === 1) after = ends[0];
  }
  if (!edge && after && (after.type === 'stage' || after.type === 'join')) {
    const out = g.edges.filter((e) => e.source === after!.id);
    if (out.length === 1) edge = out[0];
  }

  const source = edge ? g.nodes.find((n) => n.id === edge!.source) : after;
  const target = edge ? g.nodes.find((n) => n.id === edge!.target) : undefined;

  const rows = kind === 'parallel' ? 3 : kind === 'decision' && target ? 2 : 1;
  let nodes = target ? shiftDown(g, target.id, rows * ROW) : g.nodes;
  let edges = edge ? g.edges.filter((e) => e.id !== edge!.id) : g.edges;

  const siblings = source ? edges.filter((e) => e.source === source.id).length : 0;
  const lowest = g.nodes.reduce((m, n) => Math.max(m, n.position.y), -ROW);
  const at = target
    ? { x: target.position.x, y: target.position.y }
    : source
      ? { x: source.position.x + siblings * COL, y: source.position.y + ROW }
      : { x: g.nodes[0]?.position.x ?? 0, y: lowest + ROW };

  const push = (k: NodeKind, dx: number, row: number) => {
    const n = makeNode(nodes, k, { x: at.x + dx, y: at.y + row * ROW }, forward);
    nodes = [...nodes, n];
    return n.id;
  };
  const link = (a: string, b: string, data = {}) => {
    edges = [...edges, makeEdge(a, b, data)];
  };

  let entry: string;
  let exit: string;
  if (kind === 'parallel') {
    entry = push('fork', 0, 0);
    const a = push('stage', -COL / 2, 1);
    const b = push('stage', COL / 2, 1);
    exit = push('join', 0, 2);
    link(entry, a);
    link(entry, b);
    link(a, exit);
    link(b, exit);
    nodes = nodes.map((n) =>
      n.id === entry ? { ...n, data: { ...n.data, joinStageId: exit } as WorkflowNodeData } : n,
    );
  } else if (kind === 'decision') {
    entry = push('decision', 0, 0);
    exit = entry;
  } else {
    entry = push(kind, 0, 0);
    exit = entry;
  }

  // An arrow leaving a "Choose a path" keeps its rule on the way in.
  if (source) link(source.id, entry, edge?.data ?? {});
  if (edge?.label && source) edges = edges.map((e, i) => (i === edges.length - 1 ? { ...e, label: edge!.label } : e));

  if (kind === 'decision' && target) {
    // Two paths from the start: "Otherwise" straight on, and one new stage.
    link(entry, target.id, { order: 1 });
    const extra = push('stage', COL, 1);
    link(entry, extra, { order: 0, condition: "${priority} == ''" });
    link(extra, target.id);
  } else if (target) {
    link(exit, target.id);
  } else if (source?.type === 'fork') {
    // A new branch must come back together with the others.
    const joinId = findJoin({ nodes, edges }, source.id);
    if (joinId) link(exit, joinId);
  }

  return { nodes, edges, selectId: entry };
};

/** The "Wait for all" that closes a "Parallel work". */
export const findJoin = (g: Graph, forkId: string): string | null => {
  const fork = g.nodes.find((n) => n.id === forkId);
  const known = (fork?.data as { joinStageId?: string | null } | undefined)?.joinStageId;
  if (known && g.nodes.some((n) => n.id === known && n.type === 'join')) return known;
  const seen = new Set([forkId]);
  const queue = [{ id: forkId, depth: 0 }];
  const type = new Map(g.nodes.map((n) => [n.id, n.type]));
  while (queue.length) {
    const { id, depth } = queue.shift()!;
    for (const e of g.edges) {
      if (e.source !== id || seen.has(e.target)) continue;
      seen.add(e.target);
      const t = type.get(e.target);
      if (t === 'join' && depth === 0) return e.target;
      queue.push({ id: e.target, depth: depth + (t === 'fork' ? 1 : t === 'join' ? -1 : 0) });
    }
  }
  return null;
};

/** Delete a node. With one arrow in and one out, the neighbours are joined up. */
export const removeNode = (g: Graph, id: string): Graph => {
  const gone = g.nodes.find((n) => n.id === id);
  const incoming = g.edges.filter((e) => e.target === id);
  const outgoing = g.edges.filter((e) => e.source === id);
  let nodes = g.nodes
    .filter((n) => n.id !== id)
    .map((n) =>
      n.type === 'fork' && (n.data as { joinStageId?: string | null }).joinStageId === id
        ? { ...n, data: { ...n.data, joinStageId: null } as WorkflowNodeData }
        : n,
    );
  let edges = g.edges.filter((e) => e.source !== id && e.target !== id);
  if (incoming.length === 1 && outgoing.length === 1) {
    const [i, o] = [incoming[0]!, outgoing[0]!];
    if (!connectProblem({ nodes, edges }, i.source, o.target))
      edges = [...edges, { ...i, id: uid('edge'), target: o.target }];
  }
  // Tickets must start somewhere: hand the start on to the next stage.
  if ((gone?.data as StageNodeData | undefined)?.is_initial_stage) {
    const next = outgoing.map((e) => nodes.find((n) => n.id === e.target)).find((n) => n?.type === 'stage');
    if (next) nodes = setInitial(nodes, next.id);
  }
  return { nodes, edges };
};

/** Make one stage the start and clear every other. */
export const setInitial = (nodes: WorkflowFlowNode[], id: string): WorkflowFlowNode[] =>
  nodes.map((n) =>
    n.type === 'stage'
      ? { ...n, data: { ...n.data, is_initial_stage: n.id === id } as WorkflowNodeData }
      : n,
  );

/** Branch counts shown on the cards come from the arrows. */
export const withBranchCounts = (g: Graph): WorkflowFlowNode[] =>
  g.nodes.map((n) => {
    if (n.type === 'stage') return n;
    const branchCount = g.edges.filter((e) => (n.type === 'join' ? e.target : e.source) === n.id).length;
    return (n.data as { branchCount: number }).branchCount === branchCount
      ? n
      : { ...n, data: { ...n.data, branchCount } as WorkflowNodeData };
  });
