// The parts every quality record page is built from, so complaints and recalls
// (and the modules that follow) look and behave the same: the error state, the
// status tag, the stage stepper, the next-action buttons with the one signing
// dialog, and the Linked records, Attachments, Signatures and History tabs.
import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, Empty, Input, Modal, Select, Spin, Table, Tooltip } from 'antd';
import toast from 'react-hot-toast';
import { AlertOctagon, Check, Download, Link2, Paperclip, PenLine, ServerCrash, Upload, X } from 'lucide-react';
import SignDialog from '@/features/lims/resources/SignDialog';
import {
  apiError, apiStatus, downloadRecordFile, useLookup, useRecordFiles, useRecordHistory, useRecordSignatures, useUploadRecordFile, useWithdrawRecordFile,
  type LinkedRecord, type LookupOption, type Move,
} from './recordApi';

// ─────────────────────────── Formatting ───────────────────────────

export const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
export const fmtQty = (n?: number | null) => (n === null || n === undefined ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
/** "IN_PERSON" → "In person". */
export const words = (s?: string | null) => (s ? s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '—');
export const options = (values: readonly string[], labels: Record<string, string> = {}) => values.map((v) => ({ value: v, label: labels[v] ?? words(v) }));
const daysFrom = (iso: string) => Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);

// ─────────────────────────── States ───────────────────────────

/** Loading state of a page or a tab. */
export function Loading({ label = 'Loading' }: { label?: string }) {
  return <div role="status" aria-label={label} className="flex items-center justify-center py-24"><Spin /></div>;
}

/**
 * Error state of a page or a tab. A request the server refused for a stated
 * reason (the feature is not set up, the module is not licensed, no permission)
 * shows that reason as it was sent; anything else offers a retry.
 */
export function ErrorState({ error, what, onRetry }: { error: unknown; what: string; onRetry?: () => void }) {
  const status = apiStatus(error);
  const stated = status === 503 || status === 403 || status === 404;
  return (
    <div role="alert" className="mx-auto mt-10 max-w-lg rounded-xl border border-gray-200 bg-white p-8 text-center">
      <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-500">{status === 503 ? <ServerCrash size={20} /> : <AlertOctagon size={20} />}</span>
      <h2 className="mt-4 text-base font-semibold text-gray-900">{status === 503 ? `${what} cannot be shown yet` : status === 404 ? `${what} was not found` : `${what} could not be loaded`}</h2>
      <p className="mt-1.5 text-sm text-gray-600">{apiError(error, 'The server did not answer. Check your connection and try again.')}</p>
      {status === 503 && <p className="mt-1.5 text-[13px] text-gray-500">Ask your administrator to apply the pending database migration, then reload this page.</p>}
      {onRetry && !stated && <Button className="mt-4" onClick={onRetry}>Try again</Button>}
      {onRetry && status === 503 && <Button className="mt-4" onClick={onRetry}>Check again</Button>}
    </div>
  );
}

// ─────────────────────────── Tags ───────────────────────────

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'neutral';
const TONE: Record<Tone, string> = {
  good: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warn: 'bg-amber-50 text-amber-800 border-amber-200',
  bad: 'bg-red-50 text-red-700 border-red-200',
  info: 'bg-blue-50 text-blue-700 border-blue-200',
  neutral: 'bg-gray-100 text-gray-600 border-gray-200',
};

export function StatusTag({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 text-[11px] font-medium ${TONE[tone]}`}>{children}</span>;
}

/** A due date: red with an icon and the number of days when it is late, amber inside a week. */
export function DueDate({ date, late, done }: { date?: string | null; late?: boolean; done?: boolean }) {
  if (!date) return <span className="text-gray-400">—</span>;
  if (done) return <span className="text-gray-500">{fmtDate(date)}</span>;
  const days = daysFrom(date);
  // The caller's flag can describe the whole record; a date still in the future is never shown as late.
  if ((late && days <= 0) || days < 0) {
    return <span className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-red-700"><AlertOctagon size={12} aria-hidden />{fmtDate(date)}<span className="font-normal">· {Math.abs(days)} {Math.abs(days) === 1 ? 'day' : 'days'} late</span></span>;
  }
  return <span className={`whitespace-nowrap ${days <= 7 ? 'font-medium text-amber-700' : 'text-gray-700'}`}>{fmtDate(date)}{days >= 0 && days <= 7 && <span className="font-normal"> · {days === 0 ? 'today' : `in ${days} ${days === 1 ? 'day' : 'days'}`}</span>}</span>;
}

// ─────────────────────────── Layout pieces ───────────────────────────

/** A titled block of a record page. */
export function Section({ title, aside, children, className = '' }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-gray-200 bg-white ${className}`}>
      <header className="flex items-center gap-3 border-b border-gray-200 bg-gray-50/70 px-4 py-2">
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-gray-900">{title}</h3>
        {aside && <div className="flex shrink-0 items-center gap-2">{aside}</div>}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

/** Read-only label and value. */
export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2 xl:col-span-3' : ''}>
      <dt className="text-[11px] font-medium text-gray-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap break-words text-[13px] text-gray-900">{children === null || children === undefined || children === '' ? <span className="text-gray-400">—</span> : children}</dd>
    </div>
  );
}
export function Fields({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">{children}</dl>;
}

/** The stages of a record in order, with the present one marked. */
export function StageStepper({ stages, current, stopped }: { stages: { key: string; label: string }[]; current: string; /** A record that left the flow (cancelled): the label to show in place of the steps ahead. */ stopped?: string }) {
  const at = stages.findIndex((s) => s.key === current);
  return (
    <ol aria-label="Stages" className="flex items-center overflow-x-auto rounded-lg border border-gray-200 bg-white px-3 py-2.5">
      {stages.map((s, i) => {
        const done = !stopped && (i < at || (i === at && i === stages.length - 1));
        const now = !stopped && i === at && !done;
        return (
          <li key={s.key} aria-current={now ? 'step' : undefined} className="flex flex-1 items-center last:flex-none">
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${done ? 'bg-emerald-600 text-white' : now ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500'}`}>
              {done ? <Check size={13} aria-label="Done" /> : i + 1}
            </span>
            <span className={`ml-2 whitespace-nowrap text-[12px] ${now ? 'font-semibold text-gray-900' : done ? 'text-gray-700' : 'text-gray-400'}`}>{s.label}</span>
            {i < stages.length - 1 && <span className={`mx-2 h-px min-w-3 flex-1 ${i < at && !stopped ? 'bg-emerald-500' : 'bg-gray-200'}`} />}
          </li>
        );
      })}
      {stopped && <li className="ml-3 shrink-0"><StatusTag tone="neutral"><X size={11} />{stopped}</StatusTag></li>}
    </ol>
  );
}

// ─────────────────────────── Next actions ───────────────────────────

export interface MoveRequest { to: string; reason: string | null; credential: string | null }

/**
 * The next-action buttons of a record. A move the user has no permission for
 * is not shown; a move the record is not ready for is shown disabled and says
 * what is missing. A signed move opens the signing dialog (reason and
 * password); a move that needs only a reason asks for it.
 */
export function MoveButtons({ moves, busy, onMove, primary, describe }: {
  moves: Move[]; busy: boolean; onMove: (req: MoveRequest, done: () => void) => void;
  /** The forward move, drawn as the main button. */ primary?: string;
  /** One sentence shown in the dialog for a move. */ describe?: (m: Move) => ReactNode;
}) {
  const [pending, setPending] = useState<Move | null>(null);
  const [reason, setReason] = useState('');
  const close = () => { setPending(null); setReason(''); };
  const allowed = moves.filter((m) => m.permitted);
  if (!allowed.length) return null;

  const start = (m: Move) => {
    if (m.signed || m.reason_required) setPending(m);
    else onMove({ to: m.to, reason: null, credential: null }, close);
  };

  return (
    <>
      {allowed.map((m) => {
        const blocked = m.missing.length > 0;
        const button = (
          <Button key={m.to} type={m.to === primary ? 'primary' : 'default'} disabled={blocked || busy} loading={busy && pending?.to === m.to} onClick={() => start(m)} icon={m.signed ? <PenLine size={13} /> : undefined}>
            {m.label}
          </Button>
        );
        return blocked ? (
          <Tooltip key={m.to} title={<div><div className="font-medium">Before you can do this:</div><ul className="mt-1 list-disc pl-4">{m.missing.map((x) => <li key={x}>{x}</li>)}</ul></div>}>
            <span>{button}</span>
          </Tooltip>
        ) : button;
      })}

      <SignDialog
        open={!!pending?.signed}
        title={pending?.label ?? ''}
        description={pending ? describe?.(pending) ?? 'Your signature is recorded with your name, the time and the reason.' : undefined}
        confirmLabel="Sign and confirm"
        loading={busy}
        onCancel={close}
        onConfirm={(s) => pending && onMove({ to: pending.to, reason: s.reason, credential: s.credential }, close)}
      />
      <Modal
        open={!!pending && !pending.signed}
        title={pending?.label}
        okText="Confirm"
        okButtonProps={{ disabled: reason.trim().length < 10, loading: busy }}
        onOk={() => pending && onMove({ to: pending.to, reason: reason.trim(), credential: null }, close)}
        onCancel={close}
        destroyOnHidden
      >
        <div className="space-y-2 pt-1">
          {pending && describe && <p className="text-sm text-gray-700">{describe(pending)}</p>}
          <label className="block text-[13px] font-medium text-gray-800">Reason
            <Input.TextArea className="mt-1" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (at least 10 characters)" maxLength={1000} />
          </label>
          <p className="text-[12px] text-gray-500">The reason is recorded in the history of this record.</p>
        </div>
      </Modal>
    </>
  );
}

/** A reason asked for before a line is withdrawn. Nothing is deleted: the line stays, marked withdrawn. */
export function ReasonModal({ open, title, intro, okText = 'Withdraw', busy, onOk, onCancel }: { open: boolean; title: string; intro?: ReactNode; okText?: string; busy?: boolean; onOk: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <Modal open={open} title={title} okText={okText} okButtonProps={{ danger: true, disabled: reason.trim().length < 10, loading: busy }} onOk={() => onOk(reason.trim())} onCancel={onCancel} afterClose={() => setReason('')} destroyOnHidden>
      <div className="space-y-2 pt-1">
        {intro && <p className="text-sm text-gray-700">{intro}</p>}
        <label className="block text-[13px] font-medium text-gray-800">Reason
          <Input.TextArea className="mt-1" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (at least 10 characters)" maxLength={500} />
        </label>
      </div>
    </Modal>
  );
}

// ─────────────────────────── Pickers ───────────────────────────

/**
 * Search-as-you-type picker over one of the look-up addresses. When the owning
 * module cannot be read it renders `fallback` (a plain text box) instead.
 */
export function RemoteSelect<T extends LookupOption = LookupOption>({ url, params, value, onChange, placeholder, label, fallback, disabled, allowClear = true, initialLabel }: {
  url: string; params?: Record<string, string | undefined>; value?: string | null; onChange: (id: string | null, option: T | null) => void; placeholder?: string;
  label: (o: T) => string; fallback?: ReactNode; disabled?: boolean; allowClear?: boolean;
  /** Text for a value chosen earlier that is not in the first page of options. */ initialLabel?: string | null;
}) {
  const [term, setTerm] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const { data, isFetching } = useLookup<T>(url, { ...params, q: term || undefined }, !disabled);
  if (data && !data.available && fallback) return <>{fallback}</>;
  const rows = data?.data ?? [];
  const opts = rows.map((o) => ({ value: o.id, label: label(o) }));
  if (value && initialLabel && !opts.some((o) => o.value === value)) opts.unshift({ value, label: initialLabel });
  return (
    <Select
      showSearch
      allowClear={allowClear}
      disabled={disabled}
      className="w-full"
      placeholder={placeholder}
      value={value ?? undefined}
      filterOption={false}
      loading={isFetching}
      notFoundContent={isFetching ? <Spin size="small" /> : data && !data.available ? 'Not available' : 'Nothing found'}
      onSearch={(t) => { clearTimeout(timer.current); timer.current = setTimeout(() => setTerm(t.trim()), 250); }}
      onChange={(v) => onChange(v ?? null, rows.find((o) => o.id === v) ?? null)}
      options={opts}
    />
  );
}

// ─────────────────────────── Linked records ───────────────────────────

export interface LinkKind { value: string; label: string; entityType: string; lookupUrl: string }

export function LinkedRecordsPanel({ links, kinds, canEdit, busy, onAdd, onRemove, canRemove }: {
  links: LinkedRecord[]; kinds: LinkKind[]; canEdit: boolean; busy: boolean;
  onAdd: (v: { entity_type: string; entity_id: string; relation: string }, done: () => void) => void;
  onRemove: (link: LinkedRecord) => void;
  /** Links kept by another record are removed there. */ canRemove?: (link: LinkedRecord) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(kinds[0]?.value);
  const [target, setTarget] = useState<string | null>(null);
  const k = kinds.find((x) => x.value === kind) ?? kinds[0];
  const close = () => { setOpen(false); setTarget(null); };

  return (
    <Section title="Linked records" aside={canEdit && kinds.length > 0 && <Button size="small" icon={<Link2 size={13} />} onClick={() => setOpen(true)}>Link a record</Button>}>
      {links.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={canEdit ? 'No linked records yet. Link the deviation, CAPA or recall raised from this record.' : 'No linked records.'}>
          {canEdit && kinds.length > 0 && <Button type="primary" onClick={() => setOpen(true)}>Link a record</Button>}
        </Empty>
      ) : (
        <Table<LinkedRecord>
          size="small" rowKey="id" pagination={false} dataSource={links} scroll={{ x: 'max-content' }}
          columns={[
            { title: 'Record', render: (_, l) => <Link to={l.path} className="font-medium text-blue-700 hover:underline">{l.number ?? 'Open record'}</Link> },
            { title: 'Type', render: (_, l) => l.record_type ?? words(l.relation) },
            { title: 'Linked as', render: (_, l) => words(l.relation) },
            { title: 'Title', render: (_, l) => l.title ?? <span className="text-gray-400">Not available to you</span> },
            { title: 'Status', render: (_, l) => (l.state ? <StatusTag tone="neutral">{words(l.state)}</StatusTag> : '—') },
            { title: 'Linked on', render: (_, l) => fmtDate(l.created_at) },
            ...(canEdit ? [{ title: '', width: 80, render: (_: unknown, l: LinkedRecord) => ((canRemove?.(l) ?? true) ? <Button size="small" type="link" danger disabled={busy} onClick={() => onRemove(l)}>Unlink</Button> : null) }] : []),
          ]}
        />
      )}
      <Modal open={open} title="Link a record" okText="Link" okButtonProps={{ disabled: !target, loading: busy }} onOk={() => k && target && onAdd({ entity_type: k.entityType, entity_id: target, relation: k.value }, close)} onCancel={close} destroyOnHidden>
        <div className="space-y-3 pt-1">
          <label className="block text-[13px] font-medium text-gray-800">Link as
            <Select className="mt-1 w-full" value={kind} onChange={(v) => { setKind(v); setTarget(null); }} options={kinds.map((x) => ({ value: x.value, label: x.label }))} />
          </label>
          {k && (
            <label className="block text-[13px] font-medium text-gray-800">Record
              <div className="mt-1">
                <RemoteSelect
                  key={k.value} url={k.lookupUrl} value={target} onChange={(id) => setTarget(id)} placeholder="Search by number or title"
                  label={(o) => [o.number, o.title, o.type].filter(Boolean).join(' · ')}
                  fallback={<p className="rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">You do not have access to these records, so none can be linked from here.</p>}
                />
              </div>
            </label>
          )}
          <p className="text-[12px] text-gray-500">Only a pointer is stored. The linked record is not changed or copied.</p>
        </div>
      </Modal>
    </Section>
  );
}

// ─────────────────────────── Attachments ───────────────────────────

const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function AttachmentsPanel({ base, canEdit, canWithdraw = canEdit, hint = 'Attach the complaint letter, photographs or reports' }: { base: string; canEdit: boolean; canWithdraw?: boolean; hint?: string }) {
  const q = useRecordFiles(base);
  const upload = useUploadRecordFile(base);
  const withdraw = useWithdrawRecordFile(base);
  const input = useRef<HTMLInputElement>(null);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);

  const choose = (file?: File) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast.error('The file is larger than 10 MB.'); return; }
    upload.mutate(file, { onSuccess: () => toast.success('File attached'), onError: (e) => toast.error(apiError(e, 'The file could not be attached.')) });
    if (input.current) input.current.value = '';
  };
  const picker = canEdit && (
    <>
      <input ref={input} type="file" className="hidden" aria-label="Choose a file to attach" onChange={(e) => choose(e.target.files?.[0])} />
      <Button size="small" icon={<Upload size={13} />} loading={upload.isPending} onClick={() => input.current?.click()}>Attach a file</Button>
    </>
  );

  return (
    <Section title="Attachments" aside={picker}>
      {q.isLoading ? <Loading label="Loading attachments" /> : q.isError ? <ErrorState error={q.error} what="The attachments" onRetry={() => q.refetch()} /> : (q.data?.data.length ?? 0) === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={canEdit ? `No files yet. ${hint} (up to 10 MB each).` : 'No files attached.'} />
      ) : (
        <Table
          size="small" rowKey="id" pagination={false} dataSource={q.data!.data} scroll={{ x: 'max-content' }}
          columns={[
            { title: 'File', render: (_, f) => <span className={`inline-flex items-center gap-1.5 ${f.status === 'WITHDRAWN' ? 'text-gray-400 line-through' : 'text-gray-900'}`}><Paperclip size={13} />{f.file_name}</span> },
            { title: 'Size', render: (_, f) => size(f.size) },
            { title: 'Attached by', render: (_, f) => f.uploaded_by ?? '—' },
            { title: 'Attached on', render: (_, f) => fmtDateTime(f.uploaded_at) },
            { title: 'Status', render: (_, f) => (f.status === 'WITHDRAWN' ? <StatusTag tone="neutral" title={f.withdrawn_reason ?? undefined}>Withdrawn</StatusTag> : <StatusTag tone="good">Current</StatusTag>) },
            { title: 'Checksum (SHA-256)', render: (_, f) => <span className="font-mono text-[11px] text-gray-500" title={f.sha256}>{f.sha256.slice(0, 12)}…</span> },
            {
              title: '', width: 170, render: (_, f) => (
                <span className="flex items-center gap-1">
                  <Button size="small" type="link" icon={<Download size={13} />} onClick={() => downloadRecordFile(base, f).catch((e) => toast.error(apiError(e, 'The file could not be downloaded.')))}>Download</Button>
                  {canWithdraw && f.status === 'ACTIVE' && <Button size="small" type="link" danger onClick={() => setWithdrawing(f.id)}>Withdraw</Button>}
                </span>
              ),
            },
          ]}
        />
      )}
      <ReasonModal
        open={!!withdrawing} title="Withdraw this file" intro="The file stays listed as withdrawn and can still be downloaded. It is not deleted." busy={withdraw.isPending}
        onCancel={() => setWithdrawing(null)}
        onOk={(reason) => withdrawing && withdraw.mutate({ fileId: withdrawing, reason }, { onSuccess: () => { toast.success('File withdrawn'); setWithdrawing(null); }, onError: (e) => toast.error(apiError(e, 'The file could not be withdrawn.')) })}
      />
    </Section>
  );
}

// ─────────────────────────── Signatures and history ───────────────────────────

export function SignaturesPanel({ base }: { base: string }) {
  const q = useRecordSignatures(base);
  return (
    <Section title="Electronic signatures">
      {q.isLoading ? <Loading label="Loading signatures" /> : q.isError ? <ErrorState error={q.error} what="The signatures" onRetry={() => q.refetch()} /> : (q.data?.data.length ?? 0) === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing has been signed yet. The decision and the closure of this record are signed." />
      ) : (
        <Table
          size="small" rowKey="id" pagination={false} dataSource={q.data!.data} scroll={{ x: 'max-content' }}
          columns={[
            { title: 'Meaning', render: (_, s) => <span className="font-medium text-gray-900">{s.meaning}</span> },
            { title: 'Signed by', dataIndex: 'user_name' },
            { title: 'Date and time', render: (_, s) => fmtDateTime(s.signed_at) },
            { title: 'Reason', render: (_, s) => s.reason ?? '—' },
            { title: 'Status', render: (_, s) => (s.invalidated_at ? <StatusTag tone="bad">Invalidated</StatusTag> : <StatusTag tone="good">Valid</StatusTag>) },
          ]}
        />
      )}
    </Section>
  );
}

const ACTION: Record<string, string> = { CREATE: 'Created', UPDATE: 'Changed', TRANSITION: 'Status changed', SIGN: 'Signed', DOWNLOAD: 'File downloaded', EXPORT: 'Exported' };
/** "investigationDueAt" → "Investigation due at". */
const fieldName = (f: string) => words(f.replace(/([a-z])([A-Z])/g, '$1_$2'));
const shown = (v: string | null) => {
  if (v === null || v === '') return <span className="text-gray-400">empty</span>;
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v);
  const text = iso ? fmtDateTime(v) : v === 'true' ? 'Yes' : v === 'false' ? 'No' : /^[A-Z][A-Z_]+$/.test(v) ? words(v) : v;
  return <span className="break-words">{text.length > 160 ? `${text.slice(0, 160)}…` : text}</span>;
};

export function HistoryPanel({ base }: { base: string }) {
  const q = useRecordHistory(base);
  return (
    <Section title="History" aside={<span className="text-[11px] text-gray-500">From the audit trail. Entries cannot be changed.</span>}>
      {q.isLoading ? <Loading label="Loading history" /> : q.isError ? <ErrorState error={q.error} what="The history" onRetry={() => q.refetch()} /> : (q.data?.data.length ?? 0) === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No history yet." />
      ) : (
        <Table
          size="small" rowKey="id" dataSource={q.data!.data} scroll={{ x: 'max-content' }} pagination={{ pageSize: 25, showSizeChanger: false, hideOnSinglePage: true }}
          columns={[
            { title: 'Date and time', width: 170, render: (_, h) => <span className="whitespace-nowrap">{fmtDateTime(h.created_at)}</span> },
            { title: 'By', render: (_, h) => <span>{h.user_name}{h.user_role && <span className="text-gray-400"> · {h.user_role}</span>}</span> },
            { title: 'What', render: (_, h) => <span className="font-medium text-gray-900">{ACTION[h.action] ?? words(h.action)}{h.field && h.action !== 'TRANSITION' && <span className="font-normal text-gray-600">: {fieldName(h.field)}</span>}</span> },
            { title: 'From', render: (_, h) => (h.action === 'CREATE' ? '' : shown(h.old_value)) },
            { title: 'To', render: (_, h) => (h.action === 'CREATE' ? '' : shown(h.new_value)) },
            { title: 'Reason', render: (_, h) => h.reason ?? '' },
          ]}
        />
      )}
    </Section>
  );
}
