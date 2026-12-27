// Inspections board: a KPI strip, observations by classification and by area,
// commitments falling due against those completed, inspections by authority
// and by outcome, and the worklist of what is late or falls due soon.
//
// One request returns the whole board; every figure is the server's.
import { useSearchParams, Navigate, Link } from 'react-router-dom';
import { Segmented, Select, Empty, Button } from 'antd';
import { RefreshCw, Printer, CalendarClock, Radio, Inbox, AlertOctagon, FileWarning, ListChecks, Send, CheckCircle2, Landmark } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { SERIES_1, SERIES_2, VIOLET, GOOD, WARN, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, monthLabel, shortDate, Widget, Kpi, KpiStrip, Chart, Donut, Bars, Legend, type Action, BoardSkeleton } from '@/components/dashboard/kit';
import { ErrorState } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import { useSites } from '@/lib/api/sites';
import { useInspectionOverview } from './api';

const PERIODS = [{ value: 12, tag: '12 mo' }, { value: 24, tag: '24 mo' }, { value: 36, tag: '36 mo' }];
const CLASS_COLOR: Record<string, [string, string]> = { CRITICAL: ['Critical', BAD], MAJOR: ['Major', WARN], MINOR: ['Minor', SERIES_1], RECOMMENDATION: ['Recommendation', NEUTRAL] };

export default function InspectionDashboard() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useSearchParams();
  const months = PERIODS.some((p) => String(p.value) === params.get('months')) ? Number(params.get('months')) : 24;
  const siteId = params.get('site') ?? undefined;
  const canSeeAllSites = hasPermission('site.view_all');
  const { data: sites } = useSites({ pageSize: 200 });
  const { data: d, isLoading, isError, error, refetch, isFetching } = useInspectionOverview(months, siteId);
  const set = (key: string, value?: string) => setParams((p) => { const n = new URLSearchParams(p); if (value) n.set(key, value); else n.delete(key); return n; }, { replace: true });

  // The board has its own permission; someone who may only see the list goes there.
  if (!hasPermission('reg_inspection_analytics.read')) return <Navigate to="/inspections/list" replace />;
  if (isLoading) return <BoardSkeleton rows={2} />;
  if (isError || !d) return <ErrorState error={error} what="The inspections board" onRetry={() => refetch()} />;

  const k = d.kpis;
  const inPeriod = `in the last ${months} months`;
  const list = (q: Record<string, string> = {}) => `/inspections/list${Object.keys(q).length ? `?${new URLSearchParams(q)}` : ''}`;
  const tracker = (status?: string) => `/inspections/commitments${status ? `?status=${status}` : ''}`;
  const nothingYet = k.inspections_in_period === 0 && k.upcoming === 0 && k.commitments_open === 0 && d.by_status.every((s) => !s.count);

  const actions: Action[] = d.worklist.map((w, i) => ({
    id: w.id, queue: w.task, record: w.inspection_no, type: w.task, detail: [w.detail, w.owner_name ?? 'No owner'].join(' · '),
    status: w.status_name, when: shortDate(w.due_at), late: w.late, to: `/inspections/${w.inspection_id}${w.tab ? `?tab=${w.tab}` : ''}`, sort: i,
  }));

  return (
    <div className="space-y-4">
      <HeaderActions>
        {canSeeAllSites && (sites?.items?.length ?? 0) > 1 && (
          <Select size="small" allowClear placeholder="All sites" aria-label="Site" value={siteId} onChange={(v) => set('site', v)} style={{ width: 160 }} options={(sites?.items ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        )}
        <Segmented size="small" aria-label="Period" value={months} onChange={(v) => set('months', String(v) === '24' ? undefined : String(v))} options={PERIODS.map((p) => ({ value: p.value, label: p.tag }))} />
        <button type="button" onClick={() => window.print()} title="Print" aria-label="Print" className={ICON_BTN}><Printer size={14} /></button>
        <button type="button" onClick={() => refetch()} disabled={isFetching} title={`Refresh (figures as of ${new Date(d.generated_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`} aria-label="Refresh" className={ICON_BTN}><RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /></button>
      </HeaderActions>

      {nothingYet ? (
        <div className="rounded-lg border border-gray-200 bg-white py-14">
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No inspections have been recorded yet. The board fills in as inspections are planned and held.">
            {hasPermission('reg_inspection.create') && <Link to="/inspections/list?new=1"><Button type="primary">Record an inspection</Button></Link>}
          </Empty>
        </div>
      ) : (
        <>
          <KpiStrip>
            <Kpi icon={CalendarClock} tone="blue" label="Upcoming inspections" value={k.upcoming} note={k.next_inspection ? `Next: ${shortDate(k.next_inspection.planned_start)}, ${k.next_inspection.authority_label}` : 'None planned'} to={list({ status: 'UPCOMING' })} />
            <Kpi icon={Radio} tone={k.in_progress ? 'amber' : 'slate'} label="In progress now" value={k.in_progress} note="Inspectors on site" to={list({ status: 'IN_PROGRESS' })} />
            <Kpi icon={Inbox} tone={k.requests_over_target ? 'red' : k.open_requests ? 'amber' : 'green'} label="Open requests" value={k.open_requests} note={`${k.requests_over_target} past the target time`} to={list({ status: 'IN_PROGRESS' })} />
            <Kpi icon={Send} tone={k.responses_overdue ? 'red' : k.responses_due ? 'amber' : 'green'} label="Responses due" value={k.responses_due} note={`${k.responses_overdue} past the due date`} to={list({ status: k.responses_overdue ? 'RESPONSE_OVERDUE' : 'RESPONSE_DUE' })} />
            <Kpi icon={AlertOctagon} tone={k.critical_in_period ? 'red' : 'green'} label="Critical observations" value={k.critical_in_period} note={`${k.major_in_period} major, ${inPeriod}`} />
            <Kpi icon={FileWarning} tone="slate" label="Observations" value={k.observations_in_period} note={`Across ${k.inspections_in_period} ${k.inspections_in_period === 1 ? 'inspection' : 'inspections'}`} />
            <Kpi icon={ListChecks} tone="blue" label="Open commitments" value={k.commitments_open} note="Promised to an authority" to={tracker()} />
            <Kpi icon={AlertOctagon} tone={k.commitments_overdue ? 'red' : 'green'} label="Commitments overdue" value={k.commitments_overdue} note="Past the promised date" to={tracker('OVERDUE')} />
          </KpiStrip>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Widget title="Commitments due and completed" sub="Per month, six months back to five ahead" className="xl:col-span-2" to={tracker()} aside={<Legend swatch items={[['Falling due', SERIES_2], ['Completed', SERIES_1]]} />}>
              <Chart empty={d.commitments_by_month.every((m) => !m.due && !m.closed) && 'No commitments fall due or were completed in these months'}>
                <BarChart data={d.commitments_by_month.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={CHART_MARGIN} barCategoryGap="24%" barGap={2}>
                  <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={18} />
                  <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
                  <Bar dataKey="due" name="Falling due" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="closed" name="Completed" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
            </Widget>
            <Widget title="Observations by classification" sub={`Inspections ${inPeriod}`}>
              <Donut unit="observations" empty={`No observations ${inPeriod}`} data={d.observations_by_classification.map((s) => ({ name: CLASS_COLOR[s.name]?.[0] ?? s.name, value: s.count, color: CLASS_COLOR[s.name]?.[1] ?? NEUTRAL }))} />
            </Widget>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Widget title="Observations by area" sub={`Area or system, ${inPeriod}`}>
              <Bars empty="No observations in the period" rows={d.observations_by_area.map((c) => [c.name === 'Not set' ? 'Area not given' : c.name, c.count] as const)} />
            </Widget>
            <Widget title="Inspections by authority" sub={`Planned or held ${inPeriod}`} icon={Landmark} to={list({ status: 'ALL' })}>
              <Bars empty="No inspections in the period" rows={d.inspections_by_authority.map((c) => [c.name, c.count] as const)} />
            </Widget>
            <Widget title="Inspections by outcome" sub={`As classified by the authority, ${inPeriod}`}>
              <Donut unit="inspections" empty="No inspections in the period" data={d.inspections_by_outcome.map((o, i) => ({ name: o.name, value: o.count, color: o.name === 'No outcome yet' ? NEUTRAL : o.adverse ? BAD : [GOOD, SERIES_1, VIOLET, SERIES_2][i % 4]! }))} />
            </Widget>
          </div>
        </>
      )}
    </div>
  );
}
