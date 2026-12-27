// Inspection list: status tabs with counts, filters on one line, rows with a
// late response highlighted, export of everything under the filters.
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Empty, Input, Select, Table, Tabs } from 'antd';
import toast from 'react-hot-toast';
import { Download, Plus, Search } from 'lucide-react';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { exportToCSV } from '@/lib/export';
import { apiError } from '@/components/record/recordApi';
import { DueDate, ErrorState, StatusTag, fmtDate } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import InspectionFormDrawer from './components/InspectionFormDrawer';
import { STATUS, fetchInspectionExport, useInspectionOptions, useInspections, type Inspection, type ListFilters } from './api';

const TABS = [
  ['OPEN', 'Open'], ['UPCOMING', 'Upcoming'], ['IN_PROGRESS', 'In progress'], ['CLOSED_OUT', 'Closed out on site'], ['RESPONSE_DUE', 'Response due'],
  ['RESPONSE_OVERDUE', 'Response overdue'], ['RESPONSE_SUBMITTED', 'Response submitted'], ['COMMITMENTS_IN_PROGRESS', 'Commitments in progress'], ['CLOSED', 'Closed'], ['ALL', 'All'],
] as const;

const dates = (i: Inspection) => {
  const from = i.actual_start ?? i.planned_start;
  const to = i.actual_end ?? i.planned_end;
  return to && fmtDate(to) !== fmtDate(from) ? `${fmtDate(from)} to ${fmtDate(to)}` : fmtDate(from);
};

export default function InspectionListPage() {
  const nav = useNavigate();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [exporting, setExporting] = useState(false);
  const tab = TABS.some(([k]) => k === params.get('status')) ? params.get('status')! : 'OPEN';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const formOpen = params.get('new') === '1';
  const { data: opts } = useInspectionOptions();

  const set = (changes: Record<string, string | undefined>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [key, value] of Object.entries(changes)) { if (value) n.set(key, value); else n.delete(key); }
      if (!('page' in changes)) n.delete('page');
      return n;
    }, { replace: true });

  const filters: ListFilters = {
    status: tab === 'ALL' ? undefined : tab,
    authority: params.get('authority') ?? undefined, inspection_type: params.get('type') ?? undefined,
    q: params.get('q') ?? undefined, mine: params.get('mine') === '1' ? 'true' : undefined, page, page_size: 25,
  };
  const { data, isLoading, isError, error, refetch, isFetching } = useInspections(filters);
  const filtered = !!(filters.authority || filters.inspection_type || filters.q || filters.mine);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { data: rows, capped } = await fetchInspectionExport(filters);
      exportToCSV('inspections',
        ['Inspection', 'Title', 'Status', 'Authority', 'Named', 'Type', 'Announced', 'Planned start', 'Planned end', 'Started', 'Closed out', 'Lead inspector', 'Host', 'Observations', 'Outcome', 'Authority reference', 'Response due', 'Response submitted', 'Open commitments', 'Overdue commitments', 'Closed', 'Site'],
        rows.map((i) => [
          i.inspection_no, i.title, i.status_name, i.authority_label, i.authority_name, i.type_name, i.announced ? 'Announced' : 'Unannounced', fmtDate(i.planned_start), i.planned_end ? fmtDate(i.planned_end) : '',
          i.actual_start ? fmtDate(i.actual_start) : '', i.actual_end ? fmtDate(i.actual_end) : '', i.lead_inspector, i.host_name, i.counts.observations, i.outcome_name, i.authority_reference,
          i.response_due_at ? fmtDate(i.response_due_at) : '', i.response_submitted_at ? fmtDate(i.response_submitted_at) : '', i.counts.commitments_open, i.counts.commitments_overdue, i.closed_at ? fmtDate(i.closed_at) : '', i.site_name,
        ]));
      toast.success(capped ? 'Exported the first 5,000 inspections. Narrow the filters to export the rest.' : `Exported ${rows.length} ${rows.length === 1 ? 'inspection' : 'inspections'}`);
    } catch (e) {
      toast.error(apiError(e, 'The export failed.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-3">
      <HeaderActions>
        {hasPermission('reg_inspection.export') && <Button size="small" icon={<Download size={13} />} loading={exporting} onClick={exportCsv} disabled={!data?.total}>Export</Button>}
        {hasPermission('reg_inspection.create') && <Button size="small" type="primary" icon={<Plus size={13} />} onClick={() => set({ new: '1' })}>Record an inspection</Button>}
      </HeaderActions>

      <div className="rounded-lg border border-gray-200 bg-white">
        <Tabs
          activeKey={tab} onChange={(k) => set({ status: k === 'OPEN' ? undefined : k })} size="small" className="px-3" tabBarStyle={{ marginBottom: 0 }}
          items={TABS.map(([key, label]) => ({
            key,
            label: <span>{label}{data && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ${key === 'RESPONSE_OVERDUE' && (data.counts.RESPONSE_OVERDUE ?? 0) > 0 ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-600'}`}>{data.counts[key] ?? 0}</span>}</span>,
          }))}
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 px-3 py-2">
          <Input
            allowClear size="small" style={{ width: 260 }} prefix={<Search size={13} className="text-gray-400" />} placeholder="Number, title, inspector or reference" aria-label="Search inspections"
            value={search} onChange={(e) => { setSearch(e.target.value); if (!e.target.value) set({ q: undefined }); }} onPressEnter={() => set({ q: search.trim() || undefined })}
          />
          <Select size="small" allowClear placeholder="Authority" aria-label="Authority" style={{ width: 230 }} value={filters.authority} onChange={(v) => set({ authority: v })} options={(opts?.authorities ?? []).map((a) => ({ value: a.code, label: a.name }))} />
          <Select size="small" allowClear placeholder="Type" aria-label="Inspection type" style={{ width: 160 }} value={filters.inspection_type} onChange={(v) => set({ type: v })} options={(opts?.types ?? []).map((t) => ({ value: t.code, label: t.name }))} />
          <Select size="small" allowClear placeholder="More filters" aria-label="More filters" style={{ width: 170 }} value={filters.mine ? 'mine' : undefined} onChange={(v) => set({ mine: v === 'mine' ? '1' : undefined })} options={[{ value: 'mine', label: 'I am on the team' }]} />
          {filtered && <Button size="small" type="link" onClick={() => { setSearch(''); set({ authority: undefined, type: undefined, q: undefined, mine: undefined }); }}>Clear filters</Button>}
          <span className="ml-auto text-[12px] text-gray-500">{data ? `${data.total} ${data.total === 1 ? 'inspection' : 'inspections'}` : ''}</span>
        </div>

        {isError ? (
          <div className="pb-10"><ErrorState error={error} what="The inspection list" onRetry={() => refetch()} /></div>
        ) : (
          <Table<Inspection>
            size="small" rowKey="id" loading={isLoading || isFetching} dataSource={data?.data ?? []} scroll={{ x: 1240 }}
            pagination={{ current: page, pageSize: 25, total: data?.total ?? 0, showSizeChanger: false, hideOnSinglePage: true, onChange: (p) => set({ page: p > 1 ? String(p) : undefined }) }}
            rowClassName={(i) => (i.response_overdue || i.counts.commitments_overdue > 0 ? 'bg-red-50/40' : '')}
            onRow={(i) => ({ onClick: () => nav(`/inspections/${i.id}`), onKeyDown: (e) => { if (e.key === 'Enter') nav(`/inspections/${i.id}`); }, tabIndex: 0, style: { cursor: 'pointer' } })}
            locale={{
              emptyText: isLoading ? ' ' : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={filtered ? 'No inspections match these filters.' : tab === 'OPEN' ? 'No open inspections.' : tab === 'RESPONSE_OVERDUE' ? 'No response is overdue.' : 'No inspections here yet.'}>
                  {!filtered && (data?.counts.ALL ?? 0) === 0 && hasPermission('reg_inspection.create') && <Button type="primary" onClick={() => set({ new: '1' })}>Record the first inspection</Button>}
                </Empty>
              ),
            }}
            columns={[
              { title: 'Inspection', width: 140, fixed: 'left', render: (_, i) => <span className="whitespace-nowrap font-medium text-blue-700">{i.inspection_no}</span> },
              { title: 'Status', width: 190, render: (_, i) => <StatusTag tone={STATUS[i.status]?.tone ?? 'neutral'}>{i.status_name}</StatusTag> },
              { title: 'Title', ellipsis: true, render: (_, i) => <span title={i.title}>{i.title}</span> },
              { title: 'Authority', width: 210, ellipsis: true, render: (_, i) => <span title={i.authority_name ?? i.authority_label}>{i.authority_name ?? i.authority_label}</span> },
              { title: 'Type', width: 130, render: (_, i) => <span className="whitespace-nowrap">{i.type_name}{!i.announced && <span className="text-gray-500"> · unannounced</span>}</span> },
              { title: 'Dates', width: 200, render: (_, i) => <span className="whitespace-nowrap">{dates(i)}</span> },
              { title: 'Observations', width: 110, align: 'right', render: (_, i) => <span className="tabular-nums">{['PLANNED', 'CANCELLED'].includes(i.status) ? <span className="text-gray-400">—</span> : i.counts.observations}</span> },
              {
                title: 'Open commitments', width: 150, align: 'right',
                render: (_, i) => (i.counts.commitments_open ? <span className="tabular-nums">{i.counts.commitments_open}{i.counts.commitments_overdue > 0 && <span className="ml-1 font-semibold text-red-700">({i.counts.commitments_overdue} overdue)</span>}</span> : <span className="text-gray-400">—</span>),
              },
              {
                title: 'Response due', width: 210,
                render: (_, i) => (i.response_due_at ? <span className="text-[12px]"><DueDate date={i.response_due_at} late={i.response_overdue} done={!!i.response_submitted_at || !['CLOSED_OUT', 'RESPONSE_DUE'].includes(i.status)} /></span> : <span className="text-gray-400">—</span>),
              },
              { title: 'Outcome', width: 190, ellipsis: true, render: (_, i) => i.outcome_name ?? <span className="text-gray-400">—</span> },
            ]}
          />
        )}
      </div>

      <InspectionFormDrawer open={formOpen} onClose={() => set({ new: undefined })} onSaved={(i) => nav(`/inspections/${i.id}`)} />
    </div>
  );
}
