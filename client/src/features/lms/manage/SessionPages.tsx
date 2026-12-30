// One classroom session: scheduling it on its own page, and running it (roster, attendance, signed sheet, feedback).
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { App, Button, DatePicker, Input, InputNumber, Radio, Rate, Segmented, Select, Table } from 'antd';
import { Download, Printer, ShieldCheck, UserPlus, Video } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import { Field, Fields, Section, fmtDateTime } from '@/components/record/RecordParts';
import { useSignDialog } from '@/components/shared/useSignDialog';
import { useAuthStore } from '@/stores/authStore';
import { fmtWhen, useAct, useManage, type RosterLine, type SessionDetail, type Trainer } from './api';
import { FormField, FormGrid, Loaded, MasterPick, PeoplePick, PersonCell, ReasonDialog, RecordPage, Tag, useStep } from './parts';
import { Rating } from './ClassroomPages';

const LIST = '/lms/classroom/sessions';
interface Form { course_id: string | null; title: string; trainer_id: string | null; mode: 'CLASSROOM' | 'VIRTUAL'; location: string; meeting_url: string; range: [Dayjs, Dayjs] | null; capacity: number | null; passing_score: number | null; agenda: string; user_ids: string[] }
const START: Form = { course_id: null, title: '', trainer_id: null, mode: 'CLASSROOM', location: '', meeting_url: '', range: null, capacity: null, passing_score: null, agenda: '', user_ids: [] };

export function SessionFormPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const existing = useManage<SessionDetail>(id ? `/sessions/${id}` : null);
  if (id && !existing.data) return <RecordPage back="Session" backTo={`${LIST}/${id}`} title="Change session"><Loaded q={existing} what="the session">{() => null}</Loaded></RecordPage>;
  const s = existing.data;
  const initial: Form = s ? { course_id: s.course.id, title: s.title, trainer_id: s.trainer_id, mode: s.mode, location: s.location ?? '', meeting_url: s.meeting_url ?? '', range: [dayjs(s.starts_at), dayjs(s.ends_at ?? s.starts_at)], capacity: s.capacity, passing_score: s.passing_score, agenda: s.agenda ?? '', user_ids: [] }
    : { ...START, course_id: params.get('course'), title: params.get('title') ?? '' };
  return <SessionForm key={id ?? 'new'} id={id} initial={initial} courseName={s ? `${s.course.code} — ${s.course.title}` : undefined} planItem={params.get('plan_item')} />;
}

function SessionForm({ id, initial, courseName, planItem }: { id?: string; initial: Form; courseName?: string; planItem: string | null }) {
  const nav = useNavigate();
  const [f, setF] = useState(initial);
  const [tried, setTried] = useState(false);
  const { run, busy } = useStep();
  const trainers = useManage<{ data: Trainer[] }>('/trainers');
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));
  const back = id ? `${LIST}/${id}` : LIST;
  const missing = { course: !f.course_id, title: f.title.trim().length < 3, range: !f.range };
  const save = async () => {
    setTried(true);
    if (missing.course || missing.title || missing.range) return;
    const body = { course_id: f.course_id, title: f.title.trim(), trainer_id: f.trainer_id, mode: f.mode, location: f.location, meeting_url: f.meeting_url, starts_at: f.range![0].toISOString(), ends_at: f.range![1].toISOString(), capacity: f.capacity, passing_score: f.passing_score, agenda: f.agenda, ...(id ? {} : { user_ids: f.user_ids, plan_item_id: planItem }) };
    const r = await run({ method: id ? 'put' : 'post', path: id ? `/sessions/${id}` : '/sessions', body }, id ? 'Session changed' : 'Session scheduled');
    if (r) nav(`${LIST}/${r.id}`, { replace: true });
  };
  return (
    <RecordPage back={id ? 'Session' : 'Sessions'} backTo={back} title={id ? 'Change session' : 'Schedule session'} sub="Everyone on the list is told, and gets the course assigned." actions={<><Button onClick={() => nav(back)}>Cancel</Button><Button type="primary" loading={busy} onClick={save}>{id ? 'Save' : 'Schedule'}</Button></>}>
      <Section title="What and when"><FormGrid>
        <FormField label="Course" required error={tried && missing.course ? 'Choose a course' : undefined} hint="Published classroom and blended courses.">
          {id ? <Input value={courseName} disabled /> : <MasterPick kind="courses" types={['CLASSROOM', 'BLENDED']} value={f.course_id} onChange={(v) => set({ course_id: v })} placeholder="Choose a course" />}
        </FormField>
        <FormField label="Session title" required error={tried && missing.title ? 'Give the session a title' : undefined}><Input maxLength={300} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. GMP refresher, batch 1" /></FormField>
        <FormField label="Start and end" required error={tried && missing.range ? 'Choose the start and end' : undefined}><DatePicker.RangePicker className="w-full" showTime={{ format: 'HH:mm', minuteStep: 5 }} format="DD MMM YYYY HH:mm" value={f.range} onChange={(v) => set({ range: v?.[0] && v[1] ? [v[0], v[1]] : null })} /></FormField>
      </FormGrid></Section>
      <Section title="Trainer and place"><FormGrid>
        <FormField label="Trainer" hint={trainers.data && !trainers.data.data.some((t) => t.status === 'APPROVED') ? <>No approved trainer yet. <Link to="/lms/classroom/trainers" className="text-blue-600 hover:underline">Open the trainer register</Link></> : 'Only approved trainers can be chosen.'}>
          <Select allowClear showSearch optionFilterProp="label" className="w-full" loading={trainers.isLoading} placeholder="Choose a trainer" value={f.trainer_id ?? undefined} onChange={(v) => set({ trainer_id: v ?? null })} options={(trainers.data?.data ?? []).map((t) => ({ value: t.id, disabled: t.status !== 'APPROVED' || t.expired, label: `${t.name}${t.external ? ' · external' : ''}${t.status !== 'APPROVED' ? ' (not approved)' : t.expired ? ' (approval expired)' : ''}` }))} />
        </FormField>
        <FormField label="Held"><Segmented block value={f.mode} onChange={(v) => set({ mode: v as Form['mode'] })} options={[{ value: 'CLASSROOM', label: 'In a room' }, { value: 'VIRTUAL', label: 'Online' }]} /></FormField>
        {f.mode === 'VIRTUAL' ? <FormField label="Meeting link"><Input value={f.meeting_url} onChange={(e) => set({ meeting_url: e.target.value })} placeholder="https://" /></FormField> : <FormField label="Room"><Input value={f.location} onChange={(e) => set({ location: e.target.value })} placeholder="e.g. Training Hall 1" /></FormField>}
        <FormField label="Seats" hint="Leave empty for no limit."><InputNumber min={1} max={1000} precision={0} className="!w-full" value={f.capacity} onChange={(v) => set({ capacity: v })} /></FormField>
        <FormField label="Passing score (%)" hint="Fill in when there is a test or viva at the end."><InputNumber min={1} max={100} precision={0} className="!w-full" value={f.passing_score} onChange={(v) => set({ passing_score: v })} /></FormField>
        <FormField label="Agenda" wide><Input.TextArea rows={4} maxLength={4000} value={f.agenda} onChange={(e) => set({ agenda: e.target.value })} /></FormField>
      </FormGrid></Section>
      {!id && <Section title={`Participants${f.user_ids.length ? ` (${f.user_ids.length})` : ''}`}><PeoplePick value={f.user_ids} onChange={(v) => set({ user_ids: v })} />{f.capacity !== null && f.user_ids.length > f.capacity && <p role="alert" className="mt-2 text-xs text-red-600">There are {f.capacity} seats for {f.user_ids.length} people.</p>}</Section>}
    </RecordPage>
  );
}

type Mark = Pick<RosterLine, 'status' | 'score' | 'remarks'>;

export function SessionPage() {
  const { id = '' } = useParams();
  const q = useManage<SessionDetail>(`/sessions/${id}`);
  return <Loaded q={q} what="the session">{(s) => <SessionView s={s} />}</Loaded>;
}

function SessionView({ s }: { s: SessionDetail }) {
  const nav = useNavigate();
  const { modal } = App.useApp();
  const me = useAuthStore((x) => x.user?.id);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [adding, setAdding] = useState<string[] | null>(null);
  const [cancel, setCancel] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const sign = useSignDialog();
  const act = useAct();
  const { run, busy } = useStep();
  useEffect(() => { setMarks({}); }, [s.id, s.status]);
  const line = (r: RosterLine): Mark => marks[r.user_id] ?? r;
  const dirty = Object.keys(marks).length > 0;
  const set = (r: RosterLine, p: Partial<Mark>) => setMarks((m) => ({ ...m, [r.user_id]: { status: line(r).status, score: line(r).score, remarks: line(r).remarks, ...p } }));
  const save = async () => { if (await run({ method: 'put', path: `/sessions/${s.id}/attendance`, body: { marks: Object.entries(marks).map(([user_id, m]) => ({ user_id, ...m })) } }, 'Attendance saved')) setMarks({}); };
  const everyone = () => setMarks(Object.fromEntries(s.roster.filter((r) => !r.is_me).map((r) => [r.user_id, { ...line(r), status: 'ATTENDED' as const }])));
  const staff = s.can.edit || s.roster.length !== 1 || !s.roster[0]?.is_me;
  const csv = () => {
    const cell = (v: unknown) => { const t = String(v ?? ''); return `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; };
    const rows = [['Name', 'Employee ID', 'Department', 'Attendance', 'Score', 'Remarks'], ...s.roster.map((r) => [r.person?.name, r.person?.employee_id, r.person?.department, r.status, r.score, r.remarks])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${s.session_no ?? 'session'}-attendance.csv` }); a.click(); URL.revokeObjectURL(url);
  };

  return (
    <RecordPage back={staff ? 'Sessions' : 'My training'} backTo={staff ? LIST : '/lms/my'} title={s.title} sub={`${s.session_no} · ${s.course.code} ${s.course.title}`} tags={<Tag status={s.status} />}
      actions={<>
        {s.meeting_url && s.status === 'SCHEDULED' && <Button icon={<Video size={14} />} href={s.meeting_url} target="_blank" rel="noreferrer">Join online</Button>}
        {staff && <Button icon={<Download size={14} />} onClick={csv}>Export</Button>}
        {staff && <Button icon={<Printer size={14} />} onClick={() => window.print()}>Print</Button>}
        {s.can.edit && <><Button danger onClick={() => setCancel(true)}>Cancel session</Button><Button onClick={() => nav(`${LIST}/${s.id}/edit`)}>Change</Button></>}
        {s.can.edit && <Button type="primary" icon={<ShieldCheck size={14} />} disabled={!!s.close_block || dirty} title={dirty ? 'Save the attendance first' : s.close_block ?? undefined}
          onClick={() => sign.ask({ title: 'Sign the attendance sheet', description: `You confirm the attendance of ${s.registered} people. The course is completed for everyone who passed, and the sheet can no longer be changed.`, confirmLabel: 'Sign and close', reasonPlaceholder: 'e.g. Attendance checked against the signed sheet', success: 'Session closed', run: (v) => act.mutateAsync({ path: `/sessions/${s.id}/close`, body: v }) })}>Sign and close</Button>}
      </>}>
      {s.can.edit && s.close_block && <p className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-2 text-sm text-gray-700">Before closing: {s.close_block}</p>}
      {s.cancel_reason && <p className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-2 text-sm text-gray-700">Cancelled: {s.cancel_reason}</p>}
      {s.can.feedback && (
        <Section title="How was the session?">
          <div className="max-w-xl space-y-3"><Rate value={rating} onChange={setRating} tooltips={['Poor', 'Fair', 'Good', 'Very good', 'Excellent']} /><Input.TextArea aria-label="Comment" rows={3} maxLength={2000} placeholder="What was useful, and what should change? (optional)" value={comment} onChange={(e) => setComment(e.target.value)} /><Button type="primary" disabled={!rating} loading={busy} onClick={() => run({ path: `/sessions/${s.id}/feedback`, body: { rating, comment } }, 'Thank you for your feedback')}>Send feedback</Button></div>
        </Section>
      )}
      <Section title="Session"><Fields>
        <Field label="When">{fmtWhen(s.starts_at, s.ends_at)}</Field><Field label="Trainer">{s.trainer_name}</Field><Field label="Place">{s.mode === 'VIRTUAL' ? 'Online' : s.location}</Field>
        <Field label="Seats">{s.capacity ? `${s.registered} of ${s.capacity} taken` : `${s.registered} registered`}</Field><Field label="Passing score">{s.passing_score ? `${s.passing_score}%` : 'Attendance only'}</Field>
        {staff && <Field label="Feedback"><Rating value={s.rating} /></Field>}
        {s.agenda && <Field label="Agenda" wide>{s.agenda}</Field>}
        {s.signature && <Field label="Signed" wide>{s.signature.name} · {s.signature.meaning} · {fmtDateTime(s.signature.signed_at)}</Field>}
      </Fields></Section>
      <Section title={staff ? `Participants (${s.registered})` : 'Your attendance'} aside={s.can.edit && <><Button size="small" icon={<UserPlus size={13} />} onClick={() => setAdding(adding ? null : [])}>Add people</Button>{s.can.mark && s.roster.length > 0 && <Button size="small" onClick={everyone}>All attended</Button>}{dirty && <Button size="small" type="primary" loading={busy} onClick={save}>Save attendance</Button>}</>}>
        {adding && <div className="mb-4 space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3"><PeoplePick value={adding} onChange={setAdding} exclude={s.roster.map((r) => r.user_id)} /><div className="flex gap-2"><Button type="primary" size="small" disabled={!adding.length} loading={busy} onClick={async () => { if (await run({ path: `/sessions/${s.id}/people`, body: { user_ids: adding } }, (r) => `${r.added} added`)) setAdding(null); }}>Add {adding.length || ''}</Button><Button size="small" onClick={() => setAdding(null)}>Close</Button></div></div>}
        <Table<RosterLine> rowKey="user_id" size="small" scroll={{ x: 760 }} pagination={false} dataSource={s.roster} locale={{ emptyText: 'No one is registered yet. Use “Add people”.' }} columns={[
          { title: 'Person', key: 'p', width: 240, render: (_, r) => <PersonCell id={r.user_id} person={r.person} link={staff} /> },
          {
            title: 'Attendance', key: 'a', width: 270, render: (_, r) => (s.can.mark && r.user_id !== me
              ? <Radio.Group size="small" optionType="button" buttonStyle="solid" aria-label={`Attendance of ${r.person?.name}`} value={line(r).status === 'REGISTERED' ? null : line(r).status} onChange={({ target: { value: v } }) => set(r, { status: v as Mark['status'], ...(v === 'ATTENDED' ? {} : { score: null }) })} options={[{ value: 'ATTENDED', label: 'Attended' }, { value: 'ABSENT', label: 'Absent' }, { value: 'EXCUSED', label: 'Excused' }]} />
              : <Tag status={r.status} />),
          },
          ...(s.passing_score ? [{ title: 'Score (%)', key: 's', width: 110, render: (_: unknown, r: RosterLine) => (s.can.mark && r.user_id !== me ? <InputNumber size="small" min={0} max={100} aria-label={`Score of ${r.person?.name}`} disabled={line(r).status !== 'ATTENDED'} value={line(r).score} onChange={(v) => set(r, { score: v })} /> : <span className={r.score !== null && !r.passed ? 'text-red-700' : ''}>{r.score ?? '—'}</span>) }] : []),
          { title: 'Remarks', key: 'r', render: (_, r) => (s.can.mark && r.user_id !== me ? <Input size="small" aria-label={`Remarks for ${r.person?.name}`} maxLength={500} value={line(r).remarks ?? ''} onChange={(e) => set(r, { remarks: e.target.value })} /> : r.remarks ?? '—') },
          ...(s.status === 'COMPLETED' ? [{ title: 'Feedback', key: 'f', width: 200, render: (_: unknown, r: RosterLine) => (r.feedback_rating ? <div><Rating value={r.feedback_rating} />{r.feedback_comment && <p className="text-[12px] text-gray-600">{r.feedback_comment}</p>}</div> : '—') }] : []),
          ...(s.can.edit ? [{ title: '', key: 'x', width: 80, render: (_: unknown, r: RosterLine) => (r.status === 'REGISTERED' ? <Button size="small" type="text" danger onClick={() => modal.confirm({ title: `Remove ${r.person?.name}?`, content: 'The course stays assigned to them.', okText: 'Remove', onOk: () => run({ method: 'delete', path: `/sessions/${s.id}/people/${r.user_id}` }, 'Removed') })}>Remove</Button> : null) }] : []),
        ]} />
      </Section>
      <ReasonDialog open={cancel} title="Cancel this session" intro="Everyone who is registered will be told." okText="Cancel session" danger busy={busy} onCancel={() => setCancel(false)} onOk={async ({ reason }) => { if (await run({ path: `/sessions/${s.id}/cancel`, body: { reason } }, 'Session cancelled')) setCancel(false); }} />
      {sign.element}
    </RecordPage>
  );
}
