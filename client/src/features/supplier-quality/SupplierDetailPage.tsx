// One supplier: a header with its status and what needs attention, then tabs
// for the profile, materials and approval, qualification, certificates,
// audits, corrective actions, scorecard and history. The open tab is kept in
// the address so a link can point at it.
import { useState } from 'react';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Tabs } from 'antd';
import { ArrowLeft, Pencil, Wrench } from 'lucide-react';
import { useHasPermission } from '@/stores/authStore';
import { useSupplier } from './api';
import ScarForm from './components/ScarForm';
import SupplierForm from './components/SupplierForm';
import { AslTag, Loading, LoadError, RiskTag, SUPPLIER_TYPE, Tag } from './components/shared';
import AuditsTab from './tabs/AuditsTab';
import CertificatesTab from './tabs/CertificatesTab';
import HistoryTab from './tabs/HistoryTab';
import MaterialsTab from './tabs/MaterialsTab';
import ProfileTab from './tabs/ProfileTab';
import QualificationTab from './tabs/QualificationTab';
import ScarsTab from './tabs/ScarsTab';
import ScorecardTab from './tabs/ScorecardTab';

const TAB_KEYS = ['profile', 'materials', 'qualification', 'certificates', 'audits', 'scars', 'scorecard', 'history'] as const;

export default function SupplierDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TAB_KEYS.find((k) => k === params.get('tab')) ?? 'profile';
  const { data: s, isLoading, error, refetch } = useSupplier(id);
  const canEdit = useHasPermission('supplier_quality.update');
  const canCreate = useHasPermission('supplier_quality.create');
  const canApprove = useHasPermission('supplier_quality.approve');
  const canScar = useHasPermission('supplier_quality.scar');
  const [editing, setEditing] = useState(false);
  const [raising, setRaising] = useState(false);

  if (isLoading) return <Loading />;
  if (error || !s) return <LoadError error={error} onRetry={() => refetch()} what="This supplier" />;
  const sum = s.summary;
  const openQual = s.qualifications.find((q) => q.status === 'IN_PROGRESS');

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <div className="min-w-0">
            <Link to="/supplier-quality/suppliers" className="inline-flex items-center gap-1 text-[12px] text-gray-500 hover:text-gray-800"><ArrowLeft size={12} /> Suppliers</Link>
            <h2 className="mt-0.5 flex flex-wrap items-center gap-2 text-[17px] font-semibold text-gray-900">
              {s.name} <span className="text-[13px] font-normal text-gray-500">{s.code}</span>
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <AslTag status={s.status} />
              <RiskTag risk={s.profile.risk_class} />
              {s.profile.supplier_type && <Tag tone="neutral">{SUPPLIER_TYPE[s.profile.supplier_type] ?? s.profile.supplier_type}</Tag>}
              {!s.is_active && <Tag tone="neutral">Inactive in the supplier master</Tag>}
              {sum.certificate_flag === 'EXPIRED' && <Tag tone="bad">Certificate expired</Tag>}
              {sum.certificate_flag === 'EXPIRING' && <Tag tone="warn">Certificate expiring</Tag>}
              {sum.requalification_overdue > 0 && <Tag tone="bad">Requalification overdue</Tag>}
              {sum.requalification_overdue === 0 && sum.requalification_due > 0 && <Tag tone="warn">Requalification due soon</Tag>}
              {sum.scars_overdue > 0 ? <Tag tone="bad">{sum.scars_overdue} corrective action{sum.scars_overdue === 1 ? '' : 's'} overdue</Tag> : sum.scars_open > 0 ? <Tag tone="warn">{sum.scars_open} corrective action{sum.scars_open === 1 ? '' : 's'} open</Tag> : null}
              {openQual && <Tag tone="info">{openQual.qual_no} in progress</Tag>}
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {canScar && <Button size="small" icon={<Wrench size={13} />} onClick={() => setRaising(true)}>Raise corrective action</Button>}
            {canEdit && <Button size="small" icon={<Pencil size={13} />} onClick={() => setEditing(true)}>Edit</Button>}
          </div>
        </div>
      </div>

      <Tabs activeKey={tab} destroyOnHidden onChange={(k) => { const next = new URLSearchParams(params); if (k === 'profile') next.delete('tab'); else next.set('tab', k); setParams(next, { replace: true }); }}
        items={[
          { key: 'profile', label: 'Profile', children: <ProfileTab supplier={s} canEdit={canEdit} /> },
          { key: 'materials', label: `Materials and approval (${s.approvals.length})`, children: <MaterialsTab supplier={s} canEdit={canEdit} canCreate={canCreate} canApprove={canApprove} /> },
          { key: 'qualification', label: 'Qualification', children: <QualificationTab supplier={s} canEdit={canEdit} canCreate={canCreate} canApprove={canApprove} /> },
          { key: 'certificates', label: `Certificates (${s.certificates.filter((c) => c.is_active).length})`, children: <CertificatesTab supplier={s} canEdit={canEdit} /> },
          { key: 'audits', label: 'Audits', children: <AuditsTab supplier={s} canEdit={canEdit} /> },
          { key: 'scars', label: `Corrective actions (${sum.scars_open})`, children: <ScarsTab supplier={s} canRaise={canScar} /> },
          { key: 'connected', label: 'Connected records', children: <ConnectedRecords type="Supplier" id={s.id} /> },
          { key: 'scorecard', label: 'Scorecard', children: <ScorecardTab supplier={s} canEdit={canEdit} /> },
          { key: 'history', label: 'History', children: <HistoryTab supplierId={s.id} /> },
        ]} />

      {editing && <SupplierForm supplier={s} onClose={() => setEditing(false)} />}
      {raising && <ScarForm supplier={{ id: s.id, name: s.name }} onClose={() => setRaising(false)} onCreated={(scarId) => navigate(`/supplier-quality/scars/${scarId}`)} />}
    </div>
  );
}
