// The request log of an inspection, used live by the front room and the back
// room. Built for the keyboard: type what was asked and press Enter; the
// cursor stays in the box for the next one. Open requests show how long they
// have waited and turn red past the target time.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, DatePicker, Empty, Form, Input, Modal, Segmented, Table, Tooltip, type InputRef } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { AlertOctagon, Check, CornerDownLeft, Pencil } from 'lucide-react';
import { ReasonModal, RemoteSelect, Section, StatusTag, fmtDate, fmtDateTime } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import PersonSelect from './PersonSelect';
import { REQUEST_STATUS, fmtMinutes, type InspectionActionRun, type InspectionDetail, type InspectionRequest } from '../api';

type Filter = 'OPEN' | 'ALL' | 'PROVIDED' | 'DECLINED';
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const sameDay = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export default function RequestLog({ inspection: ins, busy, run }: { inspection: InspectionDetail; busy: boolean; run: InspectionActionRun }) {
  const me = useAuthStore((s) => s.user?.id) ?? null;
  const canEdit = ins.editable.requests;
  const [filter, setFilter] = useState<Filter>('OPEN');
  const [search, setSearch] = useState('');
  const [asked, setAsked] = useState('');
  const [inspector, setInspector] = useState(ins.lead_inspector ?? '');
  const [assignee, setAssignee] = useState<string | null>(null);
  const [providing, setProviding] = useState<InspectionRequest | null>(null);
  const [editing, setEditing] = useState<InspectionRequest | null>(null);
  const [declining, setDeclining] = useState<InspectionRequest | null>(null);
  const [now, setNow] = useState(Date.now());
  const box = useRef<InputRef>(null);
  const [provideForm] = Form.useForm();
  const [editForm] = Form.useForm();
  const [docTyped, setDocTyped] = useState(false);

  // The clock behind the waiting times: the server's figures are from the last read.
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);

  const age = (r: InspectionRequest) => (r.open ? Math.max(0, Math.floor((now - new Date(r.asked_at).getTime()) / 60_000)) : r.age_minutes);
  const late = (r: InspectionRequest) => (r.open ? age(r) > ins.request_target_minutes : r.over_target && r.status === 'PROVIDED');
  const open = ins.requests.filter((r) => r.open);
  const overTarget = open.filter(late).length;

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return ins.requests
      .filter((r) => filter === 'ALL' || (filter === 'OPEN' ? r.open : r.status === filter))
      .filter((r) => !term || [r.description, r.inspector_name, r.assigned_to_name, r.document_number, String(r.request_no)].some((x) => x?.toLowerCase().includes(term)))
      // Open: longest wait first. Otherwise newest first.
      .sort((a, b) => (filter === 'OPEN' ? new Date(a.asked_at).getTime() - new Date(b.asked_at).getTime() : b.request_no - a.request_no));
  }, [ins.requests, filter, search]);

  const log = () => {
    const description = asked.trim();
    if (description.length < 3 || busy) return;
    run({ method: 'post', path: '/requests', body: { description, inspector_name: inspector.trim() || null, assigned_to_id: assignee } }, 'Request logged', () => { setAsked(''); box.current?.focus(); });
  };
  const change = (r: InspectionRequest, body: Record<string, unknown>, ok: string, done?: () => void) => run({ method: 'put', path: `/requests/${r.id}`, body }, ok, done);

  const startProvide = (r: InspectionRequest) => {
    setDocTyped(!r.document_id && !!r.document_number);
    provideForm.resetFields();
    provideForm.setFieldsValue({
      provided_description: r.provided_description ?? undefined, document_id: r.document_id, document_number: r.document_number ?? undefined,
      reviewed_by_id: r.reviewed_by_id ?? me, provided_at: dayjs(),
    });
    setProviding(r);
  };
  const submitProvide = async () => {
    if (!providing) return;
    let v: { provided_description?: string; document_id?: string | null; document_number?: string; reviewed_by_id?: string | null; provided_at: Dayjs };
    try { v = await provideForm.validateFields(); } catch { return; }
    change(providing, {
      status: 'PROVIDED', provided_description: v.provided_description ?? null, document_id: docTyped ? null : v.document_id ?? null,
      document_number: docTyped ? v.document_number ?? null : undefined, reviewed_by_id: v.reviewed_by_id ?? null, provided_at: v.provided_at.toISOString(),
    }, `Request ${providing.request_no} provided`, () => setProviding(null));
  };
  const startEdit = (r: InspectionRequest) => {
    editForm.resetFields();
    editForm.setFieldsValue({ description: r.description, inspector_name: r.inspector_name ?? undefined, assigned_to_id: r.assigned_to_id, notes: r.notes ?? undefined, asked_at: dayjs(r.asked_at) });
    setEditing(r);
  };
  const submitEdit = async () => {
    if (!editing) return;
    let v: { description: string; inspector_name?: string; assigned_to_id?: string | null; notes?: string; asked_at: Dayjs };
    try { v = await editForm.validateFields(); } catch { return; }
    change(editing, { description: v.description, inspector_name: v.inspector_name ?? null, assigned_to_id: v.assigned_to_id ?? null, notes: v.notes ?? null, asked_at: v.asked_at.toISOString() }, 'Request saved', () => setEditing(null));
  };

  return (
    <div className="space-y-4">
      <Section
        title="Request log"
        aside={
          <span className="flex items-center gap-3 text-[12px] text-gray-600">
            <span><span className="font-semibold tabular-nums text-gray-900">{open.length}</span> open</span>
            <span className={overTarget ? 'inline-flex items-center gap-1 font-semibold text-red-700' : ''}>{overTarget > 0 && <AlertOctagon size={12} aria-hidden />}<span className="tabular-nums">{overTarget}</span> past {ins.request_target_minutes} min</span>
          </span>
        }
      >
        {canEdit && (
          <div className="mb-3 grid grid-cols-1 gap-2 rounded-md border border-blue-100 bg-blue-50/40 p-3 lg:grid-cols-[1fr_200px_230px_auto]">
            <Input
              ref={box} autoFocus value={asked} maxLength={4000} placeholder="What was asked for? Type it and press Enter" aria-label="What was asked for"
              onChange={(e) => setAsked(e.target.value)} onPressEnter={log}
            />
            <Input value={inspector} maxLength={200} placeholder="Asked by (inspector)" aria-label="Asked by" onChange={(e) => setInspector(e.target.value)} onPressEnter={log} />
            <PersonSelect value={assignee} onChange={setAssignee} placeholder="Assign to (optional)" />
            <Button type="primary" icon={<CornerDownLeft size={13} />} loading={busy} disabled={asked.trim().length < 3} onClick={log}>Log request</Button>
            <p className="text-[12px] text-gray-500 lg:col-span-4">The time asked is recorded as now; correct it afterwards with Edit if the request was made earlier.</p>
          </div>
        )}

        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Segmented
            size="small" aria-label="Show" value={filter} onChange={(v) => setFilter(v as Filter)}
            options={[
              { value: 'OPEN', label: `Open (${open.length})` }, { value: 'ALL', label: `All (${ins.requests.length})` },
              { value: 'PROVIDED', label: `Provided (${ins.requests.filter((r) => r.status === 'PROVIDED').length})` },
              { value: 'DECLINED', label: `Declined (${ins.requests.filter((r) => r.status === 'DECLINED').length})` },
            ]}
          />
          <Input allowClear size="small" style={{ width: 240 }} placeholder="Search the log" aria-label="Search the log" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        <Table<InspectionRequest>
          size="small" rowKey="id" dataSource={rows} scroll={{ x: 1180 }} pagination={{ pageSize: 50, showSizeChanger: false, hideOnSinglePage: true }}
          rowClassName={(r) => (r.open && late(r) ? 'bg-red-50/50' : '')}
          locale={{
            emptyText: (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={
                ins.requests.length === 0 ? (canEdit ? 'No requests yet. Log the first one in the box above.' : 'No requests were logged for this inspection.')
                  : filter === 'OPEN' && !search ? 'No open requests: everything asked for has been provided or declined.' : 'No requests match.'
              } />
            ),
          }}
          columns={[
            { title: 'No.', width: 60, render: (_, r) => <span className="font-medium tabular-nums text-gray-900">{r.request_no}</span> },
            { title: 'Asked', width: 110, render: (_, r) => <span className="whitespace-nowrap tabular-nums" title={fmtDateTime(r.asked_at)}>{sameDay(r.asked_at) ? time(r.asked_at) : `${fmtDate(r.asked_at).slice(0, 6)} ${time(r.asked_at)}`}</span> },
            { title: 'What was asked', render: (_, r) => <div className="min-w-[260px]"><div className="whitespace-pre-wrap text-gray-900">{r.description}</div>{r.inspector_name && <div className="text-[11.5px] text-gray-500">Asked by {r.inspector_name}</div>}{r.notes && <div className="text-[11.5px] text-gray-500">Note: {r.notes}</div>}</div> },
            { title: 'Assigned to', width: 150, ellipsis: true, render: (_, r) => r.assigned_to_name ?? <span className="text-gray-400">Unassigned</span> },
            { title: 'Status', width: 130, render: (_, r) => <StatusTag tone={REQUEST_STATUS[r.status]?.tone ?? 'neutral'} title={r.decline_reason ?? undefined}>{r.status_name}</StatusTag> },
            {
              title: 'Waiting / took', width: 130,
              render: (_, r) => (
                <span className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums ${late(r) ? 'font-semibold text-red-700' : r.open ? 'font-medium text-gray-900' : 'text-gray-600'}`}>
                  {late(r) && <AlertOctagon size={12} aria-label="Past the target time" />}{fmtMinutes(age(r))}
                </span>
              ),
            },
            {
              title: 'What was provided', width: 230,
              render: (_, r) => (r.status === 'PROVIDED' ? (
                <div className="text-[12.5px]">
                  <div>{[r.document_number, r.provided_description].filter(Boolean).join(' · ')}</div>
                  <div className="text-[11.5px] text-gray-500">{r.provided_at && time(r.provided_at)}{r.reviewed_by_name && ` · reviewed by ${r.reviewed_by_name}`}</div>
                </div>
              ) : r.status === 'DECLINED' ? <span className="text-[12.5px] text-gray-600">{r.decline_reason}</span>
                : r.reviewed_by_name ? <span className="text-[11.5px] text-gray-500">Reviewed by {r.reviewed_by_name}</span> : <span className="text-gray-400">—</span>),
            },
            ...(canEdit ? [{
              title: '', width: 290, fixed: 'right' as const,
              render: (_: unknown, r: InspectionRequest) => (
                <span className="flex flex-wrap items-center gap-1">
                  {r.status === 'OPEN' && <Button size="small" disabled={busy} onClick={() => change(r, { status: 'RETRIEVING', assigned_to_id: r.assigned_to_id ?? me }, `Request ${r.request_no}: being retrieved`)}>Retrieving</Button>}
                  {(r.status === 'OPEN' || r.status === 'RETRIEVING') && <Button size="small" disabled={busy} onClick={() => change(r, { status: 'UNDER_REVIEW' }, `Request ${r.request_no}: under review`)}>To review</Button>}
                  {r.open && <Button size="small" type="primary" icon={<Check size={12} />} disabled={busy} onClick={() => startProvide(r)}>Provide</Button>}
                  {r.open && <Button size="small" danger type="text" disabled={busy} onClick={() => setDeclining(r)}>Decline</Button>}
                  {!r.open && <Button size="small" type="link" disabled={busy} onClick={() => change(r, { status: 'OPEN' }, `Request ${r.request_no} reopened`)}>Reopen</Button>}
                  <Tooltip title="Edit"><Button size="small" type="text" aria-label={`Edit request ${r.request_no}`} icon={<Pencil size={12} />} onClick={() => startEdit(r)} /></Tooltip>
                </span>
              ),
            }] : []),
          ]}
        />
      </Section>

      <Section title="Daily summary" aside={<span className="text-[11px] text-gray-500">Target: answer within {ins.request_target_minutes} minutes</span>}>
        {ins.request_summary.length === 0 ? <p className="text-sm text-gray-600">The summary appears once requests are logged.</p> : (
          <Table
            size="small" rowKey="day" pagination={false} dataSource={ins.request_summary} scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Day', render: (_, d) => fmtDate(`${d.day}T12:00:00`) },
              { title: 'Asked', align: 'right', dataIndex: 'asked' },
              { title: 'Provided', align: 'right', dataIndex: 'provided' },
              { title: 'Declined', align: 'right', dataIndex: 'declined' },
              { title: 'Still open', align: 'right', render: (_, d) => <span className={d.open ? 'font-semibold text-amber-700' : ''}>{d.open}</span> },
              { title: 'Past the target', align: 'right', render: (_, d) => <span className={d.over_target ? 'font-semibold text-red-700' : ''}>{d.over_target}</span> },
              { title: 'Average time to provide', align: 'right', render: (_, d) => (d.avg_minutes === null ? '—' : fmtMinutes(d.avg_minutes)) },
            ]}
          />
        )}
      </Section>

      <Modal open={!!providing} title={providing ? `Provide request ${providing.request_no}` : ''} okText="Mark as provided" okButtonProps={{ loading: busy }} onOk={submitProvide} onCancel={() => setProviding(null)} destroyOnHidden width={560}>
        {providing && <p className="mb-3 rounded-md bg-gray-50 px-3 py-2 text-[13px] text-gray-700">{providing.description}</p>}
        <Form form={provideForm} layout="vertical" requiredMark="optional">
          <Form.Item label="Document" extra={docTyped ? undefined : 'Pick a controlled document, or type its number if it is not in the list.'}>
            {docTyped ? (
              <Form.Item name="document_number" noStyle><Input maxLength={100} placeholder="Document number or title" /></Form.Item>
            ) : (
              <Form.Item name="document_id" noStyle>
                <DocumentSelect initialLabel={providing?.document_number} onUnavailable={() => setDocTyped(true)} />
              </Form.Item>
            )}
            <button type="button" className="mt-1 text-[12px] font-medium text-blue-700 hover:underline" onClick={() => setDocTyped((x) => !x)}>{docTyped ? 'Choose from the document list' : 'Not in the list? Type it'}</button>
          </Form.Item>
          <Form.Item name="provided_description" label="What was provided" extra="Needed when no document is named: copies, a walk-through, an explanation.">
            <Input.TextArea rows={2} maxLength={4000} />
          </Form.Item>
          <div className="grid grid-cols-2 gap-x-4">
            <Form.Item name="reviewed_by_id" label="Reviewed before release by" rules={[{ required: true, message: 'Record who reviewed it' }]}><PersonSelect initialLabel={providing?.reviewed_by_name} /></Form.Item>
            <Form.Item name="provided_at" label="Time provided" rules={[{ required: true, message: 'Give the time' }]}><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" className="w-full" /></Form.Item>
          </div>
        </Form>
      </Modal>

      <Modal open={!!editing} title={editing ? `Edit request ${editing.request_no}` : ''} okText="Save" okButtonProps={{ loading: busy }} onOk={submitEdit} onCancel={() => setEditing(null)} destroyOnHidden width={560}>
        <Form form={editForm} layout="vertical" requiredMark="optional">
          <Form.Item name="description" label="What was asked" rules={[{ required: true, message: 'Say what was asked for' }, { min: 3, message: 'At least 3 characters' }]}><Input.TextArea rows={3} maxLength={4000} /></Form.Item>
          <div className="grid grid-cols-2 gap-x-4">
            <Form.Item name="inspector_name" label="Asked by"><Input maxLength={200} /></Form.Item>
            <Form.Item name="asked_at" label="Time asked" rules={[{ required: true, message: 'Give the time' }]}><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" className="w-full" /></Form.Item>
          </div>
          <Form.Item name="assigned_to_id" label="Assigned to"><PersonSelect initialLabel={editing?.assigned_to_name} /></Form.Item>
          <Form.Item name="notes" label="Notes"><Input.TextArea rows={2} maxLength={4000} /></Form.Item>
        </Form>
      </Modal>

      <ReasonModal
        open={!!declining} title={declining ? `Decline request ${declining.request_no}` : ''} okText="Decline" busy={busy}
        intro="The request stays in the log, marked declined with this reason."
        onCancel={() => setDeclining(null)}
        onOk={(reason) => declining && change(declining, { status: 'DECLINED', decline_reason: reason }, `Request ${declining.request_no} declined`, () => setDeclining(null))}
      />
    </div>
  );
}

/** A controlled document picked from document management. Falls back to typing when that module cannot be read. */
function DocumentSelect({ value, onChange, initialLabel, onUnavailable }: { value?: string | null; onChange?: (v: string | null) => void; initialLabel?: string | null; onUnavailable: () => void }) {
  return (
    <RemoteSelect
      url="/inspections/lookups/documents" value={value ?? null} initialLabel={initialLabel} placeholder="Search by document number or title"
      label={(d) => [d.number, d.title].filter(Boolean).join(' · ')} onChange={(id) => onChange?.(id)}
      fallback={<Unavailable onUnavailable={onUnavailable} />}
    />
  );
}
function Unavailable({ onUnavailable }: { onUnavailable: () => void }) {
  useEffect(() => { onUnavailable(); }, [onUnavailable]);
  return null;
}
