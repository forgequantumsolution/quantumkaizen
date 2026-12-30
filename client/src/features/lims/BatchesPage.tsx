import { useEffect, useState, type ReactNode } from 'react';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { useSearchParams } from 'react-router-dom';
import { App, Button, DatePicker, Drawer, Input, InputNumber, Modal, Select, Space, Spin, Table } from 'antd';
import { Edit3, Eye, Layers, Plus, ShieldCheck } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import UnitSelect from './UnitSelect';
import { BatchDecisionDrawer } from './BatchReadiness';
import SignDialog, { type SignValues } from './resources/SignDialog';
import {
  EMPTY, F, ListHeader, Pill, StatusCell, endOfDayIso, extractErr, fmtQty, startOfDayIso, statusOptions, type StatusMeta,
} from './resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate, formatDateTime } from '@/lib/utils';
import { MATERIAL_TYPE_LABELS, useProducts, type MaterialType, type Product } from '@/lib/api/product';
import { useSuppliers } from '@/lib/api/supplier';
import {
  isBatchClosed, useBatch, useBatches, useCreateBatch, useUpdateBatch,
  type Batch, type BatchFields, type BatchStatus, type BatchStockStatus,
} from '@/lib/api/batches';
import { usePageFilter } from '@/store/usePageFilter';

export const BATCH_STATUS: Record<BatchStatus, StatusMeta> = {
  QUARANTINE: { label: 'Quarantine', tone: 'amber' },
  UNDER_TEST: { label: 'Under test', tone: 'blue' },
  QC_APPROVED: { label: 'QC approved', tone: 'green' },
  RELEASED: { label: 'Released', tone: 'green' },
  REJECTED: { label: 'Rejected', tone: 'red' },
};

export const BATCH_STOCK_STATUS: Record<BatchStockStatus, StatusMeta> = {
  QUALITY_INSPECTION: { label: 'Quality inspection', tone: 'amber' },
  UNRESTRICTED: { label: 'Unrestricted', tone: 'green' },
  RESTRICTED: { label: 'Restricted', tone: 'amber' },
  BLOCKED: { label: 'Blocked', tone: 'red' },
};

const EXPIRY_WARNING_DAYS = 90;
const BATCH_NO_PATTERN = /^[A-Za-z0-9/_.-]+$/;

const typeLabel = (t: MaterialType | null): string => (t ? MATERIAL_TYPE_LABELS[t] : 'Not set');
const isReceivedMaterial = (t: MaterialType | null | undefined): boolean => t === 'RM' || t === 'PM';

function ExpiryCell({ batch }: { batch: Batch }) {
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      {formatDate(batch.exp_date)}
      {batch.expired && <Pill tone="red">Expired</Pill>}
      {!batch.expired && batch.days_to_expiry <= EXPIRY_WARNING_DAYS && (
        <span className="text-[11px] font-medium text-amber-700 whitespace-nowrap">{batch.days_to_expiry} day{batch.days_to_expiry === 1 ? '' : 's'}</span>
      )}
    </span>
  );
}

export default function BatchesPage() {
  const canCreate = useHasPermission('batch.create');
  const canUpdate = useHasPermission('batch.update');
  // The product filter and the new-batch form read the product master, which has its own permission.
  const canReadProducts = useHasPermission('product.read');

  const [search, setSearch] = usePageFilter<string>('lims.batches', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.batches', 'status', undefined);
  const [productId, setProductId] = usePageFilter<string | undefined>('lims.batches', 'productId', undefined);
  const { data, isLoading } = useBatches({ search: search || undefined, status: status as BatchStatus | undefined, product_id: productId });
  const rows = data?.data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  // The open batch lives in the address, so other records can link straight to it.
  const [params, setParams] = useSearchParams();
  const viewingId = params.get('batch');
  const setViewingId = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set('batch', id); else n.delete('batch'); return n; }, { replace: true });
  const [editing, setEditing] = useState<Batch | null>(null);
  const [releasingId, setReleasingId] = useState<string | null>(null);

  const canEdit = (b: Batch) => canUpdate && !isBatchClosed(b.status);

  return (
    <PageContainer>
      <ListHeader
        icon={Layers}
        title="Batches"
        subtitle="Every batch under control, from quarantine to release. Status moves with the work done on the batch."
        search={search} onSearch={setSearch} searchPlaceholder="Search batch no / product / GRN…"
        status={status} onStatus={setStatus} statuses={statusOptions(BATCH_STATUS)}
        action={(
          <>
            {canReadProducts && <ProductFilter value={productId} onChange={setProductId} />}
            {canCreate && canReadProducts && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>New Batch</Button>}
          </>
        )}
      />

      <Table<Batch>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No batches match.')}
        onRow={(b) => ({ onClick: () => setViewingId(b.id), style: { cursor: 'pointer' } })}
        columns={[
          { title: 'Batch No', dataIndex: 'batch_no', width: 150, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          {
            title: 'Product', width: 260,
            render: (_: unknown, b) => <span><span className="font-mono text-xs text-gray-500">{b.product_code}</span> {b.product_name}</span>,
          },
          { title: 'Type', width: 150, render: (_: unknown, b) => (b.material_type ? MATERIAL_TYPE_LABELS[b.material_type] : '—') },
          { title: 'Mfg date', width: 120, render: (_: unknown, b) => formatDate(b.mfg_date) },
          { title: 'Expiry', width: 210, render: (_: unknown, b) => <ExpiryCell batch={b} /> },
          { title: 'Size', width: 120, align: 'right', render: (_: unknown, b) => fmtQty(b.size, b.unit) },
          { title: 'Status', width: 120, render: (_: unknown, b) => <StatusCell status={b.status} meta={BATCH_STATUS} /> },
          { title: 'Stock', width: 150, render: (_: unknown, b) => <StatusCell status={b.stock_status} meta={BATCH_STOCK_STATUS} /> },
          { title: 'Samples', dataIndex: 'sample_count', width: 90, align: 'right' },
          {
            title: '', width: 240, align: 'right',
            render: (_: unknown, b) => (
              <Space size={4} onClick={(e) => e.stopPropagation()}>
                <Button size="small" icon={<Eye size={12} />} onClick={() => setViewingId(b.id)}>View</Button>
                <Button size="small" icon={<ShieldCheck size={12} />} onClick={() => setReleasingId(b.id)}>Release</Button>
                {canEdit(b) && <Button size="small" icon={<Edit3 size={12} />} onClick={() => setEditing(b)}>Edit</Button>}
              </Space>
            ),
          },
        ]}
      />

      {canCreate && canReadProducts && <CreateBatchModal open={createOpen} onClose={() => setCreateOpen(false)} />}
      <BatchDrawer
        id={viewingId} onClose={() => setViewingId(null)}
        canEdit={canEdit} onEdit={(b) => { setViewingId(null); setEditing(b); }}
      />
      <EditBatchModal batch={editing} onClose={() => setEditing(null)} />
      <BatchDecisionDrawer batchId={releasingId} onClose={() => setReleasingId(null)} />
    </PageContainer>
  );
}

/** Own component so the product list is only requested by users who may read it. */
function ProductFilter({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const { data, isLoading } = useProducts();
  return (
    <Select
      value={value} onChange={(v) => onChange(v || undefined)} allowClear showSearch optionFilterProp="label" loading={isLoading}
      placeholder="All products" style={{ width: 220 }}
      options={(data?.data ?? []).map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` }))}
    />
  );
}

// ─── Form ──────────────────────────────────────────────────────────────────

interface BatchForm {
  batchNo: string;
  mfg: Dayjs | null;
  exp: Dayjs | null;
  retest: Dayjs | null;
  size: number | null;
  unit: string | null;
  markets: string;
  supplierId: string | undefined;
  mfrBatchNo: string;
  grnNo: string;
  received: Dayjs | null;
  containers: number | null;
  componentIds: string[];
  mfgSite: string;
  remarks: string;
}

const emptyForm = (): BatchForm => ({
  batchNo: '', mfg: null, exp: null, retest: null, size: null, unit: null, markets: '', supplierId: undefined,
  mfrBatchNo: '', grnNo: '', received: null, containers: null, componentIds: [], mfgSite: '', remarks: '',
});

const formFromBatch = (b: Batch): BatchForm => ({
  batchNo: b.batch_no, mfg: dayjs(b.mfg_date), exp: dayjs(b.exp_date), retest: b.retest_date ? dayjs(b.retest_date) : null,
  size: b.size, unit: b.unit, markets: b.markets ?? '', supplierId: b.supplier_id ?? undefined,
  mfrBatchNo: b.mfr_batch_no ?? '', grnNo: b.grn_no ?? '', received: b.received_at ? dayjs(b.received_at) : null,
  containers: b.containers, componentIds: b.components.map((c) => c.id), mfgSite: b.mfg_site ?? '', remarks: b.remarks ?? '',
});

/**
 * Check the form the way the server will and build the request fields.
 * Returns a message for the user when something is missing.
 */
const buildFields = (form: BatchForm, materialType: MaterialType | null): { error: string } | { fields: BatchFields } => {
  const batchNo = form.batchNo.trim();
  if (!batchNo) return { error: 'Batch number is required' };
  if (!BATCH_NO_PATTERN.test(batchNo)) return { error: 'Batch number: use letters, digits and / _ . - only' };
  if (!form.mfg) return { error: 'Manufacturing date is required' };
  if (!form.exp) return { error: 'Expiry date is required' };
  if (!form.exp.isAfter(form.mfg, 'day')) return { error: 'Expiry date must be after the manufacturing date' };
  if (form.retest && (form.retest.isBefore(form.mfg, 'day') || form.retest.isAfter(form.exp, 'day'))) {
    return { error: 'Retest date must lie between manufacturing and expiry' };
  }
  if (form.size == null || form.size <= 0) return { error: 'Enter a batch size greater than zero' };
  if (!form.unit?.trim()) return { error: 'Unit is required' };

  const received = isReceivedMaterial(materialType);
  if (received && !form.supplierId) return { error: 'A supplier is required for raw and packaging materials' };
  if (received && !form.mfrBatchNo.trim()) return { error: "The manufacturer's batch number is required for raw and packaging materials" };
  if (received && form.containers != null && (!Number.isInteger(form.containers) || form.containers < 1)) {
    return { error: 'Containers must be a whole number above zero' };
  }

  return {
    fields: {
      batch_no: batchNo,
      mfg_date: startOfDayIso(form.mfg),
      exp_date: endOfDayIso(form.exp),
      retest_date: form.retest ? startOfDayIso(form.retest) : null,
      size: form.size,
      unit: form.unit.trim(),
      markets: form.markets.trim() || null,
      // The receipt fields belong to raw and packaging materials only.
      supplier_id: received ? form.supplierId ?? null : null,
      mfr_batch_no: received ? form.mfrBatchNo.trim() || null : null,
      grn_no: received ? form.grnNo.trim() || null : null,
      received_at: received && form.received ? startOfDayIso(form.received) : null,
      containers: received ? form.containers : null,
      mfg_site: form.mfgSite.trim() || null,
      remarks: form.remarks.trim() || null,
      // Genealogy is kept for finished products only.
      component_batch_ids: materialType === 'FP' ? form.componentIds : [],
    },
  };
};

interface BatchFormFieldsProps {
  form: BatchForm;
  patch: (p: Partial<BatchForm>) => void;
  materialType: MaterialType | null;
  /** The product's own markets, shown as a hint. */
  productMarkets?: string | null;
  shelfLifeMonths?: number | null;
  /** The batch being edited, so it is not offered as its own component. */
  selfId?: string;
}

function BatchFormFields({ form, patch, materialType, productMarkets, shelfLifeMonths, selfId }: BatchFormFieldsProps) {
  const received = isReceivedMaterial(materialType);
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <F label="Batch No *" hint="Letters, digits and / _ . - only.">
          <Input value={form.batchNo} onChange={(e) => patch({ batchNo: e.target.value })} maxLength={60} placeholder="e.g. PCM-2026-0142" />
        </F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Size *"><InputNumber value={form.size} onChange={(v) => patch({ size: v })} min={0} className="w-full" /></F>
          <F label="Unit *"><UnitSelect value={form.unit} onChange={(v) => patch({ unit: v })} placeholder="kg, L…" /></F>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <F label="Mfg date *"><DatePicker value={form.mfg} onChange={(d) => patch({ mfg: d })} className="w-full" /></F>
        <F label="Expiry date *" hint={shelfLifeMonths ? `Shelf life: ${shelfLifeMonths} months.` : undefined}>
          <DatePicker value={form.exp} onChange={(d) => patch({ exp: d })} className="w-full" />
        </F>
        <F label="Retest date"><DatePicker value={form.retest} onChange={(d) => patch({ retest: d })} className="w-full" /></F>
      </div>
      <F label="Markets" hint={productMarkets ? `The product's markets: ${productMarkets}. Only these are accepted.` : 'Comma-separated.'}>
        <Input value={form.markets} onChange={(e) => patch({ markets: e.target.value })} maxLength={500} placeholder="Comma-separated, e.g. IN, US, EU" />
      </F>

      {received && (
        <div className="rounded-md border border-gray-200 bg-gray-50/60 p-3 space-y-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Receipt — {typeLabel(materialType).toLowerCase()}</div>
          <div className="grid grid-cols-2 gap-3">
            <SupplierField value={form.supplierId} onChange={(v) => patch({ supplierId: v })} />
            <F label="Manufacturer's batch no *"><Input value={form.mfrBatchNo} onChange={(e) => patch({ mfrBatchNo: e.target.value })} maxLength={120} /></F>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <F label="GRN no"><Input value={form.grnNo} onChange={(e) => patch({ grnNo: e.target.value })} maxLength={120} /></F>
            <F label="Received date"><DatePicker value={form.received} onChange={(d) => patch({ received: d })} className="w-full" /></F>
            <F label="Containers"><InputNumber value={form.containers} onChange={(v) => patch({ containers: v })} min={1} precision={0} className="w-full" /></F>
          </div>
        </div>
      )}

      {materialType === 'FP' && <ComponentsField value={form.componentIds} onChange={(v) => patch({ componentIds: v })} selfId={selfId} />}

      <F label="Manufacturing site"><Input value={form.mfgSite} onChange={(e) => patch({ mfgSite: e.target.value })} maxLength={200} /></F>
      <F label="Remarks"><Input.TextArea rows={2} value={form.remarks} onChange={(e) => patch({ remarks: e.target.value })} maxLength={1000} /></F>
    </>
  );
}

/** Mounted only for raw and packaging materials, so the supplier list is requested only then. */
function SupplierField({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const { data, isLoading } = useSuppliers();
  // The server refuses an inactive supplier; keep the current one visible so an edit shows what is stored.
  const suppliers = (data?.data ?? []).filter((s) => s.is_active || s.id === value);
  return (
    <F label="Supplier *">
      <Select
        value={value} onChange={(v) => onChange(v || undefined)} allowClear showSearch optionFilterProp="label" loading={isLoading} className="w-full"
        placeholder="Choose an active supplier"
        notFoundContent={isLoading ? 'Loading…' : 'No active supplier.'}
        options={suppliers.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}${s.is_active ? '' : ' (inactive)'}` }))}
      />
    </F>
  );
}

/** Mounted only for finished products. A finished-product batch cannot itself be a component. */
function ComponentsField({ value, onChange, selfId }: { value: string[]; onChange: (v: string[]) => void; selfId?: string }) {
  const { data, isLoading } = useBatches();
  const candidates = (data?.data ?? []).filter((b) => b.material_type !== 'FP' && b.id !== selfId);
  return (
    <F label="Component batches" hint="The batches that went into this one. Finished-product batches are not listed.">
      <Select
        mode="multiple" value={value} onChange={onChange} loading={isLoading} optionFilterProp="label" className="w-full"
        placeholder="Choose component batches"
        options={candidates.map((b) => ({
          value: b.id,
          label: `${b.batch_no} — ${b.product_name}${b.material_type ? ` (${MATERIAL_TYPE_LABELS[b.material_type]})` : ''}`,
        }))}
      />
    </F>
  );
}

// ─── Create ────────────────────────────────────────────────────────────────

function CreateBatchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const createMut = useCreateBatch();
  const { data: productData, isLoading: productsLoading } = useProducts();
  const products = (productData?.data ?? []).filter((p) => p.is_active);

  const [productId, setProductId] = useState<string | undefined>();
  const [form, setForm] = useState<BatchForm>(emptyForm);
  const patch = (p: Partial<BatchForm>) => setForm((f) => ({ ...f, ...p }));

  useEffect(() => { if (open) { setProductId(undefined); setForm(emptyForm()); } }, [open]);

  const product: Product | undefined = products.find((p) => p.id === productId);

  const submit = async () => {
    if (!product) return message.error('Choose a product');
    const built = buildFields(form, product.material_type);
    if ('error' in built) return message.error(built.error);
    try {
      const b = await createMut.mutateAsync({ product_id: product.id, ...built.fields });
      message.success(`Batch ${b.batch_no} created in quarantine`);
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal title="New Batch" open={open} onCancel={onClose} onOk={submit} okText="Create" okButtonProps={{ loading: createMut.isPending }} centered destroyOnClose width={720}>
      <div className="space-y-3">
        <F
          label="Product *"
          hint={product && (
            <>
              Material type: <span className="font-medium text-gray-700">{typeLabel(product.material_type)}</span>
              {!product.material_type && '. Set it on the product to record a supplier or component batches.'}
            </>
          )}
        >
          <Select
            value={productId} onChange={setProductId} loading={productsLoading} showSearch optionFilterProp="label" className="w-full"
            placeholder="Choose a product"
            options={products.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}${p.material_type ? ` (${MATERIAL_TYPE_LABELS[p.material_type]})` : ''}` }))}
          />
        </F>
        <BatchFormFields
          form={form} patch={patch} materialType={product?.material_type ?? null}
          productMarkets={product?.markets} shelfLifeMonths={product?.shelf_life_months}
        />
      </div>
    </Modal>
  );
}

// ─── Edit (signed) ─────────────────────────────────────────────────────────

function EditBatchModal({ batch, onClose }: { batch: Batch | null; onClose: () => void }) {
  const { message } = App.useApp();
  const updateMut = useUpdateBatch();
  const [form, setForm] = useState<BatchForm>(emptyForm);
  /** The checked fields waiting for a signature. */
  const [pending, setPending] = useState<BatchFields | null>(null);
  const patch = (p: Partial<BatchForm>) => setForm((f) => ({ ...f, ...p }));

  useEffect(() => { if (batch) { setForm(formFromBatch(batch)); setPending(null); } }, [batch]);

  const toSign = () => {
    if (!batch) return;
    const built = buildFields(form, batch.material_type);
    if ('error' in built) return message.error(built.error);
    setPending(built.fields);
  };

  const onSign = async (v: SignValues) => {
    if (!batch || !pending) return;
    try {
      const b = await updateMut.mutateAsync({ id: batch.id, ...pending, ...v });
      message.success(`Batch ${b.batch_no} updated`);
      setPending(null);
      onClose();
    } catch (e) {
      // Back to the form with what was typed, so a rule the server refused can be corrected.
      message.error(extractErr(e, 'Save failed'));
      setPending(null);
    }
  };

  return (
    <>
      <Modal
        title={batch ? `Edit batch ${batch.batch_no}` : ''} open={!!batch} onCancel={onClose} onOk={toSign}
        okText="Continue to sign" centered destroyOnClose width={720}
      >
        {batch && (
          <div className="space-y-3">
            <div className="text-sm text-gray-700">
              <span className="font-mono text-xs text-gray-500">{batch.product_code}</span> {batch.product_name}
              <span className="text-gray-500"> · {typeLabel(batch.material_type)}</span>
            </div>
            <BatchFormFields form={form} patch={patch} materialType={batch.material_type} selfId={batch.id} />
            <p className="text-[11px] text-gray-500">The product, status and stock status are not edited here. Saving needs your signature and a reason.</p>
          </div>
        )}
      </Modal>
      <SignDialog
        open={!!pending}
        title={`Sign change to batch ${batch?.batch_no ?? ''}`}
        description="You are signing a change to this batch record. The reason is kept with the signature."
        confirmLabel="Sign & save"
        loading={updateMut.isPending}
        onCancel={() => setPending(null)}
        onConfirm={onSign}
      />
    </>
  );
}

// ─── Detail ────────────────────────────────────────────────────────────────

function BatchDrawer({ id, onClose, canEdit, onEdit }: { id: string | null; onClose: () => void; canEdit: (b: Batch) => boolean; onEdit: (b: Batch) => void }) {
  const { data: batch, isLoading, error } = useBatch(id ?? undefined);

  let body: ReactNode;
  if (isLoading) body = <div className="flex items-center justify-center py-24"><Spin /></div>;
  else if (!batch) body = <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{extractErr(error, 'The batch could not be loaded.')}</div>;
  else {
    const received = isReceivedMaterial(batch.material_type);
    body = (
      <div className="space-y-5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <StatusCell status={batch.status} meta={BATCH_STATUS} expired={batch.expired} />
          <StatusCell status={batch.stock_status} meta={BATCH_STOCK_STATUS} />
        </div>

        <Section title="Batch">
          <Field label="Product" value={`${batch.product_code} — ${batch.product_name}`} wide />
          <Field label="Material type" value={typeLabel(batch.material_type)} />
          <Field label="Size" value={fmtQty(batch.size, batch.unit)} />
          <Field label="Mfg date" value={formatDate(batch.mfg_date)} />
          <Field label="Expiry" value={<ExpiryCell batch={batch} />} />
          <Field label="Retest date" value={formatDate(batch.retest_date)} />
          <Field label="Markets" value={batch.markets ?? '—'} />
          <Field label="Manufacturing site" value={batch.mfg_site ?? '—'} />
          <Field label="Source" value={batch.source} />
          <Field label="Samples registered" value={batch.sample_count} />
          <Field label="Remarks" value={batch.remarks ?? '—'} wide />
        </Section>

        {(received || batch.supplier_name || batch.mfr_batch_no || batch.grn_no) && (
          <Section title="Receipt">
            <Field label="Supplier" value={batch.supplier_name ?? '—'} />
            <Field label="Manufacturer's batch no" value={batch.mfr_batch_no ?? '—'} />
            <Field label="GRN no" value={batch.grn_no ?? '—'} />
            <Field label="Received" value={formatDate(batch.received_at)} />
            <Field label="Containers" value={batch.containers ?? '—'} />
          </Section>
        )}

        <ConnectedRecords type="Batch" id={batch.id} />

        {(batch.material_type === 'FP' || batch.components.length > 0) && (
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-2">Component batches ({batch.components.length})</div>
            {batch.components.length === 0 ? (
              <div className="text-sm text-gray-400">No component batches recorded.</div>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
                {batch.components.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <span className="font-mono text-blue-600">{c.batch_no}</span>
                      <span className="text-gray-700"> — {c.product_name}</span>
                      {c.material_type && <span className="text-[11px] text-gray-500"> · {MATERIAL_TYPE_LABELS[c.material_type]}</span>}
                    </div>
                    <StatusCell status={c.status} meta={BATCH_STATUS} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="text-[11px] text-gray-500">Created {formatDateTime(batch.created_at)} · last changed {formatDateTime(batch.updated_at)}</div>
      </div>
    );
  }

  return (
    <Drawer
      title={batch ? `Batch ${batch.batch_no}` : 'Batch'} open={!!id} onClose={onClose} width={560} destroyOnClose
      extra={batch && canEdit(batch) && <Button size="small" icon={<Edit3 size={12} />} onClick={() => onEdit(batch)}>Edit</Button>}
    >
      {body}
    </Drawer>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-2">{title}</div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-3">{children}</div>
    </div>
  );
}

function Field({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : undefined}>
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className="text-sm text-gray-900 mt-0.5 whitespace-pre-wrap break-words">{value}</div>
    </div>
  );
}
