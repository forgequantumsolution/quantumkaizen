// Complaint list: status tabs with counts, filters on one line, overdue rows
// highlighted, export of everything under the filters.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Empty, Select, Table, Tabs, Tooltip } from 'antd';
import toast from 'react-hot-toast';
import { Download, Plus, Repeat } from 'lucide-react';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { exportToCSV } from '@/lib/export';
import { apiError } from '@/components/record/recordApi';
import { DueDate, ErrorState, StatusTag, fmtDate, options, words } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import ComplaintFormDrawer from './components/ComplaintFormDrawer';
import {
  CATEGORIES, CATEGORY_LABEL, SEVERITIES, SEVERITY_TONE, SOURCES, SOURCE_LABEL, STATUS, fetchComplaintExport, useComplaints,
  type Complaint, type ListFilters,
} from './api';
import FilterBar, { FilterField } from '@/components/shared/FilterBar';
import { useRememberedParams, useSearchText } from '@/store/useRememberedParams';

const TABS = [
  ['OPEN', 'Open'], ['OVERDUE', 'Overdue'], ['RECEIVED', 'Received'], ['CLASSIFIED', 'Classified'], ['UNDER_INVESTIGATION', 'Under investigation'],
  ['INVESTIGATED', 'Investigation complete'], ['RESPONDED', 'Response sent'], ['CLOSED', 'Closed'], ['CANCELLED', 'Cancelled'], ['ALL', 'All'],
] as const;

/** The date that matters next for a complaint, and whether it has passed. */
export const nextDue = (c: Complaint): { label: string; date: string | null; late: boolean } => {
  if (c.status === 'CLOSED' || c.status === 'CANCELLED') return { label: '', date: null, late: false };
  if (c.overdue.report || (c.reportable && !c.report_submitted_at && c.report_deadline && ['INVESTIGATED', 'RESPONDED'].includes(c.status))) return { label: 'Report', date: c.report_deadline, late: c.overdue.report };
  if (!c.acknowledged_at && c.ack_due_at && (c.overdue.ack || !c.investigation_due_at)) return { label: 'Acknowledge', date: c.ack_due_at, late: c.overdue.ack };
  if (['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION'].includes(c.status) && c.investigation_due_at) return { label: 'Investigate', date: c.investigation_due_at, late: c.overdue.investigation };
  if (!c.acknowledged_at && c.ack_due_at) return { label: 'Acknowledge', date: c.ack_due_at, late: c.overdue.ack };
  return { label: '', date: null, late: false };
};

export default function ComplaintListPage() {
  const nav = useNavigate();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useRememberedParams('complaints.list');
  const [exporting, setExporting] = useState(false);
  const tab = TABS.some(([k]) => k === params.get('status')) ? params.get('status')! : 'OPEN';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const formOpen = params.get('new') === '1';

  const set = (changes: Record<string, string | undefined>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [key, value] of Object.entries(changes)) { if (value) n.set(key, value); else n.delete(key); }
      if (!('page' in changes)) n.delete('page');
      return n;
    }, { replace: true });
  const [search, setSearch] = useSearchText(params.get('q') ?? '', (q) => set({ q }));

  const filters: ListFilters = {
    status: tab === 'ALL' ? undefined : tab,
    severity: params.get('severity') ?? undefined, category: params.get('category') ?? undefined, source: params.get('source') ?? undefined,
    q: params.get('q') ?? undefined, owner_id: params.get('mine') === '1' ? 'me' : undefined,
    repeat: params.get('repeat') === 'true' ? 'true' : undefined, reportable: params.get('reportable') === 'true' ? 'true' : undefined,
    page, page_size: 25,
  };
  const { data, isLoading, isError, error, refetch, isFetching } = useComplaints(filters);
  const filtered = !!(filters.severity || filters.category || filters.source || filters.q || filters.owner_id || filters.repeat || filters.reportable);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { data: rows, capped } = await fetchComplaintExport(filters);
      exportToCSV('market-complaints',
        ['Complaint', 'Status', 'Received', 'Source', 'Country', 'Product', 'Strength', 'Batch', 'Severity', 'Category', 'Defect', 'Repeat', 'Owner', 'Acknowledgement due', 'Acknowledged', 'Investigation due', 'Justified', 'Reportable', 'Authority', 'Report deadline', 'Report submitted', 'Responded', 'Closed', 'Site'],
        rows.map((c) => [
          c.complaint_no, c.status_name, fmtDate(c.received_at), SOURCE_LABEL[c.source] ?? words(c.source), c.country, c.product_name, c.strength, c.batch_no, c.severity ? words(c.severity) : '',
          c.category ? CATEGORY_LABEL[c.category] ?? words(c.category) : '', c.defect_type, c.is_repeat ? 'Yes' : 'No', c.owner_name, c.ack_due_at ? fmtDate(c.ack_due_at) : '',
          c.acknowledged_at ? fmtDate(c.acknowledged_at) : '', c.investigation_due_at ? fmtDate(c.investigation_due_at) : '', c.justified ? words(c.justified) : '',
          c.reportable === null ? '' : c.reportable ? 'Yes' : 'No', c.report_authority, c.report_deadline ? fmtDate(c.report_deadline) : '', c.report_submitted_at ? fmtDate(c.report_submitted_at) : '',
          c.responded_at ? fmtDate(c.responded_at) : '', c.closed_at ? fmtDate(c.closed_at) : '', c.site_name,
        ]));
      toast.success(capped ? 'Exported the first 5,000 complaints. Narrow the filters to export the rest.' : `Exported ${rows.length} ${rows.length === 1 ? 'complaint' : 'complaints'}`);
    } catch (e) {
      toast.error(apiError(e, 'The export failed.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-3">
      <HeaderActions>
        <FilterBar
          inline search={search} onSearchChange={setSearch} searchPlaceholder="Number, product, batch or reporter" title="Filter the list"
          activeCount={[filters.severity, filters.category, filters.source, filters.owner_id ? 'mine' : filters.repeat ? 'repeat' : filters.reportable ? 'reportable' : undefined].filter(Boolean).length}
          onClear={() => set({ severity: undefined, category: undefined, source: undefined, mine: undefined, repeat: undefined, reportable: undefined })}
        >
          <FilterField label="Severity"><Select allowClear placeholder="Severity" aria-label="Severity" className="w-full" value={filters.severity} onChange={(v) => set({ severity: v })} options={options(SEVERITIES)} /></FilterField>
          <FilterField label="Category"><Select allowClear placeholder="Category" aria-label="Category" className="w-full" value={filters.category} onChange={(v) => set({ category: v })} options={options(CATEGORIES, CATEGORY_LABEL)} /></FilterField>
          <FilterField label="Received from"><Select allowClear placeholder="Received from" aria-label="Received from" className="w-full" value={filters.source} onChange={(v) => set({ source: v })} options={options(SOURCES, SOURCE_LABEL)} /></FilterField>
          <FilterField label="More filters"><Select allowClear placeholder="More filters" aria-label="More filters" className="w-full" value={filters.owner_id ? 'mine' : filters.repeat ? 'repeat' : filters.reportable ? 'reportable' : undefined} onChange={(v) => set({ mine: v === 'mine' ? '1' : undefined, repeat: v === 'repeat' ? 'true' : undefined, reportable: v === 'reportable' ? 'true' : undefined })} options={[{ value: 'mine', label: 'Assigned to me' }, { value: 'repeat', label: 'Repeat complaints' }, { value: 'reportable', label: 'Reportable to an authority' }]} /></FilterField>
        </FilterBar>
        {hasPermission('complaint.export') && <Button size="small" icon={<Download size={13} />} loading={exporting} onClick={exportCsv} disabled={!data?.total}>Export</Button>}
        {hasPermission('complaint.create') && <Button size="small" type="primary" icon={<Plus size={13} />} onClick={() => set({ new: '1' })}>Record a complaint</Button>}
      </HeaderActions>

      <div className="rounded-lg border border-gray-200 bg-white">
        <Tabs
          activeKey={tab} onChange={(k) => set({ status: k === 'OPEN' ? undefined : k })} size="small" className="px-3" tabBarStyle={{ marginBottom: 0 }}
          tabBarExtraContent={<span className="text-[12px] text-gray-500">{data ? `${data.total} ${data.total === 1 ? 'complaint' : 'complaints'}` : ''}</span>}
          items={TABS.map(([key, label]) => ({
            key,
            label: <span>{label}{data && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ${key === 'OVERDUE' && (data.counts.OVERDUE ?? 0) > 0 ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-600'}`}>{data.counts[key] ?? 0}</span>}</span>,
          }))}
        />

        {isError ? (
          <div className="pb-10"><ErrorState error={error} what="The complaint list" onRetry={() => refetch()} /></div>
        ) : (
          <Table<Complaint>
            size="small" rowKey="id" loading={isLoading || isFetching} dataSource={data?.data ?? []} scroll={{ x: 1180 }}
            pagination={{ current: page, pageSize: 25, total: data?.total ?? 0, showSizeChanger: false, hideOnSinglePage: true, onChange: (p) => set({ page: p > 1 ? String(p) : undefined }) }}
            rowClassName={(c) => (c.overdue.any ? 'bg-red-50/40' : '')}
            onRow={(c) => ({ onClick: () => nav(`/complaints/${c.id}`), onKeyDown: (e) => { if (e.key === 'Enter') nav(`/complaints/${c.id}`); }, tabIndex: 0, style: { cursor: 'pointer' } })}
            locale={{
              emptyText: isLoading ? ' ' : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={filtered ? 'No complaints match these filters.' : tab === 'OPEN' ? 'No open complaints.' : tab === 'OVERDUE' ? 'Nothing is overdue.' : 'No complaints here yet.'}>
                  {!filtered && (data?.counts.ALL ?? 0) === 0 && hasPermission('complaint.create') && <Button type="primary" onClick={() => set({ new: '1' })}>Record the first complaint</Button>}
                </Empty>
              ),
            }}
            columns={[
              {
                title: 'Complaint', width: 150, fixed: 'left',
                render: (_, c) => (
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium text-blue-700">
                    {c.complaint_no}
                    {c.is_repeat && <Tooltip title="Repeat: an earlier complaint is about the same batch or the same defect"><Repeat size={12} className="text-amber-600" aria-label="Repeat complaint" /></Tooltip>}
                  </span>
                ),
              },
              { title: 'Status', width: 170, render: (_, c) => <StatusTag tone={STATUS[c.status]?.tone ?? 'neutral'}>{c.status_name}</StatusTag> },
              { title: 'Received', width: 110, render: (_, c) => <span className="whitespace-nowrap">{fmtDate(c.received_at)}</span> },
              { title: 'Product', ellipsis: true, render: (_, c) => <span title={c.product_name}>{c.product_name}{c.strength && <span className="text-gray-500"> {c.strength}</span>}</span> },
              { title: 'Batch', width: 110, render: (_, c) => c.batch_no ?? <span className="text-gray-400">—</span> },
              { title: 'Severity', width: 100, render: (_, c) => (c.severity ? <StatusTag tone={SEVERITY_TONE[c.severity]}>{words(c.severity)}</StatusTag> : <span className="text-gray-400">Not set</span>) },
              { title: 'Category', width: 170, ellipsis: true, render: (_, c) => (c.category ? CATEGORY_LABEL[c.category] ?? words(c.category) : <span className="text-gray-400">Not set</span>) },
              { title: 'Market', width: 120, ellipsis: true, render: (_, c) => c.country ?? <span className="text-gray-400">—</span> },
              { title: 'Owner', width: 140, ellipsis: true, render: (_, c) => c.owner_name ?? <span className="text-gray-400">Unassigned</span> },
              {
                title: 'Next due', width: 230,
                render: (_, c) => { const d = nextDue(c); return d.date ? <span className="text-[12px]"><span className="text-gray-500">{d.label}: </span><DueDate date={d.date} late={d.late} /></span> : <span className="text-gray-400">—</span>; },
              },
            ]}
          />
        )}
      </div>

      <ComplaintFormDrawer open={formOpen} onClose={() => set({ new: undefined })} onSaved={(c) => nav(`/complaints/${c.id}`)} />
    </div>
  );
}
