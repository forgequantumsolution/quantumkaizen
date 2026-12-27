// CAPA tools: the action plan (corrective and preventive, verified by a second
// person) and the effectiveness check with its signed conclusion.
import { useState } from 'react';
import { Button, DatePicker, Empty, Input, InputNumber, Modal, Radio, Select } from 'antd';
import dayjs from 'dayjs';
import { Plus } from 'lucide-react';
import { DueDate, Field, Fields, Section, StatusTag, type Tone } from '@/components/record/RecordParts';
import { ActionsSection, FormRow, LockNote, SignButton, fmtDateTime, type Run } from './parts';
import type { Bundle, EffectivenessCheck } from '../api';

const STATE_TONE: Record<EffectivenessCheck['state'], Tone> = { PLANNING: 'neutral', PLANNED: 'info', DUE_SOON: 'warn', OVERDUE: 'bad', EFFECTIVE: 'good', NOT_EFFECTIVE: 'bad' };
interface PlanDraft { id: string | null; measure: string; criteria: string; due_type: 'DATE' | 'BATCHES'; due_date: string | null; after_batches: number | null; result: string }
const draftOf = (c?: EffectivenessCheck): PlanDraft => ({
  id: c?.id ?? null, measure: c?.measure ?? '', criteria: c?.success_criteria ?? '', due_type: c?.due_type ?? 'DATE', due_date: c?.due_date ?? null, after_batches: c?.after_batches ?? null, result: c?.result ?? '',
});

function Conclude({ check, busy, run }: { check: EffectivenessCheck; busy: boolean; run: Run }) {
  const [conclusion, setConclusion] = useState<'EFFECTIVE' | 'NOT_EFFECTIVE' | null>(null);
  const [followUp, setFollowUp] = useState<'REOPEN' | 'NEW_CAPA' | null>(null);
  const [reference, setReference] = useState('');
  const followUpOk = conclusion === 'EFFECTIVE' || (conclusion === 'NOT_EFFECTIVE' && !!followUp && reference.trim().length >= 3);
  const missing = [
    ...(check.state === 'PLANNING' ? ['complete the plan: what is measured, the success criteria and when'] : []),
    ...((check.result ?? '').trim().length < 5 ? ['record the result of the check'] : []),
  ];
  return (
    <SignButton
      label="Conclude and sign" title={`Conclude effectiveness check ${check.round}`} busy={busy} missing={missing} confirmDisabled={!conclusion || !followUpOk}
      description="You sign the conclusion of the effectiveness check. It cannot be changed afterwards."
      onSign={(s, done) => run({ method: 'post', path: `/capa/effectiveness/${check.id}/conclude`, body: { ...s, conclusion, follow_up_type: conclusion === 'NOT_EFFECTIVE' ? followUp : null, follow_up_reference: conclusion === 'NOT_EFFECTIVE' ? reference.trim() : null } }, { ok: 'Effectiveness check concluded and signed', done })}
    >
      <div className="space-y-3">
        <FormRow group label="Conclusion">
          <Radio.Group value={conclusion ?? undefined} onChange={(e) => setConclusion(e.target.value)} options={[{ value: 'EFFECTIVE', label: 'Effective' }, { value: 'NOT_EFFECTIVE', label: 'Not effective' }]} />
        </FormRow>
        {conclusion === 'NOT_EFFECTIVE' && (
          <>
            <FormRow label="Follow-up (required)"><Select className="w-full" placeholder="Choose" value={followUp} onChange={setFollowUp} options={[{ value: 'REOPEN', label: 'Re-open this CAPA' }, { value: 'NEW_CAPA', label: 'Raise a new CAPA' }]} /></FormRow>
            <FormRow label={followUp === 'NEW_CAPA' ? 'Number of the new CAPA' : 'What is re-opened and why'}><Input maxLength={500} value={reference} onChange={(e) => setReference(e.target.value)} /></FormRow>
          </>
        )}
      </div>
    </SignButton>
  );
}

export default function CapaPanel({ data, busy, run }: { data: Bundle; busy: boolean; run: Run }) {
  const capa = data.capa!;
  const { context: ctx, lists } = data;
  const canCheck = ctx.editable.effectiveness;
  const [plan, setPlan] = useState<PlanDraft | null>(null);
  const followUpName = (v: string | null) => lists.follow_ups.find((f) => f.value === v)?.label ?? v;

  const savePlan = () => {
    if (!plan) return;
    const body = {
      measure: plan.measure.trim() || null, success_criteria: plan.criteria.trim() || null, due_type: plan.due_type,
      due_date: plan.due_type === 'DATE' ? plan.due_date : null, after_batches: plan.due_type === 'BATCHES' ? plan.after_batches : null, result: plan.result.trim() || null,
    };
    run(plan.id ? { method: 'put', path: `/capa/effectiveness/${plan.id}`, body } : { method: 'post', path: '/capa/effectiveness', body }, { ok: 'Effectiveness check saved', done: () => setPlan(null) });
  };
  const planButton = canCheck && capa.can_plan_check && (
    <Button size="small" icon={<Plus size={13} />} onClick={() => setPlan(draftOf())}>{capa.checks.length ? 'Plan the next check' : 'Plan the check'}</Button>
  );

  return (
    <div className="space-y-4">
      {!ctx.can_edit && <LockNote>You can view these tools but not change them.</LockNote>}
      {ctx.can_edit && ctx.rejected && <LockNote>This record was rejected: nothing on it can be changed.</LockNote>}
      {ctx.can_edit && ctx.closed && !ctx.rejected && <LockNote>This CAPA is closed: only the effectiveness check can still be recorded.</LockNote>}

      <ActionsSection
        title="Action plan" empty="No action is planned. Add the corrective actions that remove the cause, and the preventive actions that stop it happening elsewhere."
        actions={capa.actions} kinds={lists.action_kinds.filter((k) => k.value === 'CORRECTIVE' || k.value === 'PREVENTIVE')} canEdit={ctx.editable.actions} busy={busy} run={run}
      />

      <Section title="Effectiveness check" aside={planButton}>
        {capa.checks.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No effectiveness check is planned. Say what will be measured, what counts as success, and when the check is made.">
            {canCheck && <Button type="primary" onClick={() => setPlan(draftOf())}>Plan the check</Button>}
          </Empty>
        ) : (
          <div className="space-y-3">
            {capa.checks.map((c) => (
              <article key={c.id} className="rounded-md border border-gray-200 p-3">
                <header className="mb-2 flex flex-wrap items-center gap-2">
                  <h4 className="text-[13px] font-semibold text-gray-900">Check {c.round}</h4>
                  <StatusTag tone={STATE_TONE[c.state]}>{c.state_name}</StatusTag>
                  <span className="flex-1" />
                  {canCheck && !c.conclusion && <Button size="small" disabled={busy} onClick={() => setPlan(draftOf(c))}>{c.state === 'PLANNING' ? 'Complete the plan' : 'Edit plan or record result'}</Button>}
                  {canCheck && ctx.can_sign && !c.conclusion && <Conclude check={c} busy={busy} run={run} />}
                </header>
                <Fields>
                  <Field label="What will be measured" wide>{c.measure}</Field>
                  <Field label="Success criteria" wide>{c.success_criteria}</Field>
                  <Field label="When">{c.due_type === 'BATCHES' ? (c.after_batches ? `After ${c.after_batches} ${c.after_batches === 1 ? 'batch' : 'batches'}` : null) : c.due_date ? <DueDate date={c.due_date} done={!!c.conclusion} /> : null}</Field>
                  <Field label="Result" wide>{c.result}</Field>
                  {c.conclusion && <Field label="Conclusion">{c.conclusion === 'EFFECTIVE' ? 'Effective' : 'Not effective'}</Field>}
                  {c.conclusion && <Field label="Signed">{`${fmtDateTime(c.concluded_at)} · ${c.concluded_by_name ?? ''}`}</Field>}
                  {c.follow_up_type && <Field label="Follow-up" wide>{followUpName(c.follow_up_type)}: {c.follow_up_reference}</Field>}
                </Fields>
              </article>
            ))}
          </div>
        )}
      </Section>

      <Modal open={!!plan} title={plan?.id ? 'Effectiveness check' : 'Plan the effectiveness check'} okText="Save" destroyOnHidden width={580} onCancel={() => setPlan(null)} onOk={savePlan} okButtonProps={{ loading: busy }}>
        {plan && (
          <div className="space-y-3 pt-1">
            <FormRow label="What will be measured"><Input.TextArea rows={2} maxLength={2000} value={plan.measure} onChange={(e) => setPlan({ ...plan, measure: e.target.value })} placeholder="For example: repeat events of the same kind on the line" /></FormRow>
            <FormRow label="Success criteria"><Input.TextArea rows={2} maxLength={2000} value={plan.criteria} onChange={(e) => setPlan({ ...plan, criteria: e.target.value })} placeholder="For example: no repeat event in three months" /></FormRow>
            <FormRow group label="When is the check made">
              <Radio.Group value={plan.due_type} onChange={(e) => setPlan({ ...plan, due_type: e.target.value })} options={[{ value: 'DATE', label: 'On a date' }, { value: 'BATCHES', label: 'After a number of batches' }]} />
              <div className="mt-2">
                {plan.due_type === 'DATE'
                  ? <DatePicker className="w-56" aria-label="Date of the check" value={plan.due_date ? dayjs(plan.due_date) : null} onChange={(d) => setPlan({ ...plan, due_date: d ? d.endOf('day').toISOString() : null })} />
                  : <InputNumber className="w-56" aria-label="Number of batches" min={1} max={1000} precision={0} value={plan.after_batches} onChange={(v) => setPlan({ ...plan, after_batches: v })} addonAfter="batches" />}
              </div>
            </FormRow>
            {plan.id && <FormRow label="Result of the check" hint="Record it when the check has been made; then conclude and sign."><Input.TextArea rows={3} maxLength={4000} value={plan.result} onChange={(e) => setPlan({ ...plan, result: e.target.value })} /></FormRow>}
          </div>
        )}
      </Modal>
    </div>
  );
}
