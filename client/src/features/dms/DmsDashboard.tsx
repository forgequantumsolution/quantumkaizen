// Document dashboard, built from the shared dashboard kit: a KPI strip, status
// and approval ageing beside the alerts, trends, then the pending-actions
// worklist beside the compliance snapshot. One request (GET /dms/overview)
// feeds all of it; every figure is derived from the documents on record.
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Select, Segmented } from 'antd';
import { X, RefreshCw, Printer, FileCheck2, FilePen, Stamp, CalendarClock, CalendarX, FilePlus2, Timer, BookOpenCheck } from 'lucide-react';
import { LineChart, Line, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, LabelList } from 'recharts';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { SERIES_1, SERIES_2, VIOLET, GOOD, WARN, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, plural, monthLabel, Widget, Kpi, KpiStrip, Chart, Donut, Bars, Legend, SnapshotChart, type Alert, type Action, type Snap, type Severity, BoardSkeleton } from '@/components/dashboard/kit';
import { useDmsOverview, DOC_TYPE_LABELS, type DocumentStatus, type DocumentType } from '@/lib/api/dms';
import ControlDashboard from './components/ControlDashboard';

const PERIODS = [
  { value: 90, tag: '90 d', label: '90 days' },
  { value: 180, tag: '6 mo', label: '6 months' },
  { value: 365, tag: '12 mo', label: '12 months' },
];
const DEFAULT_DAYS = 365;
const FILTER_KEYS = ['days', 'year', 'type', 'dept'] as const;
const DAY = 86_400_000;
/** Third widget of a row: takes the full second line while the row has two columns. */
const LAST = 'md:col-span-2 xl:col-span-1';

// Six lifecycle states need one colour more than the kit's categories offer.
const SLATE = '#475569';
const STATUS: [DocumentStatus, string, string][] = [
  ['DRAFT', 'Draft', SERIES_1], ['IN_REVIEW', 'In review', SERIES_2], ['APPROVED', 'Approved', VIOLET],
  ['EFFECTIVE', 'Effective', GOOD], ['SUPERSEDED', 'Superseded', NEUTRAL], ['RETIRED', 'Retired', SLATE],
];

/** Dates here span years (a review can be a year late), so the year is shown. */
const fullDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
const list = (status?: string) => `/dms?view=list${status ? `&status=${status}` : ''}`;

export default function DmsDashboard() {
  // Filters live in the address bar, so a filtered view can be bookmarked or shared.
  const [params, setParams] = useSearchParams();
  const days = PERIODS.some((p) => String(p.value) === params.get('days')) ? Number(params.get('days')) : DEFAULT_DAYS;
  const year = /^\d{4}$/.test(params.get('year') ?? '') ? Number(params.get('year')) : undefined;
  const type = params.get('type') && params.get('type')! in DOC_TYPE_LABELS ? (params.get('type') as DocumentType) : undefined;
  const departmentId = params.get('dept') ?? undefined;
  const setFilter = (key: (typeof FILTER_KEYS)[number], value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    // A rolling period and a calendar year are alternatives: choosing one clears the other.
    if (key === 'days') next.delete('year');
    if (key === 'year' && value) next.delete('days');
    setParams(next, { replace: true });
  };
  const reset = () => {
    const next = new URLSearchParams(params);
    FILTER_KEYS.forEach((k) => next.delete(k));
    setParams(next, { replace: true });
  };
  const { data: d, isLoading, isError, isFetching, refetch } = useDmsOverview({ days, year, type, departmentId });
  const period = year ? String(year) : PERIODS.find((p) => p.value === days)!.label;
  const periodTag = year ? String(year) : PERIODS.find((p) => p.value === days)!.tag;
  const inPeriod = year ? `in ${year}` : `in the last ${period}`;

  if (isLoading) return <BoardSkeleton />;
  if (isError || !d) {
    return (
      <Widget title="Document overview">
        <p className="text-sm text-gray-700">The dashboard could not be loaded.</p>
        <button type="button" onClick={() => refetch()} className="mt-3 text-sm font-medium text-blue-700 hover:underline">Try again</button>
      </Widget>
    );
  }

  const count = (s: DocumentStatus) => d.by_status.find((r) => r.key === s)?.count ?? 0;
  const a = d.approval;
  const rv = d.review;
  const ack = d.acknowledgement;
  const tte = d.time_to_effective;
  const filtered = !!type || !!departmentId;
  const lateApproval = `${a.late_days} days`;

  // Alerts: what needs action, worst first.
  const alerts: Alert[] = [];
  const alert = (severity: Severity, n: number, text: (n: number) => string, to: string) => { if (n > 0) alerts.push({ severity, text: text(n), to }); };
  alert('critical', rv.overdue, (n) => `${plural(n, 'effective document')} past the periodic review date`, list('REVIEW_DUE'));
  alert('critical', a.over_30_days, (n) => `${plural(n, 'document')} waiting for approval for more than 30 days`, list('IN_REVIEW'));
  alert('warning', a.over_14_days - a.over_30_days, (n) => `${plural(n, 'document')} waiting for approval for more than ${lateApproval}`, list('IN_REVIEW'));
  alert('warning', rv.due_30d, (n) => `${plural(n, 'periodic review')} due within 30 days`, list('REVIEW_DUE'));
  alert('warning', ack.pending_over_14_days, (n) => `${plural(n, 'read acknowledgement')} pending for more than ${ack.late_days} days`, list('EFFECTIVE'));
  alert('warning', rv.no_review_date, (n) => `${plural(n, 'effective document')} without a periodic review date`, list('EFFECTIVE'));
  alert('warning', d.drafts.idle, (n) => `${plural(n, 'draft')} not changed for more than ${d.drafts.idle_days} days`, list('DRAFT'));
  alert('warning', d.library.without_owner, (n) => `${plural(n, 'document')} without an owner`, list());

  // Pending actions: one worklist across the queues, late items first.
  const actions: Action[] = [
    ...a.list.map((x): Action => ({ id: `a${x.id}`, queue: 'Approval', record: x.doc_number, type: 'Approval', detail: x.title, status: 'Waiting', when: `${x.age_days} d`, late: x.age_days > a.late_days, to: `/dms/${x.id}`, sort: +new Date(x.since) + a.late_days * DAY })),
    ...rv.list.map((x): Action => ({ id: `r${x.id}`, queue: 'Periodic review', record: x.doc_number, type: 'Review', detail: x.title, status: x.overdue ? 'Overdue' : 'Due soon', when: fullDate(x.review_due_date), late: x.overdue, to: `/dms/${x.id}`, sort: +new Date(x.review_due_date) })),
    ...ack.by_document.map((x): Action => {
      const age = Math.floor((Date.now() - +new Date(x.oldest_assigned_at)) / DAY);
      return { id: `k${x.id}`, queue: 'Reading', record: x.doc_number, type: 'Reading', detail: x.title, status: `${x.pending} of ${x.total} unread`, when: `${age} d`, late: age > ack.late_days, to: `/dms/${x.id}`, sort: +new Date(x.oldest_assigned_at) + ack.late_days * DAY };
    }),
    ...d.drafts.list.map((x): Action => ({ id: `d${x.id}`, queue: 'Drafts', record: x.doc_number, type: 'Draft', detail: x.title, status: x.idle_days > d.drafts.idle_days ? 'Idle' : 'In draft', when: `${x.idle_days} d`, late: x.idle_days > d.drafts.idle_days, to: `/dms/${x.id}`, sort: +new Date(x.updated_at) + d.drafts.idle_days * DAY })),
  ];

  // Compliance snapshot: single figures that do not need a chart.
  const snap: Snap[] = [];
  const push = (label: string, value: ReactNode, state: Snap['state'], to?: string) => snap.push({ label, value, state, to });
  const flag = (n: number, bad: Snap['state'] = 'bad'): Snap['state'] => (n > 0 ? bad : 'ok');
  push('Periodic reviews on schedule', rv.on_schedule_pct == null ? '—' : `${rv.on_schedule_pct}%`, rv.on_schedule_pct == null ? 'info' : flag(rv.overdue), list('REVIEW_DUE'));
  push('Effective documents past review date', rv.overdue, flag(rv.overdue), list('REVIEW_DUE'));
  push('Periodic reviews due in 30 days', rv.due_30d, flag(rv.due_30d, 'warn'), list('REVIEW_DUE'));
  push('Effective documents without a review date', rv.no_review_date, flag(rv.no_review_date, 'warn'), list('EFFECTIVE'));
  push('Documents waiting for approval', a.waiting, 'info', list('IN_REVIEW'));
  push(`Waiting for approval more than ${lateApproval}`, a.over_14_days, flag(a.over_14_days, a.over_30_days ? 'bad' : 'warn'), list('IN_REVIEW'));
  if (a.cycle.count > 0) push(`Approval step, average, ${period}`, `${a.cycle.avg_days} d (${plural(a.cycle.count, 'approval')})`, 'info');
  push('Read acknowledgements pending', `${ack.pending} of ${ack.assigned}`, flag(ack.pending, 'warn'), list('EFFECTIVE'));
  push(`Pending reads older than ${ack.late_days} days`, ack.pending_over_14_days, flag(ack.pending_over_14_days), list('EFFECTIVE'));
  push(`Drafts idle more than ${d.drafts.idle_days} days`, `${d.drafts.idle} of ${d.drafts.total}`, flag(d.drafts.idle, 'warn'), list('DRAFT'));
  push('Documents without an owner', d.library.without_owner, flag(d.library.without_owner, 'warn'), list());
  push('Documents revised at least once', `${d.library.revised} of ${d.total}`, 'info', list());
  push(`Revisions started, ${period}`, d.library.revisions_in_period, 'info');
  push('Superseded · retired', `${count('SUPERSEDED')} · ${count('RETIRED')}`, 'info', list('RETIRED'));

  const monthly = d.monthly.map((m) => ({ ...m, label: monthLabel(m.month) }));
  // Six months ahead never repeat a month, so the month alone names the bar.
  const reviews = rv.by_month.map((m) => ({ ...m, label: m.month === 'Overdue' ? 'Overdue' : monthLabel(m.month).split(' ')[0] }));
  const xAxis = <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={14} />;
  const yCount = <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />;
  const gridLines = <CartesianGrid stroke={GRID_STROKE} vertical={false} />;
  const topLabel = { fontSize: 11, fill: '#374151' };

  return (
    <div className="space-y-4">
      <HeaderActions>
        <Segmented size="small" aria-label="Period" value={year ? undefined : days} onChange={(v) => setFilter('days', String(v))} options={PERIODS.map((p) => ({ value: p.value, label: <span title={`Last ${p.label}`}>{p.tag}</span> }))} />
        <Select size="small" aria-label="Year" allowClear placeholder="Year" style={{ width: 86 }} value={year}
          onChange={(v) => setFilter('year', v ? String(v) : undefined)} options={d.years.map((y) => ({ value: y, label: String(y) }))} />
        <Select size="small" aria-label="Document type" allowClear placeholder="All types" style={{ width: 98 }} popupMatchSelectWidth={180} value={type}
          onChange={(v) => setFilter('type', v)} options={d.types.map((t) => ({ value: t, label: DOC_TYPE_LABELS[t] ?? t }))} />
        {d.departments.length > 0 && (
          <Select size="small" aria-label="Department" showSearch allowClear placeholder="All depts" style={{ width: 108 }} popupMatchSelectWidth={220} value={d.departments.some((x) => x.id === departmentId) ? departmentId : undefined} optionFilterProp="label"
            onChange={(v) => setFilter('dept', v)} options={d.departments.map((x) => ({ value: x.id, label: x.name }))} />
        )}
        {(filtered || year || days !== DEFAULT_DAYS) && (
          <button type="button" onClick={reset} title="Reset filters" aria-label="Reset filters" className={ICON_BTN}><X size={14} /></button>
        )}
        <button type="button" onClick={() => window.print()} title="Print" aria-label="Print" className={ICON_BTN}><Printer size={14} /></button>
        <button type="button" onClick={() => refetch()} disabled={isFetching} title={`Refresh (figures as of ${new Date(d.generated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`} aria-label="Refresh" className={ICON_BTN}><RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /></button>
      </HeaderActions>

      {/* KPI strip */}
      <KpiStrip>
        <Kpi icon={FileCheck2} tone="green" label="Effective documents" value={count('EFFECTIVE')} note={`${d.total} in the library`} to={list('EFFECTIVE')} />
        <Kpi icon={FilePen} tone={d.drafts.idle ? 'amber' : 'blue'} label="In draft" value={d.drafts.total} note={`${d.drafts.idle} idle over ${d.drafts.idle_days} d`} to={list('DRAFT')} />
        <Kpi icon={Stamp} tone={a.over_30_days ? 'red' : a.over_14_days ? 'amber' : 'blue'} label="Awaiting approval" value={a.waiting} note={`${a.over_14_days} waiting over ${a.late_days} d`} to={list('IN_REVIEW')} />
        <Kpi icon={CalendarClock} tone={rv.due_30d ? 'amber' : 'green'} label="Review due, 30 days" value={rv.due_30d} note="Periodic review" to={list('REVIEW_DUE')} />
        <Kpi icon={CalendarX} tone={rv.overdue ? 'red' : 'green'} label="Review overdue" value={rv.overdue} note={rv.on_schedule_pct == null ? 'No reviews scheduled' : `${rv.on_schedule_pct}% on time`} to={list('REVIEW_DUE')} />
        <Kpi icon={FilePlus2} tone="slate" label={`Made effective, ${periodTag}`} value={d.effective_in_period} note={`${d.created_in_period} created`} />
        <Kpi icon={Timer} tone="slate" label="Draft to effective" value={tte.avg_days == null ? '—' : `${tte.avg_days} d`} note={tte.p90_days == null ? 'None made effective' : `P90 ${tte.p90_days} d`} />
        <Kpi icon={BookOpenCheck} tone={ack.pct == null ? 'slate' : ack.pending_over_14_days ? 'red' : ack.pending ? 'amber' : 'green'} label="Read and understood" value={ack.pct == null ? '—' : `${ack.pct}%`} note={ack.assigned ? `${ack.pending} of ${ack.assigned} pending` : 'No readers assigned'} />
      </KpiStrip>

      {/* Status, ageing, alerts */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <Widget title="Documents by status" to={list()}>
          <Donut data={STATUS.map(([key, name, color]) => ({ name, value: count(key), color }))} unit="documents" empty={filtered ? 'No documents match the filters' : 'No documents yet'} />
        </Widget>
        <Widget title="Approval ageing" sub="Days waiting since submitted for review" to={list('IN_REVIEW')}>
          <Chart empty={a.waiting === 0 && 'No documents waiting for approval'}>
            <BarChart data={a.ageing} margin={CHART_MARGIN} barCategoryGap="30%">
              {gridLines}
              <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Waiting for approval']} />
              <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {a.ageing.map((x, i) => <Cell key={x.bucket} fill={i >= 3 ? BAD : SERIES_1} />)}
                <LabelList dataKey="count" position="top" style={topLabel} />
              </Bar>
            </BarChart>
          </Chart>
          <Legend swatch items={[[`Up to ${lateApproval}`, SERIES_1], [`Older than ${lateApproval}`, BAD]]} />
        </Widget>
        <SnapshotChart rows={snap} className={LAST} />
      </div>

      {/* Throughput and the review calendar */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <Widget title="Documents created and made effective" sub={`Per month · ${d.created_in_period} created, ${d.effective_in_period} made effective`} className="md:col-span-2" aside={<Legend swatch items={[['Created', SERIES_1], ['Made effective', SERIES_2]]} />}>
          <Chart empty={monthly.every((m) => !m.created && !m.effective) && `No documents created or made effective ${inPeriod}`}>
            <BarChart data={monthly} margin={CHART_MARGIN} barCategoryGap="24%" barGap={2}>
              {gridLines}{xAxis}{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
              <Bar dataKey="created" name="Created" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="effective" name="Made effective" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
        </Widget>
        <Widget title="Periodic reviews ahead" sub="Effective documents, next six months" className={LAST} to={list('REVIEW_DUE')}>
          <Chart empty={reviews.every((m) => !m.due) && 'No periodic reviews due in the next six months'}>
            <BarChart data={reviews} margin={CHART_MARGIN} barCategoryGap="30%">
              {gridLines}
              <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={(l, p) => monthLabel(String(p?.[0]?.payload?.month ?? l))} formatter={(v) => [v, 'Reviews']} />
              <Bar dataKey="due" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {reviews.map((m) => <Cell key={m.month} fill={m.month === 'Overdue' ? BAD : SERIES_1} />)}
                <LabelList dataKey="due" position="top" style={topLabel} />
              </Bar>
            </BarChart>
          </Chart>
          <Legend swatch items={[['Due', SERIES_1], ['Overdue', BAD]]} />
        </Widget>
      </div>

      {/* Cycle time and the shape of the library */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <Widget title="Draft to effective" sub="Average days, by month made effective">
          <Chart empty={tte.count === 0 && `No documents made effective ${inPeriod}`}>
            <LineChart data={monthly} margin={{ ...CHART_MARGIN, left: -8 }}>
              {gridLines}{xAxis}
              <YAxis tick={AXIS} tickLine={false} axisLine={false} unit=" d" />
              <Tooltip {...TIP} formatter={(v) => [`${v} days`, 'Draft to effective']} />
              {tte.avg_days != null && <ReferenceLine y={tte.avg_days} stroke="#9ca3af" strokeDasharray="4 4" />}
              <Line type="linear" dataKey="avg_days_to_effective" stroke={SERIES_1} strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />
            </LineChart>
          </Chart>
          {tte.avg_days != null && <p className="text-[11px] text-gray-500">Dashed line: period average {tte.avg_days} d over {plural(tte.count, 'document')}</p>}
        </Widget>
        <Widget title="Documents by type" sub={plural(d.total, 'document')} to={list()}>
          <Bars rows={d.by_type.map((t) => [DOC_TYPE_LABELS[t.key] ?? t.key, t.total] as const)} empty="No documents yet" />
        </Widget>
        <Widget title="Documents by department" className={LAST} sub={d.by_department.length === 8 ? 'Largest eight' : undefined} to={list()}>
          <Bars rows={d.by_department.map((x) => [x.name, x.count] as const)} empty="No documents yet" />
        </Widget>
      </div>

      {/* In-force library and reading */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <Widget title="Age of effective documents" sub="Time since the current revision took effect" to={list('EFFECTIVE')}>
          <Chart empty={d.in_force_age.every((x) => !x.count) && 'No effective documents'}>
            <BarChart data={d.in_force_age} margin={CHART_MARGIN} barCategoryGap="30%">
              {gridLines}
              <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Effective documents']} />
              <Bar dataKey="count" fill={SERIES_1} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="count" position="top" style={topLabel} />
              </Bar>
            </BarChart>
          </Chart>
        </Widget>
        <Widget title="Read and understood" sub="Readers assigned to the revisions now in force">
          <Donut data={[{ name: 'Acknowledged', value: ack.acknowledged, color: GOOD }, { name: 'Pending', value: ack.pending, color: WARN }]} unit="assigned" empty="No readers assigned to effective documents" />
        </Widget>
        <Widget title="Pending reads by document" className={LAST} sub="Readers who have not acknowledged yet">
          <Bars rows={[...ack.by_document].sort((x, y) => y.pending - x.pending).slice(0, 7).map((x) => [x.doc_number, x.pending] as const)} empty="No reads pending" />
        </Widget>
      </div>

      {/* Document control: controlled copies, change requests, scheduled effective dates */}
      <ControlDashboard />
    </div>
  );
}
