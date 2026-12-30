// The main dashboard: one board of charts across every module. It shows the
// same figures as the module boards, because it reads the same sources: quality
// records (CAPA, change control, deviation and the other workflow modules) from
// /dashboard/records, and each module's own overview. A module the signed-in
// user may not read is never requested, and its tiles and charts are left out.
import type { ReactElement } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Select, Segmented } from 'antd';
import { ShieldCheck, RefreshCw, Printer, FolderOpen, Hourglass, Percent, FileText, GraduationCap, Ruler, ShieldAlert, Microscope } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
import PageContainer from '@/components/layout/PageContainer';
import ModuleHeader, { HeaderActions } from '@/components/layout/ModuleHeader';
import { SERIES_1, SERIES_2, VIOLET, GOOD, WARN, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, plural, monthLabel, weeks, Widget, Kpi, KpiStrip, Chart, Donut, Legend, type Alert, BoardSkeleton, WidgetSkeleton } from '@/components/dashboard/kit';
import { useAuthStore } from '@/stores/authStore';
import { useSiteStore } from '@/stores/siteStore';
import { useLimsOverview } from '@/lib/api/limsAnalytics';
import { useDmsOverview } from '@/lib/api/dms';
import { useLmsOverview } from '@/lib/api/lms';
import { useCalibrationBoard } from '@/lib/api/calibration';
import { useRiskOverview } from '@/lib/api/riskAnalytics';
import { attentionItems as limsAlerts } from '@/features/lims/LimsDashboardPage';
import { alerts as lmsAlerts } from '@/features/lms/LmsDashboardPage';
import { alertItems as calibrationAlerts } from '@/features/calibration/CalibrationDashboardPage';
import { alerts as riskAlerts } from '@/features/risk/RiskDashboardPage';
import { useMyWork } from '@/lib/api/ticket';
import { useQualityRecords } from './api';

const PERIODS = [
  { value: 90, tag: '90 d', label: '90 days' },
  { value: 180, tag: '6 mo', label: '6 months' },
  { value: 365, tag: '12 mo', label: '12 months' },
];
const THIS_YEAR = new Date().getFullYear();
const YEARS = [0, 1, 2, 3].map((i) => THIS_YEAR - i);
const SLATE = '#475569';
const pct = (n: number | null | undefined) => (n == null ? '—' : `${n}%`);

/** A widget-sized placeholder while one module's figures are on the way. */
function Pending({ title, className }: { title: string; className?: string }) {
  return <div role="status" aria-label={`Loading ${title}`} className={className}><WidgetSkeleton shape="donut" className="h-full" /></div>;
}

/** Chart area of a fixed height; a chart with more bars than fit scrolls inside it. Printing shows every bar. */
const PANEL_HEIGHT = 320;
function ScrollChart({ label, rows, empty, children }: { label: string; rows: number; empty?: string | false; children: ReactElement }) {
  if (empty) return <div className="flex items-center justify-center text-center text-sm text-gray-400" style={{ height: PANEL_HEIGHT }}>{empty}</div>;
  const height = Math.max(PANEL_HEIGHT, rows * 42);
  const scrolls = height > PANEL_HEIGHT;
  return (
    <div {...(scrolls ? { role: 'region', 'aria-label': label, tabIndex: 0 } : {})} className="overflow-y-auto overflow-x-hidden print:!max-h-none print:overflow-visible" style={{ maxHeight: PANEL_HEIGHT }}>
      <div style={{ height }}><ResponsiveContainer>{children}</ResponsiveContainer></div>
    </div>
  );
}

/** What needs the signed-in person, above the company-wide figures. Hidden when nothing does. */
function MyWorkStrip() {
  const { data } = useMyWork();
  if (!data || data.counts.actionable === 0) return null;
  const parts = [
    { list: 'approvals', n: data.counts.approvals, text: 'to approve' },
    { list: 'forms', n: data.counts.forms, text: data.counts.forms === 1 ? 'form to fill in' : 'forms to fill in' },
    { list: 'assigned', n: data.counts.assigned, text: 'assigned to you' },
  ].filter((p) => p.n > 0);
  return (
    <section aria-label="My work" className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-gray-200 border-l-4 border-l-[#C9A84C] bg-white px-4 py-3">
      <h2 className="text-sm font-semibold text-gray-900">Waiting for you</h2>
      {parts.map((p) => (
        <Link key={p.list} to={`/my-work?list=${p.list}`} className="text-sm text-gray-700 hover:text-blue-700 hover:underline">
          <span className="font-semibold tabular-nums text-gray-900">{p.n}</span> {p.text}
        </Link>
      ))}
      <Link to="/my-work" className="ml-auto text-sm font-medium text-blue-700 hover:underline">Open My work</Link>
    </section>
  );
}

export default function QualityDashboard() {
  // Filters live in the address bar, so a filtered view can be bookmarked or shared.
  const [params, setParams] = useSearchParams();
  const days = PERIODS.some((p) => String(p.value) === params.get('days')) ? Number(params.get('days')) : 180;
  const year = YEARS.some((y) => String(y) === params.get('year')) ? Number(params.get('year')) : undefined;
  const setFilter = (key: 'days' | 'year', value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    // A rolling period and a calendar year are alternatives: choosing one clears the other.
    if (key === 'days') next.delete('year');
    if (key === 'year' && value) next.delete('days');
    setParams(next, { replace: true });
  };

  const hasPermission = useAuthStore((s) => s.hasPermission);
  const siteId = useSiteStore((s) => s.selectedSiteId);
  const can = {
    lims: hasPermission('lims_dashboard.read'),
    dms: hasPermission('document.read'),
    lms: hasPermission('lms_report.read'),
    cal: hasPermission('calibration_analytics.read'),
    risk: hasPermission('risk.read'),
  };

  const rec = useQualityRecords({ days, year, siteId });
  const limsQ = useLimsOverview({ days, year }, can.lims);
  const dmsQ = useDmsOverview({ days, year }, can.dms);
  const lmsQ = useLmsOverview({ days, year }, can.lms);
  const calQ = useCalibrationBoard({ days, year }, can.cal);
  const riskQ = useRiskOverview({ months: days >= 365 ? 12 : 6, year }, can.risk);
  const queries = [rec, limsQ, dmsQ, lmsQ, calQ, riskQ];
  const refetchAll = () => queries.forEach((q) => { if (q.fetchStatus !== 'idle' || q.data || q.isError) q.refetch(); });
  const fetching = queries.some((q) => q.isFetching);

  const header = (
    <ModuleHeader
      icon={ShieldCheck}
      title="Quality Command Center"
      description="Quality, laboratory and compliance status across every module you can open"
    />
  );
  const filters = (
    <HeaderActions>
      <Segmented size="small" aria-label="Period" value={year ? undefined : days} onChange={(v) => setFilter('days', String(v))} options={PERIODS.map((p) => ({ value: p.value, label: <span title={`Last ${p.label}`}>{p.tag}</span> }))} />
      <Select size="small" aria-label="Year" allowClear placeholder="Year" style={{ width: 86 }} value={year} onChange={(v) => setFilter('year', v ? String(v) : undefined)} options={YEARS.map((y) => ({ value: y, label: String(y) }))} />
      <button type="button" onClick={() => window.print()} className={ICON_BTN} title="Print" aria-label="Print"><Printer size={14} /></button>
      <button type="button" onClick={refetchAll} disabled={fetching} className={ICON_BTN} title={rec.data ? `Refresh · as of ${new Date(rec.data.generated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'Refresh'} aria-label="Refresh">
        <RefreshCw size={14} className={fetching ? 'animate-spin' : ''} />
      </button>
    </HeaderActions>
  );

  if (rec.isLoading) return <>{header}<PageContainer><BoardSkeleton /></PageContainer></>;
  if (rec.isError || !rec.data) {
    return (
      <>{header}{filters}
        <PageContainer><Widget title="Dashboard">
          <p className="text-sm text-gray-700">The dashboard could not be loaded.</p>
          <button type="button" onClick={() => rec.refetch()} className="mt-3 text-sm font-medium text-blue-700 hover:underline">Try again</button>
        </Widget></PageContainer>
      </>
    );
  }

  const r = rec.data;
  const t = r.totals;
  const lims = limsQ.data, dms = dmsQ.data, lms = lmsQ.data, cal = calQ.data, risk = riskQ.data;
  const inPeriod = year ? `in ${year}` : `in the last ${PERIODS.find((p) => p.value === days)!.label}`;
  const nothing = !r.readable && !Object.values(can).some(Boolean);
  const count = <K extends string>(rows: { key: K; count: number }[] | undefined, key: K) => rows?.find((x) => x.key === key)?.count ?? 0;

  // ── Open and late work, module by module: the same counts each module board shows ──
  const work: { name: string; open: number; late: number; lateIs: string }[] = r.modules.map((m) => ({ name: m.name, open: m.open, late: m.overdue, lateIs: 'past the due date' }));
  if (dms) work.push({ name: 'Documents', open: dms.approval.waiting + dms.drafts.total, late: dms.review.overdue, lateIs: 'past the periodic review date' });
  if (lms) work.push({ name: 'Training', open: lms.summary.open, late: lms.summary.overdue, lateIs: 'past the due date' });
  if (lims?.samples) work.push({ name: 'Lab samples', open: lims.samples.open, late: lims.samples.overdue, lateIs: 'past the due date' });
  if (lims?.oos) work.push({ name: 'OOS / OOT', open: lims.oos.open, late: lims.oos.open_over_30_days, lateIs: 'open for more than 30 days' });
  if (cal?.instruments) work.push({ name: 'Calibration', open: cal.events?.open_workload ?? 0, late: cal.instruments.overdue, lateIs: 'instruments overdue' });
  if (risk) work.push({ name: 'Risk', open: risk.risks.open, late: risk.risks.reviews_past_due, lateIs: 'reviews past the due date' });
  work.sort((a, b) => b.open - a.open || b.late - a.late); // the busiest modules show without scrolling

  // ── Alerts raised by each module's own rules, counted by severity ──
  const tally = (name: string, items: Pick<Alert, 'severity'>[]) => ({ name, critical: items.filter((a) => a.severity === 'critical').length, warning: items.filter((a) => a.severity === 'warning').length });
  const recordAlerts = r.modules.flatMap((m) => [...(m.overdue ? [{ severity: 'critical' as const }] : []), ...(m.escalated ? [{ severity: 'warning' as const }] : [])]);
  const dmsAlerts = dms ? [
    ...(dms.review.overdue ? [{ severity: 'critical' as const }] : []), ...(dms.approval.over_30_days ? [{ severity: 'critical' as const }] : []),
    ...(dms.approval.over_14_days - dms.approval.over_30_days > 0 ? [{ severity: 'warning' as const }] : []), ...(dms.review.due_30d ? [{ severity: 'warning' as const }] : []),
    ...(dms.acknowledgement.pending_over_14_days ? [{ severity: 'warning' as const }] : []), ...(dms.review.no_review_date ? [{ severity: 'warning' as const }] : []),
    ...(dms.drafts.idle ? [{ severity: 'warning' as const }] : []), ...(dms.library.without_owner ? [{ severity: 'warning' as const }] : []),
  ] : [];
  const alertRows = [
    r.readable && tally('Quality records', recordAlerts),
    dms && tally('Documents', dmsAlerts),
    lms && tally('Training', lmsAlerts(lms, '/lms/overview', '/lms/overview')),
    lims && tally('Laboratory', limsAlerts(lims)),
    cal && tally('Calibration', calibrationAlerts(cal)),
    risk && tally('Risk', riskAlerts(risk)),
  ].filter(Boolean) as { name: string; critical: number; warning: number }[];
  const alertTotal = alertRows.reduce((a, x) => ({ critical: a.critical + x.critical, warning: a.warning + x.warning }), { critical: 0, warning: 0 });

  // ── Rates, all on one 0–100 scale ──
  const rates = [
    t && t.closed_with_due > 0 && { name: 'Records on time', value: t.on_time_pct, detail: `${t.closed_on_time} of ${t.closed_with_due} records closed by the due date` },
    lms && { name: 'Training', value: lms.summary.compliance_pct, detail: `${plural(lms.summary.overdue, 'assignment')} past the due date of ${lms.summary.required} required` },
    cal?.instruments && { name: 'Calibration', value: cal.instruments.compliance_rate, detail: `${cal.instruments.in_date} of ${cal.instruments.in_service} instruments in date` },
    dms && { name: 'Doc reviews', value: dms.review.on_schedule_pct, detail: `${plural(dms.review.overdue, 'effective document')} past the review date` },
    dms && dms.acknowledgement.assigned > 0 && { name: 'Read & understood', value: dms.acknowledgement.pct, detail: `${dms.acknowledgement.acknowledged} of ${dms.acknowledgement.assigned} readers acknowledged` },
    lims?.samples && lims.samples.on_time.with_due_date > 0 && { name: 'Samples on time', value: lims.samples.on_time.pct, detail: `${lims.samples.on_time.on_time} of ${lims.samples.on_time.with_due_date} samples released by the due date` },
  ].filter((x): x is { name: string; value: number | null; detail: string } => !!x).map((x) => ({ ...x, value: x.value ?? 0 }));

  // ── Status donuts, coloured as on each module's own board ──
  const riskLevels = risk ? [
    ...risk.risks.by_level.filter((l) => l.current > 0).map((l) => ({ name: l.label, value: l.current, color: l.color })),
    ...(risk.risks.no_level.current ? [{ name: 'Unscored', value: risk.risks.no_level.current, color: NEUTRAL }] : []),
  ] : [];
  const docStatus = dms ? ([['DRAFT', 'Draft', SERIES_1], ['IN_REVIEW', 'In review', SERIES_2], ['APPROVED', 'Approved', VIOLET], ['EFFECTIVE', 'Effective', GOOD], ['SUPERSEDED', 'Superseded', NEUTRAL], ['RETIRED', 'Retired', SLATE]] as const)
    .map(([key, name, color]) => ({ name, value: count(dms.by_status, key), color })) : [];
  const trainingStatus = lms ? ([['NOT_STARTED', 'Not started', SERIES_1], ['IN_PROGRESS', 'In progress', SERIES_2], ['COMPLETED', 'Completed', GOOD], ['OVERDUE', 'Overdue', BAD], ['FAILED', 'Failed', WARN], ['WAIVED', 'Waived', NEUTRAL]] as const)
    .map(([key, name, color]) => ({ name, value: count(lms.by_status, key), color })) : [];
  const instrumentStatus = cal?.instruments ? ([['CALIBRATED', 'In date', GOOD], ['DUE_SOON', 'Due soon', WARN], ['OVERDUE', 'Overdue', BAD], ['UNDER_CALIBRATION', 'Under calibration', SERIES_1], ['LIMITED_USE', 'Limited use', VIOLET], ['OUT_OF_SERVICE', 'Out of service', NEUTRAL]] as const)
    .map(([key, name, color]) => ({ name, value: cal.instruments!.by_status.find((x) => x.status === key)?.count ?? 0, color })) : [];
  const sampleStatus = lims?.samples ? ([['REGISTERED', 'Registered', SERIES_1], ['IN_TESTING', 'In testing', SERIES_2], ['IN_REVIEW', 'In review', VIOLET], ['RELEASED', 'Released', GOOD], ['REJECTED', 'Rejected', BAD], ['CANCELLED', 'Cancelled', NEUTRAL]] as const)
    .map(([key, name, color]) => ({ name, value: count(lims.samples!.by_status, key), color })) : [];

  const grid = CHART_MARGIN;
  const xAxis = <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={18} />;
  const yCount = <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />;
  const gridLines = <CartesianGrid stroke={GRID_STROKE} vertical={false} />;
  const across = { top: 4, right: 30, bottom: 0, left: 4 };
  const names = (width: number) => <YAxis type="category" dataKey="name" width={width} tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />;
  const acrossGrid = <CartesianGrid stroke={GRID_STROKE} horizontal={false} />;
  const label = { fontSize: 11, fill: '#374151' };
  const loadingTile = (title: string, icon: typeof FileText) => <Kpi label={title} value={<span className="text-gray-300">…</span>} icon={icon} tone="slate" />;
  const pair = (a: string, b: string) => [
    <Line key="a" type="linear" dataKey={a} name={a.replace(/^\w/, (c) => c.toUpperCase())} stroke={SERIES_1} strokeWidth={2} dot={false} activeDot={{ r: 5 }} isAnimationActive={false} />,
    <Line key="b" type="linear" dataKey={b} name={b.replace(/^\w/, (c) => c.toUpperCase())} stroke={SERIES_2} strokeWidth={2} dot={false} activeDot={{ r: 5 }} isAnimationActive={false} />,
  ];
  const modulesLoading = [can.dms && dmsQ.isLoading, can.lms && lmsQ.isLoading, can.lims && limsQ.isLoading, can.cal && calQ.isLoading, can.risk && riskQ.isLoading].some(Boolean);

  return (
    <>
      {header}{filters}
      <PageContainer className="!space-y-4">
        {nothing && (
          <Widget title="Nothing to show yet">
            <p className="text-sm text-gray-700">Your account does not have read access to any module that reports here. Ask an administrator to grant it in Access Control.</p>
          </Widget>
        )}

        <MyWorkStrip />

        {/* ── KPI strip ── */}
        <KpiStrip>
          {t && <Kpi label="Open quality records" value={t.open} note={`${plural(r.modules.length, 'module')} · ${t.on_hold} on hold`} icon={FolderOpen} tone="blue" />}
          {t && <Kpi label="Overdue records" value={t.overdue} note={`${t.escalated} escalated`} icon={Hourglass} tone={t.overdue ? 'red' : 'green'} />}
          {t && <Kpi label="Closed on time" value={pct(t.on_time_pct)} note={t.closed_with_due ? `${t.closed_on_time} of ${t.closed_with_due} · avg ${t.avg_days_to_close ?? '—'} d` : `Nothing closed ${inPeriod}`} icon={Percent} tone="slate" />}
          {can.dms && (dms ? <Kpi label="Documents awaiting approval" value={dms.approval.waiting} note={`${plural(dms.review.overdue, 'review')} overdue`} icon={FileText} tone={dms.review.overdue ? 'amber' : 'blue'} to="/dms" /> : loadingTile('Documents awaiting approval', FileText))}
          {can.lms && (lms ? <Kpi label="Training compliance" value={pct(lms.summary.compliance_pct)} note={`${plural(lms.summary.overdue, 'assignment')} overdue`} icon={GraduationCap} tone={lms.summary.overdue ? 'amber' : 'green'} to="/lms/overview" /> : loadingTile('Training compliance', GraduationCap))}
          {can.cal && (cal ? cal.instruments && <Kpi label="Calibration compliance" value={pct(cal.instruments.compliance_rate)} note={`${plural(cal.instruments.overdue, 'instrument')} overdue`} icon={Ruler} tone={cal.instruments.overdue ? 'red' : 'green'} to="/calibration/dashboard" /> : loadingTile('Calibration compliance', Ruler))}
          {can.lims && (lims ? lims.oos && <Kpi label="Open OOS / OOT" value={lims.oos.open} note={`${lims.oos.open_over_30_days} older than 30 d`} icon={Microscope} tone={lims.oos.open_over_30_days ? 'red' : lims.oos.open ? 'amber' : 'green'} to="/lims/oos" /> : loadingTile('Open OOS / OOT', Microscope))}
          {can.risk && (risk ? <Kpi label="Risks above acceptable" value={risk.risks.above_acceptable} note={`${plural(risk.risks.reviews_past_due, 'review')} overdue`} icon={ShieldAlert} tone={risk.risks.unacceptable ? 'red' : risk.risks.above_acceptable ? 'amber' : 'green'} to="/risk/dashboard" /> : loadingTile('Risks above acceptable', ShieldAlert))}
        </KpiStrip>

        {/* ── Every module at a glance ── */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <Widget title="Open and late work by module" sub={modulesLoading ? 'Loading more modules…' : 'Open items, and how many of them are late'} aside={<Legend swatch items={[['Open', SERIES_1], ['Late', BAD]]} />} className="xl:col-span-2">
            <ScrollChart label="Open and late work by module" rows={work.length} empty={!work.length && 'No module to show for your access'}>
              <BarChart data={work} layout="vertical" margin={across} barCategoryGap="22%" barGap={2}>
                {acrossGrid}
                <XAxis type="number" allowDecimals={false} hide />{names(112)}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v, n, p) => [v, n === 'Late' ? `Late (${(p.payload as { lateIs: string }).lateIs})` : n]} />
                <Bar dataKey="open" name="Open" fill={SERIES_1} radius={[0, 4, 4, 0]} isAnimationActive={false}><LabelList dataKey="open" position="right" style={label} /></Bar>
                <Bar dataKey="late" name="Late" fill={BAD} radius={[0, 4, 4, 0]} isAnimationActive={false}><LabelList dataKey="late" position="right" style={label} /></Bar>
              </BarChart>
            </ScrollChart>
          </Widget>
          <Widget title="Alerts by module" sub={`${alertTotal.critical} critical · ${alertTotal.warning} warning`} aside={<Legend swatch items={[['Critical', BAD], ['Warning', WARN]]} />}>
            <ScrollChart label="Alerts by module" rows={alertRows.length} empty={!alertTotal.critical && !alertTotal.warning && 'Nothing needs attention right now'}>
              <BarChart data={alertRows} layout="vertical" margin={across} barCategoryGap="30%">
                {acrossGrid}
                <XAxis type="number" allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />{names(100)}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
                <Bar dataKey="critical" name="Critical" stackId="a" fill={BAD} stroke="#fff" strokeWidth={1} isAnimationActive={false} />
                <Bar dataKey="warning" name="Warning" stackId="a" fill={WARN} stroke="#fff" strokeWidth={1} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                  <LabelList position="right" valueAccessor={(e: { critical?: number; warning?: number }) => (e.critical ?? 0) + (e.warning ?? 0)} style={label} />
                </Bar>
              </BarChart>
            </ScrollChart>
          </Widget>
        </div>

        {/* ── Quality records ── */}
        {r.readable && (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <Widget title="Quality records opened and closed" sub={`Per month · ${t!.opened_in_period} opened, ${t!.closed_in_period} closed, ${t!.rejected_in_period} rejected`} aside={<Legend swatch items={[['Opened', SERIES_2], ['Closed', SERIES_1]]} />} className="xl:col-span-2">
              <Chart empty={r.monthly.every((m) => !m.opened && !m.closed) && `No record opened or closed ${inPeriod}`}>
                <BarChart data={r.monthly.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={grid} barCategoryGap="28%" barGap={2}>
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
                  <Bar dataKey="opened" name="Opened" fill={SERIES_2} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="closed" name="Closed" fill={SERIES_1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
            </Widget>
            <Widget title="Open record ageing" sub="Days since the record was opened">
              <Chart empty={r.ageing.every((a) => !a.count) && 'No open records'}>
                <BarChart data={r.ageing} margin={grid} barCategoryGap="30%">
                  {gridLines}
                  <XAxis dataKey="bucket" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Open records']} />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    {r.ageing.map((a, i) => <Cell key={a.bucket} fill={i >= 3 ? BAD : SERIES_1} />)}
                    <LabelList dataKey="count" position="top" style={label} />
                  </Bar>
                </BarChart>
              </Chart>
              <Legend swatch items={[['Up to 30 days', SERIES_1], ['Older than 30 days', BAD]]} />
            </Widget>
          </div>
        )}

        {/* ── One chart per subject; the grid closes up around modules the user cannot read ── */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          <Widget title="Compliance rates" sub={year ? `Percent · ${year}` : 'Percent'}>
            <Chart empty={!rates.length && 'No rates to show for your access'}>
              <BarChart data={rates} layout="vertical" margin={{ ...across, right: 44 }} barCategoryGap="26%">
                {acrossGrid}
                <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={AXIS} tickLine={false} axisLine={false} />{names(112)}
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v, _n, p) => [`${v}%`, (p.payload as { detail: string }).detail]} />
                <Bar dataKey="value" fill={SERIES_1} radius={[0, 4, 4, 0]} isAnimationActive={false}><LabelList dataKey="value" position="right" formatter={(v: number) => `${v}%`} style={label} /></Bar>
              </BarChart>
            </Chart>
          </Widget>
          {can.risk && (risk ? <Widget title="Open risks by level" sub="Residual level once assessed, otherwise initial" to="/risk/dashboard"><Donut data={riskLevels} unit="open risks" empty="No open risks" /></Widget> : <Pending title="Open risks by level" />)}
          {can.dms && (dms ? <Widget title="Documents by status" to="/dms"><Donut data={docStatus} unit="documents" empty="No documents yet" /></Widget> : <Pending title="Documents by status" />)}
          {can.lms && (lms ? <Widget title="Training by status" sub="Overdue counts once, whatever its stage" to="/lms/overview"><Donut data={trainingStatus} unit="assignments" empty="No assignments yet" /></Widget> : <Pending title="Training by status" />)}
          {can.cal && (cal ? cal.instruments && <Widget title="Instruments by calibration status" to="/calibration/dashboard"><Donut data={instrumentStatus} unit="instruments" empty="No instruments registered" /></Widget> : <Pending title="Instruments by calibration status" />)}
          {can.lims && (lims ? lims.samples && <Widget title="Samples by status" to="/lims/dashboard"><Donut data={sampleStatus} unit="samples" empty="No samples yet" /></Widget> : <Pending title="Samples by status" />)}

          {lims?.samples && (
            <Widget title="Samples registered and released" sub={`Per week · ${lims.samples.registered_in_period} in, ${lims.samples.released_in_period} out`} to="/lims/dashboard">
              <Chart empty={lims.samples.weekly.every((w) => !w.registered && !w.released) && `No samples ${inPeriod}`}>
                <LineChart data={weeks(lims.samples.weekly)} margin={grid}>
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ stroke: '#cbd5e1' }} labelFormatter={(l) => `Week of ${l}`} />
                  {pair('registered', 'released')}
                </LineChart>
              </Chart>
              <Legend items={[['Registered', SERIES_1], ['Released', SERIES_2]]} />
            </Widget>
          )}
          {lms && (
            <Widget title="Training assigned and completed" sub={`Per week · ${lms.summary.assigned_in_period} assigned, ${lms.summary.completed_in_period} completed`} to="/lms/overview">
              <Chart empty={lms.weekly.every((w) => !w.assigned && !w.completed) && `No training activity ${inPeriod}`}>
                <LineChart data={weeks(lms.weekly)} margin={grid}>
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ stroke: '#cbd5e1' }} labelFormatter={(l) => `Week of ${l}`} />
                  {pair('assigned', 'completed')}
                </LineChart>
              </Chart>
              <Legend items={[['Assigned', SERIES_1], ['Completed', SERIES_2]]} />
            </Widget>
          )}
          {cal?.instruments && (
            <Widget title="Calibrations falling due" sub={`Next 12 months · ${plural(cal.instruments.forecast.reduce((a, m) => a + m.count, 0), 'instrument')}`} to="/calibration/dashboard">
              <Chart empty={cal.instruments.forecast.every((m) => !m.count) && 'No instrument falls due in the next 12 months'}>
                <BarChart data={cal.instruments.forecast.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={grid} barCategoryGap="30%">
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Instruments due']} />
                  <Bar dataKey="count" fill={SERIES_1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
            </Widget>
          )}
          {lims?.oos && (
            <Widget title="OOS / OOT opened and closed" sub={`Per week · ${lims.oos.opened_in_period} opened, ${lims.oos.closed_in_period} closed`} to="/lims/oos">
              <Chart empty={lims.oos.weekly.every((w) => !w.opened && !w.closed) && `No investigation opened or closed ${inPeriod}`}>
                <BarChart data={weeks(lims.oos.weekly)} margin={grid} barCategoryGap="20%" barGap={1}>
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={(l) => `Week of ${l}`} />
                  <Bar dataKey="opened" name="Opened" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="closed" name="Closed" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
              <Legend swatch items={[['Opened', SERIES_2], ['Closed', SERIES_1]]} />
            </Widget>
          )}
          {dms && (
            <Widget title="Periodic document reviews ahead" sub="Effective documents, next six months" to="/dms">
              <Chart empty={dms.review.by_month.every((m) => !m.due) && 'No periodic review falls due in the next six months'}>
                <BarChart data={dms.review.by_month.map((m) => ({ ...m, label: m.month === 'Overdue' ? 'Overdue' : monthLabel(m.month).split(' ')[0] }))} margin={grid} barCategoryGap="30%">
                  {gridLines}
                  <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Reviews']} />
                  <Bar dataKey="due" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    {dms.review.by_month.map((m) => <Cell key={m.month} fill={m.month === 'Overdue' ? BAD : SERIES_1} />)}
                    <LabelList dataKey="due" position="top" style={label} />
                  </Bar>
                </BarChart>
              </Chart>
              <Legend swatch items={[['Due', SERIES_1], ['Overdue', BAD]]} />
            </Widget>
          )}
          {risk && (
            <Widget title="Risks opened and closed" sub={`Per month · ${risk.risks.new_in_period} opened, ${risk.risks.closed_in_period} closed`} to="/risk/dashboard">
              <Chart empty={risk.risks.monthly.every((m) => !m.opened && !m.closed) && `No risk opened or closed ${inPeriod}`}>
                <BarChart data={risk.risks.monthly.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={grid} barCategoryGap="24%" barGap={2}>
                  {gridLines}{xAxis}{yCount}
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
                  <Bar dataKey="opened" name="Opened" fill={SERIES_2} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="closed" name="Closed" fill={SERIES_1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
              <Legend swatch items={[['Opened', SERIES_2], ['Closed', SERIES_1]]} />
            </Widget>
          )}
        </div>
      </PageContainer>
    </>
  );
}
