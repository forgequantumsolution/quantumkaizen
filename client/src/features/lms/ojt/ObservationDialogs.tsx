// The two signed steps of an observation: the trainer records the performance
// against the step checklist, and the trainee acknowledges it. Both use the
// one signing dialog (reason and password).
import { useEffect, useState } from 'react';
import { Alert, DatePicker, Input, Segmented } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import SignDialog from '@/features/lims/resources/SignDialog';
import { F } from '@/features/lims/resources/shared';
import { StatusTag, fmtDate } from '@/components/record/RecordParts';
import { KIND, type Observation, type QualificationDetail } from './api';

export interface ObservationBody {
  kind: 'SUPERVISED' | 'INDEPENDENT'; performed_at: string; context: string; comments: string | null;
  steps: { step_id: string; ok: boolean; note: string | null }[]; reason: string; credential: string;
}

export function RecordObservationDialog({ record, open, busy, onCancel, onSubmit }: {
  record: QualificationDetail; open: boolean; busy: boolean; onCancel: () => void; onSubmit: (body: ObservationBody) => void;
}) {
  const kind = record.next_kind ?? 'SUPERVISED';
  const [when, setWhen] = useState<Dayjs | null>(dayjs());
  const [context, setContext] = useState('');
  const [comments, setComments] = useState('');
  const [answers, setAnswers] = useState<Record<string, boolean | undefined>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  useEffect(() => { if (open) { setWhen(dayjs()); setContext(''); setComments(''); setAnswers({}); setNotes({}); } }, [open]);

  const steps = record.task.steps;
  const unanswered = steps.filter((s) => answers[s.id] === undefined).length;
  const failedCritical = steps.filter((s) => s.critical && answers[s.id] === false);
  const ready = !!when && context.trim().length >= 3 && unanswered === 0;

  return (
    <SignDialog
      open={open} loading={busy} onCancel={onCancel} confirmDisabled={!ready}
      title={`Record ${(KIND[kind] ?? kind).toLowerCase()}`} confirmLabel="Sign and record" reasonLabel="Trainer's statement *"
      reasonPlaceholder="For example: observed the whole task on the line, no prompting needed"
      description={<>You are signing that you watched <strong>{record.user_name}</strong> perform <strong>{record.task.title}</strong>{kind === 'INDEPENDENT' ? ' without help' : ' under your supervision'}. {record.user_name} then acknowledges the record.</>}
      onConfirm={(s) => onSubmit({
        kind, performed_at: when!.toISOString(), context: context.trim(), comments: comments.trim() || null,
        steps: steps.map((st) => ({ step_id: st.id, ok: answers[st.id] === true, note: notes[st.id]?.trim() || null })), reason: s.reason, credential: s.credential,
      })}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <F label="Date performed *"><DatePicker className="w-full" value={when} onChange={setWhen} disabledDate={(d) => d.isAfter(dayjs(), 'day')} allowClear={false} /></F>
        <F label="Batch, equipment or reference *"><Input value={context} maxLength={500} onChange={(e) => setContext(e.target.value)} placeholder="For example: batch B24017, line 3" /></F>
      </div>
      <F label={`Step checklist * (${steps.length - unanswered} of ${steps.length} marked)`}>
        <ol className="max-h-64 space-y-2 overflow-y-auto rounded border border-gray-200 p-2">
          {steps.map((st) => (
            <li key={st.id} className="rounded bg-gray-50 p-2">
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1 text-[13px] text-gray-900">{st.seq}. {st.text}{st.critical && <span className="ml-1.5 align-middle"><StatusTag tone="bad">Critical</StatusTag></span>}</span>
                <Segmented
                  size="small" aria-label={`Step ${st.seq} done correctly`} value={answers[st.id] === undefined ? '' : answers[st.id] ? 'yes' : 'no'}
                  onChange={(v) => setAnswers((a) => ({ ...a, [st.id]: v === 'yes' }))} options={[{ value: 'yes', label: 'Correct' }, { value: 'no', label: 'Not correct' }]}
                />
              </div>
              {answers[st.id] === false && <Input className="mt-1.5" size="small" maxLength={500} value={notes[st.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [st.id]: e.target.value }))} placeholder="What went wrong" aria-label={`Note on step ${st.seq}`} />}
            </li>
          ))}
        </ol>
      </F>
      {failedCritical.length > 0 && <Alert type="error" showIcon message="This observation will be recorded as not passed" description={`A critical step was not done correctly: ${failedCritical.map((s) => `step ${s.seq}`).join(', ')}. It does not count toward the qualification.`} />}
      <F label="Comments"><Input.TextArea rows={2} maxLength={4000} value={comments} onChange={(e) => setComments(e.target.value)} placeholder="Feedback for the trainee" /></F>
    </SignDialog>
  );
}

export function AcknowledgeDialog({ observation, busy, onCancel, onSubmit }: {
  observation: Observation | null; busy: boolean; onCancel: () => void; onSubmit: (body: { comment: string | null; reason: string; credential: string }) => void;
}) {
  const [comment, setComment] = useState('');
  useEffect(() => { if (observation) setComment(''); }, [observation]);
  const o = observation;
  return (
    <SignDialog
      open={!!o} loading={busy} onCancel={onCancel} title="Acknowledge the observation" confirmLabel="Sign and acknowledge" reasonLabel="Your statement *"
      reasonPlaceholder="For example: I have read the record and the feedback"
      description={o ? <>You are signing that you have read the record of your {(KIND[o.kind] ?? o.kind).toLowerCase()} of {fmtDate(o.performed_at)}, recorded by {o.trainer_name} as <strong>{o.result === 'PASS' ? 'passed' : 'not passed'}</strong>.</> : undefined}
      onConfirm={(s) => onSubmit({ comment: comment.trim() || null, reason: s.reason, credential: s.credential })}
    >
      {o && o.steps.some((s) => !s.ok) && (
        <div className="rounded border border-gray-200 bg-gray-50 p-2 text-[12px] text-gray-700">
          <div className="font-medium text-gray-900">Steps marked not correct</div>
          <ul className="mt-1 list-disc pl-4">{o.steps.filter((s) => !s.ok).map((s) => <li key={s.id}>{s.text}{s.critical ? ' (critical)' : ''}{s.note ? `: ${s.note}` : ''}</li>)}</ul>
        </div>
      )}
      {o?.comments && <p className="text-[13px] text-gray-700"><span className="font-medium">Trainer's comments:</span> {o.comments}</p>}
      <F label="Your comment"><Input.TextArea rows={2} maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Optional" /></F>
    </SignDialog>
  );
}
