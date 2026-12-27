// Training overview, built from the shared dashboard kit: a KPI strip, status and
// overdue-ageing charts, an alerts panel, trends, then the pending-actions
// worklist beside a compliance snapshot. One request feeds the whole board.
// Status, overdue, due-date and certificate figures are as of now; assigned,
// completed and exam figures cover the period chosen in the header.
import type { ReactNode } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Select, Segmented } from 'antd';
import { X, RefreshCw, Printer, ShieldCheck, Users, ClipboardList, Hourglass, CalendarClock, CheckCircle2, BadgeCheck, Award } from 'lucide-react';
import { LineChart, Line, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
import PageContainer from '@/components/layout/PageContainer';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { SERIES_1, SERIES_2, VIOLET, GOOD, WARN, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, plural, pretty, shortDate, monthLabel, weeks, Widget, Kpi, KpiStrip, Chart, Donut, Bars, Legend, SnapshotChart, type Alert, type Action, type Snap, type Severity, BoardSkeleton } from '@/components/dashboard/kit';
import { useAuthStore } from '@/stores/authStore';
import { useLmsOverview, type LmsOverview } from '@/lib/api/lms';
import { OVERVIEW_PERMISSION } from './LmsModuleLayout';

const PERIODS = [
  { value: 30, tag: '30 d', label: '30 days', short: '30 days' },
  { value: 90, tag: '90 d', label: '90 days', short: '90 days' },
  { value: 180, tag: '6 mo', label: '6 months', short: '6 months' },
  { value: 365, tag: '12 mo', label: '12 months', short: '12 months' },
];
const DAY = 86_400_000;
const REPORTS = '/lms/admin/reports';
const COURSE_TYPES: Record<string, string> = { ELEARNING: 'E-learning', DOC_ACK: 'Read & acknowledge', CLASSROOM: 'Classroom', BLENDED: 'Blended' };
const SOURCES: Record<string, string> = { DIRECT: 'Direct', ROLE: 'Role', DEPARTMENT: 'Department', SITE: 'Site', CURRICULUM: 'Program', MATRIX: 'Training matrix', SELF: 'Self-enrolled' };
/** A course's exam is flagged when fewer than this share of attempts pass, over at least MIN_ATTEMPTS. */
const LOW_PASS_RATE = 60;
const MIN_ATTEMPTS = 3;

/** Completion per group on a fixed 0–100 scale (the kit's Bars scale to the largest value, which misreads a percentage). */
function PercentBars({ rows, empty }: { rows: { id: string; name: string; total: number; completed: number; overdue: number; completion_rate: number }[]; empty: string }) {
  if (!rows.length) return <div className="flex h-[200px] items-center justify-center text-sm text-gray-400">{empty}</div>;
  return (
    <ul className="max-h-[200px] space-y-2 overflow-y-auto">
      {rows.map((r) => (
        <li key={r.id} className="text-xs" title={`${r.name}: ${r.completed} of ${r.total} completed (${r.completion_rate}%), ${r.overdue} overdue`}>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="min-w-0 flex-1 truncate text-gray-700">{r.name}</span>
            <span className={`shrink-0 ${r.overdue ? 'font-medium text-red-700' : 'text-gray-400'}`}>{r.overdue} overdue</span>
            <span className="shrink-0 text-gray-500">{r.completed}/{r.total}</span>
            <span className="w-9 shrink-0 text-right font-medium text-gray-900">{r.completion_rate}%</span>
          </div>
          <div className="mt-1 h-2 rounded bg-gray-100"><span className="block h-full rounded" style={{ width: `${r.completion_rate}%`, minWidth: r.completed ? 4 : 0, background: SERIES_1 }} /></div>
        </li>
      ))}
    </ul>
  );
}

/** Everything on the board that someone should act on. */
export function alerts(d: LmsOverview, gradingTo: string, coursesTo: string): Alert[] {
  const out: Alert[] = [];
  const add = (severity: Severity, count: number, text: (n: number) => string, to: string) => {
    if (count > 0) out.push({ severity, text: text(count), to });
  };
  const s = d.summary;
  const stale = d.worklist.grading.filter((g) => g.waiting_days > 7).length;
  add('critical', s.overdue, (n) => `${plural(n, 'assignment')} past the due date`, REPORTS);
  add('critical', s.overdue_over_30_days, (n) => `${plural(n, 'assignment')} overdue by more than 30 days`, REPORTS);
  add('critical', d.certificates.expired, (n) => `${plural(n, 'qualification')} lapsed: certificate expired`, REPORTS);
  add('critical', stale, (n) => `${plural(n, 'exam')} waiting more than 7 days for grading`, gradingTo);
  add('warning', d.exams.awaiting_grading - stale, (n) => `${plural(n, 'exam')} waiting for grading`, gradingTo);
  add('warning', s.due_7d, (n) => `${plural(n, 'assignment')} due within 7 days`, REPORTS);
  add('warning', d.certificates.expiring_30d, (n) => `${plural(n, 'certificate')} expiring within 30 days`, REPORTS);
  add('warning', s.failed, (n) => `${plural(n, 'learner')} failed a course and ${n === 1 ? 'needs' : 'need'} retraining`, REPORTS);
  for (const c of d.exams.by_course) {
    if (c.passed + c.failed >= MIN_ATTEMPTS && c.pass_rate < LOW_PASS_RATE) out.push({ severity: 'warning', text: `${c.code}: exam pass rate ${c.pass_rate}% over ${c.passed + c.failed} attempts`, to: REPORTS });
  }
  add('warning', s.no_due_date, (n) => `${plural(n, 'open assignment')} without a due date`, REPORTS);
  add('warning', d.courses.in_review, (n) => `${plural(n, 'course')} in review, waiting to be published`, coursesTo);
  return out;
}

export default function LmsDashboardPage() {
  // Filters live in the address bar, so a filtered view can be bookmarked or shared.
  const [params, setParams] = useSearchParams();
  const days = PERIODS.some((p) => String(p.value) === params.get('days')) ? Number(params.get('days')) : 90;
  const year = /^\d{4}$/.test(params.get('year') ?? '') ? Number(params.get('year')) : undefined;
  const departmentId = params.get('department') ?? undefined;
  const setFilter = (key: 'days' | 'year' | 'department', value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    // A rolling period and a calendar year are alternatives: choosing one clears the other.
    if (key === 'days') next.delete('year');
    if (key === 'year' && value) next.delete('days');
    setParams(next, { replace: true });
  };
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const allowed = hasPermission(OVERVIEW_PERMISSION);
  const { data: d, isLoading, isError, isFetching, refetch } = useLmsOverview({ days, year, departmentId }, allowed);

  // The board is a management view; learners go to their own training.
  if (!allowed) return <Navigate to="/lms/my" replace />;
  if (isLoading) return <PageContainer><BoardSkeleton /></PageContainer>;
  if (isError || !d) {
    return (
      <PageContainer><Widget title="Training overview">
        <p className="text-sm text-gray-700">The dashboard could not be loaded.</p>
        <button type="button" onClick={() => refetch()} className="mt-3 text-sm font-medium text-blue-700 hover:underline">Try again</button>
      </Widget></PageContainer>
    );
  }

  const period = year ? String(year) : PERIODS.find((p) => p.value === days)!.short;
  const inPeriod = year ? `in ${year}` : `in the last ${period}`;
  const s = d.summary;
  const gradingTo = hasPermission('lms_assessment.grade') ? '/lms/admin/grading' : REPORTS;
  const coursesTo = hasPermission('lms_course.read') ? '/lms/admin/courses' : REPORTS;
  const department = d.departments.find((x) => x.id === departmentId);
  const count = (key: LmsOverview['by_status'][number]['key']) => d.by_status.find((x) => x.key === key)?.count ?? 0;
  const pctText = (n: number | null) => (n == null ? '—' : `${n}%`);

  const status = [
    { name: 'Not started', value: count('NOT_STARTED'), color: SERIES_1 },
    { name: 'In progress', value: count('IN_PROGRESS'), color: SERIES_2 },
    { name: 'Completed', value: count('COMPLETED'), color: GOOD },
    { name: 'Overdue', value: count('OVERDUE'), color: BAD },
    { name: 'Failed', value: count('FAILED'), color: WARN },
    { name: 'Waived', value: count('WAIVED'), color: NEUTRAL },
  ];
  const typeColors = [SERIES_1, SERIES_2, VIOLET, NEUTRAL];
  const courseTypes = d.by_course_type.map((t, i) => ({ name: COURSE_TYPES[t.key] ?? pretty(t.key), value: t.count, color: typeColors[i % typeColors.length] }));
  const examCourses = d.exams.by_course.map((c) => ({ ...c, label: c.code }));

  // Pending actions: overdue and due-soon assignments, and exams waiting for a grader.
  const now = Date.now();
  const actions: Action[] = [
    ...d.worklist.assignments.map((a): Action => {
      const lateDays = Math.max(1, Math.floor((now - +new Date(a.due_date)) / DAY));
      return {
        id: `e${a.id}`, queue: a.overdue ? 'Overdue' : 'Due soon', record: a.course_code, type: 'Assignment', detail: `${a.learner} · ${a.course_title}`,
        status: a.status === 'ASSIGNED' ? 'Not started' : pretty(a.status), when: a.overdue ? `Overdue ${lateDays} d` : `Due ${shortDate(a.due_date)}`, late: a.overdue, to: REPORTS, sort: +new Date(a.due_date),
      };
    }),
    ...d.worklist.grading.map((g): Action => ({
      id: `g${g.id}`, queue: 'Grading', record: g.course_code ?? 'Exam', type: 'Exam grading', detail: `${g.learner} · ${g.assessment}`, status: 'Awaiting grading',
      when: `Waiting ${g.waiting_days} d`, late: g.waiting_days > 7, to: gradingTo, sort: (g.submitted_at ? +new Date(g.submitted_at) : now) + 7 * DAY,
    })),
  ];

  // Compliance snapshot: single figures that do not need a chart.
  const snap: Snap[] = [];
  const push = (label: string, value: ReactNode, state: Snap['state'], to?: string) => snap.push({ label, value, state, to });
  const flag = (n: number, bad: Snap['state'] = 'bad'): Snap['state'] => (n > 0 ? bad : 'ok');
  push('Completion rate, all assignments', pctText(s.completion_rate), 'info', REPORTS);
  push('Training matrix coverage', s.matrix_total ? `${pctText(s.matrix_coverage)} of ${s.matrix_total}` : 'No matrix assignments', 'info', hasPermission('lms_matrix.read') ? '/lms/admin/matrix' : undefined);
  push(`Completed on time, ${period}`, s.on_time.with_due_date ? `${pctText(s.on_time.pct)} (${s.on_time.on_time} of ${s.on_time.with_due_date})` : 'None with a due date', s.on_time.pct == null ? 'info' : s.on_time.pct < 80 ? 'warn' : 'ok');
  push('Learners with overdue training', `${s.learners_with_overdue} of ${s.learners}`, flag(s.learners_with_overdue), REPORTS);
  push('Assignments overdue by more than 30 days', s.overdue_over_30_days, flag(s.overdue_over_30_days), REPORTS);
  push('Open assignments without a due date', s.no_due_date, flag(s.no_due_date, 'warn'), REPORTS);
  push('Failed, retraining needed', s.failed, flag(s.failed, 'warn'), REPORTS);
  push(`Average exam score, ${period}`, d.exams.avg_score == null ? 'No graded exams' : `${d.exams.avg_score}%`, 'info');
  push('Exams waiting for grading', d.exams.awaiting_grading, flag(d.exams.awaiting_grading, 'warn'), gradingTo);
  push('Certificates in force', `${d.certificates.valid} of ${d.certificates.held}`, 'info', REPORTS);
  push('Certificates expired', d.certificates.expired, flag(d.certificates.expired), REPORTS);
  push('Certificates expiring in 60 days', d.certificates.expiring_60d, flag(d.certificates.expiring_60d, 'warn'), REPORTS);
  push('Published courses', d.courses.published, 'info', coursesTo === REPORTS ? undefined : coursesTo);
  push('Courses waiting to be published', d.courses.in_review, flag(d.courses.in_review, 'warn'), coursesTo === REPORTS ? undefined : coursesTo);
  push('Active training-matrix rules', d.courses.active_matrix_rules, d.courses.active_matrix_rules ? 'info' : 'warn', hasPermission('lms_matrix.read') ? '/lms/admin/matrix' : undefined);

  const grid = CHART_MARGIN;
  const xAxis = <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={18} />;
  const yCount = <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />;
  const gridLines = <CartesianGrid stroke={GRID_STROKE} vertical={false} />;
  const compliance = s.compliance_pct;

  return (
    <PageContainer className="!space-y-4">
      {/* Filters: placed in the module header row */}
      <HeaderActions>
        <Segmented size="small" aria-label="Period" value={year ? undefined : days} onChange={(v) => setFilter('days', String(v))} options={PERIODS.map((p) => ({ value: p.value, label: <span title={`Last ${p.label}`}>{p.tag}</span> }))} />
        <Select size="small" aria-label="Year" allowClear placeholder="Year" style={{ width: 86 }} value={year}
          onChange={(v) => setFilter('year', v ? String(v) : undefined)} options={d.years.map((y) => ({ value: y, label: String(y) }))} />
        {d.departments.length > 0 && (
          <Select size="small" aria-label="Department" showSearch allowClear placeholder="All departments" style={{ width: 150 }} popupMatchSelectWidth={240} value={department ? departmentId : undefined} optionFilterProp="label"
            onChange={(v) => setFilter('department', v)} options={d.departments.map((x) => ({ value: x.id, label: x.name }))} />
        )}
        {(departmentId || year || days !== 90) && (
          <button type="button" onClick={() => setParams(new URLSearchParams(), { replace: true })} title="Reset filters" aria-label="Reset filters" className={ICON_BTN}><X size={14} /></button>
        )}
        <button type="button" onClick={() => window.print()} title="Print" aria-label="Print" className={ICON_BTN}><Printer size={14} /></button>
        <button type="button" onClick={() => refetch()} disabled={isFetching} title={`Refresh (figures as of ${new Date(d.generated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`} aria-label="Refresh" className={ICON_BTN}><RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /></button>
      </HeaderActions>

      {s.total === 0 && (
        <Widget title="Training overview">
          <p className="text-sm text-gray-600">{departmentId ? 'No training has been assigned to this department yet.' : 'No training has been assigned yet. Assign a course, or set up the training matrix, and the figures will appear here.'}</p>
        </Widget>
      )}

      {/* KPI strip */}
      <KpiStrip>
        <Kpi icon={ShieldCheck} tone={compliance == null ? 'slate' : compliance < 80 ? 'red' : compliance < 95 ? 'amber' : 'green'} label="Compliance" value={pctText(compliance)} note={`${s.required - s.overdue} of ${s.required} not overdue`} to={REPORTS} />
        <Kpi icon={Users} tone="blue" label="Active learners" value={s.learners_with_open} note={`of ${plural(s.learners, 'learner')} enrolled`} to={REPORTS} />
        <Kpi icon={ClipboardList} tone="blue" label="Open training" value={s.open} note={`${s.in_progress} in progress`} to={REPORTS} />
        <Kpi icon={Hourglass} tone={s.overdue ? 'red' : 'green'} label="Overdue" value={s.overdue} note={`${plural(s.learners_with_overdue, 'learner')} affected`} to={REPORTS} />
        <Kpi icon={CalendarClock} tone={s.due_7d ? 'amber' : 'slate'} label="Due in 30 days" value={s.due_30d} note={`${s.due_7d} within 7 days`} to={REPORTS} />
        <Kpi icon={CheckCircle2} tone="slate" label="Completed" value={s.completed_in_period} note={`${s.assigned_in_period} assigned · ${year ?? PERIODS.find((p) => p.value === days)!.tag}`} to={REPORTS} />
        <Kpi icon={BadgeCheck} tone="slate" label="Exam pass rate" value={pctText(d.exams.pass_rate)} note={d.exams.attempts ? `${d.exams.passed} of ${d.exams.attempts} · avg ${d.exams.avg_score ?? '—'}%` : 'No graded exams'} />
        <Kpi icon={Award} tone={d.certificates.expired ? 'red' : d.certificates.expiring_60d ? 'amber' : 'green'} label="Expiring certs" value={d.certificates.expiring_60d} note={`In 60 days · ${d.certificates.expired} expired`} to={REPORTS} />
      </KpiStrip>

      {/* Status, ageing, alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Widget title="Assignments by status" sub="Overdue counts once, whatever its stage" to={REPORTS}>
          <Donut data={status} unit="assignments" empty="No assignments yet" />
        </Widget>
        <Widget title="Overdue assignment ageing" sub="Days past the due date" to={REPORTS}>
          <Chart empty={d.overdue_ageing.every((a) => !a.count) && 'No overdue assignments'}>
            <BarChart data={d.overdue_ageing} margin={grid} barCategoryGap="30%">
              {gridLines}
              <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Overdue assignments']} />
              <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {d.overdue_ageing.map((a, i) => <Cell key={a.bucket} fill={i >= 3 ? BAD : SERIES_1} />)}
                <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#374151' }} />
              </Bar>
            </BarChart>
          </Chart>
          <Legend swatch items={[['Up to 30 days late', SERIES_1], ['More than 30 days late', BAD]]} />
        </Widget>
        <SnapshotChart rows={snap} />
      </div>

      {/* Flow and completion */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Widget title="Training assigned and completed" sub={`Per week · ${s.assigned_in_period} assigned, ${s.completed_in_period} completed`} className="lg:col-span-2" aside={<Legend items={[['Assigned', SERIES_1], ['Completed', SERIES_2]]} />}>
          <Chart empty={d.weekly.every((w) => !w.assigned && !w.completed) && `No training assigned or completed ${inPeriod}`}>
            <LineChart data={weeks(d.weekly)} margin={grid}>
              {gridLines}{xAxis}{yCount}
              <Tooltip {...TIP} cursor={{ stroke: '#cbd5e1' }} labelFormatter={(l) => `Week of ${l}`} />
              <Line type="linear" dataKey="assigned" name="Assigned" stroke={SERIES_1} strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 5 }} isAnimationActive={false} />
              <Line type="linear" dataKey="completed" name="Completed" stroke={SERIES_2} strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 5 }} isAnimationActive={false} />
            </LineChart>
          </Chart>
        </Widget>
        <Widget title="Completion by department" sub="Completed of required assignments" to={REPORTS}>
          <PercentBars rows={d.by_department} empty="No assignments yet" />
        </Widget>
      </div>

      {/* Exams, workload ahead, problem courses */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Widget title="Exam results by course" sub={`Graded attempts ${inPeriod}`}>
          <Chart empty={examCourses.length === 0 && `No exams graded ${inPeriod}`}>
            <BarChart data={examCourses} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 0 }} barCategoryGap="26%" maxBarSize={22}>
              <CartesianGrid stroke={GRID_STROKE} horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} />
              <YAxis type="category" dataKey="label" width={96} tick={{ ...AXIS, fontSize: 10 }} tickLine={false} axisLine={false} interval={0} />
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={(l, items) => { const row = (items?.[0] as { payload?: (typeof examCourses)[number] } | undefined)?.payload; return row ? `${row.title} · ${row.pass_rate}% passed` : String(l); }} />
              <Bar dataKey="passed" name="Passed" stackId="a" fill={SERIES_1} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
              <Bar dataKey="failed" name="Failed" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} radius={[0, 3, 3, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
          <Legend swatch items={[['Passed', SERIES_1], ['Failed', BAD]]} />
        </Widget>
        <Widget title="Training workload ahead" sub="Next six months">
          <Chart empty={d.ahead.every((m) => !m.due && !m.expiring) && 'Nothing due or expiring in the next six months'}>
            <BarChart data={d.ahead.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={grid} barCategoryGap="24%" barGap={2}>
              {gridLines}
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
              <Bar dataKey="due" name="Assignments due" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="expiring" name="Certificates expiring" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
          <Legend swatch items={[['Assignments due', SERIES_1], ['Certificates expiring', SERIES_2]]} />
        </Widget>
        <Widget title="Courses with most overdue" sub="Overdue assignments per course" to={REPORTS}>
          <Bars rows={d.overdue_courses.map((c) => [c.title, c.overdue])} empty="No overdue assignments" />
        </Widget>
      </div>

      {/* Exam trend and assignment mix */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Widget title="Exam results per week" sub={d.exams.attempts ? `${d.exams.passed} passed, ${d.exams.failed} failed` : 'Graded attempts'}>
          <Chart empty={d.weekly.every((w) => !w.passed && !w.failed) && `No exams graded ${inPeriod}`}>
            <BarChart data={weeks(d.weekly)} margin={grid} barCategoryGap="28%">
              {gridLines}{xAxis}{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={(l) => `Week of ${l}`} />
              <Bar dataKey="passed" name="Passed" stackId="a" fill={SERIES_1} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
              <Bar dataKey="failed" name="Failed" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
          <Legend swatch items={[['Passed', SERIES_1], ['Failed', BAD]]} />
        </Widget>
        <Widget title="Assignments by course type">
          <Donut data={courseTypes} unit="assignments" empty="No assignments yet" />
        </Widget>
        <Widget title="Assignments by source" sub="How the training was assigned">
          <Bars rows={d.by_source.map((x) => [SOURCES[x.key] ?? pretty(x.key), x.count])} empty="No assignments yet" />
        </Widget>
      </div>
    </PageContainer>
  );
}
