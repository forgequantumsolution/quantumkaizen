import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Select } from 'antd';
import type { ColumnType } from 'antd/es/table';
import { TestTubes, Plus, Search } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { useHasPermission } from '@/stores/authStore';
import {
  useSamples, SAMPLE_STATUS_LABELS, type SampleSummary, type SampleStatus, type SampleSortField,
} from '@/lib/api/samples';
import { formatDate } from '@/lib/utils';
import SampleRowActions from './SampleRowActions';
import ListTable from '@/components/shared/ListTable';
import PageToolbar from '@/components/layout/PageToolbar';
import { usePageFilter } from '@/store/usePageFilter';

export const STATUS_BADGE: Record<SampleStatus, string> = {
  REGISTERED: 'bg-gray-100 text-gray-700 border-gray-200',
  IN_TESTING: 'bg-blue-50 text-blue-700 border-blue-200',
  IN_REVIEW: 'bg-amber-50 text-amber-700 border-amber-200',
  RELEASED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
  CANCELLED: 'bg-slate-100 text-slate-500 border-slate-200',
};

/** Past its due date and still not released (or otherwise closed). */
export const isSampleOverdue = (s: Pick<SampleSummary, 'due_at' | 'status'>): boolean =>
  !!s.due_at && new Date(s.due_at).getTime() < Date.now() && s.status !== 'RELEASED' && s.status !== 'REJECTED' && s.status !== 'CANCELLED';

// Only raised priorities get colour, so they stand out from routine samples.
const PRIORITY_STYLE: Record<string, string> = { high: 'text-amber-700 font-medium', urgent: 'text-red-700 font-medium' };

/** Stored values mix cases ("NORMAL", "Finished Product"); show them all as "Normal", "Finished product". */
const sentenceCase = (v: string) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();

const isOpen = (s: SampleSummary) => s.status !== 'RELEASED' && s.status !== 'REJECTED' && s.status !== 'CANCELLED';

/** "(2 days)" since registration, shown while the sample is still open. */
function openFor(s: SampleSummary): string | null {
  if (!isOpen(s)) return null;
  const days = Math.floor((Date.now() - new Date(s.created_at).getTime()) / 86_400_000);
  return days < 1 ? null : `(${days} day${days === 1 ? '' : 's'})`;
}

const EMPTY = <span className="text-gray-300">—</span>;

// Every cell stays on one line, so all rows are the same height and a page always fits the window.
const COLUMNS: (ColumnType<SampleSummary> & { key: string })[] = [
  {
    key: 'sample_number', title: 'Sample No.', width: 150, sorter: true,
    render: (_, r) => <div className="font-mono text-blue-600 truncate" title={[r.sample_number, r.ar_number && `A.R. ${r.ar_number}`, r.barcode && `Barcode ${r.barcode}`].filter(Boolean).join(' · ')}>{r.sample_number}</div>,
  },
  {
    key: 'created_at', title: 'Registered Date', width: 175, sorter: true,
    render: (_, r) => <div className="text-gray-900 truncate">{formatDate(r.created_at)} <span className="text-gray-400 text-[13px]">{openFor(r)}</span></div>,
  },
  {
    key: 'product', title: 'Product', width: 230,
    render: (_, r) => <div className="text-blue-600 truncate" title={r.product_name}>{r.product_name || EMPTY}</div>,
  },
  {
    key: 'batch', title: 'Batch', width: 135,
    render: (_, r) => <div className="text-gray-900 truncate" title={r.batch_no ?? undefined}>{r.batch_no || EMPTY}</div>,
  },
  {
    key: 'type', title: 'Type', width: 135,
    render: (_, r) => <div className="text-gray-500 truncate">{r.sample_type ? sentenceCase(r.sample_type) : EMPTY}</div>,
  },
  {
    key: 'priority', title: 'Priority', dataIndex: 'priority', width: 90,
    render: (v: string | null) => v ? <span className={PRIORITY_STYLE[v.toLowerCase()] ?? 'text-gray-500'}>{sentenceCase(v)}</span> : EMPTY,
  },
  {
    key: 'status', title: 'Status', width: 115,
    render: (_, r) => <span className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full border whitespace-nowrap ${STATUS_BADGE[r.status]}`}>{SAMPLE_STATUS_LABELS[r.status]}</span>,
  },
  {
    key: 'due_at', title: 'Due Date', width: 125, sorter: true,
    render: (_, r) => r.due_at
      ? <div className={`truncate ${isSampleOverdue(r) ? 'text-red-600 font-medium' : 'text-gray-900'}`} title={isSampleOverdue(r) ? 'Overdue' : undefined}>{formatDate(r.due_at)}</div>
      : EMPTY,
  },
  {
    key: 'actions', title: 'Action', width: 145, align: 'center',
    render: (_, r) => <SampleRowActions sample={r} />,
  },
];

// On a narrow window these move into the row detail, in this order.
const HIDE_FIRST = ['Type', 'Registered Date', 'Batch'];

export default function SampleListPage() {
  const nav = useNavigate();
  const canCreate = useHasPermission('sample.create');
  const [status, setStatus] = usePageFilter<SampleStatus | undefined>('lims.sample', 'status', undefined);
  const [search, setSearch] = usePageFilter<string>('lims.sample', 'search', '');
  const [page, setPage] = usePageFilter<number>('lims.sample', 'page', 1);
  const [sortBy, setSortBy] = usePageFilter<SampleSortField | undefined>('lims.sample', 'sortBy', undefined);
  const [sortDir, setSortDir] = usePageFilter<'asc' | 'desc'>('lims.sample', 'sortDir', 'desc');
  const [pageSize, setPageSize] = useState(10); // the table reports how many rows fit
  const { data, isLoading, isPlaceholderData } = useSamples({ status, search: search || undefined, page, page_size: pageSize,
    ...(sortBy ? { sort_by: sortBy, sort_dir: sortDir } : {}),
  });
  const total = data?.total ?? 0;

  // Fewer pages than before (a taller window, a deleted sample): step back to the last one.
  useEffect(() => {
    if (data && !isPlaceholderData) {
      const last = Math.max(1, Math.ceil(total / pageSize));
      if (page > last) setPage(last);
    }
  }, [data, isPlaceholderData, total, pageSize, page, setPage]);

  const rows = data?.data ?? [];
  const columns = useMemo(() => COLUMNS.map((c) => c.sorter
    ? { ...c, sortOrder: c.key === sortBy ? (sortDir === 'asc' ? 'ascend' as const : 'descend' as const) : null }
    : c), [sortBy, sortDir]);

  return (
    <PageContainer>
      <PageToolbar
        icon={TestTubes} title="Sample Management"
        description="Register samples with a barcode and an unbroken chain of custody."
      >
        <Select value={status} onChange={(v) => { setStatus(v); setPage(1); }} allowClear placeholder="All statuses" style={{ width: 160 }}
          options={Object.entries(SAMPLE_STATUS_LABELS).map(([v, label]) => ({ value: v, label }))} />
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none z-10" />
          <Input placeholder="Search no. / barcode / product / batch…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className="pl-9" style={{ width: 210 }} />
        </div>
        {canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => nav('/lims/samples/new')}>Register Sample</Button>}
      </PageToolbar>

      <ListTable<SampleSummary>
        name="lims.samples" rowKey="id" loading={isLoading || isPlaceholderData} dataSource={rows} columns={columns}
        hideFirst={HIDE_FIRST} onPageSize={setPageSize}
        pagination={{ current: page, pageSize, total, onChange: setPage, showTotal: (n, [from, to]) => `${from}–${to} of ${n} samples` }}
        onChange={(_, __, sorter, { action }) => {
          if (action !== 'sort' || Array.isArray(sorter)) return;
          setSortBy(sorter.order ? sorter.columnKey as SampleSortField : undefined);
          setSortDir(sorter.order === 'ascend' ? 'asc' : 'desc');
          setPage(1);
        }}
        onRow={(r) => ({ onClick: () => nav(`/lims/samples/${r.id}`), style: { cursor: 'pointer' } })}
      />
    </PageContainer>
  );
}
