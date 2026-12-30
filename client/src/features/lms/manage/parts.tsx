// Pieces shared by the training management screens.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet } from 'react-router-dom';
import { App, DatePicker, Input, Modal, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { ArrowLeft, type LucideIcon } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { ErrorState, Loading, StatusTag } from '@/components/record/RecordParts';
import { apiError } from '@/components/record/recordApi';
import { useAuthStore } from '@/stores/authStore';
import { cn } from '@/lib/utils';
import { STATUS, useAct, useManage, type Act, type Person, type UserOption } from './api';

export { EmptyState } from '../ojt/parts';

export function Tag({ status, label }: { status: string; label?: string }) {
  const s = STATUS[status] ?? { label: status.replace(/_/g, ' ').toLowerCase(), tone: 'neutral' as const };
  return <StatusTag tone={s.tone}>{label ?? s.label}</StatusTag>;
}

export function PersonCell({ id, person, link }: { id: string; person: Person | null; link?: boolean }) {
  const name = person?.name ?? 'Unknown person';
  return (
    <div className="min-w-0">
      {link ? <Link to={`/lms/people/${id}/file`} className="font-medium text-gray-900 hover:text-blue-700 hover:underline">{name}</Link> : <span className="font-medium text-gray-900">{name}</span>}
      <div className="truncate text-[11px] text-gray-500">{[person?.employee_id, person?.designation, person?.department].filter(Boolean).join(' · ') || '—'}</div>
    </div>
  );
}

// ── Sections of a tab ──
export interface SectionItem { to: string; label: string; icon: LucideIcon; permission?: string[] }
const useAllowed = (items: SectionItem[]) => {
  const has = useAuthStore((s) => s.hasPermission);
  return items.filter((i) => !i.permission || i.permission.some(has));
};
export function SectionLayout({ items, label }: { items: SectionItem[]; label: string }) {
  const shown = useAllowed(items);
  return (
    <div>
      {shown.length > 1 && (
        <nav aria-label={label} className="mx-4 mt-3 flex items-center gap-1 overflow-x-auto border-b border-gray-200 pb-2 print:hidden sm:mx-6">
          {shown.map(({ to, label: text, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => cn('inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors', isActive ? 'bg-blue-50 font-medium text-blue-700' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900')}>
              <Icon size={14} className="shrink-0" />{text}
            </NavLink>
          ))}
        </nav>
      )}
      <Outlet />
    </div>
  );
}
export function SectionRedirect({ items }: { items: SectionItem[] }) {
  return <Navigate to={useAllowed(items)[0]?.to ?? '/lms/my'} replace />;
}

/** A full page with its own sticky title bar: a record, or a form with its buttons always in view. */
export function RecordPage({ back, backTo, title, sub, tags, actions, children }: { back: string; backTo: string; title: string; sub?: ReactNode; tags?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <PageContainer noAnimate>
      <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm print:static print:border-0 print:p-0 print:shadow-none">
        <div className="flex min-w-0 items-center gap-3">
          <Link to={backTo} className="inline-flex shrink-0 items-center gap-1 text-sm text-gray-500 hover:text-gray-900 print:hidden"><ArrowLeft size={14} /> {back}</Link>
          <div className="min-w-0 border-l border-gray-200 pl-3 print:border-0 print:pl-0">
            <div className="flex flex-wrap items-center gap-2"><h1 className="text-base font-semibold text-gray-900">{title}</h1>{tags}</div>
            {sub && <p className="text-xs text-gray-500">{sub}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}
      </div>
      {children}
    </PageContainer>
  );
}

/** Loading, a refused or failed read, or the content. */
export function Loaded<T>({ q, what, children }: { q: { data?: T; error: unknown; isLoading: boolean; refetch: () => unknown }; what: string; children: (d: T) => ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.isLoading) return <Loading label={`Loading ${what}`} />;
  return <ErrorState error={q.error} what={what} onRetry={() => { void q.refetch(); }} />;
}

/** Field of a form: the label names the control, an error replaces the hint. */
export function FormField({ label, required, hint, error, wide, children }: { label: string; required?: boolean; hint?: ReactNode; error?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? 'md:col-span-2 xl:col-span-3' : ''}>
      <label className="block"><span className="mb-1.5 block text-xs font-medium text-gray-700">{label}{required && <span className="ml-0.5 text-red-500">*</span>}</span>{children}</label>
      {error ? <p role="alert" className="mt-1 text-xs text-red-600">{error}</p> : hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}
export const FormGrid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2 xl:grid-cols-3">{children}</div>;

// ── Pickers: each lists the whole master ──
const personLabel = (u: UserOption) => [u.name, u.employee_id, u.department].filter(Boolean).join(' · ');
export const useUsers = () => useManage<{ data: UserOption[] }>('/lookups/users');

export function PersonPick({ value, onChange, disabled, exclude }: { value: string | null; onChange: (v: string | null) => void; disabled?: boolean; exclude?: string[] }) {
  const { data, isLoading } = useUsers();
  return <Select showSearch allowClear optionFilterProp="label" className="w-full" disabled={disabled} loading={isLoading} placeholder="Choose a person" value={value ?? undefined} onChange={(v) => onChange(v ?? null)} options={(data?.data ?? []).filter((u) => !exclude?.includes(u.id)).map((u) => ({ value: u.id, label: personLabel(u) }))} />;
}
/** Several people, with a shortcut to add a whole department. */
export function PeoplePick({ value, onChange, exclude = [] }: { value: string[]; onChange: (v: string[]) => void; exclude?: string[] }) {
  const { data, isLoading } = useUsers();
  const users = (data?.data ?? []).filter((u) => !exclude.includes(u.id));
  const depts = [...new Set(users.map((u) => u.department).filter((d): d is string => !!d))].sort();
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Select mode="multiple" allowClear showSearch optionFilterProp="label" className="min-w-0 flex-1" loading={isLoading} placeholder="Choose people" value={value} onChange={onChange} maxTagCount={8} options={users.map((u) => ({ value: u.id, label: personLabel(u) }))} />
      <Select showSearch aria-label="Add everyone in a department" className="sm:w-56" placeholder="Add a department" value={null} disabled={!depts.length} onChange={(d) => onChange([...new Set([...value, ...users.filter((u) => u.department === d).map((u) => u.id)])])} options={depts.map((d) => ({ value: d as string | null, label: `${d} (${users.filter((u) => u.department === d).length})` }))} />
    </div>
  );
}
type LookupKind = 'courses' | 'departments' | 'curricula';
const useOptions = (kind: LookupKind, types?: string[]) => {
  const { data, isLoading } = useManage<{ data: { id: string; name?: string; code?: string; title?: string; type?: string }[] }>(`/lookups/${kind}`);
  return { isLoading, options: (data?.data ?? []).filter((o) => !types || types.includes(o.type ?? '')).map((o) => ({ value: o.id, label: o.name ?? `${o.code} — ${o.title}`, code: o.code })) };
};
export function MasterPick({ kind, types, value, onChange, placeholder, disabled }: { kind: LookupKind; types?: string[]; value: string | null; onChange: (v: string | null) => void; placeholder: string; disabled?: boolean }) {
  const { options, isLoading } = useOptions(kind, types);
  return <Select showSearch allowClear optionFilterProp="label" className="w-full" disabled={disabled} loading={isLoading} placeholder={placeholder} value={value ?? undefined} onChange={(v) => onChange(v ?? null)} options={options} />;
}
export function MasterPicks({ kind, value, onChange, placeholder, byCode }: { kind: LookupKind; value: string[]; onChange: (v: string[]) => void; placeholder: string; byCode?: boolean }) {
  const { options, isLoading } = useOptions(kind);
  return <Select mode="multiple" showSearch allowClear optionFilterProp="label" className="w-full" loading={isLoading} placeholder={placeholder} value={value} onChange={onChange} options={byCode ? options.map((o) => ({ value: o.code!, label: o.label })) : options} />;
}

// ── Steps ──

/** Send a step, say what happened, and hand back whether it worked. */
export function useStep() {
  const { message } = App.useApp();
  const act = useAct<Record<string, unknown>>();
  const run = async (a: Act, done: string | ((r: Record<string, unknown>) => string)): Promise<Record<string, unknown> | null> => {
    try {
      const r = await act.mutateAsync(a);
      message.success(typeof done === 'string' ? done : done(r));
      return r;
    } catch (e) { message.error(apiError(e, 'This could not be saved.')); return null; }
  };
  return { run, busy: act.isPending };
}

/** Asks for a reason, and a date when the step sets one. */
export function ReasonDialog({ open, title, intro, okText, date, dateLabel = 'New due date', dateRequired, danger, busy, onOk, onCancel }: {
  open: boolean; title: string; intro?: ReactNode; okText: string; date?: boolean; dateLabel?: string; dateRequired?: boolean; danger?: boolean; busy?: boolean; onOk: (v: { reason: string; date: string | null }) => void; onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const [when, setWhen] = useState<Dayjs | null>(null);
  useEffect(() => { if (!open) { setReason(''); setWhen(null); } }, [open]);
  const ok = reason.trim().length >= 10 && (!dateRequired || !!when);
  return (
    <Modal open={open} title={title} okText={okText} okButtonProps={{ disabled: !ok, loading: busy, danger }} onCancel={onCancel} onOk={() => onOk({ reason: reason.trim(), date: when ? when.endOf('day').toISOString() : null })} destroyOnHidden>
      <div className="space-y-4 pt-1">
        {intro && <p className="text-sm text-gray-600">{intro}</p>}
        {date && <FormField label={dateLabel} required={dateRequired}><DatePicker className="w-full" format="DD MMM YYYY" value={when} onChange={setWhen} disabledDate={(d) => d.isBefore(dayjs().startOf('day'))} /></FormField>}
        <FormField label="Reason" required hint="At least 10 characters. It is kept in the record."><Input.TextArea rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></FormField>
      </div>
    </Modal>
  );
}

/** Number tiles that also filter the list below them. */
export function Tiles<K extends string>({ items, active, onPick }: { items: { key: K; label: string; value: number; tone?: 'bad' | 'good' | 'warn' }[]; active?: K; onPick?: (k: K) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((i) => {
        const body = <><span className={cn('block text-xl font-semibold tabular-nums', i.value > 0 && i.tone === 'bad' ? 'text-red-700' : i.value > 0 && i.tone === 'warn' ? 'text-amber-700' : 'text-gray-900')}>{i.value.toLocaleString('en-IN')}</span><span className="text-xs text-gray-600">{i.label}</span></>;
        const cls = cn('rounded-lg border bg-white px-4 py-3 text-left', active === i.key ? 'border-blue-500 ring-1 ring-blue-500' : 'border-gray-200');
        return onPick ? <button key={i.key} type="button" aria-pressed={active === i.key} onClick={() => onPick(i.key)} className={cn(cls, 'hover:border-gray-400')}>{body}</button> : <div key={i.key} className={cls}>{body}</div>;
      })}
    </div>
  );
}
export function Meter({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="w-32" title={`${done} of ${total}`}>
      <div className="flex justify-between text-[11px] tabular-nums text-gray-600"><span>{done}/{total}</span><span>{pct}%</span></div>
      <div className="mt-0.5 h-1.5 rounded bg-gray-100"><span className={cn('block h-full rounded', pct === 100 ? 'bg-emerald-600' : 'bg-blue-600')} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
