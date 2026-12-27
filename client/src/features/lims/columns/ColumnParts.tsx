// Small pieces shared by the column list, the column page and the testing panel.
import { AlertTriangle, Activity, Lock } from 'lucide-react';
import { StatusTag } from '@/components/record/RecordParts';
import { STATUS, lifeTone, type Column } from './api';

const BAR = { good: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-red-500', info: 'bg-blue-500', neutral: 'bg-gray-400' } as const;
const TEXT = { good: 'text-gray-600', warn: 'text-amber-700', bad: 'text-red-700', info: 'text-gray-600', neutral: 'text-gray-500' } as const;

/** One bar of the life gauge: a value against its limit, with the percentage in words as well as colour. */
export function LifeBar({ label, value, limit, pct, tone, unit }: { label: string; value: number; limit: number | null; pct: number | null; tone: keyof typeof BAR; unit: string }) {
  const shown = Math.min(100, pct ?? 0);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="text-gray-600">{label}</span>
        <span className="tabular-nums text-gray-700">{value.toLocaleString('en-GB')}{limit ? ` of ${limit.toLocaleString('en-GB')}` : ''} {unit}{pct !== null && <span className={`ml-1.5 font-semibold ${TEXT[tone]}`}>{pct}%</span>}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown} aria-label={`${label}: ${pct ?? 0}% of the limit`}>
        <div className={`h-full rounded-full ${BAR[tone]}`} style={{ width: `${shown}%` }} />
      </div>
    </div>
  );
}

const barTone = (pct: number | null, warnPct: number): keyof typeof BAR => ((pct ?? 0) >= 100 ? 'bad' : (pct ?? 0) >= warnPct ? 'warn' : 'good');

/** Injections and age against their limits. */
export function LifeGauge({ column, warnPct = 90, compact }: { column: Column; warnPct?: number; compact?: boolean }) {
  const l = column.life;
  if (compact) {
    const byAge = (l.age_pct ?? 0) > (l.injection_pct ?? 0);
    return byAge
      ? <LifeBar label="Age" value={l.age_months ?? 0} limit={column.max_age_months} pct={l.age_pct} tone={lifeTone(l)} unit="months" />
      : <LifeBar label="Injections" value={column.injections} limit={column.max_injections} pct={l.injection_pct} tone={lifeTone(l)} unit="" />;
  }
  return (
    <div className="space-y-3">
      <LifeBar label="Injections" value={column.injections} limit={column.max_injections} pct={l.injection_pct} tone={barTone(l.injection_pct, warnPct)} unit="" />
      <LifeBar label="Age" value={l.age_months ?? 0} limit={column.max_age_months} pct={l.age_pct} tone={barTone(l.age_pct, warnPct)} unit="months" />
    </div>
  );
}

/** Status of a column with the flags that matter beside it. */
export function ColumnTags({ column }: { column: Pick<Column, 'status' | 'life' | 'performance_flagged' | 'performance_reasons' | 'is_dedicated' | 'dedicated_to'> }) {
  const s = STATUS[column.status] ?? { label: column.status, tone: 'neutral' as const };
  const live = column.status !== 'RETIRED';
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <StatusTag tone={s.tone}>{s.label}</StatusTag>
      {live && column.life.exceeded && <StatusTag tone="bad" title={column.life.reasons.join('; ')}><AlertTriangle size={11} aria-hidden />End of life</StatusTag>}
      {live && column.life.warning && <StatusTag tone="warn" title={column.life.reasons.join('; ')}><AlertTriangle size={11} aria-hidden />End of life near</StatusTag>}
      {live && column.performance_flagged && <StatusTag tone="bad" title={column.performance_reasons.join('; ')}><Activity size={11} aria-hidden />Performance flagged</StatusTag>}
      {column.is_dedicated && <StatusTag tone="info" title={column.dedicated_to.join('; ')}><Lock size={11} aria-hidden />Dedicated</StatusTag>}
    </span>
  );
}
