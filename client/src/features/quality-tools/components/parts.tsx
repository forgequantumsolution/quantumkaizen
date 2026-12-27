// Pieces shared by the quality-tool panels: the request runner, the class tag,
// the classification box with its override, the signed-step button, the action
// list used by all three record kinds, and the signatures and history block.
import { useState, type ReactNode } from 'react';
import { Button, DatePicker, Empty, Input, Modal, Select, Table, Tooltip } from 'antd';
import dayjs from 'dayjs';
import toast from 'react-hot-toast';
import { BadgeCheck, Check, PenLine, Plus, RotateCcw, ShieldAlert, X } from 'lucide-react';
import SignDialog, { type SignValues } from '@/features/lims/resources/SignDialog';
import { DueDate, ErrorState, Loading, ReasonModal, RemoteSelect, Section, StatusTag, fmtDate, fmtDateTime, words, type Tone } from '@/components/record/RecordParts';
import { apiError } from '@/components/record/recordApi';
import { LOOKUPS, useToolHistory, type Named, type QualityClass, type ToolAction, type ToolMutation, type ToolRequest } from '../api';

// ─────────────────────────── Requests ───────────────────────────

export type Run = (req: ToolRequest, opts?: { ok?: string; done?: () => void }) => void;

/** Send a change, say so when it worked, and show the server's own words when it was refused. */
export const useRun = (m: ToolMutation): Run => (req, opts) => {
  m.mutate(req, {
    onSuccess: () => { if (opts?.ok) toast.success(opts.ok); opts?.done?.(); },
    onError: (e) => toast.error(apiError(e, 'The change could not be saved.')),
  });
};

export const LABEL = 'block text-[12px] font-medium text-gray-700';

/** A labelled control. `group` is for a block of several controls under one heading (not a single <label>). */
export function FormRow({ label, hint, children, group }: { label: string; hint?: ReactNode; children: ReactNode; group?: boolean }) {
  const body = (
    <>
      <div className="mt-1 font-normal">{children}</div>
      {hint && <span className="mt-1 block text-[11px] font-normal text-gray-500">{hint}</span>}
    </>
  );
  return group
    ? <div role="group" aria-label={label} className={LABEL}>{label}{body}</div>
    : <label className={LABEL}>{label}{body}</label>;
}

export function UserSelect({ value, name, onChange, disabled, placeholder = 'Search by name' }: { value: string | null; name?: string | null; onChange: (id: string | null) => void; disabled?: boolean; placeholder?: string }) {
  return <RemoteSelect url={`${LOOKUPS}/users`} value={value} initialLabel={name ?? null} disabled={disabled} placeholder={placeholder} label={(u) => u.name ?? u.id} onChange={(id) => onChange(id)} />;
}

/** Why a part of the record cannot be changed, said once at the top of a panel. */
export function LockNote({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-[12px] text-gray-600">{children}</p>;
}

// ─────────────────────────── Classification ───────────────────────────

const CLASS_TONE: Record<QualityClass, Tone> = { CRITICAL: 'bad', MAJOR: 'warn', MINOR: 'good' };

export function ClassTag({ value }: { value: QualityClass | null }) {
  if (!value) return <StatusTag tone="neutral">Not classified</StatusTag>;
  return <StatusTag tone={CLASS_TONE[value]}>{value === 'CRITICAL' && <ShieldAlert size={11} aria-hidden />}{words(value)}</StatusTag>;
}

interface Classified {
  computed_class: QualityClass | null; computed_reasons: string[]; class: QualityClass | null;
  override_class: QualityClass | null; override_reason: string | null; overridden_at: string | null; overridden_by_name: string | null;
}

/** The computed class with its reasoning, and QA's override when there is one. `path` is the classification address of the record kind. */
export function ClassificationBox({ data, pending, path, canOverride, busy, run }: { data: Classified; pending: string; path: string; canOverride: boolean; busy: boolean; run: Run }) {
  const [open, setOpen] = useState(false);
  const [withdraw, setWithdraw] = useState(false);
  const [to, setTo] = useState<QualityClass | null>(null);
  const [reason, setReason] = useState('');
  const close = () => { setOpen(false); setTo(null); setReason(''); };
  const choices = (['CRITICAL', 'MAJOR', 'MINOR'] as QualityClass[]).filter((c) => c !== data.computed_class);

  return (
    <div className="rounded-md border border-gray-200 bg-gray-50/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] font-medium text-gray-700">Classification</span>
        <ClassTag value={data.class} />
        {data.override_class && <StatusTag tone="info" title="QA changed the computed classification">Overridden by QA</StatusTag>}
        <span className="flex-1" />
        {canOverride && data.computed_class && !data.override_class && <Button size="small" disabled={busy} onClick={() => setOpen(true)}>Override</Button>}
        {canOverride && data.override_class && <Button size="small" disabled={busy} onClick={() => setWithdraw(true)}>Withdraw override</Button>}
      </div>
      {!data.computed_class && <p className="mt-2 text-[12px] text-gray-600">{pending}</p>}
      {data.computed_class && (
        <div className="mt-2 text-[12px] text-gray-700">
          <p className="font-medium text-gray-800">Computed: {words(data.computed_class)}, because</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{data.computed_reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
      {data.override_class && (
        <p className="mt-2 border-t border-gray-200 pt-2 text-[12px] text-gray-700">
          <span className="font-medium text-gray-800">Override to {words(data.override_class).toLowerCase()}</span> by {data.overridden_by_name ?? 'unknown'} on {fmtDateTime(data.overridden_at)}: {data.override_reason}
        </p>
      )}

      <Modal
        open={open} title="Override the classification" okText="Record override" destroyOnHidden onCancel={close}
        okButtonProps={{ disabled: !to || reason.trim().length < 10, loading: busy }}
        onOk={() => to && run({ method: 'post', path: `${path}/override`, body: { class: to, reason: reason.trim() } }, { ok: 'Override recorded', done: close })}
      >
        <div className="space-y-3 pt-1">
          <p className="text-sm text-gray-700">The computed classification is <strong>{words(data.computed_class).toLowerCase()}</strong>. The override, your name and the reason are recorded in the history.</p>
          <FormRow label="Classification"><Select className="w-full" value={to} onChange={setTo} placeholder="Choose" options={choices.map((c) => ({ value: c, label: words(c) }))} /></FormRow>
          <FormRow label="Reason"><Input.TextArea rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why the computed classification does not fit (at least 10 characters)" /></FormRow>
        </div>
      </Modal>
      <ReasonModal
        open={withdraw} title="Withdraw the override" okText="Withdraw override" busy={busy}
        intro="The record goes back to the computed classification. The reason is recorded in the history."
        onCancel={() => setWithdraw(false)}
        onOk={(r) => run({ method: 'post', path: `${path}/override/withdraw`, body: { reason: r } }, { ok: 'Override withdrawn', done: () => setWithdraw(false) })}
      />
    </div>
  );
}

// ─────────────────────────── Signed steps ───────────────────────────

/** A button that opens the one signing dialog. Disabled, with the list of what is missing, until the step is ready. */
export function SignButton({ label, title, description, missing = [], busy, onSign, children, confirmDisabled, type = 'primary' }: {
  label: string; title?: string; description: ReactNode; missing?: string[]; busy: boolean;
  onSign: (s: SignValues, done: () => void) => void; children?: ReactNode; confirmDisabled?: boolean; type?: 'primary' | 'default';
}) {
  const [open, setOpen] = useState(false);
  const blocked = missing.length > 0;
  const button = <Button type={type} icon={<PenLine size={13} />} disabled={blocked || busy} onClick={() => setOpen(true)}>{label}</Button>;
  return (
    <>
      {blocked ? (
        <Tooltip title={<div><div className="font-medium">Before you can do this:</div><ul className="mt-1 list-disc pl-4">{missing.map((x) => <li key={x}>{x}</li>)}</ul></div>}><span>{button}</span></Tooltip>
      ) : button}
      <SignDialog open={open} title={title ?? label} description={description} confirmLabel="Sign and confirm" loading={busy} confirmDisabled={confirmDisabled} onCancel={() => setOpen(false)} onConfirm={(s) => onSign(s, () => setOpen(false))}>
        {children}
      </SignDialog>
    </>
  );
}

// ─────────────────────────── Actions ───────────────────────────

const STATUS_TONE: Record<ToolAction['status'], Tone> = { OPEN: 'neutral', IN_PROGRESS: 'info', DONE: 'good', CANCELLED: 'neutral' };
interface Draft { id: string | null; kind: string; description: string; owner_id: string | null; owner_name: string | null; due_date: string | null; evidence: string }
type Step = { action: ToolAction; to: ToolAction['status'] } | null;

/**
 * The action list of a record. `kinds` are the kinds this record takes (one
 * for a deviation's immediate actions, two for a change plan or a CAPA plan).
 */
export function ActionsSection({ title, empty, actions, kinds, canEdit, busy, run }: { title: string; empty: string; actions: ToolAction[]; kinds: Named[]; canEdit: boolean; busy: boolean; run: Run }) {
  const blank = (): Draft => ({ id: null, kind: kinds[0]?.value ?? '', description: '', owner_id: null, owner_name: null, due_date: null, evidence: '' });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState<Step>(null);
  const [evidence, setEvidence] = useState('');
  const [reason, setReason] = useState('');
  const [doneAt, setDoneAt] = useState<string | null>(null);
  const [verify, setVerify] = useState<ToolAction | null>(null);
  const [note, setNote] = useState('');
  const closeStep = () => { setStep(null); setEvidence(''); setReason(''); setDoneAt(null); };

  const save = () => {
    if (!draft) return;
    const body = { kind: draft.kind, description: draft.description.trim(), owner_id: draft.owner_id, due_date: draft.due_date, evidence: draft.evidence.trim() || null };
    run(draft.id ? { method: 'put', path: `/actions/${draft.id}`, body } : { method: 'post', path: '/actions', body }, { ok: draft.id ? 'Action saved' : 'Action added', done: () => setDraft(null) });
  };
  const start = (a: ToolAction, to: ToolAction['status']) => {
    // A plain step forward needs nothing more; the others ask for evidence or a reason.
    if (to === 'IN_PROGRESS' && a.status === 'OPEN') run({ method: 'post', path: `/actions/${a.id}/status`, body: { status: to } }, { ok: 'Action started' });
    else { setEvidence(a.evidence ?? ''); setStep({ action: a, to }); }
  };
  const needsReason = !!step && (step.to === 'CANCELLED' || step.action.status === 'DONE' || step.action.status === 'CANCELLED');
  const needsEvidence = !!step && step.to === 'DONE' && step.action.needs_evidence;
  const stepOk = (!needsReason || reason.trim().length >= 10) && (!needsEvidence || evidence.trim().length >= 5);
  const stepTitle = step ? (step.to === 'DONE' ? 'Mark the action as done' : step.to === 'CANCELLED' ? 'Cancel the action' : step.action.status === 'CANCELLED' ? 'Reinstate the action' : 'Set the action back to in progress') : '';

  return (
    <Section title={title} aside={canEdit && <Button size="small" icon={<Plus size={13} />} onClick={() => setDraft(blank())}>Add action</Button>}>
      {actions.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty}>{canEdit && <Button type="primary" onClick={() => setDraft(blank())}>Add the first action</Button>}</Empty>
      ) : (
        <Table<ToolAction>
          rowKey="id" size="small" pagination={false} dataSource={actions} scroll={{ x: 700 }}
          columns={[
            {
              title: 'Action', dataIndex: 'description',
              render: (_: unknown, a: ToolAction) => (
                <div className={a.status === 'CANCELLED' ? 'text-gray-400 line-through' : ''}>
                  {kinds.length > 1 && <div className="text-[11px] font-medium uppercase tracking-wide text-gray-500 no-underline">{a.kind_name}</div>}
                  <div className="whitespace-pre-wrap text-gray-900">{a.description}</div>
                  {a.evidence && <div className="mt-0.5 text-[12px] text-gray-500 no-underline">Evidence: {a.evidence}</div>}
                  {a.status === 'CANCELLED' && a.status_reason && <div className="mt-0.5 text-[12px] text-gray-500">Cancelled: {a.status_reason}</div>}
                </div>
              ),
            },
            {
              title: 'Owner and due date', dataIndex: 'owner_name', width: 160,
              render: (_: unknown, a: ToolAction) => (
                <div className="space-y-0.5">
                  <div>{a.owner_name ?? <span className="text-gray-400">Not assigned</span>}</div>
                  <div className="text-[12px]"><DueDate date={a.due_date} late={a.overdue} done={a.status === 'DONE' || a.status === 'CANCELLED'} /></div>
                </div>
              ),
            },
            {
              title: 'Status', dataIndex: 'status', width: 160,
              render: (_: unknown, a: ToolAction) => (
                <div className="space-y-1">
                  <StatusTag tone={STATUS_TONE[a.status]}>{a.status_name}</StatusTag>
                  {a.status === 'DONE' && <div className="text-[11px] text-gray-500">{fmtDateTime(a.done_at)}{a.done_by_name ? ` · ${a.done_by_name}` : ''}</div>}
                  {a.verified_at && <div className="flex items-center gap-1 text-[11px] text-emerald-700" title={a.verification_note ?? undefined}><BadgeCheck size={12} aria-hidden />Verified by {a.verified_by_name ?? 'unknown'}</div>}
                  {a.status === 'DONE' && a.needs_verification && !a.verified_at && <div className="text-[11px] font-medium text-amber-700">Awaiting verification</div>}
                </div>
              ),
            },
            ...(canEdit ? [{
              title: '', key: 'do', width: 150, align: 'right' as const,
              render: (_: unknown, a: ToolAction) => {
                const open = a.status === 'OPEN' || a.status === 'IN_PROGRESS';
                return (
                  <div className="flex flex-wrap justify-end gap-1">
                    {a.status === 'OPEN' && <Button size="small" disabled={busy} onClick={() => start(a, 'IN_PROGRESS')}>Start</Button>}
                    {open && <Button size="small" type="primary" ghost disabled={busy} icon={<Check size={12} />} onClick={() => start(a, 'DONE')}>Done</Button>}
                    {open && <Button size="small" disabled={busy} onClick={() => setDraft({ id: a.id, kind: a.kind, description: a.description, owner_id: a.owner_id, owner_name: a.owner_name, due_date: a.due_date, evidence: a.evidence ?? '' })}>Edit</Button>}
                    {open && <Tooltip title="Cancel the action"><Button size="small" disabled={busy} icon={<X size={12} />} aria-label="Cancel the action" onClick={() => start(a, 'CANCELLED')} /></Tooltip>}
                    {a.status === 'DONE' && !a.verified_at && <Tooltip title="Set back to in progress"><Button size="small" disabled={busy} icon={<RotateCcw size={12} />} aria-label="Set back to in progress" onClick={() => start(a, 'IN_PROGRESS')} /></Tooltip>}
                    {a.status === 'CANCELLED' && <Button size="small" disabled={busy} onClick={() => start(a, 'OPEN')}>Reinstate</Button>}
                    {a.status === 'DONE' && a.needs_verification && !a.verified_at && (
                      a.can_verify
                        ? <Button size="small" type="primary" disabled={busy} onClick={() => setVerify(a)}>Verify</Button>
                        : <Tooltip title="Verification is by a second person: not the owner, and not whoever marked the action as done."><span><Button size="small" disabled>Verify</Button></span></Tooltip>
                    )}
                  </div>
                );
              },
            }] : []),
          ]}
        />
      )}

      <Modal open={!!draft} title={draft?.id ? 'Edit the action' : 'Add an action'} okText="Save" destroyOnHidden width={560} onCancel={() => setDraft(null)} onOk={save} okButtonProps={{ loading: busy, disabled: !draft || draft.description.trim().length < 5 }}>
        {draft && (
          <div className="space-y-3 pt-1">
            {kinds.length > 1 && <FormRow label="Type"><Select className="w-full" value={draft.kind} onChange={(kind) => setDraft({ ...draft, kind })} options={kinds} /></FormRow>}
            <FormRow label="What is to be done"><Input.TextArea rows={3} maxLength={2000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></FormRow>
            <div className="grid grid-cols-2 gap-3">
              <FormRow label="Owner"><UserSelect value={draft.owner_id} name={draft.owner_name} onChange={(owner_id) => setDraft({ ...draft, owner_id })} /></FormRow>
              <FormRow label="Due date"><DatePicker className="w-full" value={draft.due_date ? dayjs(draft.due_date) : null} onChange={(d) => setDraft({ ...draft, due_date: d ? d.endOf('day').toISOString() : null })} /></FormRow>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!step} title={stepTitle} okText="Confirm" destroyOnHidden onCancel={closeStep} okButtonProps={{ loading: busy, disabled: !stepOk }}
        onOk={() => step && run({ method: 'post', path: `/actions/${step.action.id}/status`, body: { status: step.to, evidence: evidence.trim() || null, reason: reason.trim() || null, done_at: step.to === 'DONE' ? doneAt : null } }, { ok: 'Action updated', done: closeStep })}
      >
        {step && (
          <div className="space-y-3 pt-1">
            <p className="text-sm text-gray-700">{step.action.description}</p>
            {step.to === 'DONE' && (
              <>
                <FormRow label={needsEvidence ? 'Evidence' : 'Evidence (optional)'} hint="What shows the action was carried out: a record number, a document, an observation.">
                  <Input.TextArea rows={3} maxLength={4000} value={evidence} onChange={(e) => setEvidence(e.target.value)} />
                </FormRow>
                <FormRow label="Done at" hint="Leave empty for now.">
                  <DatePicker showTime className="w-full" value={doneAt ? dayjs(doneAt) : null} disabledDate={(d) => d.isAfter(dayjs())} onChange={(d) => setDoneAt(d ? d.toISOString() : null)} />
                </FormRow>
              </>
            )}
            {needsReason && <FormRow label="Reason"><Input.TextArea rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (at least 10 characters)" /></FormRow>}
          </div>
        )}
      </Modal>

      <Modal
        open={!!verify} title="Verify the action" okText="Verify" destroyOnHidden onCancel={() => { setVerify(null); setNote(''); }} okButtonProps={{ loading: busy, disabled: note.trim().length < 5 }}
        onOk={() => verify && run({ method: 'post', path: `/actions/${verify.id}/verify`, body: { note: note.trim() } }, { ok: 'Action verified', done: () => { setVerify(null); setNote(''); } })}
      >
        {verify && (
          <div className="space-y-3 pt-1">
            <p className="text-sm text-gray-700">{verify.description}</p>
            {verify.evidence && <p className="rounded bg-gray-50 px-3 py-2 text-[12px] text-gray-700">Evidence: {verify.evidence}</p>}
            <FormRow label="What was checked" hint="You verify as a second person. Your name and the time are recorded.">
              <Input.TextArea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
            </FormRow>
          </div>
        )}
      </Modal>
    </Section>
  );
}

// ─────────────────────────── Signatures and history ───────────────────────────

const PART: Record<string, string> = {
  QualityTools: 'Decision', QtInvestigation: 'Investigation', QtWhyStep: '5-why step', QtFishboneCause: 'Fishbone cause', QtDeviationAssessment: 'Classification and recurrence',
  QtBatchImpact: 'Batch impact', QtAction: 'Action', QtImpactArea: 'Impact area', QtChangeAssessment: 'Change assessment', QtEffectivenessCheck: 'Effectiveness check',
};
const ACTION: Record<string, string> = { CREATE: 'Added', UPDATE: 'Changed', SIGN: 'Signed', DELETE: 'Removed' };

/** Signatures on the tools of this record, and every recorded change to them. Loaded when opened. */
export function ToolsHistory({ ticketId }: { ticketId: string }) {
  const [open, setOpen] = useState(false);
  const q = useToolHistory(ticketId, open);
  return (
    <Section title="Signatures and history" aside={<Button size="small" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? 'Hide' : 'Show'}</Button>}>
      {!open && <p className="text-[12px] text-gray-500">Who signed what on these tools, and every recorded change with its reason.</p>}
      {open && q.isLoading && <Loading label="Loading history" />}
      {open && q.error && <ErrorState error={q.error} what="The history" onRetry={() => q.refetch()} />}
      {open && q.data && (
        <div className="space-y-4">
          <div>
            <h4 className="mb-1.5 text-[12px] font-semibold text-gray-800">Signatures</h4>
            {q.data.signatures.length === 0 ? <p className="text-[12px] text-gray-500">Nothing has been signed yet.</p> : (
              <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
                {q.data.signatures.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-[12px]">
                    <span className="font-medium text-gray-900">{s.meaning}</span>
                    <span className="text-gray-600">{s.user_name} · {fmtDateTime(s.signed_at)}</span>
                    {s.reason && <span className="w-full text-gray-500">Reason: {s.reason}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h4 className="mb-1.5 text-[12px] font-semibold text-gray-800">Changes</h4>
            {q.data.entries.length === 0 ? <p className="text-[12px] text-gray-500">No change has been recorded yet.</p> : (
              <Table
                rowKey="id" size="small" pagination={q.data.entries.length > 25 ? { pageSize: 25, size: 'small' } : false} dataSource={q.data.entries} scroll={{ x: 760 }}
                columns={[
                  { title: 'When', dataIndex: 'created_at', width: 150, render: (v: string) => fmtDateTime(v) },
                  { title: 'Who', dataIndex: 'user_name', width: 140 },
                  { title: 'Part', dataIndex: 'part', width: 170, render: (v: string) => PART[v] ?? v },
                  { title: 'What', key: 'what', render: (_, e) => <span>{ACTION[e.action] ?? words(e.action)}{e.field ? ` ${e.field}` : ''}{e.new_value ? <span className="text-gray-500">{e.old_value ? `: ${e.old_value} → ${e.new_value}` : `: ${e.new_value}`}</span> : null}</span> },
                  { title: 'Reason', dataIndex: 'reason', width: 200, render: (v: string | null) => v ?? '' },
                ]}
              />
            )}
          </div>
        </div>
      )}
    </Section>
  );
}

export { fmtDate, fmtDateTime };
