import { formatDate } from '@/lib/utils';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Select, Table } from 'antd';
import { FlaskConical, Plus, Search } from 'lucide-react';
import StabilityStudyDrawer from './StabilityStudyDrawer';
import PageContainer from '@/components/layout/PageContainer';
import { useHasPermission } from '@/stores/authStore';
import {
  useStabilityStudies,
  STUDY_STATUS_BADGE, type StudySummary, type StudyStatus,
} from '@/lib/api/stability';

const STATUS_OPTIONS: StudyStatus[] = ['DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED'];
export default function StabilityListPage() {
  const nav = useNavigate();
  const canCreate = useHasPermission('stability.create');
  const [status, setStatus] = useState<StudyStatus | undefined>();
  const [search, setSearch] = useState('');
  const { data, isLoading } = useStabilityStudies({ status, search: search || undefined });
  const rows = data?.data ?? [];
  const [open, setOpen] = useState(false);

  return (
    <PageContainer>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><FlaskConical size={22} className="text-gray-500" />Stability Studies</h1>
          <p className="text-xs text-gray-500 mt-0.5">ICH Q1A stability protocols: conditions, time points, an approved protocol and the pull schedule generated from it.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={status} onChange={setStatus} allowClear placeholder="All statuses" style={{ width: 160 }}
            options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))} />
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none z-10" />
            <Input placeholder="Search code / title / product / batch…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" style={{ width: 280 }} />
          </div>
          {canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => setOpen(true)}>New Study</Button>}
        </div>
      </div>

      <Table<StudySummary>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }}
        onRow={(r) => ({ onClick: () => nav(`/lims/stability/${r.id}`), style: { cursor: 'pointer' } })}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 130, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Title', dataIndex: 'title', ellipsis: true, width: 300 },
          { title: 'Product', dataIndex: 'product_name', width: 200, ellipsis: true },
          { title: 'Batch', dataIndex: 'batch_no', width: 120, render: (v: string | null) => v ? <span className="font-mono">{v}</span> : '—' },
          {
            title: 'Status', width: 120,
            render: (_: unknown, r) => <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${STUDY_STATUS_BADGE[r.status]}`}>{r.status}</span>,
          },
          { title: 'Pulls', dataIndex: 'pull_count', width: 80, align: 'right' },
          { title: 'Started', width: 110, render: (_: unknown, r) => (r.start_date ? formatDate(r.start_date) : '—') },
        ]}
      />

      <StabilityStudyDrawer open={open} onClose={() => setOpen(false)} onDone={(created) => { setOpen(false); nav(`/lims/stability/${created.id}`); }} />
    </PageContainer>
  );
}
