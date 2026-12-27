// Controlled copies: the register of numbered paper copies and what happened to
// each one. Used on a document (its own copies, with "Request copy") and as the
// module-wide reconciliation list.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { App, Button, Input, Modal, Segmented, Select, Table } from 'antd';
import { Plus, Printer } from 'lucide-react';
import { useHasPermission } from '@/stores/authStore';
import { useUserDirectory } from '@/features/admin/users/hooks';
import {
  useCopies, useCopyAction, useReconciliation, useRequestCopy, errorText, COPY_STATUS_LABELS,
  type ControlledCopy, type CopyAction, type CopyStatus, type CopyView, type Reconciliation,
} from '../api';
import { printStamped } from '../stampedPrint';
import { Card, Empty, Field, PanelState, ReasonDialog, Tag, day, type Tone } from './shared';

const TONE: Record<CopyStatus, Tone> = {
  REQUESTED: 'info', APPROVED: 'info', ISSUED: 'good', RETRIEVAL_DUE: 'warn', RETRIEVED: 'neutral', DESTROYED: 'neutral', REJECTED: 'neutral', CANCELLED: 'neutral',
};

const VIEWS: { value: CopyView | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'outstanding', label: 'With holders' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'pending', label: 'Waiting' },
  { value: 'closed', label: 'Closed' },
];

interface Props {
  /** Show one document's copies. Left out: every document, with the reconciliation. */
  documentId?: string;
  /** Whether the document has a version in force, which a copy can be requested for. */
  canRequest?: boolean;
  /** Start on a view (dashboard links). */
  initialView?: CopyView;
}

type Pending =
  | { kind: 'reject' | 'recall' | 'retrieve'; copy: ControlledCopy }
  | { kind: 'issue' | 'destroy'; copy: ControlledCopy };

export default function ControlledCopiesPanel({ documentId, canRequest, initialView }: Props) {
  const { message, modal } = App.useApp();
  const canAsk = useHasPermission('document.copy.request');
  const canApprove = useHasPermission('document.copy.approve');
  const canIssue = useHasPermission('document.copy.issue');
  const canPrint = useHasPermission('document.print');

  const [view, setView] = useState<CopyView | 'all'>(initialView ?? 'all');
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<'reconciliation' | 'register'>(initialView ? 'register' : 'reconciliation');
  const { data, isLoading, error, refetch } = useCopies({ document_id: documentId, view: view === 'all' ? undefined : view, search: search.trim() || undefined });
  const recon = useReconciliation(!documentId);
  const act = useCopyAction();

  const [requesting, setRequesting] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [returnBy, setReturnBy] = useState('');
  const [destroy, setDestroy] = useState({ method: '', witness: '', note: '' });
  const [printing, setPrinting] = useState<string | null>(null);

  const run = (copy: ControlledCopy, action: CopyAction, done: string, body?: Record<string, unknown>) =>
    act.mutate({ id: copy.id, action, body }, {
      onSuccess: () => { message.success(done); setPending(null); setReturnBy(''); setDestroy({ method: '', witness: '', note: '' }); },
      onError: (e) => message.error(errorText(e)),
    });

  const confirm = (title: string, content: string, onOk: () => void, danger = false) =>
    modal.confirm({ title, content, okText: 'Confirm', okButtonProps: { danger }, centered: true, onOk });

  const printCopy = async (c: ControlledCopy) => {
    setPrinting(c.id);
    try {
      await printStamped({ documentId: c.document_id, action: 'PRINT', versionId: c.version_id, copyId: c.id, fallbackName: `${c.doc_number ?? 'document'}_copy-${c.copy_number}` });
      message.success(`Copy no. ${c.copy_number} sent to print. The print is recorded.`);
    } catch (e) {
      message.error(errorText(e, e instanceof Error ? e.message : undefined));
    } finally {
      setPrinting(null);
    }
  };

  const actions = (c: ControlledCopy) => {
    const b: React.ReactNode[] = [];
    const btn = (key: string, label: string, onClick: () => void, opts: { danger?: boolean; primary?: boolean } = {}) =>
      b.push(<Button key={key} size="small" type={opts.primary ? 'primary' : 'default'} danger={opts.danger} onClick={onClick}>{label}</Button>);
    if (c.status === 'REQUESTED') {
      if (canApprove) {
        btn('approve', 'Approve', () => confirm('Approve this copy request?', `A controlled copy for ${c.holder_name}, ${c.location}.`, () => run(c, 'approve', 'Request approved')), { primary: true });
        btn('reject', 'Reject', () => setPending({ kind: 'reject', copy: c }), { danger: true });
      }
      if (canAsk) btn('cancel', 'Cancel', () => confirm('Cancel this copy request?', 'The request is closed and kept in the register.', () => run(c, 'cancel', 'Request cancelled'), true));
    }
    if (c.status === 'APPROVED') {
      if (canIssue) btn('issue', 'Issue', () => setPending({ kind: 'issue', copy: c }), { primary: true });
      if (canAsk) btn('cancel', 'Cancel', () => confirm('Cancel this copy request?', 'The request is closed and kept in the register.', () => run(c, 'cancel', 'Request cancelled'), true));
    }
    if (c.status === 'ISSUED') {
      if (canPrint) b.push(<Button key="print" size="small" icon={<Printer size={12} />} loading={printing === c.id} onClick={() => printCopy(c)}>Print</Button>);
      if (canIssue) btn('recall', 'Recall', () => setPending({ kind: 'recall', copy: c }));
    }
    if ((c.status === 'ISSUED' || c.status === 'RETRIEVAL_DUE') && canIssue) {
      btn('retrieve', 'Retrieved', () => setPending({ kind: 'retrieve', copy: c }), { primary: c.status === 'RETRIEVAL_DUE' });
      btn('destroy', 'Destroyed', () => setPending({ kind: 'destroy', copy: c }));
    }
    return b.length ? <div className="flex flex-wrap justify-end gap-1.5">{b}</div> : <span className="text-gray-400">—</span>;
  };

  const rows = data?.items ?? [];
  const filtered = view !== 'all' || !!search.trim();
  const requestButton = documentId && canAsk && (
    <Button type="primary" icon={<Plus size={14} />} disabled={!canRequest} title={canRequest ? undefined : 'A copy can be requested once the document has an effective version'} onClick={() => setRequesting(true)}>
      Request copy
    </Button>
  );

  const register = (
    <Card
      title={documentId ? 'Controlled copies' : 'Copy register'}
      sub={documentId ? 'Numbered paper copies of this document, and where each one is now.' : 'Every controlled copy, newest request first.'}
      flush
      actions={<>
        {!documentId && <Input.Search allowClear placeholder="Document, holder or location" style={{ width: 230 }} onSearch={setSearch} aria-label="Search copies" />}
        <Segmented size="small" value={view} onChange={(v) => setView(v as CopyView | 'all')} options={VIEWS} aria-label="Show" />
        {requestButton}
      </>}
    >
      {isLoading || error ? <PanelState loading={isLoading} error={error} onRetry={() => refetch()} /> : rows.length === 0 ? (
        <Empty
          title={filtered ? 'No copies match this view' : 'No controlled copies yet'}
          hint={filtered ? undefined : documentId ? 'Request a copy for a named person or place. It is numbered when it is issued.' : 'Copies are requested from a document, on its Controlled copies tab.'}
          action={!filtered && requestButton}
        />
      ) : (
        <Table<ControlledCopy>
          size="small" rowKey="id" dataSource={rows} pagination={rows.length > 20 ? { pageSize: 20, showSizeChanger: false } : false} scroll={{ x: 980 }}
          columns={[
            { title: 'Copy no.', width: 86, render: (_, c) => (c.copy_number ? <span className="font-mono font-semibold text-gray-900">{c.copy_number}</span> : <span className="text-gray-400" title="Numbered when issued">—</span>) },
            ...(documentId ? [] : [{ title: 'Document', width: 220, render: (_: unknown, c: ControlledCopy) => <Link to={`/dms/${c.document_id}?tab=copies`} className="text-blue-700 hover:underline"><span className="font-mono">{c.doc_number}</span><span className="block truncate text-[12px] text-gray-500">{c.doc_title}</span></Link> }]),
            { title: 'Version', width: 76, render: (_, c) => `v${c.version_label}` },
            { title: 'Held by', render: (_, c) => <><span className="text-gray-900">{c.holder_name}</span><span className="block text-[12px] text-gray-500">{c.location}</span></> },
            {
              title: 'Status', width: 150,
              render: (_, c) => (
                <div className="flex flex-wrap items-center gap-1">
                  <Tag tone={TONE[c.status]}>{COPY_STATUS_LABELS[c.status]}</Tag>
                  {c.overdue && <Tag tone="bad">Overdue</Tag>}
                </div>
              ),
            },
            { title: 'Issued', width: 112, render: (_, c) => day(c.issued_at) },
            { title: 'Return by', width: 112, render: (_, c) => <span className={c.overdue ? 'font-semibold text-red-700' : undefined}>{day(c.retrieval_due_at)}</span> },
            { title: 'Closed', width: 180, render: (_, c) => (c.closed_at ? <><span>{day(c.closed_at)}</span><span className="block text-[12px] text-gray-500">{c.status === 'DESTROYED' ? `${c.destruction_method}; witness ${c.destruction_witness}` : c.rejected_reason ?? c.closure_note ?? c.closed_by ?? ''}</span></> : c.retrieval_reason ? <span className="text-[12px] text-gray-500">{c.retrieval_reason}</span> : '—') },
            { title: '', key: 'actions', width: 250, align: 'right', render: (_, c) => actions(c) },
          ]}
        />
      )}
    </Card>
  );

  return (
    <>
      {!documentId && (
        <div className="mb-3">
          <Segmented value={section} onChange={(v) => setSection(v as typeof section)} options={[{ value: 'reconciliation', label: 'Reconciliation by document' }, { value: 'register', label: 'Copy register' }]} />
        </div>
      )}
      {!documentId && section === 'reconciliation' ? <ReconciliationCard q={recon} /> : register}

      {requesting && documentId && <RequestCopyDialog documentId={documentId} onClose={() => setRequesting(false)} />}

      {pending?.kind === 'reject' && (
        <ReasonDialog title="Reject copy request" okText="Reject" danger busy={act.isPending} min={3} onClose={() => setPending(null)}
          intro={<>The request for <b>{pending.copy.holder_name}</b> is closed. The reason is kept in the register.</>}
          onOk={(reason) => run(pending.copy, 'reject', 'Request rejected', { reason })} />
      )}
      {pending?.kind === 'recall' && (
        <ReasonDialog title={`Recall copy no. ${pending.copy.copy_number}`} okText="Recall" busy={act.isPending} min={3} onClose={() => setPending(null)}
          intro={<>The copy held by <b>{pending.copy.holder_name}</b> is marked for retrieval and is due back within 7 days. It can no longer be printed.</>}
          onOk={(reason) => run(pending.copy, 'recall', 'Copy recalled', { reason })} />
      )}
      {pending?.kind === 'retrieve' && (
        <ReasonDialog title={`Copy no. ${pending.copy.copy_number} retrieved`} okText="Record retrieval" busy={act.isPending} min={0} label="Note (optional)" onClose={() => setPending(null)}
          intro={<>Confirms the copy held by <b>{pending.copy.holder_name}</b> is back with document control.</>}
          onOk={(note) => run(pending.copy, 'retrieve', 'Retrieval recorded', { note: note || null })} />
      )}
      {pending?.kind === 'issue' && (
        <Modal open centered destroyOnHidden title="Issue controlled copy" okText="Issue copy" okButtonProps={{ loading: act.isPending }} onCancel={() => { setPending(null); setReturnBy(''); }}
          onOk={() => run(pending.copy, 'issue', 'Copy issued and numbered', { return_by: returnBy ? new Date(`${returnBy}T23:59:59`).toISOString() : null })}>
          <div className="space-y-3 pt-1">
            <p className="text-sm text-gray-700">The copy for <b>{pending.copy.holder_name}</b> ({pending.copy.location}) gets the next copy number of this document. Print it from the register afterwards: the printout carries the number and the holder.</p>
            <Field label="Return by (optional)" hint="Leave empty for a copy that stays with the holder until the version is superseded.">
              <Input type="date" value={returnBy} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setReturnBy(e.target.value)} />
            </Field>
          </div>
        </Modal>
      )}
      {pending?.kind === 'destroy' && (
        <Modal open centered destroyOnHidden title={`Record destruction of copy no. ${pending.copy.copy_number}`} okText="Record destruction"
          okButtonProps={{ danger: true, loading: act.isPending, disabled: !destroy.method.trim() || !destroy.witness.trim() }}
          onCancel={() => { setPending(null); setDestroy({ method: '', witness: '', note: '' }); }}
          onOk={() => run(pending.copy, 'destroy', 'Destruction recorded', { method: destroy.method.trim(), witness: destroy.witness.trim(), note: destroy.note.trim() || null })}>
          <div className="space-y-3 pt-1">
            <p className="text-sm text-gray-700">Closes the copy held by <b>{pending.copy.holder_name}</b>. This cannot be undone.</p>
            <Field label="How it was destroyed"><Input value={destroy.method} maxLength={200} placeholder="e.g. Shredded" onChange={(e) => setDestroy({ ...destroy, method: e.target.value })} /></Field>
            <Field label="Witnessed by"><Input value={destroy.witness} maxLength={200} placeholder="Name of the witness" onChange={(e) => setDestroy({ ...destroy, witness: e.target.value })} /></Field>
            <Field label="Note (optional)"><Input value={destroy.note} maxLength={500} onChange={(e) => setDestroy({ ...destroy, note: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </>
  );
}

function ReconciliationCard({ q }: { q: { data?: Reconciliation; isLoading: boolean; error: unknown; refetch: () => unknown } }) {
  const t = q.data?.totals;
  type Row = Reconciliation['items'][number];
  return (
    <Card title="Reconciliation by document" flush
      sub={t ? `${t.issued} issued in total: ${t.outstanding} with holders, ${t.retrieved} retrieved, ${t.destroyed} destroyed${t.overdue ? `, ${t.overdue} overdue for retrieval` : ''}` : 'Every copy issued is either with a holder, retrieved or destroyed.'}>
      {q.isLoading || q.error ? <PanelState loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? (
        <Empty title="No controlled copies yet" hint="Copies are requested from a document, on its Controlled copies tab." />
      ) : (
        <Table<Row>
          size="small" rowKey="document_id" dataSource={q.data.items} pagination={q.data.items.length > 20 ? { pageSize: 20, showSizeChanger: false } : false} scroll={{ x: 860 }}
          columns={[
            { title: 'Document', render: (_, r) => <Link to={`/dms/${r.document_id}?tab=copies`} className="text-blue-700 hover:underline"><span className="font-mono">{r.doc_number}</span><span className="block truncate text-[12px] text-gray-500">{r.title}</span></Link> },
            { title: 'Issued', dataIndex: 'issued', width: 84, align: 'right' },
            { title: 'With holders', dataIndex: 'outstanding', width: 110, align: 'right', render: (v: number) => <span className="font-semibold text-gray-900">{v}</span> },
            { title: 'Recalled', dataIndex: 'retrieval_due', width: 92, align: 'right', render: (v: number) => (v ? <span className="font-semibold text-amber-700">{v}</span> : 0) },
            { title: 'Overdue', dataIndex: 'overdue', width: 88, align: 'right', render: (v: number) => (v ? <span className="font-semibold text-red-700">{v}</span> : 0) },
            { title: 'Retrieved', dataIndex: 'retrieved', width: 92, align: 'right' },
            { title: 'Destroyed', dataIndex: 'destroyed', width: 96, align: 'right' },
            { title: 'Waiting', dataIndex: 'pending', width: 84, align: 'right' },
            { title: 'Accounted for', width: 124, render: (_, r) => (r.overdue ? <Tag tone="bad">Copies overdue</Tag> : r.retrieval_due ? <Tag tone="warn">Retrieval open</Tag> : <Tag tone="good">Yes</Tag>) },
          ]}
        />
      )}
    </Card>
  );
}

function RequestCopyDialog({ documentId, onClose }: { documentId: string; onClose: () => void }) {
  const { message } = App.useApp();
  const request = useRequestCopy(documentId);
  const { data: people } = useUserDirectory();
  const [holderId, setHolderId] = useState<string | undefined>();
  const [holder, setHolder] = useState('');
  const [location, setLocation] = useState('');
  const [purpose, setPurpose] = useState('');
  const ready = holder.trim().length > 0 && location.trim().length > 0;
  return (
    <Modal open centered destroyOnHidden title="Request a controlled copy" okText="Request copy" okButtonProps={{ disabled: !ready, loading: request.isPending }} onCancel={onClose}
      onOk={() => request.mutate({ holder_user_id: holderId ?? null, holder_name: holder.trim(), location: location.trim(), purpose: purpose.trim() || null }, {
        onSuccess: () => { message.success('Copy requested'); onClose(); },
        onError: (e) => message.error(errorText(e)),
      })}>
      <div className="space-y-3 pt-1">
        <p className="text-sm text-gray-700">A copy of the version in force. It is numbered when document control issues it.</p>
        <Field label="Person (optional)" hint="Choose a user, or leave empty and name a place below.">
          <Select allowClear showSearch optionFilterProp="label" className="w-full" placeholder="Search people" value={holderId}
            options={(people?.items ?? []).map((u) => ({ value: u.id, label: u.name }))}
            onChange={(v) => { setHolderId(v); const u = people?.items.find((x) => x.id === v); if (u) setHolder(u.name); }} />
        </Field>
        <Field label="Issued to"><Input value={holder} maxLength={200} placeholder="Name of the holder, e.g. Granulation room 2 binder" onChange={(e) => setHolder(e.target.value)} /></Field>
        <Field label="Location"><Input value={location} maxLength={200} placeholder="Where the copy will be kept" onChange={(e) => setLocation(e.target.value)} /></Field>
        <Field label="Purpose (optional)"><Input value={purpose} maxLength={500} onChange={(e) => setPurpose(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
