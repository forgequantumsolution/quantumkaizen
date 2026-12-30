// A complaint record: header with number, status and next actions; the stage
// stepper; then Details, Investigation, Linked records, Attachments,
// Signatures and History.
import { useState } from 'react';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Tabs } from 'antd';
import toast from 'react-hot-toast';
import { ArrowLeft, MessageSquareWarning, Pencil, Repeat, ShieldAlert } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { apiError } from '@/components/record/recordApi';
import {
  AttachmentsPanel, DueDate, ErrorState, Field, Fields, HistoryPanel, LinkedRecordsPanel, Loading, MoveButtons, Section, SignaturesPanel, StageStepper, StatusTag,
  fmtDate, words, type LinkKind,
} from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import ComplaintFormDrawer from './components/ComplaintFormDrawer';
import ComplaintDialog, { type DialogKind } from './components/ComplaintDialogs';
import InvestigationForm from './components/InvestigationForm';
import { CATEGORY_LABEL, SEVERITY_TONE, SOURCE_LABEL, STAGES, STATUS, useComplaint, useComplaintAction } from './api';

const LINK_KINDS: LinkKind[] = [
  { value: 'DEVIATION', label: 'Deviation', entityType: 'TICKET', lookupUrl: '/complaints/lookups/tickets' },
  { value: 'CAPA', label: 'CAPA', entityType: 'TICKET', lookupUrl: '/complaints/lookups/tickets' },
  { value: 'OTHER', label: 'Other quality record', entityType: 'TICKET', lookupUrl: '/complaints/lookups/tickets' },
];
const RECALL_KIND: LinkKind = { value: 'RECALL', label: 'Recall', entityType: 'RECALL', lookupUrl: '/recalls/lookups/recalls' };

const DIALOG_PATH: Record<DialogKind, { method: 'put' | 'post'; path: string; ok: string }> = {
  classification: { method: 'put', path: '/classification', ok: 'Classification saved' },
  owner: { method: 'put', path: '/owner', ok: 'Owner assigned' },
  acknowledgement: { method: 'post', path: '/acknowledge', ok: 'Acknowledgement recorded' },
  reportability: { method: 'put', path: '/reportability', ok: 'Reportability decision recorded' },
  response: { method: 'put', path: '/response', ok: 'Response recorded' },
};
/** The forward move from each status, drawn as the main button. */
const FORWARD: Record<string, string> = { RECEIVED: 'CLASSIFIED', CLASSIFIED: 'UNDER_INVESTIGATION', UNDER_INVESTIGATION: 'INVESTIGATED', INVESTIGATED: 'RESPONDED', RESPONDED: 'CLOSED' };
const MOVE_NOTE: Record<string, string> = {
  CLOSED: 'Closing locks the complaint. Your signature is recorded with your name, the time and the reason.',
  CANCELLED: 'Use this for a duplicate or for something that is not a complaint. The record is kept and marked cancelled.',
  UNDER_INVESTIGATION: 'The complaint goes back to investigation and can be edited again.',
};

export default function ComplaintDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'details';
  const { data: c, isLoading, isError, error, refetch } = useComplaint(id);
  const action = useComplaintAction(id);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [editing, setEditing] = useState(false);

  const back = <Link to="/complaints/list" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:text-gray-900"><ArrowLeft size={14} /> Complaints</Link>;
  if (isLoading) return <PageContainer>{back}<Loading label="Loading the complaint" /></PageContainer>;
  if (isError || !c) return <PageContainer>{back}<ErrorState error={error} what="The complaint" onRetry={() => refetch()} /></PageContainer>;

  const base = `/complaints/${c.id}`;
  const open = c.status !== 'CLOSED' && c.status !== 'CANCELLED';
  const run = (v: Parameters<typeof action.mutate>[0], ok: string, done?: () => void) =>
    action.mutate(v, { onSuccess: () => { toast.success(ok); done?.(); }, onError: (e) => toast.error(apiError(e, 'The change could not be saved.')) });
  const edit = (kind: DialogKind, label: string) => <Button size="small" icon={<Pencil size={12} />} onClick={() => setDialog(kind)}>{label}</Button>;
  const linkKinds = hasPermission('recall.read') ? [...LINK_KINDS, RECALL_KIND] : LINK_KINDS;

  const details = (
    <div className="space-y-4">
      <Section title="Intake" aside={c.editable.intake && <Button size="small" icon={<Pencil size={12} />} onClick={() => setEditing(true)}>Edit</Button>}>
        <Fields>
          <Field label="Date received">{fmtDate(c.received_at)}</Field>
          <Field label="Received from">{SOURCE_LABEL[c.source] ?? words(c.source)}</Field>
          <Field label="How it arrived">{c.channel && words(c.channel)}</Field>
          <Field label="Reporter">{[c.reporter_name, c.reporter_organisation].filter(Boolean).join(', ')}</Field>
          <Field label="Reporter contact">{[c.reporter_email, c.reporter_phone].filter(Boolean).join(' · ')}</Field>
          <Field label="Country / market">{c.country}</Field>
          <Field label="Product">{c.product_name}{!c.product_id && <span className="ml-1.5 text-[11px] text-gray-500">(typed, not in the product list)</span>}</Field>
          <Field label="Strength and pack">{[c.strength, c.pack_size].filter(Boolean).join(' · ')}</Field>
          <Field label="Batch and expiry">{c.batch_no ? <>{c.batch_no}{c.expiry_date && ` · expires ${fmtDate(c.expiry_date)}`}{!c.batch_id && <span className="ml-1.5 text-[11px] text-gray-500">(typed)</span>}</> : null}</Field>
          <Field label="Complaint sample">{c.sample_available ? `Available${c.sample_received_at ? `, received ${fmtDate(c.sample_received_at)}` : ', not yet received'}` : 'Not available'}</Field>
          <Field label="Site">{c.site_name}</Field>
          <Field label="Recorded by">{c.created_by_name && `${c.created_by_name} on ${fmtDate(c.created_at)}`}</Field>
          <Field label="What was reported" wide>{c.description}</Field>
        </Fields>
      </Section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section title="Classification and owner" aside={<>{c.editable.classification && edit('classification', c.severity && c.category ? 'Change' : 'Classify')}{open && c.editable.acknowledgement && edit('owner', c.owner_id ? 'Change owner' : 'Assign owner')}</>}>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="Severity">{c.severity && <StatusTag tone={SEVERITY_TONE[c.severity]}>{words(c.severity)}</StatusTag>}</Field>
            <Field label="Category">{c.category && (CATEGORY_LABEL[c.category] ?? words(c.category))}</Field>
            <Field label="Defect">{c.defect_type}</Field>
            <Field label="Classified">{c.classified_at && `${fmtDate(c.classified_at)}${c.classified_by_name ? ` by ${c.classified_by_name}` : ''}`}</Field>
            <Field label="Investigation owner">{c.owner_name}</Field>
            <Field label="Investigation due"><DueDate date={c.investigation_due_at} late={c.overdue.investigation} done={!['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION'].includes(c.status)} /></Field>
          </dl>
        </Section>
        <Section title="Acknowledgement to the complainant" aside={c.editable.acknowledgement && edit('acknowledgement', c.acknowledged_at ? 'Change' : 'Record acknowledgement')}>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="Due"><DueDate date={c.ack_due_at} late={c.overdue.ack} done={!!c.acknowledged_at || !open} /></Field>
            <Field label="Acknowledged">{c.acknowledged_at ? `${fmtDate(c.acknowledged_at)}${c.acknowledged_by_name ? ` by ${c.acknowledged_by_name}` : ''}` : <span className="text-gray-500">Not yet</span>}</Field>
            <Field label="How">{c.ack_method}</Field>
            <Field label="Notes">{c.ack_notes}</Field>
          </dl>
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section title="Response to the complainant" aside={c.editable.response && edit('response', c.responded_at ? 'Change' : 'Record response')}>
          {c.responded_at ? (
            <dl className="grid grid-cols-1 gap-y-3">
              <Field label="Sent">{`${fmtDate(c.responded_at)}${c.responded_by_name ? `, recorded by ${c.responded_by_name}` : ''}`}</Field>
              <Field label="Summary">{c.response_summary}</Field>
            </dl>
          ) : <p className="text-sm text-gray-600">{c.status === 'INVESTIGATED' ? 'The investigation is complete. Record the response sent to the complainant.' : 'The response is recorded once the investigation is complete.'}</p>}
        </Section>
        <Section title="Closure">
          {c.status === 'CLOSED' ? (
            <dl className="grid grid-cols-1 gap-y-3">
              <Field label="Closed">{`${fmtDate(c.closed_at)}${c.closed_by_name ? ` by ${c.closed_by_name}` : ''} (signed)`}</Field>
              <Field label="Closure summary">{c.closure_summary}</Field>
            </dl>
          ) : c.status === 'CANCELLED' ? (
            <dl className="grid grid-cols-1 gap-y-3">
              <Field label="Cancelled">{`${fmtDate(c.closed_at)}${c.closed_by_name ? ` by ${c.closed_by_name}` : ''} (signed)`}</Field>
              <Field label="Reason">{c.cancel_reason}</Field>
            </dl>
          ) : <p className="text-sm text-gray-600">Not closed. Closure is signed, after the response has been sent.</p>}
          {c.reopen_count > 0 && <p className="mt-3 text-[12px] text-gray-600">Reopened {c.reopen_count === 1 ? 'once' : `${c.reopen_count} times`}, last on {fmtDate(c.reopened_at)}: {c.reopen_reason}</p>}
        </Section>
      </div>
    </div>
  );

  const investigation = (
    <div className="space-y-4">
      <InvestigationForm complaint={c} busy={action.isPending} onSave={(body) => run({ method: 'put', path: '/investigation', body }, 'Investigation saved')} />
      <Section title="Reportability to an authority" aside={c.editable.reportability && edit('reportability', c.reportable === null ? 'Record decision' : 'Change')}>
        {c.reportable === null ? (
          <p className="text-sm text-gray-600">No decision recorded yet. The decision is made by the responsible person and recorded here; it is needed before the investigation can be completed.</p>
        ) : (
          <Fields>
            <Field label="Decision">{c.reportable ? <StatusTag tone="warn">Reportable</StatusTag> : <StatusTag tone="neutral">Not reportable</StatusTag>}</Field>
            <Field label="Decided">{c.reportability_decided_at && `${fmtDate(c.reportability_decided_at)}${c.reportability_decided_by_name ? ` by ${c.reportability_decided_by_name}` : ''}`}</Field>
            {c.reportable && <Field label="Authority">{c.report_authority}</Field>}
            {c.reportable && <Field label="Deadline"><DueDate date={c.report_deadline} late={c.overdue.report} done={!!c.report_submitted_at} /></Field>}
            {c.reportable && <Field label="Submitted">{c.report_submitted_at ? fmtDate(c.report_submitted_at) : <span className="text-gray-500">Not yet</span>}</Field>}
            {c.reportable && <Field label="Reference">{c.report_reference}</Field>}
            <Field label="Basis for the decision" wide>{c.reportability_notes}</Field>
          </Fields>
        )}
      </Section>
      {(c.status === 'UNDER_INVESTIGATION' || c.other_batches_affected) && hasPermission('recall.create') && (
        <p className="text-[13px] text-gray-600">If the investigation shows that product on the market must be withdrawn, <Link className="font-medium text-blue-700 hover:underline" to={`/recalls/list?new=1&complaint=${c.id}`}>start a recall from this complaint</Link>. It is linked to this record.</p>
      )}
    </div>
  );

  return (
    <PageContainer>
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><MessageSquareWarning size={20} className="text-gray-500" />{c.complaint_no}</h1>
            <StatusTag tone={STATUS[c.status]?.tone ?? 'neutral'}>{c.status_name}</StatusTag>
            {c.severity && <StatusTag tone={SEVERITY_TONE[c.severity]}>{words(c.severity)}</StatusTag>}
            {c.is_repeat && <StatusTag tone="warn"><Repeat size={11} />Repeat complaint</StatusTag>}
            {c.overdue.any && <StatusTag tone="bad"><ShieldAlert size={11} />Overdue</StatusTag>}
          </div>
          <p className="mt-1 text-[13px] text-gray-600">{[c.product_name, c.strength, c.batch_no && `Batch ${c.batch_no}`, c.country].filter(Boolean).join(' · ')} · received {fmtDate(c.received_at)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <MoveButtons
            moves={c.moves} busy={action.isPending} primary={FORWARD[c.status]}
            describe={(m) => MOVE_NOTE[m.to]}
            onMove={(req, done) => run({ method: 'post', path: '/transition', body: req }, 'Status updated', done)}
          />
        </div>
      </div>

      <StageStepper stages={STAGES} current={c.status} stopped={c.status === 'CANCELLED' ? 'Cancelled' : undefined} />

      {c.is_repeat && c.repeats.length > 0 && (
        <Alert
          type="warning" showIcon icon={<Repeat size={16} />}
          message={`This is a repeat complaint: ${c.repeats.length} earlier ${c.repeats.length === 1 ? 'complaint matches' : 'complaints match'}.`}
          description={
            <ul className="mt-1 space-y-0.5 text-[13px]">
              {c.repeats.slice(0, 6).map((r) => (
                <li key={r.id}>
                  <Link to={`/complaints/${r.id}`} className="font-medium text-blue-700 hover:underline">{r.complaint_no}</Link>
                  <span className="text-gray-600"> · received {fmtDate(r.received_at)} · {[r.same_batch && 'same batch', r.same_defect && 'same product and defect'].filter(Boolean).join(', ')} · {STATUS[r.status]?.label ?? words(r.status)}</span>
                </li>
              ))}
              {c.repeats.length > 6 && <li className="text-gray-600">and {c.repeats.length - 6} more. <Link className="text-blue-700 hover:underline" to={`/complaints/list?status=ALL&q=${encodeURIComponent(c.batch_no ?? c.product_name)}`}>Show all</Link></li>}
            </ul>
          }
        />
      )}

      <Tabs
        activeKey={tab} onChange={(k) => setParams((p) => { const n = new URLSearchParams(p); if (k === 'details') n.delete('tab'); else n.set('tab', k); return n; }, { replace: true })}
        destroyOnHidden
        items={[
          { key: 'details', label: 'Details', children: details },
          { key: 'investigation', label: 'Investigation', children: investigation },
          {
            key: 'links', label: `Linked records${c.links.length ? ` (${c.links.length})` : ''}`,
            children: (
              <div className="space-y-4">
              <LinkedRecordsPanel
                links={c.links} kinds={linkKinds} canEdit={c.editable.links} busy={action.isPending}
                onAdd={(v, done) => run({ method: 'post', path: '/links', body: v }, 'Record linked', done)}
                onRemove={(l) => run({ method: 'delete', path: `/links/${l.id}` }, 'Record unlinked')}
              />
              <ConnectedRecords type="Complaint" id={c.id} />
              </div>
            ),
          },
          { key: 'attachments', label: 'Attachments', children: <AttachmentsPanel base={base} canEdit={open && hasPermission('complaint.update')} /> },
          { key: 'signatures', label: 'Signatures', children: <SignaturesPanel base={base} /> },
          { key: 'history', label: 'History', children: <HistoryPanel base={base} /> },
        ]}
      />

      <ComplaintFormDrawer open={editing} complaint={c} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      <ComplaintDialog
        kind={dialog} complaint={c} busy={action.isPending} onClose={() => setDialog(null)}
        onSubmit={(kind, body) => run({ method: DIALOG_PATH[kind].method, path: DIALOG_PATH[kind].path, body }, DIALOG_PATH[kind].ok, () => setDialog(null))}
      />
    </PageContainer>
  );
}
