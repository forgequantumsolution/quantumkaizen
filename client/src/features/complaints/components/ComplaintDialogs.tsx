// The small dialogs of a complaint record: classification, owner,
// acknowledgement, reportability and response to the complainant.
import { useEffect } from 'react';
import { Alert, DatePicker, Form, Input, Modal, Radio, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { RemoteSelect, options } from '@/components/record/RecordParts';
import { CATEGORIES, CATEGORY_LABEL, SEVERITIES, type ComplaintDetail } from '../api';

export type DialogKind = 'classification' | 'owner' | 'acknowledgement' | 'reportability' | 'response';
const notFuture = (d: Dayjs) => d.isAfter(dayjs().endOf('day'));

const TITLE: Record<DialogKind, string> = {
  classification: 'Classify the complaint',
  owner: 'Assign the investigation owner',
  acknowledgement: 'Record the acknowledgement',
  reportability: 'Reportability to an authority',
  response: 'Response to the complainant',
};

export default function ComplaintDialog({ kind, complaint: c, busy, onSubmit, onClose }: {
  kind: DialogKind | null; complaint: ComplaintDetail; busy: boolean; onSubmit: (kind: DialogKind, body: Record<string, unknown>) => void; onClose: () => void;
}) {
  const [form] = Form.useForm();
  const reportable = Form.useWatch('reportable', form);
  const ownerId = Form.useWatch('owner_id', form) as string | undefined;
  const severity = Form.useWatch('severity', form) as keyof ComplaintDetail['due_rules']['investigation_days'] | undefined;

  useEffect(() => {
    if (!kind) return;
    form.resetFields();
    if (kind === 'classification') form.setFieldsValue({ severity: c.severity ?? undefined, category: c.category ?? undefined, defect_type: c.defect_type ?? undefined });
    if (kind === 'owner') form.setFieldsValue({ owner_id: c.owner_id ?? undefined });
    if (kind === 'acknowledgement') form.setFieldsValue({ acknowledged_at: c.acknowledged_at ? dayjs(c.acknowledged_at) : dayjs(), method: c.ack_method ?? undefined, notes: c.ack_notes ?? undefined });
    if (kind === 'reportability') {
      form.setFieldsValue({
        reportable: c.reportable ?? undefined, report_authority: c.report_authority ?? undefined, report_deadline: c.report_deadline ? dayjs(c.report_deadline) : null,
        report_submitted_at: c.report_submitted_at ? dayjs(c.report_submitted_at) : null, report_reference: c.report_reference ?? undefined, reportability_notes: c.reportability_notes ?? undefined,
      });
    }
    if (kind === 'response') form.setFieldsValue({ responded_at: c.responded_at ? dayjs(c.responded_at) : dayjs(), response_summary: c.response_summary ?? undefined });
  }, [kind, c, form]);

  const submit = async () => {
    if (!kind) return;
    let v: Record<string, unknown>;
    try { v = await form.validateFields(); } catch { return; }
    const body = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dayjs.isDayjs(x) ? x.toISOString() : x ?? null]));
    onSubmit(kind, body);
  };

  return (
    <Modal open={!!kind} title={kind ? TITLE[kind] : ''} okText="Save" okButtonProps={{ loading: busy }} onOk={submit} onCancel={onClose} destroyOnHidden maskClosable={!busy} width={560}>
      <Form form={form} layout="vertical" requiredMark="optional" className="pt-1">
        {kind === 'classification' && (
          <>
            <div className="grid grid-cols-2 gap-x-4">
              <Form.Item name="severity" label="Severity" rules={[{ required: true, message: 'Choose the severity' }]}><Select placeholder="Choose" options={options(SEVERITIES)} /></Form.Item>
              <Form.Item name="category" label="Category" rules={[{ required: true, message: 'Choose the category' }]}><Select placeholder="Choose" options={options(CATEGORIES, CATEGORY_LABEL)} /></Form.Item>
            </div>
            <Form.Item name="defect_type" label="Defect" extra="A short name for the defect, used to spot repeat complaints."><Input maxLength={200} placeholder="e.g. Broken tablets" /></Form.Item>
            <Alert
              type="info" showIcon
              message={severity ? `The investigation will be due ${c.due_rules.investigation_days[severity]} days after the date received.` : `The investigation is due ${c.due_rules.investigation_days.CRITICAL}, ${c.due_rules.investigation_days.MAJOR} or ${c.due_rules.investigation_days.MINOR} days after the date received, for critical, major and minor.`}
            />
          </>
        )}
        {kind === 'owner' && (
          <Form.Item name="owner_id" label="Owner" rules={[{ required: true, message: 'Choose who will investigate' }]} extra="The owner is told by a notification.">
            <RemoteSelect url="/complaints/lookups/users" value={ownerId} initialLabel={c.owner_name} allowClear={false} placeholder="Search by name" label={(u) => [u.name, (u as { department?: string | null }).department].filter(Boolean).join(' · ')} onChange={(id) => form.setFieldValue('owner_id', id)} />
          </Form.Item>
        )}
        {kind === 'acknowledgement' && (
          <>
            <div className="grid grid-cols-2 gap-x-4">
              <Form.Item name="acknowledged_at" label="Acknowledged on" rules={[{ required: true, message: 'Give the date' }]}><DatePicker className="w-full" disabledDate={notFuture} /></Form.Item>
              <Form.Item name="method" label="How"><Input maxLength={100} placeholder="Email, letter, phone…" /></Form.Item>
            </div>
            <Form.Item name="notes" label="Notes"><Input.TextArea rows={3} maxLength={2000} /></Form.Item>
          </>
        )}
        {kind === 'reportability' && (
          <>
            <Alert className="mb-3" type="info" showIcon message="Record the decision made by the responsible person. The system tracks the deadline; it does not decide whether a complaint is reportable." />
            <Form.Item name="reportable" label="Is this complaint reportable to a regulatory authority?" rules={[{ required: true, message: 'Record the decision' }]}>
              <Radio.Group options={[{ value: true, label: 'Yes, reportable' }, { value: false, label: 'No, not reportable' }]} />
            </Form.Item>
            {reportable === true && (
              <>
                <div className="grid grid-cols-2 gap-x-4">
                  <Form.Item name="report_authority" label="Authority" rules={[{ required: true, message: 'Name the authority' }]}><Input maxLength={200} placeholder="e.g. CDSCO, MHRA" /></Form.Item>
                  <Form.Item name="report_deadline" label="Deadline" rules={[{ required: true, message: 'Give the reporting deadline' }]}><DatePicker className="w-full" /></Form.Item>
                  <Form.Item name="report_submitted_at" label="Submitted on" extra="Leave empty until the report has gone."><DatePicker className="w-full" disabledDate={notFuture} /></Form.Item>
                  <Form.Item name="report_reference" label="Reference"><Input maxLength={200} placeholder="Authority reference number" /></Form.Item>
                </div>
              </>
            )}
            <Form.Item name="reportability_notes" label="Basis for the decision"><Input.TextArea rows={3} maxLength={4000} /></Form.Item>
          </>
        )}
        {kind === 'response' && (
          <>
            <Form.Item name="responded_at" label="Response sent on" rules={[{ required: true, message: 'Give the date' }]}><DatePicker className="w-full" disabledDate={notFuture} /></Form.Item>
            <Form.Item name="response_summary" label="Summary of the response" rules={[{ required: true, message: 'Summarise the response' }, { min: 10, message: 'At least 10 characters' }]} extra="Attach the letter itself under Attachments.">
              <Input.TextArea rows={5} maxLength={8000} showCount />
            </Form.Item>
          </>
        )}
      </Form>
    </Modal>
  );
}
