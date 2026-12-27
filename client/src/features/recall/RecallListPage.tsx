// Recall list: recalls and mock recalls are kept apart by a switch, with
// status tabs, filters, overdue highlight and export.
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Dropdown, Empty, Input, Segmented, Select, Table, Tabs } from 'antd';
import toast from 'react-hot-toast';
import { ChevronDown, Download, Plus, Search } from 'lucide-react';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { exportToCSV } from '@/lib/export';
import { apiError } from '@/components/record/recordApi';
import { DueDate, ErrorState, StatusTag, fmtDate, options, words } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import RecallFormDrawer from './components/RecallFormDrawer';
import { MockTag } from './components/MockBanner';
import { CLASSES, CLASS_LABEL, CLASS_TONE, DEPTH_LABEL, STATUS, TRIGGERS, TRIGGER_LABEL, TYPE_LABEL, fetchRecallExport, fmtHours, useRecalls, type ListFilters, type Recall } from './api';

const TABS = [
  ['OPEN', 'Open'], ['INITIATED', 'Initiated'], ['NOTIFYING', 'Notifying consignees'], ['RETRIEVING', 'Retrieving stock'], ['EFFECTIVENESS_CHECK', 'Effectiveness check'],
  ['CLOSED', 'Closed'], ['CANCELLED', 'Cancelled'], ['ALL', 'All'],
] as const;
const KINDS = [{ value: 'real', label: 'Recalls' }, { value: 'mock', label: 'Mock recalls' }, { value: 'all', label: 'Both' }];

export default function RecallListPage() {
  const nav = useNavigate();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [exporting, setExporting] = useState(false);
  const tab = TABS.some(([k]) => k === params.get('status')) ? params.get('status')! : 'OPEN';
  const kind = (KINDS.some((k) => k.value === params.get('kind')) ? params.get('kind') : 'real') as 'real' | 'mock' | 'all';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const creating = params.get('new');
  const complaintId = params.get('complaint');

  const set = (changes: Record<string, string | undefined>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [key, value] of Object.entries(changes)) { if (value) n.set(key, value); else n.delete(key); }
      if (!('page' in changes)) n.delete('page');
      return n;
    }, { replace: true });

  const filters: ListFilters = {
    status: tab === 'ALL' ? undefined : tab, kind, recall_class: params.get('class') ?? undefined, trigger_type: params.get('trigger') ?? undefined,
    q: params.get('q') ?? undefined, page, page_size: 25,
  };
  const { data, isLoading, isError, error, refetch, isFetching } = useRecalls(filters);
  const filtered = !!(filters.recall_class || filters.trigger_type || filters.q);
  const what = kind === 'mock' ? 'mock recall' : 'recall';

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { data: rows, capped } = await fetchRecallExport(filters);
      exportToCSV(kind === 'mock' ? 'mock-recalls' : 'recalls',
        ['Number', 'Mock recall (exercise)', 'Status', 'Title', 'Product', 'Batches', 'Class', 'Depth', 'Type', 'Trigger', 'Started', 'Target completion', 'Coordinator', 'Consignees', 'Not notified', 'Authority notices pending', 'Accounted for %', 'Time to trace (hours)', 'Closed', 'Site'],
        rows.map((r) => [
          r.recall_no, r.is_mock ? 'Yes' : 'No', r.status_name, r.title, r.product_name, r.batch_numbers.join('; '), r.recall_class ?? '', r.depth ? DEPTH_LABEL[r.depth] : '', r.recall_type ? TYPE_LABEL[r.recall_type] : '',
          TRIGGER_LABEL[r.trigger_type] ?? words(r.trigger_type), fmtDate(r.initiated_at), r.target_completion_at ? fmtDate(r.target_completion_at) : '', r.coordinator_name, r.consignees,
          r.consignees_not_notified, r.authorities_pending, r.accounted_pct, r.time_to_trace_hours, r.closed_at ? fmtDate(r.closed_at) : '', r.site_name,
        ]));
      toast.success(capped ? 'Exported the first 2,000 rows. Narrow the filters to export the rest.' : `Exported ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`);
    } catch (e) {
      toast.error(apiError(e, 'The export failed.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-3">
      <HeaderActions>
        <Segmented size="small" aria-label="Show" value={kind} onChange={(v) => set({ kind: v === 'real' ? undefined : String(v) })} options={KINDS} />
        {hasPermission('recall.export') && <Button size="small" icon={<Download size={13} />} loading={exporting} onClick={exportCsv} disabled={!data?.total}>Export</Button>}
        {hasPermission('recall.create') && (
          <Dropdown menu={{ items: [{ key: '1', label: 'Start a recall' }, { key: 'mock', label: 'Start a mock recall (exercise)' }], onClick: ({ key }) => set({ new: key }) }} trigger={['click']}>
            <Button size="small" type="primary" icon={<Plus size={13} />}>Start <ChevronDown size={12} className="ml-0.5 inline" /></Button>
          </Dropdown>
        )}
      </HeaderActions>

      <div className="rounded-lg border border-gray-200 bg-white">
        <Tabs
          activeKey={tab} onChange={(k) => set({ status: k === 'OPEN' ? undefined : k })} size="small" className="px-3" tabBarStyle={{ marginBottom: 0 }}
          items={TABS.map(([key, label]) => ({ key, label: <span>{label}{data && <span className="ml-1.5 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-gray-600">{data.counts[key] ?? 0}</span>}</span> }))}
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 px-3 py-2">
          <Input
            allowClear size="small" style={{ width: 260 }} prefix={<Search size={13} className="text-gray-400" />} placeholder="Number, title, product or batch" aria-label="Search recalls"
            value={search} onChange={(e) => { setSearch(e.target.value); if (!e.target.value) set({ q: undefined }); }} onPressEnter={() => set({ q: search.trim() || undefined })}
          />
          <Select size="small" allowClear placeholder="Class" aria-label="Class" style={{ width: 120 }} value={filters.recall_class} onChange={(v) => set({ class: v })} options={options(CLASSES, CLASS_LABEL)} />
          <Select size="small" allowClear placeholder="Trigger" aria-label="Trigger" style={{ width: 190 }} value={filters.trigger_type} onChange={(v) => set({ trigger: v })} options={options(TRIGGERS, TRIGGER_LABEL)} />
          {filtered && <Button size="small" type="link" onClick={() => { setSearch(''); set({ class: undefined, trigger: undefined, q: undefined }); }}>Clear filters</Button>}
          <span className="ml-auto text-[12px] text-gray-500">{data ? `${data.total} ${data.total === 1 ? 'record' : 'records'}${kind === 'real' ? ' · mock recalls not shown' : kind === 'mock' ? ' · exercises only' : ''}` : ''}</span>
        </div>

        {isError ? (
          <div className="pb-10"><ErrorState error={error} what="The recall list" onRetry={() => refetch()} /></div>
        ) : (
          <Table<Recall>
            size="small" rowKey="id" loading={isLoading || isFetching} dataSource={data?.data ?? []} scroll={{ x: 1180 }}
            pagination={{ current: page, pageSize: 25, total: data?.total ?? 0, showSizeChanger: false, hideOnSinglePage: true, onChange: (p) => set({ page: p > 1 ? String(p) : undefined }) }}
            rowClassName={(r) => (r.overdue ? 'bg-red-50/40' : '')}
            onRow={(r) => ({ onClick: () => nav(`/recalls/${r.id}`), onKeyDown: (e) => { if (e.key === 'Enter') nav(`/recalls/${r.id}`); }, tabIndex: 0, style: { cursor: 'pointer' } })}
            locale={{
              emptyText: isLoading ? ' ' : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={filtered ? 'Nothing matches these filters.' : tab === 'OPEN' ? `No open ${what}.` : `No ${what} here yet.`}>
                  {!filtered && (data?.counts.ALL ?? 0) === 0 && hasPermission('recall.create') && <Button type="primary" onClick={() => set({ new: kind === 'mock' ? 'mock' : '1' })}>{kind === 'mock' ? 'Start a mock recall' : 'Start a recall'}</Button>}
                </Empty>
              ),
            }}
            columns={[
              { title: 'Number', width: 190, fixed: 'left', render: (_, r) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-blue-700">{r.recall_no}{r.is_mock && <MockTag />}</span> },
              { title: 'Status', width: 170, render: (_, r) => <StatusTag tone={STATUS[r.status]?.tone ?? 'neutral'}>{r.status_name}</StatusTag> },
              { title: 'Title', ellipsis: true, render: (_, r) => <span title={r.title}>{r.title}</span> },
              { title: 'Product and batches', ellipsis: true, render: (_, r) => <span title={r.batch_numbers.join(', ')}>{r.product_name}{r.batch_numbers.length > 0 && <span className="text-gray-500"> · {r.batch_numbers.slice(0, 2).join(', ')}{r.batch_numbers.length > 2 && ` +${r.batch_numbers.length - 2}`}</span>}</span> },
              { title: 'Class', width: 90, render: (_, r) => (r.recall_class ? <StatusTag tone={CLASS_TONE[r.recall_class] ?? 'neutral'}>{CLASS_LABEL[r.recall_class]}</StatusTag> : <span className="text-gray-400">Not set</span>) },
              { title: 'Started', width: 110, render: (_, r) => <span className="whitespace-nowrap">{fmtDate(r.initiated_at)}</span> },
              { title: 'Consignees', width: 150, render: (_, r) => (r.consignees ? <span>{r.consignees}{r.consignees_not_notified > 0 && r.status !== 'INITIATED' && <span className="font-medium text-red-700"> · {r.consignees_not_notified} not notified</span>}</span> : <span className="text-gray-400">—</span>) },
              { title: 'Accounted for', width: 120, align: 'right', render: (_, r) => (r.accounted_pct === null ? <span className="text-gray-400">—</span> : <span className="tabular-nums">{r.accounted_pct}%</span>) },
              ...(kind !== 'real' ? [{ title: 'Time to trace', width: 120, align: 'right' as const, render: (_: unknown, r: Recall) => <span className="tabular-nums">{fmtHours(r.time_to_trace_hours)}</span> }] : []),
              { title: 'Target date', width: 200, render: (_, r) => <DueDate date={r.target_completion_at} late={r.overdue && !!r.target_completion_at && new Date(r.target_completion_at).getTime() < Date.now()} done={r.status === 'CLOSED' || r.status === 'CANCELLED'} /> },
              { title: 'Coordinator', width: 140, ellipsis: true, render: (_, r) => r.coordinator_name ?? <span className="text-gray-400">Unassigned</span> },
            ]}
          />
        )}
      </div>

      <RecallFormDrawer open={!!creating} mock={creating === 'mock'} complaintId={complaintId} onClose={() => set({ new: undefined, complaint: undefined })} onSaved={(r) => nav(`/recalls/${r.id}`)} />
    </div>
  );
}
