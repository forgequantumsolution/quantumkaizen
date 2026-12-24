import { useMemo, useState, type ReactNode } from 'react';
import { App, Button, Input, InputNumber, Modal, Radio, Select, Spin } from 'antd';
import { Calculator, Lock, Plus, X } from 'lucide-react';
import ReasonDialog from './ReasonDialog';
import { F, extractErr, extractErrCode } from './resources/shared';
import {
  useCalcKinds, useCalcFormulas, useCalculateResult, usableFormulas, formulaLabel,
  type CalcColumn, type CalcField, type CalcFormula, type CalcKindDef, type CalcRecord, type CalculateResponse,
} from '@/lib/api/calcFormulas';
import { EVALUATION_BADGE, EVALUATION_LABELS, acceptanceText, type Evaluation, type Result, type SampleTest } from '@/lib/api/testing';

type Values = Record<string, unknown>;
type Row = Record<string, number | string | null>;

const fixed = (n: number, decimals: number): string => (Number.isFinite(n) ? n.toFixed(Math.max(0, Math.min(20, decimals))) : String(n));
const plain = (n: number): string => String(Number(n.toPrecision(10)));

const emptyRow = (f: CalcField): Row =>
  Object.fromEntries((f.columns ?? []).map((c) => [c.key, c.type === 'text' ? '' : c.initial ?? null]));

/** A fresh form for a kind, or the form a saved record was calculated from. */
function initialValues(def: CalcKindDef, result: Pick<Result, 'min_value'>, from?: CalcRecord | null): Values {
  const saved = from && from.kind === def.kind ? from.inputs : null;
  const out: Values = {};
  for (const f of def.fields) {
    const v = saved?.[f.key];
    if (f.kind === 'number') {
      // An optional number left out of a saved record stays empty.
      out[f.key] = saved ? (typeof v === 'number' ? v : null) : f.initial ?? null;
      if (f.fromSpec === 'lower' && result.min_value != null) out[f.key] = result.min_value;
    } else if (f.kind === 'choice') {
      out[f.key] = typeof v === 'string' ? v : undefined;
    } else if (f.kind === 'list') {
      out[f.key] = Array.isArray(v) ? [...v] : Array<number | null>(f.counts?.[0] ?? Math.max(f.minCount ?? 1, 1)).fill(null);
    } else {
      out[f.key] = Array.isArray(v) ? v.map((r) => ({ ...(r as Row) })) : Array.from({ length: Math.max(f.minCount ?? 1, 1) }, () => emptyRow(f));
    }
  }
  return out;
}

/** The request inputs: an optional number left empty is left out, never sent as "" or 0. */
function buildInputs(def: CalcKindDef, values: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of def.fields) {
    const v = values[f.key];
    if (f.kind === 'number') { if (typeof v === 'number') out[f.key] = v; }
    else if (f.kind === 'choice') { if (typeof v === 'string' && v) out[f.key] = v; }
    else if (f.kind === 'list') out[f.key] = Array.isArray(v) ? v : [];
    else out[f.key] = (Array.isArray(v) ? (v as Row[]) : []).map((row) =>
      Object.fromEntries((f.columns ?? []).map((c) => [c.key, c.type === 'text' ? String(row[c.key] ?? '').trim() : row[c.key] ?? null])));
  }
  return out;
}

const withUnit = (label: string, unit?: string) => (unit ? `${label} (${unit})` : label);

function EvaluationTag({ evaluation }: { evaluation: string }) {
  const e = evaluation as Evaluation;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${EVALUATION_BADGE[e] ?? EVALUATION_BADGE.PENDING}`}>
      {EVALUATION_LABELS[e] ?? evaluation}
    </span>
  );
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-3">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 mb-1.5">{title}</div>
      {children}
    </div>
  );
}

/** Equation, legend and reference of a kind of calculation. */
export function EquationBlock({ equation, legend, reference }: { equation?: string | null; legend?: string | null; reference?: string | null }) {
  return (
    <Box title="Equation">
      <div className="font-mono text-[12px] text-gray-900 break-words">{equation ?? '—'}</div>
      {legend && <div className="mt-1.5 text-[11px] text-gray-600 leading-relaxed">{legend}</div>}
      {reference && <div className="mt-1.5 text-[11px] text-gray-500">Reference: {reference}</div>}
    </Box>
  );
}

/** Steps, unrounded and reported value of a calculation. */
function OutcomeBlock({ record, evaluation, nextStage, roundingRule, unit }: {
  record: CalcRecord; evaluation?: string; nextStage?: string | null; roundingRule?: string; unit?: string | null;
}) {
  return (
    <Box title="Calculation">
      {record.steps.length > 0 && (
        <table className="w-full text-[12px] mb-2">
          <tbody>
            {record.steps.map((s, i) => (
              <tr key={i} className="border-b border-gray-100 last:border-0">
                <td className="py-1 pr-3 text-gray-600">{s.label}</td>
                <td className="py-1 text-right font-mono text-gray-900">{s.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <div className="text-[11px] text-gray-500">Unrounded</div>
          <div className="font-mono text-[13px] text-gray-800">{plain(record.unrounded)}</div>
        </div>
        <div className="text-right">
          <div className="text-[11px] text-gray-500">Reported value ({record.decimals} decimal{record.decimals === 1 ? '' : 's'})</div>
          <div className="flex items-center justify-end gap-2">
            <span className="font-mono text-lg font-semibold text-gray-900">{fixed(record.rounded, record.decimals)}{unit ? ` ${unit}` : ''}</span>
            {evaluation && <EvaluationTag evaluation={evaluation} />}
          </div>
        </div>
      </div>
      {(record.stage || record.complies !== undefined) && (
        <div className="mt-2 text-[12px] text-gray-700">
          {record.stage && <span>{record.stage}</span>}
          {record.stage && record.complies !== undefined && ' · '}
          {record.complies !== undefined && (
            <span className={record.complies ? 'text-emerald-700 font-medium' : 'text-red-700 font-medium'}>
              {record.complies ? 'Acceptance rule met' : 'Acceptance rule not met'}
            </span>
          )}
        </div>
      )}
      {nextStage && (
        <div className="mt-2 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12px] text-amber-800">
          {nextStage} The result cannot be saved until then.
        </div>
      )}
      {roundingRule && <div className="mt-2 text-[10px] text-gray-400 leading-snug">{roundingRule}</div>}
    </Box>
  );
}

/** The raw data a saved calculation was made from. */
function InputsBlock({ record, def }: { record: CalcRecord; def?: CalcKindDef }) {
  const fields: CalcField[] = def?.fields ?? Object.keys(record.inputs).map((key) => ({
    key, label: key,
    kind: Array.isArray(record.inputs[key]) ? (typeof (record.inputs[key] as unknown[])[0] === 'object' ? 'rows' : 'list') : 'number',
  }));
  const constants = Object.entries(record.constants ?? {});
  return (
    <Box title="Raw data entered">
      <table className="w-full text-[12px]">
        <tbody>
          {fields.filter((f) => record.inputs[f.key] !== undefined).map((f) => {
            const v = record.inputs[f.key];
            let shown: ReactNode;
            if (f.kind === 'rows' && Array.isArray(v)) {
              const cols: CalcColumn[] = f.columns ?? Object.keys((v[0] as Row) ?? {}).map((key) => ({ key, label: key }));
              shown = (
                <table className="ml-auto text-[11px]">
                  <thead><tr>{cols.map((c) => <th key={c.key} className="px-2 py-0.5 text-right font-medium text-gray-500">{withUnit(c.label, c.unit)}</th>)}</tr></thead>
                  <tbody>{(v as Row[]).map((row, i) => <tr key={i}>{cols.map((c) => <td key={c.key} className="px-2 py-0.5 text-right font-mono">{String(row[c.key] ?? '—')}</td>)}</tr>)}</tbody>
                </table>
              );
            } else if (Array.isArray(v)) shown = <span className="font-mono">{v.join(', ')}</span>;
            else if (f.kind === 'choice') shown = f.choices?.find((c) => c.value === v)?.label ?? String(v);
            else shown = <span className="font-mono">{String(v)}{f.unit ? ` ${f.unit}` : ''}</span>;
            return (
              <tr key={f.key} className="border-b border-gray-100 last:border-0 align-top">
                <td className="py-1 pr-3 text-gray-600">{f.label}{Array.isArray(v) && f.kind !== 'rows' && f.unit ? ` (${f.unit})` : ''}</td>
                <td className="py-1 text-right text-gray-900">{shown}</td>
              </tr>
            );
          })}
          {constants.map(([key, value]) => {
            const c = def?.constants.find((x) => x.key === key);
            return (
              <tr key={`const-${key}`} className="border-b border-gray-100 last:border-0">
                <td className="py-1 pr-3 text-gray-600">{c?.label ?? key} <span className="text-gray-400">(formula constant)</span></td>
                <td className="py-1 text-right font-mono text-gray-900">{value}{c?.unit ? ` ${c.unit}` : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Box>
  );
}

/** Read-only view of a stored calculation: formula version, inputs, steps, unrounded and reported value. */
export function CalcRecordModal({ open, onClose, record, subject }: { open: boolean; onClose: () => void; record: CalcRecord; subject?: string }) {
  const { data: kinds } = useCalcKinds({ enabled: open });
  const def = kinds?.data.find((k) => k.kind === record.kind);
  return (
    <Modal
      title={<span className="flex items-center gap-2"><Calculator size={15} className="text-gray-500" />{record.code} v{record.version}{subject ? ` · ${subject}` : ''}</span>}
      open={open} onCancel={onClose} centered destroyOnClose width={640}
      footer={<Button onClick={onClose}>Close</Button>}
      styles={{ body: { maxHeight: '70vh', overflowY: 'auto' } }}
    >
      <div className="space-y-3">
        <div className="text-sm text-gray-700">{record.name}</div>
        {def && <EquationBlock equation={def.equation} legend={def.legend} reference={def.reference} />}
        <InputsBlock record={record} def={def} />
        <OutcomeBlock record={record} roundingRule={kinds?.rounding_rule} />
      </div>
    </Modal>
  );
}

/** Small "Calculated · CALC-ASSAY v1" tag that opens the stored calculation. */
export function CalcTag({ record, label, subject }: { record: CalcRecord; label?: string | null; subject?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        title="Show the calculation"
        className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded border bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 whitespace-nowrap"
      >
        <Calculator size={10} />Calculated · {label || `${record.code} v${record.version}`}
      </button>
      {open && <CalcRecordModal open onClose={() => setOpen(false)} record={record} subject={subject} />}
    </>
  );
}

/** "Calculate" button for one result row; owns the dialog. */
export function CalcAction({ test, result, primary }: { test: SampleTest; result: Result; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="small" type={primary ? 'primary' : 'default'} ghost={primary} icon={<Calculator size={12} />} onClick={() => setOpen(true)}>
        {result.calc_record ? 'Recalculate' : 'Calculate'}
      </Button>
      {open && <CalcDialog open onClose={() => setOpen(false)} test={test} result={result} />}
    </>
  );
}

interface CalcDialogProps {
  open: boolean;
  onClose: () => void;
  test: SampleTest;
  result: Result;
}

/**
 * Calculate one result from raw data. The analyst previews the steps and the
 * rounded value first; only a previewed calculation can be saved.
 */
export default function CalcDialog({ open, onClose, test, result }: CalcDialogProps) {
  const { data: kinds, isLoading: kindsLoading } = useCalcKinds({ enabled: open });
  const { data: formulas, isLoading: formulasLoading } = useCalcFormulas({ status: 'APPROVED' }, { enabled: open });
  const usable = useMemo(() => usableFormulas(formulas?.data ?? [], test.method_id), [formulas, test.method_id]);
  const ready = !!kinds && !!formulas;

  return (
    <Modal
      title={<span className="flex items-center gap-2"><Calculator size={15} className="text-gray-500" />Calculate — {result.analyte_name}</span>}
      open={open} onCancel={onClose} centered destroyOnClose width={780} footer={null} maskClosable={false}
    >
      {kindsLoading || formulasLoading || !ready ? (
        <div className="flex items-center justify-center py-16"><Spin /></div>
      ) : usable.options.length === 0 ? (
        <div className="py-8 text-sm text-gray-500 text-center">No approved calculation formula can be used for this test.</div>
      ) : (
        <CalcForm
          key={result.id} kinds={kinds.data} roundingRule={kinds.rounding_rule}
          required={usable.required} options={usable.options} test={test} result={result} onClose={onClose}
        />
      )}
    </Modal>
  );
}

function CalcForm({ kinds, roundingRule, required, options, test, result, onClose }: {
  kinds: CalcKindDef[]; roundingRule: string; required: CalcFormula | null; options: CalcFormula[];
  test: SampleTest; result: Result; onClose: () => void;
}) {
  const { message } = App.useApp();
  const previewMut = useCalculateResult(result.id);
  const saveMut = useCalculateResult(result.id);
  const saved = result.calc_record ?? null;
  const defOf = (f: CalcFormula | undefined) => kinds.find((k) => k.kind === f?.kind);

  // Re-opened on a calculated result: start from the formula and the raw data it was calculated with.
  const [formulaId, setFormulaId] = useState<string | undefined>(() =>
    (required
      ?? options.find((f) => saved?.formulaId === f.id)
      ?? options.find((f) => saved && f.code === saved.code)
      ?? (options.length === 1 ? options[0] : undefined))?.id);
  const formula = options.find((f) => f.id === formulaId);
  const def = defOf(formula);

  const [values, setValues] = useState<Values>(() => (def ? initialValues(def, result, saved) : {}));
  const [preview, setPreview] = useState<{ outcome: CalculateResponse; inputs: Record<string, unknown>; formulaId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reasonOpen, setReasonOpen] = useState(false);

  const change = (key: string, v: unknown) => { setValues((p) => ({ ...p, [key]: v })); setPreview(null); setError(null); };

  const pickFormula = (id: string) => {
    const next = options.find((f) => f.id === id);
    const nextDef = defOf(next);
    setFormulaId(id);
    if (nextDef && nextDef.kind !== def?.kind) setValues(initialValues(nextDef, result, saved));
    setPreview(null); setError(null);
  };

  const calculate = async () => {
    if (!formula || !def) return;
    const inputs = buildInputs(def, values);
    setError(null);
    try {
      const outcome = await previewMut.mutateAsync({ formula_id: formula.id, inputs, preview: true });
      setPreview({ outcome, inputs, formulaId: formula.id });
    } catch (e) {
      setPreview(null);
      setError(extractErr(e, 'The calculation failed'));
    }
  };

  // Saves exactly what was previewed.
  const save = async (changeReason?: string) => {
    if (!preview) return;
    setError(null);
    try {
      const res = await saveMut.mutateAsync({ formula_id: preview.formulaId, inputs: preview.inputs, ...(changeReason ? { change_reason: changeReason } : {}) });
      message.success(`Result saved: ${fixed(res.record.rounded, res.record.decimals)}${result.unit ? ` ${result.unit}` : ''}`);
      setReasonOpen(false);
      onClose();
    } catch (e) {
      // A saved value is being replaced: ask for the reason and try again.
      if (extractErrCode(e) === 'CHANGE_REASON_REQUIRED' && !changeReason) { setReasonOpen(true); return; }
      setReasonOpen(false);
      setError(extractErr(e, 'The result could not be saved'));
    }
  };

  const nextStage = preview?.outcome.next_stage ?? null;
  const constants = Object.entries(formula?.constants ?? {});

  return (
    <div>
      <div className="space-y-3 max-h-[66vh] overflow-y-auto pr-1">
        <div className="text-[12px] text-gray-600">
          {test.test_name}{test.method_name ? ` · ${test.method_name}` : ''} · Acceptance: {acceptanceText(result)}
        </div>

        <F
          label="Formula *"
          hint={required
            ? <span className="inline-flex items-center gap-1"><Lock size={10} />Required for this test's method. The result cannot be typed in by hand.</span>
            : 'Approved formulas that are not bound to a particular method.'}
        >
          <Select
            className="w-full" value={formulaId} onChange={pickFormula} disabled={!!required} placeholder="Select a formula"
            options={options.map((f) => ({ value: f.id, label: `${formulaLabel(f)} — ${f.name}` }))}
          />
        </F>

        {formula && def && (
          <>
            <EquationBlock equation={def.equation} legend={def.legend} reference={def.reference} />
            {constants.length > 0 && (
              <div className="text-[11px] text-gray-600">
                Formula constants: {constants.map(([k, v]) => {
                  const c = def.constants.find((x) => x.key === k);
                  return `${c?.label ?? k} = ${v}${c?.unit ? ` ${c.unit}` : ''}`;
                }).join(' · ')}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {def.fields.map((f) => (
                <div key={f.key} className={f.kind === 'number' || f.kind === 'choice' ? '' : 'sm:col-span-2'}>
                  <FieldInput field={f} value={values[f.key]} onChange={(v) => change(f.key, v)} specLower={result.min_value} />
                </div>
              ))}
            </div>
          </>
        )}

        {error && <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</div>}

        {preview
          ? <OutcomeBlock record={preview.outcome.record} evaluation={preview.outcome.evaluation} nextStage={nextStage} roundingRule={roundingRule} unit={result.unit} />
          : <div className="text-[10px] text-gray-400 leading-snug">{roundingRule}</div>}
      </div>

      <div className="mt-4 flex items-center justify-end gap-2">
        {!preview && formula && <span className="mr-auto text-[11px] text-gray-500">Calculate first; the result can be saved once you have seen it.</span>}
        <Button onClick={onClose} disabled={saveMut.isPending}>Cancel</Button>
        <Button icon={<Calculator size={13} />} onClick={calculate} loading={previewMut.isPending} disabled={!formula || !def || saveMut.isPending}>Calculate</Button>
        <Button type="primary" onClick={() => void save()} loading={saveMut.isPending && !reasonOpen} disabled={!preview || !!nextStage || previewMut.isPending}>Save result</Button>
      </div>

      <ReasonDialog
        open={reasonOpen}
        title="Reason for changing a saved result"
        description="This calculation replaces a value that was already saved. The earlier value is kept in the history together with this reason."
        reasonLabel="Reason for change *"
        placeholder="For example: wrong standard weight entered, corrected against the balance printout"
        confirmLabel="Save result"
        loading={saveMut.isPending}
        onCancel={() => setReasonOpen(false)}
        onConfirm={(reason) => void save(reason)}
      />
    </div>
  );
}

// The number boxes carry no min/max on purpose: antd would silently clamp a typed value.
// The server checks every value and says which one is out of range.
function FieldInput({ field: f, value, onChange, specLower }: { field: CalcField; value: unknown; onChange: (v: unknown) => void; specLower: number | null }) {
  if (f.kind === 'number') {
    const label = `${f.label}${f.optional ? ' (optional)' : ' *'}`;
    const locked = f.fromSpec === 'lower' && specLower != null;
    return (
      <F label={label} hint={locked ? `${f.hint ? `${f.hint}. ` : ''}Taken from the specification, cannot be changed.` : f.hint}>
        <InputNumber
          className="w-full" value={(value as number | null) ?? null} onChange={(v) => onChange(v ?? null)}
          disabled={locked} addonAfter={f.unit}
        />
      </F>
    );
  }

  if (f.kind === 'choice') {
    return (
      <F label={`${f.label} *`} hint={f.hint}>
        <Radio.Group
          value={value as string | undefined} onChange={(e) => onChange(e.target.value)}
          options={(f.choices ?? []).map((c) => ({ value: c.value, label: c.label }))}
        />
      </F>
    );
  }

  if (f.kind === 'list') {
    const list = (Array.isArray(value) ? value : []) as (number | null)[];
    const resize = (n: number) => onChange(Array.from({ length: n }, (_, i) => list[i] ?? null));
    const setAt = (i: number, v: number | null) => onChange(list.map((x, idx) => (idx === i ? v : x)));
    const min = Math.max(f.minCount ?? 1, 1);
    return (
      <F label={`${withUnit(f.label, f.unit)} *`} hint={f.hint}>
        {f.counts && (
          <div className="mb-2 flex items-center gap-2">
            <span className="text-[11px] text-gray-500">Number of values</span>
            <Radio.Group size="small" optionType="button" buttonStyle="solid" value={list.length} onChange={(e) => resize(e.target.value)}
              options={f.counts.map((n) => ({ value: n, label: String(n) }))} />
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {list.map((v, i) => (
            <div key={i} className="flex items-center gap-1">
              <InputNumber size="small" className="w-full" value={v} onChange={(x) => setAt(i, x ?? null)} prefix={<span className="text-[10px] text-gray-400">{i + 1}</span>} />
              {!f.counts && list.length > min && (
                <button type="button" aria-label={`Remove value ${i + 1}`} className="text-gray-400 hover:text-red-600" onClick={() => onChange(list.filter((_, idx) => idx !== i))}><X size={13} /></button>
              )}
            </div>
          ))}
        </div>
        {!f.counts && list.length < (f.maxCount ?? 100) && (
          <Button size="small" type="dashed" className="mt-2" icon={<Plus size={12} />} onClick={() => onChange([...list, null])}>Add value</Button>
        )}
      </F>
    );
  }

  // rows
  const rows = (Array.isArray(value) ? value : []) as Row[];
  const cols = f.columns ?? [];
  const min = Math.max(f.minCount ?? 1, 1);
  const setCell = (i: number, key: string, v: number | string | null) => onChange(rows.map((r, idx) => (idx === i ? { ...r, [key]: v } : r)));
  return (
    <F label={`${f.label} *`} hint={f.hint}>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[11px] text-gray-500">
            <th className="py-1 pr-2 w-8 font-medium">#</th>
            {cols.map((c) => <th key={c.key} className="py-1 px-1 font-medium">{withUnit(c.label, c.unit)}</th>)}
            <th className="w-6" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              <td className="py-1 pr-2 text-[11px] text-gray-400">{i + 1}</td>
              {cols.map((c) => (
                <td key={c.key} className="py-1 px-1">
                  {c.type === 'text'
                    ? <Input size="small" value={String(row[c.key] ?? '')} maxLength={80} onChange={(e) => setCell(i, c.key, e.target.value)} />
                    : <InputNumber size="small" className="w-full" value={(row[c.key] as number | null) ?? null} onChange={(v) => setCell(i, c.key, v ?? null)} />}
                </td>
              ))}
              <td className="py-1 pl-1 text-right">
                {rows.length > min && (
                  <button type="button" aria-label={`Remove row ${i + 1}`} className="text-gray-400 hover:text-red-600" onClick={() => onChange(rows.filter((_, idx) => idx !== i))}><X size={13} /></button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length < (f.maxCount ?? 100) && (
        <Button size="small" type="dashed" className="mt-1" icon={<Plus size={12} />} onClick={() => onChange([...rows, emptyRow(f)])}>Add row</Button>
      )}
    </F>
  );
}
