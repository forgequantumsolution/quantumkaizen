// Readiness: the live figures an inspector would find today, counted from the
// modules that own the records, and the checklist run before the inspection.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Empty, Form, Input, Modal, Progress, Select, Table } from 'antd';
import { AlertOctagon, CheckCircle2, MinusCircle, Pencil, Plus, RefreshCw } from 'lucide-react';
import { ErrorState, Loading, Section, StatusTag } from '@/components/record/RecordParts';
import PersonSelect from './PersonSelect';
import { READINESS_STATE_LABEL, READINESS_TONE, useInspectionOptions, useReadinessSnapshot, type InspectionActionRun, type InspectionDetail, type ReadinessItem } from '../api';

export default function ReadinessPanel({ inspection: ins, busy, run }: { inspection: InspectionDetail; busy: boolean; run: InspectionActionRun }) {
  const canEdit = ins.editable.readiness;
  const snap = useReadinessSnapshot(ins.id);
  const { data: opts } = useInspectionOptions();
  const [form] = Form.useForm();
  const [editing, setEditing] = useState<ReadinessItem | 'new' | null>(null);
  const { items, overall, by_area: areas } = ins.readiness;
  const statuses = (opts?.readiness_statuses ?? []).map((s) => ({ value: s.code, label: s.name }));

  const start = (item: ReadinessItem | 'new') => {
    form.resetFields();
    if (item !== 'new') form.setFieldsValue({ area: item.area, item: item.item, owner_id: item.owner_id, status: item.status, evidence_note: item.evidence_note ?? undefined });
    setEditing(item);
  };
  const submit = async () => {
    if (!editing) return;
    let v: { area: string; item: string; owner_id?: string | null; status?: string; evidence_note?: string };
    try { v = await form.validateFields(); } catch { return; }
    if (editing === 'new') run({ method: 'post', path: '/readiness', body: { area: v.area, item: v.item, owner_id: v.owner_id ?? null } }, 'Item added', () => setEditing(null));
    else run({ method: 'put', path: `/readiness/${editing.id}`, body: { area: v.area, item: v.item, owner_id: v.owner_id ?? null, status: v.status, evidence_note: v.evidence_note ?? null } }, 'Item saved', () => setEditing(null));
  };

  return (
    <div className="space-y-4">
      <Section
        title="Where the site stands today"
        aside={<button type="button" onClick={() => snap.refetch()} disabled={snap.isFetching} title="Refresh" aria-label="Refresh the figures" className="inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100 disabled:opacity-60"><RefreshCw size={14} className={snap.isFetching ? 'animate-spin' : ''} /></button>}
      >
        {snap.isLoading ? <Loading label="Counting" /> : snap.isError || !snap.data ? <ErrorState error={snap.error} what="The readiness figures" onRetry={() => snap.refetch()} /> : (
          <>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {snap.data.data.map((r) => {
                const body = (
                  <>
                    <span className="flex items-center gap-1.5 text-[12px] text-gray-600">
                      {!r.available ? <MinusCircle size={13} className="text-gray-400" aria-hidden /> : r.count ? <AlertOctagon size={13} className="text-red-600" aria-hidden /> : <CheckCircle2 size={13} className="text-emerald-600" aria-hidden />}
                      <span className="truncate" title={r.label}>{r.label}</span>
                    </span>
                    <span className={`mt-1 block text-xl font-semibold tabular-nums ${!r.available ? 'text-gray-400' : r.count ? 'text-red-700' : 'text-gray-900'}`}>{r.available ? r.count : '—'}</span>
                    <span className="block truncate text-[11.5px] text-gray-500" title={r.note}>{r.note}</span>
                  </>
                );
                return <li key={r.key}>{r.available && r.path ? <Link to={r.path} className="block rounded-md border border-gray-200 px-3 py-2 hover:bg-gray-50">{body}</Link> : <div className="rounded-md border border-gray-200 px-3 py-2">{body}</div>}</li>;
              })}
            </ul>
            <p className="mt-2 text-[12px] text-gray-500">Counted now from the modules that own the records. A figure is shown only for a module that is switched on and that you may see.</p>
          </>
        )}
      </Section>

      <Section
        title="Readiness checklist"
        aside={<>{items.length > 0 && <StatusTag tone={READINESS_TONE[overall.state] ?? 'neutral'}>{READINESS_STATE_LABEL[overall.state] ?? overall.state}{overall.ready_pct !== null && ` · ${overall.ready_pct}% ready`}</StatusTag>}{canEdit && items.length > 0 && <Button size="small" icon={<Plus size={13} />} onClick={() => start('new')}>Add an item</Button>}</>}
      >
        {items.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={canEdit ? `No checklist yet. Start from the template (${opts?.readiness_template.length ?? 18} items across documents, training, facility, data integrity, open CAPAs and previous commitments), then add your own.` : 'No readiness checklist was run for this inspection.'}>
            {canEdit && <Button type="primary" loading={busy} onClick={() => run({ method: 'post', path: '/readiness/start' }, 'Checklist started')}>Start from the template</Button>}
          </Empty>
        ) : (
          <>
            <ul className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {areas.map((a) => (
                <li key={a.area} className="rounded-md border border-gray-200 px-3 py-2">
                  <div className="flex items-center justify-between gap-2"><span className="truncate text-[12.5px] font-medium text-gray-900">{a.name}</span><StatusTag tone={READINESS_TONE[a.state] ?? 'neutral'}>{READINESS_STATE_LABEL[a.state] ?? a.state}</StatusTag></div>
                  <Progress percent={a.ready_pct ?? 0} size="small" showInfo={false} status={a.not_ready ? 'exception' : 'normal'} />
                  <div className="text-[11.5px] text-gray-500">{a.ready} of {a.applicable} ready{a.not_ready > 0 && <span className="font-semibold text-red-700"> · {a.not_ready} not ready</span>}</div>
                </li>
              ))}
            </ul>
            <Table<ReadinessItem>
              size="small" rowKey="id" pagination={false} dataSource={items} scroll={{ x: 980 }}
              rowClassName={(r) => (r.status === 'NOT_READY' ? 'bg-red-50/40' : '')}
              columns={[
                { title: 'Area', width: 170, render: (_, r) => r.area_name },
                { title: 'Item', render: (_, r) => <div className="min-w-[260px]">{r.item}{r.evidence_note && <div className="text-[11.5px] text-gray-500">Evidence: {r.evidence_note}</div>}</div> },
                { title: 'Owner', width: 150, ellipsis: true, render: (_, r) => r.owner_name ?? <span className="text-gray-400">Unassigned</span> },
                {
                  title: 'Status', width: 170,
                  render: (_, r) => (canEdit
                    ? <Select size="small" className="w-full" aria-label={`Status of: ${r.item}`} value={r.status} disabled={busy} options={statuses} onChange={(status) => run({ method: 'put', path: `/readiness/${r.id}`, body: { status } }, 'Status saved')} />
                    : <StatusTag tone={READINESS_TONE[r.status] ?? 'neutral'}>{r.status_name}</StatusTag>),
                },
                ...(canEdit ? [{ title: '', width: 80, render: (_: unknown, r: ReadinessItem) => <Button size="small" type="text" icon={<Pencil size={12} />} onClick={() => start(r)}>Edit</Button> }] : []),
              ]}
            />
          </>
        )}
      </Section>

      <Modal open={!!editing} title={editing === 'new' ? 'Add a checklist item' : 'Edit checklist item'} okText="Save" okButtonProps={{ loading: busy }} onOk={submit} onCancel={() => setEditing(null)} destroyOnHidden width={560}>
        <Form form={form} layout="vertical" requiredMark="optional">
          <Form.Item name="area" label="Area" rules={[{ required: true, message: 'Choose the area' }]}><Select placeholder="Choose" options={(opts?.readiness_areas ?? []).map((a) => ({ value: a.code, label: a.name }))} /></Form.Item>
          <Form.Item name="item" label="Item" rules={[{ required: true, message: 'Describe the item' }, { min: 3, message: 'At least 3 characters' }]}><Input.TextArea rows={2} maxLength={500} /></Form.Item>
          <Form.Item name="owner_id" label="Owner"><PersonSelect initialLabel={editing && editing !== 'new' ? editing.owner_name : null} /></Form.Item>
          {editing !== 'new' && (
            <>
              <Form.Item name="status" label="Status"><Select options={statuses} /></Form.Item>
              <Form.Item name="evidence_note" label="Evidence note" extra="What was checked, and where the evidence is."><Input.TextArea rows={2} maxLength={4000} /></Form.Item>
            </>
          )}
        </Form>
      </Modal>
    </div>
  );
}
