// Approved supplier list: supplier × material × receiving site, with the status,
// its dates and conditions. Filter by material, site and status; export to CSV.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { App, Button, Dropdown, Input, Select, Table, Tabs } from 'antd';
import { ChevronDown, Download, Plus, Search } from 'lucide-react';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { exportToCSV } from '@/lib/export';
import { useHasPermission } from '@/stores/authStore';
import { errorText, fetchAsl, useAsl, useOptions, useRequalifications, type AslEntry, type AslStatus } from './api';
import { AddListingModal, ASL_MOVES, AslTransitionModal, moveLabel } from './components/AslModals';
import { ASL_STATUS, AslTag, Card, DueDate, Empty, LoadError, MATERIAL_CATEGORY, RISK_CLASS, RiskTag, fmtDate } from './components/shared';
import { useRememberedParams, useSearchText } from '@/store/useRememberedParams';
import FilterBar, { FilterField } from '@/components/shared/FilterBar';

const STATUSES: AslStatus[] = ['APPROVED', 'CONDITIONAL', 'PENDING', 'SUSPENDED', 'DISQUALIFIED'];
const PAGE = 50;

export default function AslPage() {
  const [params, setParams] = useRememberedParams('suppliers.asl');
  const status = STATUSES.find((s) => s === params.get('status'));
  const siteId = params.get('site') ?? undefined;
  const material = params.get('material') ?? '';
  const search = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const set = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };
  const [text, setText] = useSearchText(search, (q) => set({ q }));
  const [materialText, setMaterialText] = useSearchText(material, (v) => set({ material: v }));
  const canCreate = useHasPermission('supplier_quality.create');
  const canApprove = useHasPermission('supplier_quality.approve');
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<{ entry: AslEntry; to: AslStatus } | null>(null);
  // "Requalification due" is a worklist of its own: approved and conditional lines due within 90 days or overdue, soonest first.
  const due = params.get('due') === '1';
  const query = { status: due ? undefined : status, requalification_due: due ? 'true' : undefined, site_id: siteId, material: material || undefined, search: search || undefined };
  const { data: requal } = useRequalifications({ days: 90, site_id: siteId });
  const { data, isLoading, error, refetch, isFetching } = useAsl({ ...query, page, page_size: PAGE });
  const { data: opts } = useOptions(!error);
  const { message } = App.useApp();
  const [exporting, setExporting] = useState(false);

  const exportCsv = async () => {
    setExporting(true);
    let all: AslEntry[];
    try { all = (await fetchAsl({ ...query, page: 1, page_size: 500 })).data; } catch (e) { message.error(errorText(e, 'The list could not be exported.')); return; } finally { setExporting(false); }
    if ((data?.total ?? 0) > all.length) message.warning(`Only the first ${all.length} of ${data?.total} listings were exported. Narrow the filters to export the rest.`);
    exportToCSV('approved-supplier-list',
      ['Supplier code', 'Supplier', 'Country', 'Risk class', 'Material code', 'Material', 'Category', 'Receiving site', 'Status', 'Effective date', 'Conditions', 'Next requalification', 'Last decision by', 'Last decision on'],
      all.map((r) => [r.supplier_code, r.supplier_name, r.supplier_country, r.risk_class ? RISK_CLASS[r.risk_class] : '', r.material_code, r.material_name, MATERIAL_CATEGORY[r.material_category] ?? r.material_category,
        r.site_name ?? 'All sites', ASL_STATUS[r.status], r.effective_date?.slice(0, 10), r.conditions, r.next_requalification_at?.slice(0, 10), r.last_decision_by, r.last_decision_at?.slice(0, 10)]));
  };

  if (error) return <LoadError error={error} onRetry={() => refetch()} what="The approved supplier list" />;
  const count = (k: string) => data?.by_status.find((s) => s.key === k)?.count ?? 0;
  const total = data?.by_status.reduce((a, s) => a + s.count, 0) ?? 0;
  const filtered = !!(status || due || siteId || material || search);
  const dueCount = requal ? requal.due + requal.overdue : 0;

  return (
    <div className="space-y-3">
      <HeaderActions>
        <FilterBar
          inline search={text} onSearchChange={setText} searchPlaceholder="Supplier" title="Filter the approved list"
          activeCount={[material, siteId].filter(Boolean).length} onClear={() => { setMaterialText(''); set({ material: undefined, site: undefined }); }}
        >
          <FilterField label="Material"><Input allowClear aria-label="Filter by material" placeholder="Material name or code" value={materialText} onChange={(e) => setMaterialText(e.target.value)} /></FilterField>
          {(opts?.sites.length ?? 0) > 1 && <FilterField label="Site"><Select aria-label="Site" allowClear showSearch optionFilterProp="label" placeholder="All sites" className="w-full" value={siteId} onChange={(v) => set({ site: v })} options={opts!.sites.map((s) => ({ value: s.id, label: s.name }))} /></FilterField>}
        </FilterBar>
        <Button size="small" icon={<Download size={13} />} loading={exporting} disabled={!data?.total} onClick={exportCsv}>Export</Button>
        {canCreate && <Button size="small" type="primary" icon={<Plus size={13} />} onClick={() => setAdding(true)}>Add listing</Button>}
      </HeaderActions>

      <Card flush>
        <Tabs size="small" className="px-4" activeKey={due ? 'DUE' : status ?? 'ALL'} onChange={(k) => set({ status: k === 'ALL' || k === 'DUE' ? undefined : k, due: k === 'DUE' ? '1' : undefined })}
          items={[
            { key: 'ALL', label: `All (${total})` }, ...STATUSES.map((s) => ({ key: s, label: `${ASL_STATUS[s]} (${count(s)})` })),
            { key: 'DUE', label: <span className={requal?.overdue ? 'text-red-700' : undefined}>Requalification due ({dueCount}{requal?.overdue ? `, ${requal.overdue} overdue` : ''})</span> },
          ]} />
        <Table<AslEntry>
          size="small" rowKey="id" loading={isLoading || isFetching} dataSource={data?.data ?? []} scroll={{ x: 1180 }}
          pagination={{ current: page, pageSize: PAGE, total: data?.total ?? 0, showSizeChanger: false, onChange: (p) => set({ page: p > 1 ? String(p) : undefined }), showTotal: (t) => `${t} listings` }}
          locale={{ emptyText: <Empty title={filtered ? 'No listing matches these filters' : 'The approved supplier list is empty'} hint={due ? 'No approved or conditional listing is due for requalification in the next 90 days.' : filtered ? 'Clear a filter to see more.' : 'Add a supplier, its material and the receiving site. The line starts as pending and is approved after qualification.'}
            action={!filtered && canCreate ? <Button type="primary" size="small" onClick={() => setAdding(true)}>Add the first listing</Button> : undefined} /> }}
          columns={[
            { title: 'Material', width: 220, render: (_, r) => <div><div className="font-medium text-gray-900">{r.material_name}</div><div className="text-[11.5px] text-gray-500">{r.material_code} · {MATERIAL_CATEGORY[r.material_category] ?? r.material_category}</div></div> },
            { title: 'Supplier', width: 230, render: (_, r) => <div><Link className="font-medium text-blue-700 hover:underline" to={`/supplier-quality/suppliers/${r.supplier_id}?tab=materials`}>{r.supplier_name}</Link><div className="text-[11.5px] text-gray-500">{r.supplier_code}{r.supplier_country ? ` · ${r.supplier_country}` : ''}</div></div> },
            { title: 'Risk class', width: 110, render: (_, r) => <RiskTag risk={r.risk_class} /> },
            { title: 'Receiving site', width: 130, render: (_, r) => r.site_name ?? 'All sites' },
            { title: 'Status', width: 120, render: (_, r) => <AslTag status={r.status} /> },
            { title: 'Effective', width: 110, render: (_, r) => fmtDate(r.effective_date) },
            { title: 'Conditions', ellipsis: true, render: (_, r) => r.conditions ? <span title={r.conditions}>{r.conditions}</span> : <span className="text-gray-400">—</span> },
            { title: 'Next requalification', width: 190, render: (_, r) => <DueDate date={r.next_requalification_at} state={r.requalification_state} /> },
            ...(canApprove ? [{
              title: '', width: 130, fixed: 'right' as const,
              render: (_: unknown, r: AslEntry) => (
                <Dropdown trigger={['click']} menu={{ items: ASL_MOVES[r.status].map((to) => ({ key: to, label: moveLabel(r.status, to), danger: to === 'SUSPENDED' || to === 'DISQUALIFIED' })), onClick: ({ key }) => setMoving({ entry: r, to: key as AslStatus }) }}>
                  <Button size="small">Change status <ChevronDown size={12} /></Button>
                </Dropdown>
              ),
            }] : []),
          ]}
        />
      </Card>

      {adding && <AddListingModal onClose={() => setAdding(false)} />}
      {moving && <AslTransitionModal entry={moving.entry} to={moving.to} onClose={() => setMoving(null)} />}
    </div>
  );
}
