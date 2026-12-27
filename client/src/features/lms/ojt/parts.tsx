// Small pieces shared by the on-the-job training screens.
import { Select } from 'antd';
import { ShieldAlert } from 'lucide-react';
import { StatusTag } from '@/components/record/RecordParts';
import { STATUS, useOptions, type NamedOption, type OjtStatus, type Progress } from './api';

export function OjtStatusTag({ status }: { status: OjtStatus }) {
  const s = STATUS[status] ?? { label: status, tone: 'neutral' as const };
  return <StatusTag tone={s.tone}>{s.label}</StatusTag>;
}

export function GxpTag() {
  return <StatusTag tone="warn" title="A GxP-critical task: the person must be qualified before working alone"><ShieldAlert size={11} />GxP critical</StatusTag>;
}

/** n of N performances, as two short bars: supervised observations, then independent demonstrations. */
export function ProgressBars({ p, compact }: { p: Progress; compact?: boolean }) {
  const bar = (label: string, done: number, need: number) => {
    if (!need) return null;
    const got = Math.min(done, need);
    return (
      <div className="min-w-0" title={`${label}: ${got} of ${need} passed and acknowledged`}>
        <div className="flex items-baseline justify-between gap-2 text-[11px] text-gray-600"><span className="truncate">{label}</span><span className="shrink-0 font-medium tabular-nums text-gray-900">{got}/{need}</span></div>
        <div className="mt-0.5 h-1.5 rounded bg-gray-100"><span className={`block h-full rounded ${got >= need ? 'bg-emerald-600' : 'bg-blue-600'}`} style={{ width: `${(got / need) * 100}%` }} /></div>
      </div>
    );
  };
  return (
    <div className={compact ? 'w-44 space-y-1' : 'grid grid-cols-1 gap-3 sm:grid-cols-2'}>
      {bar(compact ? 'Observed' : 'Supervised observations', p.observations, p.required.observations)}
      {bar(compact ? 'Independent' : 'Independent demonstrations', p.demonstrations, p.required.demonstrations)}
    </div>
  );
}

const optionLabel = (o: NamedOption) => o.name ?? [o.number, o.title].filter(Boolean).join(' · ');

/** Pick several from one of the look-up lists. `fallback` names ids chosen earlier that the list no longer returns. */
export function MultiPick({ kind, value, onChange, placeholder, known, disabled }: {
  kind: 'users' | 'courses' | 'documents' | 'roles'; value: string[]; onChange: (ids: string[]) => void; placeholder: string;
  known?: { id: string; label: string }[]; disabled?: boolean;
}) {
  const { data, isLoading } = useOptions(kind, !disabled);
  if (data && !data.available) {
    return <p className="rounded border border-gray-200 bg-gray-50 px-3 py-2 text-[12px] text-gray-600">This list is not available to you{value.length ? `; ${value.length} already chosen ${value.length === 1 ? 'is' : 'are'} kept` : ''}.</p>;
  }
  const opts = (data?.data ?? []).map((o) => ({ value: o.id, label: optionLabel(o) }));
  for (const k of known ?? []) if (value.includes(k.id) && !opts.some((o) => o.value === k.id)) opts.push({ value: k.id, label: k.label });
  return <Select mode="multiple" allowClear className="w-full" disabled={disabled} loading={isLoading} placeholder={placeholder} value={value} onChange={onChange} options={opts} optionFilterProp="label" maxTagCount="responsive" />;
}

export function SinglePick({ kind, value, onChange, placeholder, allowClear = true, size }: {
  kind: 'users' | 'roles' | 'departments' | 'tasks'; value?: string | null; onChange: (id: string | null, option: NamedOption | null) => void; placeholder: string; allowClear?: boolean; size?: 'small';
}) {
  const { data, isLoading } = useOptions(kind);
  const rows = data?.data ?? [];
  return (
    <Select showSearch allowClear={allowClear} size={size} className="w-full" loading={isLoading} placeholder={placeholder} aria-label={placeholder} value={value ?? undefined} optionFilterProp="label"
      onChange={(v) => onChange(v ?? null, rows.find((o) => o.id === v) ?? null)} options={rows.map((o) => ({ value: o.id, label: optionLabel(o) }))} />
  );
}

/** Empty state with the first action. */
export function EmptyState({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
      <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-gray-600">{text}</p>
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}
