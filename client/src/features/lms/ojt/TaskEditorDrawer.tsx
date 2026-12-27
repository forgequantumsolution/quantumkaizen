// Task (skill) editor: what the task is, what must be done before training,
// how many performances qualify a person, who may train, how long the
// qualification lasts, and the step checklist with its critical steps.
// Used for a new task and for a draft version.
import { useEffect, useState } from 'react';
import { Button, Checkbox, Drawer, Input, InputNumber, Select, Switch } from 'antd';
import toast from 'react-hot-toast';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { apiError } from '@/components/record/recordApi';
import { F } from '@/features/lims/resources/shared';
import { useOjtAction, type TaskDetail } from './api';
import { MultiPick, SinglePick } from './parts';

interface Form {
  code: string; title: string; description: string; department_id: string | null; area: string; gxp_critical: boolean;
  prerequisite_course_ids: string[]; prerequisite_document_ids: string[]; required_observations: number; required_demonstrations: number;
  trainer_role_ids: string[]; trainer_user_ids: string[]; validity_months: number; requal_rule: 'FULL' | 'REDUCED'; requal_observations: number; requal_demonstrations: number;
  change_summary: string; steps: { key: string; text: string; critical: boolean }[];
}
let seq = 0;
const key = () => `s${(seq += 1)}`;
const blank = (): Form => ({
  code: '', title: '', description: '', department_id: null, area: '', gxp_critical: true, prerequisite_course_ids: [], prerequisite_document_ids: [],
  required_observations: 3, required_demonstrations: 1, trainer_role_ids: [], trainer_user_ids: [], validity_months: 24, requal_rule: 'FULL', requal_observations: 1, requal_demonstrations: 1,
  change_summary: '', steps: [{ key: key(), text: '', critical: false }],
});
const from = (t: TaskDetail): Form => ({
  code: t.code, title: t.title, description: t.description ?? '', department_id: t.department_id, area: t.area ?? '', gxp_critical: t.gxp_critical,
  prerequisite_course_ids: t.prerequisite_course_ids, prerequisite_document_ids: t.prerequisite_document_ids, required_observations: t.required_observations, required_demonstrations: t.required_demonstrations,
  trainer_role_ids: t.trainer_role_ids, trainer_user_ids: t.trainer_user_ids, validity_months: t.validity_months, requal_rule: t.requal_rule, requal_observations: t.requal_observations, requal_demonstrations: t.requal_demonstrations,
  change_summary: t.change_summary ?? '', steps: t.steps.map((s) => ({ key: key(), text: s.text, critical: s.critical })),
});

export default function TaskEditorDrawer({ open, task, onClose, onSaved }: { open: boolean; /** The draft being edited; none for a new task. */ task: TaskDetail | null; onClose: () => void; onSaved: (t: TaskDetail) => void }) {
  const [f, setF] = useState<Form>(blank);
  const save = useOjtAction<TaskDetail>();
  useEffect(() => { if (open) setF(task ? from(task) : blank()); }, [open, task]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const setStep = (i: number, patch: Partial<Form['steps'][number]>) => set('steps', f.steps.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const moveStep = (i: number, by: number) => { const next = [...f.steps]; const [s] = next.splice(i, 1); next.splice(i + by, 0, s!); set('steps', next); };

  const steps = f.steps.filter((s) => s.text.trim().length > 0);
  const problems: string[] = [];
  if (f.title.trim().length < 3) problems.push('Give the task a title.');
  if (!steps.length) problems.push('Add at least one step to the checklist.');
  if (steps.some((s) => s.text.trim().length < 3)) problems.push('Describe each step in at least 3 characters.');
  if (f.requal_rule === 'REDUCED' && (f.requal_observations > f.required_observations || f.requal_demonstrations > f.required_demonstrations || f.requal_observations + f.requal_demonstrations === 0)) {
    problems.push('The reduced programme must ask for at least one performance and no more than the full programme.');
  }

  const submit = () => {
    const { code, steps: _steps, ...rest } = f;
    const body = { ...rest, title: f.title.trim(), steps: steps.map((s) => ({ text: s.text.trim(), critical: s.critical })), ...(task ? {} : { code: code.trim() || null }) };
    save.mutate(
      task ? { method: 'put', path: `/tasks/${task.id}`, body } : { method: 'post', path: '/tasks', body },
      { onSuccess: (t) => { toast.success(task ? 'Draft saved' : 'Task created as a draft'); onSaved(t); }, onError: (e) => toast.error(apiError(e, 'The task could not be saved.')) },
    );
  };

  return (
    <Drawer
      open={open} onClose={onClose} width={720} destroyOnHidden title={task ? `Edit draft: ${task.code} version ${task.version}` : 'New task'}
      extra={<div className="flex items-center gap-2"><Button onClick={onClose}>Cancel</Button><Button type="primary" loading={save.isPending} disabled={problems.length > 0} onClick={submit}>Save draft</Button></div>}
    >
      <div className="space-y-5">
        <section className="space-y-3">
          <h3 className="text-[13px] font-semibold text-gray-900">The task</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2"><F label="Title *"><Input value={f.title} maxLength={200} onChange={(e) => set('title', e.target.value)} placeholder="For example: Line clearance before packing" /></F></div>
            <F label="Code" hint={task ? 'The code stays the same across versions.' : 'Leave empty to number it automatically.'}><Input value={f.code} maxLength={40} disabled={!!task} onChange={(e) => set('code', e.target.value)} placeholder="Automatic" /></F>
            <F label="Department"><SinglePick kind="departments" value={f.department_id} onChange={(v) => set('department_id', v)} placeholder="Choose a department" /></F>
            <F label="Area"><Input value={f.area} maxLength={120} onChange={(e) => set('area', e.target.value)} placeholder="For example: Packing hall" /></F>
            <F label="GxP critical" hint="A person must be qualified before working alone."><Switch checked={f.gxp_critical} onChange={(v) => set('gxp_critical', v)} aria-label="GxP critical" /></F>
          </div>
          <F label="Description"><Input.TextArea rows={2} maxLength={4000} value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="What the task covers and where it applies" /></F>
        </section>

        <section className="space-y-3">
          <h3 className="text-[13px] font-semibold text-gray-900">Before training starts</h3>
          <F label="Courses to complete"><MultiPick kind="courses" value={f.prerequisite_course_ids} onChange={(v) => set('prerequisite_course_ids', v)} placeholder="Choose published courses" known={task?.prerequisite_courses} /></F>
          <F label="Documents to read and acknowledge" hint="Checked against read receipts while document control is in use."><MultiPick kind="documents" value={f.prerequisite_document_ids} onChange={(v) => set('prerequisite_document_ids', v)} placeholder="Choose effective documents" known={task?.prerequisite_documents} /></F>
        </section>

        <section className="space-y-3">
          <h3 className="text-[13px] font-semibold text-gray-900">To qualify</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <F label="Supervised observations *"><InputNumber className="w-full" min={1} max={50} precision={0} value={f.required_observations} onChange={(v) => set('required_observations', v ?? 1)} /></F>
            <F label="Independent demonstrations"><InputNumber className="w-full" min={0} max={20} precision={0} value={f.required_demonstrations} onChange={(v) => set('required_demonstrations', v ?? 0)} /></F>
            <F label="Valid for (months)" hint="0 means no expiry."><InputNumber className="w-full" min={0} max={120} precision={0} value={f.validity_months} onChange={(v) => set('validity_months', v ?? 0)} /></F>
            <F label="Requalification"><Select className="w-full" value={f.requal_rule} onChange={(v) => set('requal_rule', v)} options={[{ value: 'FULL', label: 'Full programme' }, { value: 'REDUCED', label: 'Reduced programme' }]} /></F>
          </div>
          {f.requal_rule === 'REDUCED' && (
            <div className="grid grid-cols-2 gap-3 rounded border border-gray-200 bg-gray-50 p-3 sm:grid-cols-4">
              <F label="Observations to requalify"><InputNumber className="w-full" min={0} max={f.required_observations} precision={0} value={f.requal_observations} onChange={(v) => set('requal_observations', v ?? 0)} /></F>
              <F label="Demonstrations to requalify"><InputNumber className="w-full" min={0} max={f.required_demonstrations} precision={0} value={f.requal_demonstrations} onChange={(v) => set('requal_demonstrations', v ?? 0)} /></F>
              <p className="col-span-2 self-end text-[12px] text-gray-600">Used after an expiry or a renewal. After a disqualification the full programme always applies.</p>
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h3 className="text-[13px] font-semibold text-gray-900">Who may train</h3>
          <p className="text-[12px] text-gray-600">A person currently qualified for this task may always sign an observation. Add roles or named trainers who may do so without holding the qualification. No one signs their own observation.</p>
          <F label="Roles"><MultiPick kind="roles" value={f.trainer_role_ids} onChange={(v) => set('trainer_role_ids', v)} placeholder="Choose roles" known={task?.trainer_roles.map((r) => ({ id: r.id, label: r.name }))} /></F>
          <F label="Named trainers"><MultiPick kind="users" value={f.trainer_user_ids} onChange={(v) => set('trainer_user_ids', v)} placeholder="Choose people" known={task?.trainer_users.map((u) => ({ id: u.id, label: u.name }))} /></F>
        </section>

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-gray-900">Step checklist *</h3>
          <p className="text-[12px] text-gray-600">The trainer marks each step as done correctly or not. A critical step not done correctly fails the observation.</p>
          <ol className="space-y-2">
            {f.steps.map((s, i) => (
              <li key={s.key} className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-right text-[12px] tabular-nums text-gray-500">{i + 1}.</span>
                <Input value={s.text} maxLength={500} onChange={(e) => setStep(i, { text: e.target.value })} placeholder="What the person must do" aria-label={`Step ${i + 1}`} />
                <Checkbox className="shrink-0" checked={s.critical} onChange={(e) => setStep(i, { critical: e.target.checked })}>Critical</Checkbox>
                <Button size="small" type="text" aria-label={`Move step ${i + 1} up`} disabled={i === 0} icon={<ArrowUp size={13} />} onClick={() => moveStep(i, -1)} />
                <Button size="small" type="text" aria-label={`Move step ${i + 1} down`} disabled={i === f.steps.length - 1} icon={<ArrowDown size={13} />} onClick={() => moveStep(i, 1)} />
                <Button size="small" type="text" danger aria-label={`Remove step ${i + 1}`} disabled={f.steps.length === 1} icon={<Trash2 size={13} />} onClick={() => set('steps', f.steps.filter((_, n) => n !== i))} />
              </li>
            ))}
          </ol>
          <Button size="small" icon={<Plus size={13} />} onClick={() => set('steps', [...f.steps, { key: key(), text: '', critical: false }])} disabled={f.steps.length >= 100}>Add a step</Button>
        </section>

        {task && task.version > 1 && <F label="What changed in this version"><Input.TextArea rows={2} maxLength={1000} value={f.change_summary} onChange={(e) => set('change_summary', e.target.value)} /></F>}

        {problems.length > 0 && <ul className="list-disc rounded border border-amber-200 bg-amber-50 py-2 pl-7 pr-3 text-[12px] text-amber-900">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      </div>
    </Drawer>
  );
}
