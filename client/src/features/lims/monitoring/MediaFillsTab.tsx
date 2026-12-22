import { useEffect, useState } from 'react';
import { App, AutoComplete, Button, DatePicker, Input, InputNumber, Modal, Select, Table, Tooltip } from 'antd';
import { CheckCircle2, Plus, XCircle } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import SignDialog, { MIN_REASON_LENGTH, type SignValues } from '../resources/SignDialog';
import { EMPTY, F, Pill, extractErr } from '../resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate, formatDateTime } from '@/lib/utils';
import {
  useMediaFillLines, useMediaFills, usePlanMediaFill, useReadMediaFill,
  type MediaFill, type MediaFillStatus, type MonitoringCatalog,
} from '@/lib/api/monitoring';

const DAY_MS = 86_400_000;
const MF_STATUS: Record<MediaFillStatus, { label: string; tone: 'blue' | 'green' | 'red' }> = {
  INCUBATING: { label: 'Incubating', tone: 'blue' },
  PASSED: { label: 'Passed', tone: 'green' },
  FAILED: { label: 'Failed', tone: 'red' },
};

export default function MediaFillsTab({ catalog }: { catalog: MonitoringCatalog | undefined }) {
  const canRecord = useHasPermission('monitoring.record');
  const canManage = useHasPermission('monitoring.manage');
  const { data: lineData } = useMediaFillLines();
  const { data, isLoading } = useMediaFills();
  const lines = lineData?.data ?? [];
  const rows = data?.data ?? [];
  const [planOpen, setPlanOpen] = useState(false);
  const [reading, setReading] = useState<MediaFill | null>(null);
  const rules = catalog?.media_fill;

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <p className="text-xs text-gray-500">
          {rules
            ? `A run fills at least ${rules.min_units} units, is incubated for ${rules.incubation_days} days and any contaminated unit fails it. A line is requalified every ${rules.requalification_days} days.`
            : 'Aseptic process simulation runs for each filling line.'}
        </p>
        {canRecord && <Button type="primary" icon={<Plus size={14} />} onClick={() => setPlanOpen(true)}>Plan media fill</Button>}
      </div>

      {lines.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
          {lines.map((l) => (
            <div key={l.line} className={`bg-white rounded-xl border p-3 ${l.qualified ? 'border-emerald-200' : 'border-red-200'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-gray-900 truncate">{l.line}</span>
                {l.qualified
                  ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700"><CheckCircle2 size={14} />Qualified</span>
                  : <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700"><XCircle size={14} />Not qualified</span>}
              </div>
              <div className="text-xs text-gray-600 mt-1">{l.detail}</div>
              <div className="text-[11px] text-gray-500 mt-1">
                {l.next_due ? `Next media fill due ${formatDate(l.next_due)}` : 'No requalification date'}
                {l.incubating > 0 && ` · ${l.incubating} run${l.incubating === 1 ? '' : 's'} incubating`}
              </div>
            </div>
          ))}
        </div>
      )}

      <Table<MediaFill>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No media fill has been recorded.')}
        expandable={{
          expandedRowRender: (m) => (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2 text-xs py-1">
              <Detail label="Operators" value={m.operators.join(', ') || '—'} />
              <Detail label="Shift" value={m.shift ?? '—'} />
              <Detail label="Incubation" value={m.incubation ?? '—'} />
              <Detail label="Worst case simulated" value={m.worst_case ?? '—'} />
              <Detail label="Interventions" value={m.interventions.join(', ') || '—'} />
              <Detail label="Justification (fewer units)" value={m.justification ?? '—'} />
              <Detail label="Planned by" value={`${m.created_by ?? '—'} · ${formatDateTime(m.created_at)}`} />
              <Detail label="Read by" value={m.read_at ? `${m.read_by ?? '—'} · ${formatDateTime(m.read_at)}` : 'Not read yet'} />
              <Detail label="Deviation" value={m.deviation_ref ?? '—'} />
            </div>
          ),
        }}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 130, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Line', dataIndex: 'line', width: 140 },
          { title: 'Filled on', width: 130, render: (_: unknown, m) => formatDate(m.started_on) },
          { title: 'Medium', dataIndex: 'medium', width: 170 },
          { title: 'Container', dataIndex: 'container', width: 170 },
          { title: 'Filled', dataIndex: 'units_filled', width: 90, align: 'right' },
          { title: 'Rejected', dataIndex: 'units_rejected', width: 90, align: 'right' },
          { title: 'Incubated', dataIndex: 'units_incubated', width: 100, align: 'right' },
          { title: 'Contaminated', width: 120, align: 'right', render: (_: unknown, m) => (m.contaminated == null ? '—' : <span className={m.contaminated > 0 ? 'font-semibold text-red-700' : undefined}>{m.contaminated}</span>) },
          { title: 'Status', width: 120, render: (_: unknown, m) => <Pill tone={MF_STATUS[m.status]?.tone ?? 'gray'}>{MF_STATUS[m.status]?.label ?? m.status}</Pill> },
          { title: 'Next due', width: 130, render: (_: unknown, m) => (m.next_due ? formatDate(m.next_due) : '—') },
          {
            title: '', width: 110, align: 'right', fixed: 'right',
            render: (_: unknown, m) => {
              if (!canManage || m.status !== 'INCUBATING') return null;
              const ready = new Date(m.readable_from).getTime() <= Date.now();
              return (
                <Tooltip title={ready ? undefined : `Incubation is complete on ${formatDate(m.readable_from)}.`}>
                  <Button size="small" type="primary" disabled={!ready} onClick={() => setReading(m)}>Read</Button>
                </Tooltip>
              );
            },
          },
        ]}
      />

      {canRecord && <PlanDialog open={planOpen} onClose={() => setPlanOpen(false)} catalog={catalog} lines={lines.map((l) => l.line)} />}
      {canManage && <ReadDialog run={reading} onClose={() => setReading(null)} />}
    </div>
  );
}

const Detail = ({ label, value }: { label: string; value: string }) => (
  <div><div className="text-[11px] text-gray-500">{label}</div><div className="text-gray-900 whitespace-pre-wrap break-words">{value}</div></div>
);

function PlanDialog({ open, onClose, catalog, lines }: { open: boolean; onClose: () => void; catalog: MonitoringCatalog | undefined; lines: string[] }) {
  const { message } = App.useApp();
  const planMut = usePlanMediaFill();
  const minUnits = catalog?.media_fill.min_units ?? 5000;
  const incubationDays = catalog?.media_fill.incubation_days ?? 14;

  const [line, setLine] = useState('');
  const [medium, setMedium] = useState('');
  const [container, setContainer] = useState('');
  const [shift, setShift] = useState('');
  const [operators, setOperators] = useState<string[]>([]);
  const [startedOn, setStartedOn] = useState<Dayjs | null>(null);
  const [lateReason, setLateReason] = useState('');
  const [filled, setFilled] = useState<number | null>(null);
  const [rejected, setRejected] = useState<number | null>(0);
  const [incubated, setIncubated] = useState<number | null>(null);
  const [incubation, setIncubation] = useState('');
  const [worstCase, setWorstCase] = useState('');
  const [interventions, setInterventions] = useState<string[]>([]);
  const [justification, setJustification] = useState('');

  useEffect(() => {
    if (!open) return;
    setLine(''); setMedium(''); setContainer(''); setShift(''); setOperators([]); setStartedOn(dayjs()); setLateReason('');
    setFilled(null); setRejected(0); setIncubated(null); setIncubation(''); setWorstCase(''); setInterventions([]); setJustification('');
  }, [open]);

  const integral = filled != null && rejected != null ? filled - rejected : null;
  const late = !!startedOn && Date.now() - startedOn.valueOf() > DAY_MS;
  const future = !!startedOn && startedOn.valueOf() > Date.now() + 5 * 60_000;
  const lateLength = lateReason.trim().length;
  const tooFew = filled != null && filled < minUnits;
  const justLength = justification.trim().length;
  const clean = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

  const problem = !line.trim() ? 'Enter the filling line.'
    : medium.trim().length < 2 ? 'Enter the medium.'
    : container.trim().length < 2 ? 'Enter the container.'
    : clean(operators).length === 0 ? 'List the operators qualified by this run.'
    : !startedOn ? 'Enter the fill date.'
    : future ? 'The fill date cannot be in the future.'
    : late && lateLength < MIN_REASON_LENGTH ? `Give the reason for the late entry (${lateLength}/${MIN_REASON_LENGTH}).`
    : filled == null || filled < 1 ? 'Enter the units filled.'
    : rejected == null ? 'Enter the units rejected (0 if none).'
    : rejected > filled ? 'Units rejected cannot exceed units filled.'
    : incubated == null || incubated < 1 ? 'Enter the units incubated.'
    : incubated !== integral ? `All ${integral} integral units must be incubated (filled minus rejected).`
    : tooFew && justLength < MIN_REASON_LENGTH ? `Fewer than ${minUnits} units: record the justification (${justLength}/${MIN_REASON_LENGTH}).`
    : null;

  const submit = async () => {
    if (problem || !startedOn || filled == null || rejected == null || incubated == null) return;
    try {
      const m = await planMut.mutateAsync({
        line: line.trim(), medium: medium.trim(), container: container.trim(), shift: shift.trim() || null, operators: clean(operators),
        started_on: startedOn.toISOString(), late_reason: late ? lateReason.trim() : null,
        units_filled: filled, units_rejected: rejected, units_incubated: incubated,
        incubation: incubation.trim() || null, worst_case: worstCase.trim() || null, interventions: clean(interventions),
        justification: justification.trim() || null,
      });
      message.success(`Media fill ${m.code} recorded. It can be read from ${formatDate(m.readable_from)}.`);
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal
      title="Plan media fill" open={open} onCancel={onClose} centered destroyOnClose width={680} maskClosable={!planMut.isPending}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={planMut.isPending}>Cancel</Button>,
        <Button key="ok" type="primary" disabled={!!problem} loading={planMut.isPending} onClick={submit}>Save media fill</Button>,
      ]}
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <F label="Filling line *">
            <AutoComplete
              value={line} onChange={setLine} className="w-full" placeholder="For example: Vial line 1" maxLength={80}
              options={lines.map((l) => ({ value: l }))} filterOption={(input, o) => String(o?.value ?? '').toLowerCase().includes(input.toLowerCase())}
            />
          </F>
          <F label="Shift"><Input value={shift} onChange={(e) => setShift(e.target.value)} maxLength={40} placeholder="For example: Night" /></F>
          <F label="Medium *"><Input value={medium} onChange={(e) => setMedium(e.target.value)} maxLength={120} placeholder="For example: Soybean casein digest medium" /></F>
          <F label="Container *"><Input value={container} onChange={(e) => setContainer(e.target.value)} maxLength={120} placeholder="For example: 10 mL clear vial" /></F>
        </div>
        <F label="Operators *" hint="Everyone qualified by this run. Type a name and press Enter.">
          <Select mode="tags" value={operators} onChange={setOperators} className="w-full" open={false} suffixIcon={null} tokenSeparators={[',']} placeholder="Names" />
        </F>
        <F label="Fill date *" hint={future ? <span className="text-red-600">The fill date cannot be in the future.</span> : `Incubation takes ${incubationDays} days; the run can be read after that.`}>
          <DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" value={startedOn} onChange={(d) => setStartedOn(d)} allowClear={false} className="w-full" status={future ? 'error' : undefined} />
        </F>
        {late && (
          <F label="Reason for late entry *" hint={lateLength >= MIN_REASON_LENGTH ? undefined : `The fill was more than a day ago. At least ${MIN_REASON_LENGTH} characters (${lateLength}/${MIN_REASON_LENGTH}).`}>
            <Input.TextArea rows={2} value={lateReason} onChange={(e) => setLateReason(e.target.value)} maxLength={500} />
          </F>
        )}
        <div className="grid grid-cols-3 gap-3">
          <F label="Units filled *"><InputNumber value={filled} onChange={(v) => { setFilled(v); if (v != null && rejected != null) setIncubated(Math.max(0, v - rejected)); }} min={1} precision={0} className="w-full" /></F>
          <F label="Units rejected *"><InputNumber value={rejected} onChange={(v) => { setRejected(v); if (filled != null && v != null) setIncubated(Math.max(0, filled - v)); }} min={0} precision={0} className="w-full" /></F>
          <F label="Units incubated *" hint={integral != null && integral >= 0 ? `Must equal ${integral} (filled minus rejected).` : undefined}>
            <InputNumber value={incubated} onChange={setIncubated} min={0} precision={0} className="w-full" status={incubated != null && integral != null && incubated !== integral ? 'error' : undefined} />
          </F>
        </div>
        {tooFew && (
          <F label={`Justification for fewer than ${minUnits} units *`} hint={justLength >= MIN_REASON_LENGTH ? undefined : `At least ${MIN_REASON_LENGTH} characters (${justLength}/${MIN_REASON_LENGTH}). For example, a commercial batch size below ${minUnits}.`}>
            <Input.TextArea rows={2} value={justification} onChange={(e) => setJustification(e.target.value)} maxLength={500} />
          </F>
        )}
        <F label="Incubation"><Input value={incubation} onChange={(e) => setIncubation(e.target.value)} maxLength={200} placeholder="For example: 7 days at 20–25 °C, then 7 days at 30–35 °C" /></F>
        <F label="Worst case simulated"><Input.TextArea rows={2} value={worstCase} onChange={(e) => setWorstCase(e.target.value)} maxLength={500} placeholder="For example: maximum line speed, longest hold time, maximum number of people" /></F>
        <F label="Interventions" hint="Each intervention performed during the run. Type one and press Enter.">
          <Select mode="tags" value={interventions} onChange={setInterventions} className="w-full" open={false} suffixIcon={null} placeholder="For example: stopper bowl refill" />
        </F>
        {problem && <div className="text-[12px] text-amber-700">{problem}</div>}
      </div>
    </Modal>
  );
}

function ReadDialog({ run, onClose }: { run: MediaFill | null; onClose: () => void }) {
  const { message } = App.useApp();
  const readMut = useReadMediaFill();
  const [contaminated, setContaminated] = useState<number | null>(null);
  const [deviation, setDeviation] = useState('');
  useEffect(() => { if (run) { setContaminated(null); setDeviation(''); } }, [run]);

  const failed = contaminated != null && contaminated > 0;
  const tooMany = contaminated != null && !!run && contaminated > run.units_incubated;
  const valid = contaminated != null && Number.isInteger(contaminated) && !tooMany && (!failed || deviation.trim().length > 0);

  const onSign = async (v: SignValues) => {
    if (!run || !valid || contaminated == null) return;
    try {
      const m = await readMut.mutateAsync({ id: run.id, contaminated, deviation_ref: deviation.trim() || null, ...v });
      if (m.status === 'FAILED') message.warning(`Media fill ${m.code} failed. The line is not qualified.`, 6);
      else message.success(`Media fill ${m.code} passed`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <SignDialog
      open={!!run}
      title={`Read media fill ${run?.code ?? ''}`}
      description={run ? `${run.line} · ${run.units_incubated} units incubated since ${formatDate(run.started_on)}. Any contaminated unit fails the run.` : undefined}
      confirmLabel={failed ? 'Sign & fail run' : 'Sign & record reading'}
      danger={failed}
      confirmDisabled={!valid}
      loading={readMut.isPending}
      onCancel={onClose}
      onConfirm={onSign}
    >
      <F label="Contaminated units *" hint={tooMany ? <span className="text-red-600">Cannot exceed the {run?.units_incubated} units incubated.</span> : failed ? <span className="text-red-700">The run fails and the line loses its qualification.</span> : undefined}>
        <InputNumber value={contaminated} onChange={setContaminated} min={0} precision={0} status={tooMany ? 'error' : undefined} style={{ width: 200 }} />
      </F>
      {failed && (
        <F label="Deviation number *" hint="A failed media fill needs the number of the deviation raised for it.">
          <Input value={deviation} onChange={(e) => setDeviation(e.target.value)} maxLength={60} placeholder="For example: DEV-2026-021" />
        </F>
      )}
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 pt-1">Your signature</div>
    </SignDialog>
  );
}
