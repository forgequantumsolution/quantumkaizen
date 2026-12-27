// A column: header with code, status and next actions; then Overview (identity,
// dedication, life gauge, performance trends), Usage log, Signatures, History.
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Empty, Table, Tabs, Tooltip } from 'antd';
import toast from 'react-hot-toast';
import { ArrowLeft, Cylinder, Pencil, PenLine, Plus } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import PageContainer from '@/components/layout/PageContainer';
import { AXIS, Chart, GRID_STROKE, SERIES_1, BAD, TIP } from '@/components/dashboard/kit';
import { apiError } from '@/components/record/recordApi';
import { ErrorState, Field, Fields, HistoryPanel, Loading, MoveButtons, Section, SignaturesPanel, StageStepper, StatusTag, fmtDate, fmtDateTime } from '@/components/record/RecordParts';
import { useHasPermission } from '@/stores/authStore';
import ColumnFormDrawer from './ColumnFormDrawer';
import UsageFormModal, { type UsageTarget } from './UsageFormModal';
import { ColumnTags, LifeGauge } from './ColumnParts';
import { REGISTER, STAGES, num, useColumn, useMoveColumn, type ColumnDetail, type TrendPoint, type UsageEntry } from './api';

const MOVE_NOTE: Record<string, string> = {
  QUALIFIED: 'You are signing that the column was checked against its certificate and is fit for use.',
  UNDER_OBSERVATION: 'The column cannot be chosen for a run while it is under observation.',
  IN_USE: 'The column becomes available to runs again.',
  RETIRED: 'A retired column cannot be used or brought back. Its record and usage log are kept.',
};

/** One measure against the run number, with its limit as a labelled reference line. */
function TrendChart({ title, points, pick, limit, limitLabel, unit }: {
  title: string; points: TrendPoint[]; pick: (p: TrendPoint) => number | null; limit: number | null; limitLabel: string; unit?: string;
}) {
  const data = points.map((p) => ({ run: p.run, value: pick(p), when: p.used_at })).filter((d) => d.value !== null);
  const values = data.map((d) => d.value as number).concat(limit ?? []);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.12;
  return (
    <Section title={title} aside={limit !== null ? <span className="text-[11px] text-gray-500">{limitLabel} {num(limit)}{unit ? ` ${unit}` : ''}</span> : <span className="text-[11px] text-gray-400">No limit stated</span>}>
      <Chart empty={data.length === 0 && 'Not recorded on any run yet'}>
        <LineChart data={data} margin={{ top: 16, right: 16, bottom: 18, left: 4 }}>
          <CartesianGrid stroke={GRID_STROKE} vertical={false} />
          <XAxis dataKey="run" type="number" domain={['dataMin', 'dataMax']} allowDecimals={false} tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} padding={{ left: 12, right: 12 }} label={{ value: 'Run', position: 'insideBottom', offset: -10, fontSize: 11, fill: '#6b7280' }} />
          <YAxis width={56} domain={[Math.max(0, lo - pad), hi + pad]} tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => num(v, v >= 100 ? 0 : 2)} />
          <ChartTooltip {...TIP} labelFormatter={(run, items) => `Run ${run}${items?.[0]?.payload?.when ? ` · ${fmtDate(items[0].payload.when)}` : ''}`} formatter={(v) => [`${num(Number(v))}${unit ? ` ${unit}` : ''}`, title]} />
          {limit !== null && <ReferenceLine y={limit} stroke={BAD} strokeDasharray="4 3" label={{ value: `${limitLabel} ${num(limit)}`, position: 'insideTopRight', fontSize: 10, fill: '#6b7280' }} />}
          <Line type="linear" dataKey="value" name={title} stroke={SERIES_1} strokeWidth={2} dot={{ r: 3, fill: SERIES_1 }} isAnimationActive={false} />
        </LineChart>
      </Chart>
    </Section>
  );
}

function Overview({ c }: { c: ColumnDetail }) {
  const lim = c.effective_limits;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Section title="Identity" className="xl:col-span-2">
          <Fields>
            <Field label="Type">{c.column_type}</Field>
            <Field label="Stationary phase">{c.phase_name}</Field>
            <Field label="Chemistry">{c.chemistry}</Field>
            <Field label="Dimensions">{c.dimensions}</Field>
            <Field label="Manufacturer">{c.manufacturer}</Field>
            <Field label="Part number">{c.part_no}</Field>
            <Field label="Serial number">{c.serial_no}</Field>
            <Field label="Lot number">{c.lot_no}</Field>
            <Field label="Received on">{c.received_at ? fmtDate(c.received_at) : null}</Field>
            <Field label="Certificate reference">{c.certificate_ref}</Field>
            <Field label="Storage solvent">{c.storage_solvent}</Field>
            <Field label="Storage location">{c.storage_location}</Field>
            <Field label="Usual instrument">{c.instrument_code}</Field>
            <Field label="Methods assigned">{c.methods.length ? c.methods.map((m) => m.code).join(', ') : 'Any method'}</Field>
          </Fields>
        </Section>
        <div className="space-y-4">
          <Section title="Life" aside={<span className="text-[11px] text-gray-500">Warning from {c.settings.warn_pct}%</span>}>
            <LifeGauge column={c} warnPct={c.settings.warn_pct} />
            <p className="mt-3 text-[12px] text-gray-500">
              Age is counted from {fmtDate(c.age_from)}.{c.max_age_is_default ? ' The age limit is the default for this stationary phase.' : ''}
              {c.opening_injections > 0 ? ` ${c.opening_injections.toLocaleString('en-GB')} injections were on the column before its usage log began.` : ''}
            </p>
          </Section>
          <Section title="Dedication">
            {c.is_dedicated ? (
              <ul className="space-y-1 text-[13px] text-gray-900">{c.dedicated_to.map((d) => <li key={d}>{d}</li>)}</ul>
            ) : <p className="text-[13px] text-gray-600">General purpose: not dedicated to a product, method or test.</p>}
            {c.dedication_note && <p className="mt-2 text-[12px] text-gray-600">{c.dedication_note}</p>}
            {c.is_dedicated && <p className="mt-2 text-[12px] text-gray-500">{c.settings.dedication_policy === 'REFUSE' ? 'Use for anything else is refused.' : 'Use for anything else needs a recorded justification from a person with the override permission.'}</p>}
          </Section>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <TrendChart title="Theoretical plates" points={c.trend} pick={(p) => p.plates} limit={lim.min_plates} limitLabel="Minimum" />
        <TrendChart title="Tailing factor" points={c.trend} pick={(p) => p.tailing} limit={lim.max_tailing} limitLabel="Maximum" />
        <TrendChart title="Backpressure" points={c.trend} pick={(p) => p.pressure} limit={lim.max_pressure} limitLabel="Maximum" unit={c.pressure_unit} />
      </div>
      <p className="text-[12px] text-gray-500">
        The charts show the runs that stand (a corrected entry is replaced by its correction). A steady drift of {c.settings.trend_change_pct}% or more across the latest {c.settings.trend_runs} runs flags the column, as does a run outside a limit.
        {lim.min_resolution !== null ? ` Minimum resolution: ${num(lim.min_resolution)}.` : ''}
      </p>
    </div>
  );
}

function UsageLog({ c, canUse, onCorrect }: { c: ColumnDetail; canUse: boolean; onCorrect: (u: UsageEntry) => void }) {
  const unit = c.pressure_unit;
  const byId = new Map(c.usage.map((u) => [u.id, u]));
  return (
    <Section title="Usage log" aside={<span className="text-[11px] text-gray-500">Entries are never changed or deleted. A correction is a new entry.</span>}>
      <Table<UsageEntry>
        size="small" rowKey="id" dataSource={c.usage} scroll={{ x: 1500 }} pagination={{ pageSize: 25, showSizeChanger: false, hideOnSinglePage: true }}
        rowClassName={(u) => (u.superseded ? 'opacity-60' : '')}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No run recorded on this column yet." /> }}
        expandable={{
          rowExpandable: (u) => !!(u.mobile_phase || u.remarks || u.wash_details || u.correction_reason || u.override_justification || u.breaches.length),
          expandedRowRender: (u) => (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-[12px] sm:grid-cols-2">
              {u.correction_reason && <div className="sm:col-span-2"><dt className="inline font-medium text-gray-600">Correction of the entry of {fmtDateTime(byId.get(u.corrects_id ?? '')?.created_at)}: </dt><dd className="inline text-gray-900">{u.correction_reason}</dd></div>}
              {u.breaches.length > 0 && <div className="sm:col-span-2"><dt className="inline font-medium text-red-700">Outside limits: </dt><dd className="inline text-gray-900">{u.breaches.join('; ')}</dd></div>}
              {u.override_justification && <div className="sm:col-span-2"><dt className="inline font-medium text-amber-800">Used outside the dedication: </dt><dd className="inline text-gray-900">{u.override_justification}</dd></div>}
              {u.mobile_phase && <div><dt className="inline font-medium text-gray-600">Mobile phase: </dt><dd className="inline text-gray-900">{u.mobile_phase}</dd></div>}
              {u.wash_details && <div><dt className="inline font-medium text-gray-600">Wash: </dt><dd className="inline text-gray-900">{u.wash_details}</dd></div>}
              {u.remarks && <div className="sm:col-span-2"><dt className="inline font-medium text-gray-600">Remarks: </dt><dd className="inline text-gray-900">{u.remarks}</dd></div>}
            </dl>
          ),
        }}
        columns={[
          {
            title: 'Date and time', width: 190, fixed: 'left',
            render: (_, u) => (
              <div className="whitespace-nowrap">
                <span className={u.superseded ? 'line-through' : ''}>{fmtDateTime(u.used_at)}</span>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {u.superseded && <StatusTag tone="neutral">Replaced by a correction</StatusTag>}
                  {u.corrects_id && <StatusTag tone="info">Correction</StatusTag>}
                  {!u.superseded && u.breaches.length > 0 && <StatusTag tone="bad">Outside limits</StatusTag>}
                  {u.dedication_override && <StatusTag tone="warn">Outside dedication</StatusTag>}
                </div>
              </div>
            ),
          },
          { title: 'Analyst', width: 140, render: (_, u) => u.analyst_name ?? '—' },
          { title: 'Instrument', width: 110, render: (_, u) => u.instrument_code ?? '—' },
          { title: 'Method / test', width: 180, render: (_, u) => [u.method_code, u.test_name].filter(Boolean).join(' · ') || '—' },
          { title: 'Product', width: 180, render: (_, u) => u.product_name ?? '—' },
          { title: 'Batch / sample', width: 150, render: (_, u) => [u.batch_no, u.sample_ref].filter(Boolean).join(' · ') || '—' },
          { title: 'Injections', width: 90, align: 'right', render: (_, u) => <span className="tabular-nums">{u.injections}</span> },
          { title: `Pressure (${unit})`, width: 120, align: 'right', render: (_, u) => <span className="tabular-nums">{num(u.pressure_start)} → {num(u.pressure_end)}</span> },
          { title: 'Plates', width: 90, align: 'right', render: (_, u) => <span className="tabular-nums">{num(u.plates, 0)}</span> },
          { title: 'Tailing', width: 80, align: 'right', render: (_, u) => <span className="tabular-nums">{num(u.tailing)}</span> },
          { title: 'Resolution', width: 90, align: 'right', render: (_, u) => <span className="tabular-nums">{num(u.resolution)}</span> },
          { title: '%RSD', width: 70, align: 'right', render: (_, u) => <span className="tabular-nums">{num(u.rsd_pct)}</span> },
          { title: 'Wash', width: 70, render: (_, u) => (u.wash_performed ? 'Yes' : 'No') },
          { title: 'Stored in', width: 150, render: (_, u) => u.storage_solvent_after ?? '—' },
          {
            title: '', width: 100, fixed: 'right',
            render: (_, u) => (canUse && !u.superseded ? <Tooltip title="Write a new entry that replaces this one, with a reason"><Button size="small" icon={<PenLine size={12} />} onClick={() => onCorrect(u)}>Correct</Button></Tooltip> : null),
          },
        ]}
      />
    </Section>
  );
}

export default function ColumnDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const canUpdate = useHasPermission('lab_column.update');
  const canUse = useHasPermission('lab_column.use');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const { data: c, isLoading, isError, error, refetch } = useColumn(id);
  const move = useMoveColumn(id);
  const [editing, setEditing] = useState(false);
  const [usage, setUsage] = useState<UsageTarget | null>(null);

  const back = <Link to="/lims/resources/columns" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:text-gray-900"><ArrowLeft size={14} /> Columns</Link>;
  if (isLoading) return <PageContainer>{back}<Loading label="Loading the column" /></PageContainer>;
  if (isError || !c) return <PageContainer>{back}<ErrorState error={error} what="The column" onRetry={() => refetch()} /></PageContainer>;

  const base = `${REGISTER}/${c.id}`;
  const retired = c.status === 'RETIRED';
  const usable = c.status === 'QUALIFIED' || c.status === 'IN_USE';
  const target = (correcting?: UsageEntry): UsageTarget => ({ columnId: c.id, columnCode: c.code, pressureUnit: c.pressure_unit, storageSolvent: c.storage_solvent, correcting });
  const blocked = retired ? 'The column is retired.' : c.status === 'NEW' ? 'Qualify the column before recording a run.' : c.status === 'UNDER_OBSERVATION' ? 'The column is under observation.' : c.life.exceeded ? 'The column is past its end of life.' : '';

  return (
    <PageContainer>
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold text-gray-900"><Cylinder size={20} className="text-gray-500" />{c.code}<span className="font-normal text-gray-600">{c.chemistry}{c.dimensions ? ` · ${c.dimensions}` : ''}</span></h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-gray-600">
            <ColumnTags column={c} />
            <span>Serial {c.serial_no}</span>
            {c.last_used_at && <span>· Last used {fmtDate(c.last_used_at)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canUpdate && !retired && <Button icon={<Pencil size={13} />} onClick={() => setEditing(true)}>Edit</Button>}
          {canUse && !retired && (
            <Tooltip title={usable && !c.life.exceeded ? '' : blocked}>
              <span><Button icon={<Plus size={13} />} disabled={!usable || c.life.exceeded} onClick={() => setUsage(target())}>Record a run</Button></span>
            </Tooltip>
          )}
          <MoveButtons
            moves={c.moves} busy={move.isPending} primary={c.status === 'NEW' ? 'QUALIFIED' : c.status === 'UNDER_OBSERVATION' ? 'IN_USE' : undefined}
            describe={(m) => MOVE_NOTE[m.to]}
            onMove={(req, done) => move.mutate(req, { onSuccess: () => { toast.success('Status changed'); done(); }, onError: (e) => toast.error(apiError(e, 'The status could not be changed.')) })}
          />
        </div>
      </div>

      <StageStepper stages={STAGES} current={c.status === 'UNDER_OBSERVATION' ? 'IN_USE' : c.status} />

      {!c.has_profile && <Alert type="info" showIcon message="This column was registered before dedication, life and performance limits were recorded" description="Use Edit to complete its record. Its injections so far are kept as the opening count of its usage log." />}
      {c.status === 'UNDER_OBSERVATION' && <Alert type="warning" showIcon message="Under observation: this column cannot be chosen for a run" description={c.status_reason ?? undefined} />}
      {!retired && c.status !== 'UNDER_OBSERVATION' && c.life.exceeded && <Alert type="error" showIcon message="Past its end of life" description={c.life.reasons.join('; ')} />}
      {!retired && c.life.warning && <Alert type="warning" showIcon message="End of life near" description={c.life.reasons.join('; ')} />}
      {c.performance_flagged && <Alert type="error" showIcon message="Performance flagged" description={c.performance_reasons.join('; ')} />}

      <Tabs
        activeKey={tab} onChange={(k) => setParams(k === 'overview' ? {} : { tab: k }, { replace: true })}
        items={[
          { key: 'overview', label: 'Overview', children: <Overview c={c} /> },
          { key: 'usage', label: `Usage log (${c.usage.length})`, children: <UsageLog c={c} canUse={canUse} onCorrect={(u) => setUsage(target(u))} /> },
          { key: 'signatures', label: 'Signatures', children: <SignaturesPanel base={base} /> },
          { key: 'history', label: 'History', children: <HistoryPanel base={base} /> },
        ]}
      />

      <ColumnFormDrawer open={editing} column={c} onClose={() => setEditing(false)} />
      <UsageFormModal target={usage} onClose={() => setUsage(null)} />
    </PageContainer>
  );
}
