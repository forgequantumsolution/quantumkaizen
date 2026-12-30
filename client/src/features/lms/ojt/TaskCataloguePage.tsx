// Task (skill) catalogue: the tasks people qualify for. A row opens the task
// (checklist, rules, versions) with its actions: edit a draft, approve it for
// use, start a new version, retire, assign to people.
import { useState } from 'react';
import { Button, DatePicker, Drawer, Modal, Select, Table } from 'antd';
import type { Dayjs } from 'dayjs';
import toast from 'react-hot-toast';
import { Check, CopyPlus, Pencil, PenLine, Plus, UserPlus } from 'lucide-react';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import SignDialog from '@/features/lims/resources/SignDialog';
import { F } from '@/features/lims/resources/shared';
import { apiError } from '@/components/record/recordApi';
import { ErrorState, Field, Fields, Loading, ReasonModal, Section, StatusTag, fmtDate } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import { PERM, TASK_STATUS, useOjtAction, useTask, useTasks, type TaskDetail, type TaskRow } from './api';
import { EmptyState, GxpTag, MultiPick, SinglePick } from './parts';
import TaskEditorDrawer from './TaskEditorDrawer';
import FilterBar, { FilterField } from '@/components/shared/FilterBar';
import { useRememberedParams, useSearchText } from '@/store/useRememberedParams';

const TaskStatusTag = ({ status }: { status: string }) => <StatusTag tone={TASK_STATUS[status]?.tone ?? 'neutral'}>{TASK_STATUS[status]?.label ?? status}</StatusTag>;

function AssignModal({ task, open, onClose }: { task: TaskDetail; open: boolean; onClose: () => void }) {
  const [people, setPeople] = useState<string[]>([]);
  const [due, setDue] = useState<Dayjs | null>(null);
  const [supervisor, setSupervisor] = useState<string | null>(null);
  const assign = useOjtAction<{ created: number; skipped: { name: string; why: string }[] }>();
  const close = () => { setPeople([]); setDue(null); setSupervisor(null); onClose(); };
  const submit = () =>
    assign.mutate({ method: 'post', path: '/qualifications', body: { task_id: task.id, user_ids: people, due_date: due ? due.endOf('day').toISOString() : null, supervisor_id: supervisor } }, {
      onSuccess: (r) => {
        if (r.created) toast.success(`Assigned to ${r.created} ${r.created === 1 ? 'person' : 'people'}`);
        if (r.skipped.length) toast(`Not assigned: ${r.skipped.map((s) => `${s.name} ${s.why}`).join('; ')}`, { duration: 8000 });
        close();
      },
      onError: (e) => toast.error(apiError(e, 'The task could not be assigned.')),
    });
  return (
    <Modal open={open} title={`Assign: ${task.title}`} okText="Assign" okButtonProps={{ disabled: !people.length, loading: assign.isPending }} onOk={submit} onCancel={close} destroyOnHidden>
      <div className="space-y-3 pt-1">
        <p className="text-[13px] text-gray-600">Each person gets a qualification record for version {task.version}. A person already qualified or in progress is left as they are.</p>
        <F label="People *"><MultiPick kind="users" value={people} onChange={setPeople} placeholder="Choose people" /></F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Due date"><DatePicker className="w-full" value={due} onChange={setDue} disabledDate={(d) => d.isBefore(new Date(), 'day')} /></F>
          <F label="Supervisor" hint="Left empty, each person's manager."><SinglePick kind="users" value={supervisor} onChange={(v) => setSupervisor(v)} placeholder="Choose a person" /></F>
        </div>
      </div>
    </Modal>
  );
}

function TaskDrawer({ id, onClose, onOpen }: { id: string | null; onClose: () => void; onOpen: (id: string) => void }) {
  const { data: t, isLoading, isError, error, refetch } = useTask(id);
  const action = useOjtAction<TaskDetail>();
  const [editing, setEditing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const run = (path: string, body: unknown, ok: string, done?: (d: TaskDetail) => void) =>
    action.mutate({ method: 'post', path: `/tasks/${id}${path}`, body }, { onSuccess: (d) => { toast.success(ok); done?.(d); }, onError: (e) => toast.error(apiError(e, 'The change could not be saved.')) });

  return (
    <Drawer
      open={!!id} onClose={onClose} width={760} destroyOnHidden
      title={t ? <span className="flex flex-wrap items-center gap-2"><span>{t.code} · version {t.version}</span><TaskStatusTag status={t.status} />{t.gxp_critical && <GxpTag />}</span> : 'Task'}
      extra={t && (
        <div className="flex flex-wrap items-center gap-2">
          {t.can.edit && <Button size="small" icon={<Pencil size={12} />} onClick={() => setEditing(true)}>Edit draft</Button>}
          {t.can.publish && <Button size="small" type="primary" icon={<PenLine size={12} />} onClick={() => setSigning(true)}>Approve for use</Button>}
          {t.can.assign && <Button size="small" type="primary" icon={<UserPlus size={12} />} onClick={() => setAssigning(true)}>Assign</Button>}
          {t.can.new_version && <Button size="small" icon={<CopyPlus size={12} />} loading={action.isPending} onClick={() => run('/versions', {}, 'Draft of the next version created', (d) => onOpen(d.id))}>New version</Button>}
          {t.can.retire && <Button size="small" danger onClick={() => setRetiring(true)}>Retire</Button>}
        </div>
      )}
    >
      {isLoading ? <Loading label="Loading the task" /> : isError || !t ? <ErrorState error={error} what="The task" onRetry={() => refetch()} /> : (
        <div className="space-y-4">
          <div>
            <h2 className="text-base font-semibold text-gray-900">{t.title}</h2>
            {t.description && <p className="mt-1 whitespace-pre-wrap text-[13px] text-gray-700">{t.description}</p>}
          </div>
          <Section title="Rules">
            <Fields>
              <Field label="Department">{t.department_name}</Field>
              <Field label="Area">{t.area}</Field>
              <Field label="Valid for">{t.validity_months ? `${t.validity_months} months` : 'No expiry'}</Field>
              <Field label="To qualify">{`${t.required_observations} supervised ${t.required_observations === 1 ? 'observation' : 'observations'}${t.required_demonstrations ? `, then ${t.required_demonstrations} independent ${t.required_demonstrations === 1 ? 'demonstration' : 'demonstrations'}` : ''}`}</Field>
              <Field label="To requalify">{t.requal_rule === 'REDUCED' ? `Reduced: ${t.requal_observations} supervised, ${t.requal_demonstrations} independent` : 'The full programme'}</Field>
              <Field label="Approved for use">{t.published_at && `${fmtDate(t.published_at)}${t.published_by_name ? ` by ${t.published_by_name}` : ''}`}</Field>
              <Field label="Courses to complete first" wide>{t.prerequisite_courses.length ? t.prerequisite_courses.map((c) => c.label).join('\n') : 'None'}</Field>
              <Field label="Documents to read first" wide>{t.prerequisite_documents.length ? t.prerequisite_documents.map((c) => c.label).join('\n') : 'None'}</Field>
              <Field label="Who may train" wide>{[...t.trainer_roles.map((r) => `Role: ${r.name}`), ...t.trainer_users.map((u) => u.name), 'Anyone currently qualified for this task'].join('\n')}</Field>
              {t.retired_at && <Field label="Retired" wide>{`${fmtDate(t.retired_at)}${t.retired_by_name ? ` by ${t.retired_by_name}` : ''}: ${t.retire_reason ?? ''}`}</Field>}
            </Fields>
          </Section>
          <Section title={`Step checklist (${t.steps.length})`}>
            <ol className="space-y-1.5 text-[13px] text-gray-800">
              {t.steps.map((s) => <li key={s.id} className="flex items-start gap-2"><span className="w-5 shrink-0 text-right tabular-nums text-gray-500">{s.seq}.</span><span className="min-w-0 flex-1">{s.text}</span>{s.critical && <StatusTag tone="bad">Critical</StatusTag>}</li>)}
            </ol>
          </Section>
          <Section title="Versions">
            <ul className="-my-2 divide-y divide-gray-100 text-[13px]">
              {t.versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-3 py-2">
                  {v.id === t.id ? <span className="inline-flex w-24 items-center gap-1 font-medium text-gray-900"><Check size={13} />Version {v.version}</span> : <button type="button" className="w-24 text-left font-medium text-blue-700 hover:underline" onClick={() => onOpen(v.id)}>Version {v.version}</button>}
                  <TaskStatusTag status={v.status} />
                  <span className="text-gray-600">{v.published_at ? `Approved ${fmtDate(v.published_at)}` : 'Not yet approved'}</span>
                  {v.change_summary && <span className="min-w-0 flex-1 truncate text-gray-500" title={v.change_summary}>{v.change_summary}</span>}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] text-gray-500">Records already running or granted stay on the version they began on. A new version changes nothing that was signed.</p>
          </Section>

          <TaskEditorDrawer open={editing} task={t} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
          <SignDialog
            open={signing} loading={action.isPending} title="Approve this task for use" confirmLabel="Sign and approve" onCancel={() => setSigning(false)}
            description={t.version > 1 ? `Version ${t.version} replaces the version in use for new qualification records. Records already running stay on their version.` : 'Once approved, the task can be assigned and its checklist can no longer be edited; a change is then a new version.'}
            onConfirm={(s) => run('/publish', s, 'Task approved for use', () => setSigning(false))}
          />
          <ReasonModal open={retiring} title="Retire this task" okText="Retire" busy={action.isPending} intro="The task can no longer be assigned or requalified. Existing records are kept as they are." onCancel={() => setRetiring(false)} onOk={(reason) => run('/retire', { reason }, 'Task retired', () => setRetiring(false))} />
          <AssignModal task={t} open={assigning} onClose={() => setAssigning(false)} />
        </div>
      )}
    </Drawer>
  );
}

export default function TaskCataloguePage() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canWrite = hasPermission(PERM.write);
  const [params, setParams] = useRememberedParams('lms.ojt-tasks');
  const [creating, setCreating] = useState(false);
  const set = (changes: Record<string, string | undefined>) =>
    setParams((p) => { const n = new URLSearchParams(p); for (const [k, v] of Object.entries(changes)) { if (v) n.set(k, v); else n.delete(k); } return n; }, { replace: true });
  const [search, setSearch] = useSearchText(params.get('q') ?? '', (q) => set({ q }));
  const filters = { status: params.get('status') ?? undefined, q: params.get('q') ?? undefined, department_id: params.get('department') ?? undefined };
  const { data, isLoading, isError, error, refetch, isFetching } = useTasks(filters);
  const filtered = !!(filters.status || filters.q || filters.department_id);

  if (isError) return <ErrorState error={error} what="The task catalogue" onRetry={() => refetch()} />;
  const rows = data?.data ?? [];

  return (
    <div className="space-y-3 pb-6">
      <HeaderActions>
        <FilterBar
          inline search={search} onSearchChange={setSearch} searchPlaceholder="Title, code or area" title="Filter the list"
          activeCount={[filters.status, filters.department_id].filter(Boolean).length}
          onClear={() => set({ status: undefined, department: undefined })}
        >
          <FilterField label="Status"><Select allowClear placeholder="Status" aria-label="Status" className="w-full" value={filters.status} onChange={(v) => set({ status: v })} options={Object.entries(TASK_STATUS).map(([value, s]) => ({ value, label: s.label }))} /></FilterField>
          <FilterField label="Department"><SinglePick kind="departments" value={filters.department_id} onChange={(v) => set({ department: v ?? undefined })} placeholder="Department" /></FilterField>
        </FilterBar>
        {canWrite && <Button size="small" type="primary" icon={<Plus size={13} />} onClick={() => setCreating(true)}>New task</Button>}
      </HeaderActions>
      <div className="rounded-lg border border-gray-200 bg-white">
        <p className="px-3 py-2 text-right text-[12px] text-gray-500">{data ? `${rows.length} ${rows.length === 1 ? 'task' : 'tasks'}` : ''}</p>
        {isLoading ? <Loading label="Loading the task catalogue" /> : rows.length === 0 ? (
          <div className="border-t border-gray-100 p-4">
            {filtered
              ? <EmptyState title="No task matches these filters" text="Clear the filters to see every task." action={<Button onClick={() => { setSearch(''); setParams({}, { replace: true }); }}>Clear filters</Button>} />
              : <EmptyState title="No task in the catalogue yet" text="A task is a piece of work a person must be shown, observed doing, and signed off for: a line clearance, an instrument, a gowning procedure." action={canWrite ? <Button type="primary" icon={<Plus size={13} />} onClick={() => setCreating(true)}>Create the first task</Button> : undefined} />}
          </div>
        ) : (
          <Table<TaskRow>
            size="small" rowKey="id" dataSource={rows} loading={isFetching && !isLoading} pagination={{ pageSize: 25, hideOnSinglePage: true }} scroll={{ x: 980 }}
            onRow={(r) => ({ onClick: () => set({ task: r.id }), className: 'cursor-pointer' })}
            columns={[
              { title: 'Code', dataIndex: 'code', width: 130, render: (v: string, r) => <span className="font-medium text-gray-900">{v}<span className="ml-1 font-normal text-gray-500">v{r.version}</span></span> },
              { title: 'Task', render: (_, r) => <div className="flex flex-wrap items-center gap-2"><span>{r.title}</span>{r.gxp_critical && <GxpTag />}</div> },
              { title: 'Department / area', width: 190, render: (_, r) => [r.department_name, r.area].filter(Boolean).join(' · ') || <span className="text-gray-400">—</span> },
              { title: 'Status', width: 110, render: (_, r) => <TaskStatusTag status={r.status} /> },
              { title: 'To qualify', width: 150, render: (_, r) => `${r.required_observations} observed${r.required_demonstrations ? ` + ${r.required_demonstrations} independent` : ''}` },
              { title: 'Valid for', width: 100, render: (_, r) => (r.validity_months ? `${r.validity_months} months` : 'No expiry') },
              { title: 'Qualified', dataIndex: 'qualified_count', width: 90, align: 'right' },
              { title: 'In progress', dataIndex: 'in_progress_count', width: 100, align: 'right' },
            ]}
          />
        )}
      </div>

      <TaskDrawer id={params.get('task')} onClose={() => set({ task: undefined })} onOpen={(id) => set({ task: id })} />
      <TaskEditorDrawer open={creating} task={null} onClose={() => setCreating(false)} onSaved={(t) => { setCreating(false); set({ task: t.id }); }} />
    </div>
  );
}
