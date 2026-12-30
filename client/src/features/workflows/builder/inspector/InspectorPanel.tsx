/** Side panel for whatever is selected on the canvas. */
import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { Button, Input, Select } from '@/components/ui';
import type { WorkflowStageStatus } from '@/lib/api/workflowLookups';
import type { JoinNodeData, StageNodeData, WorkflowNodeData } from '../builder.types';
import type { CheckIssue } from '../lib/checks';
import { connect, connectProblem, disconnect, findJoin, setInitial, type AddKind, type Graph } from '../lib/graphOps';
import { KIND_HELP, KIND_LABEL } from '../lib/wording';
import PathEditor from './PathEditor';
import StagePanel, { type StageTab } from './StagePanel';
import { AddButton, Block, IconButton } from './parts';

interface Props {
  workflowId: string;
  siteId: string | null;
  graph: Graph;
  selectedId: string | null;
  issues: CheckIssue[];
  stageStatuses: WorkflowStageStatus[];
  onCommit: (update: (g: Graph) => Graph, key?: string) => void;
  onAdd: (kind: AddKind, where: { edgeId?: string; afterId?: string }) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string | null) => void;
}

export default function InspectorPanel({
  workflowId,
  siteId,
  graph,
  selectedId,
  issues,
  stageStatuses,
  onCommit,
  onAdd,
  onDelete,
  onSelect,
}: Props) {
  const [tab, setTab] = useState<StageTab>('steps');
  const node = graph.nodes.find((n) => n.id === selectedId);

  useEffect(() => {
    setTab('steps');
  }, [selectedId]);

  if (!node) {
    return (
      <div className="p-5 text-sm text-gray-600 space-y-3">
        <h2 className="text-base font-semibold text-gray-900">
          {graph.nodes.length ? 'Nothing selected' : 'Start here'}
        </h2>
        {graph.nodes.length ? (
          <p>Select a stage to set what happens there, who does it, its forms and its time limit.</p>
        ) : (
          <>
            <p>A workflow is a chain of stages. Add the first one: that is where tickets start.</p>
            <Button onClick={() => onAdd('stage', {})}>Add the first stage</Button>
          </>
        )}
      </div>
    );
  }

  const setData = (data: WorkflowNodeData, key?: string) =>
    onCommit(
      (g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === node.id ? { ...n, data } : n)) }),
      key ? `${node.id}:${key}` : undefined,
    );

  const own = issues.filter((i) => i.nodeId === node.id);
  const connections = (
    <Connections graph={graph} nodeId={node.id} onCommit={onCommit} onAdd={onAdd} onSelect={onSelect} />
  );

  return (
    <div className="flex flex-col h-full">
      <header className="flex items-center gap-2 px-4 py-3 border-b border-gray-200">
        <div className="flex-1 min-w-0">
          <h2 className="text-base font-semibold text-gray-900 truncate">{node.data.label || 'No name'}</h2>
          <p className="text-xs text-gray-600">{KIND_HELP[node.type]}</p>
        </div>
        <IconButton label={`Delete ${node.data.label}`} danger onClick={() => onDelete(node.id)}>
          <Trash2 size={15} />
        </IconButton>
        <IconButton label="Close panel" onClick={() => onSelect(null)}>
          <X size={16} />
        </IconButton>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pb-24">
        {/* The bottom space keeps the last control clear of the chat button. */}
        {own.length > 0 && (
          <ul className="mt-3 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 space-y-1 text-xs">
            {own.map((i) => (
              <li key={i.id} className={i.severity === 'error' ? 'text-red-700' : 'text-amber-800'}>
                <span className="font-semibold">{i.severity === 'error' ? 'Fix: ' : 'Check: '}</span>
                {i.message}
              </li>
            ))}
          </ul>
        )}

        {node.type === 'stage' ? (
          <StagePanel
            // A new stage starts with fresh open/closed sections.
            key={node.id}
            workflowId={workflowId}
            siteId={siteId}
            data={node.data as StageNodeData}
            stageStatuses={stageStatuses}
            onChange={setData}
            onMakeStart={() => onCommit((g) => ({ ...g, nodes: setInitial(g.nodes, node.id) }))}
            connections={connections}
            tab={tab}
            onTabChange={setTab}
          />
        ) : (
          <>
            <section className="py-4 border-b border-gray-100">
              <Input
                label="Name"
                aria-label="Name"
                value={node.data.label}
                maxLength={100}
                onChange={(e) => setData({ ...node.data, label: e.target.value }, 'label')}
              />
            </section>

            {node.type === 'decision' && (
              <Block title="Paths" hint="Checked from top to bottom. The first rule that matches wins.">
                <PathEditor
                  graph={graph}
                  decisionId={node.id}
                  onChange={(u, key) => onCommit(u, key ? `${node.id}:${key}` : undefined)}
                />
              </Block>
            )}

            {node.type === 'join' && (
              <Block title="Continue when">
                <Select
                  aria-label="Continue when"
                  value={(node.data as JoinNodeData).joinType}
                  onChange={(e) =>
                    setData({ ...(node.data as JoinNodeData), joinType: e.target.value as JoinNodeData['joinType'] })
                  }
                  options={[
                    { value: 'AND', label: 'Every branch is finished' },
                    { value: 'OR', label: 'The first branch is finished' },
                  ]}
                />
              </Block>
            )}

            <Block
              title={node.type === 'fork' ? 'Branches' : node.type === 'decision' ? 'Goes to' : 'What comes next'}
              hint={
                node.type === 'fork'
                  ? findJoin(graph, node.id)
                    ? 'All of these start together.'
                    : `Each branch must lead to a "${KIND_LABEL.join}".`
                  : undefined
              }
            >
              {connections}
            </Block>
          </>
        )}
      </div>
    </div>
  );
}

function Connections({
  graph,
  nodeId,
  onCommit,
  onAdd,
  onSelect,
}: Pick<Props, 'graph' | 'onCommit' | 'onAdd' | 'onSelect'> & { nodeId: string }) {
  const node = graph.nodes.find((n) => n.id === nodeId)!;
  const out = graph.edges.filter((e) => e.source === nodeId);
  const single = node.type === 'stage' || node.type === 'join';
  const targets = graph.nodes.filter((n) => connectProblem(graph, nodeId, n.id) === null);
  const word = node.type === 'fork' ? 'branch' : node.type === 'decision' ? 'path' : 'stage';

  return (
    <>
      {out.length === 0 && (
        <p className="text-sm text-gray-600">
          {node.type === 'stage' ? 'Nothing. The ticket is completed after this stage.' : 'Nothing yet.'}
        </p>
      )}
      <ul className="space-y-1.5">
        {out.map((e) => {
          const label = graph.nodes.find((n) => n.id === e.target)?.data.label || 'No name';
          return (
            <li key={e.id} className="flex items-center rounded-lg border border-gray-200 pl-3 pr-1 py-1">
              <button
                type="button"
                className="flex-1 min-w-0 text-left text-sm text-gray-900 truncate hover:underline"
                onClick={() => onSelect(e.target)}
              >
                {label}
              </button>
              <IconButton label={`Remove the arrow to ${label}`} danger onClick={() => onCommit((g) => disconnect(g, e.id))}>
                <Trash2 size={13} />
              </IconButton>
            </li>
          );
        })}
      </ul>
      <AddButton
        label={out.length && single ? 'Add a stage in between' : `Add a ${word}`}
        onClick={() => onAdd('stage', { afterId: nodeId })}
      />
      {/* A stage has one arrow out, so linking to an existing node is only
          offered while it has none. */}
      {targets.length > 0 && (!single || out.length === 0) && (
        <Select
          aria-label="Connect to an existing stage"
          value=""
          onChange={(e) => e.target.value && onCommit((g) => connect(g, nodeId, e.target.value))}
          options={[
            { value: '', label: 'Or connect to…' },
            ...targets.map((t) => ({ value: t.id, label: t.data.label || 'No name' })),
          ]}
        />
      )}
    </>
  );
}
