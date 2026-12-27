// One run on a column: the usage entry form. Used from the column page (a run
// outside a test, or a correction of an earlier entry) and from the testing
// screen (a run of that test: method, product, batch and sample come from it).
import { useEffect } from 'react';
import { Alert, Button, DatePicker, Form, Input, InputNumber, Modal, Switch } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import toast from 'react-hot-toast';
import { apiError, type LookupOption } from '@/components/record/recordApi';
import { RemoteSelect } from '@/components/record/RecordParts';
import { REGISTER, useLogUsage, type UsageBody, type UsageEntry } from './api';

interface Values extends Omit<UsageBody, 'used_at'> { used_at: Dayjs }

const label = (o: LookupOption) => [o.number, o.name].filter(Boolean).join(' · ');
const text = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

export interface UsageTarget {
  columnId: string; columnCode: string; pressureUnit: string;
  /** The test this run belongs to, when recorded from the testing screen. */
  test?: { id: string; name: string; sampleRef: string; instrumentId?: string | null; instrumentCode?: string | null };
  /** Why the column is outside its dedication for this run, when the laboratory allows that with a justification. */
  overrideReasons?: string[];
  /** The entry being corrected. */
  correcting?: UsageEntry;
  storageSolvent?: string | null;
}

export default function UsageFormModal({ target, onClose, onSaved }: { target: UsageTarget | null; onClose: () => void; onSaved?: () => void }) {
  const [form] = Form.useForm<Values>();
  const save = useLogUsage();
  const washed = Form.useWatch('wash_performed', form);
  const fix = target?.correcting;
  const fromTest = !!(target?.test || fix?.sample_test_id);

  useEffect(() => {
    if (!target) return;
    form.resetFields();
    if (fix) {
      form.setFieldsValue({
        used_at: dayjs(fix.used_at), instrument_id: fix.instrument_id, method_id: fix.method_id, test_definition_id: fix.test_definition_id, product_id: fix.product_id,
        product_name: fix.product_id ? null : fix.product_name, batch_no: fix.batch_no, sample_ref: fix.sample_ref, mobile_phase: fix.mobile_phase, injections: fix.injections,
        pressure_start: fix.pressure_start, pressure_end: fix.pressure_end, plates: fix.plates, tailing: fix.tailing, resolution: fix.resolution, rsd_pct: fix.rsd_pct,
        wash_performed: fix.wash_performed, wash_details: fix.wash_details, storage_solvent_after: fix.storage_solvent_after, remarks: fix.remarks,
        override_justification: fix.override_justification,
      });
    } else {
      form.setFieldsValue({ used_at: dayjs(), wash_performed: false, instrument_id: target.test?.instrumentId ?? null, storage_solvent_after: target.storageSolvent ?? null });
    }
  }, [target, fix, form]);

  const submit = async () => {
    if (!target) return;
    let v: Values;
    try { v = await form.validateFields(); } catch { return; }
    const body: UsageBody = {
      used_at: v.used_at.toISOString(), instrument_id: v.instrument_id ?? null, sample_test_id: target.test?.id ?? null,
      method_id: fromTest ? null : v.method_id ?? null, test_definition_id: fromTest ? null : v.test_definition_id ?? null,
      product_id: fromTest ? null : v.product_id ?? null, product_name: fromTest || v.product_id ? null : text(v.product_name),
      batch_no: fromTest ? null : text(v.batch_no), sample_ref: fromTest ? null : text(v.sample_ref), mobile_phase: text(v.mobile_phase), injections: v.injections,
      pressure_start: v.pressure_start ?? null, pressure_end: v.pressure_end ?? null, plates: v.plates ?? null, tailing: v.tailing ?? null, resolution: v.resolution ?? null,
      rsd_pct: v.rsd_pct ?? null, wash_performed: !!v.wash_performed, wash_details: v.wash_performed ? text(v.wash_details) : null,
      storage_solvent_after: text(v.storage_solvent_after), remarks: text(v.remarks), override_justification: text(v.override_justification),
      ...(fix ? { correction_reason: (v.correction_reason ?? '').trim() } : {}),
    };
    try {
      await save.mutateAsync({ columnId: target.columnId, usageId: fix?.id, body });
      toast.success(fix ? 'Correction recorded. The earlier entry is kept and marked as replaced.' : `Run recorded on ${target.columnCode}`);
      onSaved?.();
      onClose();
    } catch (e) {
      toast.error(apiError(e, 'The run could not be recorded.'));
    }
  };

  const unit = target?.pressureUnit ?? 'bar';
  const three = 'grid grid-cols-1 gap-x-4 sm:grid-cols-3';
  const four = 'grid grid-cols-2 gap-x-4 sm:grid-cols-4';
  const full = { style: { width: '100%' } } as const;
  const needsOverride = (target?.overrideReasons?.length ?? 0) > 0 || !!fix?.dedication_override;

  return (
    <Modal
      open={!!target} onCancel={onClose} width={820} destroyOnHidden maskClosable={!save.isPending}
      title={fix ? `Correct a run on ${target?.columnCode}` : `Record a run on ${target?.columnCode ?? ''}`}
      footer={[<Button key="c" onClick={onClose} disabled={save.isPending}>Cancel</Button>, <Button key="s" type="primary" loading={save.isPending} onClick={submit}>{fix ? 'Record correction' : 'Record run'}</Button>]}
    >
      {fix && <Alert type="info" showIcon className="mb-3" message="The entry you are correcting is not changed. A new entry is written with your reason, and the earlier one stops counting towards the injections and the trends." />}
      {target?.test && <p className="mb-3 text-[13px] text-gray-600">For test <b>{target.test.name}</b> on sample <b>{target.test.sampleRef}</b>. The method, product, batch and sample are taken from the test.</p>}
      {!target?.test && fix?.sample_test_id && <p className="mb-3 text-[13px] text-gray-600">This run belongs to a test (sample {fix.sample_ref ?? '—'}). Its method, product, batch and sample stay as they are on the test.</p>}
      <Form form={form} layout="vertical" requiredMark="optional">
        <div className={three}>
          <Form.Item name="used_at" label="Date and time of the run" rules={[{ required: true, message: 'Enter the date and time' }]}>
            <DatePicker {...full} showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" disabledDate={(d) => d.isAfter(dayjs(), 'day')} />
          </Form.Item>
          <Form.Item name="instrument_id" label="Instrument">
            <RemoteSelect url={`${REGISTER}/lookups/instruments`} initialLabel={fix?.instrument_code ?? target?.test?.instrumentCode} placeholder="Search instruments" label={label} onChange={() => undefined} />
          </Form.Item>
          <Form.Item name="injections" label="Number of injections" rules={[{ required: true, message: 'Enter the number of injections' }]} tooltip="Every injection of the sequence: blanks, standards and samples">
            <InputNumber {...full} min={0} precision={0} />
          </Form.Item>
        </div>
        {!fromTest && (
          <>
            <div className={three}>
              <Form.Item name="method_id" label="Method"><RemoteSelect url={`${REGISTER}/lookups/methods`} initialLabel={fix?.method_code} placeholder="Search methods" label={label} onChange={() => undefined} /></Form.Item>
              <Form.Item name="test_definition_id" label="Test"><RemoteSelect url={`${REGISTER}/lookups/tests`} initialLabel={fix?.test_name} placeholder="Search tests" label={label} onChange={() => undefined} /></Form.Item>
              <Form.Item name="product_id" label="Product"><RemoteSelect url={`${REGISTER}/lookups/products`} initialLabel={fix?.product_name} placeholder="Search products" label={label} onChange={() => undefined} /></Form.Item>
            </div>
            <div className={three}>
              <Form.Item name="product_name" label="Or product name, if not in the list"><Input maxLength={200} /></Form.Item>
              <Form.Item name="batch_no" label="Batch number"><Input maxLength={100} /></Form.Item>
              <Form.Item name="sample_ref" label="Sample reference"><Input maxLength={100} /></Form.Item>
            </div>
          </>
        )}
        <Form.Item name="mobile_phase" label="Mobile phase or carrier gas"><Input maxLength={500} placeholder="For example: buffer pH 3.0 : acetonitrile 70:30" /></Form.Item>
        <div className={four}>
          <Form.Item name="pressure_start" label={`Pressure at start (${unit})`}><InputNumber {...full} min={0.01} /></Form.Item>
          <Form.Item name="pressure_end" label={`Pressure at end (${unit})`}><InputNumber {...full} min={0.01} /></Form.Item>
          <Form.Item name="plates" label="Theoretical plates"><InputNumber {...full} min={1} /></Form.Item>
          <Form.Item name="tailing" label="Tailing factor"><InputNumber {...full} min={0.01} step={0.1} /></Form.Item>
          <Form.Item name="resolution" label="Resolution"><InputNumber {...full} min={0.01} step={0.1} /></Form.Item>
          <Form.Item name="rsd_pct" label="%RSD"><InputNumber {...full} min={0} max={100} step={0.1} /></Form.Item>
          <Form.Item name="wash_performed" label="Wash or regeneration done" valuePropName="checked"><Switch checkedChildren="Yes" unCheckedChildren="No" /></Form.Item>
          <Form.Item name="storage_solvent_after" label="Stored in, after the run"><Input maxLength={200} /></Form.Item>
        </div>
        {washed && <Form.Item name="wash_details" label="Wash or regeneration details"><Input maxLength={500} /></Form.Item>}
        <Form.Item name="remarks" label="Remarks"><Input.TextArea rows={2} maxLength={2000} /></Form.Item>
        {needsOverride && (
          <>
            {!!target?.overrideReasons?.length && <Alert type="warning" showIcon className="mb-3" message="This column is dedicated to something else" description={target.overrideReasons.join(' ')} />}
            <Form.Item name="override_justification" label="Justification for using a dedicated column here" rules={[{ required: true, min: 20, message: 'Give a justification of at least 20 characters' }]}>
              <Input.TextArea rows={2} maxLength={1000} placeholder="Recorded on the run and in the history of the column" />
            </Form.Item>
          </>
        )}
        {fix && (
          <Form.Item name="correction_reason" label="Reason for the correction" rules={[{ required: true, min: 10, message: 'Give a reason of at least 10 characters' }]}>
            <Input.TextArea rows={2} maxLength={1000} placeholder="For example: injection count transcribed wrongly from the sequence" />
          </Form.Item>
        )}
      </Form>
    </Modal>
  );
}
