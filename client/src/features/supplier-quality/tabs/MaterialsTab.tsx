// Materials and services the supplier provides, and this supplier's lines on the
// approved supplier list (material × receiving site) with their status.
import { useState } from 'react';
import { Button, Dropdown, Table } from 'antd';
import { ChevronDown, Pencil, Plus } from 'lucide-react';
import { useOptions, useSaveChild, type AslEntry, type AslStatus, type SupplierDetail, type SupplierMaterial } from '../api';
import { AddListingModal, ASL_MOVES, AslTransitionModal, moveLabel } from '../components/AslModals';
import RecordForm, { type FieldDef } from '../components/RecordForm';
import { AslTag, Card, DueDate, Empty, MATERIAL_CATEGORY, Tag, fmtDate, options } from '../components/shared';

export default function MaterialsTab({ supplier: s, canEdit, canCreate, canApprove }: { supplier: SupplierDetail; canEdit: boolean; canCreate: boolean; canApprove: boolean }) {
  const save = useSaveChild(s.id, 'materials');
  const { data: opts } = useOptions();
  const [material, setMaterial] = useState<SupplierMaterial | 'new' | null>(null);
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<{ entry: AslEntry; to: AslStatus } | null>(null);
  const fields: FieldDef[] = [
    { name: 'material_code', label: 'Material code', required: true, max: 60 },
    { name: 'material_name', label: 'Material or service', required: true },
    { name: 'category', label: 'Category', type: 'select', options: options(MATERIAL_CATEGORY), required: true },
    { name: 'specification', label: 'Specification reference', max: 300 },
    { name: 'supplier_site_id', label: 'Made at', type: 'select', options: s.sites.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name })), placeholder: 'Supplier site' },
    { name: 'product_id', label: 'LIMS product', type: 'select', options: (opts?.products ?? []).map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })), hint: 'Link the material to its LIMS product so received lots can be counted for it.' },
    { name: 'is_active', label: 'Still supplied', type: 'switch' },
  ];
  const siteName = (id: string | null) => s.sites.find((x) => x.id === id)?.name;
  const addMaterial = canEdit ? <Button size="small" icon={<Plus size={13} />} onClick={() => setMaterial('new')}>Add material</Button> : null;
  const addListing = canCreate && s.materials.some((m) => m.is_active) ? <Button size="small" type="primary" icon={<Plus size={13} />} onClick={() => setAdding(true)}>Add listing</Button> : null;

  return (
    <div className="space-y-4">
      <Card title="Materials and services supplied" aside={addMaterial} flush>
        <Table<SupplierMaterial> size="small" rowKey="id" pagination={false} dataSource={s.materials} scroll={{ x: 760 }}
          locale={{ emptyText: <Empty title="No materials recorded" hint="Add each material or service this supplier provides. A material can then be listed for a receiving site." action={addMaterial} /> }}
          columns={[
            { title: 'Material', render: (_, r) => <div><span className="font-medium text-gray-900">{r.material_name}</span>{!r.is_active && <span className="ml-2"><Tag tone="neutral">No longer supplied</Tag></span>}<div className="text-[11.5px] text-gray-500">{r.material_code}</div></div> },
            { title: 'Category', width: 150, render: (_, r) => MATERIAL_CATEGORY[r.category] ?? r.category },
            { title: 'Specification', width: 170, render: (_, r) => r.specification ?? '—' },
            { title: 'Made at', width: 190, render: (_, r) => siteName(r.supplier_site_id) ?? '—' },
            { title: 'On the list', width: 110, render: (_, r) => { const n = s.approvals.filter((a) => a.material_id === r.id).length; return n ? `${n} site${n === 1 ? '' : 's'}` : <span className="text-gray-400">Not listed</span>; } },
            { title: '', width: 48, render: (_, r) => (canEdit ? <Button size="small" type="text" icon={<Pencil size={13} />} aria-label="Edit" onClick={() => setMaterial(r)} /> : null) },
          ]} />
      </Card>

      <Card title="Approval by material and receiving site" aside={addListing} flush>
        <Table<AslEntry> size="small" rowKey="id" pagination={false} dataSource={s.approvals} scroll={{ x: 980 }}
          locale={{ emptyText: <Empty title="Not on the approved supplier list" hint={s.materials.length ? 'List a material for a receiving site. The line starts as pending and is approved after qualification.' : 'Add a material first, then list it for a receiving site.'} action={addListing} /> }}
          columns={[
            { title: 'Material', render: (_, r) => <div><span className="font-medium text-gray-900">{r.material_name}</span><div className="text-[11.5px] text-gray-500">{r.material_code}</div></div> },
            { title: 'Receiving site', width: 140, render: (_, r) => r.site_name ?? 'All sites' },
            { title: 'Status', width: 120, render: (_, r) => <AslTag status={r.status} /> },
            { title: 'Effective', width: 110, render: (_, r) => fmtDate(r.effective_date) },
            { title: 'Conditions', ellipsis: true, render: (_, r) => r.conditions ? <span title={r.conditions}>{r.conditions}</span> : <span className="text-gray-400">—</span> },
            { title: 'Next requalification', width: 190, render: (_, r) => <DueDate date={r.next_requalification_at} state={r.requalification_state} /> },
            { title: 'Last decision', width: 190, render: (_, r) => r.last_decision_at ? <span title={r.last_decision_reason ?? undefined}>{fmtDate(r.last_decision_at)} · {r.last_decision_by}</span> : <span className="text-gray-400">—</span> },
            ...(canApprove ? [{
              title: '', width: 130, fixed: 'right' as const,
              render: (_: unknown, r: AslEntry) => (
                <Dropdown trigger={['click']} menu={{ items: ASL_MOVES[r.status].map((to) => ({ key: to, label: moveLabel(r.status, to), danger: to === 'SUSPENDED' || to === 'DISQUALIFIED' })), onClick: ({ key }) => setMoving({ entry: r, to: key as AslStatus }) }}>
                  <Button size="small">Change status <ChevronDown size={12} /></Button>
                </Dropdown>
              ),
            }] : []),
          ]} />
      </Card>

      {material && (
        <RecordForm title={material === 'new' ? 'Add a material or service' : `Edit ${material.material_name}`} fields={fields} busy={save.isPending} error={save.error} onClose={() => { save.reset(); setMaterial(null); }}
          initial={material === 'new' ? { category: 'OTHER', is_active: true } : { ...material }}
          onSubmit={(body) => save.mutate({ childId: material === 'new' ? undefined : material.id, body }, { onSuccess: () => setMaterial(null) })} />
      )}
      {adding && <AddListingModal supplierId={s.id} onClose={() => setAdding(false)} />}
      {moving && <AslTransitionModal entry={moving.entry} to={moving.to} onClose={() => setMoving(null)} />}
    </div>
  );
}
