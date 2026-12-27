// LIMS overview, laid out as a board of compact widgets: a KPI strip, status and
// ageing charts, an alerts panel, trends, and a pending-actions worklist.
// One request returns a block per module; the server leaves out the modules the
// signed-in user may not read, so a widget is shown only when its data arrived.
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Select, Segmented } from 'antd';
import {
  AlertOctagon, AlertTriangle, ArrowRight, Info, X, CheckCircle2, RefreshCw, FlaskConical, ClipboardCheck,
  Layers, Timer, Percent, Inbox, Hourglass, CalendarCheck, BadgeCheck, ListChecks, Printer, Thermometer, Activity, Boxes, FileCheck2, Archive, ShieldCheck, LineChart as LineIcon, Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, Cell, PieChart, Pie, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, LabelList } from 'recharts';
import PageContainer from '@/components/layout/PageContainer';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { SERIES_1, SERIES_2, VIOLET, GOOD, WARN, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, plural, pretty, shortDate, monthLabel, weeks, Widget, Kpi, KpiStrip, Chart, Donut, Bars, Legend, SnapshotChart, type Alert, type Action, type Snap, type Severity, BoardSkeleton } from '@/components/dashboard/kit';
import { useAuthStore } from '@/stores/authStore';
import { useLimsOverview, type LimsOverview } from '@/lib/api/limsAnalytics';

interface Attention extends Alert { count: number }

const PERIODS = [
  { value: 30, tag: '30 d', label: '30 days', short: '30 days' },
  { value: 90, tag: '90 d', label: '90 days', short: '90 days' },
  { value: 180, tag: '6 mo', label: '6 months', short: '6 months' },
  { value: 365, tag: '12 mo', label: '12 months', short: '12 months' },
];

/** Everything on the dashboard that someone should act on, worst first. */
export function attentionItems(d: LimsOverview): Attention[] {
  const out: Attention[] = [];
  const add = (severity: Severity, count: number | undefined, text: (n: number) => string, to: string) => {
    if (count && count > 0) out.push({ severity, count, text: text(count), to });
  };
  const r = d.resources;
  add('critical', d.samples?.overdue, (n) => `${plural(n, 'sample')} past the due date`, '/lims/samples');
  add('critical', d.oos?.open_over_30_days, (n) => `${plural(n, 'investigation')} open for more than 30 days`, '/lims/oos');
  add('critical', d.monitoring?.open_excursions, (n) => `${plural(n, 'monitoring excursion')} not closed`, '/lims/monitoring');
  add('critical', d.stability?.open_excursions, (n) => `${plural(n, 'stability chamber excursion')} not closed`, '/lims/stability');
  add('critical', d.stability?.pulls_overdue, (n) => `${plural(n, 'stability pull')} overdue`, '/lims/stability');
  add('critical', r?.equipment?.calibration_overdue, (n) => `${plural(n, 'instrument')} past calibration due date`, '/lims/equipment');
  add('critical', r?.analyst_authorisations?.expired, (n) => `${plural(n, 'analyst authorisation')} expired`, '/lims/resources/authorisations');
  add('critical', r?.reference_standards?.expired, (n) => `${plural(n, 'reference standard')} expired`, '/lims/resources/reference-standards');
  add('critical', r?.working_standards?.expired, (n) => `${plural(n, 'working standard')} expired`, '/lims/resources/working-standards');
  add('critical', r?.reagents?.expired, (n) => `${plural(n, 'reagent lot')} expired`, '/lims/resources/reagents');
  add('critical', r?.solutions?.expired, (n) => `${plural(n, 'solution')} expired and not discarded`, '/lims/resources/solutions');
  add('critical', d.qc?.reject, (n) => `${plural(n, 'QC run')} rejected in the selected period`, '/lims/qc');
  add('warning', d.testing?.pending_review, (n) => `${plural(n, 'completed test')} waiting for review`, '/lims/samples');
  add('warning', d.batches?.awaiting_release, (n) => `${plural(n, 'batch', 'batches')} approved by QC, waiting for release`, '/lims/release');
  add('warning', d.samples?.due_in_3_days, (n) => `${plural(n, 'sample')} due within 3 days`, '/lims/samples');
  add('warning', d.coa?.draft, (n) => `${plural(n, 'certificate')} still in draft`, '/lims/coa');
  add('warning', d.stability?.pulls_due_30d, (n) => `${plural(n, 'stability pull')} due within 30 days`, '/lims/stability');
  add('warning', d.retained?.past_retention, (n) => `${plural(n, 'retained sample')} past the retention date`, '/lims/retained');
  add('warning', d.batches?.retest_due_30d, (n) => `${plural(n, 'batch', 'batches')} with retest date within 30 days`, '/lims/batches');
  add('warning', r?.equipment?.calibration_due_30d, (n) => `${plural(n, 'instrument')} due for calibration within 30 days`, '/lims/equipment');
  add('warning', r?.columns?.near_limit, (n) => `${plural(n, 'column')} near the injection limit`, '/lims/resources/columns');
  add('warning', r?.working_standards?.pending_verification, (n) => `${plural(n, 'working standard')} waiting for verification`, '/lims/resources/working-standards');
  add('warning', (r?.reagents?.expiring_30d ?? 0) + (r?.reference_standards?.expiring_30d ?? 0) + (r?.working_standards?.expiring_30d ?? 0) + (r?.solutions?.expiring_30d ?? 0),
    (n) => `${plural(n, 'reagent, standard or solution lot')} expiring within 30 days`, '/lims/resources');
  add('warning', r?.analyst_authorisations?.expiring_30d, (n) => `${plural(n, 'analyst authorisation')} expiring within 30 days`, '/lims/resources/authorisations');
  add('warning', d.compliance?.formulas_awaiting_approval, (n) => `${plural(n, 'calculation formula', 'calculation formulas')} waiting for approval`, '/lims/formulas');
  add('warning', d.compliance?.certifications_expiring_30d, (n) => `${plural(n, 'lab certification')} expired or expiring within 30 days`, '/lims/certifications');
  if (d.compliance && (!d.compliance.last_audit_review || d.compliance.last_audit_review.days_ago > 35)) {
    out.push({ severity: 'warning', count: 0, text: d.compliance.last_audit_review ? `Last audit-trail review was ${d.compliance.last_audit_review.days_ago} days ago` : 'No periodic audit-trail review has been signed yet', to: '/lims/data-review' });
  }
  return out;
}

export default function LimsDashboardPage() {
  // Filters live in the address bar, so a filtered view can be bookmarked or shared.
  const [params, setParams] = useSearchParams();
  const days = PERIODS.some((p) => String(p.value) === params.get('days')) ? Number(params.get('days')) : 90;
  const productId = params.get('product') ?? undefined;
  const year = /^\d{4}$/.test(params.get('year') ?? '') ? Number(params.get('year')) : undefined;
  const setFilter = (key: 'days' | 'year' | 'product', value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    // A rolling period and a calendar year are alternatives: choosing one clears the other.
    if (key === 'days') next.delete('year');
    if (key === 'year' && value) next.delete('days');
    setParams(next, { replace: true });
  };
  const { data: d, isLoading, isError, isFetching, refetch } = useLimsOverview({ days, year, productId });
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const period = year ? String(year) : PERIODS.find((p) => p.value === days)!.short;
  const inPeriod = year ? `in ${year}` : `in the last ${period}`;

  if (isLoading) return <PageContainer><BoardSkeleton /></PageContainer>;
  if (isError || !d) {
    return (
      <PageContainer><Widget title="LIMS overview">
        <p className="text-sm text-gray-700">The dashboard could not be loaded.</p>
        <button type="button" onClick={() => refetch()} className="mt-3 text-sm font-medium text-blue-700 hover:underline">Try again</button>
      </Widget></PageContainer>
    );
  }

  const product = d.products.find((p) => p.id === productId);
  const filtered = !!productId;
  const attention = attentionItems(d);
  const anyBlock = [d.samples, d.testing, d.oos, d.qc, d.batches, d.coa, d.retained, d.stability, d.monitoring, d.resources, d.compliance].some(Boolean);
  const count = (rows: { key: string; count: number }[] | undefined, key: string) => rows?.find((r) => r.key === key)?.count ?? 0;

  const tests = d.testing?.weekly_results.reduce((a, w) => ({ pass: a.pass + w.pass, all: a.all + w.pass + w.not_pass }), { pass: 0, all: 0 });
  const firstPass = tests && tests.all ? Math.round((tests.pass / tests.all) * 1000) / 10 : null;

  // Pending actions: one worklist across modules, late items first.
  const actions: Action[] = [
    ...(d.samples?.oldest_open ?? []).map((s): Action => {
      const late = !!s.due_at && new Date(s.due_at) < new Date();
      return { id: `s${s.id}`, queue: 'Samples', record: s.number, type: 'Sample', detail: [s.product, s.batch_no].filter(Boolean).join(' · '), status: pretty(s.status), when: s.due_at ? `Due ${shortDate(s.due_at)}` : '—', late, to: `/lims/samples/${s.id}`, sort: s.due_at ? +new Date(s.due_at) : Infinity };
    }),
    ...(d.oos?.oldest_open ?? []).map((o): Action => ({ id: `o${o.id}`, queue: 'Investigations', record: o.code, type: o.kind, detail: o.title, status: pretty(o.phase), when: `Open ${o.age_days} d`, late: o.age_days > 30, to: `/lims/oos/${o.id}`, sort: Date.now() - o.age_days * 86_400_000 + 30 * 86_400_000 })),
    ...(d.batches?.awaiting_release_list ?? []).map((b): Action => ({ id: `b${b.id}`, queue: 'Batches', record: b.batch_no, type: 'Batch release', detail: b.product, status: 'Awaiting release', when: `Since ${shortDate(b.since)}`, late: false, to: '/lims/release', sort: +new Date(b.since) + 7 * 86_400_000 })),
    ...(d.stability?.next_pulls ?? []).map((p): Action => ({ id: `p${p.id}`, queue: 'Stability', record: `${p.study_code} · ${p.timepoint}`, type: 'Stability pull', detail: [p.product, p.condition].filter(Boolean).join(' · '), status: p.overdue ? 'Overdue' : 'Scheduled', when: `Due ${shortDate(p.scheduled)}`, late: p.overdue, to: `/lims/stability/${p.study_id}`, sort: +new Date(p.scheduled) })),
  ];

  const sampleStatus = d.samples && ([['Registered', 'REGISTERED', SERIES_1], ['In testing', 'IN_TESTING', SERIES_2], ['In review', 'IN_REVIEW', VIOLET], ['Released', 'RELEASED', GOOD], ['Rejected', 'REJECTED', BAD], ['Cancelled', 'CANCELLED', NEUTRAL]] as const)
    .map(([name, key, color]) => ({ name, value: count(d.samples!.by_status, key), color }));
  const batchStatus = d.batches && ([['Quarantine', 'QUARANTINE', SERIES_2], ['Under test', 'UNDER_TEST', SERIES_1], ['Awaiting release', 'QC_APPROVED', VIOLET], ['Released', 'RELEASED', GOOD], ['Rejected', 'REJECTED', BAD]] as const)
    .map(([name, key, color]) => ({ name, value: count(d.batches!.by_status, key), color }));
  const r = d.resources;
  const expiryRows = r ? ([['Reagents', r.reagents], ['Reference std', r.reference_standards], ['Working std', r.working_standards], ['Solutions', r.solutions], ['Authorisations', r.analyst_authorisations]] as const)
    .filter(([, v]) => v).map(([label, v]) => ({ label, expired: v!.expired, expiring: v!.expiring_30d })) : [];

  // Compliance snapshot: single figures that do not need a chart.
  const snap: Snap[] = [];
  const push = (label: string, value: ReactNode, state: Snap['state'], to?: string) => snap.push({ label, value, state, to });
  const flag = (n: number, bad: Snap['state'] = 'bad'): Snap['state'] => (n > 0 ? bad : 'ok');
  if (d.batches) { push('Batches awaiting release', d.batches.awaiting_release, flag(d.batches.awaiting_release, 'warn'), '/lims/release'); push('Batches expiring in 90 days', d.batches.expiring_90d, flag(d.batches.expiring_90d, 'warn'), '/lims/batches'); }
  if (d.coa) { push('Certificates in draft', d.coa.draft, flag(d.coa.draft, 'warn'), '/lims/coa'); push(`Certificates issued, ${period}`, d.coa.issued_in_period, 'info', '/lims/coa'); }
  if (d.retained) { push('Retained samples in storage', d.retained.retained, 'info', '/lims/retained'); push('Retained samples past retention date', d.retained.past_retention, flag(d.retained.past_retention, 'warn'), '/lims/retained'); }
  if (d.stability) { push('Active stability studies', d.stability.active_studies, 'info', '/lims/stability'); push('Stability chamber excursions open', d.stability.open_excursions, flag(d.stability.open_excursions), '/lims/stability'); }
  if (d.monitoring) { push('Monitoring excursions open', d.monitoring.open_excursions, flag(d.monitoring.open_excursions), '/lims/monitoring'); push('Media fills due in 30 days', d.monitoring.media_fills_due_30d, flag(d.monitoring.media_fills_due_30d, 'warn'), '/lims/monitoring'); }
  if (r?.equipment) { push('Instruments past calibration due date', r.equipment.calibration_overdue, flag(r.equipment.calibration_overdue), '/lims/equipment'); push('Calibrations due in 30 days', r.equipment.calibration_due_30d, flag(r.equipment.calibration_due_30d, 'warn'), '/lims/equipment'); }
  if (r?.columns) push('Columns near injection limit', `${r.columns.near_limit} of ${r.columns.active}`, flag(r.columns.near_limit, 'warn'), '/lims/resources/columns');
  if (r?.working_standards) push('Working standards awaiting verification', r.working_standards.pending_verification, flag(r.working_standards.pending_verification, 'warn'), '/lims/resources/working-standards');
  if (d.compliance) {
    const last = d.compliance.last_audit_review;
    push('Last audit-trail review', last ? `${shortDate(last.reviewed_at)} (${last.days_ago} d ago)` : 'None signed', !last || last.days_ago > 35 ? 'warn' : 'ok', '/lims/data-review');
    push('Formulas awaiting approval', d.compliance.formulas_awaiting_approval, flag(d.compliance.formulas_awaiting_approval, 'warn'), '/lims/formulas');
    push('Certifications expired or expiring', d.compliance.certifications_expiring_30d, flag(d.compliance.certifications_expiring_30d, 'warn'), '/lims/certifications');
  }

  const grid = CHART_MARGIN;
  const xAxis = <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={18} />;
  const yCount = <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />;
  const gridLines = <CartesianGrid stroke={GRID_STROKE} vertical={false} />;

  return (
    <PageContainer className="!space-y-4">
      {/* Filters: placed in the section header row */}
      <HeaderActions>
          <Segmented size="small" aria-label="Period" value={year ? undefined : days} onChange={(v) => setFilter('days', String(v))} options={PERIODS.map((p) => ({ value: p.value, label: <span title={`Last ${p.label}`}>{p.tag}</span> }))} />
          <Select size="small" aria-label="Year" allowClear placeholder="Year" style={{ width: 86 }} value={year}
            onChange={(v) => setFilter('year', v ? String(v) : undefined)} options={d.years.map((y) => ({ value: y, label: String(y) }))} />
          {d.products.length > 0 && (
            <Select size="small" aria-label="Product" showSearch allowClear placeholder="All products" style={{ width: 170 }} popupMatchSelectWidth={320} value={productId} optionFilterProp="label"
              onChange={(v) => setFilter('product', v)} options={d.products.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))} />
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
          <span>Showing <strong>{product?.name ?? 'the selected product'}</strong>. Widgets marked “All products” (QC, monitoring, expiry, compliance) are lab-wide.</span>
        </p>
      )}

      {!anyBlock && <Widget title="LIMS overview"><p className="text-sm text-gray-600">You can open the overview, but you do not have read access to any LIMS module yet. Ask an administrator to grant module access in Access Control.</p></Widget>}

      {/* KPI strip */}
      <KpiStrip>
        {d.samples && <Kpi icon={Inbox} tone="blue" label={`Received, ${period}`} value={d.samples.registered_in_period} note={`${d.samples.released_in_period} released`} to="/lims/samples" />}
        {d.samples && <Kpi icon={FlaskConical} tone="blue" label="Open samples" value={d.samples.open} note={`${d.samples.in_testing} testing · ${d.samples.in_review} review`} to="/lims/samples" />}
        {d.samples && <Kpi icon={Hourglass} tone={d.samples.overdue ? 'red' : 'green'} label="Overdue samples" value={d.samples.overdue} note={`${d.samples.due_in_3_days} due in 3 days`} to="/lims/samples" />}
        {d.testing && <Kpi icon={ClipboardCheck} tone={d.testing.pending_review ? 'amber' : 'green'} label="Pending review" value={d.testing.pending_review} note={`${d.testing.pending + d.testing.in_progress} tests to run`} to="/lims/samples" />}
        {d.oos && <Kpi icon={AlertTriangle} tone={d.oos.open_over_30_days ? 'red' : d.oos.open ? 'amber' : 'green'} label="Open OOS / OOT" value={d.oos.open} note={`${d.oos.open_over_30_days} older than 30 d`} to="/lims/oos" />}
        {d.samples && <Kpi icon={CalendarCheck} tone="slate" label="On-time release" value={d.samples.on_time.pct == null ? '—' : `${d.samples.on_time.pct}%`} note={`${d.samples.on_time.on_time} of ${d.samples.on_time.with_due_date} by due date`} />}
        {d.samples && <Kpi icon={Timer} tone="slate" label="Average turnaround" value={d.samples.tat.avg_days == null ? '—' : `${d.samples.tat.avg_days} d`} note={d.samples.tat.p90_days == null ? 'No releases' : `90th percentile ${d.samples.tat.p90_days} d`} />}
        {d.testing && <Kpi icon={BadgeCheck} tone="slate" label="First-pass rate" value={firstPass == null ? '—' : `${firstPass}%`} note={`${tests!.pass} of ${tests!.all} tests passed`} />}
        {!d.testing && d.oos && <Kpi icon={Percent} tone="slate" label="OOS rate" value={d.oos.oos_rate == null ? '—' : `${d.oos.oos_rate}%`} note={`${d.oos.oos_tests} of ${d.oos.tests_completed} tests`} />}
      </KpiStrip>

      {/* Status, ageing, alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {sampleStatus && (
          <Widget title="Samples by status" to="/lims/samples">
            <Donut data={sampleStatus} unit="samples" empty="No samples yet" />
          </Widget>
        )}
        {d.samples && (
          <Widget title="Open sample ageing" sub="Days since registration" to="/lims/samples">
            <Chart empty={d.samples.ageing.every((a) => !a.count) && 'No open samples'}>
              <BarChart data={d.samples.ageing} margin={grid} barCategoryGap="30%">
                {gridLines}
                <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Open samples']} />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {d.samples.ageing.map((a, i) => <Cell key={a.bucket} fill={i >= 3 ? BAD : SERIES_1} />)}
                  <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#374151' }} />
                </Bar>
              </BarChart>
            </Chart>
            <Legend swatch items={[['Up to 14 days', SERIES_1], ['Older than 14 days', BAD]]} />
          </Widget>
        )}
        {anyBlock && <SnapshotChart rows={snap} />}
      </div>

      {/* Throughput */}
      {(d.samples || d.testing) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {d.samples && (
            <Widget title="Samples registered and released" sub={`Per week · ${d.samples.registered_in_period} in, ${d.samples.released_in_period} out`} className="lg:col-span-2" aside={<Legend items={[['Registered', SERIES_1], ['Released', SERIES_2]]} />}>
              <Chart empty={d.samples.weekly.every((w) => !w.registered && !w.released) && `No samples registered or released ${inPeriod}`}>
                <LineChart data={weeks(d.samples.weekly)} margin={grid}>
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ stroke: '#cbd5e1' }} labelFormatter={(l) => `Week of ${l}`} />
                  <Line type="linear" dataKey="registered" name="Registered" stroke={SERIES_1} strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 5 }} isAnimationActive={false} />
                  <Line type="linear" dataKey="released" name="Released" stroke={SERIES_2} strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 5 }} isAnimationActive={false} />
                </LineChart>
              </Chart>
            </Widget>
          )}
          {d.testing && (
            <Widget title="Open tests by analyst" sub={plural(d.testing.open_worklists, 'open worklist')} to={hasPermission('worklist.read') ? '/lims/worklists' : undefined}>
              <Bars rows={d.testing.by_analyst.map((a) => [a.analyst, a.count])} empty="No tests waiting to be run" />
            </Widget>
          )}
        </div>
      )}

      {/* Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {d.samples && (
          <Widget title="Turnaround time" sub="Average days, receipt to release">
            <Chart empty={d.samples.weekly.every((w) => w.avg_tat_days == null) && `No samples released ${inPeriod}`}>
              <LineChart data={weeks(d.samples.weekly)} margin={{ ...grid, left: -8 }}>
                {gridLines}{xAxis}
                <YAxis tick={AXIS} tickLine={false} axisLine={false} unit=" d" />
                <Tooltip {...TIP} labelFormatter={(l) => `Week of ${l}`} formatter={(v) => [`${v} days`, 'Average turnaround']} />
                {d.samples.tat.avg_days != null && <ReferenceLine y={d.samples.tat.avg_days} stroke="#9ca3af" strokeDasharray="4 4" />}
                <Line type="linear" dataKey="avg_tat_days" stroke={SERIES_1} strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 5 }} connectNulls isAnimationActive={false} />
              </LineChart>
            </Chart>
            {d.samples.tat.avg_days != null && <p className="text-[11px] text-gray-500">Dashed line: period average {d.samples.tat.avg_days} d</p>}
          </Widget>
        )}
        {d.testing && (
          <Widget title="Test results" sub="Completed tests per week" aside={<Legend swatch items={[['Passed', SERIES_1], ['OOS / failed', BAD]]} />}>
            <Chart empty={d.testing.weekly_results.every((w) => !w.pass && !w.not_pass) && `No tests completed ${inPeriod}`}>
              <BarChart data={weeks(d.testing.weekly_results)} margin={grid} barCategoryGap="28%">
                {gridLines}{xAxis}{yCount}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={(l) => `Week of ${l}`} />
                <Bar dataKey="pass" name="Passed" stackId="a" fill={SERIES_1} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="not_pass" name="OOS / failed" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </Chart>
          </Widget>
        )}
        {d.oos && (
          <Widget title="OOS / OOT opened and closed" sub="Per week" to="/lims/oos" aside={<Legend swatch items={[['Opened', SERIES_2], ['Closed', SERIES_1]]} />}>
            <Chart empty={d.oos.weekly.every((w) => !w.opened && !w.closed) && `No investigations opened or closed ${inPeriod}`}>
              <BarChart data={weeks(d.oos.weekly)} margin={grid} barCategoryGap="24%" barGap={2}>
                {gridLines}{xAxis}{yCount}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={(l) => `Week of ${l}`} />
                <Bar dataKey="opened" name="Opened" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="closed" name="Closed" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </Chart>
          </Widget>
        )}
      </div>

      {/* Quality events, batches, stability */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {d.oos && (
          <Widget title="Open investigation ageing" sub={d.oos.by_phase.length ? d.oos.by_phase.map((p) => `${pretty(p.key)}: ${p.count}`).join(' · ') : 'Days since opened'} to="/lims/oos">
            <Chart empty={d.oos.ageing.every((a) => !a.count) && 'No open investigations'}>
              <BarChart data={d.oos.ageing} margin={grid} barCategoryGap="30%">
                {gridLines}
                <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Open investigations']} />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {d.oos.ageing.map((a, i) => <Cell key={a.bucket} fill={i === 4 ? BAD : SERIES_1} />)}
                  <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#374151' }} />
                </Bar>
              </BarChart>
            </Chart>
            <Legend swatch items={[['Up to 30 days', SERIES_1], ['Older than 30 days', BAD]]} />
          </Widget>
        )}
        {batchStatus && (
          <Widget title="Batches by status" to="/lims/batches">
            <Donut data={batchStatus} unit="batches" empty="No batches yet" />
          </Widget>
        )}
        {d.stability && (
          <Widget title="Stability pulls ahead" sub="Next six months, active studies" to="/lims/stability">
            <Chart empty={d.stability.pulls_by_month.every((m) => !m.pulls) && 'No stability pulls scheduled in the next six months'}>
              <BarChart data={d.stability.pulls_by_month.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={grid} barCategoryGap="30%">
                {gridLines}
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Pulls']} />
                <Bar dataKey="pulls" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                  {d.stability.pulls_by_month.map((m) => <Cell key={m.month} fill={m.month === 'Overdue' ? BAD : SERIES_1} />)}
                  <LabelList dataKey="pulls" position="top" style={{ fontSize: 11, fill: '#374151' }} />
                </Bar>
              </BarChart>
            </Chart>
            <Legend swatch items={[['Scheduled', SERIES_1], ['Overdue', BAD]]} />
          </Widget>
        )}
      </div>

      {/* Lab controls */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {d.monitoring && (
          <Widget title="Environmental and water monitoring" sub="Results per week" to="/lims/monitoring" scopeNote={filtered ? 'All products' : undefined}>
            <Chart empty={d.monitoring.weekly.every((w) => !w.within && !w.alert && !w.action) && `No monitoring results ${inPeriod}`}>
              <BarChart data={weeks(d.monitoring.weekly)} margin={grid} barCategoryGap="28%">
                {gridLines}{xAxis}{yCount}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={(l) => `Week of ${l}`} />
                <Bar dataKey="within" name="Within limits" stackId="a" fill={GOOD} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="alert" name="Alert" stackId="a" fill={WARN} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="action" name="Action" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </Chart>
            <Legend swatch items={[['Within limits', GOOD], ['Alert', WARN], ['Action', BAD]]} />
          </Widget>
        )}
        {d.qc && (
          <Widget title="QC control chart" sub={`Z-score, last ${d.qc.points.length} runs · ${d.qc.reject} rejected`} to="/lims/qc" scopeNote={filtered ? 'All products' : undefined}>
            <Chart empty={d.qc.points.length === 0 && `No QC runs ${inPeriod}`}>
              <LineChart data={d.qc.points.map((pt) => ({ ...pt, label: shortDate(pt.at) }))} margin={{ ...grid, right: 40 }}>
                {gridLines}{xAxis}
                <YAxis domain={[-4, 4]} ticks={[-3, -2, 0, 2, 3]} tick={AXIS} tickLine={false} axisLine={false} />
                <Tooltip {...TIP} formatter={(v, _n, item) => [`z = ${v} (${pretty(String((item as { payload?: { status?: string } }).payload?.status ?? ''))})`, 'Run']} />
                {[3, -3].map((y) => <ReferenceLine key={y} y={y} stroke={BAD} strokeDasharray="4 4" label={{ value: `${y > 0 ? '+' : '−'}3 SD`, position: 'right', fontSize: 10, fill: '#6b7280' }} />)}
                {[2, -2].map((y) => <ReferenceLine key={y} y={y} stroke={WARN} strokeDasharray="4 4" label={{ value: `${y > 0 ? '+' : '−'}2 SD`, position: 'right', fontSize: 10, fill: '#6b7280' }} />)}
                <ReferenceLine y={0} stroke="#9ca3af" />
                <Line type="linear" dataKey="z" stroke="#9ca3af" strokeWidth={1.5} isAnimationActive={false}
                  dot={(p: { cx?: number; cy?: number; index?: number; payload?: { status?: string } }) => (
                    <circle key={p.index} cx={p.cx} cy={p.cy} r={3.5} stroke="#fff" strokeWidth={1.5} fill={p.payload?.status === 'REJECT' ? BAD : p.payload?.status === 'WARN' ? WARN : SERIES_1} />
                  )} />
              </LineChart>
            </Chart>
            <Legend swatch items={[['Accepted', SERIES_1], ['Warning', WARN], ['Rejected', BAD]]} />
          </Widget>
        )}
        {expiryRows.length > 0 && (
          <Widget title="Expiry watch" sub="Stock and authorisations" to={hasPermission('reagent.read') ? '/lims/resources' : undefined} scopeNote={filtered ? 'All products' : undefined}>
            <Chart empty={expiryRows.every((x) => !x.expired && !x.expiring) && 'Nothing expired or expiring within 30 days'}>
              <BarChart data={expiryRows} margin={grid} barCategoryGap="22%" barGap={2}>
                {gridLines}
                <XAxis dataKey="label" tick={{ ...AXIS, fontSize: 10 }} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
                <Bar dataKey="expired" name="Expired" fill={BAD} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="expiring" name="Expiring, 30 days" fill={WARN} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </Chart>
            <Legend swatch items={[['Expired', BAD], ['Expiring in 30 days', WARN]]} />
          </Widget>
        )}
      </div>
    </PageContainer>
  );
}
