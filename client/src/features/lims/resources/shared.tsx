/** Small pieces shared by the Lab Resources pages. */
import type { ReactNode } from 'react';
import { Input, Select } from 'antd';
import { Search } from 'lucide-react';
import type { Dayjs } from 'dayjs';

export function extractErr(err: unknown, fallback = 'Operation failed'): string {
  return (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? fallback;
}

/** The machine-readable refusal code the server sends with an error, if any. */
export function extractErrCode(err: unknown): string | undefined {
  return (err as { response?: { data?: { error?: { details?: { code?: string } } } } })?.response?.data?.error?.details?.code;
}

export function F({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label className="block text-[11px] font-medium text-gray-600 mb-1">{label}</label>
      {children}
      {hint && <div className="mt-1 text-[11px] text-gray-500">{hint}</div>}
    </div>
  );
}

type Tone = 'green' | 'amber' | 'red' | 'blue' | 'gray';
const TONE: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  gray: 'bg-gray-100 text-gray-600 border-gray-200',
};

export interface StatusMeta {
  label: string;
  tone: Tone;
}

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border whitespace-nowrap ${TONE[tone]}`}>{children}</span>;
}

/** Status badge plus an "Expired" badge whenever the server says the item is past its date. */
export function StatusCell<S extends string>({ status, meta, expired }: { status: S; meta: Record<S, StatusMeta>; expired?: boolean }) {
  const m = meta[status] ?? { label: status, tone: 'gray' as Tone };
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      <Pill tone={m.tone}>{m.label}</Pill>
      {expired && <Pill tone="red">Expired</Pill>}
    </span>
  );
}

export const statusOptions = <S extends string>(meta: Record<S, StatusMeta>) =>
  (Object.keys(meta) as S[]).map((value) => ({ value, label: meta[value].label }));

/** Page title + search box + status filter + primary action, in the LIMS list-page layout. */
export function ListHeader({
  icon, title, subtitle, search, onSearch, searchPlaceholder, status, onStatus, statuses, action,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  search?: string;
  onSearch?: (v: string) => void;
  searchPlaceholder?: string;
  status?: string;
  onStatus?: (v: string | undefined) => void;
  statuses?: { value: string; label: string }[];
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">{icon}{title}</h1>
        <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        {onSearch && (
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none z-10" />
            <Input placeholder={searchPlaceholder ?? 'Search…'} value={search} onChange={(e) => onSearch(e.target.value)} className="pl-9" style={{ width: 240 }} allowClear />
          </div>
        )}
        {onStatus && statuses && (
          <Select
            value={status}
            onChange={(v) => onStatus(v || undefined)}
            allowClear
            placeholder="All statuses"
            style={{ width: 180 }}
            options={statuses}
          />
        )}
        {action}
      </div>
    </div>
  );
}

/** The date pickers hold a calendar day; send the end of that day so "expires on" includes the day itself. */
export const endOfDayIso = (d: Dayjs): string => d.endOf('day').toISOString();
export const startOfDayIso = (d: Dayjs): string => d.startOf('day').toISOString();

/** Quantities are stored to three decimals; trim the float noise for display. */
export const fmtQty = (n: number | null | undefined, unit?: string | null): string =>
  n == null ? '—' : `${Math.round(n * 1000) / 1000}${unit ? ` ${unit}` : ''}`;

export const EMPTY = (text: string) => ({ emptyText: <div className="py-8 text-sm text-gray-400">{text}</div> });
