// Root cause investigation of a deviation or a CAPA: the 5-why chain, the
// fishbone diagram with its list, the root cause statement and conclusion, and
// the signature that completes it.
import { useEffect, useState } from 'react';
import { Button, Empty, Input, Modal, Select, Table } from 'antd';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Field, Fields, Section, StatusTag, type Tone } from '@/components/record/RecordParts';
import { ReasonModal } from '@/components/record/RecordParts';
import FishboneDiagram from './FishboneDiagram';
import { FormRow, LockNote, SignButton, fmtDateTime, type Run } from './parts';
import type { Bundle, Cause, CauseMark, WhyStep } from '../api';

const MARK_TONE: Record<CauseMark, Tone> = { ROOT: 'bad', CONTRIBUTING: 'warn', RULED_OUT: 'neutral' };
interface WhyDraft { id: string | null; why: string; because: string; evidence: string }
interface CauseDraft { id: string | null; category: string; cause: string; mark: CauseMark; evidence: string }

export default function InvestigationPanel({ data, ticketTitle, busy, run }: { data: Bundle; ticketTitle: string; busy: boolean; run: Run }) {
  const inv = data.investigation!;
  const { context: ctx, lists } = data;
  const canEdit = ctx.editable.investigation && !inv.locked;
  const markName = (m: string) => lists.cause_marks.find((x) => x.value === m)?.label ?? m;
  const categoryName = (c: string | null) => lists.root_cause_categories.find((x) => x.value === c)?.label ?? null;

  const [why, setWhy] = useState<WhyDraft | null>(null);
  const [cause, setCause] = useState<CauseDraft | null>(null);
  const [branches, setBranches] = useState<string[] | null>(null);
  const [reopen, setReopen] = useState(false);
  const [form, setForm] = useState({ statement: '', category: null as string | null, conclusion: '', notes: '' });
  // The form follows the saved record: after a save, or when another user's change arrives.
  useEffect(() => {
    setForm({ statement: inv.root_cause_statement ?? '', category: inv.root_cause_category, conclusion: inv.conclusion ?? '', notes: inv.fault_tree_notes ?? '' });
  }, [inv.root_cause_statement, inv.root_cause_category, inv.conclusion, inv.fault_tree_notes]);
  const dirty = form.statement !== (inv.root_cause_statement ?? '') || form.category !== inv.root_cause_category || form.conclusion !== (inv.conclusion ?? '') || form.notes !== (inv.fault_tree_notes ?? '');

  const saveWhy = () => {
    if (!why) return;
    const body = { why: why.why.trim(), because: why.because.trim(), evidence: why.evidence.trim() || null };
    run(why.id ? { method: 'put', path: `/investigation/whys/${why.id}`, body } : { method: 'post', path: '/investigation/whys', body }, { ok: why.id ? 'Step saved' : 'Step added', done: () => setWhy(null) });
  };
  const saveCause = () => {
    if (!cause) return;
    const body = { category: cause.category, cause: cause.cause.trim(), mark: cause.mark, evidence: cause.evidence.trim() || null };
    run(cause.id ? { method: 'put', path: `/investigation/causes/${cause.id}`, body } : { method: 'post', path: '/investigation/causes', body }, { ok: cause.id ? 'Cause saved' : 'Cause added', done: () => setCause(null) });
  };
  const saveForm = () =>
    run({ method: 'put', path: '/investigation', body: { root_cause_statement: form.statement.trim() || null, root_cause_category: form.category, conclusion: form.conclusion.trim() || null, fault_tree_notes: form.notes.trim() || null } }, { ok: 'Investigation saved' });
  const newCause = (category = inv.fishbone_categories[0] ?? ''): CauseDraft => ({ id: null, category, cause: '', mark: 'CONTRIBUTING', evidence: '' });
  const nextWhy = (): WhyDraft => {
    const last = inv.why_steps[inv.why_steps.length - 1];
    // The next question starts from the last answer.
    return { id: null, why: last ? `Why: ${last.because.replace(/\.$/, '')}?` : '', because: '', evidence: '' };
  };

  return (
    <div className="space-y-4">
      {inv.locked && <LockNote>This investigation was completed and signed by {inv.completed_by_name ?? 'unknown'} on {fmtDateTime(inv.completed_at)}. It can be changed only after it is reopened with a reason.</LockNote>}
      {!inv.locked && !ctx.editable.investigation && <LockNote>{ctx.rejected ? 'This record was rejected: the investigation can no longer be changed.' : ctx.closed ? 'This record is closed: the investigation can no longer be changed.' : 'You can view this investigation but not change it.'}</LockNote>}
      {!inv.locked && inv.reopen_count > 0 && <LockNote>Reopened on {fmtDateTime(inv.reopened_at)}: {inv.reopen_reason}</LockNote>}

      <Section title="5-why analysis" aside={canEdit && <Button size="small" icon={<Plus size={13} />} onClick={() => setWhy(nextWhy())}>Add a why</Button>}>
        {inv.why_steps.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Ask why the event happened, then why that was so, until the answer is a cause that can be acted on.">
            {canEdit && <Button type="primary" onClick={() => setWhy(nextWhy())}>Add the first why</Button>}
          </Empty>
        ) : (
          <ol className="space-y-2">
            {inv.why_steps.map((s: WhyStep) => (
              <li key={s.id} className={`rounded-md border px-3 py-2 ${s.is_root_cause ? 'border-red-200 bg-red-50/40' : 'border-gray-200'}`}>
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-800 text-[11px] font-semibold text-white" aria-hidden>{s.number}</span>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <p className="font-medium text-gray-900"><span className="sr-only">Why {s.number}: </span>{s.why}</p>
                    <p className="mt-0.5 whitespace-pre-wrap text-gray-800"><span className="text-gray-500">Because </span>{s.because}</p>
                    {s.evidence && <p className="mt-0.5 text-[12px] text-gray-500">Evidence: {s.evidence}</p>}
                  </div>
                  {s.is_root_cause && <StatusTag tone="bad" title="The last answer in the chain is the root cause">Root cause</StatusTag>}
                  {canEdit && (
                    <span className="flex shrink-0 gap-1">
                      <Button size="small" disabled={busy} icon={<Pencil size={12} />} aria-label={`Edit why ${s.number}`} onClick={() => setWhy({ id: s.id, why: s.why, because: s.because, evidence: s.evidence ?? '' })} />
                      <Button size="small" disabled={busy} icon={<Trash2 size={12} />} aria-label={`Remove why ${s.number}`} onClick={() => run({ method: 'delete', path: `/investigation/whys/${s.id}` }, { ok: 'Step removed' })} />
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        {inv.why_steps.length > 0 && <p className="mt-2 text-[11px] text-gray-500">The last answer in the chain is taken as the root cause. A removed step leaves the chain but stays in the history.</p>}
      </Section>

      <Section
        title="Fishbone diagram"
        aside={canEdit && (
          <>
            <Button size="small" onClick={() => setBranches(inv.fishbone_categories)}>Branches</Button>
            <Button size="small" icon={<Plus size={13} />} onClick={() => setCause(newCause())}>Add a cause</Button>
          </>
        )}
      >
        <FishboneDiagram categories={inv.fishbone_categories} causes={inv.causes} head={inv.root_cause_statement ?? ticketTitle} title={`Fishbone diagram: ${ctx.number}`} />
        <h4 className="mb-1.5 mt-4 text-[12px] font-semibold text-gray-800">Causes by branch</h4>
        <Table<Cause>
          rowKey="id" size="small" pagination={false} dataSource={[...inv.causes].sort((a, b) => inv.fishbone_categories.indexOf(a.category) - inv.fishbone_categories.indexOf(b.category))} scroll={{ x: 720 }}
          locale={{ emptyText: 'No cause has been recorded yet.' }}
          columns={[
            { title: 'Branch', dataIndex: 'category', width: 140 },
            { title: 'Cause', dataIndex: 'cause', render: (v: string, c) => <span className={c.mark === 'RULED_OUT' ? 'text-gray-500 line-through' : c.mark === 'ROOT' ? 'font-semibold text-gray-900' : 'text-gray-900'}>{v}</span> },
            { title: 'Mark', dataIndex: 'mark', width: 130, render: (m: CauseMark) => <StatusTag tone={MARK_TONE[m]}>{markName(m)}</StatusTag> },
            { title: 'Evidence', dataIndex: 'evidence', render: (v: string | null) => v ?? <span className="text-gray-400">None</span> },
            ...(canEdit ? [{
              title: '', key: 'do', width: 90, align: 'right' as const,
              render: (_: unknown, c: Cause) => (
                <span className="flex justify-end gap-1">
                  <Button size="small" disabled={busy} icon={<Pencil size={12} />} aria-label="Edit the cause" onClick={() => setCause({ id: c.id, category: c.category, cause: c.cause, mark: c.mark, evidence: c.evidence ?? '' })} />
                  <Button size="small" disabled={busy} icon={<Trash2 size={12} />} aria-label="Remove the cause" onClick={() => run({ method: 'delete', path: `/investigation/causes/${c.id}` }, { ok: 'Cause removed' })} />
                </span>
              ),
            }] : []),
          ]}
        />
      </Section>

      <Section title="Root cause and conclusion" aside={<StatusTag tone={inv.locked ? 'good' : 'info'}>{inv.locked ? 'Completed and signed' : 'In progress'}</StatusTag>}>
        {canEdit ? (
          <div className="space-y-3">
            <FormRow label="Root cause statement" hint="One or two sentences: what failed, and why."><Input.TextArea rows={3} maxLength={4000} value={form.statement} onChange={(e) => setForm({ ...form, statement: e.target.value })} /></FormRow>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <FormRow label="Root cause category"><Select className="w-full" allowClear placeholder="Choose" value={form.category} onChange={(v) => setForm({ ...form, category: v ?? null })} options={lists.root_cause_categories} /></FormRow>
            </div>
            <FormRow label="Investigation conclusion" hint="What was confirmed, what was ruled out, and whether other batches, products or systems are affected."><Input.TextArea rows={4} maxLength={4000} value={form.conclusion} onChange={(e) => setForm({ ...form, conclusion: e.target.value })} /></FormRow>
            <FormRow label="Fault tree notes (optional)"><Input.TextArea rows={2} maxLength={8000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></FormRow>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-3">
              {dirty && <span className="mr-auto text-[12px] text-amber-700">There are unsaved changes.</span>}
              <Button disabled={!dirty || busy} loading={busy && dirty} onClick={saveForm}>Save</Button>
              {ctx.can_sign && (
                <SignButton
                  label="Complete and sign" title="Complete the investigation" busy={busy}
                  missing={[...(dirty ? ['save your changes'] : []), ...inv.missing]}
                  description="You sign that the investigation is complete and the root cause is as stated. It is then locked; reopening needs a reason."
                  onSign={(s, done) => run({ method: 'post', path: '/investigation/complete', body: s }, { ok: 'Investigation completed and signed', done })}
                />
              )}
            </div>
          </div>
        ) : (
          <>
            <Fields>
              <Field label="Root cause statement" wide>{inv.root_cause_statement}</Field>
              <Field label="Root cause category">{categoryName(inv.root_cause_category)}</Field>
              <Field label="Completed">{inv.completed_at ? `${fmtDateTime(inv.completed_at)} · ${inv.completed_by_name ?? ''}` : null}</Field>
              <Field label="Investigation conclusion" wide>{inv.conclusion}</Field>
              {inv.fault_tree_notes && <Field label="Fault tree notes" wide>{inv.fault_tree_notes}</Field>}
            </Fields>
            {inv.locked && ctx.can_sign && ctx.editable.investigation && (
              <div className="mt-3 flex justify-end border-t border-gray-100 pt-3"><Button disabled={busy} onClick={() => setReopen(true)}>Reopen the investigation</Button></div>
            )}
          </>
        )}
      </Section>

      <Modal open={!!why} title={why?.id ? 'Edit the step' : 'Add a why'} okText="Save" destroyOnHidden onCancel={() => setWhy(null)} onOk={saveWhy} okButtonProps={{ loading: busy, disabled: !why || why.why.trim().length < 3 || why.because.trim().length < 3 }}>
        {why && (
          <div className="space-y-3 pt-1">
            <FormRow label="Why?"><Input.TextArea rows={2} maxLength={1000} value={why.why} onChange={(e) => setWhy({ ...why, why: e.target.value })} placeholder="Why did it happen?" /></FormRow>
            <FormRow label="Because"><Input.TextArea rows={3} maxLength={2000} value={why.because} onChange={(e) => setWhy({ ...why, because: e.target.value })} /></FormRow>
            <FormRow label="Evidence (optional)" hint="What supports this answer: a record, a measurement, an interview."><Input.TextArea rows={2} maxLength={2000} value={why.evidence} onChange={(e) => setWhy({ ...why, evidence: e.target.value })} /></FormRow>
          </div>
        )}
      </Modal>

      <Modal open={!!cause} title={cause?.id ? 'Edit the cause' : 'Add a cause'} okText="Save" destroyOnHidden onCancel={() => setCause(null)} onOk={saveCause} okButtonProps={{ loading: busy, disabled: !cause || !cause.category || cause.cause.trim().length < 3 }}>
        {cause && (
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-2 gap-3">
              <FormRow label="Branch"><Select className="w-full" value={cause.category} onChange={(category) => setCause({ ...cause, category })} options={inv.fishbone_categories.map((c) => ({ value: c, label: c }))} /></FormRow>
              <FormRow label="Mark"><Select className="w-full" value={cause.mark} onChange={(mark) => setCause({ ...cause, mark })} options={lists.cause_marks} /></FormRow>
            </div>
            <FormRow label="Cause"><Input maxLength={500} value={cause.cause} onChange={(e) => setCause({ ...cause, cause: e.target.value })} /></FormRow>
            <FormRow label="Evidence (optional)" hint="For a cause that is ruled out, say what ruled it out."><Input.TextArea rows={2} maxLength={2000} value={cause.evidence} onChange={(e) => setCause({ ...cause, evidence: e.target.value })} /></FormRow>
          </div>
        )}
      </Modal>

      <Modal
        open={!!branches} title="Fishbone branches" okText="Save" destroyOnHidden onCancel={() => setBranches(null)}
        okButtonProps={{ loading: busy, disabled: !branches || branches.length < 2 || branches.length > 8 }}
        onOk={() => branches && run({ method: 'put', path: '/investigation', body: { fishbone_categories: branches } }, { ok: 'Branches saved', done: () => setBranches(null) })}
      >
        {branches && (
          <div className="space-y-3 pt-1">
            <p className="text-sm text-gray-700">The default is the 6M. Type a name and press Enter to add a branch; two to eight branches. A branch that still has causes cannot be taken away.</p>
            <Select mode="tags" className="w-full" value={branches} onChange={(v: string[]) => setBranches(v.map((x) => x.trim().slice(0, 40)).filter(Boolean))} open={false} tokenSeparators={[',']} aria-label="Branches" />
            <Button size="small" onClick={() => setBranches(lists.fishbone_default)}>Back to the 6M</Button>
          </div>
        )}
      </Modal>

      <ReasonModal
        open={reopen} title="Reopen the investigation" okText="Reopen" busy={busy}
        intro="The investigation becomes editable again and must be signed again. The earlier signature stays in the history."
        onCancel={() => setReopen(false)}
        onOk={(reason) => run({ method: 'post', path: '/investigation/reopen', body: { reason } }, { ok: 'Investigation reopened', done: () => setReopen(false) })}
      />
    </div>
  );
}
