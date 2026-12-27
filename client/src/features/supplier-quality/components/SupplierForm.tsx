// Add a supplier, or edit a supplier's base details and profile. The base
// record (name, contact, country) is the same one the LIMS supplier master uses.
import { useState } from 'react';
import { Input, Modal, Select } from 'antd';
import { errorText, useCreateSupplier, useOptions, useUpdateProfile, type SupplierDetail } from '../api';
import { Labelled, RISK_CLASS, SUPPLIER_TYPE, options } from './shared';

interface Values {
  name: string; contact_name: string; email: string; country: string; supplier_type: string; risk_class?: string; risk_reasoning: string;
  regulatory_notes: string; website: string; phone: string; owner_id?: string;
}
const from = (s?: SupplierDetail): Values => ({
  name: s?.name ?? '', contact_name: s?.contact_name ?? '', email: s?.email ?? '', country: s?.country ?? '',
  supplier_type: s?.profile.supplier_type ?? 'OTHER', risk_class: s?.profile.risk_class ?? undefined, risk_reasoning: s?.profile.risk_reasoning ?? '',
  regulatory_notes: s?.profile.regulatory_notes ?? '', website: s?.profile.website ?? '', phone: s?.profile.phone ?? '', owner_id: s?.profile.owner_id ?? undefined,
});

export default function SupplierForm({ supplier, onClose, onSaved }: { supplier?: SupplierDetail; onClose: () => void; onSaved?: (id: string) => void }) {
  const [v, setV] = useState<Values>(() => from(supplier));
  const set = <K extends keyof Values>(k: K, value: Values[K]) => setV((p) => ({ ...p, [k]: value }));
  const create = useCreateSupplier();
  const update = useUpdateProfile(supplier?.id ?? '');
  const { data: opts } = useOptions();
  const busy = create.isPending || update.isPending;
  const error = create.error ?? update.error;
  const needReason = !!v.risk_class && !v.risk_reasoning.trim();
  const ready = v.name.trim().length > 0 && !needReason;
  const body = {
    name: v.name.trim(), contact_name: v.contact_name.trim() || null, email: v.email.trim() || null, country: v.country.trim() || null,
    supplier_type: v.supplier_type, risk_class: v.risk_class ?? null, risk_reasoning: v.risk_reasoning.trim() || null, regulatory_notes: v.regulatory_notes.trim() || null,
    website: v.website.trim() || null, phone: v.phone.trim() || null, owner_id: v.owner_id ?? null,
  };
  const submit = () => (supplier
    ? update.mutate(body, { onSuccess: onClose })
    : create.mutate(body, { onSuccess: (s) => { onClose(); onSaved?.(s.id); } }));

  return (
    <Modal open width={680} title={supplier ? `Edit ${supplier.name}` : 'Add a supplier'} okText={supplier ? 'Save' : 'Add supplier'} onCancel={onClose} onOk={submit} okButtonProps={{ disabled: !ready, loading: busy }} destroyOnHidden maskClosable={false}>
      <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
        <Labelled label="Supplier name" className="sm:col-span-2"><Input value={v.name} maxLength={200} onChange={(e) => set('name', e.target.value)} /></Labelled>
        <Labelled label="Type"><Select className="w-full" value={v.supplier_type} onChange={(x) => set('supplier_type', x)} options={options(SUPPLIER_TYPE)} /></Labelled>
        <Labelled label="Country"><Input value={v.country} maxLength={100} onChange={(e) => set('country', e.target.value)} /></Labelled>
        <Labelled label="Main contact"><Input value={v.contact_name} maxLength={150} onChange={(e) => set('contact_name', e.target.value)} /></Labelled>
        <Labelled label="Email"><Input type="email" value={v.email} maxLength={200} onChange={(e) => set('email', e.target.value)} /></Labelled>
        <Labelled label="Phone"><Input value={v.phone} maxLength={60} onChange={(e) => set('phone', e.target.value)} /></Labelled>
        <Labelled label="Website"><Input value={v.website} maxLength={300} onChange={(e) => set('website', e.target.value)} /></Labelled>
        <Labelled label="Risk class" hint="Decides which qualification steps are required and how often the supplier is requalified.">
          <Select className="w-full" allowClear placeholder="Not classified yet" value={v.risk_class} onChange={(x) => set('risk_class', x)} options={options(RISK_CLASS, ['NONE'])} />
        </Labelled>
        <Labelled label="Owner in quality" hint="Receives the certificate expiry notices.">
          <Select className="w-full" allowClear showSearch optionFilterProp="label" placeholder="Nobody yet" value={v.owner_id} onChange={(x) => set('owner_id', x)} options={(opts?.users ?? []).map((u) => ({ value: u.id, label: u.name }))} />
        </Labelled>
        <Labelled label="Reasoning for the risk class" className="sm:col-span-2" hint={needReason ? 'Required when a risk class is chosen.' : undefined}>
          <Input.TextArea rows={2} maxLength={2000} status={needReason ? 'error' : undefined} value={v.risk_reasoning} onChange={(e) => set('risk_reasoning', e.target.value)} placeholder="For example: sole source of the active ingredient" />
        </Labelled>
        <Labelled label="Regulatory status notes" className="sm:col-span-2">
          <Input.TextArea rows={2} maxLength={4000} value={v.regulatory_notes} onChange={(e) => set('regulatory_notes', e.target.value)} placeholder="Inspections, warning letters, import alerts, registrations" />
        </Labelled>
        {error ? <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800 sm:col-span-2">{errorText(error)}</p> : null}
      </div>
    </Modal>
  );
}
