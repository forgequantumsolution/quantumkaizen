// Classroom: sessions, the trainer register, and training done elsewhere.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, DatePicker, Input, InputNumber, Modal, Radio, Segmented, Select, Table } from 'antd';
import { FileBadge, Plus, Presentation, Search, Star, UserCheck } from 'lucide-react';
import dayjs from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import PageToolbar from '@/components/layout/PageToolbar';
import { fmtDate } from '@/components/record/RecordParts';
import { useSignDialog } from '@/components/shared/useSignDialog';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { usePageFilter } from '@/store/usePageFilter';
import { PERM, fmtWhen, useAct, useManage, type ExternalRecord, type SessionRow, type Trainer } from './api';
import { EmptyState, FormField, FormGrid, Loaded, MasterPicks, PersonCell, PersonPick, ReasonDialog, Tag, useStep } from './parts';

export const Rating = ({ value }: { value: number | null }) => (value === null ? <span className="text-gray-400">—</span> : <span className="inline-flex items-center gap-1 tabular-nums" title={`${value} out of 5`}><Star size={12} className="fill-amber-400 text-amber-400" />{value}</span>);

export function SessionsPage() {
  const nav = useNavigate();
  const canRun = useHasPermission(PERM.runSessions);
  const [when, setWhen] = usePageFilter<string>('lms.sessions', 'when', 'upcoming');
  const [q, setQ] = usePageFilter<string>('lms.sessions', 'q', '');
  const list = useManage<{ data: SessionRow[] }>('/sessions', { when, q: q.trim() || undefined });
  const add = canRun && <Button type="primary" icon={<Plus size={14} />} onClick={() => nav('/lms/classroom/sessions/new')}>Schedule session</Button>;
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={Presentation} title="Sessions">
        <Segmented value={when} onChange={(v) => setWhen(String(v))} options={[{ value: 'upcoming', label: 'Upcoming' }, { value: 'past', label: 'Past' }]} />
        <Input allowClear prefix={<Search size={14} className="text-gray-400" />} placeholder="Session, course or place" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
        {add}
      </PageToolbar>
      <Loaded q={list} what="sessions">{(d) => (d.data.length === 0 && !q ? (
        <EmptyState title={when === 'upcoming' ? 'No sessions scheduled' : 'No past sessions'} text="Schedule a session for a published classroom or blended course. Attendance signed here completes the course for those who attended." action={when === 'upcoming' && add} />
      ) : (
        <Table<SessionRow> rowKey="id" size="small" dataSource={d.data} scroll={{ x: 900 }} pagination={{ pageSize: 25, hideOnSinglePage: true, showSizeChanger: false }} className="rounded-lg border border-gray-200 bg-white" columns={[
          { title: 'When', key: 'w', width: 220, render: (_, s) => <span className="text-gray-900">{fmtWhen(s.starts_at, s.ends_at)}</span> },
          { title: 'Session', key: 't', render: (_, s) => <div><Link to={`/lms/classroom/sessions/${s.id}`} className="font-medium text-gray-900 hover:text-blue-700 hover:underline">{s.title}</Link><div className="text-[11px] text-gray-500">{s.session_no} · {s.course.code} {s.course.title}</div></div> },
          { title: 'Trainer', key: 'tr', width: 160, render: (_, s) => s.trainer_name ?? <span className="text-amber-700">Not chosen</span> },
          { title: 'Place', key: 'l', width: 160, render: (_, s) => (s.mode === 'VIRTUAL' ? 'Online' : s.location ?? '—') },
          { title: when === 'past' ? 'Attended' : 'Seats', key: 'n', width: 90, render: (_, s) => <span className="tabular-nums">{when === 'past' ? `${s.attended}/${s.registered}` : `${s.registered}${s.capacity ? `/${s.capacity}` : ''}`}</span> },
          ...(when === 'past' ? [{ title: 'Rating', key: 'r', width: 80, render: (_: unknown, s: SessionRow) => <Rating value={s.rating} /> }] : []),
          { title: 'Status', key: 's', width: 160, render: (_, s) => <Tag status={s.to_close ? 'TO_CLOSE' : s.status} /> },
        ]} />
      ))}</Loaded>
    </PageContainer>
  );
}

// ── Trainers ──
const NEW_TRAINER = { user_id: null as string | null, name: '', organisation: '', qualification: '', experience_years: null as number | null, subjects: [] as string[], course_codes: [] as string[], valid_until: null as string | null, remarks: '' };

export function TrainersPage() {
  const canRun = useHasPermission(PERM.runSessions);
  const canApprove = useHasPermission(PERM.setUp);
  const me = useAuthStore((s) => s.user?.id);
  const list = useManage<{ data: Trainer[] }>('/trainers');
  const [form, setForm] = useState<typeof NEW_TRAINER & { id?: string; external: boolean } | null>(null);
  const [suspend, setSuspend] = useState<Trainer | null>(null);
  const [q, setQ] = useState('');
  const sign = useSignDialog();
  const act = useAct();
  const { run, busy } = useStep();
  const set = (p: Partial<typeof NEW_TRAINER & { external: boolean }>) => setForm((f) => (f ? { ...f, ...p } : f));
  const valid = !!form && (form.external ? !!form.name.trim() : !!form.user_id);
  const save = async () => {
    if (!form) return;
    const { id, external, ...b } = form;
    if (await run({ method: id ? 'put' : 'post', path: id ? `/trainers/${id}` : '/trainers', body: { ...b, user_id: external ? null : b.user_id } }, 'Saved. The trainer now waits for approval by a second person.')) setForm(null);
  };
  const edit = (t: Trainer) => setForm({ id: t.id, external: t.external, user_id: t.user_id, name: t.name, organisation: t.organisation ?? '', qualification: t.qualification ?? '', experience_years: t.experience_years, subjects: t.subjects, course_codes: t.course_codes, valid_until: t.valid_until, remarks: t.remarks ?? '' });
  const add = canRun && <Button type="primary" icon={<Plus size={14} />} onClick={() => setForm({ ...NEW_TRAINER, external: false })}>Add trainer</Button>;
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={UserCheck} title="Trainers"><Input allowClear prefix={<Search size={14} className="text-gray-400" />} placeholder="Name or subject" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />{add}</PageToolbar>
      <Loaded q={list} what="the trainer register">{(d) => (d.data.length === 0 ? (
        <EmptyState title="No trainers yet" text="Keep the qualification of every internal and external trainer here. Only an approved trainer can be put on a session." action={add} />
      ) : (
        <Table<Trainer> rowKey="id" size="small" scroll={{ x: 960 }} className="rounded-lg border border-gray-200 bg-white" pagination={{ pageSize: 25, hideOnSinglePage: true, showSizeChanger: false }}
          dataSource={d.data.filter((t) => `${t.name} ${t.subjects.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()))} columns={[
            { title: 'Trainer', key: 'n', render: (_, t) => <div><span className="font-medium text-gray-900">{t.name}</span><div className="text-[11px] text-gray-500">{t.trainer_no} · {t.external ? `External${t.organisation ? `, ${t.organisation}` : ''}` : 'Employee'}</div></div> },
            { title: 'Qualification', key: 'q', render: (_, t) => <span>{t.qualification ?? '—'}{t.experience_years !== null ? ` · ${t.experience_years} years` : ''}</span> },
            { title: 'Subjects', key: 's', render: (_, t) => t.subjects.join(', ') || '—' },
            { title: 'Valid to', key: 'v', width: 110, render: (_, t) => <span className={t.expired ? 'text-red-700' : ''}>{fmtDate(t.valid_until)}</span> },
            { title: 'Sessions', key: 'c', width: 80, render: (_, t) => <span className="tabular-nums">{t.sessions}</span> },
            { title: 'Rating', key: 'r', width: 70, render: (_, t) => <Rating value={t.rating} /> },
            { title: 'Status', key: 'st', width: 150, render: (_, t) => <span title={t.approved_by_name ? `Approved by ${t.approved_by_name} on ${fmtDate(t.approved_at)}` : undefined}><Tag status={t.status === 'APPROVED' && t.expired ? 'EXPIRED' : t.status} /></span> },
            {
              title: '', key: 'a', width: 200, render: (_, t) => (
                <div className="flex justify-end gap-1">
                  {canApprove && t.status !== 'APPROVED' && t.created_by_id !== me && t.user_id !== me && <Button size="small" type="primary" onClick={() => sign.ask({ title: `Approve ${t.name} as a trainer`, description: 'You confirm that the qualification and experience were checked.', confirmLabel: 'Sign and approve', success: 'Trainer approved', run: (v) => act.mutateAsync({ path: `/trainers/${t.id}/approve`, body: v }) })}>Approve</Button>}
                  {canRun && <Button size="small" onClick={() => edit(t)}>Edit</Button>}
                  {canApprove && t.status === 'APPROVED' && <Button size="small" danger onClick={() => setSuspend(t)}>Suspend</Button>}
                </div>
              ),
            },
          ]} />
      ))}</Loaded>
      <Modal open={!!form} width={820} title={form?.id ? 'Edit trainer' : 'Add trainer'} okText="Save" okButtonProps={{ disabled: !valid, loading: busy }} onCancel={() => setForm(null)} onOk={save} destroyOnHidden>
        {form && (
          <div className="space-y-4 pt-2">
            {!form.id && <Radio.Group value={form.external} onChange={(e) => set({ external: e.target.value, user_id: null })} options={[{ value: false, label: 'Employee' }, { value: true, label: 'External trainer' }]} />}
            <FormGrid>
              {form.external ? <><FormField label="Name" required><Input value={form.name} onChange={(e) => set({ name: e.target.value })} /></FormField><FormField label="Organisation"><Input value={form.organisation} onChange={(e) => set({ organisation: e.target.value })} /></FormField></>
                : <FormField label="Employee" required><PersonPick value={form.user_id} onChange={(v) => set({ user_id: v })} disabled={!!form.id} /></FormField>}
              <FormField label="Qualification"><Input value={form.qualification} onChange={(e) => set({ qualification: e.target.value })} placeholder="e.g. M.Pharm, Quality Assurance" /></FormField>
              <FormField label="Years of experience"><InputNumber min={0} max={60} precision={0} className="!w-full" value={form.experience_years} onChange={(v) => set({ experience_years: v })} /></FormField>
              <FormField label="Approval valid to"><DatePicker className="w-full" format="DD MMM YYYY" value={form.valid_until ? dayjs(form.valid_until) : null} onChange={(d) => set({ valid_until: d ? d.endOf('day').toISOString() : null })} /></FormField>
              <FormField label="Subjects" hint="Type a subject and press Enter."><Select mode="tags" className="w-full" value={form.subjects} onChange={(v) => set({ subjects: v })} placeholder="e.g. GMP, Aseptic practices" /></FormField>
              <FormField label="May teach these courses" hint="Leave empty for any course." wide><MasterPicks kind="courses" byCode value={form.course_codes} onChange={(v) => set({ course_codes: v })} placeholder="Any course" /></FormField>
              <FormField label="Remarks" wide><Input.TextArea rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} /></FormField>
            </FormGrid>
          </div>
        )}
      </Modal>
      <ReasonDialog open={!!suspend} title={`Suspend ${suspend?.name ?? ''}`} intro="A suspended trainer cannot be put on new sessions." okText="Suspend" danger busy={busy} onCancel={() => setSuspend(null)} onOk={async ({ reason }) => { if (await run({ path: `/trainers/${suspend!.id}/suspend`, body: { reason } }, 'Trainer suspended')) setSuspend(null); }} />
      {sign.element}
    </PageContainer>
  );
}

// ── Training done elsewhere ──
const NEW_EXTERNAL = { user_id: null as string | null, title: '', provider: '', completed_at: null as string | null, expires_at: null as string | null, hours: null as number | null, score: null as number | null, remarks: '' };

/** Used by the register here and by "Add outside training" in My training. */
export function ExternalDialog({ open, own, onClose }: { open: boolean; own?: string; onClose: () => void }) {
  const [f, setF] = useState(NEW_EXTERNAL);
  const { run, busy } = useStep();
  const set = (p: Partial<typeof NEW_EXTERNAL>) => setF((x) => ({ ...x, ...p }));
  const user = own ?? f.user_id;
  const save = async () => { if (await run({ path: '/external', body: { ...f, user_id: user } }, (r) => `Recorded as ${r.record_no}. It counts once a second person has verified it.`)) { setF(NEW_EXTERNAL); onClose(); } };
  return (
    <Modal open={open} width={760} title="Add training done elsewhere" okText="Save" okButtonProps={{ disabled: !user || f.title.trim().length < 3 || !f.completed_at, loading: busy }} onCancel={onClose} onOk={save}>
      <div className="pt-2"><FormGrid>
        {!own && <FormField label="Person" required><PersonPick value={f.user_id} onChange={(v) => set({ user_id: v })} /></FormField>}
        <FormField label="Training" required><Input value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. HPLC troubleshooting workshop" /></FormField>
        <FormField label="Provider"><Input value={f.provider} onChange={(e) => set({ provider: e.target.value })} /></FormField>
        <FormField label="Completed on" required><DatePicker className="w-full" format="DD MMM YYYY" disabledDate={(d) => d.isAfter(dayjs().endOf('day'))} value={f.completed_at ? dayjs(f.completed_at) : null} onChange={(d) => set({ completed_at: d ? d.startOf('day').toISOString() : null })} /></FormField>
        <FormField label="Valid to"><DatePicker className="w-full" format="DD MMM YYYY" value={f.expires_at ? dayjs(f.expires_at) : null} onChange={(d) => set({ expires_at: d ? d.endOf('day').toISOString() : null })} /></FormField>
        <FormField label="Hours"><InputNumber min={0} max={10000} className="!w-full" value={f.hours} onChange={(v) => set({ hours: v })} /></FormField>
        <FormField label="Score (%)"><InputNumber min={0} max={100} className="!w-full" value={f.score} onChange={(v) => set({ score: v })} /></FormField>
        <FormField label="Certificate number and remarks" wide><Input.TextArea rows={2} maxLength={2000} value={f.remarks} onChange={(e) => set({ remarks: e.target.value })} /></FormField>
      </FormGrid></div>
    </Modal>
  );
}

export function ExternalPage() {
  const canAssign = useHasPermission(PERM.assign);
  const me = useAuthStore((s) => s.user?.id);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<string | undefined>();
  const list = useManage<{ data: ExternalRecord[] }>('/external');
  const sign = useSignDialog();
  const act = useAct();
  const add = canAssign && <Button type="primary" icon={<Plus size={14} />} onClick={() => setOpen(true)}>Add record</Button>;
  const decide = (r: ExternalRecord, approve: boolean) => sign.ask({ title: approve ? 'Verify this training' : 'Reject this record', description: `${r.person?.name}: ${r.title}. ${approve ? 'You confirm that you saw the certificate or other evidence.' : 'It will not count as training.'}`, confirmLabel: approve ? 'Sign and verify' : 'Sign and reject', danger: !approve, success: approve ? 'Verified' : 'Rejected', run: (v) => act.mutateAsync({ path: `/external/${r.id}/decide`, body: { ...v, approve } }) });
  return (
    <PageContainer noAnimate>
      <PageToolbar icon={FileBadge} title="Outside training"><Select allowClear placeholder="All statuses" style={{ width: 150 }} value={status} onChange={setStatus} options={['PENDING', 'VERIFIED', 'REJECTED'].map((s) => ({ value: s, label: s[0] + s.slice(1).toLowerCase() }))} />{add}</PageToolbar>
      <Loaded q={list} what="outside training">{(d) => (d.data.length === 0 ? (
        <EmptyState title="No outside training recorded" text="Workshops, conferences and courses taken elsewhere belong in the training file too. Employees can add their own from My Training; a second person verifies the evidence." action={add} />
      ) : (
        <Table<ExternalRecord> rowKey="id" size="small" scroll={{ x: 900 }} className="rounded-lg border border-gray-200 bg-white" pagination={{ pageSize: 25, hideOnSinglePage: true, showSizeChanger: false }} dataSource={d.data.filter((r) => !status || r.status === status)} columns={[
          { title: 'Person', key: 'p', width: 220, render: (_, r) => <PersonCell id={r.user_id} person={r.person} link /> },
          { title: 'Training', key: 't', render: (_, r) => <div><span className="text-gray-900">{r.title}</span><div className="text-[11px] text-gray-500">{[r.record_no, r.provider, r.hours ? `${r.hours} hours` : null, r.score !== null ? `${r.score}%` : null].filter(Boolean).join(' · ')}</div>{r.remarks && <div className="text-[11px] text-gray-500">{r.remarks}</div>}</div> },
          { title: 'Completed', key: 'c', width: 110, render: (_, r) => fmtDate(r.completed_at) },
          { title: 'Valid to', key: 'v', width: 110, render: (_, r) => fmtDate(r.expires_at) },
          { title: 'Status', key: 's', width: 130, render: (_, r) => <div title={r.verify_note ?? undefined}><Tag status={r.status} />{r.verified_by_name && <div className="text-[11px] text-gray-500">{r.verified_by_name}</div>}</div> },
          { title: '', key: 'a', width: 160, render: (_, r) => (canAssign && r.status === 'PENDING' && r.created_by_id !== me && r.user_id !== me ? <div className="flex justify-end gap-1"><Button size="small" type="primary" onClick={() => decide(r, true)}>Verify</Button><Button size="small" onClick={() => decide(r, false)}>Reject</Button></div> : null) },
        ]} />
      ))}</Loaded>
      <ExternalDialog open={open} onClose={() => setOpen(false)} />
      {sign.element}
    </PageContainer>
  );
}
