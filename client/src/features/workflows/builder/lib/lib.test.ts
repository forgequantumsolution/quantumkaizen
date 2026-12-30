import { describe, expect, it } from 'vitest';
import type { WorkflowStageStatus } from '@/lib/api/workflowLookups';
import { deserializeFlow, hasSavedPositions, serializeFlow } from '../builder.serializer';
import type { DecisionNodeData, EmbeddedApprovalPolicy, ForkNodeData, StageNodeData } from '../builder.types';
import * as A from './actions';
import { checkGraph } from './checks';
import * as C from './conditions';
import { diffWorkflows } from './diff';
import * as G from './graphOps';
import * as S from './simulate';
import { buildTemplate, TEMPLATES } from './templates';
import { summarisePolicy } from './wording';

const st = (id: string, behavior: WorkflowStageStatus['behavior']): WorkflowStageStatus => ({
  id,
  name: id,
  behavior,
  isDeleted: false,
});
const FWD = st('Approve', 'FORWARD');
const REJ = st('Reject', 'REJECT');
const RET = st('Return', 'RETURN');
const HOLD = st('Hold', 'HOLD');
const RESUME = st('Resume', 'UNHOLD');
const ALL = [FWD, REJ, RET, HOLD, RESUME];

const stage = (over: Partial<StageNodeData> = {}): StageNodeData => ({
  label: 'S',
  primary_actions: [],
  secondary_actions: [],
  approvalPolicies: [],
  ...over,
});
const policy = (over: Partial<EmbeddedApprovalPolicy> = {}) => ({
  ...A.emptyPolicy('primary', 0),
  approverRoleIds: ['qa'],
  ...over,
});
const empty: G.Graph = { nodes: [], edges: [] };
/** A → B → C, each with a forward action. */
const chain = () => {
  let g: G.Graph = empty;
  for (let i = 0; i < 3; i++) g = G.add(g, 'stage', {}, FWD);
  return g;
};
const byLabel = (g: G.Graph, l: string) => g.nodes.find((n) => n.data.label === l)!;
const arrows = (g: G.Graph) =>
  g.edges
    .map((e) => [e.source, e.target].map((id) => g.nodes.find((n) => n.id === id)!.data.label).join('>'))
    .sort();
const errors = (g: G.Graph) => checkGraph(g).filter((i) => i.severity === 'error').map((i) => i.message);

describe('actions', () => {
  const three = () => {
    let d = stage();
    for (const s of [FWD, REJ, RET]) d = A.addAction(d, 'primary', s);
    return { ...d, approvalPolicies: [policy({ actionIndex: 0 }), policy({ actionIndex: 2, approverRoleIds: ['r2'] })] };
  };
  const owner = (d: StageNodeData) =>
    Object.fromEntries(
      A.actionRefs(d).map((r) => [r.action.stage_status_id, A.policyAt(d, r.kind, r.index)?.approverRoleIds[0]]),
    );

  it('removes the action and its approval together, keeping the others matched', () => {
    const d = A.removeAction(three(), 'primary', 0);
    expect(owner(d)).toEqual({ Reject: undefined, Return: 'r2' });
    expect(d.approvalPolicies).toHaveLength(1);
  });
  it('removing an action without approval still re-matches later ones', () => {
    expect(owner(A.removeAction(three(), 'primary', 1))).toEqual({ Approve: 'qa', Return: 'r2' });
  });
  it('keeps approvals with their action on reorder and on moving group', () => {
    const want = { Approve: 'qa', Reject: undefined, Return: 'r2' };
    expect(owner(A.moveAction(three(), { kind: 'primary', index: 2 }, { kind: 'primary', index: 0 }))).toEqual(want);
    const moved = A.moveAction(three(), { kind: 'primary', index: 0 }, { kind: 'secondary', index: 0 });
    expect(owner(moved)).toEqual(want);
    expect(moved.secondary_actions).toHaveLength(1);
  });
  it('does not add the same action twice', () => {
    expect(A.addAction(three(), 'secondary', FWD).secondary_actions).toHaveLength(0);
    expect(A.unusedStatuses(three(), ALL).map((s) => s.id)).toEqual(['Hold', 'Resume']);
  });
  it('shares the stage rule and leaves an action with its own rule alone', () => {
    let d = stage();
    for (const s of [FWD, REJ, RET]) d = A.addAction(d, 'primary', s);
    const ref = (i: number) => A.actionRefs(d)[i]!;
    d = A.setNeedsApproval(d, ref(0), true);
    d = A.setStagePolicy(d, policy());
    d = A.setNeedsApproval(d, ref(1), true);
    expect(A.policyAt(d, 'primary', 1)?.approverRoleIds).toEqual(['qa']);
    d = A.setOwnPolicy(d, ref(1), policy({ approverRoleIds: ['head'] }));
    d = A.setStagePolicy(d, policy({ approverRoleIds: ['new'] }));
    expect(owner(d)).toEqual({ Approve: 'new', Reject: 'head', Return: undefined });
    expect(A.hasOwnPolicy(d, ref(1))).toBe(true);
    d = A.followStagePolicy(d, ref(1));
    expect(A.hasOwnPolicy(d, ref(1))).toBe(false);
    expect(owner(d).Reject).toBe('new');
  });
});

describe('conditions', () => {
  it.each([
    [{ variable: 'priority', op: '==', value: 'High' }, "${priority} == 'High'"],
    [{ variable: 'form.batch_size', op: '>=', value: '10' }, '${form.batch_size} >= 10'],
    [{ variable: 'department', op: '!=', value: "Women's health" }, "${department} != 'Women's health'"],
  ] as const)('round-trips %j', (c, text) => {
    expect(C.formatCondition(c)).toBe(text);
    expect(C.parseCondition(text)).toEqual(c);
  });
  it('finds unfinished rules', () => {
    expect(C.conditionProblem("${priority} == ''")).toMatch(/no value/);
    expect(C.conditionProblem("${priority} > 'High'")).toMatch(/number/);
    expect(C.conditionProblem("${priority} == 'High'")).toBeNull();
  });
  it('compares numbers as numbers', () => {
    expect(C.evaluateCondition('${form.n} > 9', { 'form.n': '10' })).toBe(true);
    expect(C.evaluateCondition('${form.n} > 9', { 'form.n': '' })).toBe(false);
  });
});

describe('graph edits', () => {
  it('chains new stages and makes the first one the start', () => {
    const g = chain();
    expect(arrows(g)).toEqual(['New stage 2>New stage 3', 'New stage>New stage 2']);
    expect(g.nodes.filter((n) => (n.data as StageNodeData).is_initial_stage)).toHaveLength(1);
    expect(errors(g)).toEqual([]);
  });
  it('inserts on an arrow and moves what follows down', () => {
    const g = chain();
    const before = byLabel(g, 'New stage 2').position.y;
    const r = G.add(g, 'stage', { edgeId: g.edges[0]!.id }, FWD);
    expect(arrows(r)).toEqual(['New stage 2>New stage 3', 'New stage 4>New stage 2', 'New stage>New stage 4']);
    expect(byLabel(r, 'New stage 2').position.y).toBe(before + G.ROW);
  });
  it('adds parallel work already wired and valid', () => {
    const g = chain();
    const r = G.add(g, 'parallel', { edgeId: g.edges[0]!.id }, FWD);
    expect(errors(r)).toEqual([]);
    const more = G.add(r, 'stage', { afterId: r.selectId! }, FWD);
    expect(errors(more)).toEqual([]);
    const fork = more.nodes.find((n) => n.type === 'fork')!;
    expect((G.withBranchCounts(more).find((n) => n.id === fork.id)!.data as ForkNodeData).branchCount).toBe(3);
  });
  it('adds a choice with an Otherwise path and only the rule left to fill in', () => {
    const g = chain();
    const r = G.add(g, 'decision', { edgeId: g.edges[0]!.id }, FWD);
    expect(errors(r)).toEqual([expect.stringMatching(/the rule has no value/)]);
  });
  it('joins the neighbours when a node is removed, and passes the start on', () => {
    const g = chain();
    expect(arrows(G.removeNode(g, byLabel(g, 'New stage 2').id))).toEqual(['New stage>New stage 3']);
    const r = G.removeNode(g, byLabel(g, 'New stage').id);
    expect((byLabel(r, 'New stage 2').data as StageNodeData).is_initial_stage).toBe(true);
  });
  it('refuses loops, repeats and self-links', () => {
    const g = chain();
    const [a, , c] = g.nodes.map((n) => n.id) as [string, string, string];
    expect(G.connectProblem(g, c, a)).toBe('loop');
    expect(G.connectProblem(g, a, a)).toBe('same');
    expect(G.connectProblem(g, a, g.nodes[1]!.id)).toBe('duplicate');
    expect(G.connect(g, c, a).edges).toHaveLength(2);
  });
});

describe('checks', () => {
  const patch = (g: G.Graph, label: string, data: Partial<StageNodeData>): G.Graph => ({
    ...g,
    nodes: g.nodes.map((n) => (n.data.label === label ? { ...n, data: { ...n.data, ...data } as StageNodeData } : n)),
  });
  it('reports structure problems on the right node', () => {
    const g = chain();
    const split = G.connect(g, g.nodes[0]!.id, g.nodes[2]!.id);
    expect(checkGraph(split).find((i) => /arrows going out/.test(i.message))?.nodeId).toBe(g.nodes[0]!.id);
    expect(errors(patch(g, 'New stage 2', { label: 'new stage 3' })).filter((m) => /also called/.test(m))).toHaveLength(2);
    expect(errors(patch(g, 'New stage', { is_initial_stage: false }))).toContain('Choose the stage where tickets start.');
    const loop = { ...g, edges: [...g.edges, { id: 'x', source: g.nodes[2]!.id, target: g.nodes[0]!.id }] };
    expect(errors(loop).join()).toMatch(/form a loop/);
  });
  it('reports a branch that never comes back together', () => {
    const r = G.add(chain(), 'parallel', {}, FWD);
    const join = r.nodes.find((n) => n.type === 'join')!;
    const g = { ...r, edges: r.edges.filter((e) => e.target !== join.id) };
    expect(errors(g).filter((m) => /never reaches/.test(m))).toHaveLength(2);
  });
  it('separates errors from warnings on actions', () => {
    const g = chain();
    expect(errors(patch(g, 'New stage 2', { primary_actions: [] })).join()).toMatch(/no actions/);
    const holdOnly = checkGraph(patch(g, 'New stage 2', { primary_actions: [A.makeAction(HOLD)] }));
    expect(holdOnly.find((i) => /moves the ticket forward/.test(i.message))?.severity).toBe('warning');
    expect(errors(patch(g, 'New stage 2', { approvalPolicies: [A.emptyPolicy('primary', 0)] })).join()).toMatch(/nobody is chosen/);
    expect(
      errors(patch(g, 'New stage 2', { approvalPolicies: [policy({ mode: 'QUORUM', requiredCount: 3, approverRoleIds: [], approverUserIds: ['u'] })] })).join(),
    ).toMatch(/needs 3 approvals but lists 1/);
    expect(errors(patch(g, 'New stage 2', { secondary_actions: [A.makeAction(FWD)] })).join()).toMatch(/twice/);
  });
});

describe('diff', () => {
  it('is empty for the same graph, and ignores moving things around', () => {
    const g = chain();
    const moved = { ...g, nodes: g.nodes.map((n) => ({ ...n, position: { x: 5, y: 5 } })) };
    expect(diffWorkflows(g, moved)).toEqual([]);
  });
  it('lists additions, removals and changes', () => {
    const g = chain();
    let next: G.Graph = G.removeNode(g, g.nodes[2]!.id);
    next = G.add(next, 'stage', { afterId: g.nodes[1]!.id }, FWD);
    next = {
      ...next,
      nodes: next.nodes.map((n) =>
        n.id === g.nodes[0]!.id
          ? { ...n, data: { ...A.setNeedsApproval(n.data as StageNodeData, A.actionRefs(n.data as StageNodeData)[0]!, true), label: 'Intake' } }
          : n,
      ),
    };
    const out = diffWorkflows(g, next, { role: () => 'QA', user: () => undefined });
    expect(out.map((c) => c.kind)).toEqual(expect.arrayContaining(['changed']));
    const intake = out.find((c) => c.title.includes('Intake'))!;
    expect(intake.details).toEqual(['Renamed from "New stage"', '"Approve" now needs approval. Any one person: nobody chosen yet']);
  });
  it('reports reordered actions once', () => {
    const d = A.addAction(A.addAction(stage(), 'primary', FWD), 'primary', REJ);
    const one = (data: StageNodeData): G.Graph => ({ nodes: [{ id: 'a', type: 'stage', position: { x: 0, y: 0 }, data }], edges: [] });
    const swapped = A.moveAction(d, { kind: 'primary', index: 0 }, { kind: 'primary', index: 1 });
    expect(diffWorkflows(one(d), one(swapped))[0]?.details).toEqual(['Order of the actions changed']);
  });
});

describe('test run', () => {
  const at = (g: G.Graph, s: S.SimState) => s.at.map((t) => g.nodes.find((n) => n.id === t.stageId)!.data.label);
  const go = (g: G.Graph, s: S.SimState, l: string, b: WorkflowStageStatus['behavior']) => S.act(g, s, byLabel(g, l).id, b);

  it('walks to completion, with return and hold on the way', () => {
    const g = chain();
    let s = S.startSimulation(g);
    s = go(g, s, 'New stage', 'FORWARD');
    s = go(g, s, 'New stage 2', 'RETURN');
    expect(at(g, s)).toEqual(['New stage']);
    s = go(g, s, 'New stage', 'HOLD');
    expect(go(g, s, 'New stage', 'FORWARD')).toBe(s);
    s = go(g, s, 'New stage', 'UNHOLD');
    for (const l of ['New stage', 'New stage 2', 'New stage 3']) s = go(g, s, l, 'FORWARD');
    expect(s.status).toBe('completed');
  });
  it('waits for every parallel branch', () => {
    const c = chain();
    const g = G.add(c, 'parallel', { edgeId: c.edges[0]!.id }, FWD);
    let s = go(g, S.startSimulation(g), 'New stage', 'FORWARD');
    const [x, y] = at(g, s) as [string, string];
    s = go(g, s, x, 'FORWARD');
    expect(at(g, s)).toEqual([y]);
    expect(s.status).toBe('open');
    s = go(g, s, y, 'FORWARD');
    expect(at(g, s)).toEqual(['New stage 2']);
  });
  it('asks before choosing a path, then follows the rule or Otherwise', () => {
    const c = chain();
    const r = G.add(c, 'decision', { edgeId: c.edges[0]!.id }, FWD);
    const g = { ...r, edges: r.edges.map((e) => (e.data?.condition ? { ...e, data: { ...e.data, condition: "${priority} == 'High'" } } : e)) };
    const s = go(g, S.startSimulation(g), 'New stage', 'FORWARD');
    expect(s.asking?.variables).toEqual(['priority']);
    expect(at(g, S.answer(g, s, { priority: 'High' }))).toEqual(['New stage 4']);
    expect(at(g, S.answer(g, s, { priority: 'Low' }))).toEqual(['New stage 2']);
  });
  it('stops on rejection', () => {
    const g = chain();
    expect(go(g, S.startSimulation(g), 'New stage', 'REJECT').status).toBe('rejected');
  });
});

describe('templates', () => {
  it.each(TEMPLATES.filter((t) => t.stages.length))('$name only lacks approvers', (t) => {
    const g = buildTemplate(t, ALL);
    const left = errors(g);
    expect(left).toHaveLength(t.stages.filter((s) => s.approval).length);
    expect(left.every((m) => /nobody is chosen/.test(m))).toBe(true);
  });
});

describe('serializer', () => {
  it('round-trips positions, unknown keys and approval order', () => {
    const c = chain();
    const r = G.add(c, 'parallel', { edgeId: c.edges[0]!.id }, FWD);
    const g = {
      ...r,
      nodes: r.nodes.map((n) => ({ ...n, data: { ...n.data, additional_data: { future: 1 } } })),
    };
    const wire = serializeFlow(g.nodes, g.edges);
    expect(hasSavedPositions(wire.nodes)).toBe(true);
    const back = deserializeFlow(wire.nodes, wire.edges);
    expect(back.nodes.map((n) => n.position)).toEqual(g.nodes.map((n) => n.position));
    expect(back.nodes.every((n) => n.data.additional_data?.future === 1)).toBe(true);
    expect(diffWorkflows(g, back)).toEqual([]);
  });
  it('sends what the server accepts', () => {
    const c = chain();
    const g = G.add(c, 'decision', { edgeId: c.edges[0]!.id }, FWD);
    const first = g.nodes[0]!;
    (first.data as StageNodeData).approvalPolicies = [policy({ approvalSequence: null })];
    const wire = serializeFlow(g.nodes, g.edges);
    expect(wire.nodes.find((n) => n.type === 'decision')!.data.parallelConfig).toEqual({ branchCount: 2, splitType: 'XOR' });
    expect(wire.nodes[0]!.data.approvalPolicies![0]!.approvalSequence).toBeUndefined();
    const fork = serializeFlow([{ id: 'f', type: 'fork', position: { x: 0, y: 0 }, data: { label: 'P', branchCount: 9, splitType: 'AND', joinStageId: null } as ForkNodeData }], []);
    expect(fork.nodes[0]!.data.parallelConfig).toEqual({ branchCount: 0, splitType: 'AND', joinStageId: undefined });
    expect((deserializeFlow(wire.nodes, wire.edges).nodes.find((n) => n.type === 'decision')!.data as DecisionNodeData).branchCount).toBe(2);
  });
});

describe('wording', () => {
  it('summarises who approves', () => {
    const names = { role: () => 'QA', user: () => 'Asha' };
    expect(summarisePolicy(policy({ mode: 'ALL_REQUIRED', approverUserIds: ['u'] }), names)).toBe('Everyone listed: QA and Asha');
    expect(
      summarisePolicy(policy({ mode: 'SEQUENTIAL', approvalSequence: [{ order: 2, userId: 'u' }, { order: 1, roleId: 'q' }] }), names),
    ).toBe('One after another: QA, then Asha');
  });
});
