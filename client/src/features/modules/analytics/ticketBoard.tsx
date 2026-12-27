// The board shared by the workflow-ticket modules (CAPA, Change Control,
// Deviations), built from the dashboard kit: KPI strip, status / ageing /
// alerts, trends, then a worklist beside a compliance snapshot.
//
// Every figure is derived from the module's own already-loaded tickets. Two
// limits of that data shape what is shown:
//   - a ticket summary carries no closure timestamp, so the closure date is the
//     record's last update (the board says so in its caption);
//   - it carries no stage-entry time either, so "time in stage" is not shown;
//     the stage widget gives the count and the average age of the records there.
import { useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Segmented, Select } from 'antd';
import { CalendarCheck, CheckCircle2, FolderOpen, Hourglass, Inbox, Timer, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { BarChart, Bar, Cell, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, LabelList } from 'recharts';
import { SERIES_1, SERIES_2, GOOD, WARN, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, plural, pretty, shortDate, monthLabel, Widget, Kpi, KpiStrip, Chart, Donut, Bars, Legend, SnapshotChart, TONES, type Alert, type Action, type Snap, type Severity } from '@/components/dashboard/kit';
import { isClosed, isRejected } from '@/components/analytics/metrics';
import type { TicketSummary } from '@/lib/api/ticket';
import type { DrillView, ModuleAnalyticsProps } from './types';

const DAY = 86_400_000;
const PERIODS = [
  { value: 30, tag: '30 d', label: '30 days' },
  { value: 90, tag: '90 d', label: '90 days' },
  { value: 180, tag: '6 mo', label: '6 months' },
  { value: 365, tag: '12 mo', label: '12 months' },
];
const DEFAULT_DAYS = 180;
// Three widgets a row only where each still has room for its legend and axis labels
// (the app sidebar takes 288px); two a row below that, the third spanning both.
const ROW = 'grid grid-cols-1 md:grid-cols-2 min-[1400px]:grid-cols-3 gap-4';
const LAST = 'md:col-span-2 min-[1400px]:col-span-1';
const AGE_BUCKETS = [[7, '0–7 d'], [15, '8–15 d'], [30, '16–30 d'], [60, '31–60 d'], [Infinity, '> 60 d']] as const;
/** Axis labels short enough to sit side by side; the tooltip gives the full name. */
const CATEGORY_SHORT: Record<string, string> = { EQUIPMENT: 'Equip.', DOCUMENTATION: 'Docs' };
const PRIORITY_ORDER = ['urgent', 'critical', 'high', 'medium', 'low'];

/** What a module adds to the common board. */
export interface KpiSpec { label: string; value: ReactNode; note?: string; icon: LucideIcon; tone: keyof typeof TONES; drill?: DrillView }
export interface BoardFacts {
  /** Every record handed to the board. */ all: TicketSummary[];
  /** Records not yet closed or rejected. */ open: TicketSummary[];
  /** Records opened in the selected period. */ openedIn: TicketSummary[];
  /** Records closed or rejected in the selected period. */ closedIn: TicketSummary[];
  /** Open records whose current stage name matches. */ atStage: (re: RegExp) => TicketSummary[];
  period: string;
}
export interface BoardConfig {
  /** "CAPA" / "CAPAs", "change" / "changes", "deviation" / "deviations". */
  one: string; many: string;
  /** Open longer than this many days counts as aged (red ageing bars, worklist flag). */
  ageLimit: number;
  /** Up to two module-specific KPI tiles, appended to the six common ones. */
  kpis: (f: BoardFacts) => KpiSpec[];
  /** Module-specific alert lines and snapshot rows. */
  alerts?: (f: BoardFacts) => { severity: Severity; rows: TicketSummary[]; text: (n: number) => string }[];
  snapshot?: (f: BoardFacts) => Snap[];
  /** Which field the worklist "Type" column shows. */
  worklistType: 'priority' | 'severity';
}

const ms = (iso: string) => new Date(iso).getTime();
const stageOf = (t: TicketSummary) => t.flows[0]?.currentStages[0]?.name ?? 'No stage';
const clip = (s: string, n = 30) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dateWithYear = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' });
const round1 = (n: number) => Math.round(n * 10) / 10;
const countRows = (rows: TicketSummary[], key: (t: TicketSummary) => string | null | undefined, limit = 7): (readonly [string, number])[] => {
  const m = new Map<string, number>();
  for (const t of rows) { const k = key(t); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
};

/** A kit KPI tile that drills through to the module's ticket list. */
function DrillKpi({ spec, onDrill }: { spec: KpiSpec; onDrill?: (v: DrillView) => void }) {
  const tile = <Kpi icon={spec.icon} tone={spec.tone} label={spec.label} value={spec.value} note={spec.note} />;
  if (!onDrill || !spec.drill) return tile;
  const view = spec.drill;
  return <button type="button" onClick={() => onDrill(view)} title="Open the list" className="block h-full w-full rounded-lg text-left transition hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 [&>*]:h-full">{tile}</button>;
}

/** Horizontal bars with room for long labels and a note per row (the kit's Bars truncates at 7rem). */
function StageBars({ rows, empty }: { rows: { label: string; value: number; note: string }[]; empty: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (max === 0) return <div className="flex h-[200px] items-center justify-center text-sm text-gray-400">{empty}</div>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="text-xs" title={`${r.label}: ${r.value} (${r.note})`}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 truncate text-gray-700">{r.label}</span>
            <span className="shrink-0 text-[11px] text-gray-500 tabular-nums">{r.note}</span>
          </div>
          <div className="mt-1 grid grid-cols-[1fr_2rem] items-center gap-2">
            <span className="h-3 rounded bg-gray-100"><span className="block h-full rounded" style={{ width: `${(r.value / max) * 100}%`, minWidth: 4, background: SERIES_1 }} /></span>
            <span className="text-right font-medium text-gray-900 tabular-nums">{r.value}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function TicketBoard({ tickets, onDrill, config: c }: ModuleAnalyticsProps & { config: BoardConfig }) {
  // Period and year live in the address bar, as on the LIMS board.
  const [params, setParams] = useSearchParams();
  const year = /^\d{4}$/.test(params.get('year') ?? '') ? Number(params.get('year')) : undefined;
  const days = PERIODS.some((p) => String(p.value) === params.get('days')) ? Number(params.get('days')) : DEFAULT_DAYS;
  const setFilter = (key: 'days' | 'year', value?: string) => {
    const next = new URLSearchParams(params);
    next.delete('days'); next.delete('year');
    if (value) next.set(key, value);
    setParams(next, { replace: true });
  };

  const d = useMemo(() => {
    const now = Date.now();
    const from = year ? new Date(year, 0, 1).getTime() : now - days * DAY;
    const to = year ? Math.min(new Date(year + 1, 0, 1).getTime() - 1, now) : now;
    const within = (iso: string) => { const x = ms(iso); return x >= from && x <= to; };
    const age = (t: TicketSummary) => Math.floor((now - ms(t.createdAt)) / DAY);
    const overdueDays = (t: TicketSummary) => (t.dueDate ? Math.floor((now - ms(t.dueDate)) / DAY) : -Infinity);
    const isLate = (t: TicketSummary) => !!t.dueDate && ms(t.dueDate) < now;

    const open = tickets.filter((t) => !isClosed(t));
    const overdue = open.filter(isLate);
    const dueSoon = open.filter((t) => !!t.dueDate && !isLate(t) && ms(t.dueDate) - now <= 7 * DAY);
    const onHold = open.filter((t) => t.isOnHold);
    const openedIn = tickets.filter((t) => within(t.createdAt));
    const closedIn = tickets.filter((t) => isClosed(t) && within(t.updatedAt));
    const rejectedIn = closedIn.filter(isRejected);
    const closeDays = closedIn.map((t) => Math.max(0, (ms(t.updatedAt) - ms(t.createdAt)) / DAY)).sort((a, b) => a - b);
    const avgClose = closeDays.length ? round1(closeDays.reduce((a, x) => a + x, 0) / closeDays.length) : null;
    const medianClose = closeDays.length ? round1(closeDays[Math.floor((closeDays.length - 1) / 2)]!) : null;
    const withDue = closedIn.filter((t) => t.dueDate);
    const onTime = withDue.filter((t) => ms(t.updatedAt) <= ms(t.dueDate!));
    const onTimePct = withDue.length ? Math.round((onTime.length / withDue.length) * 100) : null;

    // Status now, across all records.
    const status = [
      { name: 'On track', value: open.filter((t) => !isLate(t) && !t.isOnHold).length, color: SERIES_1 },
      { name: 'Overdue', value: overdue.length, color: BAD },
      { name: 'On hold', value: onHold.filter((t) => !isLate(t)).length, color: WARN },
      { name: 'Closed', value: tickets.filter((t) => isClosed(t) && !isRejected(t)).length, color: GOOD },
      { name: 'Rejected', value: tickets.filter(isRejected).length, color: NEUTRAL },
    ];
    const ageing = AGE_BUCKETS.map(([limit, bucket], i) => ({
      bucket, aged: limit > c.ageLimit,
      count: open.filter((t) => age(t) <= limit && (i === 0 || age(t) > AGE_BUCKETS[i - 1]![0])).length,
    }));

    // Trend buckets: months for a long range, weeks for a short one.
    const monthly = to - from > 100 * DAY;
    const slots: { label: string; start: number; end: number }[] = [];
    if (monthly) {
      const f = new Date(from);
      for (let y = f.getFullYear(), m = f.getMonth(); new Date(y, m, 1).getTime() <= to; m === 11 ? (y++, m = 0) : m++) {
        slots.push({ label: monthLabel(`${y}-${String(m + 1).padStart(2, '0')}`), start: new Date(y, m, 1).getTime(), end: new Date(y, m + 1, 1).getTime() });
      }
    } else {
      for (let s = from; s <= to; s += 7 * DAY) slots.push({ label: shortDate(new Date(s)), start: s, end: s + 7 * DAY });
    }
    const trend = slots.map((s) => {
      const inSlot = (iso: string) => { const x = ms(iso); return x >= s.start && x < s.end; };
      const closed = closedIn.filter((t) => inSlot(t.updatedAt));
      return {
        label: s.label,
        opened: openedIn.filter((t) => inSlot(t.createdAt)).length,
        closed: closed.length,
        avg_days: closed.length ? round1(closed.reduce((a, t) => a + Math.max(0, ms(t.updatedAt) - ms(t.createdAt)) / DAY, 0) / closed.length) : null,
      };
    });

    const stageMap = new Map<string, TicketSummary[]>();
    for (const t of open) { const k = stageOf(t); stageMap.set(k, [...(stageMap.get(k) ?? []), t]); }
    const stages = [...stageMap.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 5)
      .map(([label, rows]) => ({ label, value: rows.length, note: `avg ${Math.round(rows.reduce((a, t) => a + age(t), 0) / rows.length)} d open` }));

    const category = countRows(openedIn, (t) => t.classification).map(([key, count]) => ({ label: CATEGORY_SHORT[key] ?? pretty(key), name: pretty(key), count }));
    const department = countRows(openedIn, (t) => t.department?.name);
    const severity = [...new Map(openedIn.filter((t) => t.severity).map((t) => [t.severity!.name, t.severity!.level])).entries()]
      .sort((a, b) => b[1] - a[1]).map(([name]) => [name, openedIn.filter((t) => t.severity?.name === name).length] as const);
    const owners = countRows(open, (t) => t.assignee?.name ?? 'Unassigned');
    const rank = (name: string) => { const i = PRIORITY_ORDER.indexOf(name.toLowerCase()); return i < 0 ? PRIORITY_ORDER.length : i; };
    const priority = [...new Set(open.map((t) => t.priority?.name).filter((x): x is string => !!x))].sort((a, b) => rank(a) - rank(b))
      .map((label) => {
        const rows = open.filter((t) => t.priority?.name === label);
        const late = rows.filter(isLate).length;
        return { label, on_track: rows.length - late, overdue: late };
      });

    const stale = open.filter((t) => now - ms(t.updatedAt) > 30 * DAY);
    const veryOld = open.filter((t) => age(t) > 60);
    const noDue = open.filter((t) => !t.dueDate);
    const noOwner = open.filter((t) => !t.assignee);
    const escalated = open.filter((t) => t.escalationLevel > 0);
    const oldest = open.reduce<TicketSummary | null>((a, t) => (!a || ms(t.createdAt) < ms(a.createdAt) ? t : a), null);

    // Worklist: open records, late first, then by due date (or by age when no due date is set).
    const actions = open.map((t): Action => {
      const late = isLate(t);
      return {
        id: t.id, record: t.uniqueId, detail: t.title, to: `/tickets/${t.id}`, late,
        queue: late ? 'Overdue' : t.isOnHold ? 'On hold' : dueSoon.includes(t) ? 'Due in 7 d' : 'In progress',
        type: (c.worklistType === 'severity' ? t.severity?.name ?? t.priority?.name : t.priority?.name ?? t.severity?.name) ?? '—',
        status: t.isOnHold ? 'On hold' : clip(stageOf(t), 22),
        when: t.dueDate ? dateWithYear(t.dueDate) : `${age(t)} d open`,
        sort: t.dueDate ? ms(t.dueDate) : ms(t.createdAt) + c.ageLimit * DAY,
      };
    }).sort((a, b) => Number(b.late) - Number(a.late) || a.sort - b.sort).slice(0, 60);

    return {
      open, overdue, dueSoon, onHold, openedIn, closedIn, rejectedIn, avgClose, medianClose, withDue, onTime, onTimePct,
      status, ageing, monthly, trend, stages, category, department, severity, owners, priority,
      stale, veryOld, noDue, noOwner, escalated, oldest, actions, age, overdueDays,
    };
  }, [tickets, days, year, c]);

  const period = year ? String(year) : PERIODS.find((p) => p.value === days)!.label;
  // Non-breaking, so a KPI label wraps before the period and not inside it.
  const tag = year ? String(year) : PERIODS.find((p) => p.value === days)!.tag.replace(' ', '\u00a0');
  const inPeriod = year ? `in ${year}` : `in the last ${period}`;
  const facts: BoardFacts = {
    all: tickets, open: d.open, openedIn: d.openedIn, closedIn: d.closedIn, period,
    atStage: (re) => d.open.filter((t) => t.flows[0]?.currentStages.some((s) => re.test(s.name))),
  };
  const years = [...new Set([new Date().getFullYear(), ...tickets.map((t) => new Date(t.createdAt).getFullYear())])].sort((a, b) => b - a);
  const names = (n: number) => plural(n, c.one, c.many);
  const list = '?tab=workspace';

  // Alerts: one line per condition; a line about a single record opens that record.
  const alerts: Alert[] = [];
  const alert = (severity: Severity, rows: TicketSummary[], text: (n: number) => string) => {
    if (rows.length) alerts.push({ severity, text: text(rows.length), to: rows.length === 1 ? `/tickets/${rows[0]!.id}` : list });
  };
  const longOverdue = d.overdue.filter((t) => d.overdueDays(t) > 30);
  alert('critical', d.overdue, (n) => `${names(n)} past the due date`);
  alert('critical', longOverdue, (n) => `${names(n)} overdue over 30 days`);
  alert('critical', d.escalated, (n) => `${names(n)} escalated`);
  for (const a of c.alerts?.(facts) ?? []) alert(a.severity, a.rows, a.text);
  alert('warning', d.dueSoon, (n) => `${names(n)} due within 7 days`);
  alert('warning', d.veryOld, (n) => `${names(n)} open over 60 days`);
  alert('warning', d.stale, (n) => `${names(n)} idle for 30 days`);
  alert('warning', d.onHold, (n) => `${names(n)} on hold`);
  alert('warning', d.noDue, (n) => `${names(n)} with no due date`);
  alert('warning', d.noOwner, (n) => `${names(n)} with no owner`);

  const flag = (n: number, bad: Snap['state'] = 'bad'): Snap['state'] => (n > 0 ? bad : 'ok');
  const snap: Snap[] = [
    { label: `Overdue ${c.many}`, value: d.overdue.length, state: flag(d.overdue.length) },
    { label: 'Overdue by more than 30 days', value: longOverdue.length, state: flag(longOverdue.length) },
    { label: 'Open for more than 60 days', value: d.veryOld.length, state: flag(d.veryOld.length, 'warn') },
    { label: 'No update in 30 days', value: d.stale.length, state: flag(d.stale.length, 'warn') },
    { label: 'Open without a due date', value: d.noDue.length, state: flag(d.noDue.length, 'warn') },
    { label: 'Open without an owner', value: d.noOwner.length, state: flag(d.noOwner.length, 'warn') },
    { label: 'On hold', value: d.onHold.length, state: flag(d.onHold.length, 'warn') },
    { label: 'Escalated', value: d.escalated.length, state: flag(d.escalated.length) },
    ...(c.snapshot?.(facts) ?? []),
    { label: `Closed by due date, ${period}`, value: d.onTimePct == null ? '—' : `${d.onTime.length} of ${d.withDue.length}`, state: d.onTimePct == null ? 'info' : d.onTimePct >= 90 ? 'ok' : d.onTimePct >= 70 ? 'warn' : 'bad' },
    { label: `Rejected, ${period}`, value: d.rejectedIn.length, state: 'info' },
    ...(d.oldest ? [{ label: 'Oldest open record', value: `${d.oldest.uniqueId} · ${d.age(d.oldest)} d`, state: (d.age(d.oldest) > 60 ? 'warn' : 'info') as Snap['state'], to: `/tickets/${d.oldest.id}` }] : []),
  ];

  const kpis: KpiSpec[] = [
    { icon: FolderOpen, tone: 'blue', label: `Open ${c.many}`, value: d.open.length, note: `${d.onHold.length} on hold`, drill: 'open' },
    { icon: Hourglass, tone: d.overdue.length ? 'red' : 'green', label: 'Overdue', value: d.overdue.length, note: `${d.dueSoon.length} due in 7 days`, drill: 'overdue' },
    { icon: Inbox, tone: 'blue', label: `Opened, ${tag}`, value: d.openedIn.length, note: `${d.openedIn.filter((t) => !isClosed(t)).length} still open`, drill: 'all' },
    { icon: CheckCircle2, tone: 'green', label: `Closed, ${tag}`, value: d.closedIn.length, note: `${d.rejectedIn.length} rejected`, drill: 'completed' },
    { icon: Timer, tone: 'slate', label: 'Avg days to close', value: d.avgClose == null ? '—' : `${d.avgClose} d`, note: d.medianClose == null ? 'No closures' : `Median ${d.medianClose} d` },
    { icon: CalendarCheck, tone: 'slate', label: 'On-time closure', value: d.onTimePct == null ? '—' : `${d.onTimePct}%`, note: d.withDue.length ? `${d.onTime.length} of ${d.withDue.length} on time` : 'No due dates' },
    ...c.kpis(facts).slice(0, 2),
  ];

  const xAxis = <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={18} />;
  const xAll = <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />;
  const yCount = <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />;
  const gridLines = <CartesianGrid stroke={GRID_STROKE} vertical={false} />;
  const slotLabel = (l: ReactNode) => (d.monthly ? String(l) : `Week of ${l}`);
  const per = d.monthly ? 'Per month' : 'Per week';

  return (
    <div className="space-y-4">
      {/* Period filter */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <p className="text-[11px] text-gray-500">
          <span className="tabular-nums">{plural(tickets.length, 'record')}</span> · open, overdue and ageing are as of now · the closure date is the record’s last update
        </p>
        <div className="flex items-center gap-2">
          <Segmented size="small" aria-label="Period" value={year ? undefined : days} onChange={(v) => setFilter('days', v === DEFAULT_DAYS ? undefined : String(v))} options={PERIODS.map((p) => ({ value: p.value, label: <span title={`Last ${p.label}`}>{p.tag}</span> }))} />
          <Select size="small" aria-label="Year" allowClear placeholder="Year" style={{ width: 86 }} value={year} onChange={(v) => setFilter('year', v ? String(v) : undefined)} options={years.map((y) => ({ value: y, label: String(y) }))} />
          {(year || days !== DEFAULT_DAYS) && <button type="button" onClick={() => setFilter('days')} title="Reset period" aria-label="Reset period" className={ICON_BTN}><X size={14} /></button>}
        </div>
      </div>

      <KpiStrip>{kpis.map((k) => <DrillKpi key={k.label} spec={k} onDrill={onDrill} />)}</KpiStrip>

      {/* Status, ageing, alerts */}
      <div className={ROW}>
        <Widget title={`${cap(c.many)} by status`} sub="All records, as of now">
          <Donut data={d.status} unit={c.many} empty={`No ${c.many} yet`} />
        </Widget>
        <Widget title={`Open ${c.one} ageing`} sub="Days since opened">
          <Chart empty={d.open.length === 0 && `No open ${c.many}`}>
            <BarChart data={d.ageing} margin={CHART_MARGIN} barCategoryGap="30%">
              {gridLines}
              <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, `Open ${c.many}`]} />
              <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {d.ageing.map((a) => <Cell key={a.bucket} fill={a.aged ? BAD : SERIES_1} />)}
                <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#374151' }} />
              </Bar>
            </BarChart>
          </Chart>
          <Legend swatch items={[[`Up to ${c.ageLimit} days`, SERIES_1], [`Older than ${c.ageLimit} days`, BAD]]} />
        </Widget>
        <SnapshotChart rows={snap} className={LAST} />
      </div>

      {/* Throughput and where the open records sit */}
      <div className={ROW}>
        <Widget title={`${cap(c.many)} opened and closed`} sub={`${per} · ${d.openedIn.length} opened, ${d.closedIn.length} closed`} className="md:col-span-2" aside={<Legend swatch items={[['Opened', SERIES_2], ['Closed', SERIES_1]]} />}>
          <Chart empty={d.trend.every((w) => !w.opened && !w.closed) && `No ${c.many} opened or closed ${inPeriod}`}>
            <BarChart data={d.trend} margin={CHART_MARGIN} barCategoryGap="24%" barGap={2}>
              {gridLines}{xAxis}{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={slotLabel} />
              <Bar dataKey="opened" name="Opened" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="closed" name="Closed" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
        </Widget>
        <Widget title="Open by workflow stage" sub="Count and average age of the records at each stage" className={LAST}>
          <StageBars rows={d.stages} empty={`No open ${c.many}`} />
        </Widget>
      </div>

      {/* Closure time and where records come from */}
      <div className={ROW}>
        <Widget title="Days to close" sub={`Average, opened to closed · ${per.toLowerCase()}`}>
          <Chart empty={d.closedIn.length === 0 && `No ${c.many} closed ${inPeriod}`}>
            <LineChart data={d.trend} margin={{ ...CHART_MARGIN, left: -8 }}>
              {gridLines}{xAxis}
              <YAxis tick={AXIS} tickLine={false} axisLine={false} unit=" d" />
              <Tooltip {...TIP} labelFormatter={slotLabel} formatter={(v) => [`${v} days`, 'Average to close']} />
              {d.avgClose != null && <ReferenceLine y={d.avgClose} stroke="#9ca3af" strokeDasharray="4 4" />}
              <Line type="linear" dataKey="avg_days" stroke={SERIES_1} strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />
            </LineChart>
          </Chart>
          {d.avgClose != null && <p className="text-[11px] text-gray-500">Dashed line: period average {d.avgClose} d</p>}
        </Widget>
        <Widget title="By category" sub={`${cap(c.many)} opened ${inPeriod}`}>
          <Chart empty={d.category.length === 0 && `No ${c.many} with a category opened ${inPeriod}`}>
            <BarChart data={d.category} margin={CHART_MARGIN} barCategoryGap="30%">
              {gridLines}
              <XAxis dataKey="label" tick={{ ...AXIS, fontSize: 10 }} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, cap(c.many)]} labelFormatter={(_l, items) => String((items?.[0]?.payload as { name?: string } | undefined)?.name ?? _l)} />
              <Bar dataKey="count" fill={SERIES_1} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#374151' }} />
              </Bar>
            </BarChart>
          </Chart>
        </Widget>
        <Widget title="By department" sub={`${cap(c.many)} opened ${inPeriod}`} className={LAST}>
          <Bars rows={d.department} empty={`No ${c.many} with a department opened ${inPeriod}`} />
        </Widget>
      </div>

      {/* Priority, severity, owners */}
      <div className={ROW}>
        <Widget title="Open by priority" sub="Against the due date" aside={<Legend swatch items={[['On track', SERIES_1], ['Overdue', BAD]]} />}>
          <Chart empty={d.priority.length === 0 && `No open ${c.many} with a priority`}>
            <BarChart data={d.priority} margin={CHART_MARGIN} barCategoryGap="34%">
              {gridLines}{xAll}{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
              <Bar dataKey="on_track" name="On track" stackId="a" fill={SERIES_1} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
              <Bar dataKey="overdue" name="Overdue" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
        </Widget>
        <Widget title="By severity" sub={`${cap(c.many)} opened ${inPeriod}`}>
          <Bars rows={d.severity} empty={`No ${c.many} with a severity opened ${inPeriod}`} />
        </Widget>
        <Widget title="Open by owner" sub="Assigned person" className={LAST}>
          <Bars rows={d.owners} empty={`No open ${c.many}`} />
        </Widget>
      </div>
    </div>
  );
}
