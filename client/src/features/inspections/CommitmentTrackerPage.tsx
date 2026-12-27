// Commitment tracker: every commitment made to an authority, across all
// inspections, with the overdue ones first and highlighted.
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Empty, Input, Select, Table, Tabs } from 'antd';
import toast from 'react-hot-toast';
import { Download, Search } from 'lucide-react';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { exportToCSV } from '@/lib/export';
import { apiError } from '@/components/record/recordApi';
import { DueDate, ErrorState, StatusTag, fmtDate } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import { CLASSIFICATION, COMMITMENT_STATE, fetchCommitmentExport, useCommitments, useInspectionOptions, type CommitmentFilters, type TrackedCommitment } from './api';

const TABS = [['OPEN', 'Open'], ['OVERDUE', 'Overdue'], ['DUE_SOON', 'Due within 14 days'], ['COMPLETED', 'Completed'], ['CANCELLED', 'Cancelled'], ['ALL', 'All']] as const;
const kind = (k: string) => (k === 'CORRECTIVE' ? 'Corrective' : 'Preventive');

export default function CommitmentTrackerPage() {
  const nav = useNavigate();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [exporting, setExporting] = useState(false);
  const tab = TABS.some(([k]) => k === params.get('status')) ? params.get('status')! : 'OPEN';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const { data: opts } = useInspectionOptions();

  const set = (changes: Record<string, string | undefined>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [key, value] of Object.entries(changes)) { if (value) n.set(key, value); else n.delete(key); }
      if (!('page' in changes)) n.delete('page');
      return n;
    }, { replace: true });

  const filters: CommitmentFilters = {
    status: tab, kind: params.get('kind') ?? undefined, authority: params.get('authority') ?? undefined, q: params.get('q') ?? undefined,
    mine: params.get('mine') === '1' ? 'true' : undefined, page, page_size: 25,
  };
  const { data, isLoading, isError, error, refetch, isFetching } = useCommitments(filters);
  const filtered = !!(filters.kind || filters.authority || filters.q || filters.mine);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { data: rows, capped } = await fetchCommitmentExport(filters);
      exportToCSV('inspection-commitments',
        ['Inspection', 'Title', 'Authority', 'Observation', 'Classification', 'Authority reference', 'Commitment', 'Type', 'Description', 'Owner', 'Due', 'Status', 'Completed', 'Completion note', 'CAPA'],
        rows.map((c) => [
          c.inspection.inspection_no, c.inspection.title, c.inspection.authority_label, c.observation.observation_no, c.observation.classification_name, c.observation.authority_reference,
          c.commitment_no, kind(c.kind), c.description, c.owner_name, fmtDate(c.due_at), COMMITMENT_STATE[c.state]?.label ?? c.state, c.completed_at ? fmtDate(c.completed_at) : '', c.completion_note, c.ticket?.number,
        ]));
      toast.success(capped ? 'Exported the first 5,000 commitments. Narrow the filters to export the rest.' : `Exported ${rows.length} ${rows.length === 1 ? 'commitment' : 'commitments'}`);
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
      </HeaderActions>

      <div className="rounded-lg border border-gray-200 bg-white">
        <Tabs
          activeKey={tab} onChange={(k) => set({ status: k === 'OPEN' ? undefined : k })} size="small" className="px-3" tabBarStyle={{ marginBottom: 0 }}
          items={TABS.map(([key, label]) => ({
            key,
            label: <span>{label}{data && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ${key === 'OVERDUE' && (data.counts.OVERDUE ?? 0) > 0 ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-600'}`}>{data.counts[key] ?? 0}</span>}</span>,
          }))}
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 px-3 py-2">
          <Input
            allowClear size="small" style={{ width: 260 }} prefix={<Search size={13} className="text-gray-400" />} placeholder="Commitment, inspection or CAPA number" aria-label="Search commitments"
            value={search} onChange={(e) => { setSearch(e.target.value); if (!e.target.value) set({ q: undefined }); }} onPressEnter={() => set({ q: search.trim() || undefined })}
          />
          <Select size="small" allowClear placeholder="Type" aria-label="Type" style={{ width: 130 }} value={filters.kind} onChange={(v) => set({ kind: v })} options={[{ value: 'CORRECTIVE', label: 'Corrective' }, { value: 'PREVENTIVE', label: 'Preventive' }]} />
          <Select size="small" allowClear placeholder="Authority" aria-label="Authority" style={{ width: 230 }} value={filters.authority} onChange={(v) => set({ authority: v })} options={(opts?.authorities ?? []).map((a) => ({ value: a.code, label: a.name }))} />
          <Select size="small" allowClear placeholder="More filters" aria-label="More filters" style={{ width: 150 }} value={filters.mine ? 'mine' : undefined} onChange={(v) => set({ mine: v === 'mine' ? '1' : undefined })} options={[{ value: 'mine', label: 'Owned by me' }]} />
          {filtered && <Button size="small" type="link" onClick={() => { setSearch(''); set({ kind: undefined, authority: undefined, q: undefined, mine: undefined }); }}>Clear filters</Button>}
          <span className="ml-auto text-[12px] text-gray-500">{data ? `${data.total} ${data.total === 1 ? 'commitment' : 'commitments'}` : ''}</span>
        </div>

        {isError ? (
          <div className="pb-10"><ErrorState error={error} what="The commitment tracker" onRetry={() => refetch()} /></div>
        ) : (
          <Table<TrackedCommitment>
            size="small" rowKey="id" loading={isLoading || isFetching} dataSource={data?.data ?? []} scroll={{ x: 1240 }}
            pagination={{ current: page, pageSize: 25, total: data?.total ?? 0, showSizeChanger: false, hideOnSinglePage: true, onChange: (p) => set({ page: p > 1 ? String(p) : undefined }) }}
            rowClassName={(c) => (c.state === 'OVERDUE' ? 'bg-red-50/40' : '')}
            onRow={(c) => ({ onClick: () => nav(`/inspections/${c.inspection.id}?tab=response`), onKeyDown: (e) => { if (e.key === 'Enter') nav(`/inspections/${c.inspection.id}?tab=response`); }, tabIndex: 0, style: { cursor: 'pointer' } })}
            locale={{
              emptyText: isLoading ? ' ' : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={filtered ? 'No commitments match these filters.' : tab === 'OVERDUE' ? 'No commitment is overdue.' : tab === 'OPEN' ? 'No open commitments.' : (data?.counts.ALL ?? 0) === 0 ? 'No commitments yet. They are added to an inspection under Response and commitments.' : 'No commitments here.'} />
              ),
            }}
            columns={[
              { title: 'Inspection', width: 140, fixed: 'left', render: (_, c) => <Link to={`/inspections/${c.inspection.id}?tab=response`} onClick={(e) => e.stopPropagation()} className="whitespace-nowrap font-medium text-blue-700 hover:underline" title={c.inspection.title}>{c.inspection.inspection_no}</Link> },
              { title: 'Authority', width: 190, ellipsis: true, render: (_, c) => c.inspection.authority_label },
              { title: 'Observation', width: 150, render: (_, c) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap">{c.observation.observation_no}<StatusTag tone={CLASSIFICATION[c.observation.classification]?.tone ?? 'neutral'}>{c.observation.classification_name}</StatusTag></span> },
              { title: 'Commitment', ellipsis: true, render: (_, c) => <span title={c.description}><span className="text-gray-500">{c.commitment_no}. {kind(c.kind)}: </span>{c.description}</span> },
              { title: 'Owner', width: 150, ellipsis: true, render: (_, c) => c.owner_name ?? <span className="text-gray-400">—</span> },
              { title: 'Due', width: 210, render: (_, c) => <span className="text-[12px]"><DueDate date={c.due_at} late={c.state === 'OVERDUE'} done={c.status !== 'OPEN'} /></span> },
              { title: 'Status', width: 110, render: (_, c) => <StatusTag tone={COMMITMENT_STATE[c.state]?.tone ?? 'neutral'}>{COMMITMENT_STATE[c.state]?.label ?? c.state}</StatusTag> },
              { title: 'CAPA', width: 120, render: (_, c) => (c.ticket ? <Link to={`/tickets/${c.ticket.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-blue-700 hover:underline">{c.ticket.number ?? 'Open'}</Link> : <span className="text-gray-400">—</span>) },
            ]}
          />
        )}
      </div>
    </div>
  );
}
