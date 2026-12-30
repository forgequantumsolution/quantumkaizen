// Every training assignment, with the steps a coordinator takes on one: new
// date, waiver, another attempt, retraining.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Drawer, Dropdown, Input, Select, Table } from 'antd';
import { CalendarClock, History, MoreHorizontal, Search, UserPlus, Users } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import PageToolbar from '@/components/layout/PageToolbar';
import { DueDate, Section, fmtDate, fmtDateTime, words } from '@/components/record/RecordParts';
import { useSignDialog } from '@/components/shared/useSignDialog';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { usePageFilter } from '@/store/usePageFilter';
import { COURSE_TYPE, PERM, SOURCE, STATUS, useAct, useManage, type Assignment, type AssignmentHistory, type Register } from './api';
import { EmptyState, Loaded, PersonCell, ReasonDialog, Tag, Tiles, useStep } from './parts';

const PAGE = 'lms.assignments';
type Step = { kind: 'extend' | 'attempt' | 'retrain'; row: Assignment } | { kind: 'extendMany' };

export default function AssignmentRegisterPage() {
  const nav = useNavigate();
  const canAssign = useHasPermission(PERM.assign);
  const me = useAuthStore((s) => s.user?.id);
  const [q, setQ] = usePageFilter<string>(PAGE, 'q', '');
  const [status, setStatus] = usePageFilter<string | undefined>(PAGE, 'status', undefined);
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [step, setStep] = useState<Step | null>(null);
  const [history, setHistory] = useState<Assignment | null>(null);
  const list = useManage<Register>('/assignments', { q: q.trim() || undefined, status, page, page_size: 25 });
  const sign = useSignDialog();
  const act = useAct();
  const { run, busy } = useStep();
  const filter = (s?: string) => { setStatus(s === status ? undefined : s); setPage(1); setPicked([]); };

  const confirm = async ({ reason, date }: { reason: string; date: string | null }) => {
    if (!step) return;
    const ok = step.kind === 'extendMany' ? await run({ path: '/assignments/extend', body: { ids: picked, reason, due_date: date } }, (r) => `New date set for ${r.changed}${r.skipped ? `; ${r.skipped} no longer open` : ''}`)
      : step.kind === 'extend' ? await run({ path: `/assignments/${step.row.id}/extend`, body: { reason, due_date: date } }, 'New due date set')
        : step.kind === 'attempt' ? await run({ path: `/assignments/${step.row.id}/attempt`, body: { reason } }, 'One more attempt given')
          : await run({ path: `/assignments/${step.row.id}/retrain`, body: { reason, due_date: date } }, 'Training opened again');
    if (ok) { setStep(null); setPicked([]); }
  };
  const isOpen = (r: Assignment) => ['ASSIGNED', 'IN_PROGRESS', 'OVERDUE'].includes(r.status);
  const steps = (r: Assignment) => [
    { key: 'history', label: 'History', onClick: () => setHistory(r) },
    { key: 'file', label: 'Training file', onClick: () => nav(`/lms/people/${r.user_id}/file`) },
    ...(canAssign && isOpen(r) ? [{ key: 'extend', label: 'Change due date', onClick: () => setStep({ kind: 'extend', row: r }) }] : []),
    ...(canAssign && r.status === 'FAILED' && r.user_id !== me ? [{ key: 'attempt', label: 'Give another exam attempt', onClick: () => setStep({ kind: 'attempt', row: r }) }] : []),
    ...(canAssign && !isOpen(r) ? [{ key: 'retrain', label: 'Train again', onClick: () => setStep({ kind: 'retrain', row: r }) }] : []),
    ...(canAssign && (isOpen(r) || r.status === 'FAILED') && r.user_id !== me ? [{
      key: 'waive', label: 'Waive', danger: true,
      onClick: () => sign.ask({ title: `Waive: ${r.course_title}`, description: `${r.person?.name ?? 'This person'} will not have to take this training.`, confirmLabel: 'Sign and waive', reasonPlaceholder: 'Why is it not needed?', danger: true, success: 'Training waived', run: (v) => act.mutateAsync({ path: `/assignments/${r.id}/waive`, body: v }) }),
    }] : []),
  ];

  const t = list.data?.totals;
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={Users} title="Assignments">
        <Input allowClear prefix={<Search size={14} className="text-gray-400" />} placeholder="Person, employee ID or course" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ width: 260 }} />
        <Select allowClear placeholder="All statuses" value={status} onChange={(v) => { setStatus(v); setPage(1); }} style={{ width: 150 }} options={['ASSIGNED', 'IN_PROGRESS', 'OVERDUE', 'COMPLETED', 'FAILED', 'WAIVED'].map((s) => ({ value: s, label: STATUS[s].label }))} />
        {canAssign && <Button type="primary" icon={<UserPlus size={14} />} onClick={() => nav('/lms/admin/assignments/new')}>Assign training</Button>}
      </PageToolbar>
      <Loaded q={list} what="assignments">{(d) => (
        <div className="space-y-4">
          {t && <Tiles<string> active={status} onPick={(k) => filter(k === 'OPEN' ? undefined : k)} items={[
            { key: 'OPEN', label: 'Open', value: t.open }, { key: 'OVERDUE', label: 'Overdue', value: t.overdue, tone: 'bad' }, { key: 'COMPLETED', label: 'Completed', value: t.completed }, { key: 'FAILED', label: 'Failed', value: t.failed, tone: 'bad' }, { key: 'WAIVED', label: 'Waived', value: t.waived },
          ]} />}
          {canAssign && picked.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900">
              {picked.length} chosen<Button size="small" icon={<CalendarClock size={13} />} onClick={() => setStep({ kind: 'extendMany' })}>Change due date</Button><Button size="small" type="text" onClick={() => setPicked([])}>Clear</Button>
            </div>
          )}
          {d.total === 0 && !q && !status ? (
            <EmptyState title="No training assigned yet" text="Assign a course or a training program to people, a role, a department or a site." action={canAssign && <Button type="primary" onClick={() => nav('/lms/admin/assignments/new')}>Assign training</Button>} />
          ) : (
            <Table<Assignment> rowKey="id" size="small" dataSource={d.data} loading={list.isFetching} scroll={{ x: 980 }} className="rounded-lg border border-gray-200 bg-white"
              rowSelection={canAssign ? { selectedRowKeys: picked, onChange: (k) => setPicked(k as string[]), getCheckboxProps: (r) => ({ disabled: !isOpen(r) }) } : undefined}
              pagination={{ current: d.page, pageSize: d.page_size, total: d.total, onChange: setPage, showSizeChanger: false, showTotal: (n) => `${n.toLocaleString('en-IN')} assignments` }}
              columns={[
                { title: 'Person', key: 'p', width: 190, render: (_, r) => <PersonCell id={r.user_id} person={r.person} link /> },
                { title: 'Training', key: 'c', render: (_, r) => <div><span className="text-gray-900">{r.course_title}</span><div className="text-[11px] text-gray-500">{r.course_code} v{r.course_version} · {COURSE_TYPE[r.course_type]}{r.cycle > 1 ? ` · time ${r.cycle}` : ''}</div></div> },
                { title: 'Status', key: 's', width: 110, render: (_, r) => <Tag status={r.status} /> },
                { title: 'Progress', key: 'pr', width: 84, render: (_, r) => <span className="tabular-nums text-gray-700">{r.score !== null && !isOpen(r) ? `${r.score}% score` : `${r.progress_pct}%`}</span> },
                { title: 'Due', key: 'd', width: 220, render: (_, r) => <DueDate date={r.due_date} done={!isOpen(r)} /> },
                { title: 'Completed', key: 'co', width: 130, render: (_, r) => (r.completed_at ? <div>{fmtDate(r.completed_at)}{r.valid_until && <div className="text-[11px] text-gray-500">valid to {fmtDate(r.valid_until)}</div>}</div> : '—') },
                { title: 'Assigned by', key: 'so', width: 105, render: (_, r) => SOURCE[r.source] ?? words(r.source) },
                { title: '', key: 'a', width: 48, fixed: 'right', render: (_, r) => <Dropdown trigger={['click']} menu={{ items: steps(r) }}><Button type="text" size="small" aria-label={`Steps for ${r.person?.name ?? 'this person'}`} icon={<MoreHorizontal size={16} />} /></Dropdown> },
              ]} />
          )}
        </div>
      )}</Loaded>

      <ReasonDialog open={!!step} busy={busy} date={step?.kind !== 'attempt'} dateRequired={step?.kind === 'extend' || step?.kind === 'extendMany'} dateLabel={step?.kind === 'retrain' ? 'Due date' : 'New due date'} onCancel={() => setStep(null)} onOk={confirm}
        okText={step?.kind === 'attempt' ? 'Give attempt' : step?.kind === 'retrain' ? 'Train again' : 'Set date'}
        title={step?.kind === 'attempt' ? 'Give another exam attempt' : step?.kind === 'retrain' ? 'Train again' : step?.kind === 'extendMany' ? `Change the due date of ${picked.length}` : 'Change due date'}
        intro={step?.kind === 'retrain' ? 'The course starts again from the beginning. The earlier completion and its certificate stay in the training file.' : undefined} />
      {sign.element}
      <HistoryDrawer row={history} onClose={() => setHistory(null)} />
    </PageContainer>
  );
}

function HistoryDrawer({ row, onClose }: { row: Assignment | null; onClose: () => void }) {
  const q = useManage<AssignmentHistory>(row ? `/assignments/${row.id}` : null);
  return (
    <Drawer open={!!row} onClose={onClose} width={560} title={<span className="inline-flex items-center gap-2"><History size={15} />{row?.course_title}</span>}>
      {row && <p className="mb-4 text-sm text-gray-600">{row.person?.name}{row.waiver_reason ? ` · waived by ${row.waived_by_name ?? 'someone'}: ${row.waiver_reason}` : ''}</p>}
      {row && <Loaded q={q} what="the history">{(h) => (
        <div className="space-y-4">
          {h.earlier.length > 0 && <Section title="Earlier completions"><ul className="space-y-1.5 text-[13px]">{h.earlier.map((e) => <li key={e.id} className="flex justify-between gap-3"><span>{fmtDate(e.completed_at)}{e.score !== null ? ` · ${e.score}%` : ''}</span><span className="text-gray-500">{e.record_no}</span></li>)}</ul></Section>}
          {h.attempts.length > 0 && <Section title="Exam attempts"><ul className="space-y-1.5 text-[13px]">{h.attempts.map((a) => <li key={a.id} className="flex justify-between gap-3"><span>Attempt {a.attempt_no} · {fmtDateTime(a.started_at)}</span><span className={a.passed ? 'text-emerald-700' : 'text-gray-600'}>{a.status === 'IN_PROGRESS' ? 'In progress' : a.status === 'SUBMITTED' ? 'Waiting for grading' : `${a.score}% · ${a.passed ? 'passed' : 'not passed'}`}</span></li>)}</ul></Section>}
          <Section title="What happened">
            {h.trail.length === 0 ? <p className="text-[13px] text-gray-500">Assigned{h.assigned_by_name ? ` by ${h.assigned_by_name}` : ''} on {fmtDate(row.assigned_at)}. Nothing since.</p> : (
              <ol className="space-y-3">{h.trail.map((e) => (
                <li key={e.id} className="border-l-2 border-gray-200 pl-3 text-[13px]"><p className="text-gray-900">{e.field ? `${words(e.field)}: ${e.new_value ?? '—'}` : words(e.action)}</p>{e.reason && <p className="text-gray-600">{e.reason}</p>}<p className="text-[11px] text-gray-500">{fmtDateTime(e.at)} · {e.by ?? 'System'}</p></li>
              ))}</ol>
            )}
          </Section>
        </div>
      )}</Loaded>}
    </Drawer>
  );
}
