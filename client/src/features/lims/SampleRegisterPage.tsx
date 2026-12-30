/**
 * Register a sample, on its own page. The form is split into sections that open
 * and close; every dropdown lists the whole master behind it, and says where to
 * add records when that master is empty.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { App, Button, DatePicker, Input, InputNumber, Select } from 'antd';
import { ArrowLeft, ChevronDown, FlaskConical, MapPin, Package, Scale, Warehouse, type LucideIcon } from 'lucide-react';
import type { Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import UnitSelect from './UnitSelect';
import { useHasPermission } from '@/stores/authStore';
import { useRegisterSample, useStorageLocations, SAMPLING_PLAN_LABELS, rootNPlusOne, type RegisterSampleBody, type SamplingPlan } from '@/lib/api/samples';
import { useSpecs, useLabs, type SpecSummary } from '@/lib/api/lims';
import { useProducts, type MaterialType } from '@/lib/api/product';
import { useBatches, isBatchClosed, type Batch } from '@/lib/api/batches';
import { useCustomers } from '@/lib/api/customer';
import { useSuppliers } from '@/lib/api/supplier';
import { useSamplingPoints } from '@/lib/api/samplingPoint';

const SAMPLE_TYPES = ['Raw Material', 'Packaging Material', 'In-Process', 'Finished Product', 'Stability', 'Water', 'Environmental', 'Retest', 'Investigation', 'Complaint', 'Reference'];
/** The only sample types the server takes against a released or rejected batch. */
const FOLLOW_UP_TYPES = ['Retest', 'Investigation', 'Complaint', 'Stability', 'Reference'];
const PRIORITIES = [['Low', 'Low (10 days)'], ['Normal', 'Normal (7 days)'], ['High', 'High (4 days)'], ['Urgent', 'Urgent (2 days)']];
const TYPE_OF_MATERIAL: Record<MaterialType, string> = { RM: 'Raw Material', PM: 'Packaging Material', IPC: 'In-Process', FP: 'Finished Product' };
const START: RegisterSampleBody = { product_name: '', priority: 'Normal' };

export const batchUsable = (b: Pick<Batch, 'status'>, type: string | null | undefined): boolean => !isBatchClosed(b.status) || FOLLOW_UP_TYPES.includes(type ?? '');
/** The approved specification written for this product, when there is exactly one. */
export const specFor = (specs: SpecSummary[], product: string): string | null => {
  const hits = specs.filter((s) => s.status === 'APPROVED' && s.product_name.trim().toLowerCase() === product.trim().toLowerCase());
  return hits.length === 1 ? hits[0].id : null;
};

type SectionKey = 'product' | 'testing' | 'sampling' | 'source' | 'storage';
const ALL: SectionKey[] = ['product', 'testing', 'sampling', 'source', 'storage'];
type Errors = Partial<Record<'product_name' | 'containers_total' | 'containers_sampled', string>>;

export default function SampleRegisterPage() {
  const nav = useNavigate();
  const { message, modal } = App.useApp();
  const register = useRegisterSample();
  const canReadBatches = useHasPermission('batch.read');

  const [f, setF] = useState<RegisterSampleBody>(START);
  const [collected, setCollected] = useState<Dayjs | null>(null);
  const [received, setReceived] = useState<Dayjs | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [opened, setOpened] = useState<Set<SectionKey>>(new Set(ALL));
  const set = <K extends keyof RegisterSampleBody>(k: K, v: RegisterSampleBody[K]) => { setF((p) => ({ ...p, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };
  const toggle = (k: SectionKey) => setOpened((p) => { const n = new Set(p); if (!n.delete(k)) n.add(k); return n; });

  const productsQ = useProducts();
  const specsQ = useSpecs();
  const labsQ = useLabs();
  const storageQ = useStorageLocations();
  const customersQ = useCustomers();
  const suppliersQ = useSuppliers();
  const pointsQ = useSamplingPoints();
  const batchesQ = useBatches({ product_id: f.product_id ?? undefined }, canReadBatches);
  const products = (productsQ.data?.data ?? []).filter((p) => p.is_active);
  const specs = (specsQ.data?.data ?? []).filter((s) => s.status === 'APPROVED' || s.status === 'DRAFT');
  const batches = batchesQ.data?.data ?? [];

  /** What choosing a product (directly, or through one of its batches) fills in. */
  const fromProduct = (prev: RegisterSampleBody, id: string, name: string, material: MaterialType | null | undefined): Partial<RegisterSampleBody> => ({
    product_id: id, product_name: name,
    sample_type: prev.sample_type ?? (material ? TYPE_OF_MATERIAL[material] : null),
    specification_id: specFor(specs, name),
  });
  const chooseProduct = (id?: string) => {
    const p = products.find((x) => x.id === id);
    setErrors((e) => ({ ...e, product_name: undefined }));
    setF((prev) => ({
      ...prev,
      ...(p ? fromProduct(prev, p.id, p.name, p.material_type) : { product_id: null, specification_id: null }),
      // A batch belongs to one product: changing the product drops the link and the number it filled in.
      ...(prev.batch_id ? { batch_id: null, batch_no: null } : {}),
    }));
  };
  const chooseBatch = (id?: string) => {
    const b = batches.find((x) => x.id === id);
    setErrors((e) => ({ ...e, product_name: undefined }));
    setF((prev) => ({
      ...prev, ...(b && b.product_id !== prev.product_id ? fromProduct(prev, b.product_id, b.product_name, b.material_type) : {}),
      batch_id: b?.id ?? null, batch_no: b?.batch_no ?? null,
      unit: prev.unit ?? b?.unit ?? null, supplier_id: prev.supplier_id ?? b?.supplier_id ?? null,
    }));
  };
  const chooseType = (type?: string) => setF((prev) => {
    const b = batches.find((x) => x.id === prev.batch_id);
    return { ...prev, sample_type: type ?? null, ...(b && !batchUsable(b, type) ? { batch_id: null, batch_no: null } : {}) };
  });

  const dirty = !!(collected || received) || JSON.stringify(f) !== JSON.stringify(START);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const leave = () => {
    if (!dirty) return nav('/lims/samples');
    modal.confirm({ title: 'Leave without registering?', content: 'What you have entered on this page will be lost.', okText: 'Leave', cancelText: 'Keep editing', onOk: () => nav('/lims/samples') });
  };

  const submit = async () => {
    // The rules the server applies.
    const plan = f.sampling_plan ?? null;
    const total = f.containers_total ?? null;
    const found: Errors = {};
    if (!f.product_name?.trim()) found.product_name = 'Choose a product or type a name';
    if (plan && !total) found.containers_total = 'Enter how many containers were received';
    if (plan === 'FIXED' && !f.containers_sampled) found.containers_sampled = 'Enter how many containers are sampled';
    else if (plan === 'FIXED' && total && f.containers_sampled! > total) found.containers_sampled = 'Cannot be more than the containers received';
    setErrors(found);
    if (Object.keys(found).length) {
      const at: SectionKey = found.product_name ? 'product' : 'sampling';
      setOpened((p) => new Set(p).add(at));
      requestAnimationFrame(() => document.getElementById(`section-${at}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      return;
    }
    try {
      const created = await register.mutateAsync({
        ...f, product_name: f.product_name.trim(), sampling_plan: plan, containers_total: total,
        // Only the fixed plan carries its own number; the server works out the others.
        containers_sampled: plan === 'FIXED' ? f.containers_sampled ?? null : null,
        collected_at: collected?.toISOString() ?? null, received_at: received?.toISOString() ?? null,
      });
      message.success(`Registered ${created.sample_number}${created.ar_number ? ` · A.R. No. ${created.ar_number}` : ''}`);
      nav(`/lims/samples/${created.id}`, { replace: true });
    } catch (e) {
      message.error((e as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'The sample could not be registered');
    }
  };

  const section = (key: SectionKey) => ({ id: key, open: opened.has(key), onToggle: () => toggle(key) });
  const allOpen = opened.size === ALL.length;

  return (
    <PageContainer>
      <div className="sticky top-16 z-20 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={leave} className="inline-flex shrink-0 items-center gap-1 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft size={14} /> Samples</button>
          <span className="text-gray-300">·</span>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-gray-900">Register Sample</h1>
            <p className="hidden text-xs text-gray-500 sm:block">The sample number and A.R. number are assigned when you register.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button type="text" onClick={() => setOpened(new Set(allOpen ? [] : ALL))}>{allOpen ? 'Close all' : 'Open all'}</Button>
          <Button onClick={leave}>Cancel</Button>
          <Button type="primary" onClick={submit} loading={register.isPending}>Register</Button>
        </div>
      </div>

      <div className="space-y-4">
        <Section {...section('product')} icon={Package} title="Product and batch" note={[f.product_name, f.batch_no].filter(Boolean).join(' · ')}>
          <Field label="Product (master)">
            <Lookup q={productsQ} noun="products" to="/lims/products" value={f.product_id} onChange={chooseProduct} placeholder="Choose a product"
              options={products.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` }))} />
          </Field>
          <Field label="Product / material name" required error={errors.product_name}>
            <Input value={f.product_name} onChange={(e) => set('product_name', e.target.value)} disabled={!!f.product_id} status={errors.product_name ? 'error' : undefined} placeholder="Filled in from the product, or type a name" />
          </Field>
          <Field label="Sample type">
            <Select value={f.sample_type ?? undefined} onChange={chooseType} allowClear showSearch className="w-full" placeholder="Choose a type" options={SAMPLE_TYPES.map((t) => ({ value: t, label: t }))} />
          </Field>
          {canReadBatches && (
            <Field label="Batch" hint={batches.some((b) => !batchUsable(b, f.sample_type)) ? 'Released and rejected batches take only retest, investigation, complaint, stability or reference samples.' : undefined}>
              <Lookup q={batchesQ} noun={f.product_id ? 'batches for this product' : 'batches'} to="/lims/batches" value={f.batch_id} onChange={chooseBatch} placeholder="Choose a batch"
                options={batches.map((b) => ({
                  value: b.id, disabled: !batchUsable(b, f.sample_type),
                  label: `${b.batch_no}${f.product_id ? '' : ` — ${b.product_name}`} (${b.status.replace(/_/g, ' ').toLowerCase()}${b.expired ? ', expired' : ''})`,
                }))} />
            </Field>
          )}
          <Field label="Batch No."><Input value={f.batch_no ?? ''} onChange={(e) => set('batch_no', e.target.value)} disabled={!!f.batch_id} placeholder="Type it if there is no batch record" /></Field>
        </Section>

        <Section {...section('testing')} icon={FlaskConical} title="Testing" note={f.priority ? `Priority: ${f.priority}` : ''}>
          <Field label="Specification">
            <Lookup q={specsQ} noun="specifications" to="/lims/specifications" value={f.specification_id} onChange={(v) => set('specification_id', v ?? null)} placeholder="Choose an approved specification"
              options={specs.map((s) => ({ value: s.id, disabled: s.status !== 'APPROVED', label: `${s.code} — ${s.product_name}${s.status === 'APPROVED' ? '' : ' (not approved yet)'}` }))} />
          </Field>
          <Field label="Lab">
            <Lookup q={labsQ} noun="labs" to="/lims/labs" value={f.lab_id} onChange={(v) => set('lab_id', v ?? null)} placeholder="Choose a lab"
              options={(labsQ.data?.data ?? []).filter((l) => l.is_active).map((l) => ({ value: l.id, label: `${l.code} — ${l.name}` }))} />
          </Field>
          <Field label="Priority" hint="Sets the due date, counted from the day received.">
            <Select value={f.priority ?? undefined} onChange={(v) => set('priority', v)} className="w-full" options={PRIORITIES.map(([value, label]) => ({ value, label }))} />
          </Field>
        </Section>

        <Section {...section('sampling')} icon={Scale} title="Quantity and sampling" note={f.quantity != null ? `${f.quantity} ${f.unit ?? ''}` : ''}>
          <Field label="Quantity"><InputNumber value={f.quantity ?? undefined} onChange={(v) => set('quantity', v ?? null)} min={0} className="!w-full" /></Field>
          <Field label="Unit"><UnitSelect value={f.unit} onChange={(v) => set('unit', v)} placeholder="Choose or type a unit" /></Field>
          <Field label="Collected on"><DatePicker value={collected} onChange={setCollected} format="DD MMM YYYY" className="w-full" /></Field>
          <Field label="Received on"><DatePicker value={received} onChange={setReceived} format="DD MMM YYYY" className="w-full" /></Field>
          <Field label="Sampling plan">
            <Select<SamplingPlan | 'NONE'> value={f.sampling_plan ?? 'NONE'} className="w-full"
              onChange={(v) => { setErrors((e) => ({ ...e, containers_total: undefined, containers_sampled: undefined })); setF((p) => ({ ...p, sampling_plan: v === 'NONE' ? null : v, ...(v === 'FIXED' ? {} : { containers_sampled: null }) })); }}
              options={[{ value: 'NONE', label: 'None' }, ...(Object.keys(SAMPLING_PLAN_LABELS) as SamplingPlan[]).map((k) => ({ value: k, label: SAMPLING_PLAN_LABELS[k] }))]} />
          </Field>
          <Field label="Containers received" required={!!f.sampling_plan} error={errors.containers_total}
            hint={f.containers_total && f.sampling_plan && f.sampling_plan !== 'FIXED' ? `Containers to sample: ${f.sampling_plan === 'ALL' ? f.containers_total : rootNPlusOne(f.containers_total)}` : undefined}>
            <InputNumber value={f.containers_total ?? undefined} onChange={(v) => set('containers_total', v ?? null)} min={1} max={100000} precision={0} status={errors.containers_total ? 'error' : undefined} className="!w-full" />
          </Field>
          {f.sampling_plan === 'FIXED' && (
            <Field label="Containers to sample" required error={errors.containers_sampled}>
              <InputNumber value={f.containers_sampled ?? undefined} onChange={(v) => set('containers_sampled', v ?? null)} min={1} max={100000} precision={0} status={errors.containers_sampled ? 'error' : undefined} className="!w-full" />
            </Field>
          )}
        </Section>

        <Section {...section('source')} icon={MapPin} title="Customer and source">
          <Field label="Customer" hint="Receives the certificate of analysis.">
            <Lookup q={customersQ} noun="customers" to="/lims/customers" value={f.customer_id} onChange={(v) => set('customer_id', v ?? null)} placeholder="Choose a customer"
              options={(customersQ.data?.data ?? []).filter((c) => c.is_active).map((c) => ({ value: c.id, label: `${c.name}${c.country ? ` · ${c.country}` : ''}` }))} />
          </Field>
          <Field label="Supplier / vendor">
            <Lookup q={suppliersQ} noun="suppliers" to="/lims/suppliers" value={f.supplier_id} onChange={(v) => set('supplier_id', v ?? null)} placeholder="Choose a supplier"
              options={(suppliersQ.data?.data ?? []).filter((s) => s.is_active).map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }))} />
          </Field>
          <Field label="Sampling point">
            <Lookup q={pointsQ} noun="sampling points" to="/lims/sampling-points" value={f.sampling_point_id} onChange={(v) => set('sampling_point_id', v ?? null)} placeholder="Where the sample was drawn"
              options={(pointsQ.data?.data ?? []).filter((s) => s.is_active).map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }))} />
          </Field>
          <Field label="Source site"><Input value={f.source_site ?? ''} onChange={(e) => set('source_site', e.target.value)} placeholder="e.g. Baddi, Himachal Pradesh" /></Field>
        </Section>

        <Section {...section('storage')} icon={Warehouse} title="Storage and remarks">
          <Field label="Initial storage">
            <Lookup q={storageQ} noun="storage locations" to="/lims/storage" value={f.current_location_id} onChange={(v) => set('current_location_id', v ?? null)} placeholder="Choose a storage location"
              options={(storageQ.data?.data ?? []).filter((s) => s.is_active).map((s) => ({ value: s.id, label: `${s.code} — ${s.name}${s.temp_zone ? ` (${s.temp_zone})` : ''}` }))} />
          </Field>
          <Field label="Remarks" className="md:col-span-2"><Input.TextArea rows={3} maxLength={1000} value={f.remarks ?? ''} onChange={(e) => set('remarks', e.target.value)} /></Field>
        </Section>
      </div>
    </PageContainer>
  );
}

function Section({ id, open, onToggle, icon: Icon, title, note, children }: { id: SectionKey; open: boolean; onToggle: () => void; icon: LucideIcon; title: string; note?: string; children: ReactNode }) {
  return (
    <section id={`section-${id}`} className="scroll-mt-40 rounded-xl border border-gray-200 bg-white shadow-sm">
      <h2>
        <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={`fields-${id}`} className="flex w-full items-center gap-2 rounded-xl px-5 py-3.5 text-left hover:bg-gray-50">
          <Icon size={16} className="shrink-0 text-gray-500" />
          <span className="text-sm font-semibold text-gray-900">{title}</span>
          {!open && note && <span className="truncate text-xs text-gray-500">{note}</span>}
          <ChevronDown size={16} className={`ml-auto shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      <div id={`fields-${id}`} hidden={!open} className="border-t border-gray-100 p-5">
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2 xl:grid-cols-3">{children}</div>
      </div>
    </section>
  );
}

function Field({ label, required, hint, error, className, children }: { label: string; required?: boolean; hint?: string; error?: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      {/* A label around the control names it for screen readers without an id per field. */}
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium text-gray-700">{label}{required && <span className="ml-0.5 text-red-500">*</span>}</span>
        {children}
      </label>
      {error ? <p role="alert" className="mt-1 text-xs text-red-600">{error}</p> : hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

/** A dropdown over a master list that says why it is empty and where to add records. */
function Lookup({ q, noun, to, value, onChange, placeholder, options }: {
  q: { isLoading: boolean; isError: boolean }; noun: string; to: string; value: string | null | undefined; onChange: (v?: string) => void; placeholder: string;
  options: { value: string; label: string; disabled?: boolean }[];
}) {
  return (
    <Select value={value ?? undefined} onChange={onChange} allowClear showSearch optionFilterProp="label" className="w-full" loading={q.isLoading} placeholder={placeholder} options={options}
      notFoundContent={
        <div className="px-1 py-2 text-sm text-gray-500">
          {q.isLoading ? 'Loading…' : q.isError ? `The ${noun} could not be loaded.` : options.length ? 'No match.' : <>No {noun} yet. <Link to={to} target="_blank" className="text-blue-600 hover:underline">Add one</Link></>}
        </div>
      } />
  );
}
