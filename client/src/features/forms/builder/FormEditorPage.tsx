import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { App, Drawer, Dropdown, Segmented, type MenuProps } from 'antd';
import { ArrowLeft, Monitor, MoreHorizontal, Plus, Redo2, Smartphone, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import { isTyping, SaveIndicator, useMinWidth } from '@/components/builder/shell';
import { IconButton } from '@/features/workflows/builder/inspector/parts';
import { useAutosave } from '@/features/workflows/builder/useAutosave';
import { useHistory } from '@/lib/useHistory';
import { useAuthStore } from '@/stores/authStore';
import FormPreview, { type PreviewDevice } from '../components/FormPreview';
import { FIELD_CATALOG } from '../fieldCatalog';
import { useCreateForm, useDiscardDraft, useFieldTypes, useFormDraft, usePublishForm, useSaveDraft } from '../hooks';
import { insertBlock, type Block } from '../lib/blocks';
import { checkForm } from '../lib/formChecks';
import * as F from '../lib/formOps';
import type { FieldType, FormDraftResponse, FormKind } from '../types';
import Canvas, { type SectionActions } from './Canvas';
import type { FieldActions } from './CanvasField';
import * as D from './dnd';
import FieldPalette, { typeLabel } from './FieldPalette';
import FormDetails, { type Details } from './FormDetails';
import FormOutline from './FormOutline';
import IssuesPanel from './IssuesPanel';
import PropertiesPanel, { type ItemCommand } from './PropertiesPanel';
import PublishDialog from './PublishDialog';

const listRoute = (kind: FormKind) => (kind === 'CHECKLIST' ? '/settings?section=forms&tab=checklists' : '/settings?section=forms');
const nounOf = (kind: FormKind) => (kind === 'CHECKLIST' ? 'checklist' : 'form');

type ApiError = { response?: { status?: number; data?: { error?: { message?: string; details?: { code?: string } } } } };
const errorText = (err: unknown, fallback: string) => (err as ApiError).response?.data?.error?.message ?? fallback;
const errorCode = (err: unknown) => (err as ApiError).response?.data?.error?.details?.code;

export default function FormEditorPage() {
  const { id } = useParams<{ id: string }>();
  return id ? <LoadForm key={id} id={id} /> : <StartForm />;
}

// ─── Starting a new one ─────────────────────────────────────────────────────

function StartForm() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const kind: FormKind = params.get('kind') === 'CHECKLIST' ? 'CHECKLIST' : 'FORM';
  const noun = nounOf(kind);
  const create = useCreateForm();
  const [details, setDetails] = useState<Details>({ title: '', description: null, formTypeId: null });
  const ready = details.title.trim().length > 0;

  const start = async () => {
    if (!ready || create.isPending) return;
    try {
      const { form_id } = await create.mutateAsync({
        title: details.title.trim(),
        description: details.description?.trim() || undefined,
        type_id: details.formTypeId,
        kind,
      });
      navigate(`/forms/${form_id}/builder`, { replace: true });
    } catch (err) {
      toast.error(errorText(err, `Could not create the ${noun}`));
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-10">
      <h1 className="text-h1 text-gray-900">New {noun}</h1>
      <p className="mt-1 mb-6 text-sm text-gray-600">Name it first. You add the fields on the next page.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
        className="rounded-xl border border-gray-200 bg-white p-5"
      >
        <FormDetails autoFocus noun={noun} value={details} onChange={(p) => setDetails((d) => ({ ...d, ...p }))} />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => navigate(listRoute(kind))}>
            Cancel
          </Button>
          <Button htmlType="submit" disabled={!ready} isLoading={create.isPending}>
            Add fields
          </Button>
        </div>
      </form>
    </div>
  );
}

// ─── Loading ────────────────────────────────────────────────────────────────

function LoadForm({ id }: { id: string }) {
  const { data, isError, refetch } = useFormDraft(id);
  const { data: types } = useFieldTypes();
  // A new number starts the editor again from what is stored.
  const [round, setRound] = useState(0);
  const reload = useCallback(async () => {
    const r = await refetch();
    if (r.isError) toast.error('Could not load the form');
    else setRound((n) => n + 1);
  }, [refetch]);

  if (isError && !data)
    return (
      <div className="p-10 text-center text-sm text-gray-700">
        <p>This form could not be loaded.</p>
        <Button className="mt-3" variant="outline" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  if (!data || !types)
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  return <Editor key={round} id={id} data={data} types={types} onReload={reload} />;
}

// ─── The editor ─────────────────────────────────────────────────────────────

const toDoc = (data: FormDraftResponse): F.FormDoc => ({
  title: data.form_details.title,
  description: data.form_details.description,
  formTypeId: data.form_details.form_type_id,
  sections: F.normalise(data.draft_data.sections ?? []),
});

function Editor({
  id,
  data,
  types,
  onReload,
}: {
  id: string;
  data: FormDraftResponse;
  types: FieldType[];
  onReload: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const { modal } = App.useApp();
  const canEdit = useAuthStore((s) => s.hasPermission)('form.update');
  const kind = data.form_details.kind;
  const noun = nounOf(kind);

  const [initial] = useState(() => toDoc(data));
  const { present: doc, commit, undo, redo, canUndo, canRedo } = useHistory<F.FormDoc>(initial);
  const docRef = useRef(doc);
  docRef.current = doc;

  const [selection, setSelection] = useState<F.Selection>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [leftTab, setLeftTab] = useState<'fields' | 'outline'>('fields');
  const [view, setView] = useState<'build' | 'preview'>('build');
  const [device, setDevice] = useState<PreviewDevice>('desktop');
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [meta, setMeta] = useState({ published: data.published, hasDraft: data.has_draft });

  const palettePinned = useMinWidth(1024);
  const panelPinned = useMinWidth(1280);
  const largeEnough = useMinWidth(768);

  // ── Saving ──
  const saveDraft = useSaveDraft(id);
  const publish = usePublishForm(id);
  const discardDraft = useDiscardDraft(id);
  const base = useRef(data.draft_updated_at);
  const wire = useMemo(() => JSON.stringify(F.toContent(doc)), [doc]);
  const { status, savedAt, flush, baseline } = useAutosave(canEdit && !conflict ? wire : null, async (value) => {
    const content = JSON.parse(value) as F.FormContent;
    // A form cannot be stored without a name; keep the last one until it has one.
    if (!content.title) content.title = data.form_details.title;
    try {
      const r = await saveDraft.mutateAsync({ content, baseUpdatedAt: base.current });
      base.current = r.draft_updated_at;
      setMeta((m) => ({ ...m, hasDraft: true }));
    } catch (err) {
      if (errorCode(err) === 'DRAFT_CONFLICT') setConflict(true);
      throw err;
    }
  });
  useEffect(() => {
    baseline(JSON.stringify(F.toContent(initial)), data.draft_updated_at ? new Date(data.draft_updated_at) : null);
  }, [baseline, initial, data.draft_updated_at]);

  const issues = useMemo(() => checkForm(doc), [doc]);
  const problems = useMemo(
    () => new Set(issues.filter((i) => i.severity === 'error' && i.target).map((i) => i.target!.id)),
    [issues],
  );

  // ── Selecting ──
  const select = useCallback((s: F.Selection) => {
    setSelection(s);
    setAboutOpen(!s);
  }, []);
  const reveal = useCallback(
    (s: F.Selection) => {
      select(s);
      setView('build');
      if (!s) return;
      const at = s.kind === 'field' ? F.findField(docRef.current, s.id) : null;
      if (at) setCollapsed((c) => without(c, at.section.section_id));
    },
    [select],
  );
  const selectedId = selection?.id;
  useEffect(() => {
    if (selectedId) document.getElementById(`canvas-${selectedId}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);
  // Undo can take away what was selected.
  const gone =
    !!selection && !(selection.kind === 'field' ? F.findField(doc, selection.id) : F.findSection(doc, selection.id));
  useEffect(() => {
    if (gone) setSelection(null);
  }, [gone]);

  /** Applies a move, and says so when it breaks a visibility rule. */
  const move = useCallback(
    (change: (d: F.FormDoc) => F.FormDoc) => {
      const broken = (d: F.FormDoc) => checkForm(d).filter((i) => i.brokenRule).length;
      const before = docRef.current;
      const after = change(before);
      if (after === before) return;
      commit(change);
      if (broken(after) > broken(before)) {
        setIssuesOpen(true);
        toast('Moved, but a visibility rule now uses a later field. Undo, or remove the rule.', { icon: '⚠️' });
      }
    },
    [commit],
  );

  // ── Commands on a field or section ──
  const removeSection = useCallback(
    (sectionId: string) => {
      const at = F.findSection(docRef.current, sectionId);
      if (!at) return;
      if (docRef.current.sections.length <= 1) {
        toast.error(`A ${noun} needs at least one section`);
        return;
      }
      const run = () => {
        commit((d) => F.removeSection(d, sectionId));
        setSelection(null);
      };
      const n = at.section.fields.length;
      if (n === 0) run();
      else
        modal.confirm({
          title: `Delete "${at.section.section_name}"?`,
          content: `Its ${n === 1 ? 'field goes' : `${n} fields go`} with it. You can undo this.`,
          okText: 'Delete section',
          okButtonProps: { danger: true },
          cancelText: 'Keep it',
          centered: true,
          onOk: run,
        });
    },
    [commit, modal, noun],
  );

  const command = useCallback(
    (target: NonNullable<F.Selection>, c: ItemCommand) => {
      const d = docRef.current;
      if (target.kind === 'field') {
        if (c === 'up' || c === 'down') move((x) => F.stepField(x, target.id, c === 'up' ? -1 : 1));
        if (c === 'duplicate') {
          const r = F.duplicateField(d, target.id);
          if (r) {
            commit(() => r.doc);
            select({ kind: 'field', id: r.id });
          }
        }
        if (c === 'delete') {
          commit((x) => F.removeField(x, target.id));
          setSelection((s) => (s?.id === target.id ? null : s));
          toast('Field deleted. Undo brings it back.');
        }
        return;
      }
      const at = F.findSection(d, target.id);
      if (!at) return;
      if (c === 'up' || c === 'down') move((x) => F.moveSection(x, target.id, at.index + (c === 'up' ? -1 : 1)));
      if (c === 'duplicate') {
        const r = F.duplicateSection(d, target.id);
        if (r) {
          commit(() => r.doc);
          select({ kind: 'section', id: r.id });
        }
      }
      if (c === 'delete') removeSection(target.id);
    },
    [commit, move, removeSection, select],
  );

  const addSection = useCallback(
    (index?: number) => {
      const r = F.addSection(docRef.current, index);
      commit(() => r.doc);
      select({ kind: 'section', id: r.id });
    },
    [commit, select],
  );

  const addField = useCallback(
    (type: FieldType, at?: { sectionId: string; index: number }) => {
      const d = docRef.current;
      const field = F.createField(d, type, typeLabel(type));
      const { sectionId, index } = at ?? F.insertionPoint(d, selection);
      commit((x) => F.insertField(x, sectionId, index, field));
      setCollapsed((c) => without(c, sectionId));
      select({ kind: 'field', id: field.field_id });
      setPaletteOpen(false);
    },
    [commit, select, selection],
  );

  const addBlock = useCallback(
    (block: Block, at?: { sectionId: string | null; index: number }) => {
      const d = docRef.current;
      const point = F.insertionPoint(d, selection);
      // A section block goes below the section in use; without one, at the end.
      const below = selection ? F.findSection(d, point.sectionId)!.index + 1 : d.sections.length;
      const r = insertBlock(d, block, types, at ?? (block.section ? { sectionId: null, index: below } : point));
      if (!r) return;
      commit(() => r.doc);
      reveal(r.selection);
      setPaletteOpen(false);
    },
    [commit, reveal, selection, types],
  );

  const fieldActions = useMemo<FieldActions>(
    () => ({
      select: (fid) => select({ kind: 'field', id: fid }),
      menu: (fid) => {
        const d = docRef.current;
        const at = F.findField(d, fid);
        const others = d.sections.filter((s) => s !== at?.section);
        return [
          { key: 'up', label: 'Move up' },
          { key: 'down', label: 'Move down' },
          ...(others.length
            ? [{ key: 'to', label: 'Move to section', children: others.map((s) => ({ key: `to:${s.section_id}`, label: s.section_name })) }]
            : []),
          { type: 'divider' as const },
          { key: 'duplicate', label: 'Duplicate' },
          { key: 'delete', label: 'Delete', danger: true },
        ];
      },
      onMenu: (fid, key) => {
        if (key.startsWith('to:')) {
          const to = key.slice(3);
          move((d) => F.moveField(d, fid, to, F.findSection(d, to)?.section.fields.length ?? 0));
        } else command({ kind: 'field', id: fid }, key as ItemCommand);
      },
    }),
    [command, move, select],
  );

  const sectionActions = useMemo<SectionActions>(
    () => ({
      select: (sid) => select({ kind: 'section', id: sid }),
      toggle: (sid) => setCollapsed((c) => (c.has(sid) ? without(c, sid) : new Set(c).add(sid))),
      menu: () => [
        { key: 'up', label: 'Move up' },
        { key: 'down', label: 'Move down' },
        { key: 'below', label: 'Add section below' },
        { type: 'divider' },
        { key: 'duplicate', label: 'Duplicate' },
        { key: 'delete', label: 'Delete', danger: true },
      ],
      onMenu: (sid, key) => {
        if (key === 'below') addSection((F.findSection(docRef.current, sid)?.index ?? 0) + 1);
        else command({ kind: 'section', id: sid }, key as ItemCommand);
      },
    }),
    [addSection, command, select],
  );

  // ── Dragging ──
  const [drag, setDrag] = useState<D.DragItem | null>(null);
  const [drop, setDrop] = useState<D.Drop | null>(null);
  const live = useRef<{ item: D.DragItem | null; drop: D.Drop | null; keyboard: boolean; outline: boolean }>({
    item: null,
    drop: null,
    keyboard: false,
    outline: false,
  });

  const showDrop = useCallback(() => {
    const next = live.current.drop;
    setDrop((old) =>
      old === next || (D.sameDrop(old, next) && old?.line.area === next?.line.area && old?.line.side === next?.line.side) ? old : next,
    );
  }, []);

  const detect = useCallback<CollisionDetection>((args) => {
    const l = live.current;
    if (!l.item) return [];
    if (!l.keyboard) {
      const rects = { get: (key: string) => args.droppableRects.get(key) };
      l.drop = args.pointerCoordinates ? D.dropAtPointer(docRef.current, l.item, args.pointerCoordinates, rects) : null;
    }
    return l.drop ? [{ id: l.drop.line.area }] : [];
  }, []);

  /** Arrow keys step from place to place instead of moving by pixels. */
  const stepWithKeys = useCallback<KeyboardCoordinateGetter>(
    (event, { context }) => {
      const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.code];
      const l = live.current;
      if (!dir || !l.item) return undefined;
      event.preventDefault();
      const d = docRef.current;
      const places = D.allDrops(d, l.item, l.outline);
      const from = l.drop ?? D.currentDrop(d, l.item);
      const now = places.findIndex((p) => D.sameDrop(p, from));
      const next = places[Math.max(0, Math.min(places.length - 1, now + dir))];
      if (!next) return undefined;
      l.drop = next;
      showDrop();
      document.getElementById(`canvas-${next.line.area.split(':').slice(1).join(':')}`)?.scrollIntoView({ block: 'nearest' });
      const r = context.droppableRects.get(next.line.area);
      return r ? { x: r.left, y: next.line.side === 'bottom' ? r.top + r.height : r.top } : undefined;
    },
    [showDrop],
  );

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: stepWithKeys,
      // Enter keeps its normal meaning, so it can add a field from the list.
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );

  const endDrag = (apply: boolean) => {
    const { item, drop: at } = live.current;
    live.current = { item: null, drop: null, keyboard: false, outline: false };
    setDrag(null);
    setDrop(null);
    if (!apply || !item || !at) return;
    if (item.kind === 'section') move((d) => F.moveSection(d, item.id, at.index));
    else if (item.kind === 'block') addBlock(item.block, at);
    else if (!at.sectionId) return;
    else if (item.kind === 'new') addField(item.type, { sectionId: at.sectionId, index: at.index });
    else {
      const to = at.sectionId;
      move((d) => F.moveField(d, item.id, to, at.index));
      select({ kind: 'field', id: item.id });
    }
  };

  const dragName = (item: D.DragItem) =>
    item.kind === 'new'
      ? item.label
      : item.kind === 'block'
        ? item.block.label
      : item.kind === 'field'
        ? F.findField(doc, item.id)?.field.label || 'Untitled field'
        : F.findSection(doc, item.id)?.section.section_name || 'Untitled section';
  const DragIcon =
    drag?.kind === 'section'
      ? null
      : drag?.kind === 'block'
        ? drag.block.icon
        : FIELD_CATALOG[(drag?.kind === 'new' ? drag.type.name : drag && F.findField(doc, drag.id)?.field.type) ?? '']?.icon;

  // ── Shortcuts ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || isTyping(e.target) || publishing || live.current.item) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) redo();
      else undo();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [undo, redo, publishing]);

  // ── Leaving, publishing, discarding ──
  const leave = async (to: string) => {
    if (conflict || (await flush())) navigate(to);
    else
      modal.confirm({
        title: 'Your last changes are not saved',
        content: 'Check your connection and try again. If you leave now, they are lost.',
        okText: 'Leave anyway',
        okButtonProps: { danger: true },
        cancelText: 'Stay',
        centered: true,
        onOk: () => navigate(to),
      });
  };

  const openPublish = () => {
    if (issues.some((i) => i.severity === 'error')) {
      setView('build');
      setIssuesOpen(true);
      toast.error('Fix the problems listed on the page first');
    } else setPublishing(true);
  };

  const runPublish = async (reason: string) => {
    if (!(await flush())) {
      toast.error('Your last changes could not be saved, so nothing was published');
      return;
    }
    try {
      const sent = F.toContent(docRef.current);
      const r = await publish.mutateAsync({ content: sent, reason, baseUpdatedAt: base.current });
      base.current = null;
      baseline(JSON.stringify(sent), null);
      setMeta({ published: true, hasDraft: false });
      setPublishing(false);
      toast.success(`Version ${r.version} published`);
      const left = r.still_on_old_version;
      if (left && left.workflows.length + left.audit_masters.length > 0)
        modal.info({
          title: `These still use version ${data.form_details.version}`,
          centered: true,
          width: 480,
          okText: 'OK',
          content: (
            <div className="space-y-2 text-sm">
              <p>Open each one and choose version {r.version} if it should use your changes.</p>
              <ul className="list-disc pl-5">
                {left.workflows.map((w) => (
                  <li key={w.id}>Workflow: {w.name}</li>
                ))}
                {left.audit_masters.map((m) => (
                  <li key={m.id}>Audit master: {m.name}</li>
                ))}
              </ul>
            </div>
          ),
        });
      if (r.version_bumped) navigate(`/forms/${r.form_id}/builder`, { replace: true });
    } catch (err) {
      if (errorCode(err) === 'DRAFT_CONFLICT') setConflict(true);
      setPublishing(false);
      toast.error(errorText(err, 'Could not publish'));
    }
  };

  const discard = () =>
    modal.confirm({
      title: 'Discard your draft?',
      content: meta.published ? 'The page goes back to the published version.' : 'Every field on this page is removed.',
      okText: 'Discard draft',
      okButtonProps: { danger: true },
      cancelText: 'Keep it',
      centered: true,
      onOk: async () => {
        // Let a running save finish first, or it would bring the draft back.
        await flush();
        try {
          await discardDraft.mutateAsync();
        } catch (err) {
          toast.error(errorText(err, 'Could not discard the draft'));
          return;
        }
        baseline(wire, null);
        await onReload();
      },
    });

  const older = data.latest && data.latest.id !== id ? data.latest : null;
  const version = data.form_details.version;
  const editable = canEdit && largeEnough;
  const building = editable && view === 'build';

  const left = (
    <div className="h-full flex flex-col">
      <div className="p-3 pb-0">
        <Segmented
          block
          value={leftTab}
          onChange={(v) => setLeftTab(v as typeof leftTab)}
          options={[
            { value: 'fields', label: 'Fields' },
            { value: 'outline', label: 'Outline' },
          ]}
        />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {leftTab === 'fields' ? (
          <FieldPalette types={types} onAdd={addField} onAddBlock={addBlock} />
        ) : (
          <FormOutline doc={doc} selection={selection} drop={drop} problems={problems} onSelect={reveal} />
        )}
      </div>
    </div>
  );
  const right = (
    <PropertiesPanel
      doc={doc}
      noun={noun}
      selection={gone ? null : selection}
      types={types}
      issues={issues}
      commit={commit}
      onCommand={command}
      onClose={() => {
        setSelection(null);
        setAboutOpen(false);
      }}
    />
  );
  const more: MenuProps['items'] = [
    { key: 'about', label: 'Name, type and description', onClick: () => reveal(null) },
    { key: 'discard', label: 'Discard draft', danger: true, disabled: !meta.hasDraft, onClick: discard },
  ];

  return (
    <div className="h-[calc(100vh-56px)] flex flex-col bg-surface-secondary">
      <header className="flex items-center gap-2 px-3 md:px-4 py-2 border-b border-gray-200 bg-white">
        <IconButton label={`Back to ${noun}s`} onClick={() => void leave(listRoute(kind))}>
          <ArrowLeft size={17} />
        </IconButton>
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-semibold text-gray-900 truncate leading-tight">{doc.title.trim() || `Untitled ${noun}`}</h1>
          <p className="text-xs text-gray-600 truncate">
            {meta.published ? `Version ${version} published` : 'Not published yet'}
            {meta.published && meta.hasDraft && ' · editing draft'}
          </p>
        </div>
        {editable && (
          <>
            {conflict ? null : <SaveIndicator status={status} savedAt={savedAt} onRetry={() => void flush()} />}
            <div className="flex">
              <IconButton label="Undo" disabled={!canUndo} onClick={undo}>
                <Undo2 size={16} />
              </IconButton>
              <IconButton label="Redo" disabled={!canRedo} onClick={redo}>
                <Redo2 size={16} />
              </IconButton>
            </div>
            <Segmented
              value={view}
              onChange={(v) => setView(v as typeof view)}
              options={[
                { value: 'build', label: 'Build' },
                { value: 'preview', label: 'Preview' },
              ]}
            />
            <Button disabled={conflict} onClick={openPublish}>
              Publish
            </Button>
            <Dropdown trigger={['click']} menu={{ items: more }} placement="bottomRight">
              <button
                type="button"
                aria-label="More options"
                className="w-8 h-8 rounded-md flex items-center justify-center text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
              >
                <MoreHorizontal size={18} />
              </button>
            </Dropdown>
          </>
        )}
      </header>

      {conflict && (
        <Notice>
          Someone else saved a newer draft of this {noun}. Your last changes are not saved.{' '}
          <button type="button" className="font-medium underline" onClick={() => void onReload()}>
            Load their draft
          </button>
        </Notice>
      )}
      {older && (
        <Notice>
          This is an older version.{' '}
          <button type="button" className="font-medium underline" onClick={() => void leave(`/forms/${older.id}/builder`)}>
            Open version {older.version}
          </button>
        </Notice>
      )}
      {!canEdit && <Notice>You can look at this {noun}, but you do not have permission to change it.</Notice>}
      {canEdit && !largeEnough && <Notice>This screen is too narrow for editing. Use a tablet or computer.</Notice>}

      {!building ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          <div className="mx-auto max-w-4xl">
            {largeEnough && (
              <div className="mb-3 flex justify-end">
                <Segmented
                  value={device}
                  onChange={(v) => setDevice(v as PreviewDevice)}
                  options={[
                    { value: 'desktop', label: 'Computer', icon: <Monitor size={13} className="inline" /> },
                    { value: 'mobile', label: 'Phone', icon: <Smartphone size={13} className="inline" /> },
                  ]}
                />
              </div>
            )}
            <FormPreview title={doc.title} description={doc.description ?? ''} sections={doc.sections} device={largeEnough ? device : 'mobile'} />
          </div>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={detect}
          accessibility={{
            screenReaderInstructions: {
              draggable: 'Press Space to pick up, the arrow keys to move, Space to drop, Escape to cancel.',
            },
            announcements: {
              onDragStart: () => 'Picked up. Use the arrow keys to choose a place.',
              onDragOver: () => undefined,
              onDragEnd: () => 'Dropped.',
              onDragCancel: () => 'Cancelled. Nothing was moved.',
            },
          }}
          onDragStart={({ active, activatorEvent }) => {
            const item = active.data.current as D.DragItem;
            const keyboard = activatorEvent instanceof KeyboardEvent;
            live.current = { item, drop: null, keyboard, outline: String(active.id).startsWith('drag-outline:') };
            setDrag(item);
            setDrop(null);
            // Keys step through every field, so every field must be on screen.
            if (keyboard && !D.isSectionLike(item)) setCollapsed(new Set());
          }}
          onDragMove={showDrop}
          onDragOver={showDrop}
          onDragEnd={() => endDrag(true)}
          onDragCancel={() => endDrag(false)}
        >
          <div className="flex-1 min-h-0 flex">
            {palettePinned ? (
              <aside aria-label="Fields and outline" className="w-60 shrink-0 border-r border-gray-200 bg-white overflow-hidden">
                {left}
              </aside>
            ) : (
              <Drawer open={paletteOpen} onClose={() => setPaletteOpen(false)} placement="left" width={300} title="Add a field" zIndex={40} styles={{ body: { padding: 0 } }}>
                {left}
              </Drawer>
            )}
            <div className="relative flex-1 min-w-0">
              <div className="h-full overflow-y-auto">
                {!palettePinned && (
                  <div className="px-4 pt-3">
                    <Button
                      size="sm"
                      onClick={() => {
                        setLeftTab('fields');
                        setPaletteOpen(true);
                      }}
                    >
                      <Plus size={14} />
                      <span>Add field</span>
                    </Button>
                  </div>
                )}
                <Canvas
                  doc={doc}
                  selection={selection}
                  collapsed={collapsed}
                  drag={drag}
                  drop={drop}
                  problems={problems}
                  fieldActions={fieldActions}
                  sectionActions={sectionActions}
                  onAddSection={() => addSection()}
                />
              </div>
              <IssuesPanel issues={issues} noun={noun} open={issuesOpen} onOpenChange={setIssuesOpen} onSelect={reveal} />
            </div>
            {panelPinned ? (
              <aside aria-label="Settings" className="w-[340px] shrink-0 border-l border-gray-200 bg-white overflow-hidden">
                {right}
              </aside>
            ) : (
              <Drawer
                open={(!!selection && !drag) || aboutOpen}
                onClose={() => {
                  setSelection(null);
                  setAboutOpen(false);
                }}
                placement="right"
                width="min(360px, 100vw)"
                closable={false}
                mask={false}
                zIndex={40}
                styles={{ body: { padding: 0 } }}
              >
                {right}
              </Drawer>
            )}
          </div>
          <p role="status" className="sr-only">
            {drag && drop ? D.describeDrop(doc, drop) : ''}
          </p>
          <DragOverlay dropAnimation={null}>
            {drag && (
              <span className="inline-flex max-w-xs items-center gap-2 rounded-lg border border-blue-600 bg-white px-3 py-2 text-sm font-medium text-gray-900 shadow-lg cursor-grabbing">
                {DragIcon && <DragIcon size={15} className="shrink-0 text-gray-600" />}
                <span className="truncate">{dragName(drag)}</span>
              </span>
            )}
          </DragOverlay>
        </DndContext>
      )}

      <PublishDialog
        isOpen={publishing}
        noun={noun}
        version={version}
        nextVersion={(data.latest?.version ?? version) + 1}
        published={meta.published}
        used={data.used}
        warnings={issues.filter((i) => i.severity === 'warning')}
        busy={publish.isPending}
        onClose={() => setPublishing(false)}
        onPublish={(r) => void runPublish(r)}
      />
    </div>
  );
}

const without = (set: Set<string>, id: string) => {
  if (!set.has(id)) return set;
  const next = new Set(set);
  next.delete(id);
  return next;
};

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-2 text-sm text-amber-900 bg-amber-50 border-b border-amber-200">{children}</p>;
}
