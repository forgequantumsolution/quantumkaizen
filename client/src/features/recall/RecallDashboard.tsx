// Recall board: real recalls only in the KPI strip and charts; mock recalls
// (exercises) have their own clearly labelled block with the time to trace.
import { useSearchParams, Navigate, Link } from 'react-router-dom';
import { Segmented, Select, Empty, Button } from 'antd';
import { RefreshCw, Printer, PackageX, AlertOctagon, BellRing, Landmark, Scale, CheckCircle2, Timer, FlaskConical } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, LabelList, Cell } from 'recharts';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { SERIES_1, VIOLET, GOOD, WARN, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, monthLabel, shortDate, Widget, Kpi, KpiStrip, Chart, Donut, Bars, Legend, type Action, BoardSkeleton } from '@/components/dashboard/kit';
import { ErrorState, fmtDate } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import { useSites } from '@/lib/api/sites';
import { MockTag } from './components/MockBanner';
import { CLASS_LABEL, STATUS, TRIGGER_LABEL, fmtHours, useRecallOverview, type RecallStatus } from './api';

const PERIODS = [{ value: 12, tag: '12 mo' }, { value: 24, tag: '24 mo' }, { value: 36, tag: '36 mo' }];
const CLASS_COLOR: Record<string, string> = { I: BAD, II: WARN, III: GOOD, NOT_SET: NEUTRAL };
/** Accounted-for share as a state: the colour always travels with the printed percentage. */
const pctColor = (p: number) => (p >= 95 ? GOOD : p >= 70 ? WARN : BAD);

export default function RecallDashboard() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useSearchParams();
  const months = PERIODS.some((p) => String(p.value) === params.get('months')) ? Number(params.get('months')) : 12;
  const siteId = params.get('site') ?? undefined;
  const canSeeAllSites = hasPermission('site.view_all');
  const { data: sites } = useSites({ pageSize: 200 });
  const { data: d, isLoading, isError, error, refetch, isFetching } = useRecallOverview(months, siteId);
  const set = (key: string, value?: string) => setParams((p) => { const n = new URLSearchParams(p); if (value) n.set(key, value); else n.delete(key); return n; }, { replace: true });

  if (!hasPermission('recall_analytics.read')) return <Navigate to="/recalls/list" replace />;
  if (isLoading) return <BoardSkeleton rows={2} />;
  if (isError || !d) return <ErrorState error={error} what="The recall board" onRetry={() => refetch()} />;

  const k = d.kpis;
  const inPeriod = `in the last ${months} months`;
  const nothingYet = k.open === 0 && k.started_in_period === 0 && k.closed_in_period === 0 && d.mock.run_in_period === 0 && d.mock.open === 0;
  const progress = d.open_recalls.filter((r) => r.accounted_pct !== null).map((r) => ({ label: r.recall_no, pct: r.accounted_pct as number }));

  const actions: Action[] = d.open_recalls.flatMap((r, i) => {
    const base = { record: r.recall_no, status: r.status_name, to: `/recalls/${r.id}`, sort: i };
    const out: Action[] = [];
    if (r.authorities_pending > 0) out.push({ ...base, id: `${r.id}:a`, queue: 'Authorities', type: 'Authority notification', detail: `${r.title} · ${r.authorities_pending} to submit`, when: r.authorities_overdue ? `${r.authorities_overdue} overdue` : 'Pending', late: r.authorities_overdue > 0 });
    if (r.status !== 'INITIATED' && r.consignees_not_notified > 0) out.push({ ...base, id: `${r.id}:n`, queue: 'Consignees', type: 'Notify consignees', detail: `${r.title} · ${r.consignees_not_notified} of ${r.consignees} not yet notified`, when: 'Pending', late: false });
    if (r.status !== 'INITIATED' && r.consignees_not_acknowledged > 0) out.push({ ...base, id: `${r.id}:k`, queue: 'Consignees', type: 'Chase acknowledgement', detail: `${r.title} · ${r.consignees_not_acknowledged} not acknowledged`, when: 'Pending', late: false });
    if (r.status === 'INITIATED') out.push({ ...base, id: `${r.id}:d`, queue: 'Decision', type: 'Recall decision', detail: `${r.title} · started ${fmtDate(r.initiated_at)}`, when: 'Awaiting signature', late: false });
    if (r.target_completion_at) out.push({ ...base, id: `${r.id}:t`, queue: 'Completion', type: 'Complete recall', detail: `${r.title} · ${r.coordinator_name ?? 'No coordinator'}`, when: shortDate(r.target_completion_at), late: new Date(r.target_completion_at).getTime() < Date.now() });
    return out;
  });

  return (
    <div className="space-y-4">
      <HeaderActions>
        {canSeeAllSites && (sites?.items?.length ?? 0) > 1 && (
          <Select size="small" allowClear placeholder="All sites" aria-label="Site" value={siteId} onChange={(v) => set('site', v)} style={{ width: 160 }} options={(sites?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        )}
        <Segmented size="small" aria-label="Period" value={months} onChange={(v) => set('months', String(v) === '12' ? undefined : String(v))} options={PERIODS.map((p) => ({ value: p.value, label: p.tag }))} />
        <button type="button" onClick={() => window.print()} title="Print" aria-label="Print" className={ICON_BTN}><Printer size={14} /></button>
        <button type="button" onClick={() => refetch()} disabled={isFetching} title={`Refresh (figures as of ${new Date(d.generated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`} aria-label="Refresh" className={ICON_BTN}><RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /></button>
      </HeaderActions>

      {nothingYet ? (
        <div className="rounded-lg border border-gray-200 bg-white py-14">
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No recall or mock recall has been recorded. Run a mock recall to test that a batch can be traced to every consignee.">
            {hasPermission('recall.create') && <Link to="/recalls/list?new=mock"><Button type="primary">Start a mock recall</Button></Link>}
          </Empty>
        </div>
      ) : (
        <>
          <KpiStrip>
            <Kpi icon={PackageX} tone={k.open ? 'amber' : 'green'} label="Open recalls" value={k.open} note={`${k.started_in_period} started ${inPeriod}`} to="/recalls/list?status=OPEN" />
            <Kpi icon={AlertOctagon} tone={k.class_i_open ? 'red' : 'green'} label="Class I, open" value={k.class_i_open} note="Serious harm is probable" to="/recalls/list?status=OPEN&class=I" />
            <Kpi icon={BellRing} tone={k.consignees_not_notified ? 'red' : 'green'} label="Consignees not notified" value={k.consignees_not_notified} note="Across open recalls" to="/recalls/list?status=NOTIFYING" />
            <Kpi icon={Landmark} tone={k.authority_notifications_overdue ? 'red' : 'green'} label="Authority notices overdue" value={k.authority_notifications_overdue} note="Past the deadline" to="/recalls/list?status=OPEN" />
            <Kpi icon={Scale} tone="slate" label="Average accounted for" value={k.avg_accounted_pct === null ? '—' : `${k.avg_accounted_pct}%`} note="Returned or destroyed, open recalls" />
            <Kpi icon={CheckCircle2} tone="slate" label="Recalls closed" value={k.closed_in_period} note={inPeriod} to="/recalls/list?status=CLOSED" />
            <Kpi icon={Timer} tone="slate" label="Average days to close" value={k.avg_days_to_close ?? '—'} note={k.closed_in_period ? `Across ${k.closed_in_period} closed` : 'None closed yet'} />
            <Kpi icon={FlaskConical} tone={d.mock.run_in_period ? 'blue' : 'amber'} label="Mock recalls run" value={d.mock.run_in_period} note={d.mock.last_started_at ? `Last on ${fmtDate(d.mock.last_started_at)}` : 'None on record'} to="/recalls/list?kind=mock&status=ALL" />
          </KpiStrip>
          <p className="-mt-2 text-[11px] text-gray-500">Mock recalls are exercises. They are counted only in the last tile and in the mock recall panel below, never in the recall figures.</p>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Widget title="Recalls and mock recalls started" sub={`Per month, ${inPeriod}`} className="xl:col-span-2" aside={<Legend swatch items={[['Recalls', SERIES_1], ['Mock recalls', VIOLET]]} />}>
              <Chart empty={d.by_month.every((m) => !m.recalls && !m.mock_recalls) && `Nothing started ${inPeriod}`}>
                <BarChart data={d.by_month.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={CHART_MARGIN} barCategoryGap="24%" barGap={2}>
                  <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={18} />
                  <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
                  <Bar dataKey="recalls" name="Recalls" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="mock_recalls" name="Mock recalls" fill={VIOLET} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
            </Widget>
            <Widget title="Recalls by class" sub={`Started ${inPeriod} · mock recalls left out`}>
              <Donut unit="recalls" empty={`No recall started ${inPeriod}`} data={d.by_class.map((c) => ({ name: CLASS_LABEL[c.name] ?? c.name, value: c.count, color: CLASS_COLOR[c.name] ?? NEUTRAL }))} />
            </Widget>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Widget title="Quantity accounted for" sub="Open recalls · returned or destroyed, as a share of the quantity distributed" aside={<Legend swatch items={[['95% or more', GOOD], ['70% to 94%', WARN], ['Below 70%', BAD]]} />}>
              <Chart empty={progress.length === 0 && (k.open ? 'No quantities to reconcile yet' : 'No open recall')}>
                <BarChart data={progress} margin={CHART_MARGIN} barCategoryGap="30%">
                  <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} />
                  <YAxis domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}%`} />
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [`${v}%`, 'Accounted for']} />
                  <Bar dataKey="pct" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    {progress.map((p) => <Cell key={p.label} fill={pctColor(p.pct)} />)}
                    <LabelList dataKey="pct" position="top" formatter={(v: number) => `${v}%`} style={{ fontSize: 11, fill: '#374151' }} />
                  </Bar>
                </BarChart>
              </Chart>
            </Widget>
            <Widget title="Recalls by status" sub="All recalls on record · mock recalls left out">
              <Bars empty="No recalls on record" rows={d.by_status.map((s) => [STATUS[s.name as RecallStatus]?.label ?? s.name, s.count] as const)} />
            </Widget>
            <Widget title="What triggered the recalls" sub={`Started ${inPeriod} · mock recalls left out`}>
              <Bars empty={`No recall started ${inPeriod}`} rows={d.by_trigger.map((t) => [TRIGGER_LABEL[t.name] ?? t.name, t.count] as const)} />
            </Widget>
          </div>

          <Widget title="Mock recalls: time to trace" icon={FlaskConical} sub={`Hours per exercise · average ${fmtHours(d.mock.avg_trace_hours)} · not counted as recalls`} to="/recalls/list?kind=mock&status=ALL">
            <Bars empty={`No mock recall ${inPeriod}`} rows={d.mock_recalls.filter((m) => m.time_to_trace_hours != null).map((m) => [m.recall_no, Math.round(m.time_to_trace_hours! * 10) / 10] as const)} />
          </Widget>
        </>
      )}
    </div>
  );
}
