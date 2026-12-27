// Document change requests: the list, the form to raise or edit one, and the
// record with its affected documents and actions. Used module-wide and on one
// document (its history of change requests).
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { App, Button, Drawer, Input, Modal, Segmented, Select, Table } from 'antd';
import { ExternalLink, Plus } from 'lucide-react';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { useDocuments } from '@/lib/api/dms';
import { useTickets } from '@/lib/api/ticket';
import {
  useChangeRequests, useDcrAction, useSaveDcr, errorText, DCR_STATUS_LABELS, DCR_TYPE_LABELS,
  type ChangeRequest, type DcrAction, type DcrChangeType, type DcrStatus,
} from '../api';
import { Card, Empty, Field, PanelState, ReasonDialog, SignDialog, Tag, day, dayTime, type Tone } from './shared';

const TONE: Record<DcrStatus, Tone> = { DRAFT: 'neutral', SUBMITTED: 'warn', APPROVED: 'info', REJECTED: 'bad', CANCELLED: 'neutral', IMPLEMENTED: 'good' };
type Scope = 'open' | 'closed' | 'all';

interface Props {
  /** Show the change requests that affect one document. */
  document?: { id: string; doc_number: string; title: string };
}

export default function ChangeRequestsPanel({ document }: Props) {
  const canCreate = useHasPermission('document.dcr.create');
  const [scope, setScope] = useState<Scope>(document ? 'all' : 'open');
  const [search, setSearch] = useState('');
  const { data, isLoading, error, refetch } = useChangeRequests({
    document_id: document?.id,
    open: scope === 'all' ? undefined : scope === 'open' ? 'true' : 'false',
    search: search.trim() || undefined,
  });
  const rows = data?.items ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing?: ChangeRequest } | null>(null);
  const open = rows.find((r) => r.id === openId) ?? null;
  const filtered = (!document && scope !== 'all') || !!search.trim();

  const newButton = canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => setForm({})}>New change request</Button>;

  return (
    <>
      <Card
        title={document ? 'Change requests' : 'Document change requests'}
        sub={document ? 'Every change request that names this document.' : 'A request names the documents to change and why. Approval opens the revision on each of them.'}
        flush
        actions={<>
          <Input.Search allowClear placeholder="Number or title" style={{ width: 200 }} onSearch={setSearch} aria-label="Search change requests" />
          <Segmented size="small" value={scope} onChange={(v) => setScope(v as Scope)} options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All' }]} aria-label="Show" />
          {newButton}
        </>}
      >
        {isLoading || error ? <PanelState loading={isLoading} error={error} onRetry={() => refetch()} /> : rows.length === 0 ? (
          <Empty
            title={filtered ? 'No change requests match' : 'No change requests yet'}
            hint={filtered ? undefined : 'Raise a change request to revise an effective document under control.'}
            action={!filtered && newButton}
          />
        ) : (
          <Table<ChangeRequest>
            size="small" rowKey="id" dataSource={rows} pagination={rows.length > 20 ? { pageSize: 20, showSizeChanger: false } : false} scroll={{ x: 900 }}
            onRow={(r) => ({ onClick: () => setOpenId(r.id), style: { cursor: 'pointer' } })}
            columns={[
              { title: 'Number', dataIndex: 'dcr_number', width: 140, render: (v: string) => <span className="font-mono text-blue-700">{v}</span> },
              { title: 'Title', dataIndex: 'title', ellipsis: true },
              { title: 'Type of change', width: 130, render: (_, r) => DCR_TYPE_LABELS[r.change_type] },
              { title: 'Documents', width: 190, render: (_, r) => <span title={r.items.map((i) => i.doc_number).join(', ')}>{r.items.length === 1 ? r.items[0].doc_number : `${r.items.length} documents`}</span> },
              { title: 'Status', width: 160, render: (_, r) => <Tag tone={TONE[r.status]}>{DCR_STATUS_LABELS[r.status]}</Tag> },
              { title: 'Raised by', width: 150, render: (_, r) => r.requested_by ?? '—' },
              { title: 'Raised', width: 112, render: (_, r) => day(r.created_at) },
            ]}
          />
        )}
      </Card>

      {open && <DcrDrawer dcr={open} onClose={() => setOpenId(null)} onEdit={() => setForm({ editing: open })} />}
      {form && <DcrForm editing={form.editing} preset={document} onClose={() => setForm(null)} onSaved={(r) => { setForm(null); setOpenId(r.id); }} />}
    </>
  );
}

// ─────────────────────────── The record ───────────────────────────

function DcrDrawer({ dcr, onClose, onEdit }: { dcr: ChangeRequest; onClose: () => void; onEdit: () => void }) {
  const { message, modal } = App.useApp();
  const canCreate = useHasPermission('document.dcr.create');
  const canApprove = useHasPermission('document.dcr.approve');
  const myId = useAuthStore((s) => s.user?.id);
  const act = useDcrAction();
  const [dialog, setDialog] = useState<'approve' | 'reject' | 'cancel' | null>(null);

  const run = (action: DcrAction, done: string, body?: Record<string, unknown>) =>
    act.mutate({ id: dcr.id, action, body }, {
      onSuccess: (r) => {
        setDialog(null);
        if (r.revision_failures?.length) message.warning(`Approved, but a revision could not be opened on: ${r.revision_failures.join('; ')}`, 10);
        else message.success(done);
      },
      onError: (e) => message.error(errorText(e)),
    });

  const editable = dcr.status === 'DRAFT' || dcr.status === 'REJECTED';
  const ownRequest = !!myId && myId === dcr.requested_by_id;

  return (
    <Drawer open width={640} onClose={onClose} destroyOnHidden
      title={<div className="flex items-center gap-2"><span className="font-mono text-sm">{dcr.dcr_number}</span><Tag tone={TONE[dcr.status]}>{DCR_STATUS_LABELS[dcr.status]}</Tag></div>}
      extra={
        <div className="flex flex-wrap gap-2">
          {editable && canCreate && <Button onClick={onEdit}>Edit</Button>}
          {editable && canCreate && (
            <Button type="primary" loading={act.isPending} onClick={() => modal.confirm({ title: 'Submit for approval?', content: 'The request cannot be edited while it waits for approval.', okText: 'Submit', centered: true, onOk: () => run('submit', 'Submitted for approval') })}>
              Submit
            </Button>
          )}
          {dcr.status === 'SUBMITTED' && canApprove && <Button danger onClick={() => setDialog('reject')}>Reject</Button>}
          {dcr.status === 'SUBMITTED' && canApprove && (
            <Button type="primary" disabled={ownRequest} title={ownRequest ? 'A change request cannot be approved by the person who raised it' : undefined} onClick={() => setDialog('approve')}>
              Approve and sign
            </Button>
          )}
          {(editable || dcr.status === 'SUBMITTED') && canCreate && <Button danger type="text" onClick={() => setDialog('cancel')}>Cancel request</Button>}
        </div>
      }
    >
      <h3 className="text-base font-semibold text-gray-900">{dcr.title}</h3>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
        <Info label="Type of change" value={DCR_TYPE_LABELS[dcr.change_type]} />
        <Info label="Raised by" value={`${dcr.requested_by ?? '—'} on ${day(dcr.created_at)}`} />
        <Info label="Submitted" value={dayTime(dcr.submitted_at)} />
        <Info label={dcr.status === 'REJECTED' ? 'Rejected by' : dcr.status === 'CANCELLED' ? 'Cancelled by' : 'Approved by'} value={dcr.decided_by ? `${dcr.decided_by} on ${dayTime(dcr.decided_at)}` : '—'} />
        <div className="col-span-2">
          <dt className="text-[11px] uppercase tracking-wide text-gray-500">Change control record</dt>
          <dd className="mt-0.5 text-gray-900">
            {dcr.ticket ? <Link to={`/tickets/${dcr.ticket.id}`} className="inline-flex items-center gap-1 text-blue-700 hover:underline"><span className="font-mono">{dcr.ticket.number}</span> {dcr.ticket.title} <ExternalLink size={12} /></Link> : 'Not linked'}
          </dd>
        </div>
        <div className="col-span-2"><dt className="text-[11px] uppercase tracking-wide text-gray-500">Reason for change</dt><dd className="mt-0.5 whitespace-pre-wrap text-gray-900">{dcr.reason}</dd></div>
        {dcr.description && <div className="col-span-2"><dt className="text-[11px] uppercase tracking-wide text-gray-500">Description</dt><dd className="mt-0.5 whitespace-pre-wrap text-gray-900">{dcr.description}</dd></div>}
        {dcr.decision_reason && <div className="col-span-2"><dt className="text-[11px] uppercase tracking-wide text-gray-500">Decision note</dt><dd className="mt-0.5 whitespace-pre-wrap text-gray-900">{dcr.decision_reason}</dd></div>}
      </dl>

      <h4 className="mb-2 mt-6 text-sm font-semibold text-gray-900">Affected documents</h4>
      <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
        {dcr.items.map((i) => (
          <li key={i.id} className="px-3 py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/dms/${i.document_id}`} className="font-mono text-blue-700 hover:underline">{i.doc_number}</Link>
              <span className="min-w-0 flex-1 truncate text-gray-800">{i.title}</span>
              {i.implemented_at ? <Tag tone="good">Effective {day(i.implemented_at)}</Tag>
                : i.revision_version_label ? <Tag tone="info">Revision v{i.revision_version_label} open</Tag>
                  : dcr.status === 'APPROVED' ? <Tag tone="bad">Revision not opened</Tag> : <Tag tone="neutral">No revision yet</Tag>}
            </div>
            {i.change_description && <p className="mt-1 text-[13px] text-gray-600">{i.change_description}</p>}
          </li>
        ))}
      </ul>
      {dcr.status === 'APPROVED' && <p className="mt-2 text-[12px] text-gray-500">This request is marked implemented automatically once every document above is effective on its new version.</p>}

      {dialog === 'approve' && (
        <SignDialog title={`Approve ${dcr.dcr_number}`} okText="Sign and approve" busy={act.isPending} onClose={() => setDialog(null)}
          intro={<>Approving opens a new draft revision on {dcr.items.length === 1 ? <b>{dcr.items[0].doc_number}</b> : <b>{dcr.items.length} documents</b>}. The versions in force stay in force until the revisions are approved and effective.</>}
          onSign={(s) => run('approve', 'Approved: revisions opened', { ...s })} />
      )}
      {dialog === 'reject' && (
        <ReasonDialog title={`Reject ${dcr.dcr_number}`} okText="Reject" danger busy={act.isPending} onClose={() => setDialog(null)}
          intro="The requester can correct the request and submit it again." onOk={(reason) => run('reject', 'Change request rejected', { reason })} />
      )}
      {dialog === 'cancel' && (
        <ReasonDialog title={`Cancel ${dcr.dcr_number}`} okText="Cancel request" danger busy={act.isPending} onClose={() => setDialog(null)}
          intro="A cancelled request is closed for good and kept on record." onOk={(reason) => run('cancel', 'Change request cancelled', { reason })} />
      )}
    </Drawer>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-[11px] uppercase tracking-wide text-gray-500">{label}</dt><dd className="mt-0.5 text-gray-900">{value}</dd></div>;
}

// ─────────────────────────── The form ───────────────────────────

function DcrForm({ editing, preset, onClose, onSaved }: {
  editing?: ChangeRequest; preset?: { id: string; doc_number: string; title: string }; onClose: () => void; onSaved: (r: ChangeRequest) => void;
}) {
  const { message } = App.useApp();
  const save = useSaveDcr();
  const [title, setTitle] = useState(editing?.title ?? '');
  const [type, setType] = useState<DcrChangeType | undefined>(editing?.change_type);
  const [reason, setReason] = useState(editing?.reason ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [ticket, setTicket] = useState<{ value: string; label: string } | undefined>(editing?.ticket ? { value: editing.ticket.id, label: `${editing.ticket.number} · ${editing.ticket.title}` } : undefined);
  const [items, setItems] = useState<{ document_id: string; label: string; change_description: string }[]>(
    editing ? editing.items.map((i) => ({ document_id: i.document_id, label: `${i.doc_number} · ${i.title}`, change_description: i.change_description ?? '' }))
      : preset ? [{ document_id: preset.id, label: `${preset.doc_number} · ${preset.title}`, change_description: '' }] : [],
  );

  // Pickers search on the server: a library has more documents and records than one page.
  const [docSearch, setDocSearch] = useState('');
  const [ticketSearch, setTicketSearch] = useState('');
  const docQuery = useDebounced(docSearch);
  const ticketQuery = useDebounced(ticketSearch);
  const docs = useDocuments({ status: 'EFFECTIVE', search: docQuery || undefined, page_size: 50 });
  const tickets = useTickets({ search: ticketQuery || undefined, pageSize: 20, status: 'all' });
  const docOptions = useMemo(
    () => (docs.data?.data ?? []).filter((d) => !items.some((i) => i.document_id === d.id)).map((d) => ({ value: d.id, label: `${d.doc_number} · ${d.title}` })),
    [docs.data, items],
  );

  const ready = title.trim().length > 0 && !!type && reason.trim().length >= 10 && items.length > 0;
  const submit = () => {
    if (!type) return;
    save.mutate({
      id: editing?.id,
      body: {
        title: title.trim(), change_type: type, reason: reason.trim(), description: description.trim() || null, ticket_id: ticket?.value ?? null,
        items: items.map((i) => ({ document_id: i.document_id, change_description: i.change_description.trim() || null })),
      },
    }, {
      onSuccess: (r) => { message.success(editing ? 'Change request saved' : `${r.dcr_number} created as a draft`); onSaved(r); },
      onError: (e) => message.error(errorText(e)),
    });
  };

  return (
    <Modal open centered destroyOnHidden width={720} title={editing ? `Edit ${editing.dcr_number}` : 'New change request'} okText={editing ? 'Save' : 'Create draft'}
      okButtonProps={{ disabled: !ready, loading: save.isPending }} onOk={submit} onCancel={onClose}>
      <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-3">
        <Field label="Title" className="md:col-span-2"><Input value={title} maxLength={200} placeholder="What is changing" onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Type of change">
          <Select className="w-full" placeholder="Choose" value={type} onChange={setType} options={Object.entries(DCR_TYPE_LABELS).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Reason for change" hint="At least 10 characters." className="md:col-span-3">
          <Input.TextArea rows={2} value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label="Description (optional)" className="md:col-span-3">
          <Input.TextArea rows={2} value={description} maxLength={4000} placeholder="What will be different in the documents" onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label="Change control record (optional)" hint="Links this request to the change control that drives it." className="md:col-span-3">
          <Select className="w-full" allowClear showSearch labelInValue filterOption={false} placeholder="Search by number or title" value={ticket}
            loading={tickets.isFetching} onSearch={setTicketSearch} onChange={(v) => setTicket(v ?? undefined)}
            notFoundContent={tickets.isFetching ? 'Searching…' : 'No records found'}
            options={(tickets.data?.items ?? []).map((t) => ({ value: t.id, label: `${t.uniqueId} · ${t.title}` }))} />
        </Field>
        <Field label="Affected documents" hint="Effective documents only: approval opens a revision on each one." className="md:col-span-3">
          <Select className="w-full" showSearch filterOption={false} placeholder="Search effective documents to add" value={null} loading={docs.isFetching}
            onSearch={setDocSearch} notFoundContent={docs.isFetching ? 'Searching…' : 'No effective documents found'} options={docOptions}
            onChange={(v: string | null, opt) => { if (v) setItems([...items, { document_id: v, label: String((opt as { label: string }).label), change_description: '' }]); }} />
          {items.length > 0 && (
            <ul className="mt-2 space-y-2">
              {items.map((i, idx) => (
                <li key={i.document_id} className="rounded-lg border border-gray-200 p-2.5">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium text-gray-900">{i.label}</span>
                    <button type="button" className="text-[12px] font-medium text-red-700 hover:underline" onClick={() => setItems(items.filter((x) => x.document_id !== i.document_id))}>Remove</button>
                  </div>
                  <Input className="mt-1.5" size="small" value={i.change_description} maxLength={1000} placeholder="What changes in this document (optional)"
                    aria-label={`What changes in ${i.label}`}
                    onChange={(e) => setItems(items.map((x, n) => (n === idx ? { ...x, change_description: e.target.value } : x)))} />
                </li>
              ))}
            </ul>
          )}
        </Field>
      </div>
    </Modal>
  );
}

function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
