// An inspection record: header with number, status and next actions; the stage
// stepper; then Details, Requests, Observations, Response and commitments,
// Readiness, Attachments, Signatures and History.
import { useState } from 'react';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Button, Form, Input, Modal, Select, Tabs } from 'antd';
import toast from 'react-hot-toast';
import { ArrowLeft, Pencil, Printer, SearchCheck, ShieldAlert } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { apiError } from '@/components/record/recordApi';
import { AttachmentsPanel, DueDate, ErrorState, Field, Fields, HistoryPanel, Loading, MoveButtons, Section, SignaturesPanel, StageStepper, StatusTag, fmtDate, fmtDateTime } from '@/components/record/RecordParts';
import InspectionFormDrawer from './components/InspectionFormDrawer';
import RequestLog from './components/RequestLog';
import ObservationsPanel from './components/ObservationsPanel';
import ResponsePanel from './components/ResponsePanel';
import ReadinessPanel from './components/ReadinessPanel';
import { STAGES, STATUS, useInspection, useInspectionAction, useInspectionOptions, type InspectionActionRun } from './api';

/** The forward move from each status, drawn as the main button. */
const FORWARD: Record<string, string> = { PLANNED: 'IN_PROGRESS', IN_PROGRESS: 'CLOSED_OUT', CLOSED_OUT: 'RESPONSE_DUE', RESPONSE_DUE: 'RESPONSE_SUBMITTED', RESPONSE_SUBMITTED: 'COMMITMENTS_IN_PROGRESS', COMMITMENTS_IN_PROGRESS: 'CLOSED' };
const MOVE_NOTE: Record<string, string> = {
  CLOSED: 'Closing locks the inspection. Your signature is recorded with your name, the time and the reason.',
  CANCELLED: 'Use this for an inspection that will not take place. The record is kept and marked cancelled.',
  RESPONSE_DUE: 'The response goes back to drafting. It is approved and submitted again.',
  COMMITMENTS_IN_PROGRESS: 'The inspection is open again so that commitments can be changed.',
};
const list = (xs: string[]) => (xs.length ? xs.join(', ') : null);

export default function InspectionDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'details';
  // The request log is worked by several people at once: keep it fresh while it is open.
  const { data: i, isLoading, isError, error, refetch } = useInspection(id, tab === 'requests');
  const action = useInspectionAction(id);
  const { data: opts } = useInspectionOptions();
  const [editing, setEditing] = useState(false);
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [outcomeForm] = Form.useForm();

  const back = <Link to="/inspections/list" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:text-gray-900"><ArrowLeft size={14} /> Inspections</Link>;
  if (isLoading) return <PageContainer>{back}<Loading label="Loading the inspection" /></PageContainer>;
  if (isError || !i) return <PageContainer>{back}<ErrorState error={error} what="The inspection" onRetry={() => refetch()} /></PageContainer>;

  const base = `/inspections/${i.id}`;
  const run: InspectionActionRun = (v, ok, done) =>
    action.mutate(v, { onSuccess: () => { toast.success(ok); done?.(); }, onError: (e) => toast.error(apiError(e, 'The change could not be saved.')) });
  const go = (k: string) => setParams((p) => { const n = new URLSearchParams(p); if (k === 'details') n.delete('tab'); else n.set('tab', k); return n; }, { replace: true });
  const outcomes = opts?.authorities.find((a) => a.code === i.authority)?.outcomes ?? [];
  const late = i.response_overdue || i.counts.commitments_overdue > 0;
  const openOutcome = () => { outcomeForm.resetFields(); outcomeForm.setFieldsValue({ outcome: i.outcome ?? undefined, outcome_notes: i.outcome_notes ?? undefined, authority_reference: i.authority_reference ?? undefined }); setOutcomeOpen(true); };
  const saveOutcome = async () => {
    let v: { outcome?: string; outcome_notes?: string; authority_reference?: string };
    try { v = await outcomeForm.validateFields(); } catch { return; }
    run({ method: 'put', path: '/outcome', body: { outcome: v.outcome ?? null, outcome_notes: v.outcome_notes ?? null, authority_reference: v.authority_reference ?? null } }, 'Outcome saved', () => setOutcomeOpen(false));
  };

  const details = (
    <div className="space-y-4">
      <Section title="Inspection" aside={i.editable.details && <Button size="small" icon={<Pencil size={12} />} onClick={() => setEditing(true)}>Edit</Button>}>
        <Fields>
          <Field label="Authority">{i.authority_label}{i.authority_name && ` · ${i.authority_name}`}</Field>
          <Field label="Type">{i.type_name}</Field>
          <Field label="Notice">{i.announced ? 'Announced' : 'Unannounced'}</Field>
          <Field label="Planned">{fmtDateTime(i.planned_start)}{i.planned_end && ` to ${fmtDateTime(i.planned_end)}`}</Field>
          <Field label="Started">{i.actual_start && fmtDateTime(i.actual_start)}</Field>
          <Field label="Closed out on site">{i.actual_end && fmtDateTime(i.actual_end)}</Field>
          <Field label="Site">{i.site_name}</Field>
          <Field label="Recorded by">{i.created_by_name && `${i.created_by_name} on ${fmtDate(i.created_at)}`}</Field>
          <Field label="Request target">{`Answer within ${i.request_target_minutes} minutes`}</Field>
        </Fields>
      </Section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section title="Scope">
          <dl className="grid grid-cols-1 gap-y-3">
            <Field label="Sites">{list(i.scope_sites)}</Field>
            <Field label="Products">{list(i.scope_products)}</Field>
            <Field label="Systems">{list(i.scope_systems)}</Field>
            <Field label="Notes">{i.scope_notes}</Field>
          </dl>
        </Section>
        <Section title="People">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="Lead inspector">{i.lead_inspector}</Field>
            <Field label="Other inspectors">{list(i.inspectors)}</Field>
            <Field label="Host">{i.host_name}</Field>
            <Field label="Coordinator">{i.coordinator_name}</Field>
            <Field label="Scribe">{i.scribe_name}</Field>
            <Field label="Back room lead">{i.back_room_lead_name}</Field>
          </dl>
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section title="Outcome" aside={i.editable.outcome && <Button size="small" icon={<Pencil size={12} />} onClick={openOutcome}>{i.outcome ? 'Change' : 'Record outcome'}</Button>}>
          {i.outcome || i.authority_reference || i.outcome_notes ? (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              <Field label="Classification by the authority">{i.outcome_name}</Field>
              <Field label="Authority's reference">{i.authority_reference}</Field>
              <Field label="Notes" wide>{i.outcome_notes}</Field>
            </dl>
          ) : <p className="text-sm text-gray-600">{['PLANNED', 'IN_PROGRESS'].includes(i.status) ? 'The outcome is recorded after the close-out.' : 'No outcome recorded yet. It is needed before the inspection can be closed.'}</p>}
        </Section>
        <Section title="Response and closure">
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="Observations">{['PLANNED'].includes(i.status) ? null : String(i.counts.observations)}</Field>
            <Field label="Response due"><DueDate date={i.response_due_at} late={i.response_overdue} done={!!i.response_submitted_at || !['CLOSED_OUT', 'RESPONSE_DUE'].includes(i.status)} /></Field>
            <Field label="Response submitted">{i.response_submitted_at && fmtDate(i.response_submitted_at)}</Field>
            <Field label="Commitments open">{i.counts.commitments_open ? `${i.counts.commitments_open}${i.counts.commitments_overdue ? `, ${i.counts.commitments_overdue} overdue` : ''}` : null}</Field>
            {i.status === 'CLOSED' && <Field label="Closed">{`${fmtDate(i.closed_at)}${i.closed_by_name ? ` by ${i.closed_by_name}` : ''} (signed)`}</Field>}
            {i.status === 'CLOSED' && <Field label="Closure summary">{i.closure_summary}</Field>}
            {i.status === 'CANCELLED' && <Field label="Cancelled">{`${fmtDate(i.closed_at)}${i.closed_by_name ? ` by ${i.closed_by_name}` : ''} (signed)`}</Field>}
            {i.status === 'CANCELLED' && <Field label="Reason">{i.cancel_reason}</Field>}
          </dl>
          {i.reopened_at && <p className="mt-3 text-[12px] text-gray-600">Reopened on {fmtDate(i.reopened_at)}: {i.reopen_reason}</p>}
        </Section>
      </div>
    </div>
  );

  return (
    <PageContainer>
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><SearchCheck size={20} className="text-gray-500" />{i.inspection_no}</h1>
            <StatusTag tone={STATUS[i.status]?.tone ?? 'neutral'}>{i.status_name}</StatusTag>
            {!i.announced && <StatusTag tone="neutral">Unannounced</StatusTag>}
            {i.outcome_name && <StatusTag tone="neutral">{i.outcome_name}</StatusTag>}
            {late && <StatusTag tone="bad"><ShieldAlert size={11} />{i.response_overdue ? 'Response overdue' : 'Commitments overdue'}</StatusTag>}
          </div>
          <p className="mt-1 text-[13px] text-gray-600">{[i.title, i.authority_name ?? i.authority_label, i.type_name].filter(Boolean).join(' · ')} · {fmtDate(i.actual_start ?? i.planned_start)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Link to={`${base}/summary`}><Button icon={<Printer size={13} />}>Summary</Button></Link>
          <MoveButtons moves={i.moves} busy={action.isPending} primary={FORWARD[i.status]} describe={(m) => MOVE_NOTE[m.to]} onMove={(req, done) => run({ method: 'post', path: '/transition', body: req }, 'Status updated', done)} />
        </div>
      </div>

      <StageStepper stages={STAGES} current={i.status} stopped={i.status === 'CANCELLED' ? 'Cancelled' : undefined} />

      <Tabs
        activeKey={tab} onChange={go} destroyOnHidden
        items={[
          { key: 'details', label: 'Details', children: details },
          { key: 'requests', label: `Requests${i.counts.requests_open ? ` (${i.counts.requests_open} open)` : ''}`, children: <RequestLog inspection={i} busy={action.isPending} run={run} /> },
          { key: 'observations', label: `Observations${i.counts.observations ? ` (${i.counts.observations})` : ''}`, children: <ObservationsPanel inspection={i} busy={action.isPending} run={run} onRespond={() => go('response')} /> },
          { key: 'response', label: 'Response and commitments', children: <ResponsePanel inspection={i} busy={action.isPending} run={run} /> },
          { key: 'readiness', label: 'Readiness', children: <ReadinessPanel inspection={i} busy={action.isPending} run={run} /> },
          { key: 'connected', label: 'Connected records', children: <ConnectedRecords type="Inspection" id={i.id} /> },
          { key: 'attachments', label: 'Attachments', children: <AttachmentsPanel base={base} canEdit={i.editable.files} /> },
          { key: 'signatures', label: 'Signatures', children: <SignaturesPanel base={base} /> },
          { key: 'history', label: 'History', children: <HistoryPanel base={base} /> },
        ]}
      />

      <InspectionFormDrawer open={editing} inspection={i} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      <Modal open={outcomeOpen} title="Outcome of the inspection" okText="Save" okButtonProps={{ loading: action.isPending }} onOk={saveOutcome} onCancel={() => setOutcomeOpen(false)} destroyOnHidden>
        <Form form={outcomeForm} layout="vertical" requiredMark="optional">
          <Form.Item name="outcome" label={`Classification used by ${i.authority_label}`} extra="Record what the authority decided. Leave empty until it is known.">
            <Select allowClear placeholder="Not yet known" options={outcomes.map((o) => ({ value: o.code, label: o.name }))} />
          </Form.Item>
          <Form.Item name="authority_reference" label="Authority's reference" extra="Report, letter or establishment inspection report number."><Input maxLength={200} /></Form.Item>
          <Form.Item name="outcome_notes" label="Notes"><Input.TextArea rows={3} maxLength={4000} /></Form.Item>
        </Form>
      </Modal>
    </PageContainer>
  );
}
