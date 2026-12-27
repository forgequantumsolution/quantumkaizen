// Dashboard kit: the widgets every module dashboard is built from, so the
// boards look and read the same across LIMS, CAPA, DMS, Training, Risk and the
// rest. A board is, top to bottom: a KPI strip, status / ageing / alerts, trend
// charts. Boards are charts only: the compliance figures are drawn by
// SnapshotChart, and no board carries a table or a text list.
//
// Charts are recharts; pass a chart element to <Chart>. Colours: SERIES_1 and
// SERIES_2 (then VIOLET) name categories; GOOD / WARN / BAD are reserved for
// states and always appear with a legend or a word, never colour alone.
import { useState, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Segmented } from 'antd';
import { AlertOctagon, AlertTriangle, ArrowRight, CheckCircle2, Info, ListChecks, ShieldCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis, LabelList } from 'recharts';

export const SERIES_1 = '#257de0';
export const SERIES_2 = '#f47230';
export const VIOLET = '#6a4ce2';
export const GOOD = '#008a17';
export const WARN = '#f2a600';
export const BAD = '#ec4647';
export const NEUTRAL = '#9ca3af';
/** Tick style for chart axes. */
export const AXIS = { fontSize: 11, fill: '#6b7280' } as const;
/** Spread onto a recharts <Tooltip>. */
export const TIP = { contentStyle: { fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb' }, itemStyle: { color: '#111827' } } as const;
/** Default chart margin: leaves room for value labels on top, hugs the left axis. */
export const CHART_MARGIN = { top: 16, right: 12, bottom: 0, left: -20 } as const;
export const GRID_STROKE = '#eef0f4';

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "IN_REVIEW" → "In review". */
export const pretty = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export const shortDate = (iso: string | Date) => new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
/** "2026-03" → "Mar 26"; any other text is returned as is. */
export const monthLabel = (ym: string) => (/^\d{4}-\d{2}$/.test(ym) ? new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : ym);

export type Severity = 'critical' | 'warning';
/** One line of the alerts panel. */
export interface Alert { severity: Severity; text: string; to: string }
/** One row of the pending-actions worklist. `queue` is the tab it belongs to; `sort` orders rows that are not late (smaller first). */

export interface Action { id: string; queue: string; record: string; type: string; detail: string; status: string; when: string; late: boolean; to: string; sort: number }
export interface Snap { label: string; value: ReactNode; state: 'ok' | 'warn' | 'bad' | 'info'; to?: string }

export const ICON_BTN = 'inline-flex h-7 w-7 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-60';
/** Adds a short date `label` to weekly rows, for the x axis. */
export const weeks = <T extends { week: string }>(rows: T[]) => rows.map((w) => ({ ...w, label: shortDate(w.week) }));

/** One board widget: a title bar with an optional link, then the content. */
export function Widget({ title, sub, icon: Icon, to, aside, scopeNote, flush, className = '', children }: {
  title: string; sub?: string; icon?: LucideIcon; to?: string; aside?: ReactNode;
  /** Mark a widget that a page-level filter does not narrow; the text names the scope, e.g. "All products". */ scopeNote?: string;
  /** Content runs edge to edge (lists and tables). */ flush?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <section className={`flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white ${className}`}>
      <header className="flex items-center gap-3 border-b border-gray-200 bg-gray-50/70 px-4 py-2">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-gray-900">{Icon && <Icon size={14} className="shrink-0 text-gray-500" />}{title}</h3>
          {sub && <p className="truncate text-[11px] text-gray-500" title={sub}>{sub}</p>}
        </div>
        {scopeNote && <span className="shrink-0 rounded bg-gray-200/70 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">{scopeNote}</span>}
        {aside && <div className="shrink-0">{aside}</div>}
        {to && <Link to={to} className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-blue-700 hover:underline">View <ArrowRight size={11} /></Link>}
      </header>
      <div className={flush ? 'flex-1' : 'flex-1 space-y-2 p-4'}>{children}</div>
    </section>
  );
}

export const TONES = {
  blue: ['border-l-blue-600', 'bg-blue-50 text-blue-700'],
  green: ['border-l-emerald-600', 'bg-emerald-50 text-emerald-700'],
  amber: ['border-l-amber-500', 'bg-amber-50 text-amber-700'],
  red: ['border-l-red-600', 'bg-red-50 text-red-700'],
  slate: ['border-l-slate-400', 'bg-slate-100 text-slate-600'],
} as const;

export function Kpi({ label, value, note, icon: Icon, tone, to }: { label: string; value: ReactNode; note?: string; icon: LucideIcon; tone: keyof typeof TONES; to?: string }) {
  const [bar, chip] = TONES[tone];
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-medium leading-tight text-gray-600">{label}</span>
        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded ${chip}`}><Icon size={13} /></span>
      </div>
      <div className="mt-1 text-2xl font-semibold leading-none text-gray-900 tabular-nums">{value}</div>
      {note && <div className="mt-1.5 truncate text-[11px] text-gray-500" title={note}>{note}</div>}
    </>
  );
  const cls = `block rounded-lg border border-gray-200 border-l-4 ${bar} bg-white px-3 py-2.5`;
  return to ? <Link to={to} className={`${cls} transition hover:shadow-sm`}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Chart area of fixed height, or an empty-state line. */
export function Chart({ empty, children }: { empty?: string | false; children: ReactElement }) {
  if (empty) return <div className="flex h-[200px] items-center justify-center text-center text-sm text-gray-400">{empty}</div>;
  return <div style={{ height: 200 }}><ResponsiveContainer>{children}</ResponsiveContainer></div>;
}

/** Donut with the total in the middle and a legend that carries every count. */
export function Donut({ data, unit, empty }: { data: { name: string; value: number; color: string }[]; unit: string; empty: string }) {
  const total = data.reduce((a, x) => a + x.value, 0);
  if (!total) return <div className="flex h-[200px] items-center justify-center text-sm text-gray-400">{empty}</div>;
  const parts = data.filter((x) => x.value > 0);
  return (
    <div className="flex items-center gap-3">
      <div className="relative h-[200px] w-[164px] shrink-0">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={parts} dataKey="value" nameKey="name" innerRadius={52} outerRadius={78} paddingAngle={parts.length > 1 ? 2 : 0} stroke="#fff" strokeWidth={2} startAngle={90} endAngle={-270} isAnimationActive={false}>
              {parts.map((x) => <Cell key={x.name} fill={x.color} />)}
            </Pie>
            <Tooltip {...TIP} formatter={(v, n) => [`${v} (${Math.round((Number(v) / total) * 100)}%)`, n]} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold leading-none text-gray-900 tabular-nums">{total}</span>
          <span className="mt-1 text-[11px] text-gray-500">{unit}</span>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
        {data.map((x) => (
          <li key={x.name} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: x.color }} />
            <span className="flex-1 truncate text-gray-700">{x.name}</span>
            <span className="font-semibold text-gray-900 tabular-nums">{x.value}</span>
            <span className="w-9 text-right text-gray-500 tabular-nums">{Math.round((x.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Severity is never colour alone: icon and word travel with it.
export function SeverityTag({ severity }: { severity: Severity }) {
  return severity === 'critical' ? (
    <span className="inline-flex w-[70px] shrink-0 items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-red-700"><AlertOctagon size={11} /> Critical</span>
  ) : (
    <span className="inline-flex w-[70px] shrink-0 items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-800"><AlertTriangle size={11} /> Warning</span>
  );
}

export function State({ state }: { state: Snap['state'] }) {
  if (state === 'bad') return <AlertOctagon size={14} className="shrink-0 text-red-600" aria-label="Action needed" />;
  if (state === 'warn') return <AlertTriangle size={14} className="shrink-0 text-amber-600" aria-label="Attention" />;
  if (state === 'ok') return <CheckCircle2 size={14} className="shrink-0 text-emerald-600" aria-label="In order" />;
  return <Info size={14} className="shrink-0 text-gray-400" aria-label="For information" />;
}

/** Horizontal bars, one hue: the bar length is the number. */
export function Bars({ rows, empty }: { rows: (readonly [string, number])[]; empty: string }) {
  const max = Math.max(0, ...rows.map((r) => r[1]));
  if (max === 0) return <div className="flex h-[200px] items-center justify-center text-sm text-gray-400">{empty}</div>;
  return (
    <ul className="space-y-2.5">
      {rows.map(([label, value]) => (
        <li key={label} className="grid grid-cols-[minmax(0,7rem)_1fr_2rem] items-center gap-2 text-xs" title={`${label}: ${value}`}>
          <span className="truncate text-gray-700">{label}</span>
          <span className="h-3.5 rounded bg-gray-100"><span className="block h-full rounded" style={{ width: `${(value / max) * 100}%`, minWidth: value ? 4 : 0, background: SERIES_1 }} /></span>
          <span className="text-right font-medium text-gray-900 tabular-nums">{value}</span>
        </li>
      ))}
    </ul>
  );
}

export function Legend({ items, swatch }: { items: [string, string][]; /** Square swatches for bars; a short line for lines. */ swatch?: boolean }) {
  return <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-600">{items.map(([name, color]) => <span key={name} className="inline-flex items-center gap-1.5"><span className={swatch ? 'h-2.5 w-2.5 rounded-sm' : 'h-0.5 w-4 rounded'} style={{ background: color }} />{name}</span>)}</span>;
}

/** Alerts panel: what needs action, critical first, each line a link. */
export function AlertsWidget({ items, title = 'Alerts', className }: { items: Alert[]; title?: string; className?: string }) {
  const sorted = [...items].sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical'));
  const critical = items.filter((a) => a.severity === 'critical').length;
  return (
    <Widget title={title} sub={items.length ? `${critical} critical · ${items.length - critical} warning` : undefined} flush className={className}>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-6 text-sm text-gray-600"><CheckCircle2 size={16} className="text-emerald-600" /> Nothing needs attention right now.</p>
      ) : (
        <ul className="max-h-[268px] overflow-y-auto divide-y divide-gray-100">
          {sorted.map((a) => (
            <li key={a.text}>
              <Link to={a.to} className="group flex items-center gap-2.5 px-4 py-2 text-[13px] text-gray-800 hover:bg-gray-50">
                <SeverityTag severity={a.severity} />
                <span className="flex-1 min-w-0 truncate" title={a.text}>{a.text}</span>
                <ArrowRight size={13} className="shrink-0 text-gray-300 group-hover:text-gray-600" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

/** Pending actions: one table across record types, late rows first, with a tab per queue. Renders nothing when there are no rows. */
export function WorklistWidget({ rows, title = 'Pending actions', className }: { rows: Action[]; title?: string; className?: string }) {
  const [queue, setQueue] = useState('All');
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => Number(b.late) - Number(a.late) || a.sort - b.sort);
  const queues = ['All', ...Array.from(new Set(sorted.map((a) => a.queue)))];
  const current = queues.includes(queue) ? queue : 'All';
  const shown = sorted.filter((a) => current === 'All' || a.queue === current);
  return (
    <Widget title={title} icon={ListChecks} sub={`${shown.length} shown, late first`} className={className} flush
      aside={queues.length > 2 && <Segmented size="small" value={current} onChange={(v) => setQueue(String(v))} options={queues} />}>
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 bg-gray-50 text-[11px] uppercase tracking-wide text-gray-500">
            <tr><th className="px-4 py-2 text-left font-semibold">Record</th><th className="px-3 py-2 text-left font-semibold">Type</th><th className="px-3 py-2 text-left font-semibold">Details</th><th className="px-3 py-2 text-left font-semibold">Status</th><th className="px-4 py-2 text-right font-semibold">Due / age</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {shown.map((a) => (
              <tr key={a.id} className="hover:bg-gray-50">
                <td className="max-w-[220px] truncate px-4 py-2 whitespace-nowrap" title={a.record}><Link to={a.to} className="font-medium text-blue-700 hover:underline">{a.record}</Link></td>
                <td className="px-3 py-2 whitespace-nowrap text-gray-600">{a.type}</td>
                <td className="w-full max-w-0 px-3 py-2 text-gray-800 truncate" title={a.detail}>{a.detail}</td>
                <td className="px-3 py-2 whitespace-nowrap"><span className="rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[11px] font-medium text-gray-700">{a.status}</span></td>
                <td className={`px-4 py-2 whitespace-nowrap text-right tabular-nums ${a.late ? 'font-semibold text-red-700' : 'text-gray-700'}`}>{a.late && <AlertOctagon size={12} className="mr-1 inline -mt-0.5" aria-label="Late" />}{a.when}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Widget>
  );
}

/** Compliance snapshot: single figures that do not need a chart, each with a state icon. Renders nothing when there are no rows. */
export function SnapshotWidget({ rows, title = 'Compliance snapshot', className }: { rows: Snap[]; title?: string; className?: string }) {
  if (!rows.length) return null;
  return (
    <Widget title={title} icon={ShieldCheck} flush className={className}>
      <ul className="max-h-[420px] overflow-auto divide-y divide-gray-100">
        {rows.map((x) => {
          const row = (
            <>
              <State state={x.state} />
              <span className="flex-1 min-w-0 truncate text-gray-700">{x.label}</span>
              <span className={`shrink-0 font-semibold tabular-nums ${x.state === 'bad' ? 'text-red-700' : 'text-gray-900'}`}>{x.value}</span>
            </>
          );
          return <li key={x.label}>{x.to ? <Link to={x.to} className="flex items-center gap-2.5 px-4 py-2 text-[13px] hover:bg-gray-50">{row}</Link> : <div className="flex items-center gap-2.5 px-4 py-2 text-[13px]">{row}</div>}</li>;
        })}
      </ul>
    </Widget>
  );
}

/** A figure of the snapshot as a plain number, or null when it is not one (for example "10 of 15"). */
const snapNumber = (v: ReactNode): number | null => (typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?%?$/.test(v.trim()) ? parseFloat(v) : null);
const SNAP_COLOR: Record<Snap['state'], string> = { bad: BAD, warn: WARN, ok: SERIES_1, info: SERIES_1 };

/**
 * The compliance figures as one bar chart: the largest counts first, the bar
 * coloured by its state. Boards are charts only, so this stands where the
 * alert list and the snapshot list used to be.
 */
export function SnapshotChart({ rows, title = 'Compliance snapshot', sub = 'Open counts, as of now', className }: { rows: Snap[]; title?: string; sub?: string; className?: string }) {
  const data = rows
    .map((r) => ({ name: r.label, value: snapNumber(r.value), state: r.state }))
    .filter((r): r is { name: string; value: number; state: Snap['state'] } => r.value != null && r.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 7);
  const short = (v: string) => (v.length > 24 ? `${v.slice(0, 23)}…` : v);
  const states = new Set(data.map((r) => r.state));
  const legend: [string, string][] = [];
  if (states.has('bad')) legend.push(['Needs action', BAD]);
  if (states.has('warn')) legend.push(['Watch', WARN]);
  if (states.has('ok') || states.has('info')) legend.push(['Normal', SERIES_1]);
  return (
    <Widget title={title} sub={sub} icon={ShieldCheck} className={className}>
      <Chart empty={data.length === 0 && 'Nothing open to report'}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 28, bottom: 0, left: 0 }} barCategoryGap="22%">
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis type="category" dataKey="name" width={170} tick={{ ...AXIS, width: 168 }} tickLine={false} axisLine={false} tickFormatter={short} interval={0} />
          <Tooltip {...TIP} cursor={{ fill: '#f3f4f6' }} formatter={(v) => [v, 'Count']} />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} isAnimationActive={false}>
            {data.map((r) => <Cell key={r.name} fill={SNAP_COLOR[r.state]} />)}
            <LabelList dataKey="value" position="right" style={{ fontSize: 11, fill: '#374151' }} />
          </Bar>
        </BarChart>
      </Chart>
      {legend.length > 1 && <Legend swatch items={legend} />}
    </Widget>
  );
}

// ─────────────────────────── Loading skeletons ───────────────────────────

const BONE = 'animate-pulse rounded bg-gray-200/80';
const BAR_HEIGHTS = [45, 70, 55, 90, 35, 75, 60, 85, 50, 65];

/** A widget-shaped placeholder: a title bar, then the outline of a donut, a bar chart or horizontal bars. */
export function WidgetSkeleton({ shape = 'bars', className = '' }: { shape?: 'donut' | 'bars' | 'rows'; className?: string }) {
  return (
    <section aria-hidden className={`flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white ${className}`}>
      <header className="space-y-1.5 border-b border-gray-200 bg-gray-50/70 px-4 py-2.5">
        <div className={`${BONE} h-3 w-40`} />
        <div className={`${BONE} h-2 w-24`} />
      </header>
      <div className="flex h-[232px] items-center p-4">
        {shape === 'donut' ? (
          <div className="flex w-full items-center gap-6">
            <div className="h-36 w-36 shrink-0 animate-pulse rounded-full border-[18px] border-gray-200/80" />
            <div className="flex-1 space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className={`${BONE} h-2.5`} style={{ width: `${85 - i * 12}%` }} />)}</div>
          </div>
        ) : shape === 'rows' ? (
          <div className="w-full space-y-3.5">{[92, 74, 60, 48, 36, 24].map((w) => <div key={w} className="flex items-center gap-3"><div className={`${BONE} h-2.5 w-20 shrink-0`} /><div className={`${BONE} h-3.5`} style={{ width: `${w}%` }} /></div>)}</div>
        ) : (
          <div className="flex h-full w-full items-end gap-3 border-b border-gray-200 px-2">{BAR_HEIGHTS.map((h, i) => <div key={i} className="flex-1 animate-pulse rounded-t bg-gray-200/80" style={{ height: `${h}%` }} />)}</div>
        )}
      </div>
    </section>
  );
}

/**
 * The outline of a whole board while its figures load: the KPI strip, then
 * rows of three widgets. Every board shows this in place of a spinner, so a
 * page that is loading already has the shape it will have.
 */
export function BoardSkeleton({ kpis = 8, rows = 3, label = 'Loading the dashboard' }: { kpis?: number; rows?: number; label?: string }) {
  const shapes = ['donut', 'bars', 'rows'] as const;
  return (
    <div role="status" aria-label={label} className="space-y-4">
      {kpis > 0 && (
        <KpiStrip>
          {Array.from({ length: kpis }, (_, i) => (
            <div key={i} className="space-y-2.5 rounded-lg border border-gray-200 bg-white p-3.5">
              <div className="flex items-start justify-between"><div className={`${BONE} h-2.5 w-16`} /><div className={`${BONE} h-6 w-6`} /></div>
              <div className={`${BONE} h-6 w-12`} />
              <div className={`${BONE} h-2 w-20`} />
            </div>
          ))}
        </KpiStrip>
      )}
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {r % 2 === 0
            ? [0, 1, 2].map((i) => <WidgetSkeleton key={i} shape={shapes[(i + r) % 3]} className={i === 2 ? 'md:col-span-2 xl:col-span-1' : ''} />)
            : [<WidgetSkeleton key="a" shape="bars" className="md:col-span-2" />, <WidgetSkeleton key="b" shape="rows" className="md:col-span-2 xl:col-span-1" />]}
        </div>
      ))}
    </div>
  );
}

/** The KPI strip: up to eight tiles on one row on a wide screen. */
export function KpiStrip({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">{children}</div>;
}
