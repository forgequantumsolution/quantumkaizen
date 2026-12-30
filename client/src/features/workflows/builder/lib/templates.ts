/** Starting points for a new workflow, built from the site's own actions. */
import type { StageActionBehavior } from '@/lib/api/workflow';
import type { WorkflowStageStatus } from '@/lib/api/workflowLookups';
import { emptyPolicy, makeAction } from './actions';
import { ROW, type Graph } from './graphOps';
import type { StageNodeData, WorkflowFlowNode } from '../builder.types';

interface TemplateStage {
  name: string;
  description: string;
  /** Moving on from this stage needs an approval. Approvers are left empty:
   *  the builder asks for them before the workflow can be published. */
  approval?: boolean;
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  summary: string;
  stages: TemplateStage[];
}

export const TEMPLATES: WorkflowTemplate[] = [
  { id: 'blank', name: 'Blank', summary: 'Start from an empty page.', stages: [] },
  {
    id: 'capa',
    name: 'CAPA',
    summary: 'Investigate, plan, act, then check that it worked.',
    stages: [
      { name: 'Initiation', description: 'Describe the problem and its source.' },
      { name: 'Investigation', description: 'Find the root cause.' },
      { name: 'Action plan', description: 'Agree the corrective and preventive actions.', approval: true },
      { name: 'Implementation', description: 'Carry out the actions and attach evidence.' },
      { name: 'Effectiveness check', description: 'Confirm the problem has not come back.', approval: true },
      { name: 'Closure', description: 'Final review and close.', approval: true },
    ],
  },
  {
    id: 'deviation',
    name: 'Deviation',
    summary: 'Record, assess, investigate and close.',
    stages: [
      { name: 'Report', description: 'Record what happened and any immediate action.' },
      { name: 'Impact assessment', description: 'Assess the effect on product and patients.' },
      { name: 'Investigation', description: 'Find the root cause.' },
      { name: 'QA review', description: 'Review the investigation and conclusions.', approval: true },
      { name: 'Closure', description: 'Final review and close.', approval: true },
    ],
  },
  {
    id: 'change-control',
    name: 'Change control',
    summary: 'Assess and approve a change before it is made.',
    stages: [
      { name: 'Change request', description: 'Describe the change and why it is needed.' },
      { name: 'Impact assessment', description: 'Assess the effect on quality, validation and documents.' },
      { name: 'Change approval', description: 'Approve the change before work starts.', approval: true },
      { name: 'Implementation', description: 'Make the change.' },
      { name: 'Verification', description: 'Confirm the change was made as approved.' },
      { name: 'Closure', description: 'Final review and close.', approval: true },
    ],
  },
  {
    id: 'document-review',
    name: 'Document review',
    summary: 'Write, review and approve a document.',
    stages: [
      { name: 'Drafting', description: 'Write or update the document.' },
      { name: 'Review', description: 'Check the content.', approval: true },
      { name: 'Approval', description: 'Approve the document for use.', approval: true },
    ],
  },
];

export const buildTemplate = (t: WorkflowTemplate, statuses: WorkflowStageStatus[]): Graph => {
  const pick = (b: StageActionBehavior) => statuses.find((s) => !s.isDeleted && s.behavior === b);
  const [forward, back, reject] = [pick('FORWARD'), pick('RETURN'), pick('REJECT')];

  const nodes: WorkflowFlowNode[] = t.stages.map((s, i) => {
    const primary = forward ? [forward] : [];
    const secondary = [...(i > 0 && back ? [back] : []), ...(s.approval && reject ? [reject] : [])];
    const data: StageNodeData = {
      label: s.name,
      is_initial_stage: i === 0,
      email_notification: false,
      primary_actions: primary.map((x) => ({ ...makeAction(x), type: 'primary' })),
      secondary_actions: secondary.map((x) => ({ ...makeAction(x), type: 'secondary' })),
      approvalPolicies: s.approval && forward ? [emptyPolicy('primary', 0)] : [],
      formBindings: [],
      sla: null,
      childTriggers: [],
      additional_data: { description: s.description },
    };
    return { id: `stage-${i + 1}`, type: 'stage', position: { x: 0, y: i * ROW }, data };
  });
  const edges = nodes.slice(1).map((n, i) => ({
    id: `edge-${i + 1}`,
    source: nodes[i]!.id,
    target: n.id,
    sourceHandle: null,
    targetHandle: null,
    data: {},
  }));
  return { nodes, edges };
};
