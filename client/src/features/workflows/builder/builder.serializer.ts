import type { BuilderEdge, BuilderNode } from '@/lib/api/workflow';
import type {
  WorkflowFlowNode,
  WorkflowFlowEdge,
  StageNodeData,
  ForkNodeData,
  JoinNodeData,
  DecisionNodeData,
  NodeAdditionalData,
} from './builder.types';

// Used when a node has no saved position. Read-only views run the automatic
// layout anyway; the builder does so only when a position is missing.
const DEFAULT_POS = { x: 0, y: 0 };

const savedPosition = (n: BuilderNode): { x: number; y: number } | null => {
  const p = n.data.additional_data?.position as { x?: unknown; y?: unknown } | undefined;
  return typeof p?.x === 'number' && typeof p?.y === 'number' ? { x: p.x, y: p.y } : null;
};

/** True when every node was saved with a position, so no layout is needed. */
export const hasSavedPositions = (serverNodes: BuilderNode[]): boolean =>
  serverNodes.length > 0 && serverNodes.every((n) => savedPosition(n) !== null);

/**
 * Convert backend `flow_json` payload to canvas nodes/edges.
 */
export const deserializeFlow = (
  serverNodes: BuilderNode[],
  serverEdges: BuilderEdge[],
): { nodes: WorkflowFlowNode[]; edges: WorkflowFlowEdge[] } => {
  const nodes: WorkflowFlowNode[] = serverNodes.map((n) => {
    const kind = (n.data.nodeType ?? n.type ?? 'stage').toLowerCase();
    const position = savedPosition(n) ?? DEFAULT_POS;
    const additional_data = n.data.additional_data as NodeAdditionalData | undefined;
    if (kind === 'fork') {
      const cfg = n.data.parallelConfig ?? {};
      const data: ForkNodeData = {
        label: n.data.label,
        additional_data,
        branchCount: cfg.branchCount ?? 2,
        splitType: cfg.splitType ?? 'AND',
        joinStageId: cfg.joinStageId ?? null,
      };
      return { id: n.id, type: 'fork', position, data };
    }
    if (kind === 'join') {
      const cfg = n.data.parallelConfig ?? {};
      const data: JoinNodeData = {
        label: n.data.label,
        additional_data,
        branchCount: cfg.branchCount ?? 2,
        joinType: cfg.joinType ?? 'AND',
      };
      return { id: n.id, type: 'join', position, data };
    }
    if (kind === 'decision') {
      const cfg = n.data.parallelConfig ?? {};
      const data: DecisionNodeData = {
        label: n.data.label,
        additional_data,
        branchCount: cfg.branchCount ?? 2,
      };
      return { id: n.id, type: 'decision', position, data };
    }
    const data: StageNodeData = {
      label: n.data.label,
      additional_data,
      is_initial_stage: n.data.basic_details?.is_initial_stage ?? false,
      email_notification: n.data.basic_details?.email_notification ?? false,
      primary_actions: n.data.primary_actions ?? [],
      secondary_actions: n.data.secondary_actions ?? [],
      persistedStageId: n.data.persistedStageId,
      // Phase 3.5+ embedded policy intents.
      formBindings: n.data.formBindings ?? [],
      sla: n.data.sla ?? null,
      approvalPolicies: n.data.approvalPolicies ?? [],
      // Phase 6 — child-workflow triggers.
      childTriggers: n.data.childTriggers ?? [],
    };
    return { id: n.id, type: 'stage', position, data };
  });

  const edges: WorkflowFlowEdge[] = serverEdges.map((e, idx) => ({
    id: e.id ?? `edge-${idx}`,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? null,
    targetHandle: e.targetHandle ?? null,
    label: e.branchInfo?.branchName ?? e.label,
    data: {
      branchName: e.branchInfo?.branchName,
      condition: e.branchInfo?.condition,
      order: e.branchInfo?.order,
    },
  }));

  return { nodes, edges };
};

/**
 * Convert canvas state to backend `flow_json` payload. Positions travel in
 * `additional_data.position`; branch counts are always taken from the arrows.
 */
export const serializeFlow = (
  nodes: WorkflowFlowNode[],
  edges: WorkflowFlowEdge[],
): { nodes: BuilderNode[]; edges: BuilderEdge[] } => {
  const outCount = (id: string) => edges.filter((e) => e.source === id).length;
  const inCount = (id: string) => edges.filter((e) => e.target === id).length;
  const kindOf = new Map(nodes.map((n) => [n.id, n.type]));

  const out: BuilderNode[] = nodes.map((n) => {
    const kind = n.type ?? 'stage';
    const additional_data = {
      ...(n.data.additional_data ?? {}),
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    };
    if (kind === 'fork') {
      const d = n.data as ForkNodeData;
      return {
        id: n.id,
        type: 'fork',
        data: {
          label: d.label,
          nodeType: 'fork',
          additional_data,
          parallelConfig: {
            branchCount: outCount(n.id),
            splitType: d.splitType,
            // The server accepts a string or nothing here, never null.
            joinStageId: d.joinStageId ?? undefined,
          },
        },
      };
    }
    if (kind === 'join') {
      const d = n.data as JoinNodeData;
      return {
        id: n.id,
        type: 'join',
        data: {
          label: d.label,
          nodeType: 'join',
          additional_data,
          parallelConfig: {
            branchCount: inCount(n.id),
            joinType: d.joinType,
          },
        },
      };
    }
    if (kind === 'decision') {
      const d = n.data as DecisionNodeData;
      return {
        id: n.id,
        type: 'decision',
        data: {
          label: d.label,
          nodeType: 'decision',
          additional_data,
          parallelConfig: { branchCount: outCount(n.id), splitType: 'XOR' },
        },
      };
    }
    const d = n.data as StageNodeData;
    return {
      id: n.id,
      type: 'stage',
      data: {
        label: d.label,
        nodeType: 'stage',
        additional_data,
        basic_details: {
          is_initial_stage: d.is_initial_stage ?? false,
          email_notification: d.email_notification ?? false,
        },
        primary_actions: (d.primary_actions ?? []).map((a) => ({
          stage_status_id: a.stage_status_id,
          // Display-only; lets a reloaded draft show the action names.
          stage_status_name: a.stage_status_name,
          behavior: a.behavior,
          type: 'primary' as const,
          action_criteria_id: a.action_criteria_id ?? null,
          roles_id: a.roles_id ?? [],
          employees_id: a.employees_id ?? [],
        })),
        secondary_actions: (d.secondary_actions ?? []).map((a) => ({
          stage_status_id: a.stage_status_id,
          // Display-only; lets a reloaded draft show the action names.
          stage_status_name: a.stage_status_name,
          behavior: a.behavior,
          type: 'secondary' as const,
          action_criteria_id: a.action_criteria_id ?? null,
          roles_id: a.roles_id ?? [],
          employees_id: a.employees_id ?? [],
        })),
        // Phase 3.5+ embedded policy intents — passed through verbatim.
        formBindings: d.formBindings ?? [],
        sla: d.sla ?? null,
        approvalPolicies: (d.approvalPolicies ?? []).map((p) => ({
          ...p,
          // The server sends null for "no order" but only accepts it missing.
          approvalSequence: p.approvalSequence ?? undefined,
        })),
        // childWorkflowName is display-only: kept so a reloaded draft can show
        // it; the server ignores it on publish.
        childTriggers: (d.childTriggers ?? []).map((t, idx) => ({
          childWorkflowId: t.childWorkflowId,
          childWorkflowName: t.childWorkflowName,
          triggerMode: t.triggerMode ?? 'MANUAL',
          isBlocking: t.isBlocking ?? false,
          allowMultiple: t.allowMultiple ?? false,
          order: t.order ?? idx,
        })),
      },
    };
  });

  const outEdges: BuilderEdge[] = edges.map((e, idx) => ({
    source: e.source,
    target: e.target,
    // Numbered branch handles go stale when a branch is added or removed, and
    // the server rejects a gap in the numbering. The arrows alone are enough.
    sourceHandle:
      kindOf.get(e.source) === 'fork' || typeof e.sourceHandle !== 'string' ? null : e.sourceHandle,
    targetHandle:
      kindOf.get(e.target) === 'join' || typeof e.targetHandle !== 'string' ? null : e.targetHandle,
    label: typeof e.label === 'string' ? e.label : undefined,
    branchInfo: {
      branchName: e.data?.branchName,
      condition: e.data?.condition,
      order: e.data?.order ?? idx,
    },
  }));

  return { nodes: out, edges: outEdges };
};
