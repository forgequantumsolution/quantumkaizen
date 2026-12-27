// Column register: filters on one line, chips for what needs attention, export.
// Until the database migration of this feature is applied the server answers
// 503; the earlier Columns screen is shown then, so nothing that worked stops.
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Empty, Input, Select, Table } from 'antd';
import toast from 'react-hot-toast';
import { Activity, AlertTriangle, Cylinder, Download, Plus, Search, Settings2 } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { exportToCSV } from '@/lib/export';
import { apiStatus } from '@/components/record/recordApi';
import { ErrorState, fmtDate, options } from '@/components/record/RecordParts';
import { useHasPermission } from '@/stores/authStore';
import LegacyColumnsPage from '../resources/ColumnsPage';
import ColumnFormDrawer from './ColumnFormDrawer';
import ColumnSettingsDrawer from './ColumnSettingsDrawer';
import { ColumnTags, LifeGauge } from './ColumnParts';
import { COLUMN_TYPES, PHASES, PHASE_LABEL, STATUS, STATUSES, useColumns, type Column, type ListFilters } from './api';

const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s, STATUS[s].label]));

export default function ColumnListPage() {
  const nav = useNavigate();
  const canCreate = useHasPermission('lab_column.create');
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [formOpen, setFormOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const set = (changes: Record<string, string | undefined>) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      for (const [key, value] of Object.entries(changes)) { if (value) n.set(key, value); else n.delete(key); }
      return n;
    }, { replace: true });

  const filters: ListFilters = {
    q: params.get('q') ?? undefined, status: params.get('status') ?? undefined, phase: params.get('phase') ?? undefined, column_type: params.get('type') ?? undefined,
    dedication: params.get('dedication') ?? undefined, instrument_id: params.get('instrument') ?? undefined,
    near_end_of_life: params.get('life') === '1' ? 'true' : undefined, flagged: params.get('flagged') === '1' ? 'true' : undefined,
  };
  const { data, isLoading, isFetching, isError, error, refetch } = useColumns(filters);
  const filtered = Object.values(filters).some(Boolean);
  const rows = data?.data ?? [];

  if (isError && apiStatus(error) === 503) {
    return (
      <>
        <div className="px-6 pt-4">
          <Alert
            type="info" showIcon message="The column usage log is not set up yet"
            description="Dedication, life limits, performance trends and the usage log need a database migration that has not been applied. Until then this is the earlier column register."
          />
        </div>
        <LegacyColumnsPage />
      </>
    );
  }

  const exportCsv = () => {
    exportToCSV('chromatography-columns',
      ['Column', 'Status', 'Type', 'Stationary phase', 'Chemistry', 'Dimensions', 'Manufacturer', 'Part number', 'Serial number', 'Lot', 'Received', 'Dedicated to', 'Instrument', 'Injections', 'Maximum injections', 'Age (months)', 'Maximum age (months)', 'Life used (%)', 'Performance flagged', 'Storage solvent', 'Storage location'],
      rows.map((c) => [
        c.code, c.status_name, c.column_type, c.phase_name, c.chemistry, c.dimensions, c.manufacturer, c.part_no, c.serial_no, c.lot_no, c.received_at ? fmtDate(c.received_at) : '',
        c.dedicated_to.join('; '), c.instrument_code, c.injections, c.max_injections, c.life.age_months, c.max_age_months, c.life.life_pct, c.performance_flagged ? c.performance_reasons.join('; ') : 'No',
        c.storage_solvent, c.storage_location,
      ]));
    toast.success(`Exported ${rows.length} ${rows.length === 1 ? 'column' : 'columns'}`);
  };

  const chip = (key: 'life' | 'flagged', label: string, count: number, Icon: typeof Activity, tone: string) => {
    const on = params.get(key) === '1';
    return (
      <button
        type="button" aria-pressed={on} onClick={() => set({ [key]: on ? undefined : '1' })}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition ${on ? `${tone} border-current` : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'}`}
      >
        <Icon size={12} aria-hidden />{label}
        <span className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${count > 0 ? (on ? 'bg-white/70' : tone) : 'bg-gray-100 text-gray-500'}`}>{count}</span>
      </button>
    );
  };

  return (
    <PageContainer>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900"><Cylinder size={22} className="text-gray-500" />Columns</h1>
          <p className="mt-0.5 text-xs text-gray-500">Chromatography columns: what each is dedicated to, how much of its life is used, and how it is performing.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button icon={<Settings2 size={14} />} onClick={() => setSettingsOpen(true)}>Settings</Button>
          <Button icon={<Download size={14} />} onClick={exportCsv} disabled={!rows.length}>Export</Button>
          {canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => setFormOpen(true)}>Register a column</Button>}
        </div>
      </div>

      <div className="rounded-lg border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <Input
            allowClear size="small" style={{ width: 230 }} prefix={<Search size={13} className="text-gray-400" />} placeholder="Code, serial, chemistry or product" aria-label="Search columns"
            value={search} onChange={(e) => { setSearch(e.target.value); if (!e.target.value) set({ q: undefined }); }} onPressEnter={() => set({ q: search.trim() || undefined })}
          />
          <Select size="small" allowClear placeholder="Status" aria-label="Status" style={{ width: 160 }} value={filters.status} onChange={(v) => set({ status: v })} options={options(STATUSES, STATUS_LABEL)} />
          <Select size="small" allowClear showSearch optionFilterProp="label" placeholder="Stationary phase" aria-label="Stationary phase" style={{ width: 180 }} value={filters.phase} onChange={(v) => set({ phase: v })} options={options(PHASES, PHASE_LABEL)} />
          <Select size="small" allowClear placeholder="Type" aria-label="Type" style={{ width: 100 }} value={filters.column_type} onChange={(v) => set({ type: v })} options={COLUMN_TYPES.map((t) => ({ value: t, label: t }))} />
          <Select size="small" allowClear placeholder="Dedication" aria-label="Dedication" style={{ width: 150 }} value={filters.dedication} onChange={(v) => set({ dedication: v })} options={[{ value: 'DEDICATED', label: 'Dedicated' }, { value: 'GENERAL', label: 'General purpose' }]} />
          <Select size="small" allowClear showSearch optionFilterProp="label" placeholder="Instrument" aria-label="Instrument" style={{ width: 150 }} value={filters.instrument_id} onChange={(v) => set({ instrument: v })} options={(data?.instruments ?? []).map((i) => ({ value: i.id, label: i.code }))} />
          {chip('life', 'End of life near', data?.counts.near_end_of_life ?? 0, AlertTriangle, 'bg-amber-50 text-amber-800')}
          {chip('flagged', 'Performance flagged', data?.counts.flagged ?? 0, Activity, 'bg-red-50 text-red-700')}
          {filtered && <Button size="small" type="link" onClick={() => { setSearch(''); setParams({}, { replace: true }); }}>Clear filters</Button>}
          <span className="ml-auto text-[12px] text-gray-500">{data ? `${rows.length} of ${data.counts.all} ${data.counts.all === 1 ? 'column' : 'columns'}` : ''}</span>
        </div>

        {isError ? (
          <div className="pb-10"><ErrorState error={error} what="The column register" onRetry={() => refetch()} /></div>
        ) : (
          <Table<Column>
            size="small" rowKey="id" loading={isLoading || isFetching} dataSource={rows} scroll={{ x: 1090 }} pagination={{ pageSize: 25, showSizeChanger: false, hideOnSinglePage: true }}
            onRow={(c) => ({ onClick: () => nav(`/lims/resources/columns/${c.id}`), onKeyDown: (e) => { if (e.key === 'Enter') nav(`/lims/resources/columns/${c.id}`); }, tabIndex: 0, style: { cursor: 'pointer' } })}
            locale={{
              emptyText: isLoading ? ' ' : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={filtered ? 'No columns match these filters.' : 'No columns registered yet.'}>
                  {!filtered && canCreate && <Button type="primary" onClick={() => setFormOpen(true)}>Register the first column</Button>}
                </Empty>
              ),
            }}
            columns={[
              { title: 'Column', width: 125, fixed: 'left', render: (_, c) => <span className="whitespace-nowrap font-medium text-blue-700">{c.code}</span> },
              {
                title: 'Chemistry', width: 170,
                render: (_, c) => <div><div className="text-gray-900">{c.chemistry} <span className="text-gray-500">· {c.column_type}</span></div>{c.dimensions && <div className="text-[11px] text-gray-500">{c.dimensions}</div>}</div>,
              },
              { title: 'Serial number', width: 115, render: (_, c) => <span className="font-mono text-xs">{c.serial_no}</span> },
              { title: 'Dedicated to', width: 135, render: (_, c) => (c.dedicated_to.length ? <span className="text-[12px] text-gray-800">{c.dedicated_to.join('; ')}</span> : <span className="text-gray-400">General purpose</span>) },
              { title: 'Instrument', width: 100, render: (_, c) => c.instrument_code ?? <span className="text-gray-400">—</span> },
              { title: 'Life used', width: 185, render: (_, c) => <LifeGauge column={c} compact /> },
              { title: 'Last used', width: 100, render: (_, c) => (c.last_used_at ? <span className="whitespace-nowrap">{fmtDate(c.last_used_at)}</span> : <span className="text-gray-400">Never</span>) },
              { title: 'Status', width: 160, render: (_, c) => <ColumnTags column={c} /> },
            ]}
          />
        )}
      </div>

      <ColumnFormDrawer open={formOpen} onClose={() => setFormOpen(false)} onSaved={(c) => nav(`/lims/resources/columns/${c.id}`)} />
      <ColumnSettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </PageContainer>
  );
}
