import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Dropdown, type MenuProps } from 'antd';
import { ArrowLeft, Clock, Edit3, History, MoreHorizontal, MousePointerClick, Workflow as WorkflowIcon } from 'lucide-react';
import toast from 'react-hot-toast';
import { Card, Button, Spinner, EmptyState } from '@/components/ui';
import PageContainer from '@/components/layout/PageContainer';
import { cn, formatDate, displayWorkflowName } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import {
  useSetWorkflowStatus,
  useSoftDeleteWorkflow,
  useWorkflow,
  workflowErrorMessage,
  workflowKeys,
} from '@/lib/api/workflow';
import { useActionCriteria } from '@/lib/api/workflowLookups';
import { useConfirmDelete } from '@/components/shared/useConfirmDelete';
import WorkflowStatusBadge from './shared/WorkflowStatusBadge';
import WorkflowNameModal, { type NameModalTarget } from './shared/WorkflowNameModal';
import { StageInsights, VersionHistory } from './WorkflowHistory';
import WorkflowStageDetails from './WorkflowStageDetails';
import { deserializeFlow, hasSavedPositions } from './builder/builder.serializer';
import { layoutGraph } from './builder/layout';
import JsPlumbCanvas from './builder/JsPlumbCanvas';

const VIEWS = [
  { id: 'diagram', label: 'Diagram', icon: WorkflowIcon },
  { id: 'history', label: 'Version history', icon: History },
  { id: 'insights', label: 'Time per stage', icon: Clock },
];

export default function WorkflowDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canUpdate = hasPermission('workflow.update');
  const canCreate = hasPermission('workflow.create');
  const canDelete = hasPermission('workflow.delete');

  const { data, isLoading, error } = useWorkflow(id);
  const softDelete = useSoftDeleteWorkflow();
  const setStatus = useSetWorkflowStatus(id);
  const confirmDelete = useConfirmDelete();
  const { data: criteria } = useActionCriteria();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState('diagram');
  const [nameModal, setNameModal] = useState<NameModalTarget | null>(null);

  const criteriaName = useMemo(() => {
    const map = new Map((criteria ?? []).map((c) => [c.id, c.name]));
    return (cid?: string | null) => (cid ? map.get(cid) : undefined);
  }, [criteria]);

  const flowJson = useMemo(() => data?.flow_json ?? { nodes: [], edges: [] }, [data]);

  // Older versions were saved without positions and need an automatic layout.
  const { nodes, edges } = useMemo(() => {
    const { nodes: n, edges: e } = deserializeFlow(flowJson.nodes, flowJson.edges);
    return { nodes: hasSavedPositions(flowJson.nodes) ? n : layoutGraph(n, e, { direction: 'TB' }), edges: e };
  }, [flowJson]);

  const handleDelete = () => {
    if (!data) return;
    confirmDelete({
      entityLabel: 'workflow',
      name: displayWorkflowName(data.workflow),
      extraWarning: 'This is a soft-delete and can be undone by an admin.',
      mutate: async () => {
        await softDelete.mutateAsync(data.workflow.id);
        navigate('/workflows');
      },
      invalidateKey: workflowKeys.all,
      successMessage: 'Workflow deleted',
    });
  };

  const toggleOn = async (isOn: boolean) => {
    try {
      await setStatus.mutateAsync(isOn ? 'INACTIVE' : 'ACTIVE');
      toast.success(isOn ? 'Turned off. No new tickets can use it.' : 'Turned on');
    } catch (err) {
      toast.error(workflowErrorMessage(err, 'Could not change this'));
    }
  };

  if (isLoading) {
    return (
      <PageContainer>
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      </PageContainer>
    );
  }
  if (error || !data) {
    return (
      <PageContainer>
        <Card>
          <p className="text-sm text-red-600">Workflow not found.</p>
          <Button variant="ghost" size="sm" onClick={() => navigate('/workflows')} className="mt-3">
            <ArrowLeft size={14} />
            <span className="ml-1">Back to workflows</span>
          </Button>
        </Card>
      </PageContainer>
    );
  }

  const wf = data.workflow;
  const isOn = wf.workflowStatus === 'ACTIVE';
  const menu: NonNullable<MenuProps['items']> = [
    ...(canUpdate
      ? [{ key: 'rename', label: 'Rename', onClick: () => setNameModal({ mode: 'rename', id: wf.id, name: wf.name }) }]
      : []),
    ...(canCreate
      ? [
          {
            key: 'duplicate',
            label: 'Duplicate',
            onClick: () => setNameModal({ mode: 'duplicate', id: wf.id, name: wf.name }),
          },
        ]
      : []),
    ...(canUpdate
      ? [
          {
            key: 'toggle',
            label: isOn ? 'Turn off' : 'Turn on',
            disabled: setStatus.isPending || (!isOn && nodes.length === 0),
            onClick: () => void toggleOn(isOn),
          },
        ]
      : []),
    ...(canDelete
      ? [{ type: 'divider' as const }, { key: 'delete', label: 'Delete', danger: true, onClick: handleDelete }]
      : []),
  ];
  // Canvas nodes drive both the selectable list and the detail panel so ids
  // line up with jsPlumb selection.
  const stageNodes = nodes.filter((n) => n.type === 'stage');
  const selectedNode = nodes.find((n) => n.id === selectedId) ?? null;
  const nodeLabel = (nid: string) =>
    (nodes.find((n) => n.id === nid)?.data as { label?: string } | undefined)?.label ?? '—';
  const outgoing = selectedNode
    ? edges.filter((e) => e.source === selectedNode.id).map((e) => nodeLabel(e.target))
    : [];
  const incoming = selectedNode
    ? edges.filter((e) => e.target === selectedNode.id).map((e) => nodeLabel(e.source))
    : [];

  return (
    <PageContainer>
      {/* One row, styled like the module headers: back, name, status, views, controls. */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-l-[3px] border-gray-200/80 border-l-gold-500 bg-white px-2.5 py-2 shadow-sm">
        <button
          type="button"
          onClick={() => navigate('/workflows')}
          aria-label="Back to workflows"
          title="Back to workflows"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100"
        >
          <ArrowLeft size={17} />
        </button>
        <div className="min-w-0 max-w-full">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-[15px] font-bold leading-tight tracking-tight text-gray-900">{displayWorkflowName(wf)}</h1>
            <WorkflowStatusBadge status={wf.workflowStatus} />
          </div>
          <p className="mt-0.5 truncate text-xs leading-tight text-gray-500">
            {[wf.type?.name, `updated ${formatDate(wf.updatedAt)}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="hidden h-6 w-px shrink-0 bg-gray-200 sm:block" />
        <nav aria-label="Workflow views" className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-gray-100/80 p-1 ring-1 ring-inset ring-gray-200/60 scrollbar-none">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={tab === v.id}
              onClick={() => setTab(v.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-semibold transition-colors',
                tab === v.id ? 'bg-white text-gold-700 shadow-sm ring-1 ring-gray-200/80' : 'text-gray-500 hover:bg-white/70 hover:text-gray-900',
              )}
            >
              <v.icon size={14} className="shrink-0" />
              {v.label}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2 pr-1.5">
          {canUpdate && (
            <Button size="sm" icon={<Edit3 size={14} />} onClick={() => navigate(`/workflows/${wf.id}/builder`)}>Edit</Button>
          )}
          {menu.length > 0 && (
            <Dropdown trigger={['click']} menu={{ items: menu }} placement="bottomRight">
              <Button size="sm" variant="outline" aria-label="More options" icon={<MoreHorizontal size={15} />} />
            </Dropdown>
          )}
        </div>
      </header>

      <WorkflowNameModal target={nameModal} onClose={() => setNameModal(null)} />

      {tab === 'history' ? (
        <VersionHistory workflowId={wf.id} siteId={wf.site?.id ?? null} />
      ) : tab === 'insights' ? (
        <StageInsights workflowId={wf.id} />
      ) : nodes.length === 0 ? (
        <Card>
          <EmptyState
            icon={WorkflowIcon}
            title="Nothing published yet"
            description="Open the workflow to add stages, then publish it."
            actionLabel={canUpdate ? 'Open' : undefined}
            onAction={canUpdate ? () => navigate(`/workflows/${wf.id}/builder`) : undefined}
          />
        </Card>
        ) : (
        // Fills the window below the app bar and this page's header (181px with the page's own margins).
        <div className="grid grid-cols-1 gap-4 lg:h-[calc(100vh-181px)] lg:min-h-[480px] lg:grid-cols-[1fr_340px]">
          <Card noPadding className="h-[60vh] min-h-[360px] overflow-hidden lg:h-full">
            <JsPlumbCanvas
              nodes={nodes}
              edges={edges}
              interactive
              editable={false}
              direction="TB"
              selectedId={selectedId}
              onSelect={setSelectedId}
              onPaneClick={() => setSelectedId(null)}
            />
          </Card>

          <div className="flex min-h-0 flex-col gap-4 lg:h-full">
            {/* Stage navigator */}
            <Card className="shrink-0 overflow-y-auto lg:max-h-[60%]">
              <h3 className="text-sm font-semibold text-gray-900 mb-3">Stages</h3>
              {stageNodes.length === 0 ? (
                <p className="text-xs text-gray-500">No stages.</p>
              ) : (
                <ul className="space-y-1">
                  {stageNodes.map((n) => {
                    const d = n.data as { label: string; is_initial_stage?: boolean };
                    const active = n.id === selectedId;
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(active ? null : n.id)}
                          className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                            active
                              ? 'bg-gold-50 ring-1 ring-gold-300'
                              : 'hover:bg-gray-50'
                          }`}
                        >
                          <span className="text-sm font-medium text-gray-900 truncate">
                            {d.label || 'Untitled'}
                          </span>
                          {d.is_initial_stage && (
                            <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-green-100 text-green-700 shrink-0">
                              start
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            {/* Selected stage details */}
            <Card className="min-h-0 flex-1 overflow-y-auto">
              {selectedNode ? (
                <WorkflowStageDetails
                  node={selectedNode}
                  criteriaName={criteriaName}
                  incoming={incoming}
                  outgoing={outgoing}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center px-2 py-6 text-center">
                  <MousePointerClick size={22} className="text-gray-300 mb-2" />
                  <p className="text-xs text-gray-500">
                    Select a stage to see its actions, forms, time limit and approvals.
                  </p>
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </PageContainer>
  );
}
