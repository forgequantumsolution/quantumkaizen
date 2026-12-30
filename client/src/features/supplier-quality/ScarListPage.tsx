// Corrective action requests across all suppliers, with status tabs, filters and export.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Select, Tabs } from 'antd';
import { Download, Plus, Search } from 'lucide-react';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { exportToCSV } from '@/lib/export';
import { useHasPermission } from '@/stores/authStore';
import { useOptions, useScars } from './api';
import ScarForm from './components/ScarForm';
import ScarTable from './components/ScarTable';
import { Card, Empty, LoadError, SCAR_SOURCE, SCAR_STATUS, SEVERITY, options } from './components/shared';
import { useRememberedParams, useSearchText } from '@/store/useRememberedParams';
import FilterBar, { FilterField } from '@/components/shared/FilterBar';

const TABS = ['ALL_OPEN', 'OVERDUE', 'OPEN', 'RESPONSE_RECEIVED', 'VERIFICATION', 'CLOSED', 'CANCELLED'] as const;
const PAGE = 50;

export default function ScarListPage() {
  const navigate = useNavigate();
  const [params, setParams] = useRememberedParams('suppliers.scars');
  const status = TABS.find((s) => s === params.get('status'));
  const source = params.get('source') ?? undefined;
  const siteId = params.get('site') ?? undefined;
  const search = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const set = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };
  const [text, setText] = useSearchText(search, (q) => set({ q }));
  const canRaise = useHasPermission('supplier_quality.scar');
  const [raising, setRaising] = useState(false);
  const { data, isLoading, isFetching, error, refetch } = useScars({ status, source, site_id: siteId, search: search || undefined, page, page_size: PAGE });
  const { data: opts } = useOptions(!error);

  if (error) return <LoadError error={error} onRetry={() => refetch()} what="The corrective action requests" />;
  const c = data?.counts;
  const count = (k: string) => (k === 'ALL_OPEN' ? c?.open : k === 'OVERDUE' ? c?.overdue : c?.by_status.find((s) => s.key === k)?.count) ?? 0;
  const label = (k: string) => (k === 'ALL_OPEN' ? 'Open' : k === 'OVERDUE' ? 'Overdue' : SCAR_STATUS[k] ?? k);
  const rows = data?.data ?? [];
  const filtered = !!(status || source || siteId || search);
  const raise = canRaise ? <Button size="small" type="primary" icon={<Plus size={13} />} onClick={() => setRaising(true)}>Raise request</Button> : null;
  const exportCsv = () => exportToCSV('supplier-corrective-actions',
    ['Number', 'Supplier', 'Request', 'Raised from', 'Reference', 'Severity', 'Status', 'Owner', 'Raised', 'Due', 'Response received', 'Closed', 'CAPA ticket'],
    rows.map((r) => [r.scar_no, r.supplier_name, r.title, SCAR_SOURCE[r.source] ?? r.source, r.source_ref, SEVERITY[r.severity] ?? r.severity, SCAR_STATUS[r.status] ?? r.status, r.owner_name,
      r.issued_at.slice(0, 10), r.due_date.slice(0, 10), r.response_received_at?.slice(0, 10), r.closed_at?.slice(0, 10), r.capa_ticket_number]));

  return (
    <div className="space-y-3">
      <HeaderActions>
        <FilterBar
          inline search={text} onSearchChange={setText} searchPlaceholder="Number, title or supplier" title="Filter corrective action requests"
          activeCount={[source, siteId].filter(Boolean).length} onClear={() => set({ source: undefined, site: undefined })}
        >
          <FilterField label="Raised from"><Select aria-label="Raised from" allowClear placeholder="Any source" className="w-full" value={source} onChange={(v) => set({ source: v })} options={options(SCAR_SOURCE)} /></FilterField>
          {(opts?.sites.length ?? 0) > 1 && <FilterField label="Site"><Select aria-label="Site" allowClear showSearch optionFilterProp="label" placeholder="All sites" className="w-full" value={siteId} onChange={(v) => set({ site: v })} options={opts!.sites.map((s) => ({ value: s.id, label: s.name }))} /></FilterField>}
        </FilterBar>
        <Button size="small" icon={<Download size={13} />} disabled={!rows.length} onClick={exportCsv} title="Export the rows shown">Export</Button>
        {raise}
      </HeaderActions>
      <Card flush>
        <Tabs size="small" className="px-4" activeKey={status ?? 'ALL'} onChange={(k) => set({ status: k === 'ALL' ? undefined : k })}
          items={[{ key: 'ALL', label: `All (${c?.all ?? 0})` }, ...TABS.map((k) => ({ key: k, label: `${label(k)} (${count(k)})` }))]} />
        <ScarTable rows={rows} loading={isLoading || isFetching}
          pagination={{ current: page, pageSize: PAGE, total: data?.total ?? 0, showSizeChanger: false, onChange: (p) => set({ page: p > 1 ? String(p) : undefined }), showTotal: (t) => `${t} requests` }}
          empty={<Empty title={filtered ? 'No request matches these filters' : 'No corrective action requests yet'} hint={filtered ? 'Choose another tab or clear a filter.' : 'Raise one when a lot is rejected, a complaint is traced to a supplier or an audit finding needs the supplier to act.'} action={filtered ? undefined : raise} />} />
      </Card>
      {raising && <ScarForm onClose={() => setRaising(false)} onCreated={(id) => navigate(`/supplier-quality/scars/${id}`)} />}
    </div>
  );
}
