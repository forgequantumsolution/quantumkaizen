// One person's training file: what an inspector asks to see, on one page that prints.
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from 'antd';
import { Printer } from 'lucide-react';
import { DueDate, Field, Fields, Section, fmtDate, fmtDateTime } from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import { COURSE_TYPE, useManage, type TrainingFile } from './api';
import { Loaded, RecordPage, Tag, Tiles } from './parts';

function List({ title, heads, rows, empty }: { title: string; heads: string[]; rows: { key: string; cells: ReactNode[] }[]; empty: string }) {
  return (
    <Section title={`${title}${rows.length ? ` (${rows.length})` : ''}`} className="print:break-inside-auto">
      {rows.length === 0 ? <p className="text-[13px] text-gray-500">{empty}</p> : (
        <div className="overflow-x-auto"><table className="w-full text-left text-[13px]">
          <thead><tr className="border-b border-gray-200 text-[11px] text-gray-500">{heads.map((h) => <th key={h} scope="col" className="whitespace-nowrap py-1.5 pr-4 font-medium">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.key} className="border-b border-gray-100 align-top last:border-0">{r.cells.map((c, i) => <td key={i} className="py-2 pr-4 text-gray-900">{c}</td>)}</tr>)}</tbody>
        </table></div>
      )}
    </Section>
  );
}
const Two = ({ a, b }: { a: ReactNode; b: ReactNode }) => <div>{a}<div className="text-[11px] text-gray-500">{b}</div></div>;

export default function TrainingFilePage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const mine = useAuthStore((s) => s.user?.id) === id;
  const q = useManage<TrainingFile>(`/people/${id}/file`);
  return (
    <Loaded q={q} what="the training file">{(f) => (
      <RecordPage back={mine ? 'My training' : 'Training files'} backTo={mine ? '/lms/my' : '/lms/people/team'} title={`Training file: ${f.person.name}`} sub={`As of ${fmtDateTime(f.as_of)}`} actions={<Button icon={<Printer size={14} />} onClick={() => window.print()}>Print</Button>}>
        <Section title="Employee"><Fields>
          <Field label="Employee ID">{f.person.employee_id}</Field><Field label="Designation">{f.person.designation}</Field><Field label="Department">{f.person.department}</Field><Field label="Site">{f.person.site}</Field><Field label="Manager">{f.person.manager}</Field><Field label="Joined">{fmtDate(f.person.join_date)}</Field>
          {f.trainer && <Field label="Trainer register">{f.trainer.trainer_no} <Tag status={f.trainer.status} /></Field>}
        </Fields></Section>
        <Tiles items={[{ key: 'a', label: 'Assigned', value: f.summary.assigned }, { key: 'c', label: 'Completed', value: f.summary.completed }, { key: 'o', label: 'Open', value: f.summary.open }, { key: 'l', label: 'Overdue', value: f.summary.overdue, tone: 'bad' }, { key: 'h', label: 'Hours of outside training', value: f.summary.hours_external }]} />
        <List title="Job descriptions" heads={['Job', 'Given', 'Accepted', 'Status']} empty="No job description was given." rows={f.jobs.map((j) => ({ key: j.id, cells: [<Two a={<Link to={`/lms/people/jobs/${j.job_id}`} className="hover:text-blue-700 hover:underline">{j.title}</Link>} b={`${j.code} version ${j.version}`} />, fmtDate(j.assigned_at), fmtDate(j.accepted_at), <Two a={<Tag status={j.status === 'ASSIGNED' ? 'TO_ACCEPT' : j.status} />} b={j.end_reason} />] }))} />
        <List title="Induction" heads={['Induction', 'Completed', 'Signed by', 'Status']} empty="No induction is recorded." rows={f.inductions.map((i) => ({ key: i.id, cells: [<Two a={<Link to={`/lms/people/inductions/${i.id}`} className="hover:text-blue-700 hover:underline">{i.name}</Link>} b={i.induction_no} />, fmtDate(i.completed_at), i.completed_by_name ?? '—', <Tag status={i.status} />] }))} />
        <List title="Courses" heads={['Course', 'Due', 'Completed', 'Score', 'Valid to', 'Status']} empty="No course is assigned." rows={f.courses.map((c) => ({
          key: c.id, cells: [<Two a={c.title} b={`${c.code} v${c.version} · ${COURSE_TYPE[c.type]}`} />, <DueDate date={c.due_date} done={!!c.completed_at || c.status === 'WAIVED'} />, fmtDate(c.completed_at), c.score === null ? '—' : `${c.score}%`, fmtDate(c.valid_until),
            <Two a={<Tag status={c.status} />} b={c.waiver_reason ? `${c.waived_by_name ?? ''}: ${c.waiver_reason}` : c.certificate_id ? (mine ? <button type="button" className="text-blue-600 hover:underline" onClick={() => nav(`/lms/certificate/${c.certificate_id}`)}>{c.certificate}</button> : c.certificate) : null} />],
        }))} />
        {f.earlier.length > 0 && <List title="Earlier completions" heads={['Course', 'Completed', 'Score', 'Was valid to', 'Record']} empty="" rows={f.earlier.map((r) => ({ key: r.id, cells: [<Two a={r.title} b={`${r.code} v${r.version} · time ${r.cycle}`} />, fmtDate(r.completed_at), r.score === null ? '—' : `${r.score}%`, fmtDate(r.valid_until), r.record_no] }))} />}
        <List title="Classroom sessions" heads={['Session', 'Date', 'Trainer', 'Attendance']} empty="No classroom session yet." rows={f.sessions.map((s) => ({ key: s.id, cells: [<Two a={<Link to={`/lms/classroom/sessions/${s.id}`} className="hover:text-blue-700 hover:underline">{s.title}</Link>} b={s.session_no} />, fmtDate(s.starts_at), s.trainer ?? '—', <><Tag status={s.status} />{s.score !== null && ` ${s.score}%`}</>] }))} />
        <List title="On-the-job qualifications" heads={['Task', 'Qualified', 'Valid to', 'Status']} empty="No on-the-job qualification yet." rows={f.on_the_job.map((o) => ({ key: o.id, cells: [<Two a={<Link to={`/lms/ojt/qualifications/${o.id}`} className="hover:text-blue-700 hover:underline">{o.title}</Link>} b={o.qualification_no} />, fmtDate(o.qualified_at), fmtDate(o.expires_at), <Tag status={o.status} />] }))} />
        <List title="Outside training" heads={['Training', 'Completed', 'Hours', 'Valid to', 'Status']} empty="No outside training is recorded." rows={f.external.map((e) => ({ key: e.id, cells: [<Two a={e.title} b={[e.record_no, e.provider].filter(Boolean).join(' · ')} />, fmtDate(e.completed_at), e.hours ?? '—', fmtDate(e.valid_until), <Two a={<Tag status={e.status} />} b={e.verified_by_name} />] }))} />
        {f.effectiveness.length > 0 && <List title="Effectiveness checks" heads={['Training', 'Method', 'Checked', 'Result']} empty="" rows={f.effectiveness.map((e) => ({ key: e.id, cells: [<Two a={e.title} b={e.check_no} />, e.method ?? '—', <Two a={fmtDate(e.evaluated_at)} b={e.evaluated_by_name} />, <Tag status={e.status} />] }))} />}
      </RecordPage>
    )}</Loaded>
  );
}
