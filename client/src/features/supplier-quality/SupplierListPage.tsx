// Suppliers: one row per supplier with its type, risk class, best status on the
// approved supplier list, next requalification, certificate flag, open
// corrective actions and latest score. Status tabs, filters and CSV export.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Input, Select, Switch, Table, Tabs } from 'antd';
import { Download, Plus, Search } from 'lucide-react';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { exportToCSV } from '@/lib/export';
import { useHasPermission } from '@/stores/authStore';
import { useSuppliers, type SupplierRow } from './api';
import SupplierForm from './components/SupplierForm';
import { ASL_STATUS, AslTag, Card, DueDate, Empty, LoadError, RISK_CLASS, RiskTag, SUPPLIER_TYPE, ScoreTag, Tag, options } from './components/shared';
import { useRememberedParams, useSearchText } from '@/store/useRememberedParams';
import FilterBar, { FilterField } from '@/components/shared/FilterBar';

const TABS = ['APPROVED', 'CONDITIONAL', 'PENDING', 'SUSPENDED', 'DISQUALIFIED', 'NOT_LISTED'];
const PAGE = 50;

export default function SupplierListPage() {
  const navigate = useNavigate();
  const [params, setParams] = useRememberedParams('suppliers.list');
  const status = TABS.find((s) => s === params.get('status'));
  const type = params.get('type') ?? undefined;
  const risk = params.get('risk') ?? undefined;
  const attention = params.get('attention') === '1';
  const search = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const set = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };
  const [text, setText] = useSearchText(search, (q) => set({ q }));
  const canCreate = useHasPermission('supplier_quality.create');
  const [adding, setAdding] = useState(false);
  const { data, isLoading, isFetching, error, refetch } = useSuppliers({ status, supplier_type: type, risk_class: risk, attention: attention ? 'true' : undefined, search: search || undefined, page, page_size: PAGE });

  if (error) return <LoadError error={error} onRetry={() => refetch()} what="The supplier list" />;
  const count = (k: string) => data?.by_status.find((s) => s.key === k)?.count ?? 0;
  const all = data?.by_status.reduce((a, s) => a + s.count, 0) ?? 0;
  const filtered = !!(status || type || risk || attention || search);
  const rows = data?.data ?? [];

  const exportCsv = () => exportToCSV('suppliers',
    ['Code', 'Supplier', 'Country', 'Type', 'Risk class', 'Status', 'Listings', 'Next requalification', 'Certificates', 'Open corrective actions', 'Overdue corrective actions', 'Score', 'Grade', 'Score period', 'Owner'],
    rows.map((r) => [r.code, r.name, r.country, r.supplier_type ? SUPPLIER_TYPE[r.supplier_type] : '', r.risk_class ? RISK_CLASS[r.risk_class] : '', ASL_STATUS[r.status], r.listings, r.next_requalification_at?.slice(0, 10),
      r.certificate_flag === 'EXPIRED' ? 'Expired' : r.certificate_flag === 'EXPIRING' ? 'Expiring' : '', r.scars_open, r.scars_overdue, r.score, r.grade, r.score_period, r.owner_name]));

  return (
    <div className="space-y-3">
      <HeaderActions>
        <FilterBar
          inline search={text} onSearchChange={setText} searchPlaceholder="Name, code or country" title="Filter suppliers"
          activeCount={[type, risk, attention].filter(Boolean).length}
          onClear={() => set({ type: undefined, risk: undefined, attention: undefined })}
        >
          <FilterField label="Supplier type"><Select aria-label="Supplier type" allowClear placeholder="All types" className="w-full" value={type} onChange={(v) => set({ type: v })} options={options(SUPPLIER_TYPE)} /></FilterField>
          <FilterField label="Risk class"><Select aria-label="Risk class" allowClear placeholder="All risk classes" className="w-full" value={risk} onChange={(v) => set({ risk: v })} options={options(RISK_CLASS)} /></FilterField>
          <label className="flex items-center gap-2 text-[13px] text-gray-700"><Switch size="small" checked={attention} onChange={(v) => set({ attention: v ? '1' : undefined })} /> Needs attention{data ? ` (${data.needs_attention})` : ''}</label>
        </FilterBar>
        <Button size="small" icon={<Download size={13} />} disabled={!rows.length} onClick={exportCsv} title="Export the rows shown">Export</Button>
        {canCreate && <Button size="small" type="primary" icon={<Plus size={13} />} onClick={() => setAdding(true)}>Add supplier</Button>}
      </HeaderActions>

      <Card flush>
        <Tabs size="small" className="px-4" activeKey={status ?? 'ALL'} onChange={(k) => set({ status: k === 'ALL' ? undefined : k })}
          items={[{ key: 'ALL', label: `All (${all})` }, ...TABS.map((s) => ({ key: s, label: `${ASL_STATUS[s]} (${count(s)})` }))]} />
        <Table<SupplierRow>
          size="small" rowKey="id" loading={isLoading || isFetching} dataSource={rows} scroll={{ x: 1180 }}
          pagination={{ current: page, pageSize: PAGE, total: data?.total ?? 0, showSizeChanger: false, onChange: (p) => set({ page: p > 1 ? String(p) : undefined }), showTotal: (t) => `${t} suppliers` }}
          locale={{ emptyText: <Empty title={filtered ? 'No supplier matches these filters' : 'No suppliers yet'} hint={filtered ? 'Clear a filter to see more.' : 'Add a supplier, give it a risk class and start its qualification.'}
            action={!filtered && canCreate ? <Button type="primary" size="small" onClick={() => setAdding(true)}>Add the first supplier</Button> : undefined} /> }}
          columns={[
            { title: 'Supplier', width: 260, render: (_, r) => <div><Link className="font-medium text-blue-700 hover:underline" to={`/supplier-quality/suppliers/${r.id}`}>{r.name}</Link><div className="text-[11.5px] text-gray-500">{r.code}{r.country ? ` · ${r.country}` : ''}{r.is_active ? '' : ' · inactive'}</div></div> },
            { title: 'Type', width: 160, render: (_, r) => (r.supplier_type ? SUPPLIER_TYPE[r.supplier_type] ?? r.supplier_type : <span className="text-gray-400">—</span>) },
            { title: 'Risk class', width: 110, render: (_, r) => <RiskTag risk={r.risk_class} /> },
            { title: 'Status', width: 150, render: (_, r) => <div className="flex flex-wrap items-center gap-1"><AslTag status={r.status} />{r.listings_suspended > 0 && r.status !== 'SUSPENDED' && <Tag tone="bad">{r.listings_suspended} suspended</Tag>}</div> },
            { title: 'Next requalification', width: 190, render: (_, r) => <DueDate date={r.next_requalification_at} state={r.requalification_state} /> },
            { title: 'Certificates', width: 110, render: (_, r) => r.certificate_flag === 'EXPIRED' ? <Tag tone="bad">Expired</Tag> : r.certificate_flag === 'EXPIRING' ? <Tag tone="warn">Expiring</Tag> : <span className="text-gray-400">—</span> },
            { title: 'Corrective actions', width: 150, render: (_, r) => r.scars_open ? <span>{r.scars_open} open{r.scars_overdue ? <span className="font-semibold text-red-700"> · {r.scars_overdue} overdue</span> : null}</span> : <span className="text-gray-400">None open</span> },
            { title: 'Score', width: 140, render: (_, r) => <span title={r.score_period ? `Period ${r.score_period}` : undefined}><ScoreTag score={r.score} grade={r.grade} /></span> },
            { title: 'Owner', width: 140, ellipsis: true, render: (_, r) => r.owner_name ?? <span className="text-gray-400">—</span> },
          ]}
        />
      </Card>

      {adding && <SupplierForm onClose={() => setAdding(false)} onSaved={(id) => navigate(`/supplier-quality/suppliers/${id}`)} />}
    </div>
  );
}
