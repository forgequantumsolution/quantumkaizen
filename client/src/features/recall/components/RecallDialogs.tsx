// The dialogs of a recall record: an affected batch, a line of the distribution
// list (one or many pasted), consignee notifications, a return, an authority
// notification, an effectiveness check, coordination and the closure text.
import { useEffect, useMemo, useState } from 'react';
import { Alert, DatePicker, Form, Input, InputNumber, Modal, Radio, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { RemoteSelect, fmtQty, options } from '@/components/record/RecordParts';
import { BatchPicker, type BatchValue } from '@/components/record/Pickers';
import {
  CONSIGNEE_TYPES, EFFECTIVENESS_LEVELS, EFFECTIVENESS_RESULTS, LEVEL_LABEL, NOTIFY_CHANNELS,
  type AuthorityNotification, type DistributionLine, type RecallBatch, type RecallDetail,
} from '../api';

export type RecallDialog =
  | { kind: 'batch'; row?: RecallBatch }
  | { kind: 'line'; row?: DistributionLine }
  | { kind: 'lines' }
  | { kind: 'notify'; lineIds: string[]; mode: 'sent' | 'acknowledged' }
  | { kind: 'return'; lineId?: string }
  | { kind: 'authority'; row?: AuthorityNotification }
  | { kind: 'effectiveness' }
  | { kind: 'coordination' }
  | { kind: 'closure' };

export interface DialogRequest { method: 'put' | 'post'; path: string; body: Record<string, unknown>; ok: string }
const notFuture = (d: Dayjs) => d.isAfter(dayjs().endOf('day'));
const iso = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dayjs.isDayjs(x) ? x.toISOString() : x ?? null]));
const qtyRule = { required: true, message: 'Enter a quantity' };

const TITLE = (d: RecallDialog): string => {
  switch (d.kind) {
    case 'batch': return d.row ? `Edit batch ${d.row.batch_no}` : 'Add an affected batch';
    case 'line': return d.row ? `Edit consignee: ${d.row.consignee_name}` : 'Add a consignee';
    case 'lines': return 'Paste the distribution list';
    case 'notify': return d.mode === 'sent' ? 'Record notification sent' : 'Record acknowledgement';
    case 'return': return 'Record stock returned or destroyed';
    case 'authority': return d.row ? `Edit notification: ${d.row.authority}` : 'Add an authority notification';
    case 'effectiveness': return 'Record an effectiveness check';
    case 'coordination': return 'Coordination';
    case 'closure': return 'Closure summary';
  }
};

/** "Name, type, country, quantity" per line; tabs (pasted from a spreadsheet) or commas. */
const parseLines = (text: string) => {
  const good: { consignee_name: string; consignee_type: string | null; country: string | null; qty_shipped: number }[] = [];
  const bad: number[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = raw.split(raw.includes('\t') ? '\t' : ',').map((c) => c.trim());
    const qty = Number((cells[cells.length - 1] ?? '').replace(/[\s,]/g, ''));
    const name = cells[0] ?? '';
    if (!name || cells.length < 2 || !Number.isFinite(qty) || qty <= 0) { bad.push(i + 1); return; }
    const type = (cells.length >= 4 ? cells[1] ?? '' : '').toUpperCase().replace(/\s+/g, '_');
    good.push({
      consignee_name: name,
      consignee_type: (CONSIGNEE_TYPES as readonly string[]).includes(type) ? type : null,
      country: cells.length >= 4 ? cells[2] || null : cells.length === 3 ? cells[1] || null : null,
      qty_shipped: qty,
    });
  });
  return { good, bad };
};

export default function RecallDialogs({ dialog, recall: r, busy, onSubmit, onClose }: {
  dialog: RecallDialog | null; recall: RecallDetail; busy: boolean; onSubmit: (req: DialogRequest) => void; onClose: () => void;
}) {
  const [form] = Form.useForm();
  const [batch, setBatch] = useState<BatchValue>({ id: null, batchNo: '', expiry: null });
  const [batchError, setBatchError] = useState(false);
  const [pasted, setPasted] = useState('');
  const coordinatorId = Form.useWatch('coordinator_id', form) as string | undefined;
  const lineId = Form.useWatch('distribution_id', form) as string | undefined;
  const parsed = useMemo(() => parseLines(pasted), [pasted]);
  const liveLines = r.distributions.filter((d) => !d.is_withdrawn);
  const batchOptions = r.batches.map((b) => ({ value: b.id, label: `${b.batch_no} (${fmtQty(b.qty_distributed)} ${b.unit} distributed)` }));
  const lineOptions = liveLines.map((d) => ({ value: d.id, label: `${d.consignee_name} · batch ${d.batch_no} · ${fmtQty(d.outstanding)} ${d.unit ?? ''} outstanding` }));
  const chosenLine = liveLines.find((d) => d.id === lineId);

  useEffect(() => {
    if (!dialog) return;
    form.resetFields();
    setBatchError(false);
    setPasted('');
    switch (dialog.kind) {
      case 'batch':
        setBatch(dialog.row ? { id: dialog.row.batch_id, batchNo: dialog.row.batch_no, expiry: dialog.row.expiry_date } : { id: null, batchNo: '', expiry: null });
        form.setFieldsValue(dialog.row ? { qty_manufactured: dialog.row.qty_manufactured, qty_distributed: dialog.row.qty_distributed, qty_in_stock: dialog.row.qty_in_stock, unit: dialog.row.unit, remarks: dialog.row.remarks ?? undefined } : { qty_in_stock: 0 });
        break;
      case 'line':
        form.setFieldsValue(dialog.row
          ? { recall_batch_id: dialog.row.recall_batch_id, consignee_name: dialog.row.consignee_name, consignee_type: dialog.row.consignee_type ?? undefined, country: dialog.row.country ?? undefined, contact: dialog.row.contact ?? undefined, qty_shipped: dialog.row.qty_shipped, shipped_at: dialog.row.shipped_at ? dayjs(dialog.row.shipped_at) : null, remarks: dialog.row.remarks ?? undefined }
          : { recall_batch_id: r.batches.length === 1 ? r.batches[0]!.id : undefined });
        break;
      case 'lines': form.setFieldsValue({ recall_batch_id: r.batches.length === 1 ? r.batches[0]!.id : undefined }); break;
      case 'notify': form.setFieldsValue({ date: dayjs(), notify_channel: 'EMAIL' }); break;
      case 'return': form.setFieldsValue({ distribution_id: dialog.lineId, kind: 'RETURNED', recorded_on: dayjs() }); break;
      case 'authority':
        if (dialog.row) form.setFieldsValue({ authority: dialog.row.authority, country: dialog.row.country ?? undefined, deadline_at: dialog.row.deadline_at ? dayjs(dialog.row.deadline_at) : null, submitted_at: dialog.row.submitted_at ? dayjs(dialog.row.submitted_at) : null, reference: dialog.row.reference ?? undefined, method: dialog.row.method ?? undefined, remarks: dialog.row.remarks ?? undefined });
        break;
      case 'effectiveness': form.setFieldsValue({ checked_at: dayjs(), consignees_total: liveLines.length || undefined }); break;
      case 'coordination': form.setFieldsValue({ coordinator_id: r.coordinator_id ?? undefined, target_completion_at: r.target_completion_at ? dayjs(r.target_completion_at) : null, markets: r.markets ?? undefined }); break;
      case 'closure': form.setFieldsValue({ closure_summary: r.closure_summary ?? undefined, unaccounted_justification: r.unaccounted_justification ?? undefined }); break;
    }
    // Reset only when a dialog opens: the recall refreshes underneath an open dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog]);

  const submit = async () => {
    if (!dialog) return;
    let v: Record<string, unknown>;
    try { v = await form.validateFields(); } catch { return; }
    switch (dialog.kind) {
      case 'batch': {
        if (!batch.id && !batch.batchNo.trim()) { setBatchError(true); return; }
        const body = { ...iso(v), batch_id: batch.id, batch_no: batch.batchNo.trim() || null, expiry_date: batch.expiry };
        return onSubmit(dialog.row ? { method: 'put', path: `/batches/${dialog.row.id}`, body, ok: 'Batch saved' } : { method: 'post', path: '/batches', body, ok: 'Batch added' });
      }
      case 'line':
        return onSubmit(dialog.row ? { method: 'put', path: `/distributions/${dialog.row.id}`, body: iso(v), ok: 'Consignee saved' } : { method: 'post', path: '/distributions', body: iso(v), ok: 'Consignee added' });
      case 'lines':
        if (!parsed.good.length || parsed.bad.length) return;
        return onSubmit({ method: 'post', path: '/distributions/bulk', body: { lines: parsed.good.map((l) => ({ ...l, recall_batch_id: v.recall_batch_id })) }, ok: `${parsed.good.length} consignees added` });
      case 'notify': {
        const date = (v.date as Dayjs).toISOString();
        const body = dialog.mode === 'sent' ? { line_ids: dialog.lineIds, notified_at: date, notify_channel: v.notify_channel ?? null } : { line_ids: dialog.lineIds, acknowledged_at: date };
        return onSubmit({ method: 'post', path: '/distributions/notifications', body, ok: dialog.mode === 'sent' ? 'Notification recorded' : 'Acknowledgement recorded' });
      }
      case 'return': return onSubmit({ method: 'post', path: '/returns', body: iso(v), ok: 'Recorded' });
      case 'authority': return onSubmit(dialog.row ? { method: 'put', path: `/authorities/${dialog.row.id}`, body: iso(v), ok: 'Authority notification saved' } : { method: 'post', path: '/authorities', body: iso(v), ok: 'Authority notification added' });
      case 'effectiveness': return onSubmit({ method: 'post', path: '/effectiveness', body: iso(v), ok: 'Effectiveness check recorded' });
      case 'coordination': return onSubmit({ method: 'put', path: '/coordination', body: iso(v), ok: 'Coordination saved' });
      case 'closure': return onSubmit({ method: 'put', path: '/closure', body: iso(v), ok: 'Closure text saved' });
    }
  };

  const k = dialog?.kind;
  const qty = <InputNumber className="!w-full" min={0} controls={false} />;
  return (
    <Modal
      open={!!dialog} title={dialog ? TITLE(dialog) : ''} okText={k === 'lines' ? `Add ${parsed.good.length || ''} consignees`.replace('  ', ' ') : 'Save'}
      okButtonProps={{ loading: busy, disabled: k === 'lines' && (!parsed.good.length || parsed.bad.length > 0) }} onOk={submit} onCancel={onClose} destroyOnHidden maskClosable={!busy} width={k === 'lines' ? 680 : 580}
    >
      <Form form={form} layout="vertical" requiredMark="optional" className="pt-1">
        {k === 'batch' && (
          <>
            <Form.Item label="Batch" required validateStatus={batchError ? 'error' : undefined} help={batchError ? 'Choose a batch or type its number' : undefined}>
              <BatchPicker lookupBase="/recalls/lookups" productId={r.product_id} value={batch} onChange={(b) => { setBatch(b); setBatchError(false); if (b.id && b.size) form.setFieldsValue({ qty_manufactured: b.size, unit: b.unit }); }} />
            </Form.Item>
            <div className="grid grid-cols-2 gap-x-4">
              <Form.Item name="qty_manufactured" label="Quantity manufactured" rules={[qtyRule]}>{qty}</Form.Item>
              <Form.Item name="unit" label="Unit" rules={[{ required: true, message: 'Give the unit' }]} extra="Use the same unit for every batch so the totals add up."><Input maxLength={30} placeholder="e.g. packs" /></Form.Item>
              <Form.Item name="qty_distributed" label="Quantity distributed" dependencies={['qty_manufactured']} rules={[qtyRule, ({ getFieldValue }) => ({ validator: (_, x) => (x === undefined || x === null || x <= (getFieldValue('qty_manufactured') ?? Infinity) ? Promise.resolve() : Promise.reject(new Error('Cannot be more than the quantity manufactured'))) })]}>{qty}</Form.Item>
              <Form.Item name="qty_in_stock" label="Still in stock" extra="Held in the warehouse or quarantined.">{qty}</Form.Item>
            </div>
            <Form.Item name="remarks" label="Remarks"><Input.TextArea rows={2} maxLength={2000} /></Form.Item>
          </>
        )}
        {k === 'line' && (
          <>
            <Form.Item name="recall_batch_id" label="Batch" rules={[{ required: true, message: 'Choose the batch' }]}><Select placeholder="Choose the batch" options={batchOptions} /></Form.Item>
            <div className="grid grid-cols-2 gap-x-4">
              <Form.Item name="consignee_name" label="Consignee" rules={[{ required: true, message: 'Name the consignee' }]}><Input maxLength={300} placeholder="Who received the stock" /></Form.Item>
              <Form.Item name="consignee_type" label="Type"><Select allowClear placeholder="Choose" options={options(CONSIGNEE_TYPES)} /></Form.Item>
              <Form.Item name="country" label="Country"><Input maxLength={100} /></Form.Item>
              <Form.Item name="contact" label="Contact"><Input maxLength={300} placeholder="Email or phone" /></Form.Item>
              <Form.Item name="qty_shipped" label="Quantity shipped" rules={[qtyRule, { type: 'number', min: 0.000001, message: 'Enter a quantity above zero' }]}>{qty}</Form.Item>
              <Form.Item name="shipped_at" label="Shipped on"><DatePicker className="w-full" disabledDate={notFuture} /></Form.Item>
            </div>
            <Form.Item name="remarks" label="Remarks"><Input.TextArea rows={2} maxLength={2000} /></Form.Item>
          </>
        )}
        {k === 'lines' && (
          <>
            <Form.Item name="recall_batch_id" label="Batch these consignees received" rules={[{ required: true, message: 'Choose the batch' }]}><Select placeholder="Choose the batch" options={batchOptions} /></Form.Item>
            <label className="block text-[13px] font-medium text-gray-800">Distribution list
              <Input.TextArea className="mt-1 font-mono !text-[12px]" rows={9} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={'One consignee per line, copied from a spreadsheet or typed with commas:\nConsignee, Type, Country, Quantity\nCity Wholesale Ltd, Wholesaler, India, 2400\nNorth Hospital Stores, Hospital, India, 600'} />
            </label>
            <p className="mt-1 text-[12px] text-gray-500">Columns: consignee, type (optional), country (optional), quantity shipped. The quantity is always the last column. Up to 500 lines.</p>
            {pasted.trim() && (parsed.bad.length > 0
              ? <Alert className="mt-2" type="error" showIcon message={`Line ${parsed.bad.slice(0, 8).join(', ')}${parsed.bad.length > 8 ? '…' : ''} cannot be read. Each line needs a consignee and a quantity above zero.`} />
              : <Alert className="mt-2" type="success" showIcon message={`${parsed.good.length} consignees, ${fmtQty(parsed.good.reduce((a, l) => a + l.qty_shipped, 0))} shipped in total.`} />)}
          </>
        )}
        {k === 'notify' && dialog?.kind === 'notify' && (
          <>
            <p className="mb-3 text-sm text-gray-700">{dialog.lineIds.length === 1 ? 'For the selected consignee.' : `For the ${dialog.lineIds.length} selected consignees.`}</p>
            <div className="grid grid-cols-2 gap-x-4">
              <Form.Item name="date" label={dialog.mode === 'sent' ? 'Notification sent on' : 'Acknowledged on'} rules={[{ required: true, message: 'Give the date' }]}><DatePicker className="w-full" disabledDate={notFuture} /></Form.Item>
              {dialog.mode === 'sent' && <Form.Item name="notify_channel" label="How"><Select options={options(NOTIFY_CHANNELS)} /></Form.Item>}
            </div>
          </>
        )}
        {k === 'return' && (
          <>
            <Form.Item name="distribution_id" label="Consignee" rules={[{ required: true, message: 'Choose the consignee' }]}><Select showSearch optionFilterProp="label" placeholder="Choose the consignee" options={lineOptions} /></Form.Item>
            <Form.Item name="kind" label="What happened to the stock" rules={[{ required: true }]}>
              <Radio.Group options={[{ value: 'RETURNED', label: 'Returned to us' }, { value: 'DESTROYED', label: 'Destroyed at the consignee, with evidence' }]} />
            </Form.Item>
            <div className="grid grid-cols-2 gap-x-4">
              <Form.Item name="quantity" label={`Quantity${chosenLine?.unit ? ` (${chosenLine.unit})` : ''}`} rules={[qtyRule, { type: 'number', min: 0.000001, message: 'Enter a quantity above zero' }]} extra={chosenLine ? `${fmtQty(chosenLine.outstanding)} still outstanding of ${fmtQty(chosenLine.qty_shipped)} shipped. A larger quantity is accepted and shown as an over-return.` : undefined}>{qty}</Form.Item>
              <Form.Item name="recorded_on" label="Date" rules={[{ required: true, message: 'Give the date' }]}><DatePicker className="w-full" disabledDate={notFuture} /></Form.Item>
            </div>
            <Form.Item name="reference" label="Reference" extra="Goods return note or destruction certificate number."><Input maxLength={200} /></Form.Item>
            <Form.Item name="remarks" label="Remarks"><Input.TextArea rows={2} maxLength={2000} /></Form.Item>
          </>
        )}
        {k === 'authority' && (
          <>
            <div className="grid grid-cols-2 gap-x-4">
              <Form.Item name="authority" label="Authority" rules={[{ required: true, message: 'Name the authority' }]}><Input maxLength={200} placeholder="e.g. CDSCO, MHRA" /></Form.Item>
              <Form.Item name="country" label="Country"><Input maxLength={100} /></Form.Item>
              <Form.Item name="deadline_at" label="Deadline" extra="The system tracks this date; you set it from the regulation."><DatePicker className="w-full" /></Form.Item>
              <Form.Item name="submitted_at" label="Submitted on" extra="Leave empty until it has gone."><DatePicker className="w-full" disabledDate={notFuture} /></Form.Item>
              <Form.Item name="reference" label="Reference"><Input maxLength={200} /></Form.Item>
              <Form.Item name="method" label="How"><Input maxLength={100} placeholder="Portal, email, letter…" /></Form.Item>
            </div>
            <Form.Item name="remarks" label="Remarks"><Input.TextArea rows={2} maxLength={2000} /></Form.Item>
          </>
        )}
        {k === 'effectiveness' && (
          <>
            <div className="grid grid-cols-2 gap-x-4">
              <Form.Item name="level" label="Level of check" rules={[{ required: true, message: 'Choose the level' }]}><Select placeholder="Choose" options={EFFECTIVENESS_LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] }))} popupMatchSelectWidth={380} /></Form.Item>
              <Form.Item name="checked_at" label="Date of check" rules={[{ required: true, message: 'Give the date' }]}><DatePicker className="w-full" disabledDate={notFuture} /></Form.Item>
              <Form.Item name="consignees_total" label="Consignees in the recall" rules={[{ required: true, message: 'Give the number' }, { type: 'number', min: 1, message: 'At least 1' }]}><InputNumber className="!w-full" min={1} precision={0} controls={false} /></Form.Item>
              <Form.Item name="consignees_contacted" label="Consignees contacted" dependencies={['consignees_total']} rules={[{ required: true, message: 'Give the number' }, ({ getFieldValue }) => ({ validator: (_, x) => (x === undefined || x === null || x <= (getFieldValue('consignees_total') ?? Infinity) ? Promise.resolve() : Promise.reject(new Error('Cannot be more than the consignees in the recall'))) })]}><InputNumber className="!w-full" min={0} precision={0} controls={false} /></Form.Item>
              <Form.Item name="consignees_confirmed" label="Confirmed they received and acted" dependencies={['consignees_contacted']} rules={[{ required: true, message: 'Give the number' }, ({ getFieldValue }) => ({ validator: (_, x) => (x === undefined || x === null || x <= (getFieldValue('consignees_contacted') ?? Infinity) ? Promise.resolve() : Promise.reject(new Error('Cannot be more than the consignees contacted'))) })]}><InputNumber className="!w-full" min={0} precision={0} controls={false} /></Form.Item>
              <Form.Item name="result" label="Result" rules={[{ required: true, message: 'Choose the result' }]}><Select placeholder="Choose" options={options(EFFECTIVENESS_RESULTS)} /></Form.Item>
            </div>
            <Form.Item name="method" label="How consignees were contacted"><Input maxLength={200} placeholder="Telephone, visit, written confirmation…" /></Form.Item>
            <Form.Item name="remarks" label="Findings"><Input.TextArea rows={3} maxLength={4000} /></Form.Item>
          </>
        )}
        {k === 'coordination' && (
          <>
            <Form.Item name="coordinator_id" label="Recall coordinator">
              <RemoteSelect url="/recalls/lookups/users" value={coordinatorId} initialLabel={r.coordinator_name} placeholder="Search by name" label={(u) => [u.name, (u as { department?: string | null }).department].filter(Boolean).join(' · ')} onChange={(id) => form.setFieldValue('coordinator_id', id ?? undefined)} />
            </Form.Item>
            <div className="grid grid-cols-2 gap-x-4">
              <Form.Item name="target_completion_at" label="Target completion date"><DatePicker className="w-full" /></Form.Item>
              <Form.Item name="markets" label="Markets affected"><Input maxLength={500} /></Form.Item>
            </div>
          </>
        )}
        {k === 'closure' && (
          <>
            <Form.Item name="closure_summary" label="Closure summary" extra="What was recalled, what came back, what the effectiveness checks showed, and the follow-up actions."><Input.TextArea rows={5} maxLength={8000} showCount /></Form.Item>
            <Form.Item name="unaccounted_justification" label="Justification for stock not accounted for" extra={r.reconciliation.batches.some((b) => b.unaccounted > 0) ? 'Needed before closure: some of the distributed quantity has neither been returned nor destroyed.' : 'Not needed: all distributed stock is accounted for.'}><Input.TextArea rows={3} maxLength={8000} /></Form.Item>
          </>
        )}
      </Form>
    </Modal>
  );
}
