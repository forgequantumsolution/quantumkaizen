// Profile: who the supplier is, its risk class with the reasoning, regulatory
// notes, its own sites and addresses, and the people to contact.
import { useState } from 'react';
import { Button, Table } from 'antd';
import { Pencil, Plus } from 'lucide-react';
import { useSaveChild, type SupplierContact, type SupplierDetail, type SupplierSite } from '../api';
import RecordForm, { type FieldDef } from '../components/RecordForm';
import { Card, Empty, Field, RiskTag, SITE_TYPE, SUPPLIER_TYPE, Tag, fmtDate, options } from '../components/shared';

const SITE_FIELDS: FieldDef[] = [
  { name: 'name', label: 'Site name', required: true },
  { name: 'site_type', label: 'Kind of site', type: 'select', options: options(SITE_TYPE), required: true },
  { name: 'address_line', label: 'Address', wide: true, max: 500 },
  { name: 'city', label: 'City' }, { name: 'state', label: 'State or region' }, { name: 'country', label: 'Country' }, { name: 'postal_code', label: 'Postal code', max: 30 },
  { name: 'licence_no', label: 'Licence number', hint: 'Manufacturing or wholesale licence of this site.' },
  { name: 'is_active', label: 'In use', type: 'switch', hint: 'Switch off when the site is no longer used. It stays in the history.' },
];
const CONTACT_FIELDS: FieldDef[] = [
  { name: 'name', label: 'Name', required: true, max: 150 }, { name: 'role', label: 'Role', max: 150 },
  { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone', max: 60 },
  { name: 'is_primary', label: 'Main contact', type: 'switch' }, { name: 'is_active', label: 'Current', type: 'switch', hint: 'Switch off when the person has left.' },
];

export default function ProfileTab({ supplier: s, canEdit }: { supplier: SupplierDetail; canEdit: boolean }) {
  const saveSite = useSaveChild(s.id, 'sites');
  const saveContact = useSaveChild(s.id, 'contacts');
  const [site, setSite] = useState<SupplierSite | 'new' | null>(null);
  const [contact, setContact] = useState<SupplierContact | 'new' | null>(null);
  const p = s.profile;
  const edit = (onClick: () => void) => (canEdit ? <Button size="small" type="text" icon={<Pencil size={13} />} aria-label="Edit" onClick={onClick} /> : null);
  const add = (label: string, onClick: () => void) => (canEdit ? <Button size="small" icon={<Plus size={13} />} onClick={onClick}>{label}</Button> : null);

  return (
    <div className="space-y-4">
      <Card title="Supplier">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Type">{p.supplier_type ? SUPPLIER_TYPE[p.supplier_type] ?? p.supplier_type : null}</Field>
          <Field label="Country">{s.country}</Field>
          <Field label="Main contact">{s.contact_name}</Field>
          <Field label="Email">{s.email}</Field>
          <Field label="Phone">{p.phone}</Field>
          <Field label="Website">{p.website}</Field>
          <Field label="Owner in quality">{p.owner_name}</Field>
          <Field label="Last qualified">{p.last_qualified_at ? fmtDate(p.last_qualified_at) : null}</Field>
          <Field label="Risk class"><RiskTag risk={p.risk_class} /></Field>
          <Field label="Reasoning for the risk class" wide>{p.risk_reasoning}</Field>
          {s.risk_tier && <Field label="Risk tier from the risk register">{s.risk_tier}</Field>}
          <Field label="Regulatory status notes" wide>{p.regulatory_notes}</Field>
        </dl>
        {!p.risk_class && <p className="mt-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">This supplier has no risk class yet. A qualification cannot be started and nothing can be approved until it has one.{canEdit ? ' Use Edit above to set it.' : ''}</p>}
      </Card>

      <Card title="Sites and addresses" aside={add('Add site', () => setSite('new'))} flush>
        <Table<SupplierSite> size="small" rowKey="id" pagination={false} dataSource={s.sites} scroll={{ x: 760 }}
          locale={{ emptyText: <Empty title="No sites recorded" hint="Add the manufacturing site and any warehouse the material ships from." action={add('Add the first site', () => setSite('new'))} /> }}
          columns={[
            { title: 'Site', render: (_, r) => <div><span className="font-medium text-gray-900">{r.name}</span>{!r.is_active && <span className="ml-2"><Tag tone="neutral">No longer used</Tag></span>}<div className="text-[11.5px] text-gray-500">{SITE_TYPE[r.site_type] ?? r.site_type}</div></div> },
            { title: 'Address', render: (_, r) => [r.address_line, r.city, r.state, r.postal_code, r.country].filter(Boolean).join(', ') || '—' },
            { title: 'Licence number', width: 170, render: (_, r) => r.licence_no ?? '—' },
            { title: '', width: 48, render: (_, r) => edit(() => setSite(r)) },
          ]} />
      </Card>

      <Card title="Contacts" aside={add('Add contact', () => setContact('new'))} flush>
        <Table<SupplierContact> size="small" rowKey="id" pagination={false} dataSource={s.contacts} scroll={{ x: 700 }}
          locale={{ emptyText: <Empty title="No contacts recorded" hint="Add the supplier’s quality contact, so corrective action requests have someone to go to." action={add('Add the first contact', () => setContact('new'))} /> }}
          columns={[
            { title: 'Name', render: (_, r) => <span><span className="font-medium text-gray-900">{r.name}</span>{r.is_primary && <span className="ml-2"><Tag tone="info">Main contact</Tag></span>}{!r.is_active && <span className="ml-2"><Tag tone="neutral">Left</Tag></span>}</span> },
            { title: 'Role', render: (_, r) => r.role ?? '—' },
            { title: 'Email', render: (_, r) => r.email ?? '—' },
            { title: 'Phone', width: 150, render: (_, r) => r.phone ?? '—' },
            { title: '', width: 48, render: (_, r) => edit(() => setContact(r)) },
          ]} />
      </Card>

      {site && (
        <RecordForm title={site === 'new' ? 'Add a site' : `Edit ${site.name}`} fields={SITE_FIELDS} busy={saveSite.isPending} error={saveSite.error} onClose={() => { saveSite.reset(); setSite(null); }}
          initial={site === 'new' ? { site_type: 'MANUFACTURING', is_active: true } : { ...site }}
          onSubmit={(body) => saveSite.mutate({ childId: site === 'new' ? undefined : site.id, body }, { onSuccess: () => setSite(null) })} />
      )}
      {contact && (
        <RecordForm title={contact === 'new' ? 'Add a contact' : `Edit ${contact.name}`} fields={CONTACT_FIELDS} busy={saveContact.isPending} error={saveContact.error} onClose={() => { saveContact.reset(); setContact(null); }}
          initial={contact === 'new' ? { is_primary: s.contacts.length === 0, is_active: true } : { ...contact }}
          onSubmit={(body) => saveContact.mutate({ childId: contact === 'new' ? undefined : contact.id, body }, { onSuccess: () => setContact(null) })} />
      )}
    </div>
  );
}
