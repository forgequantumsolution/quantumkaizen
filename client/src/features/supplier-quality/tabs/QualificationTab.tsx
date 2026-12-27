// Qualification: the steps the supplier goes through for its risk class, each
// with an owner, a due date, a result and a note of the evidence, and the signed
// decision. A decision can move lines of the approved supplier list with it.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Checkbox, Input, Modal, Select, Steps, Table, Tooltip } from 'antd';
import { Plus, Trash2 } from 'lucide-react';
import { useHasPermission } from '@/stores/authStore';
import {
  errorText, useAuditOptions, useCancelQualification, useDecideQualification, useOptions, useQualification, useStartQualification, useUpdateStep,
  type Qualification, type QualificationStep, type StepStatus, type SupplierDetail, type TrialBatch,
} from '../api';
import {
  ASL_STATUS, Card, DueDate, Empty, Field, Labelled, Loading, LoadError, QUAL_TYPE, QualTag, RISK_CLASS, STEP_STATUS, SignModal, Tag, dateInput, fmtDate, options,
} from '../components/shared';

type Decision = 'APPROVED' | 'CONDITIONAL' | 'REJECTED';
const DECISION: Record<Decision, string> = { APPROVED: 'Approve', CONDITIONAL: 'Approve with conditions', REJECTED: 'Reject' };
const ERR = 'rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800';

function StepModal({ q, step, onClose }: { q: Qualification; step: QualificationStep; onClose: () => void }) {
  const save = useUpdateStep(q.id);
  const { data: opts } = useOptions();
  const canPickAudit = useHasPermission('audit_register.read');
  const isAudit = step.step_key === 'AUDIT';
  const isTrial = step.step_key === 'TRIAL_BATCHES';
  const [status, setStatus] = useState<StepStatus>(step.status);
  const [result, setResult] = useState<string | undefined>(step.result ?? undefined);
  const [owner, setOwner] = useState<string | undefined>(step.owner_id ?? undefined);
  const [due, setDue] = useState(dateInput(step.due_date));
  const [note, setNote] = useState(step.evidence_note ?? '');
  const [audit, setAudit] = useState<string | undefined>(step.audit_register_id ?? undefined);
  const [auditText, setAuditText] = useState(step.audit_number ?? '');
  const [auditSearch, setAuditSearch] = useState('');
  const [batches, setBatches] = useState<TrialBatch[]>(step.trial_batches);
  const { data: audits, isFetching } = useAuditOptions(auditSearch, isAudit && canPickAudit);
  const done = status === 'DONE';
  const auditRef = canPickAudit ? audit : auditText.trim() || undefined;
  const ready = (!done || (!!result && note.trim().length > 0 && (!isAudit || !!auditRef) && (!isTrial || (batches.length > 0 && batches.every((b) => b.batch_no.trim())))));
  const auditItems = [
    ...(step.audit_register_id && !(audits ?? []).some((a) => a.id === step.audit_register_id) ? [{ value: step.audit_register_id, label: `${step.audit_number} · ${step.audit_title}` }] : []),
    ...(audits ?? []).map((a) => ({ value: a.id, label: `${a.register_number} · ${a.title}` })),
  ];
  const submit = () => save.mutate({ stepId: step.id, body: {
    status, result: done ? result : null, owner_id: owner ?? null, due_date: due || null, evidence_note: note.trim() || null,
    ...(isAudit ? { audit_register_id: auditRef ?? null } : {}),
    ...(isTrial ? { trial_batches: batches.map((b) => ({ batch_no: b.batch_no.trim(), result: b.result, note: b.note?.trim() || null })) } : {}),
  } }, { onSuccess: onClose });

  return (
    <Modal open width={640} title={step.label} okText="Save step" onCancel={onClose} onOk={submit} okButtonProps={{ disabled: !ready, loading: save.isPending }} destroyOnHidden maskClosable={false}>
      <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
        <Labelled label="Status" hint={step.required ? 'Required for this risk class.' : 'Optional for this risk class.'}>
          <Select className="w-full" value={status} onChange={setStatus} options={options(STEP_STATUS, step.required ? ['NOT_APPLICABLE'] : [])} />
        </Labelled>
        <Labelled label="Result" hint={done ? undefined : 'Given when the step is done.'}>
          <Select className="w-full" disabled={!done} value={done ? result : undefined} onChange={setResult} placeholder="Pass or fail" options={[{ value: 'PASS', label: 'Pass' }, { value: 'FAIL', label: 'Fail' }]} />
        </Labelled>
        <Labelled label="Owner"><Select className="w-full" allowClear showSearch optionFilterProp="label" placeholder="Nobody yet" value={owner} onChange={setOwner} options={(opts?.users ?? []).map((u) => ({ value: u.id, label: u.name }))} /></Labelled>
        <Labelled label="Due date"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Labelled>
        {isAudit && (
          <Labelled label="Audit in the Audit module" className="sm:col-span-2" hint="The audit itself is planned, run and reported in the Audit module; this step only points at it.">
            {canPickAudit
              ? <Select className="w-full" allowClear showSearch filterOption={false} onSearch={setAuditSearch} loading={isFetching} placeholder="Search by audit number or title" value={audit} onChange={setAudit} options={auditItems} />
              : <Input value={auditText} onChange={(e) => setAuditText(e.target.value)} placeholder="Audit number, for example AR-2026-0012" />}
          </Labelled>
        )}
        {isTrial && (
          <div className="sm:col-span-2">
            <div className="flex items-center justify-between"><span className="text-[13px] font-medium text-gray-800">Trial or sample batches</span><Button size="small" icon={<Plus size={13} />} disabled={batches.length >= 20} onClick={() => setBatches([...batches, { batch_no: '', result: 'PENDING', note: '' }])}>Add batch</Button></div>
            {batches.length === 0 && <p className="mt-1 text-[12px] text-gray-500">No batches recorded yet. At least one is needed to complete the step.</p>}
            <div className="mt-1 space-y-1.5">
              {batches.map((b, i) => {
                const change = (patch: Partial<TrialBatch>) => setBatches(batches.map((x, k) => (k === i ? { ...x, ...patch } : x)));
                return (
                  <div key={i} className="grid grid-cols-[1fr_110px_1.4fr_28px] items-center gap-1.5">
                    <Input size="small" aria-label="Batch number" placeholder="Batch number" maxLength={80} value={b.batch_no} onChange={(e) => change({ batch_no: e.target.value })} />
                    <Select size="small" aria-label="Result" value={b.result} onChange={(v) => change({ result: v })} options={[{ value: 'PASS', label: 'Pass' }, { value: 'FAIL', label: 'Fail' }, { value: 'PENDING', label: 'Pending' }]} />
                    <Input size="small" aria-label="Note" placeholder="Result note" maxLength={500} value={b.note ?? ''} onChange={(e) => change({ note: e.target.value })} />
                    <Button size="small" type="text" aria-label="Remove batch" icon={<Trash2 size={13} />} onClick={() => setBatches(batches.filter((_, k) => k !== i))} />
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <Labelled label="Evidence note" className="sm:col-span-2" hint={done ? 'Required to complete the step: what was reviewed and where it is kept.' : undefined}>
          <Input.TextArea rows={3} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Labelled>
        {save.error ? <p role="alert" className={`${ERR} sm:col-span-2`}>{errorText(save.error)}</p> : null}
      </div>
    </Modal>
  );
}

function DecideModal({ q, supplier, decision, onClose }: { q: Qualification; supplier: SupplierDetail; decision: Decision; onClose: () => void }) {
  const decide = useDecideQualification(q.id);
  const [conditions, setConditions] = useState('');
  // Lines this decision can carry: anything not disqualified. Pending lines are ticked to start with.
  const movable = decision === 'REJECTED' ? [] : supplier.approvals.filter((a) => a.status !== 'DISQUALIFIED');
  const [entries, setEntries] = useState<string[]>(movable.filter((a) => a.status === 'PENDING').map((a) => a.id));
  return (
    <SignModal
      title={`${DECISION[decision]}: ${q.qual_no}`} okText="Sign decision" danger={decision === 'REJECTED'} busy={decide.isPending} error={decide.error}
      ready={decision !== 'CONDITIONAL' || conditions.trim().length > 0}
      intro={decision === 'REJECTED' ? <>The qualification of <b>{supplier.name}</b> is rejected. Lines on the approved supplier list are not changed by this; suspend or disqualify them there.</> : <>The qualification of <b>{supplier.name}</b> is {decision === 'APPROVED' ? 'approved' : 'approved with conditions'}.</>}
      onClose={onClose}
      onSign={(sig) => decide.mutate({ decision, ...sig, ...(decision === 'CONDITIONAL' ? { conditions: conditions.trim() } : {}), entry_ids: entries }, { onSuccess: onClose })}
    >
      {decision === 'CONDITIONAL' && <Labelled label="Conditions"><Input.TextArea rows={2} maxLength={2000} value={conditions} onChange={(e) => setConditions(e.target.value)} placeholder="For example: on-site audit within six months" /></Labelled>}
      {movable.length > 0 && (
        <div>
          <p className="text-[13px] font-medium text-gray-800">Set these lines of the approved supplier list to {decision === 'APPROVED' ? 'approved' : 'conditional'}</p>
          <Checkbox.Group className="mt-1 flex flex-col gap-1" value={entries} onChange={(v) => setEntries(v as string[])}
            options={movable.map((a) => ({ value: a.id, label: `${a.material_code} · ${a.material_name}, ${a.site_name ?? 'all sites'} (now ${ASL_STATUS[a.status]?.toLowerCase()})` }))} />
          <p className="mt-1 text-[12px] text-gray-500">Each line gets its own entry in the audit trail under this signature. Lines left unticked stay as they are.</p>
        </div>
      )}
    </SignModal>
  );
}

function StartModal({ supplier, onClose, onStarted }: { supplier: SupplierDetail; onClose: () => void; onStarted: (id: string) => void }) {
  const start = useStartQualification(supplier.id);
  const [type, setType] = useState(supplier.qualifications.some((x) => x.status === 'APPROVED' || x.status === 'CONDITIONAL') ? 'REQUALIFICATION' : 'INITIAL');
  const [scope, setScope] = useState('');
  return (
    <Modal open title="Start a qualification" okText="Start" onCancel={onClose} okButtonProps={{ loading: start.isPending }} destroyOnHidden maskClosable={false}
      onOk={() => start.mutate({ type, scope: scope.trim() || null }, { onSuccess: (q) => { onClose(); onStarted(q.id); } })}>
      <div className="space-y-3 pt-1">
        <p className="text-sm text-gray-700">The steps are laid out for the supplier’s risk class as it is now: <b>{RISK_CLASS[supplier.profile.risk_class ?? 'NONE']}</b>.</p>
        <Labelled label="Kind"><Select className="w-full" value={type} onChange={setType} options={options(QUAL_TYPE)} /></Labelled>
        <Labelled label="Scope (optional)"><Input.TextArea rows={2} maxLength={1000} value={scope} onChange={(e) => setScope(e.target.value)} placeholder="Materials, sites or the reason for a for-cause qualification" /></Labelled>
        {start.error ? <p role="alert" className={ERR}>{errorText(start.error)}</p> : null}
      </div>
    </Modal>
  );
}

function CancelModal({ q, onClose }: { q: Qualification; onClose: () => void }) {
  const cancel = useCancelQualification(q.id);
  const [reason, setReason] = useState('');
  return (
    <Modal open title={`Cancel ${q.qual_no}`} okText="Cancel qualification" cancelText="Keep it" onCancel={onClose} okButtonProps={{ danger: true, disabled: reason.trim().length < 10, loading: cancel.isPending }} destroyOnHidden
      onOk={() => cancel.mutate({ reason: reason.trim() }, { onSuccess: onClose })}>
      <div className="space-y-3 pt-1">
        <p className="text-sm text-gray-700">The record and its steps are kept and shown as cancelled. A new qualification can then be started.</p>
        <Labelled label="Reason"><Input.TextArea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="At least 10 characters" /></Labelled>
        {cancel.error ? <p role="alert" className={ERR}>{errorText(cancel.error)}</p> : null}
      </div>
    </Modal>
  );
}

export default function QualificationTab({ supplier: s, canEdit, canCreate, canApprove }: { supplier: SupplierDetail; canEdit: boolean; canCreate: boolean; canApprove: boolean }) {
  const list = s.qualifications;
  const [picked, setPicked] = useState<string | null>(null);
  const currentId = picked && list.some((x) => x.id === picked) ? picked : (list.find((x) => x.status === 'IN_PROGRESS') ?? list[0])?.id ?? null;
  const { data: q, isLoading, error, refetch } = useQualification(currentId);
  const [step, setStep] = useState<QualificationStep | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const inProgress = list.some((x) => x.status === 'IN_PROGRESS');
  const noRisk = !s.profile.risk_class;
  const startButton = canCreate ? (
    <Tooltip title={noRisk ? 'Give the supplier a risk class first: it decides which steps are required.' : inProgress ? 'Decide or cancel the qualification in progress first.' : undefined}>
      <Button size="small" type="primary" icon={<Plus size={13} />} disabled={noRisk || inProgress} onClick={() => setStarting(true)}>Start qualification</Button>
    </Tooltip>
  ) : null;

  if (!list.length) {
    return (
      <Card>
        <Empty title="No qualification yet" hint="A qualification sets out the steps for the supplier’s risk class (questionnaire, documents, audit, trial batches, quality agreement) and ends in a signed decision." action={startButton} />
        {starting && <StartModal supplier={s} onClose={() => setStarting(false)} onStarted={setPicked} />}
      </Card>
    );
  }
  const open = q?.status === 'IN_PROGRESS';
  const current = q ? q.steps.findIndex((x) => x.status !== 'DONE' && x.status !== 'NOT_APPLICABLE') : -1;
  const decideButton = (d: Decision) => {
    const blockers = d === 'REJECTED' || !q ? [] : q.blockers[d];
    return (
      <Tooltip key={d} title={blockers.length ? <ul className="list-disc pl-4">{blockers.map((b) => <li key={b}>{b}</li>)}</ul> : undefined}>
        <Button size="small" type={d === 'APPROVED' ? 'primary' : 'default'} danger={d === 'REJECTED'} disabled={blockers.length > 0} onClick={() => setDecision(d)}>{DECISION[d]}</Button>
      </Tooltip>
    );
  };

  return (
    <div className="space-y-4">
      <Card title="Qualification" aside={<>
        {list.length > 1 && <Select size="small" aria-label="Qualification" style={{ width: 250 }} value={currentId ?? undefined} onChange={setPicked} options={list.map((x) => ({ value: x.id, label: `${x.qual_no} · ${QUAL_TYPE[x.type] ?? x.type} · ${fmtDate(x.created_at)}` }))} />}
        {startButton}
      </>}>
        {isLoading && <Loading />}
        {error ? <LoadError error={error} onRetry={() => refetch()} what="The qualification" /> : null}
        {q && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-[15px] font-semibold text-gray-900">{q.qual_no}</span>
              <QualTag status={q.status} />
              <span className="text-[13px] text-gray-600">{QUAL_TYPE[q.type] ?? q.type} · {RISK_CLASS[q.risk_class] ?? q.risk_class} risk · started {fmtDate(q.created_at)}</span>
              {open && <span className="ml-auto flex flex-wrap items-center gap-2">
                {canApprove && (['APPROVED', 'CONDITIONAL', 'REJECTED'] as Decision[]).map(decideButton)}
                {canEdit && <Button size="small" onClick={() => setCancelling(true)}>Cancel</Button>}
              </span>}
            </div>
            {open && canApprove && q.blockers.APPROVED.length > 0 && <p className="text-[12.5px] text-gray-600">Before it can be approved: {q.blockers.APPROVED.join(' ')}</p>}
            <div className="overflow-x-auto pb-1">
              <Steps size="small" labelPlacement="vertical" style={{ minWidth: 900 }} current={current === -1 ? q.steps.length : current}
                items={q.steps.map((x) => ({
                  title: <span className="text-[12px]">{x.label}</span>,
                  description: <span className="text-[11px]">{x.status === 'DONE' ? (x.result === 'FAIL' ? 'Failed' : 'Passed') : STEP_STATUS[x.status]}{x.required ? '' : ' · optional'}</span>,
                  status: x.status === 'DONE' ? (x.result === 'FAIL' ? 'error' : 'finish') : x.status === 'NOT_APPLICABLE' ? 'finish' : x.status === 'IN_PROGRESS' ? 'process' : 'wait',
                }))} />
            </div>
            {q.status !== 'IN_PROGRESS' && (
              <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-md bg-gray-50 p-3 sm:grid-cols-2 xl:grid-cols-4">
                <Field label={q.status === 'CANCELLED' ? 'Cancelled' : 'Decided'}>{q.decided_at ? `${fmtDate(q.decided_at)} by ${q.decided_by}` : null}</Field>
                <Field label="Reason" wide>{q.decision_reason}</Field>
                {q.conditions && <Field label="Conditions" wide>{q.conditions}</Field>}
                {q.scope && <Field label="Scope" wide>{q.scope}</Field>}
              </dl>
            )}
          </div>
        )}
      </Card>

      {q && (
        <Card title="Steps" flush>
          <Table<QualificationStep> size="small" rowKey="id" pagination={false} dataSource={q.steps} scroll={{ x: 1040 }}
            columns={[
              { title: '#', width: 40, dataIndex: 'sequence' },
              { title: 'Step', width: 250, render: (_, r) => <div><span className="font-medium text-gray-900">{r.label}</span><div className="text-[11.5px] text-gray-500">{r.required ? 'Required' : 'Optional for this risk class'}</div></div> },
              { title: 'Status', width: 130, render: (_, r) => r.status === 'DONE' ? <Tag tone={r.result === 'FAIL' ? 'bad' : 'good'}>{r.result === 'FAIL' ? 'Done · failed' : 'Done · passed'}</Tag> : <Tag tone={r.status === 'IN_PROGRESS' ? 'info' : 'neutral'}>{STEP_STATUS[r.status]}</Tag> },
              { title: 'Owner', width: 150, render: (_, r) => r.owner_name ?? <span className="text-gray-400">—</span> },
              { title: 'Due', width: 160, render: (_, r) => <DueDate date={r.due_date} late={r.overdue} /> },
              { title: 'Evidence', render: (_, r) => (
                <div className="space-y-0.5 text-[12.5px]">
                  {r.audit_register_id && <div>Audit <Link className="text-blue-700 hover:underline" to={`/audit/register/${r.audit_register_id}`}>{r.audit_number ?? 'linked'}</Link>{r.audit_title ? ` · ${r.audit_title}` : ''}</div>}
                  {r.trial_batches.length > 0 && <div>{r.trial_batches.map((b) => `${b.batch_no}: ${b.result.toLowerCase()}`).join('; ')}</div>}
                  {r.evidence_note ? <div className="whitespace-pre-wrap text-gray-700">{r.evidence_note}</div> : !r.audit_register_id && !r.trial_batches.length ? <span className="text-gray-400">—</span> : null}
                  {r.completed_at && <div className="text-[11.5px] text-gray-500">Completed {fmtDate(r.completed_at)} by {r.completed_by}</div>}
                </div>
              ) },
              ...(open && canEdit ? [{ title: '', width: 90, render: (_: unknown, r: QualificationStep) => <Button size="small" onClick={() => setStep(r)}>Update</Button> }] : []),
            ]} />
        </Card>
      )}

      {q && step && <StepModal q={q} step={step} onClose={() => setStep(null)} />}
      {q && decision && <DecideModal q={q} supplier={s} decision={decision} onClose={() => setDecision(null)} />}
      {q && cancelling && <CancelModal q={q} onClose={() => setCancelling(false)} />}
      {starting && <StartModal supplier={s} onClose={() => setStarting(false)} onStarted={setPicked} />}
    </div>
  );
}
