// A qualification record: header with number, status and next actions; the
// stage stepper; then Overview (prerequisites, programme, assessment),
// Observations (timeline with sign-offs), Signatures and History.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Tabs, Tooltip } from 'antd';
import toast from 'react-hot-toast';
import { ArrowLeft, Check, CheckCircle2, Circle, ClipboardSignature, PenLine, RotateCcw, X } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { apiError } from '@/components/record/recordApi';
import { DueDate, ErrorState, Field, Fields, HistoryPanel, Loading, MoveButtons, Section, SignaturesPanel, StageStepper, StatusTag, fmtDate, fmtDateTime } from '@/components/record/RecordParts';
import { BASE, BASIS, KIND, STAGES, STATUS, useOjtAction, useQualification, type Observation, type QualificationDetail } from './api';
import { AcknowledgeDialog, RecordObservationDialog } from './ObservationDialogs';
import { GxpTag, OjtStatusTag, ProgressBars } from './parts';

const FORWARD: Record<string, string> = { NOT_STARTED: 'IN_TRAINING', PREREQUISITES_PENDING: 'IN_TRAINING', IN_TRAINING: 'AWAITING_ASSESSMENT', AWAITING_ASSESSMENT: 'QUALIFIED' };
const MOVE_NOTE: Record<string, string> = {
  QUALIFIED: 'You are signing that this person is qualified to perform the task without supervision. Give your assessment as the reason. Your signature is recorded with your name and the time.',
  DISQUALIFIED: 'The qualification is withdrawn from now. The record and its sign-offs are kept. Give the reason, for example the deviation number.',
  IN_TRAINING: 'The record goes back to training and one more supervised observation is asked for. Say what must improve.',
};

function ObservationCard({ o, onAcknowledge }: { o: Observation; onAcknowledge: (o: Observation) => void }) {
  const wrong = o.steps.filter((s) => !s.ok);
  return (
    <li className="relative pl-7">
      <span className={`absolute left-0 top-1 flex h-5 w-5 items-center justify-center rounded-full text-white ${o.result === 'PASS' ? 'bg-emerald-600' : 'bg-red-600'}`}>{o.result === 'PASS' ? <Check size={12} aria-label="Passed" /> : <X size={12} aria-label="Not passed" />}</span>
      <div className="rounded-lg border border-gray-200 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold text-gray-900">{o.seq}. {KIND[o.kind] ?? o.kind}</span>
          <StatusTag tone={o.result === 'PASS' ? 'good' : 'bad'}>{o.result === 'PASS' ? 'Passed' : 'Not passed'}</StatusTag>
          {!o.acknowledged_at && <StatusTag tone="warn">Waiting for the trainee's acknowledgement</StatusTag>}
          <span className="ml-auto text-[12px] text-gray-500">Performed {fmtDate(o.performed_at)}</span>
        </div>
        <p className="mt-1 text-[13px] text-gray-700">{o.context}</p>
        <details className="mt-2 text-[12px]">
          <summary className="cursor-pointer text-gray-600">Step checklist: {o.steps.length - wrong.length} of {o.steps.length} correct{wrong.length ? `, ${wrong.filter((s) => s.critical).length} critical not correct` : ''}</summary>
          <ol className="mt-1.5 space-y-1">
            {o.steps.map((s) => (
              <li key={s.id} className="flex items-start gap-2">
                {s.ok ? <Check size={13} className="mt-0.5 shrink-0 text-emerald-600" aria-label="Correct" /> : <X size={13} className="mt-0.5 shrink-0 text-red-600" aria-label="Not correct" />}
                <span className={s.ok ? 'text-gray-700' : 'font-medium text-red-700'}>{s.seq}. {s.text}{s.critical ? ' (critical)' : ''}{s.note ? `: ${s.note}` : ''}</span>
              </li>
            ))}
          </ol>
        </details>
        {o.comments && <p className="mt-2 text-[13px] text-gray-700"><span className="font-medium">Trainer:</span> {o.comments}</p>}
        {o.trainee_comment && <p className="mt-1 text-[13px] text-gray-700"><span className="font-medium">Trainee:</span> {o.trainee_comment}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-gray-100 pt-2 text-[12px] text-gray-600">
          <span className="inline-flex items-center gap-1"><PenLine size={12} />Signed by {o.trainer_name}, {fmtDateTime(o.trainer_signed_at)} · {BASIS[o.trainer_basis] ?? o.trainer_basis}</span>
          {o.acknowledged_at && <span className="inline-flex items-center gap-1"><PenLine size={12} />Acknowledged by {o.acknowledged_by_name ?? 'the trainee'}, {fmtDateTime(o.acknowledged_at)}</span>}
          {o.can_acknowledge && <Button className="ml-auto" size="small" type="primary" icon={<PenLine size={12} />} onClick={() => onAcknowledge(o)}>Acknowledge</Button>}
        </div>
      </div>
    </li>
  );
}

export default function QualificationPage() {
  const { id = '' } = useParams<{ id: string }>();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const { data: q, isLoading, isError, error, refetch } = useQualification(id);
  const action = useOjtAction<QualificationDetail>();
  const [recording, setRecording] = useState(false);
  const [acking, setAcking] = useState<Observation | null>(null);

  // Opened from "My qualifications" with ?ack=<observation>: go straight to the acknowledgement.
  const ackId = params.get('ack');
  useEffect(() => {
    if (!q || !ackId) return;
    const o = q.observations.find((x) => x.id === ackId && x.can_acknowledge);
    if (o) setAcking(o);
    setParams((p) => { const n = new URLSearchParams(p); n.delete('ack'); n.set('tab', 'observations'); return n; }, { replace: true });
  }, [q, ackId, setParams]);

  const back = <Link to="/lms/ojt" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:text-gray-900"><ArrowLeft size={14} /> On-the-job training</Link>;
  if (isLoading) return <PageContainer>{back}<Loading label="Loading the qualification record" /></PageContainer>;
  if (isError || !q) return <PageContainer>{back}<ErrorState error={error} what="The qualification record" onRetry={() => refetch()} /></PageContainer>;

  const base = `${BASE}/qualifications/${q.id}`;
  const run = (path: string, body: unknown, ok: string, done?: (d: QualificationDetail) => void) =>
    action.mutate({ method: 'post', path: `/qualifications/${q.id}${path}`, body }, { onSuccess: (d) => { toast.success(ok); done?.(d); }, onError: (e) => toast.error(apiError(e, 'The change could not be saved.')) });
  const ended = q.status === 'EXPIRED' || q.status === 'DISQUALIFIED';
  const open = !ended && q.status !== 'QUALIFIED';
  const waitingForMe = q.observations.filter((o) => o.can_acknowledge);

  const overview = (
    <div className="space-y-4">
      {waitingForMe.length > 0 && <Alert type="warning" showIcon message={`${waitingForMe.length === 1 ? 'An observation is' : `${waitingForMe.length} observations are`} waiting for your acknowledgement`} action={<Button size="small" onClick={() => setAcking(waitingForMe[0]!)}>Review and acknowledge</Button>} />}
      {q.task.newer_version && open && <Alert type="info" showIcon message={`Version ${q.task.newer_version} of this task is now in use. This record stays on version ${q.task.version}, the one it began on.`} />}
      {q.status === 'DISQUALIFIED' && <Alert type="error" showIcon message={`Disqualified on ${fmtDate(q.disqualified_at)}${q.disqualified_by_name ? ` by ${q.disqualified_by_name}` : ''}`} description={q.disqualify_reason} />}
      {q.status === 'EXPIRED' && <Alert type="error" showIcon message={`This qualification expired on ${fmtDate(q.expires_at)}`} description="The person may not perform the task alone until requalified." />}

      <Section title="Person and task">
        <Fields>
          <Field label="Person">{q.user_name}{q.employee_id ? ` · ${q.employee_id}` : ''}</Field>
          <Field label="Department">{q.department_name}</Field>
          <Field label="Supervisor">{q.supervisor_name}</Field>
          <Field label="Task">{q.task.title}</Field>
          <Field label="Task code and version">{q.task.code} · version {q.task.version}</Field>
          <Field label="Area">{q.task.area}</Field>
          <Field label="Programme">{q.cycle > 1 ? `Requalification (cycle ${q.cycle}), ${q.reduced_programme ? 'reduced programme' : 'full programme'}` : 'First qualification'}</Field>
          <Field label="Due">{open ? <DueDate date={q.due_date} late={q.overdue} /> : fmtDate(q.due_date)}</Field>
          <Field label="Site">{q.site_name}</Field>
          {q.task.description && <Field label="What the task covers" wide>{q.task.description}</Field>}
        </Fields>
      </Section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section title="Prerequisites" aside={q.prerequisites_checked && q.prerequisites.length > 0 && <span className="text-[11px] text-gray-500">Checked just now</span>}>
          {!q.prerequisites_checked ? <p className="text-[13px] text-gray-500">Prerequisites were checked when the training started. They are not checked again on a decided record.</p>
            : q.prerequisites.length === 0 ? <p className="text-[13px] text-gray-500">This task has no prerequisite course or document.</p> : (
              <ul className="space-y-2">
                {q.prerequisites.map((p) => (
                  <li key={`${p.kind}-${p.id}`} className="flex items-start gap-2 text-[13px]">
                    {p.met ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-label="Met" /> : <Circle size={15} className="mt-0.5 shrink-0 text-amber-600" aria-label="Not met" />}
                    <span><span className="font-medium text-gray-900">{p.label}</span><span className="block text-[12px] text-gray-600">{p.kind === 'COURSE' ? 'Course' : 'Document'} · {p.note}</span></span>
                  </li>
                ))}
              </ul>
            )}
        </Section>

        <Section title="Programme" aside={q.can.record_observation.allowed
          ? <Button size="small" type="primary" icon={<ClipboardSignature size={12} />} onClick={() => setRecording(true)}>Record {q.next_kind === 'INDEPENDENT' ? 'demonstration' : 'observation'}</Button>
          : q.can.record_observation.reason && <Tooltip title={q.can.record_observation.reason}><span><Button size="small" disabled icon={<ClipboardSignature size={12} />}>Record observation</Button></span></Tooltip>}>
          <ProgressBars p={q.progress} />
          <ul className="mt-3 space-y-1 text-[12px] text-gray-600">
            {q.progress.awaitingAck > 0 && <li>{q.progress.awaitingAck} recorded {q.progress.awaitingAck === 1 ? 'observation is' : 'observations are'} waiting for the trainee's acknowledgement.</li>}
            {q.progress.failed > 0 && <li>{q.progress.failed} {q.progress.failed === 1 ? 'observation was' : 'observations were'} not passed and do not count.</li>}
            <li>Independent demonstrations follow once the supervised observations are passed and acknowledged.</li>
          </ul>
        </Section>
      </div>

      <Section title="Assessment and qualification">
        <Fields>
          <Field label="Sent for assessment">{fmtDate(q.sent_for_assessment_at)}</Field>
          <Field label="Qualification granted">{q.qualified_at && `${fmtDate(q.qualified_at)}${q.qualified_by_name ? ` by ${q.qualified_by_name}` : ''}`}</Field>
          <Field label="Valid until">{q.qualified_at ? (q.expires_at ? (q.status === 'QUALIFIED' ? <DueDate date={q.expires_at} /> : fmtDate(q.expires_at)) : 'No expiry') : q.task.validity_months ? `${q.task.validity_months} months from the grant` : 'No expiry'}</Field>
          <Field label={q.status === 'IN_TRAINING' && q.assessment_comments ? 'Returned by the assessor' : 'Assessment'} wide>{q.assessment_comments}</Field>
        </Fields>
      </Section>

      {q.cycles.length > 1 && (
        <Section title="Qualification cycles for this task">
          <ul className="-my-2 divide-y divide-gray-100 text-[13px]">
            {q.cycles.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="w-16 text-gray-500">Cycle {c.cycle}</span>
                {c.id === q.id ? <span className="font-medium text-gray-900">{c.qualification_no} (this record)</span> : <Link className="font-medium text-blue-700 hover:underline" to={`/lms/ojt/qualifications/${c.id}`}>{c.qualification_no}</Link>}
                <OjtStatusTag status={c.status} />
                <span className="text-gray-600">{c.qualified_at ? `Qualified ${fmtDate(c.qualified_at)}${c.expires_at ? `, valid until ${fmtDate(c.expires_at)}` : ''}` : 'Not granted'}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );

  const observations = q.observations.length === 0 ? (
    <div className="rounded-lg border border-dashed border-gray-300 bg-white px-6 py-10 text-center">
      <h3 className="text-sm font-semibold text-gray-900">No observation recorded yet</h3>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-gray-600">{q.status === 'IN_TRAINING' ? 'A trainer records each supervised performance here, and the trainee acknowledges it.' : 'Observations are recorded once the training has started.'}</p>
      {q.can.record_observation.allowed && <Button className="mt-4" type="primary" icon={<ClipboardSignature size={13} />} onClick={() => setRecording(true)}>Record the first observation</Button>}
    </div>
  ) : (
    <ol className="space-y-3 border-l-2 border-gray-200 pl-0 [&>li]:-ml-[11px]">{q.observations.map((o) => <ObservationCard key={o.id} o={o} onAcknowledge={setAcking} />)}</ol>
  );

  return (
    <PageContainer>
      {back}
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold text-gray-900">{q.qualification_no}</h1>
            <StatusTag tone={STATUS[q.status]?.tone ?? 'neutral'}>{q.status_name}</StatusTag>
            {q.task.gxp_critical && <GxpTag />}
            {q.is_mine && <StatusTag tone="info">Your record</StatusTag>}
          </div>
          <p className="mt-0.5 truncate text-[13px] text-gray-600">{q.user_name} · {q.task.title}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {q.can.requalify.allowed && (
            <Button icon={<RotateCcw size={13} />} loading={action.isPending} onClick={() => run('/requalify', {}, 'Requalification started', (d) => nav(`/lms/ojt/qualifications/${d.id}`))}>Start requalification</Button>
          )}
          <MoveButtons
            moves={q.moves} busy={action.isPending} primary={FORWARD[q.status]}
            describe={(m) => MOVE_NOTE[m.to]}
            onMove={(req, done) => run('/transition', req, 'Saved', done)}
          />
        </div>
      </div>

      <StageStepper stages={STAGES} current={ended ? 'QUALIFIED' : q.status} stopped={ended ? q.status_name : undefined} />

      <Tabs
        activeKey={tab} onChange={(k) => setParams({ tab: k }, { replace: true })}
        items={[
          { key: 'overview', label: 'Overview', children: overview },
          { key: 'observations', label: `Observations (${q.observations.length})`, children: observations },
          { key: 'signatures', label: 'Signatures', children: <SignaturesPanel base={base} /> },
          { key: 'history', label: 'History', children: <HistoryPanel base={base} /> },
        ]}
      />

      <RecordObservationDialog
        record={q} open={recording} busy={action.isPending} onCancel={() => setRecording(false)}
        onSubmit={(body) => run('/observations', body, 'Observation recorded. The trainee can now acknowledge it.', () => { setRecording(false); setParams({ tab: 'observations' }, { replace: true }); })}
      />
      <AcknowledgeDialog
        observation={acking} busy={action.isPending} onCancel={() => setAcking(null)}
        onSubmit={(body) => acking && run(`/observations/${acking.id}/acknowledge`, body, 'Observation acknowledged', () => setAcking(null))}
      />
    </PageContainer>
  );
}
