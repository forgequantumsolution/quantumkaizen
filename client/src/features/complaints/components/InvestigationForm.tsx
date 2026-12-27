// The investigation of a complaint: batch record review, retained sample
// check, laboratory reference, root cause, the "justified?" decision and the
// impact on other batches and markets. Editable only while under investigation.
import { useEffect } from 'react';
import { Button, Form, Input, Radio, Select } from 'antd';
import { Field, Fields, Section, fmtDate, options } from '@/components/record/RecordParts';
import { useLookup } from '@/components/record/recordApi';
import { BATCH_RECORD_LABEL, BATCH_RECORD_REVIEWS, JUSTIFIED, JUSTIFIED_LABEL, RETAINED_LABEL, RETAINED_RESULTS, type ComplaintDetail, type RetainedOption } from '../api';

const yesNo = (v: boolean | null) => (v === null ? null : v ? 'Yes' : 'No');
const YES_NO = [{ value: true, label: 'Yes' }, { value: false, label: 'No' }];

export default function InvestigationForm({ complaint: c, busy, onSave }: { complaint: ComplaintDetail; busy: boolean; onSave: (body: Record<string, unknown>) => void }) {
  const [form] = Form.useForm();
  const editable = c.editable.investigation;
  const retained = useLookup<RetainedOption>('/complaints/lookups/retained-samples', { batch_id: c.batch_id ?? undefined }, editable && !!c.batch_id);

  useEffect(() => {
    form.setFieldsValue({
      batch_record_review: c.batch_record_review ?? undefined, batch_record_notes: c.batch_record_notes ?? undefined,
      retained_sample_id: c.retained_sample_id ?? undefined, retained_sample_result: c.retained_sample_result ?? undefined, retained_sample_notes: c.retained_sample_notes ?? undefined,
      lab_reference: c.lab_reference ?? undefined, root_cause: c.root_cause ?? undefined, root_cause_category: c.root_cause_category ?? undefined,
      justified: c.justified ?? undefined, investigation_summary: c.investigation_summary ?? undefined,
      other_batches_affected: c.other_batches_affected ?? undefined, other_markets_affected: c.other_markets_affected ?? undefined, impact_assessment: c.impact_assessment ?? undefined,
    });
  }, [c, form]);

  if (!editable) {
    const started = !!(c.batch_record_review || c.retained_sample_result || c.root_cause || c.justified);
    return (
      <div className="space-y-4">
        <Section title="Investigation" aside={c.investigation_completed_at && <span className="text-[11px] text-gray-500">Completed {fmtDate(c.investigation_completed_at)}{c.investigation_completed_by_name && ` by ${c.investigation_completed_by_name}`}</span>}>
          {!started ? (
            <p className="text-sm text-gray-600">{c.status === 'RECEIVED' || c.status === 'CLASSIFIED' ? 'The investigation has not started. Classify the complaint, assign an owner and start the investigation.' : 'No investigation was recorded.'}</p>
          ) : (
            <Fields>
              <Field label="Batch record review">{c.batch_record_review && BATCH_RECORD_LABEL[c.batch_record_review]}</Field>
              <Field label="Retained sample check">{c.retained_sample_result && RETAINED_LABEL[c.retained_sample_result]}</Field>
              <Field label="Laboratory testing reference">{c.lab_reference}</Field>
              <Field label="Batch record review notes" wide>{c.batch_record_notes}</Field>
              <Field label="Retained sample notes" wide>{c.retained_sample_notes}</Field>
              <Field label="Root cause" wide>{c.root_cause}</Field>
              <Field label="Root cause category">{c.root_cause_category}</Field>
              <Field label="Complaint justified?">{c.justified && JUSTIFIED_LABEL[c.justified]}</Field>
              <Field label="Investigation summary" wide>{c.investigation_summary}</Field>
            </Fields>
          )}
        </Section>
        {started && (
          <Section title="Impact on other batches and markets">
            <Fields>
              <Field label="Other batches affected">{yesNo(c.other_batches_affected)}</Field>
              <Field label="Other markets affected">{yesNo(c.other_markets_affected)}</Field>
              <Field label="Impact assessment" wide>{c.impact_assessment}</Field>
            </Fields>
          </Section>
        )}
      </div>
    );
  }

  return (
    <Form form={form} layout="vertical" requiredMark={false} onFinish={(v) => onSave(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x ?? null])))} className="space-y-4">
      <Section title="Investigation" aside={<Button type="primary" size="small" htmlType="submit" loading={busy}>Save investigation</Button>}>
        <p className="mb-3 text-[12px] text-gray-500">Save as you go. Every item marked * must be recorded before the investigation can be completed.</p>
        <div className="grid grid-cols-1 gap-x-4 lg:grid-cols-2">
          <Form.Item name="batch_record_review" label="Batch record review *"><Select allowClear placeholder="Result of the review" options={options(BATCH_RECORD_REVIEWS, BATCH_RECORD_LABEL)} /></Form.Item>
          <Form.Item name="retained_sample_result" label="Retained sample check *"><Select allowClear placeholder="Result of the check" options={options(RETAINED_RESULTS, RETAINED_LABEL)} /></Form.Item>
          <Form.Item name="batch_record_notes" label="Batch record review notes"><Input.TextArea rows={3} maxLength={4000} /></Form.Item>
          <Form.Item name="retained_sample_notes" label="Retained sample notes"><Input.TextArea rows={3} maxLength={4000} /></Form.Item>
          {c.batch_id && retained.data?.available && (
            <Form.Item name="retained_sample_id" label="Retained sample examined" extra={retained.data.data.length ? undefined : 'No retained sample is recorded for this batch.'}>
              <Select allowClear placeholder="Choose the retained sample" disabled={!retained.data.data.length} options={retained.data.data.map((r) => ({ value: r.id, label: `${r.code} · ${r.qty_remaining} ${r.unit} left · ${r.status.toLowerCase().replace(/_/g, ' ')}` }))} />
            </Form.Item>
          )}
          <Form.Item name="lab_reference" label="Laboratory testing reference" extra="Sample or report number of any testing done for this complaint."><Input maxLength={200} /></Form.Item>
        </div>
        <Form.Item name="root_cause" label="Root cause *"><Input.TextArea rows={4} maxLength={8000} showCount /></Form.Item>
        <div className="grid grid-cols-1 gap-x-4 lg:grid-cols-2">
          <Form.Item name="root_cause_category" label="Root cause category"><Input maxLength={100} placeholder="e.g. Packaging line, distribution, storage by customer" /></Form.Item>
          <Form.Item name="justified" label="Is the complaint justified? *"><Radio.Group options={options(JUSTIFIED, JUSTIFIED_LABEL)} /></Form.Item>
        </div>
        <Form.Item name="investigation_summary" label="Investigation summary"><Input.TextArea rows={3} maxLength={8000} /></Form.Item>
      </Section>
      <Section title="Impact on other batches and markets">
        <div className="grid grid-cols-1 gap-x-4 lg:grid-cols-2">
          <Form.Item name="other_batches_affected" label="Are other batches affected? *"><Radio.Group options={YES_NO} /></Form.Item>
          <Form.Item name="other_markets_affected" label="Are other markets affected?"><Radio.Group options={YES_NO} /></Form.Item>
        </div>
        <Form.Item name="impact_assessment" label="Impact assessment" extra="Which batches and markets were considered, and why they are or are not affected." className="!mb-0"><Input.TextArea rows={3} maxLength={8000} /></Form.Item>
      </Section>
    </Form>
  );
}
