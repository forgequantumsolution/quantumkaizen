// Start a recall or a mock recall, or edit the details the decision is based
// on (class, depth, type, hazard assessment) before that decision is signed.
import { useEffect, useState } from 'react';
import { Button, DatePicker, Drawer, Form, Input, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import toast from 'react-hot-toast';
import { apiError } from '@/components/record/recordApi';
import { RemoteSelect, options } from '@/components/record/RecordParts';
import { ProductPicker, type ProductValue } from '@/components/record/Pickers';
import { useAuthStore } from '@/stores/authStore';
import { useSites } from '@/lib/api/sites';
import MockBanner from './MockBanner';
import { CLASSES, CLASS_HINT, DEPTHS, DEPTH_LABEL, TRIGGERS, TRIGGER_LABEL, TYPES, TYPE_LABEL, useCreateRecall, useRecallAction, type RecallDetail } from '../api';

interface Values {
  title: string; trigger_type: string; trigger_reference?: string; recall_class?: string; depth?: string; recall_type?: string; reason: string;
  health_hazard_summary?: string; initiated_at: Dayjs; markets?: string; coordinator_id?: string; target_completion_at?: Dayjs | null; site_id?: string;
}

export default function RecallFormDrawer({ open, mock, recall, complaintId, onClose, onSaved }: {
  open: boolean; /** Start a mock recall (an exercise). */ mock?: boolean; /** Present when editing. */ recall?: RecallDetail;
  /** The complaint the recall is started from; it is linked to the new recall. */ complaintId?: string | null;
  onClose: () => void; onSaved: (r: RecallDetail) => void;
}) {
  const [form] = Form.useForm<Values>();
  const create = useCreateRecall();
  const update = useRecallAction(recall?.id ?? '');
  const canSeeAllSites = useAuthStore((s) => s.hasPermission)('site.view_all');
  const { data: sites } = useSites({ pageSize: 200 });
  const [product, setProduct] = useState<ProductValue>({ id: null, name: '' });
  const [productError, setProductError] = useState(false);
  const coordinatorId = Form.useWatch('coordinator_id', form);
  const busy = create.isPending || update.isPending;
  const isMock = recall ? recall.is_mock : !!mock;

  useEffect(() => {
    if (!open) return;
    setProductError(false);
    if (recall) {
      setProduct({ id: recall.product_id, name: recall.product_name });
      form.setFieldsValue({
        title: recall.title, trigger_type: recall.trigger_type, trigger_reference: recall.trigger_reference ?? undefined, recall_class: recall.recall_class ?? undefined,
        depth: recall.depth ?? undefined, recall_type: recall.recall_type ?? undefined, reason: recall.reason, health_hazard_summary: recall.health_hazard_summary ?? undefined,
        initiated_at: dayjs(recall.initiated_at),
      });
    } else {
      setProduct({ id: null, name: '' });
      form.resetFields();
      form.setFieldsValue({ initiated_at: dayjs(), trigger_type: complaintId ? 'COMPLAINT' : isMock ? 'OTHER' : undefined, recall_type: isMock ? 'VOLUNTARY' : undefined });
    }
  }, [open, recall, form, complaintId, isMock]);

  const submit = async () => {
    const ok = !!product.id || product.name.trim().length > 0;
    setProductError(!ok);
    let v: Values;
    try { v = await form.validateFields(); } catch { return; }
    if (!ok) return;
    const details = {
      title: v.title, trigger_type: v.trigger_type, trigger_reference: v.trigger_reference ?? null, recall_class: v.recall_class ?? null, depth: v.depth ?? null,
      recall_type: v.recall_type ?? null, product_id: product.id, product_name: product.name.trim() || null, reason: v.reason,
      health_hazard_summary: v.health_hazard_summary ?? null, initiated_at: v.initiated_at.toISOString(),
    };
    const done = (r: RecallDetail) => { toast.success(recall ? 'Recall details saved' : `${r.is_mock ? 'Mock recall' : 'Recall'} ${r.recall_no} started`); onSaved(r); };
    const failed = (e: unknown) => toast.error(apiError(e, 'The recall could not be saved.'));
    if (recall) update.mutate({ method: 'put', path: '', body: details }, { onSuccess: done, onError: failed });
    else {
      create.mutate({
        ...details, is_mock: isMock, complaint_id: complaintId ?? null, markets: v.markets ?? null, coordinator_id: v.coordinator_id ?? null,
        target_completion_at: v.target_completion_at ? v.target_completion_at.toISOString() : null, site_id: v.site_id ?? null,
      }, { onSuccess: done, onError: failed });
    }
  };

  return (
    <Drawer
      open={open} onClose={onClose} width={720} destroyOnHidden maskClosable={!busy}
      title={recall ? `Edit details: ${recall.recall_no}` : isMock ? 'Start a mock recall' : 'Start a recall'}
      footer={<div className="flex justify-end gap-2"><Button onClick={onClose} disabled={busy}>Cancel</Button><Button type="primary" loading={busy} onClick={submit}>{recall ? 'Save' : isMock ? 'Start mock recall' : 'Start recall'}</Button></div>}
    >
      {isMock && <div className="mb-4"><MockBanner /></div>}
      <Form form={form} layout="vertical" requiredMark="optional">
        <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Give the recall a title' }, { min: 5, message: 'At least 5 characters' }]}>
          <Input maxLength={300} placeholder={isMock ? 'e.g. Annual mock recall' : 'e.g. Broken tablets in two batches'} />
        </Form.Item>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          <Form.Item label="Product" required validateStatus={productError ? 'error' : undefined} help={productError ? 'Choose a product or type its name' : undefined}>
            <ProductPicker lookupBase="/recalls/lookups" value={product} onChange={(p) => { setProduct(p); setProductError(false); }} />
          </Form.Item>
          <Form.Item name="initiated_at" label="Started on" rules={[{ required: true, message: 'Give the start date and time' }]} extra="The time to trace is measured from here.">
            <DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" className="w-full" disabledDate={(d) => d.isAfter(dayjs().endOf('day'))} />
          </Form.Item>
          <Form.Item name="trigger_type" label="What triggered it" rules={[{ required: true, message: 'Say what triggered the recall' }]}>
            <Select placeholder="Choose" options={options(TRIGGERS, TRIGGER_LABEL)} />
          </Form.Item>
          <Form.Item name="trigger_reference" label="Reference" extra={complaintId ? 'The complaint is linked automatically.' : 'Number of the complaint, deviation, study or letter.'}>
            <Input maxLength={200} />
          </Form.Item>
        </div>
        <Form.Item name="reason" label={isMock ? 'Purpose of the exercise' : 'Reason for the recall'} rules={[{ required: true, message: 'Describe the reason' }, { min: 10, message: 'At least 10 characters' }]}>
          <Input.TextArea rows={3} maxLength={8000} showCount />
        </Form.Item>

        <h3 className="mb-1 mt-2 text-[13px] font-semibold text-gray-900">Classification</h3>
        <p className="mb-2 text-[12px] text-gray-500">Needed before the recall decision is signed. It can be completed later.</p>
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
          <Form.Item name="recall_class" label="Class"><Select allowClear placeholder="Not yet set" options={CLASSES.map((c) => ({ value: c, label: CLASS_HINT[c] }))} popupMatchSelectWidth={420} /></Form.Item>
          <Form.Item name="depth" label="Depth"><Select allowClear placeholder="Not yet set" options={options(DEPTHS, DEPTH_LABEL)} /></Form.Item>
          <Form.Item name="recall_type" label="Type"><Select allowClear placeholder="Not yet set" options={options(TYPES, TYPE_LABEL)} /></Form.Item>
        </div>
        <Form.Item name="health_hazard_summary" label="Health hazard assessment, summary" extra="Who is at risk, how serious the harm could be, and how likely it is.">
          <Input.TextArea rows={3} maxLength={8000} />
        </Form.Item>

        {!recall && (
          <>
            <h3 className="mb-2 mt-2 text-[13px] font-semibold text-gray-900">Coordination</h3>
            <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
              <Form.Item name="coordinator_id" label="Recall coordinator" extra="Left empty, you are the coordinator.">
                <RemoteSelect url="/recalls/lookups/users" value={coordinatorId} placeholder="Search by name" label={(u) => [u.name, (u as { department?: string | null }).department].filter(Boolean).join(' · ')} onChange={(id) => form.setFieldValue('coordinator_id', id ?? undefined)} />
              </Form.Item>
              <Form.Item name="target_completion_at" label="Target completion date"><DatePicker className="w-full" /></Form.Item>
              <Form.Item name="markets" label="Markets affected"><Input maxLength={500} placeholder="e.g. India, Kenya" /></Form.Item>
              {canSeeAllSites && (sites?.items?.length ?? 0) > 1 && (
                <Form.Item name="site_id" label="Site" extra="Left empty, your own site."><Select allowClear placeholder="Your site" options={(sites?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} /></Form.Item>
              )}
            </div>
          </>
        )}
      </Form>
    </Drawer>
  );
}
