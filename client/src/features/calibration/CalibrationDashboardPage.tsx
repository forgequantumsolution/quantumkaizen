// Calibration overview, laid out as a board of compact widgets: a KPI strip,
// calibration status, overdue ageing and alerts, the workload ahead, trends,
// then a pending-actions worklist beside a compliance snapshot.
// One request returns a block per surface; the server leaves out the blocks the
// signed-in user may not read and the ones the industry pack does not have
// (in-use checks, MSA), so a widget is shown only when its data arrived.
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Select, Segmented } from 'antd';
import {
  Info, X, RefreshCw, Printer, Ruler, ShieldCheck, AlertTriangle, CalendarClock, ClipboardCheck, CalendarCheck, ShieldAlert, BadgeCheck,
} from 'lucide-react';
import { BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
import PageContainer from '@/components/layout/PageContainer';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { SERIES_1, SERIES_2, VIOLET, GOOD, WARN, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, plural, pretty, shortDate, monthLabel, Widget, Kpi, KpiStrip, Chart, Donut, Bars, Legend, SnapshotChart, type Alert, type Action, type Snap, type Severity, BoardSkeleton } from '@/components/dashboard/kit';
import { useAuthStore } from '@/stores/authStore';
import {
  useCalibrationBoard, KIND_LABELS, STATUS_BADGE, EVENT_STATUS_BADGE,
  type CalibrationBoard, type BoardGranularity, type InstrumentKind,
} from '@/lib/api/calibration';

const PERIODS = [
  { value: 30, tag: '30 d', label: '30 days' },
  { value: 90, tag: '90 d', label: '90 days' },
  { value: 180, tag: '6 mo', label: '6 months' },
  { value: 365, tag: '12 mo', label: '12 months' },
];
const KINDS = Object.keys(KIND_LABELS) as InstrumentKind[];
const DAY = 86_400_000;

/** Everything on the board that someone should act on, worst first. */
export function alertItems(d: CalibrationBoard): Alert[] {
  const out: Alert[] = [];
  const add = (severity: Severity, count: number | undefined, text: (n: number) => string, to: string) => {
    if (count && count > 0) out.push({ severity, text: text(count), to });
  };
  const i = d.instruments;
  add('critical', i?.overdue_critical, (n) => `${plural(n, 'critical instrument')} overdue for calibration`, '/calibration/instruments?status=OVERDUE');
  add('critical', d.oot?.open_unassessed, (n) => `${plural(n, 'OOT result')} with no impact assessment`, '/calibration/oot');
  add('critical', d.oot?.open_over_30_days, (n) => `${plural(n, 'OOT assessment')} open over 30 days`, '/calibration/oot');
  add('critical', d.standards?.lapsed, (n) => `${plural(n, 'reference standard')} overdue for calibration`, '/calibration/config/standards');
  add('critical', d.providers?.accreditation_lapsed, (n) => `${plural(n, 'provider accreditation')} lapsed`, '/calibration/config/providers');
  add('critical', d.checks?.holds_unreferenced, (n) => `${plural(n, 'failed in-use check')} with no hold reference`, '/calibration/checks');
  add('warning', i ? i.overdue - i.overdue_critical : 0, (n) => `${plural(n, 'other instrument')} overdue for calibration`, '/calibration/instruments?status=OVERDUE');
  add('warning', i?.due_7, (n) => `${plural(n, 'instrument')} due within 7 days`, '/calibration/instruments?status=DUE_SOON');
  add('warning', i?.without_plan, (n) => `${plural(n, 'instrument')} without a calibration plan`, '/calibration/instruments');
  add('warning', d.events?.past_schedule, (n) => `${plural(n, 'calibration')} past the scheduled date`, '/calibration/events');
  add('warning', d.events ? d.events.pending_review + d.events.pending_approval : 0, (n) => `${plural(n, 'calibration')} awaiting review or approval`, '/calibration/events');
  add('warning', d.events?.unassigned, (n) => `${plural(n, 'calibration')} not assigned to anyone`, '/calibration/events');
  add('warning', d.oot?.awaiting_customer_notification, (n) => `${plural(n, 'OOT assessment')} awaiting customer notification`, '/calibration/oot');
  add('warning', d.oot?.awaiting_product_hold, (n) => `${plural(n, 'OOT assessment')} awaiting a product-hold reference`, '/calibration/oot');
  add('warning', d.checks?.due_now, (n) => `${plural(n, 'in-use check')} due now`, '/calibration/checks');
  add('warning', d.standards?.expiring_60, (n) => `${plural(n, 'reference standard')} due within 60 days`, '/calibration/config/standards');
  add('warning', d.providers?.accreditation_expiring_60, (n) => `${plural(n, 'provider accreditation')} expiring within 60 days`, '/calibration/config/providers');
  add('warning', d.msa?.awaiting_approval, (n) => `${plural(n, 'MSA study', 'MSA studies')} computed but not approved`, '/calibration/config/msa');
  return out;
}

/** Adds the x-axis `label` to trend rows: a short date for weeks, "Mar 26" for months. */
const labelled = <T extends { key: string }>(rows: T[], g: BoardGranularity) => rows.map((r) => ({ ...r, label: g === 'week' ? shortDate(r.key) : monthLabel(r.key) }));
const bucketTitle = (g: BoardGranularity) => (l: ReactNode) => (g === 'week' ? `Week of ${l}` : String(l));

export default function CalibrationDashboardPage() {
  // Filters live in the address bar, so a filtered view can be bookmarked or shared.
  const [params, setParams] = useSearchParams();
  const days = PERIODS.some((p) => String(p.value) === params.get('days')) ? Number(params.get('days')) : 90;
  const year = /^\d{4}$/.test(params.get('year') ?? '') ? Number(params.get('year')) : undefined;
  const kind = KINDS.find((k) => k === params.get('kind'));
  const siteId = params.get('site') ?? undefined;
  const setFilter = (key: 'days' | 'year' | 'kind' | 'site', value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    // A rolling period and a calendar year are alternatives: choosing one clears the other.
    if (key === 'days') next.delete('year');
    if (key === 'year' && value) next.delete('days');
    setParams(next, { replace: true });
  };
  const { data: d, isLoading, isError, isFetching, refetch } = useCalibrationBoard({ days, year, siteId, kind });
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const period = year ? String(year) : PERIODS.find((p) => p.value === days)!.label;
  const inPeriod = year ? `in ${year}` : `in the last ${period}`;

  if (isLoading) return <PageContainer><BoardSkeleton /></PageContainer>;
  if (isError || !d) {
    return (
      <PageContainer><Widget title="Calibration overview">
        <p className="text-sm text-gray-700">The dashboard could not be loaded.</p>
        <button type="button" onClick={() => refetch()} className="mt-3 text-sm font-medium text-blue-700 hover:underline">Try again</button>
      </Widget></PageContainer>
    );
  }

  const { instruments: inst, events: ev, oot, checks } = d;
  const filtered = !!kind || !!siteId;
  const anyBlock = [inst, ev, oot, checks, d.standards, d.providers, d.msa].some(Boolean);
  const alerts = alertItems(d);
  const statusCount = (s: string) => inst?.by_status.find((x) => x.status === s)?.count ?? 0;
  const now = Date.now();

  // Not-required (exempt) instruments have no calibration state, so they stay out of the donut.
  const statusParts = inst && ([['In date', 'CALIBRATED', GOOD], ['Due soon', 'DUE_SOON', WARN], ['Overdue', 'OVERDUE', BAD], ['Under calibration', 'UNDER_CALIBRATION', SERIES_1], ['Limited use', 'LIMITED_USE', VIOLET], ['Out of service', 'OUT_OF_SERVICE', NEUTRAL]] as const)
    .map(([name, key, color]) => ({ name, value: statusCount(key), color }));
  const exempt = statusCount('NOT_REQUIRED');
  const providerParts = ev && ([['In-house', 'INTERNAL', SERIES_1], ['External laboratory', 'EXTERNAL', SERIES_2], ['Manufacturer', 'MANUFACTURER', VIOLET]] as const)
    .map(([name, key, color]) => ({ name, value: ev.by_provider_type.find((x) => x.type === key)?.count ?? 0, color }));

  // Pending actions: one worklist across instruments, calibrations and OOT, late items first.
  const actions: Action[] = [
    ...(inst?.attention ?? []).map((a): Action => {
      const late = a.status === 'OVERDUE';
      const gap = Math.max(1, Math.round(Math.abs(now - +new Date(a.due_at)) / DAY));
      return { id: `i${a.id}`, queue: 'Instruments', record: a.code, type: 'Instrument', detail: a.name, status: STATUS_BADGE[a.status].label, when: late ? `${gap} d late` : `Due ${shortDate(a.due_at)}`, late, to: `/calibration/instruments/${a.id}`, sort: +new Date(a.due_at) };
    }),
    ...(ev?.open ?? []).map((e): Action => {
      const late = !!e.scheduled_for && +new Date(e.scheduled_for) < now && (e.status === 'SCHEDULED' || e.status === 'IN_PROGRESS');
      return { id: `e${e.id}`, queue: 'Calibrations', record: e.event_no, type: 'Calibration', detail: e.instrument_name ?? e.instrument_code ?? '—', status: EVENT_STATUS_BADGE[e.status].label, when: e.scheduled_for ? `Due ${shortDate(e.scheduled_for)}` : '—', late, to: `/calibration/events/${e.id}`, sort: e.scheduled_for ? +new Date(e.scheduled_for) : Infinity };
    }),
    ...(oot?.oldest_open ?? []).map((o): Action => ({ id: `o${o.id}`, queue: 'OOT', record: o.event_no ?? 'OOT', type: 'OOT', detail: o.instrument_name ?? o.instrument_code ?? '—', status: pretty(o.status), when: `${o.age_days} d open`, late: o.age_days > 30, to: `/calibration/oot/${o.id}`, sort: now - o.age_days * DAY + 30 * DAY })),
  ];

  // Compliance snapshot: single figures that do not need a chart.
  const snap: Snap[] = [];
  const push = (label: string, value: ReactNode, state: Snap['state'], to?: string) => snap.push({ label, value, state, to });
  const flag = (n: number, bad: Snap['state'] = 'bad'): Snap['state'] => (n > 0 ? bad : 'ok');
  if (inst) {
    push('Instruments blocked from use', inst.blocked_for_use, flag(inst.blocked_for_use), '/calibration/instruments?status=OVERDUE');
    push('Instruments without a calibration plan', inst.without_plan, flag(inst.without_plan, 'warn'), '/calibration/instruments');
    push('Critical instruments', `${inst.by_criticality.find((c) => c.criticality === 'CRITICAL')?.count ?? 0} of ${inst.total}`, 'info', '/calibration/instruments');
  }
  if (ev) {
    push('Calibrations waiting for review', ev.pending_review, flag(ev.pending_review, 'warn'), '/calibration/events');
    push('Calibrations waiting for approval', ev.pending_approval, flag(ev.pending_approval, 'warn'), '/calibration/events');
    push('Calibrations not assigned', ev.unassigned, flag(ev.unassigned, 'warn'), '/calibration/events');
    push('Calibrations rejected at review', ev.rejected, flag(ev.rejected, 'warn'), '/calibration/events');
  }
  if (oot) {
    push(`OOT with impact confirmed, ${period}`, oot.impact_confirmed, flag(oot.impact_confirmed), '/calibration/oot');
    push(`Records affected by OOT, ${period}`, oot.affected_records, flag(oot.affected_records, 'warn'), '/calibration/oot');
    if (oot.awaiting_customer_notification) push('OOT waiting for customer notification', oot.awaiting_customer_notification, 'warn', '/calibration/oot');
    if (oot.awaiting_product_hold) push('OOT waiting for a product-hold reference', oot.awaiting_product_hold, 'warn', '/calibration/oot');
  }
  if (d.standards) {
    push('Reference standards past due', `${d.standards.lapsed} of ${d.standards.total}`, flag(d.standards.lapsed), '/calibration/config/standards');
    push('Reference standards due in 60 days', d.standards.expiring_60, flag(d.standards.expiring_60, 'warn'), '/calibration/config/standards');
  }
  if (d.providers) {
    push('Provider accreditations lapsed', `${d.providers.accreditation_lapsed} of ${d.providers.active}`, flag(d.providers.accreditation_lapsed), '/calibration/config/providers');
    push('Provider accreditations expiring in 60 days', d.providers.accreditation_expiring_60, flag(d.providers.accreditation_expiring_60, 'warn'), '/calibration/config/providers');
  }
  if (checks) {
    push('In-use checks due now', `${checks.due_now} of ${checks.monitored_instruments}`, flag(checks.due_now, 'warn'), '/calibration/checks');
    push(`In-use checks failed, ${period}`, `${checks.failed} of ${checks.performed}`, flag(checks.failed), '/calibration/checks');
    push('Failed checks with no hold reference', checks.holds_unreferenced, flag(checks.holds_unreferenced), '/calibration/checks');
  }
  if (d.msa) {
    push('MSA studies awaiting approval', d.msa.awaiting_approval, flag(d.msa.awaiting_approval, 'warn'), '/calibration/config/msa');
    push('MSA studies not acceptable', `${d.msa.unacceptable} of ${d.msa.total}`, flag(d.msa.unacceptable), '/calibration/config/msa');
  }

  const grid = CHART_MARGIN;
  const xAxis = <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={18} />;
  const yCount = <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />;
  const gridLines = <CartesianGrid stroke={GRID_STROKE} vertical={false} />;
  const per = (g: BoardGranularity) => (g === 'week' ? 'Per week' : 'Per month');

  // Breakdown widgets: department only when instruments carry one, otherwise instrument type.
  const breakdowns = inst ? [
    <Widget key="cat" title="Instruments by category" sub="Largest categories" to={hasPermission('calibration_config.read') ? '/calibration/config/categories' : undefined}>
      <Bars rows={inst.by_category.map((r) => [r.label, r.count])} empty="No instruments registered" />
    </Widget>,
    <Widget key="loc" title="Instruments by location" sub="Where the instruments are kept" to="/calibration/instruments">
      <Bars rows={inst.by_location.map((r) => [r.label, r.count])} empty="No instrument has a location recorded" />
    </Widget>,
    inst.by_department.length > 0 ? (
      <Widget key="dep" title="Instruments by department" sub="Owning department" to="/calibration/instruments">
        <Bars rows={inst.by_department.map((r) => [r.label, r.count])} empty="No instrument has a department recorded" />
      </Widget>
    ) : (
      <Widget key="kind" title="Instruments by type" to="/calibration/instruments">
        <Bars rows={inst.by_kind.map((r) => [KIND_LABELS[r.label] ?? pretty(r.label), r.count])} empty="No instruments registered" />
      </Widget>
    ),
  ] : [];
  const lowerCount = breakdowns.length + (checks ? 1 : 0);

  return (
    <PageContainer className="!space-y-4">
      {/* Filters: placed in the module header row */}
      <HeaderActions>
        <Segmented size="small" aria-label="Period" value={year ? undefined : days} onChange={(v) => setFilter('days', String(v))} options={PERIODS.map((p) => ({ value: p.value, label: <span title={`Last ${p.label}`}>{p.tag}</span> }))} />
        <Select size="small" aria-label="Year" allowClear placeholder="Year" style={{ width: 86 }} value={year}
          onChange={(v) => setFilter('year', v ? String(v) : undefined)} options={d.years.map((y) => ({ value: y, label: String(y) }))} />
        <Select size="small" aria-label="Instrument type" allowClear placeholder="All types" style={{ width: 124 }} popupMatchSelectWidth={190} value={kind}
          onChange={(v) => setFilter('kind', v)} options={KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))} />
        {d.sites.length > 1 && (
          <Select size="small" aria-label="Site" showSearch allowClear placeholder="All sites" style={{ width: 150 }} popupMatchSelectWidth={240} value={siteId} optionFilterProp="label"
            onChange={(v) => setFilter('site', v)} options={d.sites.map((s) => ({ value: s.id, label: s.name }))} />
        )}
        {(filtered || year || days !== 90) && (
          <button type="button" onClick={() => setParams(new URLSearchParams(), { replace: true })} title="Reset filters" aria-label="Reset filters" className={ICON_BTN}><X size={14} /></button>
        )}
        <button type="button" onClick={() => window.print()} title="Print" aria-label="Print" className={ICON_BTN}><Printer size={14} /></button>
        <button type="button" onClick={() => refetch()} disabled={isFetching} title={`Refresh (figures as of ${new Date(d.generated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`} aria-label="Refresh" className={ICON_BTN}><RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /></button>
      </HeaderActions>

      {filtered && (
        <p className="flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-900">
          <Info size={14} className="mt-px shrink-0" />
          <span>Showing <strong>{[kind && KIND_LABELS[kind], siteId && (d.sites.find((s) => s.id === siteId)?.name ?? 'the selected site')].filter(Boolean).join(' · ')}</strong>.{kind ? ' Reference standards and providers are counted across all instrument types.' : ' Providers are counted across all sites.'}</span>
        </p>
      )}

      {!anyBlock && <Widget title="Calibration overview"><p className="text-sm text-gray-600">You can open the overview, but you do not have read access to any calibration page yet. Ask an administrator to grant access in Access Control.</p></Widget>}

      {inst && inst.total === 0 && !filtered && (
        <p className="flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-900">
          <Info size={14} className="mt-px shrink-0" />
          <span>No instruments are registered yet. {hasPermission('calibration_config.read')
            ? <>Apply an industry pack in <Link to="/calibration/config/packs" className="font-semibold underline">Configuration</Link> to load instrument categories and tolerance templates, then register the first instrument.</>
            : 'Register the first instrument to start tracking calibrations.'}</span>
        </p>
      )}

      {/* KPI strip */}
      <KpiStrip>
        {inst && <Kpi icon={Ruler} tone="blue" label="Instruments in service" value={inst.in_service} note={`${inst.total} registered`} to="/calibration/instruments" />}
        {inst && <Kpi icon={ShieldCheck} tone={inst.compliance_rate == null ? 'slate' : inst.compliance_rate >= 95 ? 'green' : inst.compliance_rate >= 80 ? 'amber' : 'red'} label="Calibration compliance" value={inst.compliance_rate == null ? '—' : `${inst.compliance_rate}%`} note={`${inst.in_date} of ${inst.total} in date`} />}
        {inst && <Kpi icon={AlertTriangle} tone={inst.overdue ? 'red' : 'green'} label="Overdue" value={inst.overdue} note={`${inst.overdue_critical} critical`} to="/calibration/instruments?status=OVERDUE" />}
        {inst && <Kpi icon={CalendarClock} tone={inst.due_30 ? 'amber' : 'green'} label="Due in 30 days" value={inst.due_30} note={`${inst.due_7} within 7 days`} to="/calibration/instruments?status=DUE_SOON" />}
        {ev && <Kpi icon={ClipboardCheck} tone="blue" label={`Calibrated, ${period}`} value={ev.completed} note={`${ev.open_workload} in progress`} to="/calibration/events" />}
        {ev && <Kpi icon={CalendarCheck} tone="slate" label="On-time calibration" value={ev.on_time.pct == null ? '—' : `${ev.on_time.pct}%`} note={`${ev.on_time.on_time} of ${ev.on_time.with_schedule} by scheduled date`} />}
        {oot && <Kpi icon={ShieldAlert} tone={oot.open_over_30_days || oot.open_unassessed ? 'red' : oot.open ? 'amber' : 'green'} label="Open OOT" value={oot.open} note={`${oot.open_over_30_days} older than 30 d`} to="/calibration/oot" />}
        {ev && <Kpi icon={BadgeCheck} tone="slate" label="First-pass rate" value={ev.first_pass.pct == null ? '—' : `${ev.first_pass.pct}%`} note={`${ev.first_pass.pass} of ${ev.first_pass.judged} found in tolerance`} />}
      </KpiStrip>

      {/* Status, ageing, alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {statusParts && (
          <Widget title="Instruments by calibration status" sub={exempt ? `${plural(exempt, 'exempt instrument')} not shown` : `Due soon: within ${d.config.due_soon_window_days} days`} to="/calibration/instruments">
            <Donut data={statusParts} unit="instruments" empty="No instruments registered" />
          </Widget>
        )}
        {inst && (
          <Widget title="Overdue ageing" sub="Days past the calibration due date" to="/calibration/instruments?status=OVERDUE">
            <Chart empty={inst.overdue_ageing.every((a) => !a.count) && 'No instrument is overdue'}>
              <BarChart data={inst.overdue_ageing} margin={grid} barCategoryGap="30%">
                {gridLines}
                <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Overdue instruments']} labelFormatter={(l) => `${l} days overdue`} />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {inst.overdue_ageing.map((a, i) => <Cell key={a.bucket} fill={i >= 2 ? BAD : WARN} />)}
                  <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#374151' }} />
                </Bar>
              </BarChart>
            </Chart>
            <Legend swatch items={[['Up to 30 days overdue', WARN], ['More than 30 days', BAD]]} />
          </Widget>
        )}
        {anyBlock && <SnapshotChart rows={snap} />}
      </div>

      {/* Workload ahead */}
      {(inst || providerParts) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {inst && (
            <Widget title="Calibrations falling due" sub={`Next 12 months · ${plural(inst.forecast.reduce((a, m) => a + m.count, 0), 'instrument')}`} className={providerParts ? 'lg:col-span-2' : 'lg:col-span-3'} to={hasPermission('calibration_event.read') ? '/calibration/schedule' : undefined}>
              <Chart empty={inst.forecast.every((m) => !m.count) && 'No instrument falls due in the next 12 months'}>
                <BarChart data={inst.forecast.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={grid} barCategoryGap="30%">
                  {gridLines}
                  {xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Instruments due']} />
                  <Bar dataKey="count" fill={SERIES_1} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    <LabelList dataKey="count" position="top" formatter={(v: number) => v || ''} style={{ fontSize: 11, fill: '#374151' }} />
                  </Bar>
                </BarChart>
              </Chart>
            </Widget>
          )}
          {providerParts && (
            <Widget title="In-house and external calibration" sub={`Calibrations completed ${inPeriod}`} to={hasPermission('calibration_provider.read') ? '/calibration/config/providers' : undefined}>
              <Donut data={providerParts} unit="calibrations" empty={`No calibrations completed ${inPeriod}`} />
            </Widget>
          )}
        </div>
      )}

      {/* Trends */}
      {(ev || oot) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {ev && (
            <Widget title="Calibrations scheduled and completed" sub={per(ev.granularity)} to="/calibration/events">
              <Chart empty={ev.trend.every((w) => !w.scheduled && !w.completed) && `No calibrations scheduled or completed ${inPeriod}`}>
                <BarChart data={labelled(ev.trend, ev.granularity)} margin={grid} barCategoryGap="24%" barGap={2}>
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={bucketTitle(ev.granularity)} />
                  <Bar dataKey="scheduled" name="Scheduled" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="completed" name="Completed" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
              <Legend swatch items={[['Scheduled', SERIES_1], ['Completed', SERIES_2]]} />
            </Widget>
          )}
          {ev && (
            <Widget title="As-found results" sub={`Completed calibrations, ${per(ev.granularity).toLowerCase()}`} to="/calibration/events">
              <Chart empty={ev.trend.every((w) => !w.as_found_pass && !w.as_found_fail) && `No as-found results recorded ${inPeriod}`}>
                <BarChart data={labelled(ev.trend, ev.granularity)} margin={grid} barCategoryGap="28%">
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={bucketTitle(ev.granularity)} />
                  <Bar dataKey="as_found_pass" name="In tolerance" stackId="a" fill={SERIES_1} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
                  <Bar dataKey="as_found_fail" name="Out of tolerance" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
              <Legend swatch items={[['In tolerance', SERIES_1], ['Out of tolerance', BAD]]} />
            </Widget>
          )}
          {oot && (
            <Widget title="OOT opened and closed" sub={`${per(oot.granularity)} · ${oot.opened} opened, ${oot.closed} closed`} to="/calibration/oot">
              <Chart empty={oot.trend.every((w) => !w.opened && !w.closed) && `No out-of-tolerance assessments opened or closed ${inPeriod}`}>
                <BarChart data={labelled(oot.trend, oot.granularity)} margin={grid} barCategoryGap="24%" barGap={2}>
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={bucketTitle(oot.granularity)} />
                  <Bar dataKey="opened" name="Opened" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="closed" name="Closed" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
              <Legend swatch items={[['Opened', SERIES_2], ['Closed', SERIES_1]]} />
            </Widget>
          )}
        </div>
      )}

      {/* Where the instruments are, and in-use checks when the pack has them */}
      {lowerCount > 0 && (
        <div className={`grid grid-cols-1 md:grid-cols-2 gap-4 ${lowerCount === 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3'}`}>
          {breakdowns}
          {checks && (
            <Widget title="In-use checks" sub={`${per(checks.granularity)} · ${checks.performed} performed`} to="/calibration/checks">
              <Chart empty={checks.trend.every((w) => !w.pass && !w.not_pass) && `No in-use checks recorded ${inPeriod}`}>
                <BarChart data={labelled(checks.trend, checks.granularity)} margin={grid} barCategoryGap="28%">
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={bucketTitle(checks.granularity)} />
                  <Bar dataKey="pass" name="Passed" stackId="a" fill={SERIES_1} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
                  <Bar dataKey="not_pass" name="Failed" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
              <Legend swatch items={[['Passed', SERIES_1], ['Failed', BAD]]} />
            </Widget>
          )}
        </div>
      )}
    </PageContainer>
  );
}
