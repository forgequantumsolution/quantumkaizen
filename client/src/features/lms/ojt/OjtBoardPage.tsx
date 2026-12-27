// On-the-job training board, built from the shared dashboard kit: KPI strip,
// status by department, observations per month, what expires in 60 days, and
// the worklist of what is late or waiting. One request feeds the whole board.
// Status figures are as of now; observations cover the months chosen.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Segmented } from 'antd';
import { BadgeCheck, CalendarClock, ClipboardCheck, GraduationCap, Hourglass, PenLine, RefreshCw, ShieldAlert, UserX } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { AXIS, BAD, CHART_MARGIN, GOOD, GRID_STROKE, ICON_BTN, NEUTRAL, SERIES_1, TIP, WARN, Chart, Donut, Kpi, KpiStrip, Legend, Widget, monthLabel, plural, shortDate, type Action, type Alert, Bars, BoardSkeleton } from '@/components/dashboard/kit';
import { DueDate, ErrorState } from '@/components/record/RecordParts';
import { useOjtBoard, type BoardData, type BoardLine } from './api';
import { EmptyState } from './parts';

const RECORDS = '/lms/ojt/matrix?tab=records';
const DAY = 86_400_000;
const to = (r: BoardLine) => `/lms/ojt/qualifications/${r.id}`;
const short = (s: string, n = 16) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Everything on the board that someone should act on. */
export function ojtAlerts(d: BoardData): Alert[] {
  const s = d.summary;
  const out: Alert[] = [];
  if (s.expired) out.push({ severity: 'critical', text: `${plural(s.expired, 'qualification')} expired: the person may not perform the task alone`, to: `${RECORDS}&view=EXPIRED` });
  if (s.gxp_critical_not_qualified) out.push({ severity: 'warning', text: `${plural(s.gxp_critical_not_qualified, 'record')} for GxP-critical tasks not yet qualified`, to: RECORDS });
  if (s.expiring_30d) out.push({ severity: 'warning', text: `${plural(s.expiring_30d, 'qualification')} expire within 30 days`, to: `${RECORDS}&view=EXPIRING` });
  if (s.overdue) out.push({ severity: 'warning', text: `${plural(s.overdue, 'qualification')} past the due date`, to: `${RECORDS}&view=OVERDUE` });
  if (s.required_not_assigned) out.push({ severity: 'warning', text: `${plural(s.required_not_assigned, 'required qualification')} not yet assigned`, to: '/lms/ojt/matrix?tab=requirements' });
  if (s.awaiting_assessment) out.push({ severity: 'warning', text: `${plural(s.awaiting_assessment, 'record')} waiting for assessment`, to: '/lms/ojt/queue?tab=assess' });
  return out;
}

/** The worklist: what is late or waiting, late first. */
export function ojtActions(d: BoardData, now = Date.now()): Action[] {
  const days = (iso: string | null) => (iso ? Math.round((new Date(iso).getTime() - now) / DAY) : 0);
  return [
    ...d.overdue.map((r): Action => ({ id: `o-${r.id}`, queue: 'Overdue', record: r.qualification_no, type: r.task_title, detail: r.user_name, status: r.status_name, when: r.due_date ? `Due ${shortDate(r.due_date)}` : '', late: true, to: to(r), sort: days(r.due_date) })),
    ...d.awaiting_assessment.map((r): Action => ({ id: `a-${r.id}`, queue: 'Assessment', record: r.qualification_no, type: r.task_title, detail: r.user_name, status: r.status_name, when: r.sent_for_assessment_at ? `Since ${shortDate(r.sent_for_assessment_at)}` : '', late: false, to: to(r), sort: days(r.sent_for_assessment_at) })),
    ...d.expiring.map((r): Action => ({ id: `e-${r.id}`, queue: 'Expiring', record: r.qualification_no, type: r.task_title, detail: r.user_name, status: 'Qualified', when: r.expires_at ? `Expires ${shortDate(r.expires_at)}` : '', late: false, to: to(r), sort: days(r.expires_at) })),
  ];
}

export default function OjtBoardPage() {
  const [months, setMonths] = useState(12);
  const { data: d, isLoading, isError, error, refetch, isFetching } = useOjtBoard(months);
  if (isLoading) return <BoardSkeleton rows={2} />;
  if (isError || !d) return <ErrorState error={error} what="The on-the-job training board" onRetry={() => refetch()} />;

  const s = d.summary;
  if (!s.total && !s.required_not_assigned) {
    return <EmptyState title="Nothing to show yet" text="The board fills in once tasks are in use and assigned to people." action={<Link to="/lms/ojt/tasks" className="rounded-md bg-blue-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-blue-700">Open the task catalogue</Link>} />;
  }
  const rate = s.total ? Math.round((s.qualified / s.total) * 100) : null;
  const status = [
    { name: 'Qualified', value: s.qualified, color: GOOD },
    { name: 'In training', value: s.in_training, color: SERIES_1 },
    { name: 'Awaiting assessment', value: s.awaiting_assessment, color: WARN },
    { name: 'Not started', value: s.not_started, color: NEUTRAL },
    { name: 'Expired or disqualified', value: s.expired + s.disqualified, color: BAD },
  ];
  const departments = d.by_department.map((x) => ({ ...x, label: short(x.department) }));
  const monthly = d.observations_by_month.map((m) => ({ ...m, label: monthLabel(m.month) }));
  const observed = monthly.reduce((a, m) => a + m.passed + m.failed, 0);
  const actions = ojtActions(d);

  return (
    <div className="space-y-4 pb-6">
      <HeaderActions>
        <Segmented size="small" value={months} onChange={(v) => setMonths(Number(v))} options={[{ value: 6, label: '6 months' }, { value: 12, label: '12 months' }]} aria-label="Period for observations" />
        <button type="button" className={ICON_BTN} onClick={() => refetch()} disabled={isFetching} aria-label="Refresh"><RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /></button>
      </HeaderActions>

      <KpiStrip>
        <Kpi icon={BadgeCheck} tone={rate == null ? 'slate' : rate < 70 ? 'red' : rate < 90 ? 'amber' : 'green'} label="Qualified" value={rate == null ? '—' : `${rate}%`} note={`${s.qualified} of ${plural(s.total, 'record')}`} to={`${RECORDS}&view=QUALIFIED`} />
        <Kpi icon={GraduationCap} tone="blue" label="In training" value={s.in_training} note={`${s.not_started} not started`} to={`${RECORDS}&view=IN_TRAINING`} />
        <Kpi icon={ClipboardCheck} tone={s.awaiting_assessment ? 'amber' : 'slate'} label="Awaiting assessment" value={s.awaiting_assessment} note="Programme complete" to="/lms/ojt/queue?tab=assess" />
        <Kpi icon={CalendarClock} tone={s.expiring_30d ? 'amber' : 'slate'} label="Expiring in 60 days" value={s.expiring_60d} note={`${s.expiring_30d} within 30 days`} to={`${RECORDS}&view=EXPIRING`} />
        <Kpi icon={UserX} tone={s.expired ? 'red' : 'green'} label="Expired" value={s.expired} note={`${s.disqualified} disqualified`} to={`${RECORDS}&view=EXPIRED`} />
        <Kpi icon={Hourglass} tone={s.overdue ? 'red' : 'green'} label="Overdue" value={s.overdue} note="Past the due date" to={`${RECORDS}&view=OVERDUE`} />
        <Kpi icon={PenLine} tone={s.pending_acknowledgement ? 'amber' : 'slate'} label="To acknowledge" value={s.pending_acknowledgement} note="Observations awaiting the trainee" />
        <Kpi icon={ShieldAlert} tone={s.required_not_assigned ? 'amber' : 'green'} label="Required, not assigned" value={s.required_not_assigned} note="From the requirements" to="/lms/ojt/matrix" />
      </KpiStrip>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Widget title="Qualification records by status" sub="Latest record per person and task" to={RECORDS}>
          <Donut data={status} unit="records" empty="No records yet" />
        </Widget>
        <Widget title="Status by department" sub="Records per department" className="lg:col-span-2" aside={<Legend swatch items={[['Qualified', GOOD], ['In training', SERIES_1], ['Expired', BAD]]} />}>
          <Chart empty={departments.length === 0 && 'No records yet'}>
            <BarChart data={departments} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 0 }} barCategoryGap="26%" maxBarSize={22}>
              <CartesianGrid stroke={GRID_STROKE} horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} />
              <YAxis type="category" dataKey="label" width={112} tick={{ ...AXIS, fontSize: 10 }} tickLine={false} axisLine={false} interval={0} />
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={(l, items) => (items?.[0] as { payload?: { department: string } } | undefined)?.payload?.department ?? String(l)} />
              <Bar dataKey="qualified" name="Qualified" stackId="a" fill={GOOD} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
              <Bar dataKey="in_training" name="In training" stackId="a" fill={SERIES_1} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
              <Bar dataKey="expired" name="Expired" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} radius={[0, 3, 3, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
        </Widget>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Widget title="Observations per month" sub={`${plural(observed, 'observation')} in the last ${months} months`} className="lg:col-span-2" aside={<Legend swatch items={[['Passed', SERIES_1], ['Not passed', BAD]]} />}>
          <Chart empty={observed === 0 && `No observation recorded in the last ${months} months`}>
            <BarChart data={monthly} margin={CHART_MARGIN} barCategoryGap="28%">
              <CartesianGrid stroke={GRID_STROKE} vertical={false} />
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />
              <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
              <Bar dataKey="passed" name="Passed" stackId="a" fill={SERIES_1} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
              <Bar dataKey="failed" name="Not passed" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
        </Widget>
        <Widget title="Expiring in 60 days" sub="Qualifications per task" to={`${RECORDS}&view=EXPIRING`}>
          <Bars empty="No qualification expires in the next 60 days" rows={Object.entries(d.expiring.reduce<Record<string, number>>((m, r) => { m[r.task_title] = (m[r.task_title] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, v]) => [k, v] as const)} />
        </Widget>
      </div>
    </div>
  );
}
