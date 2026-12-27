// Complaints board: a KPI strip, what came in and what was closed, the split by
// severity and category, the products and markets complained about most, and
// the worklist of what is late or falls due in the next two weeks.
//
// One request returns the whole board; every figure is the server's.
import { useSearchParams, Navigate, Link } from 'react-router-dom';
import { Segmented, Select, Empty, Button } from 'antd';
import { RefreshCw, Printer, Inbox, AlertOctagon, MailWarning, Microscope, Landmark, Repeat, CheckCircle2, Timer } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { SERIES_1, SERIES_2, GOOD, WARN, BAD, NEUTRAL, AXIS, TIP, CHART_MARGIN, GRID_STROKE, ICON_BTN, monthLabel, shortDate, Widget, Kpi, KpiStrip, Chart, Donut, Bars, Legend, type Action, BoardSkeleton } from '@/components/dashboard/kit';
import { ErrorState } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import { useSites } from '@/lib/api/sites';
import { CATEGORY_LABEL, useComplaintOverview } from './api';

const PERIODS = [{ value: 6, tag: '6 mo' }, { value: 12, tag: '12 mo' }, { value: 24, tag: '24 mo' }];
const SEVERITY_COLOR: Record<string, [string, string]> = { CRITICAL: ['Critical', BAD], MAJOR: ['Major', WARN], MINOR: ['Minor', GOOD], NOT_SET: ['Not classified', NEUTRAL] };

export default function ComplaintDashboard() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useSearchParams();
  const months = PERIODS.some((p) => String(p.value) === params.get('months')) ? Number(params.get('months')) : 12;
  const siteId = params.get('site') ?? undefined;
  const canSeeAllSites = hasPermission('site.view_all');
  const { data: sites } = useSites({ pageSize: 200 });
  const { data: d, isLoading, isError, error, refetch, isFetching } = useComplaintOverview(months, siteId);
  const set = (key: string, value?: string) => setParams((p) => { const n = new URLSearchParams(p); if (value) n.set(key, value); else n.delete(key); return n; }, { replace: true });

  // The board has its own permission; someone who may only see the list goes there.
  if (!hasPermission('complaint_analytics.read')) return <Navigate to="/complaints/list" replace />;
  if (isLoading) return <BoardSkeleton rows={2} />;
  if (isError || !d) return <ErrorState error={error} what="The complaints board" onRetry={() => refetch()} />;

  const k = d.kpis;
  const inPeriod = `in the last ${months} months`;
  const list = (q: Record<string, string> = {}) => `/complaints/list${Object.keys(q).length ? `?${new URLSearchParams(q)}` : ''}`;
  const nothingYet = k.open === 0 && k.received_in_period === 0 && k.closed_in_period === 0;

  const actions: Action[] = d.worklist.map((w, i) => ({
    id: `${w.id}:${w.task}`, queue: w.task, record: w.complaint_no, type: w.task,
    detail: [w.product_name, w.batch_no && `Batch ${w.batch_no}`, w.owner_name ?? 'No owner'].filter(Boolean).join(' · '),
    status: w.status_name, when: shortDate(w.due_at), late: w.late, to: `/complaints/${w.id}`, sort: i,
  }));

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
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No complaints have been recorded yet. The board fills in as complaints are received.">
            {hasPermission('complaint.create') && <Link to="/complaints/list?new=1"><Button type="primary">Record a complaint</Button></Link>}
          </Empty>
        </div>
      ) : (
        <>
          <KpiStrip>
            <Kpi icon={Inbox} tone="blue" label="Open complaints" value={k.open} note={`${k.received_in_period} received ${inPeriod}`} to={list({ status: 'OPEN' })} />
            <Kpi icon={AlertOctagon} tone={k.critical_open ? 'red' : 'green'} label="Critical, open" value={k.critical_open} note="Severity critical" to={list({ status: 'OPEN', severity: 'CRITICAL' })} />
            <Kpi icon={MailWarning} tone={k.overdue_acknowledgement ? 'red' : 'green'} label="Acknowledgement late" value={k.overdue_acknowledgement} note="Past the acknowledgement date" to={list({ status: 'OVERDUE' })} />
            <Kpi icon={Microscope} tone={k.overdue_investigation ? 'red' : 'green'} label="Investigation late" value={k.overdue_investigation} note="Past the investigation date" to={list({ status: 'OVERDUE' })} />
            <Kpi icon={Landmark} tone={k.reports_overdue ? 'red' : k.reports_pending ? 'amber' : 'green'} label="Authority reports pending" value={k.reports_pending} note={`${k.reports_overdue} past the deadline`} to={list({ status: 'OPEN', reportable: 'true' })} />
            <Kpi icon={Repeat} tone={k.repeats_in_period ? 'amber' : 'green'} label="Repeat complaints" value={k.repeats_in_period} note={`Same batch or defect, ${inPeriod}`} to={list({ repeat: 'true' })} />
            <Kpi icon={CheckCircle2} tone="slate" label="Closed" value={k.closed_in_period} note={k.justified_pct === null ? 'No justified decision yet' : `${k.justified_pct}% found justified`} to={list({ status: 'CLOSED' })} />
            <Kpi icon={Timer} tone="slate" label="Average days to close" value={k.avg_days_to_close ?? '—'} note={k.closed_in_period ? `Across ${k.closed_in_period} closed` : 'None closed yet'} />
          </KpiStrip>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Widget title="Complaints received and closed" sub={`Per month · ${k.received_in_period} received, ${k.closed_in_period} closed`} className="xl:col-span-2" aside={<Legend swatch items={[['Received', SERIES_2], ['Closed', SERIES_1]]} />}>
              <Chart empty={d.by_month.every((m) => !m.received && !m.closed) && `No complaints received or closed ${inPeriod}`}>
                <BarChart data={d.by_month.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={CHART_MARGIN} barCategoryGap="24%" barGap={2}>
                  <CartesianGrid stroke={GRID_STROKE} vertical={false} />
                  <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" minTickGap={18} />
                  <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
                  <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
                  <Bar dataKey="received" name="Received" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="closed" name="Closed" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </Chart>
            </Widget>
            <Widget title="By severity" sub={`Received ${inPeriod}`} to={list()}>
              <Donut unit="complaints" empty={`No complaints received ${inPeriod}`} data={d.by_severity.map((s) => ({ name: SEVERITY_COLOR[s.name]?.[0] ?? s.name, value: s.count, color: SEVERITY_COLOR[s.name]?.[1] ?? NEUTRAL }))} />
            </Widget>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <Widget title="By defect category" sub={`Received ${inPeriod}`}>
              <Bars empty="No complaints in the period" rows={d.by_category.map((c) => [c.name === 'Not set' ? 'Not classified' : CATEGORY_LABEL[c.name] ?? c.name, c.count] as const)} />
            </Widget>
            <Widget title="By product" sub={`Most complained about, ${inPeriod}`}>
              <Bars empty="No complaints in the period" rows={d.by_product.map((c) => [c.name, c.count] as const)} />
            </Widget>
            <Widget title="By market" sub={`Country of the complaint, ${inPeriod}`}>
              <Bars empty="No complaints in the period" rows={d.by_market.map((c) => [c.name === 'Not set' ? 'Country not given' : c.name, c.count] as const)} />
            </Widget>
          </div>
        </>
      )}
    </div>
  );
}
