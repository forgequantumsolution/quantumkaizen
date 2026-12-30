// People: the team view, job descriptions and induction.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { App, Button, Checkbox, DatePicker, Input, InputNumber, Modal, Segmented, Select, Table } from 'antd';
import { ArrowDown, ArrowUp, BriefcaseBusiness, Check, CircleDashed, ListChecks, Plus, Search, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react';
import type { Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import PageToolbar from '@/components/layout/PageToolbar';
import { DueDate, Field, Fields, Section, fmtDate } from '@/components/record/RecordParts';
import { useSignDialog } from '@/components/shared/useSignDialog';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { usePageFilter } from '@/store/usePageFilter';
import { PERM, useAct, useManage, type InductionDetail, type InductionRow, type InductionTemplate, type Job, type JobDetail, type PersonRow } from './api';
import { EmptyState, FormField, FormGrid, Loaded, MasterPick, MasterPicks, Meter, PeoplePick, PersonCell, PersonPick, ReasonDialog, RecordPage, Tag, useStep } from './parts';

// ── Team ──
export function TeamPage() {
  const mayAll = useHasPermission(PERM.report);
  const [scope, setScope] = usePageFilter<string>('lms.people', 'scope', mayAll ? 'all' : 'team');
  const [q, setQ] = usePageFilter<string>('lms.people', 'q', '');
  const [page, setPage] = useState(1);
  const list = useManage<{ data: PersonRow[]; total: number; page: number; page_size: number }>('/people', { scope: mayAll ? scope : 'team', q: q.trim() || undefined, page });
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={Users} title="Training files">
        {mayAll && <Segmented value={scope} onChange={(v) => { setScope(String(v)); setPage(1); }} options={[{ value: 'team', label: 'My team' }, { value: 'all', label: 'Everyone' }]} />}
        <Input allowClear prefix={<Search size={14} className="text-gray-400" />} placeholder="Name or employee ID" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ width: 220 }} />
      </PageToolbar>
      <Loaded q={list} what="people">{(d) => (d.total === 0 && !q ? (
        <EmptyState title="No one reports to you" text="People appear here when you are set as their manager in User Management. Your own training is under My Training." />
      ) : (
        <Table<PersonRow> rowKey="user_id" size="small" scroll={{ x: 900 }} dataSource={d.data} loading={list.isFetching} className="rounded-lg border border-gray-200 bg-white" pagination={{ current: d.page, pageSize: d.page_size, total: d.total, onChange: setPage, showSizeChanger: false, hideOnSinglePage: true }} columns={[
          { title: 'Person', key: 'p', render: (_, r) => <PersonCell id={r.user_id} person={r} link /> },
          { title: 'Job description', key: 'j', render: (_, r) => (r.job ? <span>{r.job.title}{!r.job.accepted && <span className="ml-2"><Tag status="TO_ACCEPT" /></span>}</span> : <span className="text-amber-700">None given</span>) },
          { title: 'Completed', key: 'c', width: 160, render: (_, r) => (r.assigned ? <Meter done={r.completed} total={r.assigned} /> : <span className="text-gray-400">Nothing assigned</span>) },
          { title: 'Open', key: 'o', width: 70, render: (_, r) => <span className="tabular-nums">{r.open}</span> },
          { title: 'Overdue', key: 'l', width: 80, render: (_, r) => <span className={`tabular-nums ${r.overdue ? 'font-semibold text-red-700' : 'text-gray-500'}`}>{r.overdue}</span> },
          { title: 'Last completed', key: 'd', width: 130, render: (_, r) => fmtDate(r.last_completed_at) },
          { title: '', key: 'x', width: 120, render: (_, r) => <Link to={`/lms/people/${r.user_id}/file`} className="text-[13px] text-blue-600 hover:underline">Training file</Link> },
        ]} />
      ))}</Loaded>
    </PageContainer>
  );
}

// ── Job descriptions ──
export function JobsPage() {
  const nav = useNavigate();
  const canSetUp = useHasPermission(PERM.setUp);
  const [q, setQ] = useState('');
  const list = useManage<{ data: Job[] }>('/jobs');
  const add = canSetUp && <Button type="primary" icon={<Plus size={14} />} onClick={() => nav('/lms/people/jobs/new')}>New job description</Button>;
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={BriefcaseBusiness} title="Job descriptions"><Input allowClear prefix={<Search size={14} className="text-gray-400" />} placeholder="Job or department" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />{add}</PageToolbar>
      <Loaded q={list} what="job descriptions">{(d) => (d.data.length === 0 ? (
        <EmptyState title="No job descriptions yet" text="Write down what a job needs, link the courses, then give it to people. They read and sign it, and get the courses assigned." action={add} />
      ) : (
        <Table<Job> rowKey="id" size="small" scroll={{ x: 800 }} className="rounded-lg border border-gray-200 bg-white" pagination={{ pageSize: 25, hideOnSinglePage: true, showSizeChanger: false }} dataSource={d.data.filter((j) => `${j.title} ${j.department_name ?? ''} ${j.code}`.toLowerCase().includes(q.trim().toLowerCase()))} columns={[
          { title: 'Job', key: 't', render: (_, j) => <div><Link to={`/lms/people/jobs/${j.id}`} className="font-medium text-gray-900 hover:text-blue-700 hover:underline">{j.title}</Link><div className="text-[11px] text-gray-500">{j.code} version {j.version}</div></div> },
          { title: 'Department', key: 'd', render: (_, j) => j.department_name ?? '—' },
          { title: 'Training linked', key: 'c', width: 150, render: (_, j) => `${j.course_ids.length} courses${j.curriculum_ids.length ? `, ${j.curriculum_ids.length} programs` : ''}` },
          { title: 'Accepted', key: 'a', width: 130, render: (_, j) => (j.accepted + j.waiting ? <Meter done={j.accepted} total={j.accepted + j.waiting} /> : <span className="text-gray-400">Not given yet</span>) },
          { title: 'Status', key: 's', width: 110, render: (_, j) => <Tag status={j.status} /> },
        ]} />
      ))}</Loaded>
    </PageContainer>
  );
}

interface JobForm { title: string; department_id: string | null; reports_to: string; purpose: string; responsibilities: string[]; qualification: string; experience: string; course_ids: string[]; curriculum_ids: string[]; due_within_days: number }
const NEW_JOB: JobForm = { title: '', department_id: null, reports_to: '', purpose: '', responsibilities: ['', '', ''], qualification: '', experience: '', course_ids: [], curriculum_ids: [], due_within_days: 30 };

export function JobFormPage() {
  const { id } = useParams();
  const q = useManage<JobDetail>(id ? `/jobs/${id}` : null);
  if (id && !q.data) return <RecordPage back="Job descriptions" backTo="/lms/people/jobs" title="Edit job description"><Loaded q={q} what="the job description">{() => null}</Loaded></RecordPage>;
  const j = q.data;
  return <JobFormView key={id ?? 'new'} id={id} initial={j ? { title: j.title, department_id: j.department_id, reports_to: j.reports_to ?? '', purpose: j.purpose ?? '', responsibilities: j.responsibilities, qualification: j.qualification ?? '', experience: j.experience ?? '', course_ids: j.course_ids, curriculum_ids: j.curriculum_ids, due_within_days: j.due_within_days } : NEW_JOB} />;
}
function JobFormView({ id, initial }: { id?: string; initial: JobForm }) {
  const nav = useNavigate();
  const [f, setF] = useState(initial);
  const [tried, setTried] = useState(false);
  const { run, busy } = useStep();
  const set = (p: Partial<JobForm>) => setF((x) => ({ ...x, ...p }));
  const duties = f.responsibilities.map((r) => r.trim()).filter(Boolean);
  const back = id ? `/lms/people/jobs/${id}` : '/lms/people/jobs';
  const save = async () => {
    setTried(true);
    if (f.title.trim().length < 3 || !duties.length) return;
    const r = await run({ method: id ? 'put' : 'post', path: id ? `/jobs/${id}` : '/jobs', body: { ...f, responsibilities: duties } }, 'Saved as a draft. A second person approves it.');
    if (r) nav(`/lms/people/jobs/${r.id}`, { replace: true });
  };
  const line = (i: number, v: string) => set({ responsibilities: f.responsibilities.map((x, n) => (n === i ? v : x)) });
  return (
    <RecordPage back="Job descriptions" backTo={back} title={id ? 'Edit job description' : 'New job description'} actions={<><Button onClick={() => nav(back)}>Cancel</Button><Button type="primary" loading={busy} onClick={save}>Save draft</Button></>}>
      <Section title="The job"><FormGrid>
        <FormField label="Job title" required error={tried && f.title.trim().length < 3 ? 'Give the job a title' : undefined}><Input maxLength={200} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. QC Analyst, Microbiology" /></FormField>
        <FormField label="Department"><MasterPick kind="departments" value={f.department_id} onChange={(v) => set({ department_id: v })} placeholder="Choose a department" /></FormField>
        <FormField label="Reports to"><Input maxLength={200} value={f.reports_to} onChange={(e) => set({ reports_to: e.target.value })} placeholder="e.g. Head of Quality Control" /></FormField>
        <FormField label="Qualification needed"><Input maxLength={500} value={f.qualification} onChange={(e) => set({ qualification: e.target.value })} placeholder="e.g. M.Sc. Microbiology" /></FormField>
        <FormField label="Experience needed"><Input maxLength={500} value={f.experience} onChange={(e) => set({ experience: e.target.value })} placeholder="e.g. 2 years in a sterile plant" /></FormField>
        <FormField label="Purpose of the job" wide><Input.TextArea rows={2} maxLength={2000} value={f.purpose} onChange={(e) => set({ purpose: e.target.value })} /></FormField>
      </FormGrid></Section>
      <Section title="Responsibilities" aside={<Button size="small" icon={<Plus size={13} />} onClick={() => set({ responsibilities: [...f.responsibilities, ''] })}>Add line</Button>}>
        {tried && !duties.length && <p role="alert" className="mb-2 text-xs text-red-600">Add at least one responsibility.</p>}
        <ol className="space-y-2">{f.responsibilities.map((r, i) => (
          <li key={i} className="flex items-start gap-2"><span className="w-6 pt-1.5 text-right text-xs tabular-nums text-gray-500">{i + 1}.</span><Input.TextArea aria-label={`Responsibility ${i + 1}`} autoSize={{ minRows: 1, maxRows: 4 }} maxLength={1000} value={r} onChange={(e) => line(i, e.target.value)} /><Button type="text" aria-label={`Remove line ${i + 1}`} icon={<Trash2 size={14} />} onClick={() => set({ responsibilities: f.responsibilities.filter((_, n) => n !== i) })} /></li>
        ))}</ol>
      </Section>
      <Section title="Training this job needs"><FormGrid>
        <FormField label="Courses" wide><MasterPicks kind="courses" value={f.course_ids} onChange={(v) => set({ course_ids: v })} placeholder="Choose courses" /></FormField>
        <FormField label="Training programs" wide><MasterPicks kind="curricula" value={f.curriculum_ids} onChange={(v) => set({ curriculum_ids: v })} placeholder="Choose programs" /></FormField>
        <FormField label="Finish within (days)" hint="Counted from the day the job is given."><InputNumber min={1} max={365} precision={0} className="!w-full" value={f.due_within_days} onChange={(v) => set({ due_within_days: v ?? 30 })} /></FormField>
      </FormGrid></Section>
    </RecordPage>
  );
}

export function JobPage() {
  const { id = '' } = useParams();
  const q = useManage<JobDetail>(`/jobs/${id}`);
  return <Loaded q={q} what="the job description">{(j) => <JobView j={j} />}</Loaded>;
}
function JobView({ j }: { j: JobDetail }) {
  const nav = useNavigate();
  const me = useAuthStore((s) => s.user?.id);
  const canSetUp = useHasPermission(PERM.setUp);
  const canAssign = useHasPermission(PERM.assign);
  const staff = useHasPermission(PERM.assignments);
  const [give, setGive] = useState<string[] | null>(null);
  const [reason, setReason] = useState<{ kind: 'retire' } | { kind: 'end'; id: string; name: string } | null>(null);
  const sign = useSignDialog();
  const act = useAct();
  const { run, busy } = useStep();
  const mine = j.holders.find((h) => h.is_me && h.status === 'ASSIGNED');
  return (
    <RecordPage back={staff ? 'Job descriptions' : 'My training'} backTo={staff ? '/lms/people/jobs' : '/lms/my'} title={j.title} sub={`${j.code} · version ${j.version}`} tags={<Tag status={j.status} />}
      actions={<>
        {canSetUp && j.status === 'DRAFT' && <Button onClick={() => nav(`/lms/people/jobs/${j.id}/edit`)}>Edit</Button>}
        {canSetUp && j.status === 'DRAFT' && <Button type="primary" icon={<ShieldCheck size={14} />} disabled={j.created_by_id === me} title={j.created_by_id === me ? 'A second person approves the draft' : undefined} onClick={() => sign.ask({ title: 'Approve this job description', description: j.version > 1 ? 'Everyone who holds the earlier version is asked to read and accept this one.' : 'It can then be given to people.', confirmLabel: 'Sign and approve', success: 'Approved', run: (v) => act.mutateAsync({ path: `/jobs/${j.id}/approve`, body: v }) })}>Approve</Button>}
        {canSetUp && j.status === 'APPROVED' && <Button danger onClick={() => setReason({ kind: 'retire' })}>Retire</Button>}
        {canSetUp && j.status === 'APPROVED' && <Button loading={busy} onClick={async () => { const r = await run({ path: `/jobs/${j.id}/versions` }, 'New draft version'); if (r) nav(`/lms/people/jobs/${r.id}/edit`); }}>New version</Button>}
        {canAssign && j.status === 'APPROVED' && <Button type={mine ? 'default' : 'primary'} icon={<UserPlus size={14} />} onClick={() => setGive([])}>Give to people</Button>}
      </>}>
      {mine && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
          <p className="text-sm text-blue-900">This is your job description. Read it, then sign to accept it.</p>
          <Button type="primary" icon={<ShieldCheck size={14} />} onClick={() => sign.ask({ title: 'Accept your job description', description: 'You confirm that you have read and understood it.', confirmLabel: 'Sign and accept', reasonLabel: 'Comment *', reasonPlaceholder: 'e.g. Read and understood', success: 'Accepted', run: (v) => act.mutateAsync({ path: `/jobs/assignments/${mine.id}/accept`, body: v }) })}>Accept and sign</Button>
        </div>
      )}
      <Section title="The job"><Fields>
        <Field label="Department">{j.department_name}</Field><Field label="Reports to">{j.reports_to}</Field><Field label="Qualification needed">{j.qualification}</Field><Field label="Experience needed">{j.experience}</Field>
        <Field label="Written by">{j.created_by_name}</Field><Field label="Approved">{j.approved_by_name ? `${j.approved_by_name}, ${fmtDate(j.approved_at)}` : null}</Field>{j.purpose && <Field label="Purpose" wide>{j.purpose}</Field>}
      </Fields></Section>
      <Section title="Responsibilities"><ol className="list-decimal space-y-1.5 pl-5 text-[13px] text-gray-900">{j.responsibilities.map((r, i) => <li key={i} className="whitespace-pre-wrap">{r}</li>)}</ol></Section>
      <Section title="Training this job needs">{j.courses.length + j.curricula.length === 0 ? <p className="text-[13px] text-gray-500">No training is linked.</p> : <ul className="space-y-1.5 text-[13px]">{[...j.courses, ...j.curricula].map((c) => <li key={c.id}><span className="text-gray-900">{c.title}</span> <span className="text-gray-500">{c.code}</span></li>)}</ul>}{j.courses.length + j.curricula.length > 0 && <p className="mt-2 text-xs text-gray-500">To be finished within {j.due_within_days} days.</p>}</Section>
      {staff && (
        <Section title={`People (${j.accepted} accepted, ${j.waiting} waiting)`}>
          <Table rowKey="id" size="small" pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }} dataSource={j.holders} locale={{ emptyText: j.status === 'APPROVED' ? 'Not given to anyone yet.' : 'It can be given to people once it is approved.' }} columns={[
            { title: 'Person', key: 'p', render: (_, h) => <PersonCell id={h.user_id} person={h.person} link /> }, { title: 'Given', key: 'g', width: 120, render: (_, h) => fmtDate(h.assigned_at) }, { title: 'Accepted', key: 'a', width: 120, render: (_, h) => fmtDate(h.accepted_at) },
            { title: 'Status', key: 's', width: 150, render: (_, h) => <span title={h.end_reason ?? undefined}><Tag status={h.status === 'ASSIGNED' ? 'TO_ACCEPT' : h.status} /></span> },
            { title: '', key: 'x', width: 80, render: (_, h) => (canAssign && h.status !== 'ENDED' ? <Button size="small" type="text" onClick={() => setReason({ kind: 'end', id: h.id, name: h.person?.name ?? '' })}>End</Button> : null) },
          ]} />
        </Section>
      )}
      {staff && j.versions.length > 1 && <Section title="Versions"><ul className="space-y-1.5 text-[13px]">{j.versions.map((v) => <li key={v.id} className="flex items-center gap-3"><Link to={`/lms/people/jobs/${v.id}`} className={v.id === j.id ? 'font-medium text-gray-900' : 'text-blue-600 hover:underline'}>Version {v.version}</Link><Tag status={v.status} /><span className="text-gray-500">{fmtDate(v.approved_at)}</span></li>)}</ul></Section>}
      <Modal open={!!give} width={720} title={`Give “${j.title}” to people`} okText={`Give to ${give?.length ?? 0}`} okButtonProps={{ disabled: !give?.length, loading: busy }} onCancel={() => setGive(null)} onOk={async () => { if (await run({ path: `/jobs/${j.id}/assign`, body: { user_ids: give } }, (r) => `Given to ${r.given}; ${r.courses_assigned} courses assigned`)) setGive(null); }}>
        <p className="mb-3 text-sm text-gray-600">Each person is asked to read and sign it, and gets the linked training assigned.</p>
        <PeoplePick value={give ?? []} onChange={setGive} exclude={j.holders.filter((h) => h.status !== 'ENDED').map((h) => h.user_id)} />
      </Modal>
      <ReasonDialog open={!!reason} danger busy={busy} title={reason?.kind === 'end' ? `End this job for ${reason.name}` : 'Retire this job description'} okText={reason?.kind === 'end' ? 'End' : 'Retire'} intro={reason?.kind === 'retire' ? 'It ends for everyone who holds it.' : 'Training already assigned stays assigned.'} onCancel={() => setReason(null)}
        onOk={async (v) => { if (reason && await run({ path: reason.kind === 'end' ? `/jobs/assignments/${reason.id}/end` : `/jobs/${j.id}/retire`, body: { reason: v.reason } }, 'Done')) setReason(null); }} />
      {sign.element}
    </RecordPage>
  );
}

// ── Induction ──
export function InductionsPage() {
  const nav = useNavigate();
  const canAssign = useHasPermission(PERM.assign);
  const canSetUp = useHasPermission(PERM.setUp);
  const list = useManage<{ data: InductionRow[] }>('/inductions');
  const templates = useManage<{ data: InductionTemplate[] }>('/induction-templates');
  const [start, setStart] = useState<{ user_id: string | null; template_id: string | null; due: Dayjs | null } | null>(null);
  const { run, busy } = useStep();
  const active = (templates.data?.data ?? []).filter((t) => t.is_active);
  const add = canAssign && <Button type="primary" icon={<UserPlus size={14} />} disabled={!active.length} title={active.length ? undefined : 'Create a checklist first'} onClick={() => setStart({ user_id: null, template_id: active.length === 1 ? active[0].id : null, due: null })}>Start induction</Button>;
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={ListChecks} title="Induction">{add}</PageToolbar>
      <Loaded q={list} what="inductions">{(d) => (d.data.length === 0 ? (
        <EmptyState title="No inductions yet" text={active.length ? 'Start one when someone joins. Each item is ticked off by the person who conducted it and acknowledged by the new joiner.' : 'First write the checklist every new joiner goes through, such as GMP, safety and gowning.'} action={active.length ? add : canSetUp && <Button type="primary" onClick={() => nav('/lms/people/induction-templates/new')}>Create checklist</Button>} />
      ) : (
        <Table<InductionRow> rowKey="id" size="small" scroll={{ x: 760 }} dataSource={d.data} className="rounded-lg border border-gray-200 bg-white" pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }} columns={[
          { title: 'New joiner', key: 'p', render: (_, r) => <PersonCell id={r.user_id} person={r.person} link /> }, { title: 'Induction', key: 'i', render: (_, r) => <div><Link to={`/lms/people/inductions/${r.id}`} className="font-medium text-gray-900 hover:text-blue-700 hover:underline">{r.template_name}</Link><div className="text-[11px] text-gray-500">{r.induction_no}</div></div> },
          { title: 'Done', key: 'd', width: 160, render: (_, r) => <Meter done={r.done} total={r.total} /> }, { title: 'Due', key: 'du', width: 180, render: (_, r) => <DueDate date={r.due_date} late={r.overdue} done={r.status === 'COMPLETED'} /> }, { title: 'Status', key: 's', width: 120, render: (_, r) => <Tag status={r.status} /> },
        ]} />
      ))}</Loaded>
      <Section title="Checklists" aside={canSetUp && <Button size="small" icon={<Plus size={13} />} onClick={() => nav('/lms/people/induction-templates/new')}>New checklist</Button>}>
        {(templates.data?.data ?? []).length === 0 ? <p className="text-[13px] text-gray-500">No checklists yet.</p> : (
          <ul className="divide-y divide-gray-100">{templates.data!.data.map((t) => <li key={t.id} className="flex items-center gap-3 py-2 text-[13px]"><span className="min-w-0 flex-1"><span className="font-medium text-gray-900">{t.name}</span> <span className="text-gray-500">{t.items.length} items{t.department_name ? ` · ${t.department_name}` : ''}</span></span>{!t.is_active && <Tag status="RETIRED" label="Not in use" />}{canSetUp && <Button size="small" onClick={() => nav(`/lms/people/induction-templates/${t.id}`)}>Edit</Button>}</li>)}</ul>
        )}
      </Section>
      <Modal open={!!start} title="Start induction" okText="Start" okButtonProps={{ disabled: !start?.user_id || !start.template_id, loading: busy }} onCancel={() => setStart(null)} onOk={async () => { const r = await run({ path: '/inductions', body: { user_id: start!.user_id, template_id: start!.template_id, due_date: start!.due?.endOf('day').toISOString() ?? null } }, 'Induction started'); if (r) nav(`/lms/people/inductions/${r.id}`); }}>
        {start && <div className="space-y-4 pt-1">
          <FormField label="New joiner" required><PersonPick value={start.user_id} onChange={(v) => setStart({ ...start, user_id: v })} /></FormField>
          <FormField label="Checklist" required><Select className="w-full" placeholder="Choose a checklist" value={start.template_id ?? undefined} onChange={(v) => setStart({ ...start, template_id: v })} options={active.map((t) => ({ value: t.id, label: `${t.name} (${t.items.length} items)` }))} /></FormField>
          <FormField label="Finish by"><DatePicker className="w-full" format="DD MMM YYYY" value={start.due} onChange={(v) => setStart({ ...start, due: v })} /></FormField>
        </div>}
      </Modal>
    </PageContainer>
  );
}

interface TemplateForm { name: string; department_id: string | null; is_active: boolean; items: { title: string; area: string; course_id: string | null }[] }
const BLANK_ITEM = { title: '', area: '', course_id: null };
export function TemplatePage() {
  const { id } = useParams();
  const q = useManage<{ data: InductionTemplate[] }>(id ? '/induction-templates' : null);
  const t = q.data?.data.find((x) => x.id === id);
  if (id && !t) return <RecordPage back="Induction" backTo="/lms/people/inductions" title="Induction checklist"><Loaded q={q} what="the checklist">{() => <p className="text-sm text-gray-600">This checklist does not exist.</p>}</Loaded></RecordPage>;
  return <TemplateView key={id ?? 'new'} id={id} initial={t ? { name: t.name, department_id: t.department_id, is_active: t.is_active, items: t.items.map((i) => ({ title: i.title, area: i.area ?? '', course_id: i.course_id })) } : { name: '', department_id: null, is_active: true, items: [{ ...BLANK_ITEM }, { ...BLANK_ITEM }, { ...BLANK_ITEM }] }} />;
}
function TemplateView({ id, initial }: { id?: string; initial: TemplateForm }) {
  const nav = useNavigate();
  const { message } = App.useApp();
  const [f, setF] = useState(initial);
  const { run, busy } = useStep();
  const set = (p: Partial<TemplateForm>) => setF((x) => ({ ...x, ...p }));
  const item = (i: number, p: Partial<TemplateForm['items'][number]>) => set({ items: f.items.map((x, n) => (n === i ? { ...x, ...p } : x)) });
  const move = (i: number, by: number) => { const a = [...f.items]; [a[i], a[i + by]] = [a[i + by], a[i]]; set({ items: a }); };
  const save = async () => {
    const items = f.items.filter((i) => i.title.trim());
    if (f.name.trim().length < 3 || !items.length || items.some((i) => i.title.trim().length < 3)) { message.error('Give the checklist a name and at least one item (3 characters or more).'); return; }
    if (await run({ method: id ? 'put' : 'post', path: id ? `/induction-templates/${id}` : '/induction-templates', body: { ...f, items } }, 'Checklist saved')) nav('/lms/people/inductions');
  };
  return (
    <RecordPage back="Induction" backTo="/lms/people/inductions" title={id ? 'Edit checklist' : 'New induction checklist'} sub={id ? 'Inductions already started keep the checklist they started with.' : undefined} actions={<><Button onClick={() => nav('/lms/people/inductions')}>Cancel</Button><Button type="primary" loading={busy} onClick={save}>Save</Button></>}>
      <Section title="Checklist"><FormGrid>
        <FormField label="Name" required><Input maxLength={200} value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Induction, manufacturing staff" /></FormField>
        <FormField label="Department"><MasterPick kind="departments" value={f.department_id} onChange={(v) => set({ department_id: v })} placeholder="All departments" /></FormField>
        <div className="self-end pb-1"><Checkbox checked={f.is_active} onChange={(e) => set({ is_active: e.target.checked })}>In use</Checkbox></div>
      </FormGrid></Section>
      <Section title="Items" aside={<Button size="small" icon={<Plus size={13} />} onClick={() => set({ items: [...f.items, { ...BLANK_ITEM }] })}>Add item</Button>}>
        <p className="mb-3 text-xs text-gray-500">An item with a course is done when the course is completed. The others are ticked off by the person who conducted them.</p>
        <ol className="space-y-2">{f.items.map((it, i) => (
          <li key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-gray-200 p-2 md:grid-cols-[1.4fr_0.8fr_1.2fr_auto]">
            <Input aria-label={`Item ${i + 1}`} maxLength={300} placeholder="e.g. Gowning and hygiene practice" value={it.title} onChange={(e) => item(i, { title: e.target.value })} />
            <Input aria-label={`Area of item ${i + 1}`} maxLength={120} placeholder="Conducted by (area)" value={it.area} onChange={(e) => item(i, { area: e.target.value })} />
            <MasterPick kind="courses" value={it.course_id} onChange={(v) => item(i, { course_id: v })} placeholder="No course" />
            <div className="flex"><Button type="text" aria-label="Move up" disabled={i === 0} icon={<ArrowUp size={14} />} onClick={() => move(i, -1)} /><Button type="text" aria-label="Move down" disabled={i === f.items.length - 1} icon={<ArrowDown size={14} />} onClick={() => move(i, 1)} /><Button type="text" aria-label="Remove" icon={<Trash2 size={14} />} onClick={() => set({ items: f.items.filter((_, n) => n !== i) })} /></div>
          </li>
        ))}</ol>
      </Section>
    </RecordPage>
  );
}

export function InductionPage() {
  const { id = '' } = useParams();
  const q = useManage<InductionDetail>(`/inductions/${id}`);
  const staff = useHasPermission(PERM.assignments);
  const sign = useSignDialog();
  const act = useAct();
  const { run, busy } = useStep();
  const [doing, setDoing] = useState<{ id: string; title: string; remarks: string } | null>(null);
  return (
    <Loaded q={q} what="the induction">{(i) => {
      const waiting = i.items.filter((x) => x.needs_acknowledgement).length;
      return (
        <RecordPage back={staff && !i.is_mine ? 'Induction' : 'My training'} backTo={staff && !i.is_mine ? '/lms/people/inductions' : '/lms/my'} title={i.template_name} sub={`${i.induction_no} · ${i.person?.name ?? ''}`} tags={<Tag status={i.status} />}
          actions={i.can.conduct && <Button type="primary" icon={<ShieldCheck size={14} />} disabled={!i.can.complete} title={i.can.complete ? undefined : `${i.left} items left`} onClick={() => sign.ask({ title: 'Complete this induction', description: 'You confirm that every item was conducted and acknowledged.', confirmLabel: 'Sign and complete', success: 'Induction completed', run: (v) => act.mutateAsync({ path: `/inductions/${i.id}/complete`, body: v }) })}>Sign and complete</Button>}>
          {i.is_mine && waiting > 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3"><p className="text-sm text-blue-900">{waiting} {waiting === 1 ? 'item was' : 'items were'} conducted. Confirm that you received and understood {waiting === 1 ? 'it' : 'them'}.</p><Button type="primary" loading={busy} onClick={() => run({ path: `/inductions/${i.id}/acknowledge` }, 'Acknowledged')}>I understood</Button></div>}
          <Section title="Induction"><Fields><Field label="New joiner">{i.person?.name}</Field><Field label="Department">{i.person?.department}</Field><Field label="Finish by">{fmtDate(i.due_date)}</Field><Field label="Started">{fmtDate(i.created_at)}</Field>{i.completed_at && <Field label="Completed">{fmtDate(i.completed_at)}, signed by {i.completed_by_name}</Field>}</Fields></Section>
          <Section title={`Items (${i.items.length - i.left} of ${i.items.length} done)`}>
            <ol className="divide-y divide-gray-100">{i.items.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 py-2.5">
                {x.done ? <Check size={16} className="shrink-0 text-emerald-600" aria-label="Done" /> : <CircleDashed size={16} className="shrink-0 text-gray-400" aria-label="Not done" />}
                <div className="min-w-0 flex-1 text-[13px]"><p className="text-gray-900">{x.title}</p><p className="text-[11px] text-gray-500">{[x.area, x.course_id ? 'Through its course' : null, x.done_at ? `${fmtDate(x.done_at)}${x.done_by_name ? ` by ${x.done_by_name}` : ''}` : null, x.remarks].filter(Boolean).join(' · ')}</p></div>
                {x.needs_acknowledgement && <Tag status="PENDING" label="To be acknowledged" />}
                {i.can.conduct && !x.done && !x.course_id && <Button size="small" onClick={() => setDoing({ id: x.id, title: x.title, remarks: '' })}>Conducted</Button>}
              </li>
            ))}</ol>
          </Section>
          <Modal open={!!doing} title={doing?.title} okText="Mark as conducted" confirmLoading={busy} onCancel={() => setDoing(null)} onOk={async () => { if (await run({ path: `/inductions/${i.id}/items/${doing!.id}/done`, body: { remarks: doing!.remarks } }, 'Item done. The new joiner acknowledges it.')) setDoing(null); }}>
            <FormField label="Remarks" hint="Optional: what was covered."><Input.TextArea rows={3} maxLength={1000} value={doing?.remarks ?? ''} onChange={(e) => setDoing((d) => (d ? { ...d, remarks: e.target.value } : d))} /></FormField>
          </Modal>
          {sign.element}
        </RecordPage>
      );
    }}</Loaded>
  );
}
