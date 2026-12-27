// The written response: for each observation the root cause, the response text
// and the corrective and preventive commitments; then the signed approval of
// the whole package and the record of its submission.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, DatePicker, Empty, Form, Input, Modal, Select, Table } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { Check, PenLine, Pencil, Plus } from 'lucide-react';
import SignDialog from '@/features/lims/resources/SignDialog';
import { DueDate, Field, Fields, ReasonModal, RemoteSelect, Section, StatusTag, fmtDate } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import PersonSelect from './PersonSelect';
import { CLASSIFICATION, COMMITMENT_STATE, type Commitment, type InspectionActionRun, type InspectionDetail, type Observation } from '../api';

/** Noon on the chosen day, so the date is the same in every time zone; an unchanged date is sent back as it was. */
const dueIso = (d: Dayjs, was?: string) => (was && dayjs(was).isSame(d, 'day') ? was : d.hour(12).minute(0).second(0).millisecond(0).toISOString());
const COMMITMENT_STATUSES = ['CLOSED_OUT', 'RESPONSE_DUE', 'RESPONSE_SUBMITTED', 'COMMITMENTS_IN_PROGRESS'];

/** Root cause and response of one observation: read-only text, or two boxes with a Save button. */
function ResponseText({ observation: o, canEdit, busy, run }: { observation: Observation; canEdit: boolean; busy: boolean; run: InspectionActionRun }) {
  const [root, setRoot] = useState(o.root_cause_summary ?? '');
  const [text, setText] = useState(o.response_text ?? '');
  useEffect(() => { setRoot(o.root_cause_summary ?? ''); setText(o.response_text ?? ''); }, [o.root_cause_summary, o.response_text]);
  const changed = root !== (o.root_cause_summary ?? '') || text !== (o.response_text ?? '');
  if (!canEdit) {
    return (
      <dl className="grid grid-cols-1 gap-y-3">
        <Field label="Root cause">{o.root_cause_summary}</Field>
        <Field label="Response">{o.response_text}</Field>
      </dl>
    );
  }
  return (
    <div className="space-y-2">
      <label className="block text-[12px] font-medium text-gray-700">Root cause
        <Input.TextArea className="mt-1" rows={2} maxLength={8000} value={root} onChange={(e) => setRoot(e.target.value)} placeholder="Why it happened, in a few sentences" />
      </label>
      <label className="block text-[12px] font-medium text-gray-700">Response
        <Input.TextArea className="mt-1" rows={4} maxLength={12000} value={text} onChange={(e) => setText(e.target.value)} placeholder="The text that goes to the authority for this observation" />
      </label>
      <div className="flex items-center gap-2">
        <Button size="small" type="primary" disabled={!changed} loading={busy && changed} onClick={() => run({ method: 'put', path: `/observations/${o.id}/response`, body: { root_cause_summary: root.trim() || null, response_text: text.trim() || null } }, `Response to observation ${o.observation_no} saved`)}>Save response</Button>
        {changed && <span className="text-[12px] text-amber-700">Not saved yet</span>}
      </div>
    </div>
  );
}

export default function ResponsePanel({ inspection: ins, busy, run }: { inspection: InspectionDetail; busy: boolean; run: InspectionActionRun }) {
  const me = useAuthStore((s) => s.user?.id) ?? null;
  const r = ins.response;
  const canRespond = ins.editable.response;
  const canCommit = ins.editable.commitments;
  const commitmentsOpen = COMMITMENT_STATUSES.includes(ins.status);
  const active = ins.observations.filter((o) => !o.is_withdrawn);
  const [form] = Form.useForm();
  const [doneForm] = Form.useForm();
  const [subForm] = Form.useForm();
  const [editing, setEditing] = useState<{ observation: Observation; commitment: Commitment | null } | null>(null);
  const [completing, setCompleting] = useState<Commitment | null>(null);
  const [cancelling, setCancelling] = useState<Commitment | null>(null);
  const [signing, setSigning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const needsReason = r.commitment_change_needs_reason;

  const startCommitment = (observation: Observation, commitment: Commitment | null) => {
    form.resetFields();
    if (commitment) form.setFieldsValue({ kind: commitment.kind, description: commitment.description, owner_id: commitment.owner_id, due_at: dayjs(commitment.due_at), ticket_id: commitment.ticket_id });
    else form.setFieldsValue({ kind: 'CORRECTIVE' });
    setEditing({ observation, commitment });
  };
  const submitCommitment = async () => {
    if (!editing) return;
    let v: { kind: string; description: string; owner_id: string; due_at: Dayjs; ticket_id?: string | null; reason?: string };
    try { v = await form.validateFields(); } catch { return; }
    const body = { kind: v.kind, description: v.description, owner_id: v.owner_id, due_at: dueIso(v.due_at, editing.commitment?.due_at), ticket_id: v.ticket_id ?? null, reason: v.reason ?? null };
    if (editing.commitment) run({ method: 'put', path: `/commitments/${editing.commitment.id}`, body }, 'Commitment saved', () => setEditing(null));
    else run({ method: 'post', path: `/observations/${editing.observation.id}/commitments`, body }, 'Commitment added', () => setEditing(null));
  };
  const submitComplete = async () => {
    if (!completing) return;
    let v: { completion_note: string; completed_at: Dayjs };
    try { v = await doneForm.validateFields(); } catch { return; }
    run({ method: 'post', path: `/commitments/${completing.id}/complete`, body: { completion_note: v.completion_note, completed_at: v.completed_at.toISOString() } }, `Commitment ${completing.commitment_no} completed`, () => setCompleting(null));
  };
  const submitSubmission = async () => {
    let v: { response_submitted_at: Dayjs; response_reference?: string };
    try { v = await subForm.validateFields(); } catch { return; }
    run({ method: 'put', path: '/response/submission', body: { response_submitted_at: v.response_submitted_at.toISOString(), response_reference: v.response_reference ?? null } }, 'Submission recorded', () => setSubmitting(false));
  };

  if (['PLANNED', 'IN_PROGRESS'].includes(ins.status) && active.length === 0) {
    return <Section title="Response and commitments"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="The response is written after the close-out, once the observations are recorded." /></Section>;
  }

  return (
    <div className="space-y-4">
      <Section
        title="Response package"
        aside={
          <>
            {r.can_approve && <Button size="small" type="primary" icon={<PenLine size={13} />} disabled={r.gaps.length > 0 || busy} onClick={() => setSigning(true)}>Approve and sign</Button>}
            {ins.editable.submission && r.approved_at && <Button size="small" icon={<Pencil size={12} />} onClick={() => { subForm.resetFields(); subForm.setFieldsValue({ response_submitted_at: r.submitted_at ? dayjs(r.submitted_at) : dayjs(), response_reference: r.reference ?? undefined }); setSubmitting(true); }}>{r.submitted_at ? 'Change submission' : 'Record submission'}</Button>}
          </>
        }
      >
        <Fields>
          <Field label="Response due"><DueDate date={r.due_at} late={r.overdue} done={!!r.submitted_at || !['CLOSED_OUT', 'RESPONSE_DUE'].includes(ins.status)} /></Field>
          <Field label="Rule">{`${r.rule.days} ${r.rule.working_days ? 'working' : 'calendar'} days after close-out${r.rule.own ? ' (set for this inspection)' : ''}`}</Field>
          <Field label="Closed out on site">{ins.actual_end && fmtDate(ins.actual_end)}</Field>
          <Field label="Approval">{r.approved_at ? <StatusTag tone="good"><Check size={11} />Approved {fmtDate(r.approved_at)}{r.approved_by_name ? ` by ${r.approved_by_name}` : ''}</StatusTag> : <StatusTag tone="neutral">Not approved</StatusTag>}</Field>
          <Field label="Submitted to the authority">{r.submitted_at ? fmtDate(r.submitted_at) : <span className="text-gray-500">Not yet</span>}</Field>
          <Field label="Submission reference">{r.reference}</Field>
        </Fields>
        {ins.status === 'RESPONSE_DUE' && !r.approved_at && r.gaps.length > 0 && (
          <Alert
            className="mt-3" type="warning" showIcon message="Before the response package can be approved"
            description={<ul className="mt-1 list-disc space-y-0.5 pl-4 text-[13px]">{r.gaps.map((g) => <li key={g}>{g.replace(/^\w/, (c) => c.toUpperCase())}</li>)}</ul>}
          />
        )}
        {ins.status === 'RESPONSE_DUE' && !r.approved_at && r.gaps.length === 0 && <p className="mt-3 text-[13px] text-gray-600">The package is complete. It is approved with an electronic signature; any later change to a response or a commitment withdraws the approval.</p>}
        {ins.status === 'RESPONSE_DUE' && r.approved_at && !r.submitted_at && <p className="mt-3 text-[13px] text-gray-600">Approved. Record the date it was sent to the authority, then use "Record response submitted" at the top of the page.</p>}
      </Section>

      {active.length === 0 ? (
        <Section title="Observations"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No observations were recorded, so there is nothing to respond to." /></Section>
      ) : active.map((o) => (
        <Section
          key={o.id} title={`Observation ${o.observation_no}${o.authority_reference ? ` · ${o.authority_reference}` : ''}`}
          aside={<StatusTag tone={CLASSIFICATION[o.classification]?.tone ?? 'neutral'}>{o.classification_name}</StatusTag>}
        >
          <p className="mb-3 whitespace-pre-wrap rounded-md bg-gray-50 px-3 py-2 text-[13px] text-gray-800">{o.text}</p>
          <ResponseText observation={o} canEdit={canRespond} busy={busy} run={run} />

          <div className="mt-4 flex items-center justify-between">
            <h4 className="text-[12px] font-semibold text-gray-900">Commitments</h4>
            {canCommit && <Button size="small" icon={<Plus size={13} />} onClick={() => startCommitment(o, null)}>Add a commitment</Button>}
          </div>
          {o.commitments.length === 0 ? <p className="mt-1 text-[13px] text-gray-600">{canCommit ? 'None yet. Add each corrective and preventive action promised to the authority, with its owner and date.' : 'No commitments.'}</p> : (
            <Table<Commitment>
              className="mt-2" size="small" rowKey="id" pagination={false} dataSource={o.commitments} scroll={{ x: 900 }}
              rowClassName={(c) => (c.state === 'OVERDUE' ? 'bg-red-50/40' : '')}
              columns={[
                { title: 'No.', width: 55, render: (_, c) => <span className="tabular-nums">{c.commitment_no}</span> },
                { title: 'Type', width: 100, render: (_, c) => (c.kind === 'CORRECTIVE' ? 'Corrective' : 'Preventive') },
                { title: 'Commitment', render: (_, c) => <div className="min-w-[220px] whitespace-pre-wrap">{c.description}{c.completion_note && <div className="text-[11.5px] text-gray-500">Done: {c.completion_note}</div>}{c.cancel_reason && <div className="text-[11.5px] text-gray-500">Cancelled: {c.cancel_reason}</div>}</div> },
                { title: 'Owner', width: 140, ellipsis: true, render: (_, c) => c.owner_name ?? <span className="text-gray-400">—</span> },
                { title: 'Due', width: 190, render: (_, c) => <span className="text-[12px]"><DueDate date={c.due_at} late={c.state === 'OVERDUE'} done={c.status !== 'OPEN'} /></span> },
                { title: 'Status', width: 110, render: (_, c) => <StatusTag tone={COMMITMENT_STATE[c.state]?.tone ?? 'neutral'}>{COMMITMENT_STATE[c.state]?.label ?? c.state}</StatusTag> },
                { title: 'CAPA', width: 120, render: (_, c) => (c.ticket ? <Link to={`/tickets/${c.ticket.id}`} className="font-medium text-blue-700 hover:underline" title={c.ticket.title ?? undefined}>{c.ticket.number ?? 'Open'}</Link> : <span className="text-gray-400">—</span>) },
                {
                  title: '', width: 210,
                  render: (_, c) => (c.status === 'OPEN' && commitmentsOpen ? (
                    <span className="flex items-center gap-1">
                      {(canCommit || c.owner_id === me) && <Button size="small" disabled={busy} onClick={() => { doneForm.resetFields(); doneForm.setFieldsValue({ completed_at: dayjs() }); setCompleting(c); }}>Complete</Button>}
                      {canCommit && <Button size="small" type="text" icon={<Pencil size={12} />} onClick={() => startCommitment(o, c)}>Edit</Button>}
                      {canCommit && <Button size="small" type="text" danger onClick={() => setCancelling(c)}>Cancel</Button>}
                    </span>
                  ) : null),
                },
              ]}
            />
          )}
        </Section>
      ))}

      <Modal open={!!editing} title={editing?.commitment ? `Edit commitment ${editing.commitment.commitment_no}` : editing ? `Add a commitment to observation ${editing.observation.observation_no}` : ''} okText="Save" okButtonProps={{ loading: busy }} onOk={submitCommitment} onCancel={() => setEditing(null)} destroyOnHidden width={600}>
        <Form form={form} layout="vertical" requiredMark="optional">
          {editing?.commitment && needsReason && <Alert className="mb-3" type="info" showIcon message="The response has been submitted: the wording is fixed. The owner and the due date can be changed with a reason." />}
          <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-[160px_1fr]">
            <Form.Item name="kind" label="Type" rules={[{ required: true }]}><Select disabled={!!editing?.commitment && needsReason} options={[{ value: 'CORRECTIVE', label: 'Corrective' }, { value: 'PREVENTIVE', label: 'Preventive' }]} /></Form.Item>
            <Form.Item name="due_at" label="Due date" rules={[{ required: true, message: 'Give the date promised' }]}><DatePicker className="w-full" /></Form.Item>
          </div>
          <Form.Item name="description" label="What is promised" rules={[{ required: true, message: 'Describe the commitment' }, { min: 10, message: 'At least 10 characters' }]}>
            <Input.TextArea rows={3} maxLength={4000} disabled={!!editing?.commitment && needsReason} />
          </Form.Item>
          <Form.Item name="owner_id" label="Owner" rules={[{ required: true, message: 'Choose the owner' }]}><PersonSelect initialLabel={editing?.commitment?.owner_name} /></Form.Item>
          <Form.Item name="ticket_id" label="CAPA that carries the work (optional)">
            <TicketSelect initialLabel={editing?.commitment?.ticket?.number} />
          </Form.Item>
          {editing?.commitment && needsReason && (
            <Form.Item name="reason" label="Reason for the change" rules={[{ required: true, message: 'Give the reason' }, { min: 10, message: 'At least 10 characters' }]}><Input.TextArea rows={2} maxLength={1000} /></Form.Item>
          )}
        </Form>
      </Modal>

      <Modal open={!!completing} title={completing ? `Complete commitment ${completing.commitment_no}` : ''} okText="Mark as completed" okButtonProps={{ loading: busy }} onOk={submitComplete} onCancel={() => setCompleting(null)} destroyOnHidden>
        {completing && <p className="mb-3 rounded-md bg-gray-50 px-3 py-2 text-[13px] text-gray-700">{completing.description}</p>}
        <Form form={doneForm} layout="vertical" requiredMark="optional">
          <Form.Item name="completed_at" label="Completed on" rules={[{ required: true, message: 'Give the date' }]}><DatePicker className="w-full" disabledDate={(d) => d.isAfter(dayjs().endOf('day'))} /></Form.Item>
          <Form.Item name="completion_note" label="What was done, and where the evidence is" rules={[{ required: true, message: 'Say what was done' }, { min: 10, message: 'At least 10 characters' }]}><Input.TextArea rows={3} maxLength={4000} /></Form.Item>
        </Form>
      </Modal>

      <Modal open={submitting} title="Submission of the response" okText="Save" okButtonProps={{ loading: busy }} onOk={submitSubmission} onCancel={() => setSubmitting(false)} destroyOnHidden>
        <Form form={subForm} layout="vertical" requiredMark="optional">
          <Form.Item name="response_submitted_at" label="Date submitted to the authority" rules={[{ required: true, message: 'Give the date' }]}><DatePicker className="w-full" disabledDate={(d) => d.isAfter(dayjs().endOf('day'))} /></Form.Item>
          <Form.Item name="response_reference" label="Reference" extra="Letter number, portal reference or courier receipt."><Input maxLength={200} /></Form.Item>
        </Form>
      </Modal>

      <SignDialog
        open={signing} title="Approve the response package"
        description={`You approve the responses to ${active.length} ${active.length === 1 ? 'observation' : 'observations'} and their commitments as they stand now. Your signature is recorded with your name, the time and the reason.`}
        confirmLabel="Sign and approve" loading={busy} onCancel={() => setSigning(false)}
        onConfirm={(s) => run({ method: 'post', path: '/response/approve', body: { reason: s.reason, credential: s.credential } }, 'Response package approved', () => setSigning(false))}
      />

      <ReasonModal
        open={!!cancelling} title={cancelling ? `Cancel commitment ${cancelling.commitment_no}` : ''} okText="Cancel commitment" busy={busy}
        intro="The commitment stays on the record, marked cancelled with this reason."
        onCancel={() => setCancelling(null)}
        onOk={(reason) => cancelling && run({ method: 'post', path: `/commitments/${cancelling.id}/cancel`, body: { reason } }, 'Commitment cancelled', () => setCancelling(null))}
      />
    </div>
  );
}

/** A CAPA picked from the quality records the user may read. */
function TicketSelect({ value, onChange, initialLabel }: { value?: string | null; onChange?: (v: string | null) => void; initialLabel?: string | null }) {
  return (
    <RemoteSelect
      url="/inspections/lookups/tickets" value={value ?? null} initialLabel={initialLabel} placeholder="Search by number or title"
      label={(t) => [t.number, t.title, t.type].filter(Boolean).join(' · ')} onChange={(id) => onChange?.(id)}
      fallback={<p className="rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">You do not have access to quality records, so none can be linked from here.</p>}
    />
  );
}
