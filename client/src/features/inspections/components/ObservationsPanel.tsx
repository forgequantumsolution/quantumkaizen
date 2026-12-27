// The observations the inspectors left, in their words, with the authority's
// own reference and the requests each one came from.
import { useState } from 'react';
import { Button, Empty, Form, Input, Modal, Select } from 'antd';
import { Pencil, Plus } from 'lucide-react';
import { ReasonModal, Section, StatusTag } from '@/components/record/RecordParts';
import { CLASSIFICATION, CLASSIFICATIONS, type InspectionActionRun, type InspectionDetail, type Observation } from '../api';

export default function ObservationsPanel({ inspection: ins, busy, run, onRespond }: { inspection: InspectionDetail; busy: boolean; run: InspectionActionRun; onRespond: () => void }) {
  const canEdit = ins.editable.observations;
  const [form] = Form.useForm();
  const [editing, setEditing] = useState<Observation | 'new' | null>(null);
  const [withdrawing, setWithdrawing] = useState<Observation | null>(null);
  const active = ins.observations.filter((o) => !o.is_withdrawn);

  const start = (o: Observation | 'new') => {
    form.resetFields();
    if (o !== 'new') form.setFieldsValue({ text: o.text, classification: o.classification, authority_reference: o.authority_reference ?? undefined, area: o.area ?? undefined, request_ids: o.request_ids });
    setEditing(o);
  };
  const submit = async () => {
    if (!editing) return;
    let v: { text: string; classification: string; authority_reference?: string; area?: string; request_ids?: string[] };
    try { v = await form.validateFields(); } catch { return; }
    const body = { text: v.text, classification: v.classification, authority_reference: v.authority_reference ?? null, area: v.area ?? null, request_ids: v.request_ids ?? [] };
    if (editing === 'new') run({ method: 'post', path: '/observations', body }, 'Observation recorded', () => setEditing(null));
    else run({ method: 'put', path: `/observations/${editing.id}`, body }, 'Observation saved', () => setEditing(null));
  };
  const add = canEdit && <Button size="small" icon={<Plus size={13} />} onClick={() => start('new')}>Record an observation</Button>;

  return (
    <div className="space-y-4">
      <Section title={`Observations${active.length ? ` (${active.length})` : ''}`} aside={add}>
        {ins.observations.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={canEdit ? 'No observations recorded. Record each one as the inspector wrote it.' : ins.status === 'PLANNED' ? 'Observations are recorded once the inspection has started.' : 'No observations were recorded for this inspection.'}>
            {canEdit && <Button type="primary" onClick={() => start('new')}>Record an observation</Button>}
          </Empty>
        ) : (
          <ol className="space-y-3">
            {ins.observations.map((o) => (
              <li key={o.id} className={`rounded-md border p-3 ${o.is_withdrawn ? 'border-gray-200 bg-gray-50' : 'border-gray-200'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-gray-900">Observation {o.observation_no}</span>
                  <StatusTag tone={CLASSIFICATION[o.classification]?.tone ?? 'neutral'}>{o.classification_name}</StatusTag>
                  {o.authority_reference && <span className="text-[12px] text-gray-600">{o.authority_reference}</span>}
                  {o.area && <span className="text-[12px] text-gray-600">· {o.area}</span>}
                  {o.is_withdrawn && <StatusTag tone="neutral" title={o.withdrawn_reason ?? undefined}>Withdrawn</StatusTag>}
                  {canEdit && !o.is_withdrawn && (
                    <span className="ml-auto flex items-center gap-1">
                      <Button size="small" type="text" icon={<Pencil size={12} />} onClick={() => start(o)}>Edit</Button>
                      <Button size="small" type="text" danger onClick={() => setWithdrawing(o)}>Withdraw</Button>
                    </span>
                  )}
                </div>
                <p className={`mt-2 whitespace-pre-wrap text-[13px] ${o.is_withdrawn ? 'text-gray-500 line-through' : 'text-gray-900'}`}>{o.text}</p>
                {o.is_withdrawn && o.withdrawn_reason && <p className="mt-1 text-[12px] text-gray-600">Withdrawn: {o.withdrawn_reason}</p>}
                {!o.is_withdrawn && (
                  <p className="mt-2 text-[12px] text-gray-600">
                    {o.requests.length > 0 && <>From {o.requests.length === 1 ? 'request' : 'requests'} {o.requests.map((r) => r.request_no).join(', ')} · </>}
                    {o.response_text ? 'Response written' : 'No response yet'} · {o.commitments.filter((c) => c.status !== 'CANCELLED').length} {o.commitments.filter((c) => c.status !== 'CANCELLED').length === 1 ? 'commitment' : 'commitments'}
                  </p>
                )}
              </li>
            ))}
          </ol>
        )}
        {active.length > 0 && <p className="mt-3 text-[13px] text-gray-600">The response to each observation and its commitments are written under <button type="button" className="font-medium text-blue-700 hover:underline" onClick={onRespond}>Response and commitments</button>.</p>}
      </Section>

      <Modal open={!!editing} title={editing === 'new' ? 'Record an observation' : editing ? `Edit observation ${editing.observation_no}` : ''} okText="Save" okButtonProps={{ loading: busy }} onOk={submit} onCancel={() => setEditing(null)} destroyOnHidden width={640}>
        <Form form={form} layout="vertical" requiredMark="optional">
          <Form.Item name="text" label="Observation, as written by the inspector" rules={[{ required: true, message: 'Write the observation' }, { min: 10, message: 'At least 10 characters' }]}>
            <Input.TextArea rows={5} maxLength={8000} showCount />
          </Form.Item>
          <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
            <Form.Item name="classification" label="Classification" rules={[{ required: true, message: 'Choose the classification' }]}>
              <Select placeholder="Choose" options={CLASSIFICATIONS.map((c) => ({ value: c, label: CLASSIFICATION[c].label }))} />
            </Form.Item>
            <Form.Item name="authority_reference" label="Authority's reference" extra="e.g. 483 item 2"><Input maxLength={100} /></Form.Item>
            <Form.Item name="area" label="Area or system"><Input maxLength={200} placeholder="e.g. Laboratory controls" /></Form.Item>
          </div>
          <Form.Item name="request_ids" label="Requests it came from">
            <Select mode="multiple" allowClear optionFilterProp="label" placeholder={ins.requests.length ? 'Choose from the request log' : 'No requests were logged'} disabled={!ins.requests.length}
              options={ins.requests.map((r) => ({ value: r.id, label: `${r.request_no}. ${r.description.slice(0, 80)}` }))} />
          </Form.Item>
        </Form>
      </Modal>

      <ReasonModal
        open={!!withdrawing} title={withdrawing ? `Withdraw observation ${withdrawing.observation_no}` : ''} busy={busy}
        intro="Use this for an observation recorded in error, or one the authority removed. It stays on the record, marked withdrawn."
        onCancel={() => setWithdrawing(null)}
        onOk={(reason) => withdrawing && run({ method: 'post', path: `/observations/${withdrawing.id}/withdraw`, body: { reason } }, 'Observation withdrawn', () => setWithdrawing(null))}
      />
    </div>
  );
}
