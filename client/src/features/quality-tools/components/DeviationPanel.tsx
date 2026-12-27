// Deviation tools: the classification questions and their result, the batches
// and products affected with their disposition, the immediate actions, and the
// recurrence check against the last twelve months.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Empty, Input, Modal, Radio, Select, Table } from 'antd';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Field, Fields, RemoteSelect, Section, StatusTag, type Tone } from '@/components/record/RecordParts';
import { ActionsSection, ClassificationBox, FormRow, LockNote, fmtDate, fmtDateTime, type Run } from './parts';
import { LOOKUPS, type BatchImpact, type Bundle, type SimilarRecord } from '../api';

const DISPOSITION_TONE: Record<string, Tone> = { PENDING: 'warn', NO_IMPACT: 'good', HOLD: 'warn', REJECT: 'bad', REWORK: 'info' };
interface BatchDraft { id: string | null; batch_id: string | null; batch_no: string; product_id: string | null; product_name: string; disposition: string; rationale: string }
interface BatchRow { id: string; batch_no: string; product_id: string; product_name: string }
type Answers = Record<string, boolean | null | undefined>;

export default function DeviationPanel({ data, busy, run }: { data: Bundle; busy: boolean; run: Run }) {
  const dev = data.deviation!;
  const { context: ctx, lists } = data;
  const edit = ctx.editable;

  // ── Classification ──
  const [answers, setAnswers] = useState<Answers>(dev.answers);
  useEffect(() => setAnswers(dev.answers), [dev.answers]);
  const answered = lists.deviation_questions.filter((q) => typeof answers[q.key] === 'boolean').length;
  const answersDirty = lists.deviation_questions.some((q) => (answers[q.key] ?? null) !== (dev.answers[q.key] ?? null));

  // ── Batches ──
  const [batch, setBatch] = useState<BatchDraft | null>(null);
  const [typed, setTyped] = useState(false);
  const blankBatch = (): BatchDraft => ({ id: null, batch_id: null, batch_no: '', product_id: null, product_name: dev.product_name ?? '', disposition: 'PENDING', rationale: '' });
  const openBatch = (b: BatchDraft) => { setTyped(!b.batch_id && !!b.batch_no); setBatch(b); };
  const saveBatch = () => {
    if (!batch) return;
    const body = { batch_id: batch.batch_id, batch_no: batch.batch_no.trim(), product_id: batch.product_id, product_name: batch.product_name.trim() || null, disposition: batch.disposition, rationale: batch.rationale.trim() || null };
    run(batch.id ? { method: 'put', path: `/deviation/batches/${batch.id}`, body } : { method: 'post', path: '/deviation/batches', body }, { ok: batch.id ? 'Batch saved' : 'Batch added', done: () => setBatch(null) });
  };

  // ── Recurrence ──
  const [rec, setRec] = useState({ equipment: '', product: '', area: '', recurrence: null as boolean | null, justification: '' });
  useEffect(() => {
    setRec({ equipment: dev.equipment ?? '', product: dev.product_name ?? '', area: dev.area ?? '', recurrence: dev.recurrence, justification: dev.recurrence_justification ?? '' });
  }, [dev.equipment, dev.product_name, dev.area, dev.recurrence, dev.recurrence_justification]);
  const detailsDirty = rec.equipment !== (dev.equipment ?? '') || rec.product !== (dev.product_name ?? '') || rec.area !== (dev.area ?? '');
  const decisionDirty = rec.recurrence !== dev.recurrence || rec.justification !== (dev.recurrence_justification ?? '');
  const decisionOk = typeof rec.recurrence === 'boolean' && rec.justification.trim().length >= 10;
  const details = { equipment: rec.equipment.trim() || null, product_name: rec.product.trim() || null, area: rec.area.trim() || null };

  return (
    <div className="space-y-4">
      {!ctx.can_edit && <LockNote>You can view these tools but not change them.</LockNote>}
      {ctx.can_edit && (ctx.closed || ctx.rejected) && <LockNote>{ctx.rejected ? 'This record was rejected: nothing on it can be changed.' : 'This record is closed: its classification, batch impact, immediate actions and recurrence check can no longer be changed.'}</LockNote>}

      <Section title="Classification" aside={<span className="text-[11px] text-gray-500">{answered} of {lists.deviation_questions.length} answered</span>}>
        <ol className="divide-y divide-gray-100">
          {lists.deviation_questions.map((q, i) => (
            <li key={q.key} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2">
              <span id={`dq-${q.key}`} className="min-w-0 flex-1 basis-80 text-[13px] text-gray-900"><span className="mr-1.5 text-gray-400">{i + 1}.</span>{q.label}</span>
              <Radio.Group
                aria-labelledby={`dq-${q.key}`} optionType="button" buttonStyle="solid" size="small" disabled={!edit.classification || busy}
                value={typeof answers[q.key] === 'boolean' ? (answers[q.key] ? 'yes' : 'no') : undefined}
                onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value === 'yes' })}
                options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
              />
            </li>
          ))}
        </ol>
        {edit.classification && (
          <div className="mt-2 flex items-center justify-end gap-2">
            {answersDirty && <span className="mr-auto text-[12px] text-amber-700">There are unsaved answers.</span>}
            <Button type="primary" disabled={!answersDirty || busy} loading={busy && answersDirty} onClick={() => run({ method: 'put', path: '/deviation/classification', body: { answers: Object.fromEntries(lists.deviation_questions.map((q) => [q.key, answers[q.key] ?? null])) } }, { ok: 'Answers saved' })}>Save answers</Button>
          </div>
        )}
        <div className="mt-3">
          <ClassificationBox
            data={dev} path="/deviation/classification" busy={busy} run={run} canOverride={ctx.can_override && edit.classification}
            pending={`Answer every question to get the classification (${lists.deviation_questions.length - answered} to go).`}
          />
        </div>
      </Section>

      <Section title="Batch and product impact" aside={edit.batches && <Button size="small" icon={<Plus size={13} />} onClick={() => openBatch(blankBatch())}>Add batch</Button>}>
        {dev.batches.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No batch is listed. List every batch the deviation may have affected, with the decision taken for it.">
            {edit.batches && <Button type="primary" onClick={() => openBatch(blankBatch())}>Add the first batch</Button>}
          </Empty>
        ) : (
          <Table<BatchImpact>
            rowKey="id" size="small" pagination={false} dataSource={dev.batches} scroll={{ x: 760 }}
            columns={[
              { title: 'Batch', dataIndex: 'batch_no', width: 150, render: (v: string) => <span className="font-medium text-gray-900">{v}</span> },
              { title: 'Product', dataIndex: 'product_name', render: (v: string | null) => v ?? <span className="text-gray-400">Not given</span> },
              { title: 'Disposition', dataIndex: 'disposition', width: 130, render: (_, b) => <StatusTag tone={DISPOSITION_TONE[b.disposition] ?? 'neutral'}>{b.disposition_name}</StatusTag> },
              { title: 'Rationale', dataIndex: 'rationale', render: (v: string | null) => v ?? '' },
              { title: 'Decided', key: 'decided', width: 180, render: (_, b) => (b.decided_at ? <span className="text-[12px] text-gray-600">{fmtDate(b.decided_at)}{b.decided_by_name ? ` · ${b.decided_by_name}` : ''}</span> : '') },
              ...(edit.batches ? [{
                title: '', key: 'do', width: 90, align: 'right' as const,
                render: (_: unknown, b: BatchImpact) => (
                  <span className="flex justify-end gap-1">
                    <Button size="small" disabled={busy} icon={<Pencil size={12} />} aria-label={`Edit batch ${b.batch_no}`} onClick={() => openBatch({ id: b.id, batch_id: b.batch_id, batch_no: b.batch_no, product_id: b.product_id, product_name: b.product_name ?? '', disposition: b.disposition, rationale: b.rationale ?? '' })} />
                    <Button size="small" disabled={busy} icon={<Trash2 size={12} />} aria-label={`Remove batch ${b.batch_no}`} onClick={() => run({ method: 'delete', path: `/deviation/batches/${b.id}` }, { ok: 'Batch removed from the list' })} />
                  </span>
                ),
              }] : []),
            ]}
          />
        )}
      </Section>

      <ActionsSection
        title="Immediate actions (containment)" empty="No immediate action is recorded. Record what was done at once to contain the event, who did it and when."
        actions={dev.actions} kinds={lists.action_kinds.filter((k) => k.value === 'CONTAINMENT')} canEdit={edit.containment} busy={busy} run={run}
      />

      <Section title="Recurrence check" aside={dev.recurrence === null ? <StatusTag tone="warn">Not decided</StatusTag> : <StatusTag tone={dev.recurrence ? 'bad' : 'good'}>{dev.recurrence ? 'Recurrence' : 'Not a recurrence'}</StatusTag>}>
        <p className="mb-3 text-[12px] text-gray-600">Deviations of the last 12 months are compared on the root cause category (from the investigation) and on the equipment, product and area given here. Fill in what is known.</p>
        {edit.recurrence ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <FormRow label="Equipment"><Input maxLength={200} value={rec.equipment} onChange={(e) => setRec({ ...rec, equipment: e.target.value })} /></FormRow>
            <FormRow label="Product"><Input maxLength={200} value={rec.product} onChange={(e) => setRec({ ...rec, product: e.target.value })} /></FormRow>
            <FormRow label="Area"><Input maxLength={200} value={rec.area} onChange={(e) => setRec({ ...rec, area: e.target.value })} /></FormRow>
            <div className="md:col-span-3 flex justify-end"><Button disabled={!detailsDirty || busy} onClick={() => run({ method: 'put', path: '/deviation/recurrence', body: details }, { ok: 'Saved; similar records refreshed' })}>Save and look for similar records</Button></div>
          </div>
        ) : (
          <Fields><Field label="Equipment">{dev.equipment}</Field><Field label="Product">{dev.product_name}</Field><Field label="Area">{dev.area}</Field></Fields>
        )}

        <h4 className="mb-1.5 mt-4 text-[12px] font-semibold text-gray-800">Similar records in the last 12 months ({dev.similar.length})</h4>
        <Table<SimilarRecord>
          rowKey="ticket_id" size="small" pagination={false} dataSource={dev.similar} scroll={{ x: 680 }}
          locale={{ emptyText: 'No similar deviation was found on what is known so far.' }}
          columns={[
            { title: 'Record', dataIndex: 'number', width: 150, render: (v: string | null, s) => <Link className="font-medium text-blue-700 hover:underline" to={`/tickets/${s.ticket_id}`}>{v ?? 'Open'}</Link> },
            { title: 'Title', dataIndex: 'title' },
            { title: 'Raised', dataIndex: 'raised_at', width: 120, render: (v: string) => fmtDate(v) },
            { title: 'State', dataIndex: 'state', width: 110 },
            { title: 'Same', dataIndex: 'matched_on', width: 220, render: (v: string[]) => v.join(', ') },
          ]}
        />

        <div className="mt-4 border-t border-gray-100 pt-3">
          {edit.recurrence ? (
            <div className="space-y-3">
              <FormRow group label="Is this a recurrence?">
                <Radio.Group value={rec.recurrence === null ? undefined : rec.recurrence ? 'yes' : 'no'} onChange={(e) => setRec({ ...rec, recurrence: e.target.value === 'yes' })} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />
              </FormRow>
              <FormRow label="Justification" hint="Why it is, or is not, a recurrence of an earlier record (at least 10 characters)."><Input.TextArea rows={2} maxLength={2000} value={rec.justification} onChange={(e) => setRec({ ...rec, justification: e.target.value })} /></FormRow>
              <div className="flex items-center justify-end gap-2">
                {dev.recurrence_decided_at && <span className="mr-auto text-[12px] text-gray-500">Decided by {dev.recurrence_decided_by_name ?? 'unknown'} on {fmtDateTime(dev.recurrence_decided_at)}</span>}
                <Button type="primary" disabled={!decisionDirty || !decisionOk || busy} onClick={() => run({ method: 'put', path: '/deviation/recurrence', body: { ...details, recurrence: rec.recurrence, recurrence_justification: rec.justification.trim() } }, { ok: 'Recurrence decision recorded' })}>Record the decision</Button>
              </div>
            </div>
          ) : (
            <Fields>
              <Field label="Recurrence">{dev.recurrence === null ? null : dev.recurrence ? 'Yes' : 'No'}</Field>
              <Field label="Decided">{dev.recurrence_decided_at ? `${fmtDateTime(dev.recurrence_decided_at)} · ${dev.recurrence_decided_by_name ?? ''}` : null}</Field>
              <Field label="Justification" wide>{dev.recurrence_justification}</Field>
            </Fields>
          )}
        </div>
      </Section>

      <Modal open={!!batch} title={batch?.id ? 'Edit the batch' : 'Add a batch'} okText="Save" destroyOnHidden width={560} onCancel={() => setBatch(null)} onOk={saveBatch} okButtonProps={{ loading: busy, disabled: !batch || !batch.batch_no.trim() }}>
        {batch && (
          <div className="space-y-3 pt-1">
            <FormRow group label="Batch">
              {typed ? (
                <Input maxLength={100} value={batch.batch_no} placeholder="Batch number" aria-label="Batch number" onChange={(e) => setBatch({ ...batch, batch_id: null, batch_no: e.target.value })} />
              ) : (
                <RemoteSelect<BatchRow & { number?: string }>
                  url={`${LOOKUPS}/batches`} value={batch.batch_id} initialLabel={batch.batch_no || null} placeholder="Search by batch number"
                  label={(b) => `${b.batch_no} · ${b.product_name}`}
                  onChange={(id, b) => setBatch(id && b ? { ...batch, batch_id: id, batch_no: b.batch_no, product_id: b.product_id, product_name: b.product_name } : { ...batch, batch_id: null, batch_no: '', product_id: null })}
                  fallback={<Input maxLength={100} value={batch.batch_no} placeholder="Batch number (the batch list is not available to you)" aria-label="Batch number" onChange={(e) => setBatch({ ...batch, batch_id: null, batch_no: e.target.value })} />}
                />
              )}
              <button type="button" className="mt-1 block text-[12px] font-medium text-blue-700 hover:underline" onClick={() => { setTyped(!typed); setBatch({ ...batch, batch_id: null, batch_no: '', product_id: null }); }}>
                {typed ? 'Choose from the batch list' : 'Batch not in the list? Type its number'}
              </button>
            </FormRow>
            <FormRow label="Product"><Input maxLength={200} value={batch.product_name} disabled={!!batch.batch_id} onChange={(e) => setBatch({ ...batch, product_name: e.target.value })} /></FormRow>
            <FormRow label="Disposition decision"><Select className="w-full" value={batch.disposition} onChange={(disposition) => setBatch({ ...batch, disposition })} options={lists.dispositions} /></FormRow>
            <FormRow label="Rationale" hint="What the decision rests on."><Input.TextArea rows={3} maxLength={2000} value={batch.rationale} onChange={(e) => setBatch({ ...batch, rationale: e.target.value })} /></FormRow>
          </div>
        )}
      </Modal>
    </div>
  );
}
