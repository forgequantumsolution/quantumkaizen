// One corrective action request: header with number, status and the next
// actions; a stage stepper; the request, the supplier's response, verification
// and closure. Closing is signed.
import { useState } from 'react';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { Link, useParams } from 'react-router-dom';
import { Button, Input, Modal, Select, Steps } from 'antd';
import { ArrowLeft, Pencil } from 'lucide-react';
import { useHasPermission } from '@/stores/authStore';
import { errorText, useOptions, useScar, useScarTransition, useUpdateScar, type Scar, type ScarStatus } from './api';
import { Card, Field, Labelled, Loading, LoadError, SCAR_SOURCE, SCAR_STATUS, SEVERITY, ScarTag, SeverityTag, SignModal, Tag, dateInput, dueWords, fmtDate, options } from './components/shared';

const ERR = 'rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800';
const STAGES: ScarStatus[] = ['OPEN', 'RESPONSE_RECEIVED', 'VERIFICATION', 'CLOSED'];
const STAGE_TITLE: Record<string, string> = { OPEN: 'Sent to supplier', RESPONSE_RECEIVED: 'Response review', VERIFICATION: 'Verification', CLOSED: 'Closed' };
type Move = 'RESPOND' | 'ACCEPT' | 'SEND_BACK' | 'REOPEN' | 'CANCEL' | 'CLOSE';

function ResponseModal({ scar, onClose }: { scar: Scar; onClose: () => void }) {
  const move = useScarTransition(scar.id);
  const [v, setV] = useState({ root_cause: scar.root_cause ?? '', corrective_action: scar.corrective_action ?? '', preventive_action: scar.preventive_action ?? '', received: dateInput(new Date().toISOString()) });
  const set = (k: keyof typeof v, value: string) => setV((p) => ({ ...p, [k]: value }));
  return (
    <Modal open width={640} title={`Record the supplier’s response: ${scar.scar_no}`} okText="Record response" onCancel={onClose} destroyOnHidden maskClosable={false}
      okButtonProps={{ disabled: !v.root_cause.trim() || !v.corrective_action.trim(), loading: move.isPending }}
      onOk={() => move.mutate({ to: 'RESPONSE_RECEIVED', root_cause: v.root_cause.trim(), corrective_action: v.corrective_action.trim(), preventive_action: v.preventive_action.trim() || null, response_received_at: v.received || null }, { onSuccess: onClose })}>
      <div className="space-y-3 pt-1">
        <Labelled label="Received on"><Input type="date" style={{ width: 180 }} value={v.received} onChange={(e) => set('received', e.target.value)} /></Labelled>
        <Labelled label="Root cause given by the supplier"><Input.TextArea rows={3} maxLength={4000} value={v.root_cause} onChange={(e) => set('root_cause', e.target.value)} /></Labelled>
        <Labelled label="Corrective action"><Input.TextArea rows={3} maxLength={4000} value={v.corrective_action} onChange={(e) => set('corrective_action', e.target.value)} /></Labelled>
        <Labelled label="Preventive action (optional)"><Input.TextArea rows={2} maxLength={4000} value={v.preventive_action} onChange={(e) => set('preventive_action', e.target.value)} /></Labelled>
        {move.error ? <p role="alert" className={ERR}>{errorText(move.error)}</p> : null}
      </div>
    </Modal>
  );
}

/** Accept the response, send it back, send it back from verification, or cancel: each with a note. */
function NoteModal({ scar, kind, onClose }: { scar: Scar; kind: Exclude<Move, 'RESPOND' | 'CLOSE'>; onClose: () => void }) {
  const move = useScarTransition(scar.id);
  const [note, setNote] = useState('');
  const cfg = {
    ACCEPT: { title: 'Accept the response', ok: 'Accept and start verification', to: 'VERIFICATION', label: 'Review note (optional)', need: false, intro: 'The response is adequate. The request moves to verification of the corrective action.' },
    SEND_BACK: { title: 'Send the response back', ok: 'Send back', to: 'OPEN', label: 'Why the response is not adequate', need: true, intro: 'The request goes back to waiting for the supplier’s response.' },
    REOPEN: { title: 'Verification failed', ok: 'Send back to supplier', to: 'OPEN', label: 'What verification found', need: true, intro: 'The corrective action did not work. The request goes back to the supplier.' },
    CANCEL: { title: 'Cancel the request', ok: 'Cancel request', to: 'CANCELLED', label: 'Why it is cancelled', need: true, intro: 'The request is kept and shown as cancelled.' },
  }[kind];
  return (
    <Modal open title={`${cfg.title}: ${scar.scar_no}`} okText={cfg.ok} cancelText="Back" onCancel={onClose} destroyOnHidden maskClosable={false}
      okButtonProps={{ danger: kind === 'CANCEL', disabled: cfg.need && !note.trim(), loading: move.isPending }} onOk={() => move.mutate({ to: cfg.to, note: note.trim() || null }, { onSuccess: onClose })}>
      <div className="space-y-3 pt-1">
        <p className="text-sm text-gray-700">{cfg.intro}</p>
        <Labelled label={cfg.label}><Input.TextArea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Labelled>
        {move.error ? <p role="alert" className={ERR}>{errorText(move.error)}</p> : null}
      </div>
    </Modal>
  );
}

function CloseModal({ scar, onClose }: { scar: Scar; onClose: () => void }) {
  const move = useScarTransition(scar.id);
  const [note, setNote] = useState(scar.verification_note ?? '');
  return (
    <SignModal title={`Verify and close ${scar.scar_no}`} okText="Sign and close" busy={move.isPending} error={move.error} ready={note.trim().length > 0}
      intro={<>Closing confirms the corrective action of <b>{scar.supplier_name}</b> was checked and worked.</>} onClose={onClose}
      onSign={(sig) => move.mutate({ to: 'CLOSED', verification_note: note.trim(), ...sig }, { onSuccess: onClose })}>
      <Labelled label="How the action was verified"><Input.TextArea rows={3} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: the next three lots met specification" /></Labelled>
    </SignModal>
  );
}

function EditModal({ scar, onClose }: { scar: Scar; onClose: () => void }) {
  const save = useUpdateScar(scar.id);
  const { data: opts } = useOptions();
  const [v, setV] = useState({ title: scar.title, description: scar.description, severity: scar.severity, source_ref: scar.source_ref ?? '', due_date: dateInput(scar.due_date), owner_id: scar.owner_id ?? undefined, capa_ticket: scar.capa_ticket_number ?? '' });
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => setV((p) => ({ ...p, [k]: value }));
  return (
    <Modal open width={640} title={`Edit ${scar.scar_no}`} okText="Save" onCancel={onClose} destroyOnHidden maskClosable={false}
      okButtonProps={{ disabled: v.title.trim().length < 3 || v.description.trim().length < 10 || !v.due_date, loading: save.isPending }}
      onOk={() => save.mutate({ ...v, title: v.title.trim(), description: v.description.trim(), source_ref: v.source_ref.trim() || null, owner_id: v.owner_id ?? null, capa_ticket: v.capa_ticket.trim() || null }, { onSuccess: onClose })}>
      <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
        <Labelled label="What went wrong, in one line" className="sm:col-span-2"><Input maxLength={200} value={v.title} onChange={(e) => set('title', e.target.value)} /></Labelled>
        <Labelled label="Description" className="sm:col-span-2"><Input.TextArea rows={3} maxLength={4000} value={v.description} onChange={(e) => set('description', e.target.value)} /></Labelled>
        <Labelled label="Severity"><Select className="w-full" value={v.severity} onChange={(x) => set('severity', x)} options={options(SEVERITY)} /></Labelled>
        <Labelled label="Due"><Input type="date" value={v.due_date} onChange={(e) => set('due_date', e.target.value)} /></Labelled>
        <Labelled label="Reference (optional)"><Input maxLength={120} value={v.source_ref} onChange={(e) => set('source_ref', e.target.value)} /></Labelled>
        <Labelled label="Owner"><Select className="w-full" allowClear showSearch optionFilterProp="label" value={v.owner_id} onChange={(x) => set('owner_id', x)} options={(opts?.users ?? []).map((u) => ({ value: u.id, label: u.name }))} /></Labelled>
        <Labelled label="CAPA ticket number (optional)" className="sm:col-span-2" hint="Empty removes the link."><Input maxLength={60} value={v.capa_ticket} onChange={(e) => set('capa_ticket', e.target.value)} /></Labelled>
        {save.error ? <p role="alert" className={`${ERR} sm:col-span-2`}>{errorText(save.error)}</p> : null}
      </div>
    </Modal>
  );
}

export default function ScarDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: s, isLoading, error, refetch } = useScar(id);
  const canAct = useHasPermission('supplier_quality.scar');
  const canClose = useHasPermission('supplier_quality.scar_close');
  const [move, setMove] = useState<Move | null>(null);
  const [editing, setEditing] = useState(false);
  if (isLoading) return <Loading />;
  if (error || !s) return <LoadError error={error} onRetry={() => refetch()} what="This corrective action request" />;

  const open = s.status !== 'CLOSED' && s.status !== 'CANCELLED';
  const stage = s.status === 'CANCELLED' ? -1 : STAGES.indexOf(s.status);
  const done = () => setMove(null);
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
          <div className="min-w-0">
            <Link to="/supplier-quality/scars" className="inline-flex items-center gap-1 text-[12px] text-gray-500 hover:text-gray-800"><ArrowLeft size={12} /> Corrective actions</Link>
            <h2 className="mt-0.5 text-[17px] font-semibold text-gray-900">{s.scar_no} <span className="text-[14px] font-normal text-gray-700">· {s.title}</span></h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <ScarTag status={s.status} /><SeverityTag severity={s.severity} />
              {s.overdue && <Tag tone="bad">Overdue · {dueWords(s.days_left ?? 0).toLowerCase()}</Tag>}
              <span className="text-[13px] text-gray-600">Supplier <Link className="text-blue-700 hover:underline" to={`/supplier-quality/suppliers/${s.supplier_id}?tab=scars`}>{s.supplier_name}</Link></span>
            </div>
          </div>
          {open && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {canAct && s.status === 'OPEN' && <Button size="small" type="primary" onClick={() => setMove('RESPOND')}>Record supplier response</Button>}
              {canAct && s.status === 'RESPONSE_RECEIVED' && <><Button size="small" type="primary" onClick={() => setMove('ACCEPT')}>Accept response</Button><Button size="small" onClick={() => setMove('SEND_BACK')}>Send back</Button></>}
              {s.status === 'VERIFICATION' && (canClose
                ? <Button size="small" type="primary" onClick={() => setMove('CLOSE')}>Verify and close</Button>
                : <span className="text-[12px] text-gray-500">Closing needs the permission to verify and close.</span>)}
              {canAct && s.status === 'VERIFICATION' && <Button size="small" onClick={() => setMove('REOPEN')}>Verification failed</Button>}
              {canAct && <Button size="small" icon={<Pencil size={13} />} onClick={() => setEditing(true)}>Edit</Button>}
              {canAct && s.status !== 'VERIFICATION' && <Button size="small" danger onClick={() => setMove('CANCEL')}>Cancel request</Button>}
            </div>
          )}
        </div>
        <div className="mt-3 overflow-x-auto">
          {s.status === 'CANCELLED'
            ? <p className="rounded bg-gray-50 px-3 py-2 text-[13px] text-gray-700">Cancelled on {fmtDate(s.closed_at)} by {s.closed_by}: {s.cancel_reason}</p>
            : <Steps size="small" style={{ minWidth: 620 }} current={s.status === 'CLOSED' ? STAGES.length : stage} items={STAGES.map((k) => ({ title: STAGE_TITLE[k] }))} />}
        </div>
      </div>

      <ConnectedRecords type="SupplierCorrectiveAction" id={s.id} />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title="Request">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="Raised from">{SCAR_SOURCE[s.source] ?? s.source}{s.source_ref ? ` · ${s.source_ref}` : ''}</Field>
            <Field label="Material">{s.material_name ? `${s.material_code} · ${s.material_name}` : null}</Field>
            <Field label="Raised on">{fmtDate(s.issued_at)}</Field>
            <Field label="Due"><span className={s.overdue ? 'font-semibold text-red-700' : ''}>{fmtDate(s.due_date)}</span></Field>
            <Field label="Owner">{s.owner_name}</Field>
            <Field label="Site">{s.site_name ?? 'All sites'}</Field>
            <Field label="Description" wide>{s.description}</Field>
          </dl>
        </Card>
        <Card title="Supplier response">
          {s.root_cause || s.corrective_action ? (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              <Field label="Received on">{s.response_received_at ? fmtDate(s.response_received_at) : null}</Field>
              <Field label="Review">{s.response_review}</Field>
              <Field label="Root cause" wide>{s.root_cause}</Field>
              <Field label="Corrective action" wide>{s.corrective_action}</Field>
              <Field label="Preventive action" wide>{s.preventive_action}</Field>
            </dl>
          ) : (
            <p className="text-[13px] text-gray-600">No response recorded yet.{s.response_review ? ` Last sent back: ${s.response_review}` : ''}{canAct && s.status === 'OPEN' ? ' Use “Record supplier response” when it arrives.' : ''}</p>
          )}
        </Card>
        <Card title="Verification and closure">
          {s.status === 'CLOSED' ? (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              <Field label="Verified and closed">{fmtDate(s.closed_at)} by {s.closed_by} (signed)</Field>
              <Field label="How it was verified" wide>{s.verification_note}</Field>
            </dl>
          ) : <p className="text-[13px] text-gray-600">{s.status === 'VERIFICATION' ? 'The response was accepted. Verify that the action worked, then close with a signature.' : 'Verification starts once the supplier’s response is accepted.'}</p>}
        </Card>
        <Card title="Linked records">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="Supplier"><Link className="text-blue-700 hover:underline" to={`/supplier-quality/suppliers/${s.supplier_id}`}>{s.supplier_name} ({s.supplier_code})</Link></Field>
            <Field label="CAPA ticket">{s.capa_ticket_id ? <Link className="text-blue-700 hover:underline" to={`/tickets/${s.capa_ticket_id}`}>{s.capa_ticket_number}</Link> : null}</Field>
          </dl>
          {!s.capa_ticket_id && open && canAct && <p className="mt-2 text-[12px] text-gray-500">To link a CAPA, raise it in CAPA and enter its ticket number under Edit.</p>}
          <p className="mt-2 text-[12px] text-gray-500">Every change to this request is in the supplier’s <Link className="text-blue-700 hover:underline" to={`/supplier-quality/suppliers/${s.supplier_id}?tab=history`}>history</Link>.</p>
        </Card>
      </div>

      {move === 'RESPOND' && <ResponseModal scar={s} onClose={done} />}
      {move === 'CLOSE' && <CloseModal scar={s} onClose={done} />}
      {move && move !== 'RESPOND' && move !== 'CLOSE' && <NoteModal scar={s} kind={move} onClose={done} />}
      {editing && <EditModal scar={s} onClose={() => setEditing(false)} />}
      <p className="text-[11.5px] text-gray-400">Status: {SCAR_STATUS[s.status]}. Last changed {fmtDate(s.updated_at)}.</p>
    </div>
  );
}
