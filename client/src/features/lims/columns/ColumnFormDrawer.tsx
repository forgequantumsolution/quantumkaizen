// Register a column, or edit its register record: identity, dedication, life
// limits and performance limits. The serial number is fixed once registered.
import { useEffect } from 'react';
import { Alert, Button, DatePicker, Drawer, Form, Input, InputNumber, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import toast from 'react-hot-toast';
import { apiError, type LookupOption } from '@/components/record/recordApi';
import { RemoteSelect } from '@/components/record/RecordParts';
import {
  COLUMN_TYPES, PHASES, PHASE_LABEL, PRESSURE_UNITS, REGISTER, useColumnSettings, useCreateColumn, useUpdateColumn,
  type ColumnDetail, type RegisterBody,
} from './api';

interface Values extends Omit<RegisterBody, 'received_at'> { received_at: Dayjs | null }

const label = (o: LookupOption) => [o.number, o.name].filter(Boolean).join(' · ');
const text = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

export default function ColumnFormDrawer({ open, column, onClose, onSaved }: {
  open: boolean; /** The column being edited; none when registering. */ column?: ColumnDetail | null; onClose: () => void; onSaved?: (c: ColumnDetail) => void;
}) {
  const [form] = Form.useForm<Values>();
  const create = useCreateColumn();
  const update = useUpdateColumn(column?.id ?? '');
  const settings = useColumnSettings(open);
  const busy = create.isPending || update.isPending;
  const phase = Form.useWatch('phase', form);
  const maxInjections = Form.useWatch('max_injections', form);
  const maxAge = Form.useWatch('max_age_months', form);
  const unit = Form.useWatch('pressure_unit', form) ?? 'bar';
  const methodId = Form.useWatch('dedicated_method_id', form);
  const productId = Form.useWatch('dedicated_product_id', form);
  const phaseDefault = phase ? settings.data?.phase_defaults[phase] ?? settings.data?.phase_defaults.OTHER : undefined;
  const methodLimits = methodId ? settings.data?.method_limits[methodId] : undefined;
  const limitChanged = !!column && ((maxInjections ?? column.max_injections) !== column.max_injections || (maxAge ?? column.max_age_months) !== column.max_age_months);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    if (column) {
      form.setFieldsValue({
        column_type: column.column_type, phase: column.phase, chemistry: column.chemistry, manufacturer: column.manufacturer, part_no: column.part_no, lot_no: column.lot_no,
        length_mm: column.length_mm, inner_diameter_mm: column.inner_diameter_mm, particle_size_um: column.particle_size_um,
        received_at: column.received_at ? dayjs(column.received_at) : null, certificate_ref: column.certificate_ref, storage_solvent: column.storage_solvent,
        storage_location: column.storage_location, instrument_id: column.instrument_id,
        dedicated_product_id: column.dedicated_product_id, dedicated_product_name: column.dedicated_product_name,
        dedicated_method_id: column.dedicated_method_id, dedicated_method_name: column.dedicated_method_name,
        dedicated_test_definition_id: column.dedicated_test_definition_id, dedicated_test_name: column.dedicated_test_name, dedication_note: column.dedication_note,
        max_injections: column.max_injections, max_age_months: column.max_age_months,
        min_plates: column.min_plates, max_tailing: column.max_tailing, max_pressure: column.max_pressure, min_resolution: column.min_resolution, pressure_unit: column.pressure_unit,
      });
    } else {
      form.setFieldsValue({ column_type: 'HPLC', phase: 'C18', pressure_unit: 'bar', opening_injections: 0 });
    }
  }, [open, column, form]);

  const submit = async () => {
    let v: Values;
    try { v = await form.validateFields(); } catch { return; }
    const body: RegisterBody = {
      column_type: v.column_type, phase: v.phase, chemistry: v.chemistry.trim(), manufacturer: text(v.manufacturer), part_no: text(v.part_no), lot_no: text(v.lot_no),
      length_mm: v.length_mm ?? null, inner_diameter_mm: v.inner_diameter_mm ?? null, particle_size_um: v.particle_size_um ?? null,
      received_at: v.received_at ? v.received_at.startOf('day').toISOString() : null, certificate_ref: text(v.certificate_ref),
      storage_solvent: text(v.storage_solvent), storage_location: text(v.storage_location), instrument_id: v.instrument_id ?? null,
      dedicated_product_id: v.dedicated_product_id ?? null, dedicated_product_name: v.dedicated_product_id ? null : text(v.dedicated_product_name),
      dedicated_method_id: v.dedicated_method_id ?? null, dedicated_method_name: null,
      dedicated_test_definition_id: v.dedicated_test_definition_id ?? null, dedicated_test_name: null, dedication_note: text(v.dedication_note),
      max_injections: v.max_injections ?? null, max_age_months: v.max_age_months ?? null,
      min_plates: v.min_plates ?? null, max_tailing: v.max_tailing ?? null, max_pressure: v.max_pressure ?? null, min_resolution: v.min_resolution ?? null,
      pressure_unit: v.pressure_unit,
      ...(column ? { reason: text(v.reason) } : { serial_no: (v.serial_no ?? '').trim(), opening_injections: v.opening_injections ?? 0 }),
    };
    try {
      const saved = column ? await update.mutateAsync(body) : await create.mutateAsync(body);
      toast.success(column ? 'Column record saved' : `${saved.code} registered. Qualify it before first use.`);
      onSaved?.(saved);
      onClose();
    } catch (e) {
      toast.error(apiError(e, 'The column could not be saved.'));
    }
  };

  const group = (title: string, note?: string) => (
    <div className="mb-2 mt-5 border-b border-gray-200 pb-1 first:mt-0">
      <h4 className="text-[13px] font-semibold text-gray-900">{title}</h4>
      {note && <p className="text-[12px] text-gray-500">{note}</p>}
    </div>
  );
  const two = 'grid grid-cols-1 gap-x-4 sm:grid-cols-2';
  const three = 'grid grid-cols-1 gap-x-4 sm:grid-cols-3';
  const full = { style: { width: '100%' } } as const;

  return (
    <Drawer
      open={open} onClose={onClose} width={720} destroyOnHidden title={column ? `Edit ${column.code}` : 'Register a column'}
      footer={<div className="flex justify-end gap-2"><Button onClick={onClose} disabled={busy}>Cancel</Button><Button type="primary" loading={busy} onClick={submit}>{column ? 'Save' : 'Register column'}</Button></div>}
    >
      <Form form={form} layout="vertical" requiredMark="optional" size="middle">
        {group('Identity')}
        <div className={three}>
          <Form.Item name="column_type" label="Type" rules={[{ required: true }]}><Select options={COLUMN_TYPES.map((t) => ({ value: t, label: t }))} /></Form.Item>
          <Form.Item name="phase" label="Stationary phase" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={PHASES.map((p) => ({ value: p, label: PHASE_LABEL[p] }))} /></Form.Item>
          <Form.Item name="chemistry" label="Chemistry as on the label" rules={[{ required: true, whitespace: true, message: 'Enter the chemistry' }]}><Input maxLength={120} placeholder="For example: C18, end-capped" /></Form.Item>
        </div>
        <div className={three}>
          <Form.Item name="manufacturer" label="Manufacturer"><Input maxLength={120} /></Form.Item>
          <Form.Item name="part_no" label="Part number"><Input maxLength={80} /></Form.Item>
          {column
            ? <Form.Item label="Serial number"><Input value={column.serial_no} disabled /></Form.Item>
            : <Form.Item name="serial_no" label="Serial number" rules={[{ required: true, whitespace: true, message: 'Enter the serial number' }]}><Input maxLength={120} /></Form.Item>}
        </div>
        <div className={three}>
          <Form.Item name="lot_no" label="Lot number"><Input maxLength={80} /></Form.Item>
          <Form.Item name="received_at" label="Received on" tooltip="The age of the column is counted from this date"><DatePicker {...full} disabledDate={(d) => d.isAfter(dayjs(), 'day')} /></Form.Item>
          <Form.Item name="certificate_ref" label="Certificate reference"><Input maxLength={200} placeholder="Test certificate number or file reference" /></Form.Item>
        </div>
        <div className={three}>
          <Form.Item name="length_mm" label="Length (mm)"><InputNumber {...full} min={0.1} /></Form.Item>
          <Form.Item name="inner_diameter_mm" label="Internal diameter (mm)"><InputNumber {...full} min={0.01} /></Form.Item>
          <Form.Item name="particle_size_um" label="Particle size or film (µm)"><InputNumber {...full} min={0.01} /></Form.Item>
        </div>

        {group('Storage and instrument')}
        <div className={three}>
          <Form.Item name="storage_solvent" label="Storage solvent"><Input maxLength={200} placeholder="For example: acetonitrile : water 80:20" /></Form.Item>
          <Form.Item name="storage_location" label="Storage location"><Input maxLength={200} /></Form.Item>
          <Form.Item name="instrument_id" label="Usual instrument">
            <RemoteSelect url={`${REGISTER}/lookups/instruments`} value={form.getFieldValue('instrument_id')} initialLabel={column?.instrument_code} placeholder="Search instruments" label={label} onChange={(id) => form.setFieldValue('instrument_id', id)} />
          </Form.Item>
        </div>

        {group('Dedication', 'Leave all three empty for a general-purpose column. A dedicated column is refused for any other product, method or test.')}
        <div className={two}>
          <Form.Item name="dedicated_product_id" label="Dedicated to product">
            <RemoteSelect url={`${REGISTER}/lookups/products`} value={form.getFieldValue('dedicated_product_id')} initialLabel={column?.dedicated_product_name} placeholder="Search products" label={label} onChange={(id) => form.setFieldValue('dedicated_product_id', id)} />
          </Form.Item>
          <Form.Item name="dedicated_product_name" label="Or product name, if it is not in the list"><Input maxLength={200} disabled={!!productId} /></Form.Item>
        </div>
        <div className={two}>
          <Form.Item name="dedicated_method_id" label="Dedicated to method">
            <RemoteSelect url={`${REGISTER}/lookups/methods`} value={form.getFieldValue('dedicated_method_id')} initialLabel={column?.dedicated_method_name} placeholder="Search methods" label={label} onChange={(id) => form.setFieldValue('dedicated_method_id', id)} />
          </Form.Item>
          <Form.Item name="dedicated_test_definition_id" label="Dedicated to test">
            <RemoteSelect url={`${REGISTER}/lookups/tests`} value={form.getFieldValue('dedicated_test_definition_id')} initialLabel={column?.dedicated_test_name} placeholder="Search tests" label={label} onChange={(id) => form.setFieldValue('dedicated_test_definition_id', id)} />
          </Form.Item>
        </div>
        <Form.Item name="dedication_note" label="Note on the dedication"><Input maxLength={500} /></Form.Item>

        {group('Life', 'Either limit ends the life of the column. Left empty, the limits for the stationary phase are used.')}
        <div className={three}>
          <Form.Item name="max_injections" label="Maximum injections" extra={phaseDefault ? `Default for this phase: ${phaseDefault.maxInjections.toLocaleString('en-GB')}` : undefined}><InputNumber {...full} min={1} precision={0} /></Form.Item>
          <Form.Item name="max_age_months" label="Maximum age (months)" extra={phaseDefault ? `Default for this phase: ${phaseDefault.maxAgeMonths}` : undefined}><InputNumber {...full} min={1} max={240} precision={0} /></Form.Item>
          {!column && <Form.Item name="opening_injections" label="Injections already on the column" tooltip="For a column that was in use before it was registered here"><InputNumber {...full} min={0} precision={0} /></Form.Item>}
        </div>
        {limitChanged && (
          <Form.Item name="reason" label="Reason for changing the life limit" rules={[{ required: true, min: 10, message: 'Give a reason of at least 10 characters' }]}>
            <Input.TextArea rows={2} maxLength={1000} placeholder="The reason is recorded in the history of the column" />
          </Form.Item>
        )}

        {group('Performance limits', 'A run outside a limit flags the column and notifies the laboratory supervisor. Left empty, the limits stated for the dedicated method are used.')}
        {methodLimits && Object.values(methodLimits).some((x) => x != null) && (
          <Alert
            type="info" showIcon className="mb-3"
            message={`Limits stated for this method: ${[
              methodLimits.minPlates != null && `plates at least ${methodLimits.minPlates}`, methodLimits.maxTailing != null && `tailing at most ${methodLimits.maxTailing}`,
              methodLimits.maxPressure != null && `pressure at most ${methodLimits.maxPressure}`, methodLimits.minResolution != null && `resolution at least ${methodLimits.minResolution}`,
            ].filter(Boolean).join(', ')}.`}
          />
        )}
        <div className={two}>
          <Form.Item name="min_plates" label="Minimum theoretical plates"><InputNumber {...full} min={1} /></Form.Item>
          <Form.Item name="max_tailing" label="Maximum tailing factor"><InputNumber {...full} min={0.1} step={0.1} /></Form.Item>
          <Form.Item name="max_pressure" label={`Maximum backpressure (${unit})`}><InputNumber {...full} min={1} /></Form.Item>
          <Form.Item name="pressure_unit" label="Pressure unit"><Select options={PRESSURE_UNITS.map((u) => ({ value: u, label: u }))} /></Form.Item>
          <Form.Item name="min_resolution" label="Minimum resolution"><InputNumber {...full} min={0.1} step={0.1} /></Form.Item>
        </div>
      </Form>
    </Drawer>
  );
}
