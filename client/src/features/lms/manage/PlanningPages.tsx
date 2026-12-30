// Planning: training requests, the annual plan, effectiveness checks and the follow-up rules of each course.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, Checkbox, DatePicker, Input, InputNumber, Modal, Radio, Select, Switch, Table } from 'antd';
import { CalendarRange, ClipboardCheck, MessageSquarePlus, Plus, Settings2, ShieldCheck } from 'lucide-react';
import type { Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import PageToolbar from '@/components/layout/PageToolbar';
import { DueDate, RemoteSelect, Section, fmtDate } from '@/components/record/RecordParts';
import { useSignDialog } from '@/components/shared/useSignDialog';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { usePageFilter } from '@/store/usePageFilter';
import { COURSE_TYPE, MONTHS, NEED_SOURCE, PERM, STATUS, useAct, useManage, type Check, type CourseRule, type Need, type PlanDetail, type PlanItem, type PlanRow } from './api';
import { EmptyState, FormField, FormGrid, Loaded, MasterPick, Meter, PeoplePick, PersonCell, ReasonDialog, RecordPage, Tag, useStep } from './parts';

// ── Requests ──
export function NeedsPage() {
  const nav = useNavigate();
  const canDecide = useHasPermission(PERM.assign);
  const me = useAuthStore((s) => s.user?.id);
  const [status, setStatus] = usePageFilter<string | undefined>('lms.needs', 'status', undefined);
  const list = useManage<{ data: Need[] }>('/needs', { status });
  const [decide, setDecide] = useState<{ need: Need; approve: boolean } | null>(null);
  const { run, busy } = useStep();
  const add = <Button type="primary" icon={<Plus size={14} />} onClick={() => nav('/lms/planning/requests/new')}>Request training</Button>;
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={MessageSquarePlus} title="Training requests"><Select allowClear placeholder="All statuses" style={{ width: 190 }} value={status} onChange={setStatus} options={['REQUESTED', 'APPROVED', 'REJECTED', 'CLOSED'].map((s) => ({ value: s, label: STATUS[s].label }))} />{add}</PageToolbar>
      <Loaded q={list} what="training requests">{(d) => (d.data.length === 0 && !status ? (
        <EmptyState title="No training requests" text="Ask for training after a deviation, CAPA or change, for a skill gap, or for new equipment. Approval assigns the course to the people named." action={add} />
      ) : (
        <Table<Need> rowKey="id" size="small" scroll={{ x: 1060 }} dataSource={d.data} className="rounded-lg border border-gray-200 bg-white" pagination={{ pageSize: 25, hideOnSinglePage: true, showSizeChanger: false }} columns={[
          { title: 'Request', key: 't', render: (_, n) => <div><span className="font-medium text-gray-900">{n.title}</span><div className="text-[12px] text-gray-600">{n.reason}</div><div className="text-[11px] text-gray-500">{n.need_no} · {n.requested_by_name} · {fmtDate(n.created_at)}</div></div> },
          { title: 'Why', key: 'w', width: 150, render: (_, n) => (n.source === 'QUALITY_RECORD' && n.source_number ? <div>{n.source_id ? <Link to={`/tickets/${n.source_id}`} className="text-blue-600 hover:underline">{n.source_number}</Link> : n.source_number}<div className="text-[11px] text-gray-500">{n.source_type ?? 'Quality record'}</div></div> : NEED_SOURCE[n.source]) },
          { title: 'Course and people', key: 'c', width: 220, render: (_, n) => <div>{n.course?.title ?? <span className="text-gray-500">No course chosen</span>}<div className="text-[11px] text-gray-500" title={n.people.join(', ')}>{n.people.length ? `${n.people.slice(0, 2).join(', ')}${n.people.length > 2 ? ` and ${n.people.length - 2} more` : ''}` : 'No people named'}</div></div> },
          { title: 'Priority', key: 'p', width: 90, render: (_, n) => <Tag status={n.priority} /> },
          { title: 'Needed by', key: 'd', width: 130, render: (_, n) => <DueDate date={n.needed_by} done={n.status !== 'REQUESTED'} /> },
          { title: 'Status', key: 's', width: 160, render: (_, n) => <div title={n.decision_reason ?? undefined}><Tag status={n.status} />{n.decided_by_name && <div className="text-[11px] text-gray-500">{n.decided_by_name}, {fmtDate(n.decided_at)}</div>}</div> },
          { title: '', key: 'a', width: 160, render: (_, n) => (canDecide && n.status === 'REQUESTED' && n.requested_by_id !== me ? <div className="flex justify-end gap-1"><Button size="small" type="primary" onClick={() => setDecide({ need: n, approve: true })}>Approve</Button><Button size="small" onClick={() => setDecide({ need: n, approve: false })}>Reject</Button></div> : canDecide && n.status === 'APPROVED' ? <div className="text-right"><Button size="small" loading={busy} onClick={() => run({ path: `/needs/${n.id}/close` }, 'Request closed')}>Close</Button></div> : null) },
        ]} />
      ))}</Loaded>
      <ReasonDialog open={!!decide} danger={!decide?.approve} busy={busy} okText={decide?.approve ? 'Approve' : 'Reject'} title={`${decide?.approve ? 'Approve' : 'Reject'}: ${decide?.need.title ?? ''}`} onCancel={() => setDecide(null)}
        intro={decide?.approve ? (decide.need.course && decide.need.people.length ? `“${decide.need.course.title}” is assigned to ${decide.need.people.length} ${decide.need.people.length === 1 ? 'person' : 'people'} at once.` : 'No course or people are named, so nothing is assigned yet. Add it to the annual plan or assign it yourself.') : undefined}
        onOk={async ({ reason }) => { if (await run({ path: `/needs/${decide!.need.id}/decide`, body: { approve: decide!.approve, reason } }, (r) => (decide!.approve ? `Approved${r.assigned ? `, assigned to ${r.assigned}` : ''}` : 'Rejected'))) setDecide(null); }} />
    </PageContainer>
  );
}

export function NeedFormPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const ticket = params.get('ticket');
  const [f, setF] = useState({ title: '', reason: '', source: ticket ? 'QUALITY_RECORD' : 'REQUEST', source_id: ticket, course_id: null as string | null, user_ids: [] as string[], priority: 'MEDIUM' });
  const [by, setBy] = useState<Dayjs | null>(null);
  const [tried, setTried] = useState(false);
  const { run, busy } = useStep();
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const bad = { title: f.title.trim().length < 3, reason: f.reason.trim().length < 10, record: f.source === 'QUALITY_RECORD' && !f.source_id };
  const save = async () => { setTried(true); if (bad.title || bad.reason || bad.record) return; if (await run({ path: '/needs', body: { ...f, needed_by: by?.endOf('day').toISOString() ?? null } }, (r) => `Request ${r.need_no} sent`)) nav('/lms/planning/requests'); };
  return (
    <RecordPage back="Requests" backTo="/lms/planning/requests" title="Request training" sub="A training coordinator approves or rejects it." actions={<><Button onClick={() => nav('/lms/planning/requests')}>Cancel</Button><Button type="primary" loading={busy} onClick={save}>Send request</Button></>}>
      <Section title="What is needed"><FormGrid>
        <FormField label="Training" required error={tried && bad.title ? 'Say what training is needed' : undefined}><Input maxLength={300} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Line clearance on Blister Line 2" /></FormField>
        <FormField label="Why" required><Select className="w-full" value={f.source} onChange={(v) => set({ source: v, source_id: null })} options={Object.entries(NEED_SOURCE).map(([value, label]) => ({ value, label }))} /></FormField>
        {f.source === 'QUALITY_RECORD' && <FormField label="Quality record" required error={tried && bad.record ? 'Choose the record' : undefined}><RemoteSelect url="/lms/manage/lookups/tickets" value={f.source_id} onChange={(v) => set({ source_id: v })} placeholder="Search by number or title" initialLabel={ticket ? 'The record you came from' : undefined} label={(o) => `${o.number} · ${o.title}`} /></FormField>}
        <FormField label="Reason" required wide error={tried && bad.reason ? 'Give a reason of at least 10 characters' : undefined}><Input.TextArea rows={3} maxLength={1000} value={f.reason} onChange={(e) => set({ reason: e.target.value })} /></FormField>
      </FormGrid></Section>
      <Section title="Who and by when"><FormGrid>
        <FormField label="People" wide><PeoplePick value={f.user_ids} onChange={(v) => set({ user_ids: v })} /></FormField>
        <FormField label="Course, if one exists"><MasterPick kind="courses" value={f.course_id} onChange={(v) => set({ course_id: v })} placeholder="Choose a course" /></FormField>
        <FormField label="Needed by"><DatePicker className="w-full" format="DD MMM YYYY" value={by} onChange={setBy} /></FormField>
        <FormField label="Priority"><Select className="w-full" value={f.priority} onChange={(v) => set({ priority: v })} options={['LOW', 'MEDIUM', 'HIGH'].map((p) => ({ value: p, label: STATUS[p].label }))} /></FormField>
      </FormGrid></Section>
    </RecordPage>
  );
}

// ── Annual plan ──
export function PlansPage() {
  const nav = useNavigate();
  const canSetUp = useHasPermission(PERM.setUp);
  const list = useManage<{ data: PlanRow[] }>('/plans');
  const [form, setForm] = useState<{ year: number; title: string; department_id: string | null } | null>(null);
  const { run, busy } = useStep();
  const next = new Date().getMonth() >= 9 ? new Date().getFullYear() + 1 : new Date().getFullYear();
  const add = canSetUp && <Button type="primary" icon={<Plus size={14} />} onClick={() => setForm({ year: next, title: `Annual training plan ${next}`, department_id: null })}>New plan</Button>;
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={CalendarRange} title="Annual training plans">{add}</PageToolbar>
      <Loaded q={list} what="annual plans">{(d) => (d.data.length === 0 ? <EmptyState title="No annual plan yet" text="List the topics for the year by month and have the plan approved. Sessions scheduled from the plan mark their topic as done." action={add} /> : (
        <Table<PlanRow> rowKey="id" size="small" scroll={{ x: 700 }} dataSource={d.data} className="rounded-lg border border-gray-200 bg-white" pagination={false} columns={[
          { title: 'Year', key: 'y', width: 80, render: (_, p) => <span className="tabular-nums">{p.year}</span> }, { title: 'Plan', key: 't', render: (_, p) => <div><Link to={`/lms/planning/plans/${p.id}`} className="font-medium text-gray-900 hover:text-blue-700 hover:underline">{p.title}</Link><div className="text-[11px] text-gray-500">{p.plan_no}{p.department_name ? ` · ${p.department_name}` : ''}</div></div> },
          { title: 'Topics done', key: 'd', width: 170, render: (_, p) => <Meter done={p.done} total={p.total} /> }, { title: 'Late', key: 'l', width: 80, render: (_, p) => <span className={`tabular-nums ${p.late ? 'font-semibold text-red-700' : 'text-gray-500'}`}>{p.late}</span> }, { title: 'Status', key: 's', width: 120, render: (_, p) => <Tag status={p.status} /> },
        ]} />
      ))}</Loaded>
      <Modal open={!!form} title="New annual plan" okText="Create" okButtonProps={{ disabled: !form || form.title.trim().length < 3, loading: busy }} onCancel={() => setForm(null)} onOk={async () => { const r = await run({ path: '/plans', body: form }, 'Plan created'); if (r) nav(`/lms/planning/plans/${r.id}`); }}>
        {form && <div className="space-y-4 pt-1"><FormField label="Year" required><InputNumber min={2020} max={2100} precision={0} className="!w-full" value={form.year} onChange={(v) => setForm({ ...form, year: v ?? next })} /></FormField><FormField label="Title" required><Input maxLength={300} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></FormField><FormField label="Department"><MasterPick kind="departments" value={form.department_id} onChange={(v) => setForm({ ...form, department_id: v })} placeholder="Whole site" /></FormField></div>}
      </Modal>
    </PageContainer>
  );
}

export function PlanPage() {
  const { id = '' } = useParams();
  const q = useManage<PlanDetail>(`/plans/${id}`);
  return <Loaded q={q} what="the plan">{(p) => <PlanView p={p} />}</Loaded>;
}
function PlanView({ p }: { p: PlanDetail }) {
  const nav = useNavigate();
  const canSetUp = useHasPermission(PERM.setUp);
  const canRun = useHasPermission(PERM.runSessions);
  const me = useAuthStore((s) => s.user?.id);
  const [add, setAdd] = useState<{ topic: string; course_id: string | null; audience: string; month: number } | null>(null);
  const [edit, setEdit] = useState<{ item: PlanItem; month: number; status: string; remarks: string } | null>(null);
  const sign = useSignDialog();
  const act = useAct();
  const { run, busy } = useStep();
  const live = p.items.filter((i) => i.status !== 'DROPPED');
  const needsWhy = !!edit && p.status === 'APPROVED' && (edit.month !== edit.item.month || edit.status === 'DROPPED');
  return (
    <RecordPage back="Annual plans" backTo="/lms/planning/plans" title={p.title} sub={[p.plan_no, p.department_name, p.approved_by_name ? `approved by ${p.approved_by_name} on ${fmtDate(p.approved_at)}` : `prepared by ${p.created_by_name ?? '—'}`].filter(Boolean).join(' · ')} tags={<Tag status={p.status} />}
      actions={<>
        {canSetUp && p.status !== 'CLOSED' && <Button icon={<Plus size={14} />} onClick={() => setAdd({ topic: '', course_id: null, audience: '', month: new Date().getMonth() + 1 })}>Add topic</Button>}
        {canSetUp && p.status === 'DRAFT' && <Button type="primary" icon={<ShieldCheck size={14} />} disabled={!p.items.length || p.created_by_id === me} title={p.created_by_id === me ? 'A second person approves the plan' : p.items.length ? undefined : 'Add a topic first'} onClick={() => sign.ask({ title: 'Approve this plan', confirmLabel: 'Sign and approve', success: 'Plan approved', run: (v) => act.mutateAsync({ path: `/plans/${p.id}/approve`, body: v }) })}>Approve</Button>}
        {canSetUp && p.status === 'APPROVED' && <Button loading={busy} onClick={() => run({ path: `/plans/${p.id}/close` }, 'Plan closed')}>Close plan</Button>}
      </>}>
      {p.items.length === 0 ? <EmptyState title="No topics yet" text="Add the topics for the year, each with its month and who should attend." action={canSetUp && <Button type="primary" onClick={() => setAdd({ topic: '', course_id: null, audience: '', month: 1 })}>Add topic</Button>} /> : <>
        <div className="flex items-center gap-4 text-sm text-gray-700"><Meter done={live.filter((i) => i.status === 'DONE').length} total={live.length} />{p.items.some((i) => i.late) && <span className="text-red-700">{p.items.filter((i) => i.late).length} late</span>}</div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {MONTHS.map((m, n) => {
            const items = p.items.filter((i) => i.month === n + 1);
            return (
              <section key={m} className="rounded-lg border border-gray-200 bg-white">
                <h2 className="flex justify-between border-b border-gray-200 bg-gray-50/70 px-4 py-2 text-[13px] font-semibold text-gray-900">{m}<span className="font-normal text-gray-500">{items.length || ''}</span></h2>
                {items.length === 0 ? <p className="px-4 py-3 text-[13px] text-gray-400">Nothing planned</p> : <ul className="divide-y divide-gray-100">{items.map((i) => (
                  <li key={i.id} className="space-y-1.5 px-4 py-3">
                    <div className="flex items-start justify-between gap-2"><span className={`text-[13px] font-medium ${i.status === 'DROPPED' ? 'text-gray-500 line-through' : 'text-gray-900'}`}>{i.topic}</span><Tag status={i.late ? 'OVERDUE' : i.status} label={i.late ? 'Late' : undefined} /></div>
                    <p className="text-[12px] text-gray-500">{[i.audience, i.course?.code, i.remarks].filter(Boolean).join(' · ')}</p>
                    <div className="flex flex-wrap items-center gap-2 print:hidden">
                      {i.session ? <Link to={`/lms/classroom/sessions/${i.session.id}`} className="text-[12px] text-blue-600 hover:underline">{i.session.session_no}, {fmtDate(i.session.starts_at)}</Link> : canRun && p.status === 'APPROVED' && i.status === 'PLANNED' && <Button size="small" onClick={() => nav(`/lms/classroom/sessions/new?plan_item=${i.id}&title=${encodeURIComponent(i.topic)}${i.course && ['CLASSROOM', 'BLENDED'].includes(i.course.type ?? 'CLASSROOM') ? `&course=${i.course.id}` : ''}`)}>Schedule session</Button>}
                      {canSetUp && p.status !== 'CLOSED' && <Button size="small" type="text" onClick={() => setEdit({ item: i, month: i.month, status: i.status, remarks: '' })}>Change</Button>}
                    </div>
                  </li>
                ))}</ul>}
              </section>
            );
          })}
        </div>
      </>}
      <Modal open={!!add} title="Add topic" okText="Add" okButtonProps={{ disabled: !add || add.topic.trim().length < 3, loading: busy }} onCancel={() => setAdd(null)} onOk={async () => { if (await run({ path: `/plans/${p.id}/items`, body: add }, 'Topic added')) setAdd(null); }}>
        {add && <div className="space-y-4 pt-1"><FormField label="Topic" required><Input maxLength={300} value={add.topic} onChange={(e) => setAdd({ ...add, topic: e.target.value })} placeholder="e.g. Good documentation practices" /></FormField><FormField label="Month" required><Select className="w-full" value={add.month} onChange={(v) => setAdd({ ...add, month: v })} options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} /></FormField><FormField label="For whom"><Input maxLength={300} value={add.audience} onChange={(e) => setAdd({ ...add, audience: e.target.value })} placeholder="e.g. Production and QC staff" /></FormField><FormField label="Course"><MasterPick kind="courses" value={add.course_id} onChange={(v) => setAdd({ ...add, course_id: v })} placeholder="Choose a course" /></FormField></div>}
      </Modal>
      <Modal open={!!edit} title={edit?.item.topic} okText="Save" okButtonProps={{ disabled: needsWhy && !edit?.remarks.trim(), loading: busy }} onCancel={() => setEdit(null)}
        footer={(_, { OkBtn, CancelBtn }) => <div className="flex items-center justify-between"><span>{p.status === 'DRAFT' && <Button danger onClick={async () => { if (await run({ method: 'delete', path: `/plans/${p.id}/items/${edit!.item.id}` }, 'Topic removed')) setEdit(null); }}>Remove</Button>}</span><span className="flex gap-2"><CancelBtn /><OkBtn /></span></div>}
        onOk={async () => { if (await run({ method: 'patch', path: `/plans/${p.id}/items/${edit!.item.id}`, body: { month: edit!.month, status: edit!.status, ...(edit!.remarks.trim() ? { remarks: edit!.remarks } : {}) } }, 'Topic changed')) setEdit(null); }}>
        {edit && <div className="space-y-4 pt-1"><FormField label="Month"><Select className="w-full" value={edit.month} onChange={(v) => setEdit({ ...edit, month: v })} options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} /></FormField>{p.status === 'APPROVED' && <FormField label="Status"><Select className="w-full" value={edit.status} onChange={(v) => setEdit({ ...edit, status: v })} options={['PLANNED', 'DONE', 'DROPPED'].map((s) => ({ value: s, label: STATUS[s].label }))} /></FormField>}<FormField label="Remarks" required={needsWhy} hint={needsWhy ? 'Say why an approved topic is moved or dropped.' : undefined}><Input.TextArea rows={2} maxLength={1000} value={edit.remarks} onChange={(e) => setEdit({ ...edit, remarks: e.target.value })} /></FormField></div>}
      </Modal>
      {sign.element}
    </RecordPage>
  );
}

// ── Effectiveness ──
const METHODS = ['Observation on the job', 'Written test', 'Interview or viva', 'Review of records and errors', 'Discussion with the supervisor'];
export function EffectivenessPage() {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = usePageFilter<string | undefined>('lms.checks', 'status', 'PENDING');
  const list = useManage<{ data: Check[] }>('/checks', { status });
  const canSetUp = useHasPermission(PERM.setUp);
  const [open, setOpen] = useState<Check | null>(null);
  const [f, setF] = useState({ effective: null as boolean | null, method: METHODS[0], findings: '', retrain: true });
  const sign = useSignDialog();
  const act = useAct();
  const start = (c: Check) => { setF({ effective: null, method: METHODS[0], findings: '', retrain: true }); setOpen(c); };
  // A link from the to-do list opens its check directly.
  const wanted = params.get('check');
  useEffect(() => {
    if (!wanted || !list.data) return;
    const c = list.data.data.find((x) => x.id === wanted);
    if (c?.can_evaluate) start(c);
    setParams({}, { replace: true });
  }, [wanted, list.data, setParams]);
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={ClipboardCheck} title="Training effectiveness"><Select allowClear placeholder="All results" style={{ width: 160 }} value={status} onChange={setStatus} options={['PENDING', 'EFFECTIVE', 'NOT_EFFECTIVE'].map((s) => ({ value: s, label: STATUS[s].label }))} /></PageToolbar>
      <Loaded q={list} what="effectiveness checks">{(d) => (d.data.length === 0 ? (
        <EmptyState title={status === 'PENDING' ? 'No checks waiting' : 'No checks here'} text="A check is created some days after someone completes a course that has a follow-up rule. Their manager records whether the training worked." action={canSetUp && <Link to="/lms/planning/rules"><Button>Set follow-up rules</Button></Link>} />
      ) : (
        <Table<Check> rowKey="id" size="small" scroll={{ x: 900 }} dataSource={d.data} className="rounded-lg border border-gray-200 bg-white" pagination={{ pageSize: 25, hideOnSinglePage: true, showSizeChanger: false }} columns={[
          { title: 'Person', key: 'p', width: 220, render: (_, c) => <PersonCell id={c.user_id} person={c.person} link /> }, { title: 'Training', key: 't', render: (_, c) => <div>{c.course?.title}<div className="text-[11px] text-gray-500">{c.check_no}</div></div> }, { title: 'Evaluator', key: 'e', width: 150, render: (_, c) => c.evaluated_by_name ?? c.evaluator_name ?? <span className="text-amber-700">No manager set</span> },
          { title: 'Due', key: 'd', width: 180, render: (_, c) => <DueDate date={c.due_date} late={c.late} done={c.status !== 'PENDING'} /> }, { title: 'Result', key: 's', width: 220, render: (_, c) => <div><Tag status={c.status} />{c.findings && <div className="text-[12px] text-gray-600">{c.method}: {c.findings}</div>}</div> },
          { title: '', key: 'a', width: 120, render: (_, c) => (c.can_evaluate ? <Button size="small" type="primary" onClick={() => start(c)}>Record result</Button> : null) },
        ]} />
      ))}</Loaded>
      <Modal open={!!open} title="Did the training work?" okText="Continue to sign" okButtonProps={{ disabled: f.effective === null || f.findings.trim().length < 10 || f.method.trim().length < 3 }} onCancel={() => setOpen(null)}
        onOk={() => { const c = open!; setOpen(null); sign.ask({ title: f.effective ? 'Sign: training effective' : 'Sign: training not effective', description: `${c.person?.name}: ${c.course?.title}`, confirmLabel: 'Sign', success: 'Result recorded', run: (v) => act.mutateAsync({ path: `/checks/${c.id}/result`, body: { ...v, ...f } }) }); }}>
        {open && <div className="space-y-4 pt-1"><p className="text-sm text-gray-600">{open.person?.name} · {open.course?.title}</p>
          <Radio.Group value={f.effective} onChange={(e) => setF({ ...f, effective: e.target.value })} options={[{ value: true, label: 'Effective' }, { value: false, label: 'Not effective' }]} />
          <FormField label="How you checked" required><Select className="w-full" value={f.method} onChange={(v) => setF({ ...f, method: v })} options={METHODS.map((m) => ({ value: m, label: m }))} /></FormField>
          <FormField label="What you found" required hint="At least 10 characters."><Input.TextArea rows={3} maxLength={4000} value={f.findings} onChange={(e) => setF({ ...f, findings: e.target.value })} /></FormField>
          {f.effective === false && <Checkbox checked={f.retrain} onChange={(e) => setF({ ...f, retrain: e.target.checked })}>Assign the training again, due in 15 days</Checkbox>}
        </div>}
      </Modal>
      {sign.element}
    </PageContainer>
  );
}

// ── Follow-up rules ──
export function RulesPage() {
  const canSetUp = useHasPermission(PERM.setUp);
  const list = useManage<{ data: CourseRule[] }>('/course-rules');
  const [q, setQ] = useState('');
  const { run, busy } = useStep();
  const save = (r: CourseRule, p: Partial<CourseRule>) => { const n = { ...r, ...p }; void run({ method: 'put', path: `/course-rules/${r.course_code}`, body: { effectiveness_days: n.effectiveness_days, retrain_on_revision: n.retrain_on_revision, retrain_days: n.retrain_days } }, 'Rule saved'); };
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={Settings2} title="Follow-up rules"><Input.Search allowClear placeholder="Course" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} /></PageToolbar>
      <p className="max-w-3xl text-[13px] text-gray-600">An effectiveness check covers people who complete the course from the day you switch it on. When a new version of a linked document becomes effective, everyone who had read the earlier version reads it again.</p>
      <Loaded q={list} what="the rules">{(d) => (d.data.length === 0 ? <EmptyState title="No published courses" text="Rules can be set once a course is published." /> : (
        <Table<CourseRule> rowKey="course_code" size="small" loading={busy} scroll={{ x: 800 }} className="rounded-lg border border-gray-200 bg-white" pagination={{ pageSize: 25, hideOnSinglePage: true, showSizeChanger: false }} dataSource={d.data.filter((r) => `${r.title} ${r.course_code}`.toLowerCase().includes(q.trim().toLowerCase()))} columns={[
          { title: 'Course', key: 'c', render: (_, r) => <div className="text-gray-900">{r.title}<div className="text-[11px] text-gray-500">{r.course_code} · {COURSE_TYPE[r.type]}{r.validity_months ? ` · repeats every ${r.validity_months} months` : ''}</div></div> },
          { title: 'Effectiveness check', key: 'e', width: 220, render: (_, r) => <Select className="w-full" aria-label={`Effectiveness check for ${r.title}`} disabled={!canSetUp} value={r.effectiveness_days ?? 0} onChange={(v) => save(r, { effectiveness_days: v || null })} options={[{ value: 0, label: 'No check' }, ...[...new Set([30, 60, 90, r.effectiveness_days ?? 30])].sort((a, b) => a - b).map((n) => ({ value: n, label: `After ${n} days` }))]} /> },
          { title: 'New document version', key: 'd', width: 300, render: (_, r) => (r.has_document ? <div className="flex items-center gap-3"><Switch size="small" aria-label={`Train again on a new version: ${r.title}`} disabled={!canSetUp} checked={r.retrain_on_revision} onChange={(v) => save(r, { retrain_on_revision: v })} />{r.retrain_on_revision ? <Select size="small" className="w-36" aria-label="Read within" disabled={!canSetUp} value={r.retrain_days} onChange={(v) => save(r, { retrain_days: v })} options={[...new Set([7, 15, 30, r.retrain_days])].sort((a, b) => a - b).map((n) => ({ value: n, label: `within ${n} days` }))} /> : <span className="text-[13px] text-gray-500">Not read again</span>}</div> : <span className="text-gray-400">No linked document</span>) },
        ]} />
      ))}</Loaded>
    </PageContainer>
  );
}
