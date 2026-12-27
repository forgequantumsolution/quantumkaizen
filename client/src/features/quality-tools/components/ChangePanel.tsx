// Change control tools: the impact assessment by area with its classification
// and signature, the implementation plan, and the post-implementation review.
import { useEffect, useState } from 'react';
import { Button, Input, Modal, Radio, Table } from 'antd';
import { X } from 'lucide-react';
import { Field, Fields, ReasonModal, RemoteSelect, Section, StatusTag, type Tone } from '@/components/record/RecordParts';
import { ActionsSection, ClassificationBox, FormRow, LockNote, SignButton, UserSelect, fmtDate, fmtDateTime, type Run } from './parts';
import { LOOKUPS, type Bundle, type DocRef, type ImpactAnswer, type ImpactArea } from '../api';

const ANSWER: Record<ImpactAnswer, { label: string; tone: Tone }> = { YES: { label: 'Impacted', tone: 'warn' }, NO: { label: 'Not impacted', tone: 'good' }, NA: { label: 'Not applicable', tone: 'neutral' } };
interface AreaDraft { area: string; label: string; hint: string; impacted: ImpactAnswer | null; assessor_id: string | null; assessor_name: string | null; assessment: string; detail: string; documents: DocRef[] }
const yesNo = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
const toChoice = (v: boolean | null) => (v === null ? undefined : v ? 'yes' : 'no');

export default function ChangePanel({ data, busy, run }: { data: Bundle; busy: boolean; run: Run }) {
  const ch = data.change!;
  const { context: ctx, lists } = data;
  const signed = !!ch.impact_signed_at;
  const canAssess = ctx.editable.impact && !signed;
  const reviewSigned = !!ch.review.signed_at;
  const canReview = ctx.editable.review && !reviewSigned;

  const [area, setArea] = useState<AreaDraft | null>(null);
  const [docNo, setDocNo] = useState('');
  const [reopen, setReopen] = useState(false);
  const saveArea = () => {
    if (!area) return;
    run({ method: 'put', path: `/change/areas/${area.area}`, body: { impacted: area.impacted, assessor_id: area.assessor_id, assessment: area.assessment.trim() || null, detail: area.detail.trim() || null, documents: area.impacted === 'YES' ? area.documents : [] } }, { ok: `${area.label} saved`, done: () => setArea(null) });
  };
  const addDoc = (d: DocRef) => area && !area.documents.some((x) => x.number === d.number) && setArea({ ...area, documents: [...area.documents, d] });

  const [rev, setRev] = useState({ effective: null as boolean | null, unintended: null as boolean | null, details: '', summary: '' });
  useEffect(() => {
    setRev({ effective: ch.review.effective, unintended: ch.review.unintended_effects, details: ch.review.unintended_details ?? '', summary: ch.review.summary ?? '' });
  }, [ch.review.effective, ch.review.unintended_effects, ch.review.unintended_details, ch.review.summary]);
  const revDirty = rev.effective !== ch.review.effective || rev.unintended !== ch.review.unintended_effects || rev.details !== (ch.review.unintended_details ?? '') || rev.summary !== (ch.review.summary ?? '');

  return (
    <div className="space-y-4">
      {!ctx.can_edit && <LockNote>You can view these tools but not change them.</LockNote>}
      {ctx.can_edit && ctx.rejected && <LockNote>This record was rejected: nothing on it can be changed.</LockNote>}
      {ctx.can_edit && ctx.closed && !ctx.rejected && <LockNote>This record is closed: only the post-implementation review can still be recorded.</LockNote>}

      <Section
        title="Impact assessment"
        aside={signed ? <StatusTag tone="good">Signed</StatusTag> : <span className="text-[11px] text-gray-500">{ch.areas.length - ch.unanswered.length} of {ch.areas.length} areas answered</span>}
      >
        {signed && <p className="mb-3 text-[12px] text-gray-600">Signed by {ch.impact_signed_by_name ?? 'unknown'} on {fmtDateTime(ch.impact_signed_at)}. Reopen it, with a reason, to change an area.</p>}
        {!signed && ch.impact_reopened_at && <p className="mb-3 text-[12px] text-gray-600">Reopened on {fmtDateTime(ch.impact_reopened_at)}: {ch.impact_reopen_reason}</p>}
        <Table<ImpactArea>
          rowKey="area" size="small" pagination={false} dataSource={ch.areas} scroll={{ x: 820 }}
          columns={[
            { title: 'Area', dataIndex: 'label', width: 210, render: (v: string, a) => <div><div className="font-medium text-gray-900">{v}</div><div className="text-[11px] text-gray-500">{a.hint}</div></div> },
            {
              title: 'Impact', dataIndex: 'impacted', width: 130,
              render: (v: ImpactAnswer | null, a) => {
                const open = ch.unanswered.find((u) => u.area === a.area);
                if (!v) return <StatusTag tone="warn">Not answered</StatusTag>;
                return <div className="space-y-1"><StatusTag tone={ANSWER[v].tone}>{ANSWER[v].label}</StatusTag>{open && <div className="text-[11px] font-medium text-amber-700">{open.missing}</div>}</div>;
              },
            },
            {
              title: 'Assessment', dataIndex: 'assessment',
              render: (v: string | null, a) => (
                <div className="space-y-0.5 text-[13px]">
                  {v && <div className="whitespace-pre-wrap text-gray-900">{v}</div>}
                  {a.detail && <div className="text-[12px] text-gray-600">{a.area === 'regulatory' ? 'Variation category: ' : ''}{a.detail}</div>}
                  {a.documents.length > 0 && <div className="text-[12px] text-gray-600">Documents: {a.documents.map((d) => d.number).join(', ')}</div>}
                </div>
              ),
            },
            { title: 'Assessor', dataIndex: 'assessor_name', width: 160, render: (v: string | null, a) => (v ? <div><div>{v}</div><div className="text-[11px] text-gray-500">{fmtDate(a.assessed_at)}</div></div> : '') },
            ...(canAssess ? [{
              title: '', key: 'do', width: 90, align: 'right' as const,
              render: (_: unknown, a: ImpactArea) => (
                <Button size="small" type={a.impacted ? 'default' : 'primary'} disabled={busy} aria-label={`${a.impacted ? 'Edit' : 'Assess'} ${a.label}`}
                  onClick={() => { setDocNo(''); setArea({ area: a.area, label: a.label, hint: a.hint, impacted: a.impacted, assessor_id: a.assessor_id, assessor_name: a.assessor_name, assessment: a.assessment ?? '', detail: a.detail ?? '', documents: a.documents }); }}>
                  {a.impacted ? 'Edit' : 'Assess'}
                </Button>
              ),
            }] : []),
          ]}
        />
        <div className="mt-3">
          <ClassificationBox
            data={ch} path="/change/classification" busy={busy} run={run} canOverride={ctx.can_override && ctx.editable.impact}
            pending={`The classification is computed when every area is answered (${ch.areas.filter((a) => !a.impacted).length} to go).`}
          />
        </div>
        {ctx.can_sign && ctx.editable.impact && (
          <div className="mt-3 flex justify-end gap-2 border-t border-gray-100 pt-3">
            {signed
              ? !reviewSigned && <Button disabled={busy} onClick={() => setReopen(true)}>Reopen the assessment</Button>
              : (
                <SignButton
                  label="Sign the impact assessment" busy={busy} missing={ch.unanswered.map((u) => `${u.label}: ${u.missing}`)}
                  description={<>You sign that every area was assessed and the change is classified as <strong>{(ch.class ?? '').toLowerCase()}</strong>. The assessment is then locked; reopening needs a reason.</>}
                  onSign={(s, done) => run({ method: 'post', path: '/change/impact/sign', body: s }, { ok: 'Impact assessment signed', done })}
                />
              )}
          </div>
        )}
      </Section>

      <ActionsSection
        title="Implementation plan" empty="No implementation action is planned. List what must be done before the change takes effect, and what is checked after it."
        actions={ch.actions} kinds={lists.action_kinds.filter((k) => k.value === 'CHANGE_PRE' || k.value === 'CHANGE_POST')} canEdit={ctx.editable.plan} busy={busy} run={run}
      />

      <Section title="Post-implementation review" aside={reviewSigned ? <StatusTag tone={ch.review.effective ? 'good' : 'bad'}>{ch.review.effective ? 'Effective' : 'Not effective'} · signed</StatusTag> : <StatusTag tone="neutral">Not signed</StatusTag>}>
        {canReview ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <FormRow group label="Was the change effective?"><Radio.Group value={toChoice(rev.effective)} onChange={(e) => setRev({ ...rev, effective: e.target.value === 'yes' })} options={yesNo} /></FormRow>
              <FormRow group label="Were there unintended effects?"><Radio.Group value={toChoice(rev.unintended)} onChange={(e) => setRev({ ...rev, unintended: e.target.value === 'yes' })} options={yesNo} /></FormRow>
            </div>
            {rev.unintended && <FormRow label="Unintended effects"><Input.TextArea rows={2} maxLength={4000} value={rev.details} onChange={(e) => setRev({ ...rev, details: e.target.value })} /></FormRow>}
            <FormRow label="Review summary" hint="What was looked at, over what period, and what it showed."><Input.TextArea rows={3} maxLength={4000} value={rev.summary} onChange={(e) => setRev({ ...rev, summary: e.target.value })} /></FormRow>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-3">
              {revDirty && <span className="mr-auto text-[12px] text-amber-700">There are unsaved changes.</span>}
              <Button disabled={!revDirty || busy} onClick={() => run({ method: 'put', path: '/change/review', body: { effective: rev.effective, unintended_effects: rev.unintended, unintended_details: rev.details.trim() || null, summary: rev.summary.trim() || null } }, { ok: 'Review saved' })}>Save</Button>
              {ctx.can_sign && (
                <SignButton
                  label="Sign the review" title="Sign the post-implementation review" busy={busy}
                  missing={[...(revDirty ? ['save your changes'] : []), ...(signed ? [] : ['sign the impact assessment']), ...ch.review.missing]}
                  description="You sign the outcome of the post-implementation review. It cannot be changed afterwards."
                  onSign={(s, done) => run({ method: 'post', path: '/change/review/sign', body: s }, { ok: 'Review signed', done })}
                />
              )}
            </div>
          </div>
        ) : (
          <Fields>
            <Field label="Change effective">{ch.review.effective === null ? null : ch.review.effective ? 'Yes' : 'No'}</Field>
            <Field label="Unintended effects">{ch.review.unintended_effects === null ? null : ch.review.unintended_effects ? 'Yes' : 'No'}</Field>
            <Field label="Signed">{ch.review.signed_at ? `${fmtDateTime(ch.review.signed_at)} · ${ch.review.signed_by_name ?? ''}` : null}</Field>
            {ch.review.unintended_details && <Field label="Unintended effects described" wide>{ch.review.unintended_details}</Field>}
            <Field label="Review summary" wide>{ch.review.summary}</Field>
          </Fields>
        )}
      </Section>

      <Modal open={!!area} title={area ? `Assess: ${area.label}` : ''} okText="Save" destroyOnHidden width={600} onCancel={() => setArea(null)} onOk={saveArea} okButtonProps={{ loading: busy, disabled: !area?.impacted || (area.impacted === 'YES' && area.assessment.trim().length < 10) }}>
        {area && (
          <div className="space-y-3 pt-1">
            <p className="text-sm text-gray-600">{area.hint}</p>
            <FormRow group label="Is this area impacted?">
              <Radio.Group value={area.impacted ?? undefined} onChange={(e) => setArea({ ...area, impacted: e.target.value })} options={[{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }, { value: 'NA', label: 'Not applicable' }]} />
            </FormRow>
            <FormRow group label="Assessor" hint="Left empty, you are recorded as the assessor."><UserSelect value={area.assessor_id} name={area.assessor_name} onChange={(assessor_id) => setArea({ ...area, assessor_id })} /></FormRow>
            <FormRow label={area.impacted === 'YES' ? 'Assessment' : 'Assessment (optional)'} hint={area.impacted === 'YES' ? 'Describe the impact and what must be done (at least 10 characters).' : 'Why there is no impact, if it is not obvious.'}>
              <Input.TextArea rows={3} maxLength={4000} value={area.assessment} onChange={(e) => setArea({ ...area, assessment: e.target.value })} />
            </FormRow>
            {area.area === 'regulatory' && area.impacted === 'YES' && (
              <FormRow label="Variation category" hint="For example: Type IA, Type IB, Type II, CBE-30, prior approval supplement."><Input maxLength={500} value={area.detail} onChange={(e) => setArea({ ...area, detail: e.target.value })} /></FormRow>
            )}
            {area.area === 'documents' && area.impacted === 'YES' && (
              <FormRow group label="Affected documents">
                <RemoteSelect
                  url={`${LOOKUPS}/documents`} value={null} placeholder="Search controlled documents by number or title"
                  label={(d) => [d.number, d.title].filter(Boolean).join(' · ')}
                  onChange={(id, d) => { if (id && d?.number) addDoc({ id, number: d.number, title: d.title ?? null }); }}
                  fallback={<p className="text-[12px] text-gray-500">The document list is not available to you: type the document numbers below.</p>}
                />
                <div className="mt-2 flex gap-2">
                  <Input maxLength={100} value={docNo} placeholder="Or type a document number" aria-label="Document number" onChange={(e) => setDocNo(e.target.value)} onPressEnter={(e) => { e.preventDefault(); if (docNo.trim()) { addDoc({ id: null, number: docNo.trim(), title: null }); setDocNo(''); } }} />
                  <Button disabled={!docNo.trim()} onClick={() => { addDoc({ id: null, number: docNo.trim(), title: null }); setDocNo(''); }}>Add</Button>
                </div>
                {area.documents.length > 0 && (
                  <ul className="mt-2 divide-y divide-gray-100 rounded-md border border-gray-200">
                    {area.documents.map((d) => (
                      <li key={d.number} className="flex items-center gap-2 px-3 py-1.5 text-[12px]">
                        <span className="font-medium text-gray-900">{d.number}</span><span className="min-w-0 flex-1 truncate text-gray-600">{d.title}</span>
                        <Button size="small" type="text" icon={<X size={12} />} aria-label={`Remove ${d.number}`} onClick={() => setArea({ ...area, documents: area.documents.filter((x) => x.number !== d.number) })} />
                      </li>
                    ))}
                  </ul>
                )}
              </FormRow>
            )}
          </div>
        )}
      </Modal>

      <ReasonModal
        open={reopen} title="Reopen the impact assessment" okText="Reopen" busy={busy}
        intro="The areas become editable again and the assessment must be signed again. The earlier signature stays in the history."
        onCancel={() => setReopen(false)}
        onOk={(reason) => run({ method: 'post', path: '/change/impact/reopen', body: { reason } }, { ok: 'Impact assessment reopened', done: () => setReopen(false) })}
      />
    </div>
  );
}
