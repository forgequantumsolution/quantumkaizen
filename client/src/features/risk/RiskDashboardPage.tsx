// Risk overview, laid out as a board of compact widgets: a KPI strip, the risk
// matrix beside the level split and the alerts, trends, breakdowns, then a
// pending-actions worklist beside a compliance snapshot.
//
// One request returns the whole board. `risk.read` opens it; the controls,
// reviews, assessments and registers blocks are left out by the server unless
// the signed-in user may read that module, so a widget is drawn only when its
// data arrived. Every figure is the server's; nothing is estimated here.
import { type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Select, Segmented, Switch } from 'antd';
import {
  X, RefreshCw, Printer, ShieldAlert, AlertTriangle, PlusCircle, CalendarClock, ClipboardCheck, ShieldX, HelpCircle, TrendingDown, Grid3x3, Flame,
} from 'lucide-react';
import { BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from 'recharts';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { SERIES_1, SERIES_2, VIOLET, GOOD, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, plural, pretty, monthLabel, Widget, Kpi, KpiStrip, Chart, Donut, Bars, Legend, SnapshotChart, type Alert, type Action, type Snap, type Severity, BoardSkeleton } from '@/components/dashboard/kit';
import { useAuthStore } from '@/stores/authStore';
import { useRiskRegisters } from '@/lib/api/risk';
import { useSites } from '@/lib/api/sites';
import { useRiskOverview, useRiskByCategory, type RiskOverview, type RiskRow, type HeatStage } from '@/lib/api/riskAnalytics';

const PERIODS = [
  { value: 6, tag: '6 mo', label: '6 months' },
  { value: 12, tag: '12 mo', label: '12 months' },
  { value: 24, tag: '24 mo', label: '24 months' },
];
const TREATMENT: Record<string, [string, string]> = {
  REDUCE: ['Reduce', SERIES_1], AVOID: ['Avoid', SERIES_2], TRANSFER: ['Transfer', VIOLET], ACCEPT: ['Accept', GOOD], NONE: ['Not decided', NEUTRAL],
};
const days = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
const sum = (rows: { count: number }[]) => rows.reduce((a, x) => a + x.count, 0);

/** Everything on the board that someone should act on, worst first. */
export function alerts(d: RiskOverview): Alert[] {
  const out: Alert[] = [];
  const add = (severity: Severity, count: number | undefined, text: (n: number) => string, to: string) => {
    if (count && count > 0) out.push({ severity, text: text(count), to });
  };
  const r = d.risks;
  add('critical', r.unacceptable, (n) => `${plural(n, 'open risk')} at an unacceptable level`, '/risk/risks');
  add('critical', d.controls?.risks_without_controls, (n) => `No control on ${plural(n, 'risk')} above the acceptable level`, '/risk/risks');
  add('critical', r.reviews_past_due, (n) => `${plural(n, 'risk')} past the review date`, '/risk/risks?overdueReview=true');
  add('critical', d.controls?.overdue, (n) => `${plural(n, 'control')} past the due date`, '/risk/controls');
  add('critical', d.controls?.effectiveness.ineffective, (n) => `${plural(n, 'control')} found ineffective`, '/risk/controls');
  add('warning', d.reviews?.overdue, (n) => `${plural(n, 'scheduled review')} overdue`, '/risk/reviews');
  add('warning', r.no_treatment_decision, (n) => `No treatment decision on ${plural(n, 'risk')} above the acceptable level`, '/risk/risks');
  add('warning', r.no_owner, (n) => `No owner on ${plural(n, 'risk')} above the acceptable level`, '/risk/risks');
  add('warning', r.unscored, (n) => `${plural(n, 'open risk')} not scored yet`, '/risk/risks');
  add('warning', d.controls?.awaiting_verification, (n) => `${plural(n, 'control')} awaiting verification`, '/risk/controls');
  add('warning', r.reviews_due_30d, (n) => `${plural(n, 'risk review')} due within 30 days`, '/risk/risks');
  add('warning', d.controls?.due_30d, (n) => `${plural(n, 'control')} due within 30 days`, '/risk/controls');
  add('warning', d.assessments?.pending_approval, (n) => `${plural(n, 'assessment')} awaiting approval`, '/risk/assessments');
  add('warning', d.assessments?.review_overdue, (n) => `${plural(n, 'assessment')} past the review date`, '/risk/assessments');
  return out;
}

/** A level as a swatch with its name: the colour is the framework's own, the word carries the meaning. */
function LevelTag({ level }: { level: RiskRow['level'] }) {
  if (!level) return <span className="text-gray-400">Not scored</span>;
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: level.color }} />{level.label}</span>;
}

/**
 * The risk matrix: one axis per scoring factor, the count of open risks in each
 * cell, coloured with the level the framework gives that cell. The highest row
 * rank is at the top, as in the printed ICH Q9 / ISO 14971 matrices.
 */
function HeatMap({ map, stage, cellLink }: { map: NonNullable<RiskOverview['heatmap']>; stage: HeatStage; cellLink: (levelCode: string) => string }) {
  const rows = [...map.row.levels].sort((a, b) => b.rank - a.rank);
  const cols = map.col.levels;
  const cell = new Map(map.cells.map((c) => [`${c.row}:${c.col}`, c]));
  const dense = rows.length > 6 || cols.length > 6;
  const levels = [...new Map(map.cells.filter((c) => c.level).map((c) => [c.level!.code, c.level!])).values()];
  const box = `flex w-full items-center justify-center rounded ${dense ? 'h-5 text-[10px]' : 'h-9 text-[13px]'} font-semibold tabular-nums`;
  return (
    <div>
      <div className="flex items-stretch gap-1">
        <span className="shrink-0 self-center text-[10px] font-semibold uppercase tracking-wide text-gray-500" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>{map.row.label}</span>
        <table className="w-full table-fixed border-separate" style={{ borderSpacing: 2 }}>
          <colgroup><col style={{ width: dense ? 22 : 76 }} />{cols.map((c) => <col key={c.rank} />)}</colgroup>
          <tbody>
            {rows.map((r) => (
              <tr key={r.rank}>
                <th scope="row" className="truncate pr-1 text-right text-[10.5px] font-medium text-gray-600" title={`${r.rank} · ${r.label}`}>{dense ? r.rank : r.label}</th>
                {cols.map((c) => {
                  const x = cell.get(`${r.rank}:${c.rank}`);
                  const n = x?.[stage] ?? 0;
                  const color = x?.level?.color ?? '#cbd5e1';
                  const title = `${map.row.label} ${r.rank} (${r.label}) × ${map.col.label} ${c.rank} (${c.label})${x?.level ? ` · ${x.level.label}` : ''}: ${plural(n, 'risk')}`;
                  // Dark text on every level colour keeps the count readable; an empty cell keeps a tint of its level.
                  const style = { background: n ? color : `${color}33`, color: '#111827' };
                  return (
                    <td key={c.rank} className="p-0">
                      {n > 0 && x?.level
                        ? <Link to={cellLink(x.level.code)} title={title} className={`${box} hover:ring-2 hover:ring-gray-500`} style={style}>{n}</Link>
                        : <span title={title} className={box} style={style}>{n > 0 ? n : ''}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <td />
              {cols.map((c) => <th key={c.rank} scope="col" className="break-words pt-0.5 text-center align-top text-[10px] font-medium leading-tight text-gray-600" title={`${c.rank} · ${c.label}`}>{dense ? c.rank : c.label}</th>)}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-0.5 text-center text-[10px] font-semibold uppercase tracking-wide text-gray-500">{map.col.label}</p>
      <div className="mt-2">
        {levels.length > 0
          ? <Legend swatch items={levels.map((l) => [l.label, l.color])} />
          : <p className="text-[11px] text-gray-500">This framework scores on more than two factors, so a cell does not have a single level.</p>}
      </div>
    </div>
  );
}

export default function RiskDashboardPage() {
  // Filters live in the address bar, so a filtered view can be bookmarked or shared.
  const [params, setParams] = useSearchParams();
  const months = PERIODS.some((p) => String(p.value) === params.get('months')) ? Number(params.get('months')) : 12;
  const year = /^\d{4}$/.test(params.get('year') ?? '') ? Number(params.get('year')) : undefined;
  const registerId = params.get('register') ?? undefined;
  const siteId = params.get('site') ?? undefined;
  const frameworkId = params.get('framework') ?? undefined;
  const includeClosed = params.get('closed') === '1';
  const stage: HeatStage = params.get('stage') === 'initial' ? 'initial' : 'residual';
  const setFilter = (key: 'months' | 'year' | 'register' | 'site' | 'framework' | 'closed' | 'stage', value?: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    // A rolling period and a calendar year are alternatives: choosing one clears the other.
    if (key === 'months') next.delete('year');
    if (key === 'year' && value) next.delete('months');
    setParams(next, { replace: true });
  };

  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canRegisters = hasPermission('risk_register.read');
  const { data: d, isLoading, isError, isFetching, refetch } = useRiskOverview({ months, year, registerId, siteId, frameworkId, includeClosed });
  const { data: byCategory } = useRiskByCategory({ registerId, siteId, includeClosed });
  const { data: registerPage } = useRiskRegisters(canRegisters ? { isActive: true, page: 1, pageSize: 200 } : undefined);
  const { data: sites } = useSites({ pageSize: 200 });

  if (isLoading) return <BoardSkeleton />;
  if (isError || !d) {
    return (
      <Widget title="Risk overview">
        <p className="text-sm text-gray-700">The dashboard could not be loaded.</p>
        <button type="button" onClick={() => refetch()} className="mt-3 text-sm font-medium text-blue-700 hover:underline">Try again</button>
      </Widget>
    );
  }

  const r = d.risks;
  const period = year ? String(year) : `${months} months`;
  const inPeriod = year ? `in ${year}` : `in the last ${months} months`;
  const stageWord = stage === 'residual' ? 'Residual' : 'Inherent';
  const filtered = !!registerId || !!siteId || !!year || months !== 12 || includeClosed;
  const population = includeClosed ? 'Open and closed risks' : 'Open risks';
  /** Risk list, carrying the register filter the board is narrowed to. */
  const riskList = (query: Record<string, string> = {}) => {
    const q = new URLSearchParams({ ...(registerId ? { registerId } : {}), ...query }).toString();
    return `/risk/risks${q ? `?${q}` : ''}`;
  };
  const statusCount = (key: string) => r.by_status.find((x) => x.key === key)?.count ?? 0;

  // Level split for the stage the matrix shows; risks with no level at that stage stay visible as their own part.
  const levelParts = [
    ...r.by_level.map((l) => ({ name: l.label, value: l[stage], color: l.color })),
    { name: 'Unscored', value: r.no_level[stage], color: NEUTRAL },
  ];
  const trend = d.period.months === r.monthly.length
    ? r.monthly.map((m, i) => ({ label: monthLabel(m.month), ...Object.fromEntries(r.level_trend.series.map((s) => [s.level_code, s.counts[i] ?? 0])) }))
    : [];
  const effect = (byCategory?.categories ?? [])
    .filter((c) => c.avg_initial_score != null && c.avg_residual_score != null && c.avg_initial_score > 0)
    .map((c) => ({ ...c, pct: Math.round(((c.avg_initial_score! - c.avg_residual_score!) / c.avg_initial_score!) * 100) }))
    .sort((a, b) => a.pct - b.pct);
  const fx = d.controls?.effectiveness;

  // Pending actions: one worklist across reviews, controls, risks and assessments, late items first.
  const riskAction = (x: RiskRow, type: string): Action => ({
    id: `${type}${x.id}`, queue: 'Risks', record: x.risk_number, type, detail: x.title, status: x.level?.label ?? pretty(x.status),
    when: `Open ${days(x.identified_at)} d`, late: false, to: `/risk/risks/${x.id}`, sort: +new Date(x.identified_at),
  });
  const actions: Action[] = [
    ...(d.reviews?.overdue_list ?? []).map((v): Action => ({ id: `v${v.id}`, queue: 'Reviews', record: v.risk_number, type: 'Review', detail: v.title, status: 'Not recorded', when: `${v.days_overdue} d late`, late: true, to: `/risk/risks/${v.risk_id}`, sort: +new Date(v.due_at) })),
    ...(d.controls?.overdue_list ?? []).map((c): Action => ({ id: `c${c.id}`, queue: 'Controls', record: c.control_number, type: 'Control', detail: `${c.risk_number} · ${c.title}`, status: pretty(c.status), when: `${c.days_overdue} d late`, late: true, to: `/risk/risks/${c.risk_id}`, sort: c.due_date ? +new Date(c.due_date) : 0 })),
    ...(d.controls?.risks_without_controls_list ?? []).map((x) => riskAction(x, 'No control')),
    ...r.unattended.map((x) => riskAction(x, x.has_owner ? 'No treatment' : 'No owner')),
    ...(d.assessments?.pending_list ?? []).map((a): Action => ({ id: `a${a.id}`, queue: 'Assessments', record: a.assessment_number, type: 'Assessment', detail: a.title, status: pretty(a.status), when: `Waiting ${days(a.since)} d`, late: false, to: `/risk/assessments/${a.id}`, sort: +new Date(a.since) })),
  ];

  // Compliance snapshot: single figures that do not need a chart.
  const snap: Snap[] = [];
  const push = (label: string, value: ReactNode, state: Snap['state'], to?: string) => snap.push({ label, value, state, to });
  const flag = (n: number, bad: Snap['state'] = 'bad'): Snap['state'] => (n > 0 ? bad : 'ok');
  push('Open risks at an unacceptable level', r.unacceptable, flag(r.unacceptable), riskList());
  push('Open risks without a residual assessment', `${r.open - r.residual_assessed} of ${r.open}`, flag(r.open - r.residual_assessed, 'warn'), riskList());
  push('Open risks not scored', r.unscored, flag(r.unscored, 'warn'), riskList());
  push('Above acceptable level, no treatment decision', r.no_treatment_decision, flag(r.no_treatment_decision, 'warn'), riskList());
  push('Above acceptable level, no owner', r.no_owner, flag(r.no_owner, 'warn'), riskList());
  push('Risks formally accepted', statusCount('ACCEPTED'), 'info', riskList({ status: 'ACCEPTED' }));
  push(`Risks closed, ${period}`, r.closed_in_period, 'info', riskList({ status: 'CLOSED' }));
  if (d.controls) {
    push('Controls past the due date', d.controls.overdue, flag(d.controls.overdue), '/risk/controls');
    push('Controls awaiting verification', d.controls.awaiting_verification, flag(d.controls.awaiting_verification, 'warn'), '/risk/controls');
    push('Controls found ineffective', d.controls.effectiveness.ineffective, flag(d.controls.effectiveness.ineffective), '/risk/controls');
    push('Above acceptable level, no control', d.controls.risks_without_controls, flag(d.controls.risks_without_controls), riskList());
  }
  if (d.reviews) {
    push('Scheduled reviews overdue', d.reviews.overdue, flag(d.reviews.overdue), '/risk/reviews');
    push(`Reviews completed, ${period}`, d.reviews.completed_in_period ? `${d.reviews.completed_in_period} (${d.reviews.on_time_in_period} on time)` : 0, 'info', '/risk/reviews');
  }
  if (d.assessments) {
    push('Assessments in progress', d.assessments.open, 'info', '/risk/assessments');
    push('Assessments awaiting approval', d.assessments.pending_approval, flag(d.assessments.pending_approval, 'warn'), '/risk/assessments');
    push('Approved assessments past review date', d.assessments.review_overdue, flag(d.assessments.review_overdue, 'warn'), '/risk/assessments');
  }

  const grid = CHART_MARGIN;
  const xAxis = <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={18} />;
  const xAll = <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />;
  const yCount = <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />;
  const gridLines = <CartesianGrid stroke={GRID_STROKE} vertical={false} />;
  const topLabel = { fontSize: 11, fill: '#374151' };
  const registers = registerPage?.data ?? [];

  return (
    <div className="space-y-4">
      {/* Filters: placed in the module header row */}
      <HeaderActions>
        {canRegisters && registers.length > 0 && (
          <Select size="small" aria-label="Register" showSearch allowClear placeholder="All registers" style={{ width: 130 }} popupMatchSelectWidth={320} value={registerId} optionFilterProp="label"
            onChange={(v) => setFilter('register', v)} options={registers.map((x) => ({ value: x.id, label: `${x.register_number} · ${x.name}` }))} />
        )}
        {(sites?.items.length ?? 0) > 0 && (
          <Select size="small" aria-label="Site" showSearch allowClear placeholder="All sites" style={{ width: 104 }} popupMatchSelectWidth={260} value={siteId} optionFilterProp="label"
            onChange={(v) => setFilter('site', v)} options={sites!.items.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))} />
        )}
        <Segmented size="small" aria-label="Period" value={year ? undefined : months} onChange={(v) => setFilter('months', String(v))} options={PERIODS.map((p) => ({ value: p.value, label: <span title={`Last ${p.label}`}>{p.tag}</span> }))} />
        <Select size="small" aria-label="Year" allowClear placeholder="Year" style={{ width: 86 }} value={year}
          onChange={(v) => setFilter('year', v ? String(v) : undefined)} options={d.years.map((y) => ({ value: y, label: String(y) }))} />
        {filtered && (
          <button type="button" onClick={() => setParams(new URLSearchParams(), { replace: true })} title="Reset filters" aria-label="Reset filters" className={ICON_BTN}><X size={14} /></button>
        )}
        <button type="button" onClick={() => window.print()} title="Print" aria-label="Print" className={ICON_BTN}><Printer size={14} /></button>
        <button type="button" onClick={() => refetch()} disabled={isFetching} title={`Refresh (figures as of ${new Date(d.generated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`} aria-label="Refresh" className={ICON_BTN}><RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /></button>
      </HeaderActions>

      {/* KPI strip */}
      <KpiStrip>
        <Kpi icon={ShieldAlert} tone="blue" label="Open risks" value={r.open} note={`${r.closed} closed`} to={riskList()} />
        <Kpi icon={Flame} tone={r.unacceptable ? 'red' : r.above_acceptable ? 'amber' : 'green'} label="Above acceptable" value={r.above_acceptable} note={`${r.unacceptable} unacceptable`} to={riskList()} />
        <Kpi icon={PlusCircle} tone="blue" label={`New, ${period}`} value={r.new_in_period} note={`${r.closed_in_period} closed`} to={riskList()} />
        <Kpi icon={CalendarClock} tone={r.reviews_past_due ? 'red' : 'green'} label="Reviews overdue" value={r.reviews_past_due} note={`${r.reviews_due_30d} due in 30 days`} to={riskList({ overdueReview: 'true' })} />
        {d.controls && <Kpi icon={ClipboardCheck} tone={d.controls.overdue ? 'red' : 'green'} label="Controls overdue" value={d.controls.overdue} note={`${d.controls.due_30d} due in 30 days`} to="/risk/controls" />}
        {d.controls && <Kpi icon={ShieldX} tone={fx!.ineffective ? 'red' : d.controls.awaiting_verification ? 'amber' : 'green'} label="Ineffective controls" value={fx!.ineffective} note={`${d.controls.awaiting_verification} to verify`} to="/risk/controls" />}
        <Kpi icon={HelpCircle} tone={r.unscored ? 'amber' : 'green'} label="Not scored" value={r.unscored} note={`${r.open - r.residual_assessed} no residual`} to={riskList()} />
        <Kpi icon={TrendingDown} tone="slate" label="Avg. risk reduction" value={r.reduction.pct == null ? '—' : `${r.reduction.pct}%`} note={r.reduction.risks ? `Across ${plural(r.reduction.risks, 'risk')}` : 'No residual yet'} />
      </KpiStrip>

      {/* Matrix, level split, alerts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Widget title={`${stageWord} risk heat map`} icon={Grid3x3} sub={d.heatmap ? (d.frameworks.length > 1 ? plural(d.heatmap.total, 'open risk') : d.heatmap.framework.name) : undefined}
          aside={<Segmented size="small" aria-label="Scoring stage" value={stage} onChange={(v) => setFilter('stage', v === 'initial' ? 'initial' : undefined)} options={[{ value: 'residual', label: 'Residual' }, { value: 'initial', label: 'Inherent' }]} />}>
          {d.frameworks.length > 1 && (
            <Select size="small" aria-label="Framework" className="w-full" value={d.heatmap?.framework.id ?? frameworkId} onChange={(v) => setFilter('framework', v)}
              options={d.frameworks.map((f) => ({ value: f.id, label: `${f.name} (${f.open_risks})` }))} />
          )}
          {!d.heatmap ? (
            <div className="flex h-[200px] items-center justify-center text-center text-sm text-gray-400">No active risk framework with two scoring factors</div>
          ) : d.heatmap.total === 0 ? (
            <div className="flex h-[200px] items-center justify-center text-center text-sm text-gray-400">No open risks in this framework</div>
          ) : (
            <>
              <HeatMap map={d.heatmap} stage={stage} cellLink={(levelCode) => riskList({ levelCode })} />
              {d.heatmap.unscored[stage] > 0 && (
                <p className="text-[11px] text-gray-500"><span className="font-semibold tabular-nums text-gray-700">{d.heatmap.unscored[stage]}</span> of {d.heatmap.total} not on the map: no {stage === 'residual' ? 'residual' : 'initial'} score yet.</p>
              )}
            </>
          )}
        </Widget>
        <Widget title={`Open risks by ${stage === 'residual' ? 'residual' : 'inherent'} level`} sub={d.frameworks.length > 1 ? 'All frameworks' : undefined} to={riskList()}>
          {levelParts.filter((p) => p.value > 0).length <= 6
            ? <Donut data={levelParts} unit="open risks" empty="No open risks" />
            : <Bars rows={levelParts.map((p) => [p.name, p.value] as const)} empty="No open risks" />}
        </Widget>
        <SnapshotChart rows={snap} />
      </div>

      {/* Movement */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Widget title="Risks opened and closed" sub={`Per month · ${r.new_in_period} opened, ${r.closed_in_period} closed`} className="xl:col-span-2" aside={<Legend swatch items={[['Opened', SERIES_2], ['Closed', SERIES_1]]} />}>
          <Chart empty={r.monthly.every((m) => !m.opened && !m.closed) && `No risks opened or closed ${inPeriod}`}>
            <BarChart data={r.monthly.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={grid} barCategoryGap="24%" barGap={2}>
              {gridLines}{xAxis}{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
              <Bar dataKey="opened" name="Opened" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="closed" name="Closed" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
        </Widget>
        <Widget title="Open risk ageing" sub="Days since identified" to={riskList()}>
          <Chart empty={r.ageing.every((a) => !a.count) && 'No open risks'}>
            <BarChart data={r.ageing.map((a) => ({ ...a, label: a.bucket.replace(' d', '').replace('-', '–') }))} margin={grid} barCategoryGap="30%">
              {gridLines}{xAll}{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} labelFormatter={(l) => `${l} days`} formatter={(v) => [v, 'Open risks']} />
              <Bar dataKey="count" fill={SERIES_1} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="count" position="top" style={topLabel} />
              </Bar>
            </BarChart>
          </Chart>
        </Widget>
      </div>

      {/* Level trend and review schedule */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Widget title="Risk level trend" sub="Residual and review scorings per month, by the level they gave" className="xl:col-span-2"
          aside={r.level_trend.series.length > 0 && <Legend swatch items={r.level_trend.series.map((s) => [s.level_label, s.color ?? NEUTRAL])} />}>
          <Chart empty={(!r.level_trend.snapshots || !trend.length) && `No residual scoring recorded ${inPeriod}`}>
            <BarChart data={trend} margin={grid} barCategoryGap="28%">
              {gridLines}{xAxis}{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
              {r.level_trend.series.map((s, i) => (
                <Bar key={s.level_code} dataKey={s.level_code} name={s.level_label} stackId="a" fill={s.color ?? NEUTRAL} stroke="#fff" strokeWidth={1} radius={i === r.level_trend.series.length - 1 ? [3, 3, 0, 0] : undefined} isAnimationActive={false} />
              ))}
            </BarChart>
          </Chart>
        </Widget>
        <Widget title="Risk reviews ahead" sub="Open risks by next review date, six months" to={riskList({ overdueReview: 'true' })}>
          <Chart empty={r.review_schedule.every((m) => !m.reviews) && 'No reviews overdue or due in the next six months'}>
            <BarChart data={r.review_schedule.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={grid} barCategoryGap="30%">
              {gridLines}<XAxis dataKey="label" tick={{ ...AXIS, fontSize: 10 }} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />{yCount}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Reviews']} />
              <Bar dataKey="reviews" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                {r.review_schedule.map((m) => <Cell key={m.month} fill={m.month === 'Overdue' ? BAD : SERIES_1} />)}
                <LabelList dataKey="reviews" position="top" style={topLabel} />
              </Bar>
            </BarChart>
          </Chart>
          <Legend swatch items={[['Scheduled', SERIES_1], ['Overdue', BAD]]} />
        </Widget>
      </div>

      {/* Where the risk sits */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Widget title="Risks by category" sub={population}
          aside={<label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-gray-600" title="Count closed risks in the category, department, register and treatment-effect breakdowns"><Switch size="small" checked={includeClosed} onChange={(v) => setFilter('closed', v ? '1' : undefined)} aria-label="Include closed risks in the breakdowns" /> Closed</label>}>
          <Bars rows={r.by_category.slice(0, 8).map((x) => [x.name, x.count] as const)} empty="No risks yet" />
        </Widget>
        <Widget title="Risks by department" sub={population} to={riskList()}>
          <Bars rows={r.by_department.slice(0, 8).map((x) => [x.name, x.count] as const)} empty="No risks yet" />
        </Widget>
        {d.registers ? (
          <Widget title="Risks by register" sub={population} to="/risk/registers">
            <Bars rows={d.registers.slice(0, 8).map((x) => [x.number ? `${x.number} · ${x.name}` : x.name, x.count] as const)} empty="No risks yet" />
          </Widget>
        ) : (
          <Widget title="Risks by status" sub="All risks" to={riskList()}>
            <Bars rows={r.by_status.map((x) => [pretty(x.key), x.count] as const)} empty="No risks yet" />
          </Widget>
        )}
      </div>

      {/* Top risks and control effectiveness */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Widget title="Top risks" sub="Open risks above the acceptable level, worst first" icon={Flame} to={riskList()} className={d.controls ? 'xl:col-span-2' : 'xl:col-span-3'}>
          {r.top.length === 0 ? (
            <div className="flex h-[200px] items-center justify-center text-sm text-gray-400">No open risk is above the acceptable level</div>
          ) : (
            <Chart>
              <BarChart data={[...r.top].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 7).map((x) => ({ name: x.risk_number, title: x.title, score: x.score ?? 0 }))} layout="vertical" margin={{ top: 0, right: 28, bottom: 0, left: 0 }} barCategoryGap="22%">
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" width={120} tick={AXIS} tickLine={false} axisLine={false} interval={0} />
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Score']} labelFormatter={(l, items) => `${l} · ${String((items?.[0]?.payload as { title?: string } | undefined)?.title ?? '')}`} />
                <Bar dataKey="score" fill={BAD} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                  <LabelList dataKey="score" position="right" style={{ fontSize: 11, fill: '#374151' }} />
                </Bar>
              </BarChart>
            </Chart>
          )}
        </Widget>
        {d.controls && (
          <Widget title="Control effectiveness" sub="Implemented and verified controls" to="/risk/controls">
            <Donut unit="controls" empty="No control has been implemented yet"
              data={[{ name: 'Effective', value: fx!.effective, color: GOOD }, { name: 'Ineffective', value: fx!.ineffective, color: BAD }, { name: 'Unverified', value: fx!.not_verified, color: NEUTRAL }]} />
          </Widget>
        )}
      </div>

      {/* Lifecycle, treatment and its effect */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {d.registers ? (
          <Widget title="Risks by status" sub="All risks" to={riskList()}>
            <Bars rows={r.by_status.map((x) => [pretty(x.key), x.count] as const)} empty="No risks yet" />
          </Widget>
        ) : d.controls ? (
          <Widget title="Controls by status" sub={plural(d.controls.total, 'control')} to="/risk/controls">
            <Bars rows={d.controls.by_status.map((x) => [pretty(x.key), x.count] as const)} empty="No controls yet" />
          </Widget>
        ) : null}
        <Widget title="Treatment strategy" sub="Open risks" to={riskList()}>
          <Donut unit="open risks" empty="No open risks" data={r.by_treatment.map((t) => ({ name: TREATMENT[t.key]?.[0] ?? pretty(t.key), value: t.count, color: TREATMENT[t.key]?.[1] ?? NEUTRAL }))} />
        </Widget>
        <Widget title="Treatment effect by category" sub={`Mean initial and residual score · ${population.toLowerCase()}`} aside={<Legend swatch items={[['Initial', SERIES_2], ['Residual', SERIES_1]]} />}>
          {effect.length === 0 ? (
            <div className="flex h-[200px] items-center justify-center px-4 text-center text-sm text-gray-400">No category has both an initial and a residual score yet</div>
          ) : (
            <Chart>
              <BarChart data={effect.slice(0, 8).map((c) => ({ name: c.category_name, initial: +c.avg_initial_score!.toFixed(1), residual: +c.avg_residual_score!.toFixed(1) }))} margin={CHART_MARGIN} barCategoryGap="24%" barGap={2}>
                <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                <XAxis dataKey="name" tick={{ ...AXIS, fontSize: 10 }} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} tickFormatter={(v: string) => (v.length > 8 ? `${v.slice(0, 7)}…` : v)} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} />
                <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
                <Bar dataKey="initial" name="Initial" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="residual" name="Residual" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </Chart>
          )}
        </Widget>
      </div>
    </div>
  );
}
