import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Dropdown, Empty, Input, Progress, Select } from 'antd';
import { AlertTriangle, Award, BriefcaseBusiness, CalendarClock, ChevronRight, ClipboardCheck, Compass, FileUser, GraduationCap, ListChecks, MessageSquareText, Plus, Search, Users, type LucideIcon } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import PageToolbar from '@/components/layout/PageToolbar';
import { useMyLearning, useMyCertificates, type EnrollmentStatus, type MyEnrollment } from '@/lib/api/lms';
import { usePageFilter } from '@/store/usePageFilter';
import { useAuthStore } from '@/stores/authStore';
import { cn, formatDate } from '@/lib/utils';
import { fmtWhen, STATUS, useManage, type MyTodo, type Todo, type TodoKind } from './manage/api';
import { ExternalDialog } from './manage/ClassroomPages';
import { Tag } from './manage/parts';

const KIND: Record<TodoKind, { icon: LucideIcon; action: string }> = {
  COURSE: { icon: GraduationCap, action: 'Open course' },
  JOB: { icon: BriefcaseBusiness, action: 'Read and accept' },
  INDUCTION: { icon: ListChecks, action: 'Open induction' },
  SESSION: { icon: CalendarClock, action: 'Open session' },
  FEEDBACK: { icon: MessageSquareText, action: 'Give feedback' },
  EVALUATE: { icon: ClipboardCheck, action: 'Record result' },
};
const STATUSES: EnrollmentStatus[] = ['ASSIGNED', 'IN_PROGRESS', 'OVERDUE', 'COMPLETED', 'FAILED', 'WAIVED'];

const isOpen = (e: MyEnrollment) => e.status === 'ASSIGNED' || e.status === 'IN_PROGRESS' || e.status === 'OVERDUE';
const isLate = (e: MyEnrollment) => e.status === 'OVERDUE' || (isOpen(e) && !!e.due_date && new Date(e.due_date) < new Date());
/** The to-do list as it is without the training management tables: open courses only. */
const fromCourses = (items: MyEnrollment[]): Todo[] =>
  items.filter(isOpen).map((e) => ({ kind: 'COURSE' as const, id: e.enrollment_id, title: e.title, detail: e.code, due: e.due_date, late: isLate(e), progress: e.progress_pct, to: `/lms/learn/${e.enrollment_id}` }))
    .sort((a, b) => Number(b.late) - Number(a.late) || (a.due ?? '9').localeCompare(b.due ?? '9'));

function TodoRow({ t }: { t: Todo }) {
  const { icon: Icon, action } = KIND[t.kind];
  return (
    <li>
      <Link to={t.to} className="group flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-gray-50">
        <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg', t.late ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-600')}><Icon size={17} aria-hidden /></span>
        <span className="min-w-0 flex-1 basis-52">
          <span className="block text-sm font-medium text-gray-900">{t.title}</span>
          <span className="block text-xs text-gray-500">{t.detail}</span>
        </span>
        {!!t.progress && <Progress percent={t.progress} size="small" className="!m-0 !w-28" />}
        <span className={cn('w-44 text-xs', t.late ? 'font-medium text-red-700' : 'text-gray-600')}>
          {t.due ? `${t.late ? 'Overdue since' : 'Due'} ${formatDate(t.due)}` : 'No due date'}
        </span>
        <span className="inline-flex w-32 items-center justify-end gap-1 text-[13px] font-medium text-blue-700 group-hover:underline">{action}<ChevronRight size={14} aria-hidden /></span>
      </Link>
    </li>
  );
}

const Card = ({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) => (
  <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
    <h2 className="flex items-center gap-2 border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900">{title}{!!count && <span className="rounded-full bg-gray-100 px-2 text-[11px] font-medium leading-5 text-gray-600">{count}</span>}</h2>
    {children}
  </section>
);

export default function MyLearningPage() {
  const nav = useNavigate();
  const me = useAuthStore((s) => s.user?.id);
  const learning = useMyLearning();
  const { data: certs } = useMyCertificates();
  const mine = useManage<MyTodo>('/my/todo');
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = usePageFilter<string>('lms.my-learning', 'search', '');
  const [status, setStatus] = usePageFilter<EnrollmentStatus | undefined>('lms.my-learning', 'statusFilter', undefined);

  const all = learning.data?.items ?? [];
  const todo = mine.data?.items ?? (mine.isError ? fromCourses(all) : []);
  const late = todo.filter((t) => t.late).length;
  const sessions = mine.data?.sessions ?? [];
  const q = search.trim().toLowerCase();
  const courses = all.filter((i) => (!status || (status === 'OVERDUE' ? isLate(i) : i.status === status)) && (!q || `${i.title} ${i.code}`.toLowerCase().includes(q)));
  const loading = learning.isLoading || mine.isLoading;

  return (
    <PageContainer>
      <PageToolbar icon={GraduationCap} title="My Training">
        {mine.data && me && <Button icon={<FileUser size={14} />} onClick={() => nav(`/lms/people/${me}/file`)}>My training file</Button>}
        {mine.data && (
          <Dropdown trigger={['click']} menu={{ items: [{ key: 'request', label: 'Request training' }, { key: 'outside', label: 'Add outside training' }], onClick: ({ key }) => (key === 'request' ? nav('/lms/planning/requests/new') : setAdding(true)) }}>
            <Button icon={<Plus size={14} />}>Add</Button>
          </Dropdown>
        )}
        <Button type="primary" icon={<Compass size={14} />} onClick={() => nav('/lms/catalog')}>Browse catalog</Button>
      </PageToolbar>

      <div className={cn('grid items-start gap-4', (sessions.length > 0 || !!mine.data?.team) && 'xl:grid-cols-[minmax(0,1fr)_320px]')}>
        <Card title="To do" count={todo.length}>
          {late > 0 && <p className="flex items-center gap-2 bg-red-50 px-4 py-2 text-[13px] text-red-700"><AlertTriangle size={14} aria-hidden />{late === 1 ? '1 item is overdue.' : `${late} items are overdue.`}</p>}
          {loading ? <p role="status" className="px-4 py-8 text-center text-sm text-gray-500">Loading…</p>
            : learning.isError ? <p className="px-4 py-8 text-center text-sm text-gray-600">Your training could not be loaded. <button type="button" className="font-medium text-blue-700 hover:underline" onClick={() => { void learning.refetch(); void mine.refetch(); }}>Try again</button></p>
            : todo.length ? <ul className="divide-y divide-gray-100">{todo.map((t) => <TodoRow key={`${t.kind}-${t.id}`} t={t} />)}</ul>
            : <p className="px-4 py-8 text-center text-sm text-gray-500">Nothing to do. Your training is up to date.</p>}
        </Card>

        {(sessions.length > 0 || !!mine.data?.team) && (
          <div className="space-y-4">
            {sessions.length > 0 && (
              <Card title="Upcoming sessions">
                <ul className="divide-y divide-gray-100">
                  {sessions.map((s) => (
                    <li key={s.id} className="px-4 py-3">
                      <Link to={`/lms/classroom/sessions/${s.id}`} className="text-sm font-medium text-gray-900 hover:underline">{s.title}</Link>
                      <p className="text-xs text-gray-600">{fmtWhen(s.starts_at, s.ends_at)}</p>
                      <p className="text-xs text-gray-500">{s.mode === 'VIRTUAL' ? 'Online' : s.location || 'Place to be confirmed'}{s.role === 'TRAINER' ? ' · you are the trainer' : ''}</p>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {!!mine.data?.team && (
              <Link to="/lms/people/team" className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 hover:bg-gray-50">
                <Users size={17} className="text-blue-600" aria-hidden />
                <span className="flex-1 text-sm"><span className="block font-medium text-gray-900">My team</span><span className="text-xs text-gray-500">{mine.data.team} {mine.data.team === 1 ? 'person reports' : 'people report'} to you</span></span>
                <ChevronRight size={15} className="text-gray-400" aria-hidden />
              </Link>
            )}
          </div>
        )}
      </div>

      <div className="mt-4"><Card title="All my courses" count={all.length}>
        <div className="flex flex-wrap gap-2 border-b border-gray-100 px-4 py-2.5">
          <Input allowClear aria-label="Search my courses" prefix={<Search size={14} className="text-gray-400" />} placeholder="Search my courses" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 240 }} />
          <Select allowClear aria-label="Status" placeholder="All statuses" value={status} onChange={setStatus} style={{ width: 160 }} options={STATUSES.map((s) => ({ value: s, label: STATUS[s].label }))} />
        </div>
        {courses.length === 0 ? <Empty className="!my-8" image={Empty.PRESENTED_IMAGE_SIMPLE} description={learning.isLoading ? 'Loading…' : all.length ? 'No course matches.' : 'No courses yet. Browse the catalog to enrol.'} /> : (
          <ul className="divide-y divide-gray-100">
            {courses.map((e) => (
              <li key={e.enrollment_id}>
                <Link to={`/lms/learn/${e.enrollment_id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-gray-50">
                  <span className="min-w-0 flex-1 basis-52"><span className="block text-sm text-gray-900">{e.title}</span><span className="block text-xs text-gray-500">{e.code} · version {e.course_version}{e.estimated_minutes ? ` · ${e.estimated_minutes} min` : ''}</span></span>
                  <Progress percent={e.progress_pct} size="small" className="!m-0 !w-28" />
                  <span className="w-32 text-xs text-gray-600">{e.due_date && isOpen(e) ? `Due ${formatDate(e.due_date)}` : ''}</span>
                  <span className="w-28"><Tag status={isLate(e) ? 'OVERDUE' : e.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card></div>

      {!!certs?.length && (
        <div className="mt-4"><Card title="My certificates" count={certs.length}>
          <ul className="grid gap-px bg-gray-100 sm:grid-cols-2 xl:grid-cols-3">
            {certs.map((c) => (
              <li key={c.id} className="bg-white">
                <Link to={`/lms/certificate/${c.id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-gray-50">
                  <Award size={17} className={cn('mt-0.5 shrink-0', c.expired ? 'text-gray-400' : 'text-emerald-600')} aria-hidden />
                  <span className="min-w-0"><span className="block text-sm font-medium text-gray-900">{c.course_title}</span>
                    <span className="block text-xs text-gray-500">{c.serial}</span>
                    <span className={cn('block text-xs', c.expired ? 'font-medium text-red-700' : 'text-gray-500')}>{c.expired && c.expires_at ? `Expired ${formatDate(c.expires_at)}` : `Issued ${formatDate(c.issued_at)}${c.expires_at ? ` · valid to ${formatDate(c.expires_at)}` : ''}`}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        </Card></div>
      )}
      <ExternalDialog open={adding} own={me} onClose={() => setAdding(false)} />
    </PageContainer>
  );
}
