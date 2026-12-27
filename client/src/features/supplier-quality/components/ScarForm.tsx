// Raise a supplier corrective action request. With `supplier` the supplier is fixed.
import { useState } from 'react';
import { Input, Modal, Select } from 'antd';
import { errorText, useCreateScar, useOptions, useSupplier, useSuppliers } from '../api';
import { Labelled, SCAR_SOURCE, SEVERITY, dateInput, options } from './shared';

const inDays = (n: number) => dateInput(new Date(Date.now() + n * 86_400_000).toISOString());

export default function ScarForm({ supplier, onClose, onCreated }: { supplier?: { id: string; name: string }; onClose: () => void; onCreated?: (id: string) => void }) {
  const create = useCreateScar();
  const { data: opts } = useOptions();
  const [supplierId, setSupplierId] = useState<string | undefined>(supplier?.id);
  const [search, setSearch] = useState('');
  const { data: suppliers, isFetching } = useSuppliers({ search: search || undefined, page_size: 50 });
  const { data: detail } = useSupplier(supplierId);
  const [v, setV] = useState({ source: 'REJECTION', source_ref: '', title: '', description: '', severity: 'MAJOR', due_date: inDays(30), material_id: undefined as string | undefined, site_id: undefined as string | undefined, owner_id: undefined as string | undefined, capa_ticket: '' });
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => setV((p) => ({ ...p, [k]: value }));
  const needSite = opts ? !opts.all_sites : false;
  const ready = !!supplierId && v.title.trim().length >= 3 && v.description.trim().length >= 10 && !!v.due_date && (!needSite || !!v.site_id);
  const refHint = { REJECTION: 'Lot or batch number', COMPLAINT: 'Complaint number', AUDIT_FINDING: 'Finding number', OTHER: 'Reference' }[v.source];
  return (
    <Modal open width={680} title="Raise a corrective action request" okText="Raise request" onCancel={onClose} okButtonProps={{ disabled: !ready, loading: create.isPending }} destroyOnHidden maskClosable={false}
      onOk={() => create.mutate({ supplier_id: supplierId, ...v, source_ref: v.source_ref.trim() || null, title: v.title.trim(), description: v.description.trim(), material_id: v.material_id ?? null, site_id: v.site_id ?? null, owner_id: v.owner_id ?? null, capa_ticket: v.capa_ticket.trim() || null },
        { onSuccess: (s) => { onClose(); onCreated?.(s.id); } })}>
      <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
        <Labelled label="Supplier" className="sm:col-span-2">
          {supplier ? <Input value={supplier.name} disabled />
            : <Select className="w-full" showSearch filterOption={false} onSearch={setSearch} loading={isFetching} placeholder="Search by name or code" value={supplierId}
                onChange={(x) => { setSupplierId(x); set('material_id', undefined); }} options={(suppliers?.data ?? []).map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))} />}
        </Labelled>
        <Labelled label="Raised from"><Select className="w-full" value={v.source} onChange={(x) => set('source', x)} options={options(SCAR_SOURCE)} /></Labelled>
        <Labelled label={`${refHint} (optional)`}><Input maxLength={120} value={v.source_ref} onChange={(e) => set('source_ref', e.target.value)} /></Labelled>
        <Labelled label="What went wrong, in one line" className="sm:col-span-2"><Input maxLength={200} value={v.title} onChange={(e) => set('title', e.target.value)} /></Labelled>
        <Labelled label="Description and what is asked of the supplier" className="sm:col-span-2"><Input.TextArea rows={3} maxLength={4000} value={v.description} onChange={(e) => set('description', e.target.value)} placeholder="At least 10 characters" /></Labelled>
        <Labelled label="Severity"><Select className="w-full" value={v.severity} onChange={(x) => set('severity', x)} options={options(SEVERITY)} /></Labelled>
        <Labelled label="Response due"><Input type="date" value={v.due_date} onChange={(e) => set('due_date', e.target.value)} /></Labelled>
        <Labelled label="Material (optional)">
          <Select className="w-full" allowClear disabled={!supplierId} showSearch optionFilterProp="label" placeholder="Any" value={v.material_id} onChange={(x) => set('material_id', x)}
            options={(detail?.materials ?? []).map((m) => ({ value: m.id, label: `${m.material_code} · ${m.material_name}` }))} />
        </Labelled>
        <Labelled label={needSite ? 'Site' : 'Site (optional)'}>
          <Select className="w-full" allowClear={!needSite} showSearch optionFilterProp="label" placeholder={needSite ? 'Choose a site' : 'All sites'} value={v.site_id} onChange={(x) => set('site_id', x)} options={(opts?.sites ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        </Labelled>
        <Labelled label="Owner" hint="Left empty, you are the owner.">
          <Select className="w-full" allowClear showSearch optionFilterProp="label" placeholder="Me" value={v.owner_id} onChange={(x) => set('owner_id', x)} options={(opts?.users ?? []).map((u) => ({ value: u.id, label: u.name }))} />
        </Labelled>
        <Labelled label="CAPA ticket number (optional)" hint="Links the request to an existing CAPA ticket."><Input maxLength={60} value={v.capa_ticket} onChange={(e) => set('capa_ticket', e.target.value)} /></Labelled>
        {create.error ? <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800 sm:col-span-2">{errorText(create.error)}</p> : null}
      </div>
    </Modal>
  );
}
