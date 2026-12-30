import { formatDateTime } from '@/lib/utils';
import { useState } from 'react';
import { DatePicker, Input, Select, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { Dayjs } from 'dayjs';
import { ShieldCheck, History, ArrowRight } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { useHasPermission } from '@/stores/authStore';
import PeriodicReviewSection from './PeriodicReviewSection';
import {
  useAuditReview,
  useAuditEntityTypes,
  type AuditEntry,
} from '@/lib/api/limsAnalytics';
import { usePageFilter } from '@/store/usePageFilter';
import PageToolbar from '@/components/layout/PageToolbar';
import FilterBar, { FilterField } from '@/components/shared/FilterBar';

const { RangePicker } = DatePicker;

const ACTIONS = ['CREATE', 'UPDATE', 'DELETE', 'TRANSITION', 'SIGN', 'REVIEW'];
const ACTION_COLOR: Record<string, string> = {
  CREATE: 'green',
  UPDATE: 'blue',
  DELETE: 'red',
  TRANSITION: 'geekblue',
  SIGN: 'purple',
  REVIEW: 'gold',
};

const PAGE_SIZE = 10;

export default function DataReviewPage() {
  const canRead = useHasPermission('data_review.read');

  const [entityType, setEntityType] = usePageFilter<string | undefined>('lims.data-review', 'entityType', undefined);
  const [action, setAction] = usePageFilter<string | undefined>('lims.data-review', 'action', undefined);
  const [user, setUser] = usePageFilter<string>('lims.data-review', 'user', '');
  const [search, setSearch] = usePageFilter<string>('lims.data-review', 'search', '');
  const [range, setRange] = usePageFilter<[Dayjs | null, Dayjs | null] | null>('lims.data-review', 'range', null);
  const [page, setPage] = useState(1);

  const from = range?.[0]?.startOf('day').toISOString();
  const to = range?.[1]?.endOf('day').toISOString();

  const { data: entityTypes } = useAuditEntityTypes();
  const { data, isLoading } = useAuditReview({
    entity_type: entityType,
    action,
    user: user || undefined,
    search: search || undefined,
    from,
    to,
    page,
    page_size: PAGE_SIZE,
  });

  const resetPage = () => setPage(1);

  if (!canRead) {
    return (
      <PageContainer>
        <PageToolbar icon={ShieldCheck} title="Data Review" />
        <div className="bg-white rounded-xl border border-gray-200 py-16 text-center">
          <ShieldCheck size={32} className="mx-auto text-gray-300 mb-3" />
          <div className="text-sm font-medium text-gray-700">No access to the audit trail</div>
          <div className="text-xs text-gray-400 mt-1">
            You need the <code className="font-mono">data_review.read</code> permission to view this page.
          </div>
        </div>
      </PageContainer>
    );
  }

  const rows = data?.data ?? [];

  const columns: ColumnsType<AuditEntry> = [
    {
      title: 'Time',
      dataIndex: 'created_at',
      width: 160,
      render: (v: string) => (
        <span className="text-xs text-gray-600 whitespace-nowrap">{formatDateTime(v)}</span>
      ),
    },
    {
      title: 'Entity',
      width: 180,
      render: (_: unknown, r) => (
        <div className="min-w-0">
          <div className="text-xs font-medium text-gray-800">{r.entity_type}</div>
          <div className="text-[11px] font-mono text-gray-400 truncate" title={r.entity_id}>
            {r.entity_id?.slice(0, 8)}
          </div>
        </div>
      ),
    },
    {
      title: 'Action',
      dataIndex: 'action',
      width: 120,
      render: (v: string) => <Tag color={ACTION_COLOR[v] ?? 'default'}>{v}</Tag>,
    },
    {
      title: 'Field',
      dataIndex: 'field',
      width: 140,
      render: (v: string | null) => (v ? <span className="text-xs font-mono text-gray-600">{v}</span> : <span className="text-gray-300">—</span>),
    },
    {
      title: 'Change',
      render: (_: unknown, r) => {
        if (r.old_value == null && r.new_value == null) return <span className="text-gray-300">—</span>;
        return (
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-red-600 line-through truncate max-w-[160px]" title={r.old_value ?? ''}>
              {r.old_value ?? '∅'}
            </span>
            <ArrowRight size={12} className="text-gray-400 shrink-0" />
            <span className="text-emerald-700 truncate max-w-[160px]" title={r.new_value ?? ''}>
              {r.new_value ?? '∅'}
            </span>
          </div>
        );
      },
    },
    {
      title: 'Reason',
      dataIndex: 'reason',
      ellipsis: true,
      render: (v: string | null) => (v ? <span className="text-xs text-gray-600">{v}</span> : <span className="text-gray-300">—</span>),
    },
    {
      title: 'User',
      dataIndex: 'user_name',
      width: 150,
      render: (v: string | null) => <span className="text-xs text-gray-700">{v ?? 'System'}</span>,
    },
  ];

  return (
    <PageContainer>
      <PageToolbar icon={ShieldCheck} title="Data Review" description="Immutable record of every change across LIMS entities.">
        <FilterBar
          inline title="Filter the entries" searchPlaceholder="Search entries"
          search={search} onSearchChange={(v) => { setSearch(v); resetPage(); }}
          activeCount={[entityType, action, user, range?.[0]].filter(Boolean).length}
          onClear={() => { setEntityType(undefined); setAction(undefined); setUser(''); setRange(null); resetPage(); }}
        >
          <FilterField label="Record type">
            <Select
              value={entityType}
              onChange={(v) => { setEntityType(v); resetPage(); }}
              allowClear
              placeholder="All entities"
              style={{ width: '100%' }}
              showSearch
              optionFilterProp="label"
              options={(entityTypes?.data ?? []).map((t) => ({ value: t, label: t }))}
            />
          </FilterField>
          <FilterField label="Action">
            <Select
              value={action}
              onChange={(v) => { setAction(v); resetPage(); }}
              allowClear
              placeholder="All actions"
              style={{ width: '100%' }}
              options={ACTIONS.map((a) => ({ value: a, label: a }))}
            />
          </FilterField>
          <FilterField label="User">
            <Input
              placeholder="Name"
              value={user}
              onChange={(e) => { setUser(e.target.value); resetPage(); }}
              allowClear
            />
          </FilterField>
          <FilterField label="Date">
            <RangePicker
              className="w-full"
              value={range ?? undefined}
              onChange={(v) => { setRange(v as [Dayjs | null, Dayjs | null] | null); resetPage(); }}
            />
          </FilterField>
        </FilterBar>
      </PageToolbar>

      <PeriodicReviewSection />

      <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><History size={15} className="text-gray-500" />Audit trail entries</h3>

      <Table<AuditEntry>
        size="small"
        rowKey="id"
        loading={isLoading}
        dataSource={rows}
        columns={columns}
        pagination={{
          current: data?.page ?? page,
          pageSize: data?.page_size ?? PAGE_SIZE,
          total: data?.total ?? 0,
          showSizeChanger: false,
          showTotal: (t) => `${t} entries`,
          onChange: (p) => setPage(p),
        }}
      />
    </PageContainer>
  );
}

