// Intake form, in a drawer: used to record a new complaint and to correct the
// intake details of an open one.
import { useEffect, useState } from 'react';
import { Alert, Button, DatePicker, Drawer, Form, Input, Select, Switch } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import toast from 'react-hot-toast';
import { apiError } from '@/components/record/recordApi';
import { options } from '@/components/record/RecordParts';
import { BatchPicker, ProductPicker, type BatchValue, type ProductValue } from '@/components/record/Pickers';
import { useAuthStore } from '@/stores/authStore';
import { useSites } from '@/lib/api/sites';
import { CATEGORIES, CATEGORY_LABEL, CHANNELS, SEVERITIES, SOURCES, SOURCE_LABEL, useComplaintAction, useCreateComplaint, type ComplaintDetail } from '../api';

interface Values {
  received_at: Dayjs; source: string; channel?: string; reporter_name?: string; reporter_organisation?: string; reporter_email?: string; reporter_phone?: string;
  country?: string; strength?: string; pack_size?: string; description: string; sample_available: boolean; sample_received_at?: Dayjs | null;
  severity?: string; category?: string; defect_type?: string; site_id?: string;
}

const LOOKUPS = '/complaints/lookups';

export default function ComplaintFormDrawer({ open, complaint, onClose, onSaved }: {
  open: boolean; /** Present when correcting an existing complaint. */ complaint?: ComplaintDetail; onClose: () => void; onSaved: (c: ComplaintDetail) => void;
}) {
  const [form] = Form.useForm<Values>();
  const create = useCreateComplaint();
  const update = useComplaintAction(complaint?.id ?? '');
  const canSeeAllSites = useAuthStore((s) => s.hasPermission)('site.view_all');
  const { data: sites } = useSites({ pageSize: 200 });
  const [product, setProduct] = useState<ProductValue>({ id: null, name: '' });
  const [batch, setBatch] = useState<BatchValue>({ id: null, batchNo: '', expiry: null });
  const [productError, setProductError] = useState(false);
  const sampleAvailable = Form.useWatch('sample_available', form);
  const busy = create.isPending || update.isPending;

  useEffect(() => {
    if (!open) return;
    setProductError(false);
    if (complaint) {
      setProduct({ id: complaint.product_id, name: complaint.product_name, strength: complaint.strength });
      setBatch({ id: complaint.batch_id, batchNo: complaint.batch_no ?? '', expiry: complaint.expiry_date });
      form.setFieldsValue({
        received_at: dayjs(complaint.received_at), source: complaint.source, channel: complaint.channel ?? undefined,
        reporter_name: complaint.reporter_name ?? undefined, reporter_organisation: complaint.reporter_organisation ?? undefined,
        reporter_email: complaint.reporter_email ?? undefined, reporter_phone: complaint.reporter_phone ?? undefined, country: complaint.country ?? undefined,
        strength: complaint.strength ?? undefined, pack_size: complaint.pack_size ?? undefined, description: complaint.description,
        sample_available: complaint.sample_available, sample_received_at: complaint.sample_received_at ? dayjs(complaint.sample_received_at) : null,
      });
    } else {
      setProduct({ id: null, name: '' });
      setBatch({ id: null, batchNo: '', expiry: null });
      form.resetFields();
      form.setFieldsValue({ received_at: dayjs(), sample_available: false });
    }
  }, [open, complaint, form]);

  const submit = async () => {
    const ok = !!product.id || product.name.trim().length > 0;
    setProductError(!ok);
    let v: Values;
    try { v = await form.validateFields(); } catch { return; }
    if (!ok) return;
    const body = {
      received_at: v.received_at.toISOString(), source: v.source, channel: v.channel ?? null,
      reporter_name: v.reporter_name ?? null, reporter_organisation: v.reporter_organisation ?? null, reporter_email: v.reporter_email ?? null,
      reporter_phone: v.reporter_phone ?? null, country: v.country ?? null,
      product_id: product.id, product_name: product.name.trim() || null, strength: v.strength ?? null, pack_size: v.pack_size ?? null,
      batch_id: batch.id, batch_no: batch.batchNo.trim() || null, expiry_date: batch.expiry,
      description: v.description, sample_available: !!v.sample_available, sample_received_at: v.sample_available && v.sample_received_at ? v.sample_received_at.toISOString() : null,
    };
    const done = (c: ComplaintDetail) => { toast.success(complaint ? 'Intake details saved' : `Complaint ${c.complaint_no} recorded`); onSaved(c); };
    const failed = (e: unknown) => toast.error(apiError(e, 'The complaint could not be saved.'));
    if (complaint) update.mutate({ method: 'put', path: '', body }, { onSuccess: done, onError: failed });
    else create.mutate({ ...body, severity: v.severity ?? null, category: v.category ?? null, defect_type: v.defect_type ?? null, site_id: v.site_id ?? null }, { onSuccess: done, onError: failed });
  };

  return (
    <Drawer
      open={open} onClose={onClose} width={720} destroyOnHidden maskClosable={!busy}
      title={complaint ? `Edit intake details: ${complaint.complaint_no}` : 'Record a complaint'}
      footer={<div className="flex justify-end gap-2"><Button onClick={onClose} disabled={busy}>Cancel</Button><Button type="primary" loading={busy} onClick={submit}>{complaint ? 'Save' : 'Record complaint'}</Button></div>}
    >
      <Form form={form} layout="vertical" requiredMark="optional" size="middle">
        <h3 className="mb-2 text-[13px] font-semibold text-gray-900">Receipt</h3>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
          <Form.Item name="received_at" label="Date received" rules={[{ required: true, message: 'Give the date the complaint was received' }]}>
            <DatePicker className="w-full" disabledDate={(d) => d.isAfter(dayjs().endOf('day'))} />
          </Form.Item>
          <Form.Item name="source" label="Received from" rules={[{ required: true, message: 'Say who the complaint came from' }]}>
            <Select placeholder="Choose" options={options(SOURCES, SOURCE_LABEL)} />
          </Form.Item>
          <Form.Item name="channel" label="How it arrived">
            <Select allowClear placeholder="Choose" options={options(CHANNELS)} />
          </Form.Item>
        </div>

        <h3 className="mb-2 mt-2 text-[13px] font-semibold text-gray-900">Reporter</h3>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item name="reporter_name" label="Name"><Input maxLength={200} /></Form.Item>
          <Form.Item name="reporter_organisation" label="Organisation"><Input maxLength={200} placeholder="Pharmacy, hospital, distributor…" /></Form.Item>
          <Form.Item name="reporter_email" label="Email" rules={[{ type: 'email', message: 'Enter a valid email address' }]}><Input maxLength={200} /></Form.Item>
          <Form.Item name="reporter_phone" label="Phone"><Input maxLength={60} /></Form.Item>
          <Form.Item name="country" label="Country / market"><Input maxLength={100} placeholder="Where the product was supplied" /></Form.Item>
        </div>

        <h3 className="mb-2 mt-2 text-[13px] font-semibold text-gray-900">Product</h3>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item label="Product" required validateStatus={productError ? 'error' : undefined} help={productError ? 'Choose a product or type its name' : undefined}>
            <ProductPicker lookupBase={LOOKUPS} value={product} onChange={(p) => { setProduct(p); setProductError(false); setBatch({ id: null, batchNo: '', expiry: null }); if (p.strength) form.setFieldValue('strength', p.strength); }} />
          </Form.Item>
          <Form.Item label="Batch and expiry">
            <BatchPicker lookupBase={LOOKUPS} productId={product.id} value={batch} onChange={(b) => { setBatch(b); if (b.id && b.productId && !product.id) setProduct({ id: b.productId, name: b.productName ?? '' }); }} />
          </Form.Item>
          <Form.Item name="strength" label="Strength"><Input maxLength={100} placeholder="e.g. 500 mg" /></Form.Item>
          <Form.Item name="pack_size" label="Pack"><Input maxLength={100} placeholder="e.g. 10 x 10 blister" /></Form.Item>
        </div>

        <h3 className="mb-2 mt-2 text-[13px] font-semibold text-gray-900">Complaint</h3>
        <Form.Item name="description" label="What was reported" rules={[{ required: true, message: 'Describe the complaint' }, { min: 10, message: 'Describe the complaint in at least 10 characters' }]}>
          <Input.TextArea rows={4} maxLength={8000} showCount placeholder="In the reporter's words where possible" />
        </Form.Item>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item name="sample_available" label="Complaint sample available" valuePropName="checked"><Switch checkedChildren="Yes" unCheckedChildren="No" /></Form.Item>
          {sampleAvailable && <Form.Item name="sample_received_at" label="Sample received on"><DatePicker className="w-full" disabledDate={(d) => d.isAfter(dayjs().endOf('day'))} /></Form.Item>}
        </div>

        {!complaint && (
          <>
            <h3 className="mb-1 mt-2 text-[13px] font-semibold text-gray-900">First classification</h3>
            <p className="mb-2 text-[12px] text-gray-500">Optional. If you already know the severity, the investigation due date is set now. The classification is confirmed on the record.</p>
            <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
              <Form.Item name="severity" label="Severity"><Select allowClear placeholder="Not yet known" options={options(SEVERITIES)} /></Form.Item>
              <Form.Item name="category" label="Category"><Select allowClear placeholder="Not yet known" options={options(CATEGORIES, CATEGORY_LABEL)} /></Form.Item>
              <Form.Item name="defect_type" label="Defect"><Input maxLength={200} placeholder="e.g. Broken tablets" /></Form.Item>
            </div>
            {canSeeAllSites && (sites?.items?.length ?? 0) > 1 && (
              <Form.Item name="site_id" label="Site" extra="Left empty, the complaint is recorded for your own site.">
                <Select allowClear placeholder="Your site" options={(sites?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} />
              </Form.Item>
            )}
            <Alert type="info" showIcon message="The acknowledgement is due 2 working days after the date received. Earlier complaints about the same batch or defect are flagged as soon as you save." />
          </>
        )}
      </Form>
    </Drawer>
  );
}
