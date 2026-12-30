import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { App, Button, DatePicker, Input, InputNumber, Select, Tabs, Tooltip } from 'antd';
import { Activity, Droplets, FlaskRound, MapPin, Plus, Wind } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import PageContainer from '@/components/layout/PageContainer';
import SignDialog, { MIN_REASON_LENGTH, type SignValues } from '../resources/SignDialog';
import { EMPTY, F, Pill, extractErr, extractErrCode } from '../resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate, formatDateTime } from '@/lib/utils';
import { useBatches } from '@/lib/api/batches';
import {
  SESSION_LABELS, limitsFor, parameterMeta,
  useCloseMonitoringExcursion, useMonitoringCatalog, useMonitoringPoints, useMonitoringResults, useMonitoringSummary, useRecordMonitoringResult,
  type LimitSet, type MonSession, type MonStatus, type MonitoringCatalog, type MonitoringPoint, type MonitoringResult, type PointKind,
} from '@/lib/api/monitoring';
import PointsTab from './PointsTab';
import MediaFillsTab from './MediaFillsTab';
import ListTable from '@/components/shared/ListTable';
import PageToolbar from '@/components/layout/PageToolbar';
import { usePageFilter } from '@/store/usePageFilter';
import { HeaderActions } from '@/components/layout/ModuleHeader';

const { RangePicker } = DatePicker;
const DAY_MS = 86_400_000;

export const MON_STATUS: Record<MonStatus, { label: string; tone: 'green' | 'amber' | 'red' }> = {
  WITHIN: { label: 'Within limits', tone: 'green' },
  ALERT: { label: 'Alert', tone: 'amber' },
  ACTION: { label: 'Action', tone: 'red' },
};

/** "Alert ≥ 3 · Action ≥ 5" for rooms; "Alert > 350 · Limit 500" for water; pH shows its range. */
export const limitText = (kind: PointKind, l: LimitSet | null | undefined, unit?: string): string => {
  if (!l || (l.action == null && l.min == null)) return 'No limit defined';
  const u = unit ? ` ${unit}` : '';
  if (l.min != null) return `Must stay within ${l.min} to ${l.action}${u}`;
  const op = kind === 'EM' ? '≥' : '>';
  return [l.alert != null && `Alert ${op} ${l.alert}${u}`, `Action ${op} ${l.action}${u}`].filter(Boolean).join(' · ');
};

export default function MonitoringPage() {
  const { data: catalog } = useMonitoringCatalog();
  const { data: summary } = useMonitoringSummary();
  const [tab, setTab] = usePageFilter<string>('lims.monitoring.monitoring', 'tab', 'em');

  return (
    <PageContainer>
      <PageToolbar
        icon={Activity} title="Monitoring"
        description="Environmental and water monitoring and media fills. Every result is compared with the built-in limit; an action-level result stays an open excursion until it is closed with a deviation."
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        <Stat label="Sampling points" value={summary ? summary.points.em + summary.points.water : '—'} sub={summary ? `${summary.points.em} rooms · ${summary.points.water} water` : undefined} />
        <Stat
          label="Overdue points" value={summary?.points.overdue ?? '—'} tone={summary && summary.points.overdue > 0 ? 'red' : undefined}
          sub={summary?.points.overdue_codes.length ? `${summary.points.overdue_codes.join(', ')}${summary.points.overdue > summary.points.overdue_codes.length ? '…' : ''}` : 'None overdue'}
        />
        <Stat
          label="Last 30 days" value={summary ? summary.last_30_days.em.total + summary.last_30_days.water.total : '—'}
          sub={summary ? `Rooms ${summary.last_30_days.em.total} (${summary.last_30_days.em.alert} alert, ${summary.last_30_days.em.action} action) · Water ${summary.last_30_days.water.total} (${summary.last_30_days.water.alert} alert, ${summary.last_30_days.water.action} action)` : undefined}
        />
        <Stat label="Open excursions" value={summary?.open_excursions ?? '—'} tone={summary && summary.open_excursions > 0 ? 'red' : undefined} sub="Action-level results not yet closed" />
        <Stat
          label="Filling lines qualified" value={summary ? `${summary.lines.filter((l) => l.qualified).length} / ${summary.lines.length}` : '—'}
          tone={summary?.lines.some((l) => !l.qualified) ? 'amber' : undefined}
          sub={summary?.lines.length ? summary.lines.filter((l) => !l.qualified).map((l) => `${l.line}: ${l.detail}`).join(' · ') || 'All lines qualified by media fill' : 'No media fill recorded'}
        />
      </div>

      <Tabs
        activeKey={tab} onChange={setTab} destroyOnHidden
        items={[
          { key: 'em', label: <TabLabel icon={<Wind size={14} />}>Environmental</TabLabel>, children: <ResultsTab kind="EM" catalog={catalog} /> },
          { key: 'water', label: <TabLabel icon={<Droplets size={14} />}>Water</TabLabel>, children: <ResultsTab kind="WATER" catalog={catalog} /> },
          { key: 'points', label: <TabLabel icon={<MapPin size={14} />}>Points</TabLabel>, children: <PointsTab catalog={catalog} /> },
          { key: 'media', label: <TabLabel icon={<FlaskRound size={14} />}>Media fills</TabLabel>, children: <MediaFillsTab catalog={catalog} /> },
        ]}
      />

      {catalog?.basis && <p className="text-[11px] text-gray-500 mt-4 border-t border-gray-100 pt-3">Basis of the limits: {catalog.basis}</p>}
    </PageContainer>
  );
}

const TabLabel = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => <span className="inline-flex items-center gap-1.5">{icon}{children}</span>;

function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: string; tone?: 'red' | 'amber' }) {
  const colour = tone === 'red' ? 'text-red-700' : tone === 'amber' ? 'text-amber-700' : 'text-gray-900';
  return (
    <div className={`bg-white rounded-xl border p-3 ${tone === 'red' ? 'border-red-200' : tone === 'amber' ? 'border-amber-200' : 'border-gray-200'}`}>
      <div className="text-[11px] text-gray-500 uppercase tracking-wide">{label}</div>
      <div className={`text-xl font-semibold mt-0.5 ${colour}`}>{value}</div>
      {sub && <div className="text-[11px] text-gray-500 mt-0.5 leading-snug break-words">{sub}</div>}
    </div>
  );
}

// ─── Results (rooms or water) ──────────────────────────────────────────────

// On a narrow window these move into the row detail, in this order.
const HIDE_FIRST = ['Recorded by', 'Session', 'Room', 'Alert limit', 'Action limit', 'Organism', 'Excursion', 'Grade', 'Method'];

function ResultsTab({ kind, catalog }: { kind: PointKind; catalog: MonitoringCatalog | undefined }) {
  const canRecord = useHasPermission('monitoring.record');
  const canManage = useHasPermission('monitoring.manage');
  const isEm = kind === 'EM';
  const [pointId, setPointId] = usePageFilter<string | undefined>(`lims.monitoring.${kind}`, 'pointId', undefined);
  const [status, setStatus] = usePageFilter<MonStatus | undefined>(`lims.monitoring.${kind}`, 'status', undefined);
  const [range, setRange] = usePageFilter<[Dayjs | null, Dayjs | null] | null>(`lims.monitoring.${kind}`, 'range', null);
  const [trendParam, setTrendParam] = useState<string | undefined>();
  const [recordOpen, setRecordOpen] = useState(false);
  const [closing, setClosing] = useState<MonitoringResult | null>(null);

  const { data: pointsData } = useMonitoringPoints({ kind });
  const points = pointsData?.data ?? [];
  const point = points.find((p) => p.id === pointId);
  const { data, isLoading } = useMonitoringResults({
    kind, point_id: pointId, status,
    from: range?.[0]?.startOf('day').toISOString(), to: range?.[1]?.endOf('day').toISOString(),
  });
  const rows = data?.data ?? [];

  // The trend follows the chosen point; the parameter defaults to the point's first one.
  const param = point && trendParam && point.parameters.includes(trendParam) ? trendParam : point?.parameters[0];

  const what = isEm ? 'Method' : 'Parameter';
  return (
    <div>
      <HeaderActions>
        <Select
          value={pointId} onChange={(v) => setPointId(v || undefined)} allowClear showSearch optionFilterProp="label" placeholder="All points" style={{ width: 260 }}
          options={points.map((p) => ({ value: p.id, label: `${p.code} — ${p.location}` }))}
        />
        <Select
          value={status} onChange={(v) => setStatus(v || undefined)} allowClear placeholder="All statuses" style={{ width: 160 }}
          options={(Object.keys(MON_STATUS) as MonStatus[]).map((s) => ({ value: s, label: MON_STATUS[s].label }))}
        />
        <RangePicker value={range ?? undefined} onChange={(v) => setRange(v as [Dayjs | null, Dayjs | null] | null)} />
        {canRecord && <Button type="primary" icon={<Plus size={14} />} onClick={() => setRecordOpen(true)}>Record result</Button>}
      </HeaderActions>

      {point && param && (
        <TrendCard point={point} parameter={param} catalog={catalog} onParameter={setTrendParam} />
      )}
      {!point && <p className="text-[11px] text-gray-500 mb-3">Choose a point to see its trend against the alert and action limits.</p>}

      <ListTable<MonitoringResult>
        name={`lims.monitoring.${kind}`} hideFirst={HIDE_FIRST} below={50} rowKey="id" loading={isLoading} dataSource={rows} locale={EMPTY(isEm ? 'No environmental results match.' : 'No water results match.')}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 130, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Sampled', width: 160, render: (_: unknown, r) => <span className="text-xs whitespace-nowrap">{formatDateTime(r.sampled_at)}{r.late_reason && <Tooltip title={`Late entry: ${r.late_reason}`}><span className="ml-1"><Pill tone="amber">Late</Pill></span></Tooltip>}</span> },
          { title: 'Point', width: 200, render: (_: unknown, r) => <span><span className="font-mono">{r.point_code}</span><span className="block text-[11px] text-gray-500">{r.point_location}</span></span> },
          { title: 'Room', dataIndex: 'room', width: 130, render: (v: string | null) => v ?? '—' },
          isEm
            ? { title: 'Grade', dataIndex: 'grade', width: 70, render: (v: string | null) => v ?? '—' }
            : { title: 'System', dataIndex: 'water_system', width: 90, render: (v: string | null) => v ?? '—' },
          { title: what, dataIndex: 'parameter_label', width: 200 },
          ...(isEm ? [{ title: 'Session', width: 110, render: (_: unknown, r: MonitoringResult) => (r.session ? SESSION_LABELS[r.session] : '—') }] : []),
          { title: isEm ? 'Count' : 'Value', width: 140, align: 'right' as const, render: (_: unknown, r) => <span className="font-mono font-semibold">{r.value}<span className="text-[11px] font-normal text-gray-500"> {r.unit}</span></span> },
          { title: 'Alert limit', width: 90, align: 'right' as const, render: (_: unknown, r) => <span className="font-mono text-xs">{r.alert_limit ?? '—'}</span> },
          { title: isEm ? 'Action limit' : 'Limit', width: 110, align: 'right' as const, render: (_: unknown, r) => <span className="font-mono text-xs">{r.min_limit != null ? `${r.min_limit} to ${r.action_limit}` : r.action_limit ?? '—'}</span> },
          { title: 'Status', width: 120, render: (_: unknown, r) => <Pill tone={MON_STATUS[r.status]?.tone ?? 'gray'}>{MON_STATUS[r.status]?.label ?? r.status}</Pill> },
          ...(isEm ? [{ title: 'Organism', dataIndex: 'organism', width: 180, render: (v: string | null) => (v ? <i>{v}</i> : '—') }] : []),
          {
            title: 'Excursion', width: 210,
            render: (_: unknown, r) => (r.excursion_status === 'OPEN'
              ? <Pill tone="red">Open</Pill>
              : r.excursion_status === 'CLOSED'
                ? <Tooltip title={r.excursion_note ?? undefined}><span className="text-xs"><Pill tone="gray">Closed</Pill> <span className="font-mono">{r.deviation_ref}</span><span className="block text-[11px] text-gray-500">{r.closed_by} · {formatDate(r.closed_at)}</span></span></Tooltip>
                : '—'),
          },
          { title: 'Recorded by', dataIndex: 'recorded_by', width: 140, render: (v: string | null) => v ?? '—' },
          {
            title: '', width: 130, align: 'right' as const, fixed: 'right' as const,
            render: (_: unknown, r) => (canManage && r.excursion_status === 'OPEN' ? <Button size="small" onClick={() => setClosing(r)}>Close excursion</Button> : null),
          },
        ]}
      />

      {canRecord && <RecordDialog open={recordOpen} onClose={() => setRecordOpen(false)} kind={kind} catalog={catalog} points={points} initialPointId={pointId} />}
      {canManage && <CloseExcursionDialog result={closing} onClose={() => setClosing(null)} />}
    </div>
  );
}

function TrendCard({ point, parameter, catalog, onParameter }: { point: MonitoringPoint; parameter: string; catalog: MonitoringCatalog | undefined; onParameter: (p: string) => void }) {
  const { data, isLoading } = useMonitoringResults({ point_id: point.id, parameter, limit: 200 });
  const meta = parameterMeta(catalog, point.kind, parameter);
  // Each result carries the limit that was in force, so the limit lines follow the session it was taken in.
  const series = useMemo(() => [...(data?.data ?? [])].reverse().map((r) => ({
    t: dayjs(r.sampled_at).format('DD MMM YY HH:mm'), value: r.value, alert: r.alert_limit, action: r.action_limit, min: r.min_limit, code: r.code,
  })), [data]);
  const hasMin = series.some((s) => s.min != null);
  const hasAlert = series.some((s) => s.alert != null);
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 mb-3">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <div className="text-sm font-semibold text-gray-900">Trend: <span className="font-mono">{point.code}</span> · {meta.label}{meta.unit && <span className="text-xs font-normal text-gray-500"> ({meta.unit})</span>}</div>
        <Select
          size="small" value={parameter} onChange={onParameter} style={{ width: 260 }}
          options={point.parameters.map((p) => ({ value: p, label: parameterMeta(catalog, point.kind, p).label }))}
        />
      </div>
      <div style={{ height: 240 }}>
        {series.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-gray-400">{isLoading ? 'Loading trend…' : 'No results recorded for this point and parameter yet.'}</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="t" tick={{ fontSize: 10 }} minTickGap={24} />
              <YAxis tick={{ fontSize: 11 }} domain={[0, 'auto']} allowDecimals={point.kind === 'WATER'} />
              <ChartTooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line name={point.kind === 'EM' ? 'Action limit' : 'Limit'} type="stepAfter" dataKey="action" stroke="#dc2626" strokeDasharray="6 4" strokeWidth={1.25} dot={false} isAnimationActive={false} connectNulls />
              {hasAlert && <Line name="Alert limit" type="stepAfter" dataKey="alert" stroke="#d97706" strokeDasharray="4 4" strokeWidth={1.25} dot={false} isAnimationActive={false} connectNulls />}
              {hasMin && <Line name="Lower limit" type="stepAfter" dataKey="min" stroke="#dc2626" strokeDasharray="6 4" strokeWidth={1.25} dot={false} isAnimationActive={false} connectNulls />}
              <Line name={point.kind === 'EM' ? 'Count' : 'Value'} type="linear" dataKey="value" stroke="#2563eb" strokeWidth={1.75} dot={{ r: 3 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

// ─── Record result ─────────────────────────────────────────────────────────

function RecordDialog({ open, onClose, kind, catalog, points, initialPointId }: {
  open: boolean; onClose: () => void; kind: PointKind; catalog: MonitoringCatalog | undefined; points: MonitoringPoint[]; initialPointId?: string;
}) {
  const { message } = App.useApp();
  const recordMut = useRecordMonitoringResult();
  const canReadBatches = useHasPermission('batch.read');
  const { data: batchData, isLoading: batchesLoading } = useBatches({}, open && canReadBatches);
  const isEm = kind === 'EM';

  const [pointId, setPointId] = useState<string | undefined>();
  const [parameter, setParameter] = useState<string | undefined>();
  const [session, setSession] = useState<MonSession | undefined>();
  const [value, setValue] = useState<number | null>(null);
  const [organism, setOrganism] = useState('');
  const [batchId, setBatchId] = useState<string | undefined>();
  const [sampledAt, setSampledAt] = useState<Dayjs | null>(null);
  const [lateReason, setLateReason] = useState('');
  const [organismAsked, setOrganismAsked] = useState(false);

  useEffect(() => {
    if (open) {
      setPointId(initialPointId); setParameter(undefined); setSession(undefined); setValue(null); setOrganism('');
      setBatchId(undefined); setSampledAt(dayjs()); setLateReason(''); setOrganismAsked(false);
    }
  }, [open, initialPointId]);

  const active = points.filter((p) => p.is_active);
  const point = active.find((p) => p.id === pointId);
  const meta = parameter ? parameterMeta(catalog, kind, parameter) : null;
  const limits = limitsFor(catalog, point, parameter, session);
  const noLimit = !!point && !!parameter && (!isEm || !!session) && (!limits || (limits.action == null && limits.min == null));

  const late = !!sampledAt && Date.now() - sampledAt.valueOf() > DAY_MS;
  const future = !!sampledAt && sampledAt.valueOf() > Date.now() + 5 * 60_000;
  const lateLength = lateReason.trim().length;
  const whole = value == null || Number.isInteger(value);
  // The server asks for the organism when a viable count is above zero and at or above the alert level.
  const threshold = limits ? (limits.alert ?? limits.action) : undefined;
  const needsOrganism = isEm && !!meta?.viable && value != null && value > 0 && threshold != null && value >= threshold;
  const predicted: MonStatus | null = value == null || !limits ? null
    : isEm ? (limits.action != null && value >= limits.action ? 'ACTION' : limits.alert != null && value >= limits.alert ? 'ALERT' : 'WITHIN')
    : ((limits.min != null && value < limits.min) || (limits.action != null && value > limits.action) ? 'ACTION' : limits.alert != null && value > limits.alert ? 'ALERT' : 'WITHIN');

  const problem = !point ? 'Choose a sampling point.'
    : !parameter ? `Choose the ${isEm ? 'method' : 'parameter'}.`
    : isEm && !session ? 'State whether the room was at rest or in operation.'
    : noLimit ? 'No limit is defined for this combination, so a result cannot be recorded.'
    : value == null ? `Enter the ${isEm ? 'count' : 'value'}.`
    : isEm && !whole ? 'A count must be a whole number.'
    : needsOrganism && !organism.trim() ? 'Identify the organism: the count is at or above the alert level.'
    : !sampledAt ? 'Enter when the sample was taken.'
    : future ? 'The sample date cannot be in the future.'
    : late && lateLength < MIN_REASON_LENGTH ? `Give the reason for the late entry (${lateLength}/${MIN_REASON_LENGTH}).`
    : null;

  const onSign = async (v: SignValues) => {
    if (problem || !point || !parameter || value == null || !sampledAt) return;
    try {
      const r = await recordMut.mutateAsync({
        point_id: point.id, parameter, session: isEm ? session : null, value,
        organism: organism.trim() || null, batch_id: batchId ?? null,
        sampled_at: sampledAt.toISOString(), late_reason: late ? lateReason.trim() : null, ...v,
      });
      if (r.status === 'ACTION') message.warning(`${r.code} recorded at action level. An excursion is open and needs a deviation.`, 6);
      else if (r.status === 'ALERT') message.warning(`${r.code} recorded at alert level.`);
      else message.success(`${r.code} recorded, within limits`);
      onClose();
    } catch (e) {
      if (extractErrCode(e) === 'ORGANISM_REQUIRED') setOrganismAsked(true);
      message.error(extractErr(e));
    }
  };

  return (
    <SignDialog
      open={open}
      title={isEm ? 'Record environmental result' : 'Record water result'}
      description="The result is compared with the built-in limit and signed. It cannot be edited afterwards."
      confirmLabel="Sign & record"
      reasonPlaceholder="For example: routine monitoring as per the schedule"
      confirmDisabled={!!problem}
      loading={recordMut.isPending}
      onCancel={onClose}
      onConfirm={onSign}
    >
      <F label="Sampling point *">
        <Select
          value={pointId} onChange={(v) => { setPointId(v); setParameter(undefined); }} showSearch optionFilterProp="label" className="w-full" placeholder="Choose a point"
          notFoundContent="No active point. Add one on the Points tab."
          options={active.map((p) => ({ value: p.id, label: `${p.code} — ${p.location}${p.kind === 'EM' ? ` (Grade ${p.grade})` : ` (${p.water_system})`}` }))}
        />
      </F>
      <div className={isEm ? 'grid grid-cols-2 gap-3' : undefined}>
        <F label={isEm ? 'Method *' : 'Parameter *'}>
          <Select
            value={parameter} onChange={setParameter} disabled={!point} className="w-full" placeholder={point ? 'Choose' : 'Choose a point first'}
            options={(point?.parameters ?? []).map((p) => ({ value: p, label: parameterMeta(catalog, kind, p).label }))}
          />
        </F>
        {isEm && (
          <F label="Session *">
            <Select
              value={session} onChange={setSession} className="w-full" placeholder="At rest or in operation"
              options={(catalog?.sessions ?? []).map((s) => ({ value: s, label: SESSION_LABELS[s] }))}
            />
          </F>
        )}
      </div>

      {point && parameter && (!isEm || session) && (
        <div className={`rounded-md border px-3 py-2 text-xs ${noLimit ? 'border-red-200 bg-red-50 text-red-700' : 'border-gray-200 bg-gray-50 text-gray-700'}`}>
          <span className="font-semibold">Limit that will apply: </span>
          {noLimit ? 'none defined for this grade and session.' : limitText(kind, limits, meta?.unit)}
          {isEm && point.grade === 'A' && !noLimit && <span className="block text-[11px] text-gray-500 mt-0.5">Grade A: any growth is an excursion.</span>}
        </div>
      )}

      <F
        label={isEm ? 'Count *' : 'Value *'}
        hint={!whole && isEm ? <span className="text-red-600">A count must be a whole number.</span>
          : predicted ? <span>This result will be recorded as <Pill tone={MON_STATUS[predicted].tone}>{MON_STATUS[predicted].label}</Pill></span> : undefined}
      >
        <InputNumber
          value={value} onChange={setValue} min={0} precision={isEm ? 0 : undefined} step={isEm ? 1 : 0.1} status={!whole && isEm ? 'error' : undefined}
          addonAfter={meta?.unit || undefined} style={{ width: 240 }}
        />
      </F>

      {isEm && (
        <F
          label={needsOrganism || organismAsked ? 'Organism identified *' : 'Organism identified'}
          hint={needsOrganism || organismAsked ? <span className={organism.trim() ? undefined : 'text-amber-700'}>Required: the count is at or above the alert level. Give the genus and species.</span> : 'Required when the count is at or above the alert level.'}
        >
          <Input value={organism} onChange={(e) => setOrganism(e.target.value)} maxLength={200} status={(needsOrganism || organismAsked) && !organism.trim() ? 'warning' : undefined} placeholder="For example: Staphylococcus epidermidis" />
        </F>
      )}

      {canReadBatches && (
        <F label="Batch" hint="Optional. An open excursion recorded against a batch holds its release.">
          <Select
            value={batchId} onChange={(v) => setBatchId(v || undefined)} allowClear showSearch optionFilterProp="label" loading={batchesLoading} className="w-full" placeholder="Batch in the room at the time, if any"
            options={(batchData?.data ?? []).map((b) => ({ value: b.id, label: `${b.batch_no} — ${b.product_name}` }))}
          />
        </F>
      )}

      <F label="Sampled at *" hint={future ? <span className="text-red-600">The sample date cannot be in the future.</span> : undefined}>
        <DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" value={sampledAt} onChange={(d) => setSampledAt(d)} allowClear={false} className="w-full" status={future ? 'error' : undefined} />
      </F>
      {late && (
        <F label="Reason for late entry *" hint={lateLength >= MIN_REASON_LENGTH ? undefined : `The sample was taken more than a day ago. At least ${MIN_REASON_LENGTH} characters (${lateLength}/${MIN_REASON_LENGTH}).`}>
          <Input.TextArea rows={2} value={lateReason} onChange={(e) => setLateReason(e.target.value)} maxLength={500} />
        </F>
      )}
      {problem && <div className="text-[12px] text-amber-700">{problem}</div>}
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 pt-1">Your signature</div>
    </SignDialog>
  );
}

function CloseExcursionDialog({ result, onClose }: { result: MonitoringResult | null; onClose: () => void }) {
  const { message } = App.useApp();
  const closeMut = useCloseMonitoringExcursion();
  const [deviation, setDeviation] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (result) { setDeviation(''); setNote(''); } }, [result]);

  const noteLength = note.trim().length;
  const valid = deviation.trim().length >= 3 && noteLength >= MIN_REASON_LENGTH;

  const onSign = async (v: SignValues) => {
    if (!result || !valid) return;
    try {
      await closeMut.mutateAsync({ id: result.id, deviation_ref: deviation.trim(), note: note.trim(), ...v });
      message.success(`Excursion on ${result.code} closed`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <SignDialog
      open={!!result}
      title={`Close excursion ${result?.code ?? ''}`}
      description={result ? `${result.point_code} · ${result.parameter_label}: ${result.value} ${result.unit} on ${formatDateTime(result.sampled_at)}. Link the deviation raised for it and record the outcome.` : undefined}
      confirmLabel="Sign & close"
      confirmDisabled={!valid}
      loading={closeMut.isPending}
      onCancel={onClose}
      onConfirm={onSign}
    >
      <F label="Deviation number *" hint="At least 3 characters.">
        <Input value={deviation} onChange={(e) => setDeviation(e.target.value)} maxLength={60} placeholder="For example: DEV-2026-014" />
      </F>
      <F label="Outcome *" hint={noteLength >= MIN_REASON_LENGTH ? undefined : `At least ${MIN_REASON_LENGTH} characters (${noteLength}/${MIN_REASON_LENGTH}).`}>
        <Input.TextArea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Root cause, action taken and impact on product" />
      </F>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 pt-1">Your signature</div>
    </SignDialog>
  );
}

