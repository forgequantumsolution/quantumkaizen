import { useNavigate } from 'react-router-dom';
import { Button, Input, Select, Table } from 'antd';
import { TestTubes, Plus, Search } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { useHasPermission } from '@/stores/authStore';
import {
  useSamples, SAMPLE_STATUS_LABELS, type SampleSummary, type SampleStatus,
} from '@/lib/api/samples';
import { formatDate } from '@/lib/utils';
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

const PRIORITY_BADGE: Record<string, string> = {
  Low: 'bg-slate-100 text-slate-600 border-slate-200',
  Normal: 'bg-blue-50 text-blue-700 border-blue-200',
  High: 'bg-amber-50 text-amber-700 border-amber-200',
  Urgent: 'bg-red-50 text-red-700 border-red-200',
};

export default function SampleListPage() {
  const nav = useNavigate();
  const canCreate = useHasPermission('sample.create');
  const [status, setStatus] = usePageFilter<SampleStatus | undefined>('lims.sample', 'status', undefined);
  const [search, setSearch] = usePageFilter<string>('lims.sample', 'search', '');
  const { data, isLoading } = useSamples({ status, search: search || undefined });
  const rows = data?.data ?? [];

  return (
    <PageContainer>
      <PageToolbar
        icon={TestTubes} title="Sample Management"
        description="Register samples with a barcode and an unbroken chain of custody."
      >
        <Select value={status} onChange={setStatus} allowClear placeholder="All statuses" style={{ width: 160 }}
          options={Object.entries(SAMPLE_STATUS_LABELS).map(([v, label]) => ({ value: v, label }))} />
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none z-10" />
          <Input placeholder="Search no. / barcode / product / batch…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" style={{ width: 280 }} />
        </div>
        {canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => nav('/lims/samples/new')}>Register Sample</Button>}
      </PageToolbar>

      <Table<SampleSummary>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }}
        onRow={(r) => ({ onClick: () => nav(`/lims/samples/${r.id}`), style: { cursor: 'pointer' } })}
        columns={[
          { title: 'Sample No.', dataIndex: 'sample_number', width: 150, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'A.R. No.', dataIndex: 'ar_number', width: 150, render: (v: string | null | undefined) => v ? <span className="font-mono text-gray-800">{v}</span> : '—' },
          { title: 'Barcode', dataIndex: 'barcode', width: 150, render: (v: string | null) => v ? <span className="font-mono text-gray-600 text-xs">{v}</span> : '—' },
          { title: 'Product', dataIndex: 'product_name', ellipsis: true, width: 240 },
          { title: 'Batch', dataIndex: 'batch_no', width: 120, render: (v: string | null) => v ? <span className="font-mono">{v}</span> : '—' },
          { title: 'Type', dataIndex: 'sample_type', width: 140, render: (v: string | null) => v ?? '—' },
          {
            title: 'Priority', dataIndex: 'priority', width: 100,
            render: (v: string | null) => v ? <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${PRIORITY_BADGE[v] ?? 'bg-gray-100 text-gray-600 border-gray-200'}`}>{v}</span> : '—',
          },
          {
            title: 'Quantity', width: 110, align: 'right',
            render: (_: unknown, r) => r.quantity != null ? <span className="font-mono text-gray-700">{r.quantity}{r.unit ? ` ${r.unit}` : ''}</span> : '—',
          },
          { title: 'Aliquots', dataIndex: 'aliquot_count', width: 90, align: 'right' },
          {
            title: 'Status', width: 120,
            render: (_: unknown, r) => <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${STATUS_BADGE[r.status]}`}>{SAMPLE_STATUS_LABELS[r.status]}</span>,
          },
          {
            title: 'Due', width: 130,
            render: (_: unknown, r) => r.due_at
              ? <span className={isSampleOverdue(r) ? 'text-red-600 font-medium' : 'text-gray-700'}>{formatDate(r.due_at)}</span>
              : '—',
          },
          { title: 'Registered', width: 120, render: (_: unknown, r) => formatDate(r.created_at) },
        ]}
      />
    </PageContainer>
  );
}
