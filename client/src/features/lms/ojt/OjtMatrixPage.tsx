// On-the-job training matrix: people × tasks with a status chip in each cell,
// who must qualify (requirements by role, department or person), and the
// list of all qualification records. Each can be exported.
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, InputNumber, Input, Modal, Select, Switch, Table, Tabs, Tooltip } from 'antd';
import toast from 'react-hot-toast';
import { Download, Plus, Search, Users } from 'lucide-react';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { exportToCSV } from '@/lib/export';
import { F } from '@/features/lims/resources/shared';
import { apiError } from '@/components/record/recordApi';
import { DueDate, ErrorState, Loading, StatusTag, fmtDate } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import {
  CELL, PERM, STATUS, STATUSES, TARGET, fetchQualificationExport, progressText, useOjtAction, useOjtMatrix, useQualifications, useRequirements,
  type CellState, type ListFilters, type MatrixData, type QualificationRow, type Requirement,
} from './api';
import { EmptyState, GxpTag, OjtStatusTag, ProgressBars, SinglePick } from './parts';

const LEGEND: CellState[] = ['QUALIFIED', 'EXPIRING', 'IN_TRAINING', 'AWAITING_ASSESSMENT', 'PREREQUISITES_PENDING', 'NOT_STARTED', 'REQUIRED', 'EXPIRED', 'DISQUALIFIED'];

// ─────────────────────────── Matrix ───────────────────────────

function Matrix({ data }: { data: MatrixData }) {
  if (!data.tasks.length) return <EmptyState title="No task is in use yet" text="Create a task in the catalogue and approve it for use. It then appears here as a column." action={<Link to="/lms/ojt/tasks"><Button type="primary">Open the task catalogue</Button></Link>} />;
  if (!data.people.length) return <EmptyState title="No one to show" text="No person matches the filters, or no one has a requirement or a record yet." />;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-gray-600">
        {LEGEND.map((s) => <span key={s} className="inline-flex items-center gap-1.5"><StatusTag tone={CELL[s].tone}>{CELL[s].short}</StatusTag><span className="tabular-nums">{data.totals[s] ?? 0}</span></span>)}
        <span className="text-gray-400">An empty cell means the task is not required for that person.</span>
      </div>
      {data.capped && <p className="text-[12px] text-amber-700">Only the first 500 people are shown. Choose a department to see the rest.</p>}
      <div className="max-h-[calc(100vh-19rem)] overflow-auto rounded-lg border border-gray-200 bg-white">
        <table className="border-separate border-spacing-0 text-[12px]">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 top-0 z-20 min-w-[220px] border-b border-r border-gray-200 bg-gray-50 px-3 py-2 text-left font-semibold text-gray-700">Person</th>
              {data.tasks.map((t) => (
                <th key={t.code} scope="col" className="sticky top-0 z-10 w-[132px] min-w-[132px] border-b border-gray-200 bg-gray-50 px-2 py-2 text-left align-bottom font-medium text-gray-700" title={`${t.code} ${t.title}${t.gxp_critical ? ' (GxP critical)' : ''}`}>
                  <span className="line-clamp-2 leading-tight">{t.title}</span>
                  <span className="mt-0.5 block text-[10.5px] font-normal text-gray-500">{t.code}{t.gxp_critical ? ' · GxP' : ''}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.people.map((p) => (
              <tr key={p.id} className="hover:bg-gray-50/60">
                <th scope="row" className="sticky left-0 z-10 border-b border-r border-gray-100 bg-white px-3 py-1.5 text-left font-normal">
                  <div className="truncate font-medium text-gray-900">{p.name}</div>
                  <div className="truncate text-[11px] text-gray-500">{[p.department_name, p.role_name].filter(Boolean).join(' · ') || 'No department'}</div>
                </th>
                {data.tasks.map((t) => {
                  const c = p.cells[t.code];
                  if (!c) return <td key={t.code} className="border-b border-gray-100 px-2 py-1.5" />;
                  const chip = <StatusTag tone={CELL[c.state].tone} title={`${CELL[c.state].label}${c.expires_at ? `, valid until ${fmtDate(c.expires_at)}` : ''}${c.required ? ' · required' : ''}`}>{CELL[c.state].short}</StatusTag>;
                  return <td key={t.code} className="border-b border-gray-100 px-2 py-1.5">{c.qualification_id ? <Link to={`/lms/ojt/qualifications/${c.qualification_id}`}>{chip}</Link> : chip}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const exportMatrix = (data: MatrixData) =>
  exportToCSV('on-the-job-training-matrix', ['Person', 'Employee number', 'Department', 'Role', ...data.tasks.map((t) => `${t.code} ${t.title}`)],
    data.people.map((p) => [p.name, p.employee_id, p.department_name, p.role_name, ...data.tasks.map((t) => { const c = p.cells[t.code]; return c ? `${CELL[c.state].label}${c.expires_at ? ` (until ${fmtDate(c.expires_at)})` : ''}` : ''; })]));

// ─────────────────────────── Requirements ───────────────────────────

function Requirements({ canWrite }: { canWrite: boolean }) {
  const { data, isLoading, isError, error, refetch } = useRequirements();
  const action = useOjtAction<{ created?: number }>();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<{ task_id: string | null; task_code: string | null; target_type: 'ROLE' | 'DEPARTMENT' | 'USER'; target_id: string | null; due_within_days: number | null }>({ task_id: null, task_code: null, target_type: 'DEPARTMENT', target_id: null, due_within_days: 60 });
  const fail = (e: unknown) => toast.error(apiError(e, 'The change could not be saved.'));
  if (isLoading) return <Loading label="Loading the requirements" />;
  if (isError || !data) return <ErrorState error={error} what="The requirements" onRetry={() => refetch()} />;
  const kind = form.target_type === 'ROLE' ? 'roles' : form.target_type === 'DEPARTMENT' ? 'departments' : 'users';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-[13px] text-gray-600">A requirement says who must hold a task: everyone in a role or a department, or one person. It shows on the matrix at once; "Open records" creates the qualification record for each person who has none.</p>
        {canWrite && <Button size="small" icon={<Users size={13} />} loading={action.isPending} disabled={!data.data.some((r) => r.is_active)}
          onClick={() => action.mutate({ method: 'post', path: '/requirements/apply' }, { onSuccess: (r) => toast.success(r.created ? `Opened ${r.created} qualification ${r.created === 1 ? 'record' : 'records'}` : 'Everyone already has a record'), onError: fail })}>Open records</Button>}
        {canWrite && <Button size="small" type="primary" icon={<Plus size={13} />} onClick={() => setAdding(true)}>Add a requirement</Button>}
      </div>
      {data.data.length === 0 ? <EmptyState title="No requirement set yet" text="Until a task is required for a role, a department or a person, the matrix shows only the records that were assigned by hand." action={canWrite ? <Button type="primary" icon={<Plus size={13} />} onClick={() => setAdding(true)}>Add the first requirement</Button> : undefined} /> : (
        <Table<Requirement> size="small" rowKey="id" dataSource={data.data} pagination={{ pageSize: 25, hideOnSinglePage: true }} scroll={{ x: 760 }} className="rounded-lg border border-gray-200 bg-white"
          columns={[
            { title: 'Task', render: (_, r) => <span><span className="font-medium text-gray-900">{r.task_title ?? r.task_code}</span><span className="ml-1.5 text-gray-500">{r.task_code}</span>{r.task_status && r.task_status !== 'ACTIVE' && <span className="ml-1.5"><StatusTag tone="neutral">Task not in use</StatusTag></span>}</span> },
            { title: 'Required for', render: (_, r) => `${TARGET[r.target_type] ?? r.target_type}: ${r.target_name}` },
            { title: 'Due', width: 170, render: (_, r) => (r.due_within_days ? `${r.due_within_days} days after assignment` : 'No due date') },
            { title: 'In force', width: 100, render: (_, r) => <Switch size="small" checked={r.is_active} disabled={!canWrite || action.isPending} aria-label={`Requirement in force for ${r.target_name}`} onChange={(v) => action.mutate({ method: 'put', path: `/requirements/${r.id}`, body: { is_active: v } }, { onError: fail })} /> },
          ]} />
      )}
      <Modal open={adding} title="Add a requirement" okText="Add" destroyOnHidden okButtonProps={{ disabled: !form.task_code || !form.target_id, loading: action.isPending }} onCancel={() => setAdding(false)}
        onOk={() => action.mutate({ method: 'post', path: '/requirements', body: { task_code: form.task_code, target_type: form.target_type, target_id: form.target_id, due_within_days: form.due_within_days } }, { onSuccess: () => { toast.success('Requirement added'); setAdding(false); setForm({ ...form, target_id: null }); }, onError: fail })}>
        <div className="space-y-3 pt-1">
          <F label="Task *"><SinglePick kind="tasks" value={form.task_id} placeholder="Choose a task in use" onChange={(v, o) => setForm({ ...form, task_id: v, task_code: o?.number ?? null })} /></F>
          <div className="grid grid-cols-3 gap-3">
            <F label="Required for *"><Select className="w-full" value={form.target_type} onChange={(v) => setForm({ ...form, target_type: v, target_id: null })} options={Object.entries(TARGET).map(([value, label]) => ({ value, label }))} /></F>
            <div className="col-span-2"><F label={`${TARGET[form.target_type]} *`}><SinglePick key={kind} kind={kind} value={form.target_id} placeholder="Choose" onChange={(v) => setForm({ ...form, target_id: v })} /></F></div>
          </div>
          <F label="Due within (days)" hint="Counted from the day the record is opened. Empty for no due date."><InputNumber className="w-full" min={1} max={730} precision={0} value={form.due_within_days} onChange={(v) => setForm({ ...form, due_within_days: v })} /></F>
        </div>
      </Modal>
    </div>
  );
}

// ─────────────────────────── Records ───────────────────────────

const VIEWS: [string, string][] = [['ALL', 'All'], ...STATUSES.map((s) => [s, STATUS[s].label] as [string, string]), ['EXPIRING', 'Expiring in 60 days'], ['OVERDUE', 'Overdue']];

function Records({ canExport }: { canExport: boolean }) {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [exporting, setExporting] = useState(false);
  const view = VIEWS.some(([k]) => k === params.get('view')) ? params.get('view')! : 'ALL';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const set = (changes: Record<string, string | undefined>) =>
    setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(changes)) { if (v) n.set(k, v); else n.delete(k); } if (!('page' in changes)) n.delete('page'); return n; }, { replace: true });
  const filters: ListFilters = {
    status: view !== 'ALL' && view !== 'EXPIRING' && view !== 'OVERDUE' ? view : undefined, expiring_days: view === 'EXPIRING' ? 60 : undefined, overdue: view === 'OVERDUE' ? 'true' : undefined,
    department_id: params.get('department') ?? undefined, q: params.get('q') ?? undefined, page, page_size: 25,
  };
  const { data, isLoading, isError, error, refetch, isFetching } = useQualifications(filters);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { data: rows, capped } = await fetchQualificationExport(filters);
      exportToCSV('task-qualifications', ['Record', 'Person', 'Department', 'Task code', 'Task', 'Task version', 'GxP critical', 'Status', 'Progress', 'Due', 'Qualified', 'Valid until', 'Supervisor'],
        rows.map((r) => [r.qualification_no, r.user_name, r.department_name, r.task_code, r.task_title, r.task_version, r.gxp_critical ? 'Yes' : 'No', r.status_name, progressText(r.progress), r.due_date ? fmtDate(r.due_date) : '', r.qualified_at ? fmtDate(r.qualified_at) : '', r.expires_at ? fmtDate(r.expires_at) : '', r.supervisor_name]));
      toast.success(capped ? 'Exported the first 5,000 records. Narrow the filters to export the rest.' : `Exported ${rows.length} ${rows.length === 1 ? 'record' : 'records'}`);
    } catch (e) {
      toast.error(apiError(e, 'The export failed.'));
    } finally {
      setExporting(false);
    }
  };

  if (isError) return <ErrorState error={error} what="The qualification records" onRetry={() => refetch()} />;
  return (
    <div className="rounded-lg border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <Input allowClear size="small" style={{ width: 250 }} prefix={<Search size={13} className="text-gray-400" />} placeholder="Person, record number or task" aria-label="Search records"
          value={search} onChange={(e) => { setSearch(e.target.value); if (!e.target.value) set({ q: undefined }); }} onPressEnter={() => set({ q: search.trim() || undefined })} />
        <Select size="small" style={{ width: 210 }} aria-label="Show" value={view} onChange={(v) => set({ view: v === 'ALL' ? undefined : v })} options={VIEWS.map(([value, label]) => ({ value, label }))} />
        <div style={{ width: 200 }}><SinglePick size="small" kind="departments" value={filters.department_id} onChange={(v) => set({ department: v ?? undefined })} placeholder="Department" /></div>
        <span className="ml-auto text-[12px] text-gray-500">{data ? `${data.total} ${data.total === 1 ? 'record' : 'records'}` : ''}</span>
        {canExport && <Button size="small" icon={<Download size={13} />} loading={exporting} disabled={!data?.total} onClick={exportCsv}>Export</Button>}
      </div>
      {isLoading ? <Loading label="Loading the qualification records" /> : !data?.total ? (
        <div className="border-t border-gray-100 p-4"><EmptyState title="No qualification record here" text="Assign a task from the task catalogue, or open records from the requirements. Change the filters to see other records." /></div>
      ) : (
        <Table<QualificationRow>
          size="small" rowKey="id" dataSource={data.data} loading={isFetching} scroll={{ x: 1080 }}
          pagination={{ current: page, pageSize: 25, total: data.total, showSizeChanger: false, onChange: (p) => set({ page: p > 1 ? String(p) : undefined }) }}
          onRow={(r) => ({ onClick: () => nav(`/lms/ojt/qualifications/${r.id}`), className: 'cursor-pointer' })}
          columns={[
            { title: 'Record', dataIndex: 'qualification_no', width: 150, render: (v: string) => <span className="font-medium text-gray-900">{v}</span> },
            { title: 'Person', width: 200, render: (_, r) => <div><div>{r.user_name}</div><div className="text-[11px] text-gray-500">{r.department_name ?? 'No department'}</div></div> },
            { title: 'Task', render: (_, r) => <div className="flex flex-wrap items-center gap-2"><span>{r.task_title}</span>{r.gxp_critical && <GxpTag />}</div> },
            { title: 'Status', width: 170, render: (_, r) => <OjtStatusTag status={r.status} /> },
            { title: 'Progress', width: 200, render: (_, r) => <ProgressBars p={r.progress} compact /> },
            { title: 'Due / valid until', width: 230, render: (_, r) => (r.status === 'QUALIFIED' ? (r.expires_at ? <DueDate date={r.expires_at} /> : 'No expiry') : ['EXPIRED', 'DISQUALIFIED'].includes(r.status) ? fmtDate(r.expires_at ?? r.disqualified_at) : <DueDate date={r.due_date} late={r.overdue} />) },
          ]}
        />
      )}
    </div>
  );
}

// ─────────────────────────── Page ───────────────────────────

export default function OjtMatrixPage() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useSearchParams();
  const tab = ['matrix', 'requirements', 'records'].includes(params.get('tab') ?? '') ? params.get('tab')! : 'matrix';
  const department = params.get('department') ?? undefined;
  const everyone = params.get('everyone') === '1';
  const matrix = useOjtMatrix({ department_id: department, only_involved: everyone ? undefined : 'true' });
  const set = (changes: Record<string, string | undefined>) =>
    setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(changes)) { if (v) n.set(k, v); else n.delete(k); } return n; }, { replace: true });

  const matrixTab = matrix.isLoading ? <Loading label="Loading the matrix" /> : matrix.isError || !matrix.data ? <ErrorState error={matrix.error} what="The matrix" onRetry={() => matrix.refetch()} /> : (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div style={{ width: 220 }}><SinglePick size="small" kind="departments" value={department} onChange={(v) => set({ department: v ?? undefined })} placeholder="All departments" /></div>
        <label className="inline-flex items-center gap-2 text-[12px] text-gray-700"><Switch size="small" checked={everyone} onChange={(v) => set({ everyone: v ? '1' : undefined })} />Show people with nothing required</label>
        <span className="ml-auto text-[12px] text-gray-500">{matrix.data.people.length} {matrix.data.people.length === 1 ? 'person' : 'people'} · {matrix.data.tasks.length} {matrix.data.tasks.length === 1 ? 'task' : 'tasks'}</span>
      </div>
      <Matrix data={matrix.data} />
    </div>
  );

  return (
    <div className="pb-6">
      <HeaderActions>
        {tab === 'matrix' && <Tooltip title="Download the matrix as shown"><Button size="small" icon={<Download size={13} />} disabled={!matrix.data?.people.length || !matrix.data.tasks.length} onClick={() => matrix.data && exportMatrix(matrix.data)}>Export</Button></Tooltip>}
      </HeaderActions>
      <Tabs
        size="small" activeKey={tab} onChange={(k) => setParams(k === 'matrix' ? {} : { tab: k }, { replace: true })}
        items={[
          { key: 'matrix', label: 'People and tasks', children: matrixTab },
          { key: 'requirements', label: 'Who must qualify', children: <Requirements canWrite={hasPermission(PERM.write)} /> },
          { key: 'records', label: 'All records', children: <Records canExport={hasPermission(PERM.report)} /> },
        ]}
        destroyOnHidden
      />
    </div>
  );
}
