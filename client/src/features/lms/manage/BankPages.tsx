// The question bank, and the picker that copies its questions into an exam.
import { useState } from 'react';
import { App, Button, Checkbox, Input, InputNumber, Modal, Radio, Select, Table, AutoComplete } from 'antd';
import { Library, Plus, Search, Trash2 } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import PageToolbar from '@/components/layout/PageToolbar';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { PERM, QUESTION_TYPE, STATUS, useManage, type Bank, type BankQuestion } from './api';
import { EmptyState, FormField, FormGrid, Loaded, Tag, useStep } from './parts';

const LEVEL: Record<string, string> = { EASY: 'Easy', MEDIUM: 'Medium', HARD: 'Hard' };
const levels = Object.entries(LEVEL).map(([value, label]) => ({ value, label }));
const isText = (t: string) => t === 'SHORT_TEXT' || t === 'LONG_TEXT';
type Form = Pick<BankQuestion, 'topic' | 'difficulty' | 'type' | 'prompt' | 'points' | 'options'> & { id?: string; explanation: string };
const blank = (topic = ''): Form => ({ topic, difficulty: 'MEDIUM', type: 'SINGLE', prompt: '', points: 1, explanation: '', options: [{ text: '', is_correct: true }, { text: '', is_correct: false }, { text: '', is_correct: false }, { text: '', is_correct: false }] });

export function BankPage() {
  const { modal } = App.useApp();
  const canWrite = useHasPermission(PERM.writeBank);
  const me = useAuthStore((s) => s.user?.id);
  const [f, setFilter] = useState<{ q: string; topic?: string; status?: string; difficulty?: string }>({ q: '' });
  const list = useManage<Bank>('/bank', { ...f, q: f.q.trim() || undefined });
  const [form, setForm] = useState<Form | null>(null);
  const { run, busy } = useStep();
  const set = (p: Partial<Form>) => setForm((x) => (x ? { ...x, ...p } : x));
  const type = (t: string) => set({ type: t, options: isText(t) ? [] : t === 'TRUE_FALSE' ? [{ text: 'True', is_correct: true }, { text: 'False', is_correct: false }] : form!.type === 'TRUE_FALSE' || isText(form!.type) ? blank().options : t === 'SINGLE' ? form!.options.map((o, i) => ({ ...o, is_correct: i === Math.max(0, form!.options.findIndex((x) => x.is_correct)) })) : form!.options });
  const option = (i: number, p: Partial<Form['options'][number]>) => set({ options: form!.options.map((o, n) => (n === i ? { ...o, ...p } : p.is_correct && form!.type !== 'MULTI' ? { ...o, is_correct: false } : o)) });
  const save = async () => { const { id, ...b } = form!; if (await run({ method: id ? 'put' : 'post', path: id ? `/bank/${id}` : '/bank', body: { ...b, options: b.options.filter((o) => o.text.trim()) } }, 'Saved. A second person approves it.')) setForm(null); };
  const add = canWrite && <Button type="primary" icon={<Plus size={14} />} onClick={() => setForm(blank(f.topic))}>Add question</Button>;
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={Library} title="Question bank">
        <Input allowClear prefix={<Search size={14} className="text-gray-400" />} placeholder="Search questions" value={f.q} onChange={(e) => setFilter({ ...f, q: e.target.value })} style={{ width: 200 }} />
        <Select allowClear showSearch placeholder="All topics" style={{ width: 170 }} value={f.topic} onChange={(v) => setFilter({ ...f, topic: v })} options={(list.data?.topics ?? []).map((t) => ({ value: t.topic, label: `${t.topic} (${t.count})` }))} />
        <Select allowClear placeholder="All statuses" style={{ width: 130 }} value={f.status} onChange={(v) => setFilter({ ...f, status: v })} options={['DRAFT', 'APPROVED', 'RETIRED'].map((s) => ({ value: s, label: STATUS[s].label }))} />
        {add}
      </PageToolbar>
      <Loaded q={list} what="the question bank">{(d) => (d.data.length === 0 && !d.topics.length ? <EmptyState title="The question bank is empty" text="Write a question once, have it approved, and use it in any exam." action={add} /> : (
        <Table<BankQuestion> rowKey="id" size="small" scroll={{ x: 740 }} dataSource={d.data} className="rounded-lg border border-gray-200 bg-white" pagination={{ pageSize: 25, hideOnSinglePage: true, showSizeChanger: false }}
          expandable={{ rowExpandable: (b) => b.options.length > 0 || !!b.explanation, expandedRowRender: (b) => <div className="text-[13px]"><ul className="space-y-1">{b.options.map((o, i) => <li key={i} className={o.is_correct ? 'font-medium text-emerald-700' : 'text-gray-700'}>{o.text}{o.is_correct ? ' (correct)' : ''}</li>)}</ul>{b.explanation && <p className="mt-2 text-gray-600">{b.explanation}</p>}</div> }}
          columns={[
            { title: 'Question', key: 'q', render: (_, b) => <div><span className="text-gray-900">{b.prompt}</span><div className="text-[11px] text-gray-500">{b.question_no} · {QUESTION_TYPE[b.type]} · {b.points} {b.points === 1 ? 'point' : 'points'}</div></div> }, { title: 'Topic', dataIndex: 'topic', width: 100 }, { title: 'Level', key: 'l', width: 72, render: (_, b) => LEVEL[b.difficulty] }, { title: 'Used in', key: 'u', width: 72, render: (_, b) => <span className="tabular-nums">{b.times_used}</span> },
            { title: 'Status', key: 's', width: 96, render: (_, b) => <span title={b.approved_by_name ? `Approved by ${b.approved_by_name}` : `Written by ${b.created_by_name ?? '—'}`}><Tag status={b.status} /></span> },
            { title: '', key: 'a', width: 150, render: (_, b) => (canWrite && b.status !== 'RETIRED' ? <div className="flex justify-end gap-1">{b.status === 'DRAFT' && b.created_by_id !== me && <Button size="small" type="primary" loading={busy} onClick={() => run({ path: `/bank/${b.id}/approve` }, 'Question approved')}>Approve</Button>}<Button size="small" onClick={() => setForm({ id: b.id, topic: b.topic, difficulty: b.difficulty, type: b.type, prompt: b.prompt, points: b.points, explanation: b.explanation ?? '', options: b.options })}>Edit</Button><Button size="small" type="text" danger onClick={() => modal.confirm({ title: 'Retire this question?', content: 'Exams that already use it keep their copy.', okText: 'Retire', onOk: () => run({ path: `/bank/${b.id}/retire` }, 'Question retired') })}>Retire</Button></div> : null) },
          ]} />
      ))}</Loaded>
      <Modal open={!!form} width={780} title={form?.id ? 'Edit question' : 'Add question'} okText="Save" okButtonProps={{ disabled: !form || form.topic.trim().length < 2 || form.prompt.trim().length < 5, loading: busy }} onCancel={() => setForm(null)} onOk={save} destroyOnHidden>
        {form && <div className="space-y-4 pt-2">
          <FormGrid>
            <FormField label="Topic" required><AutoComplete className="w-full" value={form.topic} onChange={(v) => set({ topic: v })} options={(list.data?.topics ?? []).map((t) => ({ value: t.topic }))} filterOption={(i, o) => (o?.value ?? '').toLowerCase().includes(i.toLowerCase())} placeholder="e.g. Data integrity" /></FormField>
            <FormField label="Kind"><Select className="w-full" value={form.type} onChange={type} options={Object.entries(QUESTION_TYPE).map(([value, label]) => ({ value, label }))} /></FormField>
            <div className="grid grid-cols-2 gap-3"><FormField label="Level"><Select className="w-full" value={form.difficulty} onChange={(v) => set({ difficulty: v })} options={levels} /></FormField><FormField label="Points"><InputNumber min={1} max={100} precision={0} className="!w-full" value={form.points} onChange={(v) => set({ points: v ?? 1 })} /></FormField></div>
            <FormField label="Question" required wide><Input.TextArea rows={2} maxLength={4000} value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} /></FormField>
          </FormGrid>
          {!isText(form.type) && <fieldset><legend className="mb-1.5 text-xs font-medium text-gray-700">Options. Mark {form.type === 'MULTI' ? 'every correct one' : 'the correct one'}.</legend><div className="space-y-2">{form.options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">{form.type === 'MULTI' ? <Checkbox aria-label={`Option ${i + 1} is correct`} checked={o.is_correct} onChange={(e) => option(i, { is_correct: e.target.checked })} /> : <Radio aria-label={`Option ${i + 1} is correct`} checked={o.is_correct} onChange={() => option(i, { is_correct: true })} />}<Input aria-label={`Option ${i + 1}`} disabled={form.type === 'TRUE_FALSE'} maxLength={1000} value={o.text} onChange={(e) => option(i, { text: e.target.value })} />{form.type !== 'TRUE_FALSE' && form.options.length > 2 && <Button type="text" aria-label={`Remove option ${i + 1}`} icon={<Trash2 size={14} />} onClick={() => set({ options: form.options.filter((_, n) => n !== i) })} />}</div>
          ))}</div>{form.type !== 'TRUE_FALSE' && form.options.length < 10 && <Button size="small" type="dashed" className="mt-2" icon={<Plus size={13} />} onClick={() => set({ options: [...form.options, { text: '', is_correct: false }] })}>Add option</Button>}</fieldset>}
          <FormField label="Explanation" hint="Shown to the learner after grading."><Input.TextArea rows={2} maxLength={2000} value={form.explanation} onChange={(e) => set({ explanation: e.target.value })} /></FormField>
        </div>}
      </Modal>
    </PageContainer>
  );
}

/** Button on the exam builder: choose approved questions and copy them in. */
export function BankImportButton({ assessmentId }: { assessmentId: string }) {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState<string | undefined>();
  const [picked, setPicked] = useState<string[]>([]);
  const list = useManage<Bank>(open ? '/bank' : null, { status: 'APPROVED', topic });
  const { run, busy } = useStep();
  return (
    <>
      <Button size="small" icon={<Library size={13} />} onClick={() => setOpen(true)}>From question bank</Button>
      <Modal open={open} width={820} title="Add questions from the bank" okText={`Add ${picked.length || ''}`} okButtonProps={{ disabled: !picked.length, loading: busy }} onCancel={() => setOpen(false)} onOk={async () => { if (await run({ path: '/bank/import', body: { assessment_id: assessmentId, question_ids: picked } }, (r) => `${r.added} added${r.skipped ? `, ${r.skipped} already in the exam` : ''}`)) { setPicked([]); setOpen(false); } }}>
        <div className="space-y-3 pt-1">
          <Select allowClear showSearch placeholder="All topics" className="w-64" value={topic} onChange={setTopic} options={(list.data?.topics ?? []).map((t) => ({ value: t.topic, label: t.topic }))} />
          <Loaded q={list} what="the question bank">{(d) => <Table<BankQuestion> rowKey="id" size="small" dataSource={d.data} pagination={{ pageSize: 8, hideOnSinglePage: true, showSizeChanger: false }} locale={{ emptyText: 'No approved questions. Add and approve them under Configuration, Question Bank.' }} rowSelection={{ selectedRowKeys: picked, onChange: (k) => setPicked(k as string[]), preserveSelectedRowKeys: true }} columns={[{ title: 'Question', key: 'q', render: (_, b) => <div>{b.prompt}<div className="text-[11px] text-gray-500">{QUESTION_TYPE[b.type]} · {b.points} points</div></div> }, { title: 'Topic', dataIndex: 'topic', width: 100 }, { title: 'Level', key: 'l', width: 72, render: (_, b) => LEVEL[b.difficulty] }]} />}</Loaded>
        </div>
      </Modal>
    </>
  );
}
