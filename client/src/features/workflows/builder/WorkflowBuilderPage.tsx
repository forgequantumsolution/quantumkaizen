import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { App, Drawer, Dropdown, type MenuProps } from 'antd';
import {
  AlignVerticalSpaceAround,
  ArrowLeft,
  FlaskConical,
  MoreHorizontal,
  Plus,
  Redo2,
  Undo2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, Spinner } from '@/components/ui';
import { displayWorkflowName } from '@/lib/utils';
import {
  isWorkflowValidationFailure,
  useDeleteDraft,
  useSaveDraft,
  useSaveWorkflow,
  useSetWorkflowStatus,
  useSubmitDraft,
  useWorkflow,
  useWorkflowCapabilities,
  useWorkflowDraft,
  useWorkflowVersions,
  workflowErrorMessage,
  type SaveWorkflowBody,
  type WorkflowDetailResponse,
} from '@/lib/api/workflow';
import { useStageStatuses } from '@/lib/api/workflowLookups';
import { useAuthStore } from '@/stores/authStore';
import WorkflowNameModal, { type NameModalTarget } from '../shared/WorkflowNameModal';
import { deserializeFlow, hasSavedPositions, serializeFlow } from './builder.serializer';
import { ReviewPublishDialog, TestRunDialog } from './dialogs';
import InspectorPanel from './inspector/InspectorPanel';
import { IconButton } from './inspector/parts';
import { useNames } from './inspector/pickers';
import IssuesPanel from './IssuesPanel';
import JsPlumbCanvas, { type JsPlumbCanvasHandle } from './JsPlumbCanvas';
import { layoutGraph } from './layout';
import { checkGraph, type CheckIssue } from './lib/checks';
import { describeCondition } from './lib/conditions';
import { diffWorkflows } from './lib/diff';
import * as G from './lib/graphOps';
import { KIND_HELP, KIND_LABEL } from './lib/wording';
import { isTyping, SaveIndicator, useMinWidth } from '@/components/builder/shell';
import { useAutosave } from './useAutosave';
import { useBuilderHistory } from './useBuilderHistory';

type FlowJson = SaveWorkflowBody['flow_json'];

const toGraph = (flow: FlowJson): G.Graph => {
  const g = deserializeFlow(flow.nodes, flow.edges);
  return hasSavedPositions(flow.nodes) ? g : { ...g, nodes: layoutGraph(g.nodes, g.edges) };
};
const toWire = (g: G.Graph): string => JSON.stringify(serializeFlow(g.nodes, g.edges));

const ADD_KINDS: { key: G.AddKind; kind: keyof typeof KIND_LABEL }[] = [
  { key: 'stage', kind: 'stage' },
  { key: 'parallel', kind: 'fork' },
  { key: 'decision', kind: 'decision' },
];

const addItems = (withJoin: boolean): NonNullable<MenuProps['items']> =>
  [...ADD_KINDS, ...(withJoin ? [{ key: 'join' as const, kind: 'join' as const }] : [])].map((k) => ({
    key: k.key,
    label: (
      <span>
        <span className="block text-sm font-medium">{KIND_LABEL[k.kind]}</span>
        <span className="block text-xs text-gray-500">{KIND_HELP[k.kind]}</span>
      </span>
    ),
  }));

export default function WorkflowBuilderPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data, isLoading, isFetchedAfterMount, isError } = useWorkflow(id, { refetchOnMount: 'always' });
  const draft = useWorkflowDraft(id);

  if (isError || (!isLoading && !data))
    return (
      <div className="p-8">
        <p className="text-red-700 text-sm">This workflow could not be opened.</p>
        <Button variant="ghost" onClick={() => navigate('/workflows')} className="mt-3">
          Back to workflows
        </Button>
      </div>
    );
  // Editing on top of a draft that failed to load would overwrite it.
  if (draft.isError)
    return (
      <div className="p-8">
        <p className="text-red-700 text-sm">Your saved draft could not be loaded.</p>
        <Button variant="outline" onClick={() => void draft.refetch()} className="mt-3">
          Try again
        </Button>
      </div>
    );
  // Wait for fresh answers, not cached ones: the canvas loads them only once.
  if (!data || !isFetchedAfterMount || !draft.isFetchedAfterMount || !draft.data)
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  return <Builder key={id} id={id} live={data} />;
}

function Builder({ id, live }: { id: string; live: WorkflowDetailResponse }) {
  const navigate = useNavigate();
  const { modal } = App.useApp();
  const wide = useMinWidth(1024);
  const userId = useAuthStore((s) => s.user?.id);
  const siteId = live.workflow.site?.id ?? null;

  const { data: draft } = useWorkflowDraft(id);
  const { data: capabilities } = useWorkflowCapabilities();
  const { data: versions } = useWorkflowVersions(id);
  const { data: stageStatuses = [] } = useStageStatuses();
  const saveDraft = useSaveDraft(id);
  const deleteDraft = useDeleteDraft(id);
  const submitDraft = useSubmitDraft(id);
  const publish = useSaveWorkflow(id);
  const setStatus = useSetWorkflowStatus(id);
  const names = useNames(siteId);

  const { graph, commit, reset, undo, redo, canUndo, canRedo } = useBuilderHistory();
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [edgeMenu, setEdgeMenu] = useState<{ edgeId: string; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<'review' | 'test' | null>(null);
  const [nameModal, setNameModal] = useState<NameModalTarget | null>(null);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [serverIssues, setServerIssues] = useState<CheckIssue[]>([]);
  const canvasRef = useRef<JsPlumbCanvasHandle | null>(null);

  const forward = stageStatuses.find((s) => !s.isDeleted && s.behavior === 'FORWARD');
  const liveGraph = useMemo(() => toGraph(live.flow_json), [live.flow_json]);
  const wire = useMemo(() => (loaded ? toWire(graph) : null), [loaded, graph]);
  const autosave = useAutosave(wire, (value) =>
    saveDraft.mutateAsync({ flow_json: JSON.parse(value) as FlowJson }),
  );
  const { baseline, flush, isDirty } = autosave;

  // Load the canvas once. Later refetches (turning the workflow on, say) must
  // never replace what is being edited.
  useEffect(() => {
    if (loaded) return;
    const g = draft?.flow_json ? toGraph(draft.flow_json) : liveGraph;
    reset(g);
    baseline(toWire(g), draft?.flow_json && draft.updatedAt ? new Date(draft.updatedAt) : null);
    setLoaded(true);
  }, [loaded, draft, liveGraph, reset, baseline]);

  const fit = useCallback(() => {
    // Two frames, so the new cards are measured after they are drawn.
    requestAnimationFrame(() => requestAnimationFrame(() => canvasRef.current?.fitView()));
  }, []);

  // ─── Edits ────────────────────────────────────────────────────────────────

  const handleAdd = (kind: G.AddKind, where: { edgeId?: string; afterId?: string }) => {
    const result = G.add(graph, kind, where, forward);
    commit(() => ({ nodes: result.nodes, edges: result.edges }));
    setSelectedId(result.selectId);
    fit();
  };

  const handleDelete = (nodeId: string) => {
    const label = graph.nodes.find((n) => n.id === nodeId)?.data.label;
    commit((g) => G.removeNode(g, nodeId));
    setSelectedId(null);
    toast.success(`Deleted "${label}". Use Undo to bring it back.`);
  };

  const handleConnect = (source: string, target: string) => {
    const problem = G.connectProblem(graph, source, target);
    if (problem === 'loop') toast.error('That would make a loop. To send work back, use a Return action.');
    // A fresh object even when refused, so the canvas drops the drawn arrow.
    commit((g) => (problem ? { ...g, edges: [...g.edges] } : G.connect(g, source, target)));
  };

  const handleMove = (nodeId: string, pos: { x: number; y: number }) =>
    commit((g) => {
      const cur = g.nodes.find((n) => n.id === nodeId)?.position;
      if (!cur || (Math.round(cur.x) === Math.round(pos.x) && Math.round(cur.y) === Math.round(pos.y))) return g;
      return { ...g, nodes: g.nodes.map((n) => (n.id === nodeId ? { ...n, position: pos } : n)) };
    });

  const tidyUp = () => {
    commit((g) => ({ ...g, nodes: layoutGraph(g.nodes, g.edges) }));
    fit();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || isTyping(e.target) || dialog) return;
      const key = e.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        e.preventDefault();
        if (key === 'y' || e.shiftKey) redo();
        else undo();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [undo, redo, dialog]);

  // ─── Leaving ──────────────────────────────────────────────────────────────

  const leave = useCallback(
    async (to: string) => {
      if (!isDirty() || (await flush())) return navigate(to);
      modal.confirm({
        title: 'Leave without saving?',
        content: 'Your latest changes could not be saved. If you leave now, they may be lost.',
        okText: 'Leave',
        okButtonProps: { danger: true },
        cancelText: 'Stay',
        centered: true,
        onOk: () => navigate(to),
      });
    },
    [flush, isDirty, modal, navigate],
  );

  // Links elsewhere on the page (menus, breadcrumbs) wait for the save too.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.origin !== window.location.origin || !isDirty()) return;
      e.preventDefault();
      e.stopPropagation();
      void leave(a.pathname + a.search + a.hash);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [isDirty, leave]);

  // ─── Checks ───────────────────────────────────────────────────────────────

  useEffect(() => {
    // The server's answer was about the previous draft.
    setServerIssues([]);
  }, [graph]);

  const issues = useMemo(
    () => (loaded ? [...checkGraph(graph), ...serverIssues] : []),
    [loaded, graph, serverIssues],
  );
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const markers = useMemo(() => {
    const m = new Map<string, { severity: 'error' | 'warning'; count: number }>();
    for (const severity of ['error', 'warning'] as const)
      for (const i of issues) {
        if (!i.nodeId || i.severity !== severity) continue;
        const cur = m.get(i.nodeId);
        if (!cur) m.set(i.nodeId, { severity, count: 1 });
        else if (cur.severity === severity) cur.count++;
      }
    return m;
  }, [issues]);

  const viewNodes = useMemo(() => G.withBranchCounts(graph), [graph]);
  const viewEdges = useMemo(() => {
    const decisions = new Set(graph.nodes.filter((n) => n.type === 'decision').map((n) => n.id));
    return graph.edges.map((e) =>
      decisions.has(e.source) ? { ...e, label: describeCondition(e.data?.condition) } : e,
    );
  }, [graph]);

  // ─── Publishing ───────────────────────────────────────────────────────────

  const firstVersion = live.flow_json.nodes.length === 0;
  const thisVersion = versions?.items.find((v) => v.id === id);
  const latest = versions?.items.find((v) => v.isLatestVersion);
  const changes = useMemo(
    () => (dialog === 'review' ? diffWorkflows(liveGraph, graph, names) : []),
    [dialog, liveGraph, graph, names],
  );
  const review = draft?.review ?? null;
  const reviewRequired = capabilities?.publishReview === true;

  const openReview = async () => {
    if (errorCount > 0) {
      setIssuesOpen(true);
      toast.error(`Fix ${errorCount} ${errorCount === 1 ? 'problem' : 'problems'} before publishing`);
      return;
    }
    if (!(await flush())) {
      toast.error('Your draft could not be saved, so it cannot be published yet');
      return;
    }
    setDialog('review');
  };

  const requestReview = async (reason: string) => {
    try {
      // A workflow never edited in this draft still needs one on the server.
      if (!draft?.flow_json) await saveDraft.mutateAsync({ flow_json: serializeFlow(graph.nodes, graph.edges) });
      await submitDraft.mutateAsync({ reason });
      setDialog(null);
      toast.success('Sent for approval. Someone else can now publish it.');
    } catch (err) {
      toast.error(workflowErrorMessage(err, 'Could not send for approval'));
    }
  };

  const runPublish = async (reason: string) => {
    try {
      const res = await publish.mutateAsync({
        flow_json: serializeFlow(graph.nodes, graph.edges),
        workflow_settings: { workflowStatus: 'ACTIVE' },
        ...(reason ? { change_reason: reason } : {}),
      });
      // The draft is now the live version; keeping it would hide later ones.
      await deleteDraft.mutateAsync().catch(() => undefined);
      baseline(toWire(graph), null);
      setDialog(null);
      toast.success('Published. New tickets use this version.');
      const warnings = res.meta?.warnings ?? [];
      if (warnings.length)
        modal.warning({
          title: 'Published, with something to check',
          content: (
            <ul className="list-disc pl-5 space-y-1">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ),
          centered: true,
        });
      if (res.workflow.id !== id) navigate(`/workflows/${res.workflow.id}/builder`, { replace: true });
    } catch (err) {
      if (isWorkflowValidationFailure(err)) {
        const { issues: found, validation_errors } = err.response.data;
        setServerIssues(
          (found ?? validation_errors.map((message) => ({ nodeId: null, message }))).map((i, n) => ({
            id: `server-${n}`,
            nodeId: i.nodeId && graph.nodes.some((x) => x.id === i.nodeId) ? i.nodeId : null,
            severity: 'error',
            message: i.message,
          })),
        );
        setDialog(null);
        setIssuesOpen(true);
        toast.error('Not published. See the problems listed on the page.');
      } else {
        toast.error(workflowErrorMessage(err, 'Could not publish'));
      }
    }
  };

  // ─── Menu ─────────────────────────────────────────────────────────────────

  const isOn = live.workflow.workflowStatus === 'ACTIVE';
  const hasDraft = !!draft?.flow_json;
  const name = displayWorkflowName(live.workflow);

  const toggleOn = async () => {
    try {
      await setStatus.mutateAsync(isOn ? 'INACTIVE' : 'ACTIVE');
      toast.success(isOn ? 'Turned off. No new tickets can use it.' : 'Turned on');
    } catch (err) {
      toast.error(workflowErrorMessage(err, 'Could not change this'));
    }
  };

  const discard = () =>
    modal.confirm({
      title: 'Discard your draft?',
      content: firstVersion
        ? 'Everything on this page will be removed. This cannot be undone.'
        : 'The page goes back to the live version. This cannot be undone.',
      okText: 'Discard draft',
      okButtonProps: { danger: true },
      cancelText: 'Keep it',
      centered: true,
      onOk: async () => {
        // Let a running save finish, or it would bring the draft back.
        await flush();
        try {
          await deleteDraft.mutateAsync();
        } catch (err) {
          toast.error(workflowErrorMessage(err, 'Could not discard the draft'));
          return;
        }
        baseline(toWire(liveGraph), null);
        reset(liveGraph);
        setSelectedId(null);
        fit();
      },
    });

  const menu: MenuProps['items'] = [
    { key: 'rename', label: 'Rename', onClick: () => setNameModal({ mode: 'rename', id, name: live.workflow.name }) },
    {
      key: 'duplicate',
      label: 'Duplicate',
      onClick: () => setNameModal({ mode: 'duplicate', id, name: live.workflow.name }),
    },
    { key: 'details', label: 'Details and history', onClick: () => void leave(`/workflows/${id}`) },
    { type: 'divider' },
    {
      key: 'toggle',
      label: isOn ? 'Turn off' : 'Turn on',
      disabled: setStatus.isPending || (!isOn && firstVersion),
      onClick: () => void toggleOn(),
    },
    { key: 'discard', label: 'Discard draft', danger: true, disabled: !hasDraft, onClick: discard },
  ];

  const panel = (
    <InspectorPanel
      workflowId={id}
      siteId={siteId}
      graph={graph}
      selectedId={selectedId}
      issues={issues}
      stageStatuses={stageStatuses}
      onCommit={commit}
      onAdd={handleAdd}
      onDelete={handleDelete}
      onSelect={setSelectedId}
    />
  );

  const liveText = firstVersion
    ? 'Not published yet'
    : `${thisVersion ? `v${thisVersion.version}` : 'Published'} ${isOn ? 'live' : 'turned off'}`;

  return (
    <div className="h-[calc(100vh-56px)] flex flex-col bg-surface-secondary">
      <header className="flex items-center gap-2 px-3 md:px-4 py-2 border-b border-gray-200 bg-white">
        <IconButton label="Back to workflows" onClick={() => void leave('/workflows')}>
          <ArrowLeft size={17} />
        </IconButton>
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-semibold text-gray-900 truncate leading-tight">{name}</h1>
          <p className="text-xs text-gray-600 truncate">
            {liveText}
            {hasDraft && ' · editing draft'}
            {review && ' · waiting for approval'}
          </p>
        </div>
        <SaveIndicator status={autosave.status} savedAt={autosave.savedAt} onRetry={() => void flush()} />
        <div className="flex">
          <IconButton label="Undo" disabled={!canUndo} onClick={undo}>
            <Undo2 size={16} />
          </IconButton>
          <IconButton label="Redo" disabled={!canRedo} onClick={redo}>
            <Redo2 size={16} />
          </IconButton>
        </div>
        <Button variant="outline" size="sm" disabled={graph.nodes.length === 0} onClick={() => setDialog('test')}>
          <FlaskConical size={14} />
          <span>Test</span>
        </Button>
        <Button size="sm" disabled={graph.nodes.length === 0} onClick={() => void openReview()}>
          Review &amp; publish
        </Button>
        <Dropdown trigger={['click']} menu={{ items: menu }} placement="bottomRight">
          <button
            type="button"
            aria-label="More options"
            className="w-8 h-8 rounded-md flex items-center justify-center text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
          >
            <MoreHorizontal size={18} />
          </button>
        </Dropdown>
      </header>

      {latest && latest.id !== id && (
        <p className="px-4 py-2 text-sm text-amber-900 bg-amber-50 border-b border-amber-200">
          This is an older version.{' '}
          <button type="button" className="underline font-medium" onClick={() => void leave(`/workflows/${latest.id}/builder`)}>
            Open version {latest.version}
          </button>
        </p>
      )}

      <div className="flex-1 min-h-0 flex">
        <div className="relative flex-1 min-w-0">
          <JsPlumbCanvas
            ref={canvasRef}
            nodes={viewNodes}
            edges={viewEdges}
            selectedId={selectedId}
            interactive
            editable
            markers={markers}
            onConnect={handleConnect}
            onNodePositionChange={handleMove}
            onSelect={setSelectedId}
            onPaneClick={() => setSelectedId(null)}
            onNodeDelete={handleDelete}
            onEdgeMenu={(edgeId, at) => setEdgeMenu({ edgeId, ...at })}
          />

          <div className="absolute left-3 top-3 z-10 flex gap-2">
            <Dropdown
              trigger={['click']}
              menu={{
                items: addItems(true),
                onClick: ({ key }) =>
                  handleAdd(key as G.AddKind, selectedId ? { afterId: selectedId } : {}),
              }}
            >
              <span>
                <Button size="sm">
                  <Plus size={14} />
                  <span>{selectedId ? 'Add after selected' : 'Add'}</span>
                </Button>
              </span>
            </Dropdown>
            <Button variant="outline" size="sm" disabled={graph.nodes.length < 2} onClick={tidyUp}>
              <AlignVerticalSpaceAround size={14} />
              <span>Tidy up</span>
            </Button>
          </div>

          {loaded && graph.nodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="text-center pointer-events-auto">
                <p className="text-base font-semibold text-gray-900">Add the first stage</p>
                <p className="text-sm text-gray-600 mt-1 mb-3">Tickets will start here.</p>
                <Button onClick={() => handleAdd('stage', {})}>Add stage</Button>
              </div>
            </div>
          )}

          {graph.nodes.length > 0 && (
            <IssuesPanel issues={issues} open={issuesOpen} onOpenChange={setIssuesOpen} onSelect={setSelectedId} />
          )}

          {edgeMenu && (
            <Dropdown
              // One menu per arrow, opened where its + was pressed.
              key={edgeMenu.edgeId}
              open
              autoFocus
              trigger={['click']}
              onOpenChange={(open) => !open && setEdgeMenu(null)}
              menu={{
                items: [
                  ...addItems(false),
                  { type: 'divider' },
                  { key: 'remove', label: 'Remove this arrow', danger: true },
                ],
                onClick: ({ key }) => {
                  if (key === 'remove') commit((g) => G.disconnect(g, edgeMenu.edgeId));
                  else handleAdd(key as G.AddKind, { edgeId: edgeMenu.edgeId });
                  setEdgeMenu(null);
                },
              }}
            >
              <span style={{ position: 'fixed', left: edgeMenu.x, top: edgeMenu.y, width: 1, height: 1 }} />
            </Dropdown>
          )}
        </div>

        {wide ? (
          <aside aria-label="Settings" className="w-[360px] shrink-0 border-l border-gray-200 bg-white overflow-hidden">
            {panel}
          </aside>
        ) : (
          <Drawer
            open={!!selectedId}
            onClose={() => setSelectedId(null)}
            placement="right"
            width="min(400px, 100vw)"
            closable={false}
            mask={false}
            // Below the app's own dialogs, which open from this panel.
            zIndex={40}
            styles={{ body: { padding: 0 } }}
          >
            {panel}
          </Drawer>
        )}
      </div>

      <ReviewPublishDialog
        isOpen={dialog === 'review'}
        onClose={() => setDialog(null)}
        firstVersion={firstVersion}
        liveVersion={thisVersion?.version ?? null}
        changes={changes}
        warnings={issues.filter((i) => i.severity === 'warning')}
        review={review}
        reviewRequired={reviewRequired}
        isRequester={review?.requestedById === userId}
        busy={publish.isPending || submitDraft.isPending || deleteDraft.isPending}
        onPublish={(r) => void runPublish(r)}
        onRequestReview={(r) => void requestReview(r)}
      />
      <TestRunDialog isOpen={dialog === 'test'} onClose={() => setDialog(null)} graph={graph} siteId={siteId} />
      <WorkflowNameModal target={nameModal} onClose={() => setNameModal(null)} />
    </div>
  );
}
