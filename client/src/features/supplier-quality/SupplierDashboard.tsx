// Supplier qualification board: KPI strip, status and risk split, corrective
// actions by month, score spread, alerts, then one worklist of what is late or
// waiting. One request returns the whole board; every figure is the server's.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Segmented, Select } from 'antd';
import { BadgeCheck, CalendarClock, CircleSlash, FileWarning, RefreshCw, Settings2, ShieldQuestion, TriangleAlert, Wrench } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from 'recharts';
import { HeaderActions } from '@/components/layout/ModuleHeader';
import { AXIS, CHART_MARGIN, GRID_STROKE, ICON_BTN, NEUTRAL, SERIES_1, SERIES_2, TIP, VIOLET, Chart, Kpi, KpiStrip, Legend, Widget, monthLabel, plural, type Action, type Alert, type Severity, type Snap, SnapshotChart, BoardSkeleton } from '@/components/dashboard/kit';
import { useHasPermission } from '@/stores/authStore';
import { useDashboard, useOptions, type Dashboard } from './api';
import { ASL_STATUS, CERT_TYPE, LoadError, QUAL_TYPE, RISK_CLASS, SCAR_STATUS, dueWords } from './components/shared';
import SettingsModal from './components/SettingsModal';

const PERIODS = [{ value: 6, label: '6 mo' }, { value: 12, label: '12 mo' }, { value: 24, label: '24 mo' }];
const RISK_SERIES: [keyof typeof RISK_CLASS, string][] = [['CRITICAL', SERIES_2], ['MAJOR', SERIES_1], ['MINOR', VIOLET], ['NONE', NEUTRAL]];
const supplierTo = (id: string, tab?: string) => `/supplier-quality/suppliers/${id}${tab ? `?tab=${tab}` : ''}`;

function alerts(d: Dashboard): Alert[] {
  const out: Alert[] = [];
  const add = (severity: Severity, n: number, text: (n: number) => string, to: string) => { if (n > 0) out.push({ severity, text: text(n), to }); };
  add('critical', d.certificates.expired, (n) => `${plural(n, 'supplier certificate')} expired`, '/supplier-quality/suppliers?attention=1');
  add('critical', d.requalification.overdue, (n) => `${plural(n, 'listing')} past the requalification date`, '/supplier-quality/asl?due=1');
  add('critical', d.scars.overdue, (n) => `${plural(n, 'corrective action request')} past the due date`, '/supplier-quality/scars?status=OVERDUE');
  add('critical', d.listings.suspended, (n) => `${plural(n, 'listing')} suspended`, '/supplier-quality/asl?status=SUSPENDED');
  add('warning', d.certificates.expiring, (n) => `${plural(n, 'supplier certificate')} expiring within ${Math.max(...d.certificates.notice_days)} days`, '/supplier-quality/suppliers?attention=1');
  add('warning', d.requalification.due, (n) => `${plural(n, 'listing')} due for requalification within 90 days`, '/supplier-quality/asl?due=1');
  add('warning', d.scars.awaiting_review, (n) => `${plural(n, 'supplier response')} waiting for review`, '/supplier-quality/scars?status=RESPONSE_RECEIVED');
  add('warning', d.agreements.review_overdue, (n) => `${plural(n, 'quality agreement')} past the review date`, '/supplier-quality/suppliers');
  add('warning', d.suppliers.no_risk_class, (n) => `${plural(n, 'supplier')} without a risk class`, '/supplier-quality/suppliers?risk=NONE');
  add('warning', d.listings.pending, (n) => `${plural(n, 'listing')} pending approval`, '/supplier-quality/asl?status=PENDING');
  return out;
}

function worklist(d: Dashboard): Action[] {
  return [
    ...d.scars.open_list.map((s): Action => ({ id: `s${s.id}`, queue: 'Corrective actions', record: s.scar_no, type: 'Corrective action', detail: `${s.supplier_name} · ${s.title}`, status: SCAR_STATUS[s.status] ?? s.status, when: dueWords(s.days_left), late: s.days_left < 0, to: `/supplier-quality/scars/${s.id}`, sort: +new Date(s.due_date) })),
    ...d.requalification.list.map((r): Action => ({ id: `r${r.id}`, queue: 'Requalification', record: r.supplier_name, type: 'Requalification', detail: r.material, status: ASL_STATUS[r.status] ?? r.status, when: dueWords(r.days_left), late: r.days_left < 0, to: supplierTo(r.supplier_id, 'qualification'), sort: +new Date(r.due_at) })),
    ...d.certificates.list.map((c): Action => ({ id: `c${c.id}`, queue: 'Certificates', record: c.supplier_name, type: 'Certificate', detail: `${CERT_TYPE[c.cert_type] ?? c.cert_type}${c.certificate_no ? ` ${c.certificate_no}` : ''}`, status: c.state === 'EXPIRED' ? 'Expired' : 'Expiring', when: dueWords(c.days_left), late: c.days_left < 0, to: supplierTo(c.supplier_id, 'certificates'), sort: +new Date(c.expiry_date) })),
    ...d.agreements.list.map((a): Action => ({ id: `a${a.id}`, queue: 'Agreements', record: a.supplier_name, type: 'Agreement review', detail: `${a.title} v${a.version}`, status: 'Effective', when: dueWords(a.days_left), late: a.days_left < 0, to: supplierTo(a.supplier_id, 'certificates'), sort: +new Date(a.review_due_date) })),
    ...d.qualifications.list.map((q): Action => ({ id: `q${q.id}`, queue: 'Qualifications', record: q.qual_no, type: QUAL_TYPE[q.type] ?? q.type, detail: q.supplier_name, status: `${q.steps_done} of ${q.steps_required} steps done`, when: q.steps_overdue ? `${plural(q.steps_overdue, 'step')} late` : 'In progress', late: q.steps_overdue > 0, to: supplierTo(q.supplier_id, 'qualification'), sort: +new Date(q.started_at) })),
  ];
}

const SHORT_STATUS: Record<string, string> = { Conditional: 'Condit.', Suspended: 'Susp.', Disqualified: 'Disqual.', 'Not listed': 'Unlisted' };

export default function SupplierDashboard() {
  const [params, setParams] = useSearchParams();
  const months = PERIODS.some((p) => String(p.value) === params.get('months')) ? Number(params.get('months')) : 12;
  const siteId = params.get('site') ?? undefined;
  const set = (k: string, v?: string) => { const next = new URLSearchParams(params); if (v) next.set(k, v); else next.delete(k); setParams(next, { replace: true }); };
  const canConfig = useHasPermission('supplier_quality.config');
  const [settings, setSettings] = useState(false);
  const { data: d, isLoading, error, refetch, isFetching } = useDashboard({ months, site_id: siteId });
  const { data: opts } = useOptions(!error);

  if (isLoading) return <BoardSkeleton rows={2} />;
  if (error || !d) return <LoadError error={error} onRetry={() => refetch()} what="The supplier overview" />;

  const l = d.listings;
  const matrix = d.suppliers.by_status_and_risk.map((m) => ({ ...m, label: ASL_STATUS[m.status] ?? m.status }));
  const snap: Snap[] = [
    { label: 'Suppliers on record', value: `${d.suppliers.total} (${d.suppliers.active} active)`, state: 'info', to: '/supplier-quality/suppliers' },
    { label: 'Suppliers without a risk class', value: d.suppliers.no_risk_class, state: d.suppliers.no_risk_class ? 'warn' : 'ok', to: '/supplier-quality/suppliers?risk=NONE' },
    { label: 'Listings pending approval', value: l.pending, state: l.pending ? 'warn' : 'ok', to: '/supplier-quality/asl?status=PENDING' },
    { label: 'Listings disqualified', value: l.disqualified, state: 'info', to: '/supplier-quality/asl?status=DISQUALIFIED' },
    { label: 'Qualifications in progress', value: d.qualifications.in_progress, state: 'info' },
    { label: 'Responses waiting for review', value: d.scars.awaiting_review, state: d.scars.awaiting_review ? 'warn' : 'ok', to: '/supplier-quality/scars?status=RESPONSE_RECEIVED' },
    { label: 'Actions being verified', value: d.scars.awaiting_verification, state: 'info', to: '/supplier-quality/scars?status=VERIFICATION' },
    { label: 'Quality agreements past review', value: d.agreements.review_overdue, state: d.agreements.review_overdue ? 'warn' : 'ok' },
    { label: 'Average supplier score', value: d.scores.average === null ? 'No scorecards yet' : `${d.scores.average} across ${plural(d.scores.scored, 'supplier')}`, state: 'info' },
    ...d.scores.lowest.filter((s) => s.score < 75).map((s): Snap => ({ label: `Low score: ${s.supplier_name}`, value: `${s.score} (${s.period_label})`, state: s.score < 60 ? 'bad' : 'warn', to: supplierTo(s.supplier_id, 'scorecard') })),
  ];
  const grid = <CartesianGrid stroke={GRID_STROKE} vertical={false} />;
  const y = <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />;
  const x = (interval: 0 | 'preserveStartEnd') => <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={interval} minTickGap={12} />;
  const rows = worklist(d);

  return (
    <div className="space-y-4">
      <HeaderActions>
        {(opts?.sites.length ?? 0) > 1 && (
          <Select size="small" aria-label="Receiving site" allowClear showSearch optionFilterProp="label" placeholder="All sites" style={{ width: 130 }} popupMatchSelectWidth={240} value={siteId}
            onChange={(v) => set('site', v)} options={opts!.sites.map((s) => ({ value: s.id, label: s.name }))} />
        )}
        <Segmented size="small" aria-label="Period of the monthly chart" value={months} onChange={(v) => set('months', v === 12 ? undefined : String(v))} options={PERIODS} />
        {canConfig && <button type="button" className={ICON_BTN} title="Settings: requalification periods, score weights, notice days" aria-label="Settings" onClick={() => setSettings(true)}><Settings2 size={14} /></button>}
        <button type="button" className={ICON_BTN} onClick={() => refetch()} disabled={isFetching} title="Refresh" aria-label="Refresh"><RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /></button>
      </HeaderActions>

      <KpiStrip>
        <Kpi icon={BadgeCheck} tone="green" label="Approved listings" value={l.approved} note={`of ${l.total} on the list`} to="/supplier-quality/asl?status=APPROVED" />
        <Kpi icon={ShieldQuestion} tone={l.conditional ? 'amber' : 'slate'} label="Conditional listings" value={l.conditional} note="Approved with conditions" to="/supplier-quality/asl?status=CONDITIONAL" />
        <Kpi icon={CircleSlash} tone={l.suspended ? 'red' : 'green'} label="Suspended listings" value={l.suspended} note={`${l.disqualified} disqualified`} to="/supplier-quality/asl?status=SUSPENDED" />
        <Kpi icon={FileWarning} tone={d.certificates.expired ? 'red' : d.certificates.expiring ? 'amber' : 'green'} label="Certificates expiring" value={d.certificates.expiring} note={`${d.certificates.expired} already expired`} to="/supplier-quality/suppliers?attention=1" />
        <Kpi icon={CalendarClock} tone={d.requalification.overdue ? 'red' : d.requalification.due ? 'amber' : 'green'} label="Requalifications due" value={d.requalification.due + d.requalification.overdue} note={`${d.requalification.overdue} overdue`} to="/supplier-quality/asl?due=1" />
        <Kpi icon={Wrench} tone={d.scars.overdue ? 'red' : d.scars.open ? 'amber' : 'green'} label="Open corrective actions" value={d.scars.open} note={`${d.scars.overdue} overdue`} to="/supplier-quality/scars?status=ALL_OPEN" />
        <Kpi icon={TriangleAlert} tone={d.suppliers.no_risk_class ? 'amber' : 'green'} label="No risk class" value={d.suppliers.no_risk_class} note={`of ${plural(d.suppliers.total, 'supplier')}`} to="/supplier-quality/suppliers?risk=NONE" />
      </KpiStrip>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Widget title="Suppliers by status and risk class" sub="Best status each supplier holds" to="/supplier-quality/suppliers" scopeNote={siteId ? undefined : 'All sites'}>
          <Chart empty={d.suppliers.total === 0 && 'No suppliers yet'}>
            <BarChart data={matrix} margin={CHART_MARGIN} barCategoryGap="28%">
              {/* Six status names do not fit side by side in a narrow widget: short labels, full name in the tooltip. */}
              {grid}<XAxis dataKey="label" tick={{ ...AXIS, fontSize: 10 }} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval={0} tickFormatter={(v: string) => SHORT_STATUS[v] ?? v} />{y}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
              {RISK_SERIES.map(([k, color], i) => <Bar key={k} dataKey={k} name={RISK_CLASS[k]} stackId="risk" fill={color} stroke="#fff" strokeWidth={1} radius={i === RISK_SERIES.length - 1 ? [3, 3, 0, 0] : undefined} isAnimationActive={false} />)}
            </BarChart>
          </Chart>
          <Legend swatch items={RISK_SERIES.map(([k, color]) => [RISK_CLASS[k]!, color])} />
        </Widget>
        <Widget title="Corrective action requests by month" sub={`Last ${months} months`} to="/supplier-quality/scars">
          <Chart empty={d.scars.by_month.every((m) => !m.raised && !m.closed) && 'No corrective action requests in this period'}>
            <BarChart data={d.scars.by_month.map((m) => ({ ...m, label: monthLabel(m.month) }))} margin={CHART_MARGIN} barCategoryGap="24%" barGap={2}>
              {grid}{x('preserveStartEnd')}{y}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} />
              <Bar dataKey="raised" name="Raised" fill={SERIES_2} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="closed" name="Closed" fill={SERIES_1} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </Chart>
          <Legend swatch items={[['Raised', SERIES_2], ['Closed', SERIES_1]]} />
        </Widget>
        <Widget title="Supplier score distribution" sub={d.scores.scored ? `Latest scorecard of ${plural(d.scores.scored, 'supplier')}` : 'Latest scorecard of each supplier'} scopeNote="All sites">
          <Chart empty={d.scores.scored === 0 && 'No scorecards recorded yet'}>
            <BarChart data={d.scores.distribution.map((b) => ({ ...b, label: b.band }))} margin={CHART_MARGIN} barCategoryGap="30%">
              {grid}{x(0)}{y}
              <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Suppliers']} />
              <Bar dataKey="count" fill={SERIES_1} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="count" position="top" style={{ fontSize: 11, fill: '#374151' }} />
              </Bar>
            </BarChart>
          </Chart>
        </Widget>
      </div>

      <SnapshotChart rows={snap} title="At a glance" />

      {settings && <SettingsModal onClose={() => setSettings(false)} />}
    </div>
  );
}
