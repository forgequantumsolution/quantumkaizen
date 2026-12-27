// Certificates and documents with their expiry, and the quality agreement by version.
import { useState } from 'react';
import { Button, Table } from 'antd';
import { Pencil, Plus } from 'lucide-react';
import { useConfig, useSaveChild, type Agreement, type Certificate, type SupplierDetail } from '../api';
import RecordForm, { type FieldDef } from '../components/RecordForm';
import { AGREEMENT_STATUS, CERT_TYPE, Card, CertTag, DueDate, Empty, Tag, dateInput, dueWords, fmtDate, options } from '../components/shared';

const AGREEMENT_FIELDS: FieldDef[] = [
  { name: 'title', label: 'Title', required: true, wide: true },
  { name: 'agreement_no', label: 'Agreement number', max: 60 },
  { name: 'version', label: 'Version', required: true, max: 30 },
  { name: 'status', label: 'Status', type: 'select', options: options(AGREEMENT_STATUS), required: true, hint: 'Making a version effective marks the previous effective version as superseded.' },
  { name: 'effective_date', label: 'Effective date', type: 'date' },
  { name: 'review_due_date', label: 'Review due', type: 'date' },
  { name: 'document_ref', label: 'Document reference', max: 300, hint: 'Controlled document number, or where the signed copy is kept.' },
  { name: 'notes', label: 'Notes', type: 'textarea' },
];

export default function CertificatesTab({ supplier: s, canEdit }: { supplier: SupplierDetail; canEdit: boolean }) {
  const saveCert = useSaveChild(s.id, 'certificates');
  const saveAgreement = useSaveChild(s.id, 'agreements');
  const { data: config } = useConfig();
  const [cert, setCert] = useState<Certificate | 'new' | null>(null);
  const [agreement, setAgreement] = useState<Agreement | 'new' | null>(null);
  const certFields: FieldDef[] = [
    { name: 'cert_type', label: 'Kind of document', type: 'select', options: options(CERT_TYPE), required: true },
    { name: 'certificate_no', label: 'Certificate or licence number', max: 120 },
    { name: 'title', label: 'Title', wide: true },
    { name: 'issued_by', label: 'Issued by' },
    { name: 'supplier_site_id', label: 'Supplier site', type: 'select', options: s.sites.filter((x) => x.is_active).map((x) => ({ value: x.id, label: x.name })), placeholder: 'Whole supplier' },
    { name: 'issue_date', label: 'Issue date', type: 'date' },
    { name: 'expiry_date', label: 'Expiry date', type: 'date', hint: 'Leave empty for a document that does not expire.' },
    { name: 'document_ref', label: 'Document reference', max: 300, hint: 'Controlled document number, or where the copy is kept.' },
    { name: 'notes', label: 'Notes', type: 'textarea' },
    { name: 'is_active', label: 'Current', type: 'switch', hint: 'Switch off when the certificate is withdrawn or replaced. It stays in the history.' },
    { name: 'withdrawn_reason', label: 'Why it is no longer current', required: true, wide: true, max: 500, when: (v) => v.is_active === false },
  ];
  const notice = config ? [...config.cert_notice_days].sort((a, b) => b - a).join(', ') : '60, 30, 7';
  const addCert = canEdit ? <Button size="small" icon={<Plus size={13} />} onClick={() => setCert('new')}>Add certificate</Button> : null;
  const addAgreement = canEdit ? <Button size="small" icon={<Plus size={13} />} onClick={() => setAgreement('new')}>Add agreement version</Button> : null;
  const editButton = (onClick: () => void) => (canEdit ? <Button size="small" type="text" icon={<Pencil size={13} />} aria-label="Edit" onClick={onClick} /> : null);

  return (
    <div className="space-y-4">
      <Card title="Certificates and documents" aside={addCert} flush>
        <Table<Certificate> size="small" rowKey="id" pagination={false} dataSource={s.certificates} scroll={{ x: 980 }}
          locale={{ emptyText: <Empty title="No certificates recorded" hint={`Add the GMP certificate, ISO certificate, licence or TSE/BSE statement with its expiry date. The supplier’s owner is notified ${notice} days before it expires.`} action={addCert} /> }}
          columns={[
            { title: 'Document', render: (_, r) => <div><span className="font-medium text-gray-900">{CERT_TYPE[r.cert_type] ?? r.cert_type}</span><div className="text-[11.5px] text-gray-500">{[r.certificate_no, r.title].filter(Boolean).join(' · ') || '—'}</div></div> },
            { title: 'Issued by', width: 180, render: (_, r) => r.issued_by ?? '—' },
            { title: 'Issued', width: 110, render: (_, r) => fmtDate(r.issue_date) },
            { title: 'Expires', width: 110, render: (_, r) => fmtDate(r.expiry_date) },
            { title: 'State', width: 190, render: (_, r) => <span className="inline-flex items-center gap-1.5"><CertTag state={r.state} />{r.is_active && r.days_left !== null && r.state !== 'VALID' && <span className="text-[11.5px] text-gray-600">{dueWords(r.days_left)}</span>}</span> },
            { title: 'Reference', width: 190, ellipsis: true, render: (_, r) => r.is_active ? r.document_ref ?? '—' : <span title={r.withdrawn_reason ?? undefined}>{r.withdrawn_reason ?? '—'}</span> },
            { title: 'Last notice', width: 150, render: (_, r) => r.last_notice_at ? `${r.last_notice_days === 0 ? 'Expired' : `${r.last_notice_days} days`} · ${fmtDate(r.last_notice_at)}` : <span className="text-gray-400">None sent</span> },
            { title: '', width: 48, render: (_, r) => editButton(() => setCert(r)) },
          ]} />
        <p className="border-t border-gray-100 px-4 py-2 text-[12px] text-gray-500">Expiry notices go to the supplier’s owner in quality {notice} days before expiry and once on expiry.</p>
      </Card>

      <Card title="Quality agreement" aside={addAgreement} flush>
        <Table<Agreement> size="small" rowKey="id" pagination={false} dataSource={s.agreements} scroll={{ x: 860 }}
          locale={{ emptyText: <Empty title="No quality agreement recorded" hint="Record each version with its effective date and the date its review is due." action={addAgreement} /> }}
          columns={[
            { title: 'Agreement', render: (_, r) => <div><span className="font-medium text-gray-900">{r.title}</span><div className="text-[11.5px] text-gray-500">{[r.agreement_no, `version ${r.version}`].filter(Boolean).join(' · ')}</div></div> },
            { title: 'Status', width: 120, render: (_, r) => <Tag tone={r.status === 'EFFECTIVE' ? 'good' : r.status === 'DRAFT' ? 'info' : 'neutral'}>{AGREEMENT_STATUS[r.status] ?? r.status}</Tag> },
            { title: 'Effective', width: 110, render: (_, r) => fmtDate(r.effective_date) },
            { title: 'Review due', width: 190, render: (_, r) => <DueDate date={r.review_due_date} state={r.review_state} /> },
            { title: 'Reference', width: 200, ellipsis: true, render: (_, r) => r.document_ref ?? '—' },
            { title: '', width: 48, render: (_, r) => editButton(() => setAgreement(r)) },
          ]} />
      </Card>

      {cert && (
        <RecordForm title={cert === 'new' ? 'Add a certificate or document' : `Edit ${CERT_TYPE[cert.cert_type] ?? 'certificate'}`} fields={certFields} busy={saveCert.isPending} error={saveCert.error}
          onClose={() => { saveCert.reset(); setCert(null); }}
          initial={cert === 'new' ? { is_active: true } : { ...cert, issue_date: dateInput(cert.issue_date), expiry_date: dateInput(cert.expiry_date), state: undefined, days_left: undefined, last_notice_days: undefined }}
          onSubmit={(body) => saveCert.mutate({ childId: cert === 'new' ? undefined : cert.id, body }, { onSuccess: () => setCert(null) })} />
      )}
      {agreement && (
        <RecordForm title={agreement === 'new' ? 'Add a quality agreement version' : `Edit ${agreement.title}`} fields={AGREEMENT_FIELDS} busy={saveAgreement.isPending} error={saveAgreement.error}
          onClose={() => { saveAgreement.reset(); setAgreement(null); }}
          initial={agreement === 'new' ? { status: 'DRAFT', title: `Quality agreement with ${s.name}` } : { ...agreement, effective_date: dateInput(agreement.effective_date), review_due_date: dateInput(agreement.review_due_date) }}
          onSubmit={(body) => saveAgreement.mutate({ childId: agreement === 'new' ? undefined : agreement.id, body }, { onSuccess: () => setAgreement(null) })} />
      )}
    </div>
  );
}
