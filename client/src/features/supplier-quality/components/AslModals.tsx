// The two dialogs of the approved supplier list: add a line (it starts pending)
// and change a line's status, which is always signed.
import { useState } from 'react';
import { Input, Modal, Select } from 'antd';
import { errorText, useAslTransition, useCreateAslEntry, useOptions, useSupplier, useSuppliers, type AslEntry, type AslStatus } from '../api';
import { ASL_STATUS, Labelled, SignModal, dateInput } from './shared';

/** Moves the server allows from each status (it checks again; this only decides which buttons to show). */
export const ASL_MOVES: Record<AslStatus, AslStatus[]> = {
  PENDING: ['APPROVED', 'CONDITIONAL', 'DISQUALIFIED'],
  APPROVED: ['APPROVED', 'CONDITIONAL', 'SUSPENDED', 'DISQUALIFIED'],
  CONDITIONAL: ['APPROVED', 'CONDITIONAL', 'SUSPENDED', 'DISQUALIFIED'],
  SUSPENDED: ['APPROVED', 'CONDITIONAL', 'DISQUALIFIED'],
  DISQUALIFIED: ['PENDING'],
};
export const moveLabel = (from: AslStatus, to: AslStatus) =>
  from === to ? 'Requalify (keep status, set new dates)' : ({ APPROVED: 'Approve', CONDITIONAL: 'Approve with conditions', SUSPENDED: 'Suspend', DISQUALIFIED: 'Disqualify', PENDING: 'Return to pending' } as const)[to];

export function AslTransitionModal({ entry, to, onClose }: { entry: AslEntry; to: AslStatus; onClose: () => void }) {
  const move = useAslTransition();
  const usable = to === 'APPROVED' || to === 'CONDITIONAL';
  const [effective, setEffective] = useState(dateInput(new Date().toISOString()));
  const [next, setNext] = useState('');
  const [conditions, setConditions] = useState(to === 'CONDITIONAL' ? entry.conditions ?? '' : '');
  return (
    <SignModal
      title={`${moveLabel(entry.status, to)}: ${entry.supplier_name}`} okText="Sign and save" danger={to === 'SUSPENDED' || to === 'DISQUALIFIED'}
      busy={move.isPending} error={move.error} ready={to !== 'CONDITIONAL' || conditions.trim().length > 0}
      intro={<>{entry.material_code} · {entry.material_name}, {entry.site_name ?? 'all sites'}. Status now: <b>{ASL_STATUS[entry.status]}</b>.</>}
      onClose={onClose}
      onSign={(sig) => move.mutate({ id: entry.id, body: { to, ...sig, ...(usable ? { effective_date: effective || null, next_requalification_at: next || null } : {}), ...(to === 'CONDITIONAL' ? { conditions: conditions.trim() } : {}) } }, { onSuccess: onClose })}
    >
      {usable && (
        <div className="grid grid-cols-2 gap-3">
          <Labelled label="Effective date"><Input type="date" value={effective} onChange={(e) => setEffective(e.target.value)} /></Labelled>
          <Labelled label="Next requalification" hint="Leave empty to use the period for the supplier’s risk class."><Input type="date" value={next} onChange={(e) => setNext(e.target.value)} /></Labelled>
        </div>
      )}
      {to === 'CONDITIONAL' && (
        <Labelled label="Conditions"><Input.TextArea rows={2} maxLength={2000} value={conditions} onChange={(e) => setConditions(e.target.value)} placeholder="For example: full testing of the first three lots" /></Labelled>
      )}
    </SignModal>
  );
}

/** Add a supplier × material × site line. With `supplierId` the supplier is fixed (supplier page). */
export function AddListingModal({ supplierId, onClose }: { supplierId?: string; onClose: () => void }) {
  const create = useCreateAslEntry();
  const [supplier, setSupplier] = useState<string | undefined>(supplierId);
  const [search, setSearch] = useState('');
  const [material, setMaterial] = useState<string>();
  const [site, setSite] = useState<string>();
  const { data: opts } = useOptions();
  const { data: suppliers, isFetching } = useSuppliers({ search: search || undefined, page_size: 50 });
  const { data: detail } = useSupplier(supplier);
  const materials = (detail?.materials ?? []).filter((m) => m.is_active);
  const needSite = !opts?.all_sites;
  return (
    <Modal open title="Add to the approved supplier list" okText="Add as pending" onCancel={onClose} destroyOnHidden maskClosable={false}
      okButtonProps={{ disabled: !supplier || !material || (needSite && !site), loading: create.isPending }}
      onOk={() => create.mutate({ supplier_id: supplier, material_id: material, site_id: site ?? null }, { onSuccess: onClose })}>
      <div className="space-y-3 pt-1">
        <p className="text-sm text-gray-700">The line starts as pending. Approving it is a separate, signed step that needs a decided qualification.</p>
        {!supplierId && (
          <Labelled label="Supplier">
            <Select className="w-full" showSearch filterOption={false} onSearch={setSearch} loading={isFetching} value={supplier} placeholder="Search by name or code"
              onChange={(v) => { setSupplier(v); setMaterial(undefined); }} options={(suppliers?.data ?? []).map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))} />
          </Labelled>
        )}
        <Labelled label="Material or service" hint={supplier && detail && materials.length === 0 ? 'This supplier has no materials yet. Add one on the supplier page, under Materials and approval.' : undefined}>
          <Select className="w-full" disabled={!supplier} value={material} onChange={setMaterial} placeholder="Choose a material" showSearch optionFilterProp="label"
            options={materials.map((m) => ({ value: m.id, label: `${m.material_code} · ${m.material_name}` }))} />
        </Labelled>
        <Labelled label="Receiving site" hint={needSite ? undefined : 'Leave empty to list the supplier for every site.'}>
          <Select className="w-full" allowClear={!needSite} value={site} onChange={setSite} placeholder={needSite ? 'Choose a site' : 'All sites'} showSearch optionFilterProp="label"
            options={(opts?.sites ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        </Labelled>
        {create.error ? <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">{errorText(create.error)}</p> : null}
      </div>
    </Modal>
  );
}
