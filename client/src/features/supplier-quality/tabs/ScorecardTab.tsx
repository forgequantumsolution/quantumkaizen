// Scorecard: one row per period, the score trend, and where each figure came from.
import { useState } from 'react';
import { Button, Input, InputNumber, Modal, Table } from 'antd';
import { Plus, RefreshCw } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, CHART_MARGIN, Chart, GRID_STROKE, SERIES_1, TIP, WARN } from '@/components/dashboard/kit';
import { errorText, suggestScorecard, useSaveScorecard, useScorecards, type ScoreFigures, type Scorecard, type Scorecards, type SupplierDetail } from '../api';
import { Card, Empty, Labelled, Loading, LoadError, SCORE_COMPONENT, SOURCE, ScoreTag, dateInput, fmtDate } from '../components/shared';

const FIGURES: { key: keyof ScoreFigures; label: string; source: string }[] = [
  { key: 'lots_received', label: 'Lots received', source: 'lots' }, { key: 'lots_rejected', label: 'Lots rejected', source: 'lots' },
  { key: 'deliveries_total', label: 'Deliveries', source: 'delivery' }, { key: 'deliveries_on_time', label: 'Deliveries on time', source: 'delivery' },
  { key: 'complaints', label: 'Complaints', source: 'complaints' },
  { key: 'scars_open', label: 'Corrective actions open', source: 'scars' }, { key: 'scars_overdue', label: 'Corrective actions overdue', source: 'scars' },
  { key: 'audit_findings_critical', label: 'Audit findings, critical', source: 'audit' }, { key: 'audit_findings_major', label: 'Audit findings, major', source: 'audit' }, { key: 'audit_findings_minor', label: 'Audit findings, minor', source: 'audit' },
];
const EMPTY: ScoreFigures = { lots_received: null, lots_rejected: null, complaints: null, scars_open: null, scars_overdue: null, audit_findings_critical: null, audit_findings_major: null, audit_findings_minor: null, deliveries_total: null, deliveries_on_time: null };

function PeriodModal({ supplierId, card, current, onClose }: { supplierId: string; card?: Scorecard; current: Scorecards['current_period']; onClose: () => void }) {
  const save = useSaveScorecard(supplierId);
  const [label, setLabel] = useState(card?.period_label ?? current.label);
  const [start, setStart] = useState(dateInput(card?.period_start ?? current.start));
  const [end, setEnd] = useState(dateInput(card?.period_end ?? current.end));
  const [figures, setFigures] = useState<ScoreFigures>(card ? Object.fromEntries(FIGURES.map((f) => [f.key, card[f.key]])) as unknown as ScoreFigures : EMPTY);
  const [sources, setSources] = useState<Record<string, string>>(card?.sources ?? {});
  const [counted, setCounted] = useState<ScoreFigures | null>(null);
  const [notes, setNotes] = useState(card?.notes ?? '');
  const [counting, setCounting] = useState(false);
  const [countError, setCountError] = useState<unknown>(null);
  const datesOk = !!start && !!end && end > start;

  const count = async () => {
    setCounting(true); setCountError(null);
    try {
      const s = await suggestScorecard(supplierId, start, `${end}T23:59:59.999Z`);
      const { sources: src, audits_in_period: _audits, ...nums } = s;
      setCounted(nums);
      // Counted figures fill the form; a figure the system cannot count keeps what was typed.
      setFigures((prev) => Object.fromEntries(FIGURES.map((f) => [f.key, nums[f.key] ?? prev[f.key]])) as unknown as ScoreFigures);
      setSources(src);
    } catch (e) { setCountError(e); } finally { setCounting(false); }
  };
  const change = (key: keyof ScoreFigures, source: string, value: number | null) => {
    setFigures((p) => ({ ...p, [key]: value }));
    // A figure that no longer matches what was counted is recorded as entered by hand.
    if (!counted || counted[key] !== value) setSources((p) => ({ ...p, [source]: 'MANUAL' }));
  };

  return (
    <Modal open width={720} title={card ? `Scorecard ${card.period_label}` : 'Add a scorecard period'} okText="Save and score" onCancel={onClose} destroyOnHidden maskClosable={false}
      okButtonProps={{ disabled: !label.trim() || !datesOk, loading: save.isPending }}
      onOk={() => save.mutate({ period_label: label.trim(), period_start: start, period_end: `${end}T23:59:59.999Z`, ...figures, sources, notes: notes.trim() || null }, { onSuccess: onClose })}>
      <div className="space-y-3 pt-1">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <Labelled label="Period name"><Input maxLength={30} disabled={!!card} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="2026-Q4" /></Labelled>
          <Labelled label="From"><Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Labelled>
          <Labelled label="To"><Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Labelled>
          <Button icon={<RefreshCw size={13} />} loading={counting} disabled={!datesOk} onClick={count}>Count from records</Button>
        </div>
        <p className="text-[12px] text-gray-500">“Count from records” fills in received and rejected lots from batch records, open and overdue corrective actions, and findings of linked audits planned in the period. Complaints and deliveries are entered by hand. Leave a figure empty when there is no data: it is then left out of the score rather than counted as zero.</p>
        {countError ? <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">{errorText(countError)}</p> : null}
        <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
          {FIGURES.map((f) => (
            <Labelled key={f.key} label={f.label} hint={sources[f.source] ? SOURCE[sources[f.source]!] ?? sources[f.source] : undefined}>
              <InputNumber className="w-full" min={0} precision={0} placeholder="No data" value={figures[f.key]} onChange={(v) => change(f.key, f.source, v ?? null)} />
            </Labelled>
          ))}
        </div>
        <Labelled label="Notes (optional)"><Input.TextArea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Labelled>
        {save.error ? <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">{errorText(save.error)}</p> : null}
      </div>
    </Modal>
  );
}

export default function ScorecardTab({ supplier: s, canEdit }: { supplier: SupplierDetail; canEdit: boolean }) {
  const { data, isLoading, error, refetch } = useScorecards(s.id);
  const [editing, setEditing] = useState<Scorecard | 'new' | null>(null);
  if (isLoading) return <Loading />;
  if (error || !data) return <LoadError error={error} onRetry={() => refetch()} what="The scorecard" />;
  const rows = data.data;
  const scored = rows.filter((r) => r.score !== null);
  const add = canEdit ? <Button size="small" icon={<Plus size={13} />} onClick={() => setEditing('new')}>Add period</Button> : null;
  const w = data.weights;
  const num = (v: number | null) => (v === null ? <span className="text-gray-400">—</span> : v);

  return (
    <div className="space-y-4">
      <Card title="Score by period" aside={<span className="text-[12px] text-gray-500">Out of 100 · below 60 is grade D</span>}>
        <Chart empty={scored.length === 0 && 'No scored period yet'}>
          <LineChart data={scored.map((r) => ({ label: r.period_label, score: r.score }))} margin={CHART_MARGIN}>
            <CartesianGrid stroke={GRID_STROKE} vertical={false} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: '#e5e7eb' }} interval="preserveStartEnd" padding={{ left: 20, right: 20 }} />
            <YAxis domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tick={AXIS} tickLine={false} axisLine={false} />
            <Tooltip {...TIP} formatter={(v) => [v, 'Score']} />
            <ReferenceLine y={60} stroke={WARN} strokeDasharray="4 3" label={{ value: 'Grade D below 60', position: 'insideBottomRight', fontSize: 10, fill: '#6b7280' }} />
            <Line type="linear" dataKey="score" name="Score" stroke={SERIES_1} strokeWidth={2} dot={{ r: 3, fill: SERIES_1 }} isAnimationActive={false} />
          </LineChart>
        </Chart>
      </Card>

      <Card title="Periods" aside={add} flush>
        <Table<Scorecard> size="small" rowKey="id" pagination={false} dataSource={[...rows].reverse()} scroll={{ x: 1100 }}
          locale={{ emptyText: <Empty title="No scorecard yet" hint="Add a period (a quarter, usually). Lots, corrective actions and audit findings are counted from the records; complaints and deliveries are entered by hand." action={add} /> }}
          expandable={{ expandedRowRender: (r) => (
            <div className="grid grid-cols-1 gap-x-6 gap-y-1 py-1 text-[12.5px] sm:grid-cols-2 xl:grid-cols-5">
              {(Object.keys(SCORE_COMPONENT) as (keyof typeof w)[]).map((k) => (
                <div key={k}><span className="text-gray-500">{SCORE_COMPONENT[k]} (weight {r.weights?.[k] ?? w[k]}): </span><b>{r.components?.[k] ?? 'no data'}</b></div>
              ))}
              <div className="text-gray-500 sm:col-span-2 xl:col-span-5">Sources: {Object.entries(r.sources).map(([k, v]) => `${k} ${(SOURCE[v] ?? v).toLowerCase()}`).join('; ') || 'not recorded'}{r.notes ? ` · ${r.notes}` : ''}</div>
            </div>
          ) }}
          columns={[
            { title: 'Period', width: 190, render: (_, r) => <div><span className="font-medium text-gray-900">{r.period_label}</span><div className="text-[11.5px] text-gray-500">{fmtDate(r.period_start)} to {fmtDate(r.period_end)}</div></div> },
            { title: 'Score', width: 140, render: (_, r) => <ScoreTag score={r.score} grade={r.grade} /> },
            { title: 'Lots received', width: 110, align: 'right' as const, render: (_, r) => num(r.lots_received) },
            { title: 'Rejected', width: 130, align: 'right' as const, render: (_, r) => r.lots_rejected === null ? num(null) : `${r.lots_rejected}${r.rejection_rate !== null ? ` (${r.rejection_rate}%)` : ''}` },
            { title: 'On time', width: 110, align: 'right' as const, render: (_, r) => (r.on_time_rate === null ? num(null) : `${r.on_time_rate}%`) },
            { title: 'Complaints', width: 100, align: 'right' as const, render: (_, r) => num(r.complaints) },
            { title: 'Corrective actions', width: 170, align: 'right' as const, render: (_, r) => r.scars_open === null && r.scars_overdue === null ? num(null) : `${r.scars_open ?? 0} open, ${r.scars_overdue ?? 0} overdue` },
            { title: 'Audit findings', width: 150, align: 'right' as const, render: (_, r) => r.audit_findings_critical === null && r.audit_findings_major === null && r.audit_findings_minor === null ? num(null) : `${r.audit_findings_critical ?? 0} / ${r.audit_findings_major ?? 0} / ${r.audit_findings_minor ?? 0}` },
            ...(canEdit ? [{ title: '', width: 70, render: (_: unknown, r: Scorecard) => <Button size="small" onClick={() => setEditing(r)}>Edit</Button> }] : []),
          ]} />
        <p className="border-t border-gray-100 px-4 py-2 text-[12px] text-gray-500">Audit findings are shown as critical / major / minor. A dash means no data for the period: that part is left out of the score. Weights now: {(Object.keys(SCORE_COMPONENT) as (keyof typeof w)[]).map((k) => `${SCORE_COMPONENT[k]!.toLowerCase()} ${w[k]}`).join(', ')}.</p>
      </Card>

      {editing && <PeriodModal supplierId={s.id} card={editing === 'new' ? undefined : editing} current={data.current_period} onClose={() => setEditing(null)} />}
    </div>
  );
}
