import type { WorkflowEdge, WorkflowNode } from './workflow.schema';
import { isReadableCondition } from './engine/decision.layer';
import { reachable } from './engine/parallel.handler';

/** A problem, and the step it is on (null when it concerns the whole workflow). */
export interface WorkflowIssue { nodeId: string | null; message: string }

const STRUCTURAL_NODE_TYPES = new Set(['fork', 'join', 'decision']);

const getNodeType = (node: WorkflowNode): string =>
  node.type ?? node.data.nodeType ?? 'stage';

const getNodeLabel = (node: WorkflowNode): string =>
  node.data.label?.trim() || node.id;

export const validateWorkflowStructure = (nodes: WorkflowNode[], edges: WorkflowEdge[]): string[] =>
  findWorkflowIssues(nodes, edges).map((i) => i.message);

/** Everything that must be put right before the workflow can be published. */
export const findWorkflowIssues = (nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowIssue[] => {
  const issues: WorkflowIssue[] = [];
  const errors = { push: (message: string, nodeId: string | null = null) => issues.push({ nodeId, message }) };

  if (!nodes || nodes.length === 0) {
    errors.push('Workflow must have at least one stage');
    return issues;
  }

  const nodesById = new Map<string, WorkflowNode>();
  for (const node of nodes) nodesById.set(node.id, node);

  // Check 2 — exactly one initial stage
  const initialStages = nodes.filter(
    (n) => n.data.basic_details?.is_initial_stage === true
  );
  if (initialStages.length === 0) {
    errors.push('Workflow must have one initial stage');
  } else if (initialStages.length > 1) {
    errors.push(
      `Workflow can only have one initial stage, found ${initialStages.length}`
    );
  }

  // Check 3 — every edge references valid nodes
  for (const edge of edges) {
    if (!nodesById.has(edge.source)) {
      errors.push(`Edge references non-existent source node: ${edge.source}`);
    }
    if (!nodesById.has(edge.target)) {
      errors.push(`Edge references non-existent target node: ${edge.target}`);
    }
  }

  // Check 4 — no orphaned nodes (only matters if there's more than one node)
  if (nodes.length > 1) {
    const connected = new Set<string>();
    for (const edge of edges) {
      connected.add(edge.source);
      connected.add(edge.target);
    }
    for (const node of nodes) {
      const isInitial = node.data.basic_details?.is_initial_stage === true;
      const label = getNodeLabel(node);
      if (isInitial) {
        const hasOutgoing = edges.some((e) => e.source === node.id);
        if (!hasOutgoing) {
          errors.push(`Initial stage '${label}' has no outgoing connections`, node.id);
        }
      } else if (!connected.has(node.id)) {
        errors.push(`Stage '${label}' is not connected to workflow`, node.id);
      }
    }
  }

  // Check 5/6 — fork/join structure
  for (const node of nodes) {
    const nodeType = getNodeType(node);
    const label = getNodeLabel(node);
    const cfg = node.data.parallelConfig ?? {};
    // Not stored with the workflow, so a published one read back does not have it:
    // then the connections say how many branches there are.
    const branchCount = cfg.branchCount
      ?? edges.filter((e) => (nodeType === 'join' ? e.target : e.source) === node.id).length;

    if (nodeType === 'fork') {
      if (!branchCount || branchCount < 2) {
        errors.push(`Fork node '${label}' must have at least 2 branches configured`, node.id);
      }

      const incoming = edges.filter((e) => e.target === node.id);
      if (incoming.length !== 1) {
        errors.push(
          `Fork node '${label}' must have exactly 1 incoming connection (found ${incoming.length})`, node.id);
      }

      const outgoing = edges.filter((e) => e.source === node.id);
      if (branchCount && outgoing.length !== branchCount) {
        errors.push(
          `Fork node '${label}' must have ${branchCount} outgoing connections (found ${outgoing.length})`, node.id);
      }

      const usedHandles = new Set<string>();
      for (const edge of outgoing) {
        if (edge.sourceHandle && edge.sourceHandle.startsWith('branch-')) {
          usedHandles.add(edge.sourceHandle);
        }
      }
      if (usedHandles.size > 0 && branchCount > 0) {
        const expected = new Set<string>();
        for (let i = 0; i < branchCount; i++) expected.add(`branch-${i}`);
        const missing = [...expected].filter((h) => !usedHandles.has(h));
        if (missing.length) {
          errors.push(
            `Fork node '${label}' missing connections for branches: ${missing.sort().join(', ')}`, node.id);
        }
      }
    } else if (nodeType === 'join') {
      const joinType = cfg.joinType ?? 'AND';
      if (!branchCount || branchCount < 2) {
        errors.push(`Join node '${label}' must have at least 2 branches configured`, node.id);
      }

      const incoming = edges.filter((e) => e.target === node.id);
      if (branchCount && incoming.length !== branchCount) {
        errors.push(
          `Join node '${label}' must have ${branchCount} incoming connections (found ${incoming.length})`, node.id);
      }

      const usedHandles = new Set<string>();
      for (const edge of incoming) {
        if (edge.targetHandle && edge.targetHandle.startsWith('branch-')) {
          usedHandles.add(edge.targetHandle);
        }
      }
      if (usedHandles.size > 0 && branchCount > 0) {
        const expected = new Set<string>();
        for (let i = 0; i < branchCount; i++) expected.add(`branch-${i}`);
        const missing = [...expected].filter((h) => !usedHandles.has(h));
        if (missing.length) {
          errors.push(
            `Join node '${label}' missing connections for branches: ${missing.sort().join(', ')}`, node.id);
        }
      }

      const outgoing = edges.filter((e) => e.source === node.id);
      if (outgoing.length !== 1) {
        errors.push(
          `Join node '${label}' must have exactly 1 outgoing connection (found ${outgoing.length})`, node.id);
      }

      if (joinType !== 'AND' && joinType !== 'OR') {
        errors.push(`Join node '${label}' has invalid join type '${joinType}'`, node.id);
      }
    }
  }

  // Check 7 — balanced fork/join
  const forkCount = nodes.filter((n) => getNodeType(n) === 'fork').length;
  const joinCount = nodes.filter((n) => getNodeType(n) === 'join').length;
  if (forkCount !== joinCount) {
    errors.push(
      `Unbalanced Fork/Join: ${forkCount} fork(s) but ${joinCount} join(s)`
    );
  }

  // Check 8 — cycle detection (Kahn's topological sort)
  if (nodes.length > 1 && edges.length > 0) {
    const adjacency = new Map<string, string[]>();
    const inDegree = new Map<string, number>();
    for (const node of nodes) {
      adjacency.set(node.id, []);
      inDegree.set(node.id, 0);
    }
    for (const edge of edges) {
      if (adjacency.has(edge.source) && inDegree.has(edge.target)) {
        adjacency.get(edge.source)!.push(edge.target);
        inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
      }
    }
    const queue: string[] = [];
    for (const [id, deg] of inDegree.entries()) {
      if (deg === 0) queue.push(id);
    }
    let visited = 0;
    while (queue.length > 0) {
      const current = queue.shift()!;
      visited++;
      for (const neighbor of adjacency.get(current) ?? []) {
        const newDeg = (inDegree.get(neighbor) ?? 0) - 1;
        inDegree.set(neighbor, newDeg);
        if (newDeg === 0) queue.push(neighbor);
      }
    }
    if (visited < nodes.length) {
      errors.push(
        'Workflow contains a cycle — stages cannot form a loop. Please remove circular connections.'
      );
    }
  }

  // Check 9 — unique stage names (non-structural only)
  const seenNames = new Map<string, string>();
  for (const node of nodes) {
    const nodeType = getNodeType(node);
    if (STRUCTURAL_NODE_TYPES.has(nodeType)) continue;
    const name = (node.data.label ?? '').trim();
    if (!name) {
      errors.push(`Stage ${node.id} has no name — every stage must have a name`, node.id);
      continue;
    }
    const key = name.toLowerCase();
    if (seenNames.has(key)) {
      errors.push(
        `Duplicate stage name '${name}' — stage names must be unique within a workflow`,
        node.id,
      );
    } else {
      seenNames.set(key, node.id);
    }
  }

  issues.push(...ruleIssues(nodes, edges));
  return issues;
};

/** What the engine needs to be able to run the workflow as drawn. */
const ruleIssues = (nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowIssue[] => {
  const issues: WorkflowIssue[] = [];
  const add = (node: WorkflowNode, message: string) => issues.push({ nodeId: node.id, message });
  const graph = new Map<string, string[]>();
  for (const e of edges) graph.set(e.source, [...(graph.get(e.source) ?? []), e.target]);

  const start = nodes.find((n) => n.data.basic_details?.is_initial_stage === true);
  const reached = new Set(start ? reachable(graph, start.id, null) : nodes.map((n) => n.id));

  for (const node of nodes) {
    const type = getNodeType(node);
    const label = getNodeLabel(node);
    const out = edges.filter((e) => e.source === node.id);

    if (!reached.has(node.id) && edges.some((e) => e.source === node.id || e.target === node.id)) {
      add(node, `'${label}' can never be reached from the first stage`);
    }
    if (!STRUCTURAL_NODE_TYPES.has(type) && out.length > 1) {
      add(node, `Stage '${label}' has ${out.length} ways out. Put a decision (one path) or a split (all paths) after it`);
    }

    if (type === 'decision') {
      if (out.length < 2) add(node, `Decision '${label}' needs at least 2 paths out`);
      const conditional = out.filter((e) => e.branchInfo?.condition?.trim());
      const otherwise = out.length - conditional.length;
      if (out.length >= 2 && otherwise !== 1) {
        add(node, otherwise === 0
          ? `Decision '${label}' needs one "Otherwise" path, for records that match none of the conditions`
          : `Decision '${label}' has ${otherwise} paths without a condition; only the "Otherwise" path may have none`);
      }
      for (const e of conditional) {
        if (!isReadableCondition(e.branchInfo!.condition!)) add(node, `Decision '${label}' has a condition that cannot be read: ${e.branchInfo!.condition}`);
      }
    }

    if (type === 'fork' && out.length >= 2) {
      const joinId = node.data.parallelConfig?.joinStageId;
      const joins = nodes.filter((n) => getNodeType(n) === 'join').map((n) => n.id);
      const sets = out.map((e) => reachable(graph, e.target, null));
      const target = joinId && joins.includes(joinId) ? [joinId] : joins;
      if (joins.length > 0 && !target.some((j) => sets.every((x) => x.includes(j)))) {
        add(node, `Every branch of '${label}' must lead to the same join`);
      }
    }

    const primary = node.data.primary_actions ?? [];
    const secondary = node.data.secondary_actions ?? [];
    const used = [...primary, ...secondary].map((a) => a.stage_status_id);
    if (new Set(used).size < used.length) add(node, `Stage '${label}' has the same action twice`);

    for (const p of node.data.approvalPolicies ?? []) {
      if (p.isActive === false) continue;
      const steps = p.approvalSequence ?? [];
      const listed = p.approverRoleIds.length + p.approverUserIds.length;
      if (p.mode === 'SEQUENTIAL' ? steps.filter((x) => x.roleId || x.userId).length === 0 : listed === 0) {
        add(node, `Stage '${label}' has an approval that names nobody`);
      }
      if (p.mode === 'SEQUENTIAL') {
        const people = steps.flatMap((x) => (x.userId ? [x.userId] : []));
        if (new Set(people).size < people.length) add(node, `Stage '${label}': the same person is in the approval order twice, but can approve only once`);
        if (new Set(steps.map((x) => x.order)).size < steps.length) add(node, `Stage '${label}': two approval steps have the same position`);
      }
      if (p.mode === 'QUORUM' && p.approverRoleIds.length === 0 && listed > 0 && p.requiredCount > listed) {
        add(node, `Stage '${label}' asks for ${p.requiredCount} approvals but names only ${listed} people`);
      }
    }
  }
  return issues;
};
