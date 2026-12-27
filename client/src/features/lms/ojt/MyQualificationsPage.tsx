// My qualifications: what I must qualify for, how far I am (n of N
// observations), and what is waiting for me to acknowledge.
import { Link, useNavigate } from 'react-router-dom';
import { Button, Table } from 'antd';
import { BadgeCheck, ChevronRight, PenLine } from 'lucide-react';
import { DueDate, ErrorState, Loading, Section, StatusTag, fmtDate } from '@/components/record/RecordParts';
import { KIND, useMyQualifications, type QualificationRow } from './api';
import { EmptyState, GxpTag, OjtStatusTag, ProgressBars } from './parts';

const OPEN = ['NOT_STARTED', 'PREREQUISITES_PENDING', 'IN_TRAINING', 'AWAITING_ASSESSMENT'];

/** What the person should do next on a record, in a few words. */
const nextStep = (r: QualificationRow): string => {
  if (r.status === 'NOT_STARTED') return 'Start the qualification';
  if (r.status === 'PREREQUISITES_PENDING') return 'Complete the prerequisites';
  if (r.status === 'IN_TRAINING') return r.progress.awaitingAck ? 'Acknowledge your observation' : r.progress.observationsLeft ? 'Perform under supervision' : 'Demonstrate on your own';
  if (r.status === 'AWAITING_ASSESSMENT') return 'Waiting for the assessor';
  if (r.status === 'QUALIFIED') return r.days_to_expiry !== null && r.days_to_expiry <= 60 ? 'Start the requalification' : '';
  return 'Requalify';
};

export default function MyQualificationsPage() {
  const nav = useNavigate();
  const { data, isLoading, isError, error, refetch } = useMyQualifications();
  if (isLoading) return <Loading label="Loading your qualifications" />;
  if (isError || !data) return <ErrorState error={error} what="Your qualifications" onRetry={() => refetch()} />;

  const open = data.data.filter((r) => OPEN.includes(r.status));
  const held = data.data.filter((r) => !OPEN.includes(r.status));
  const nothing = !data.data.length && !data.not_assigned.length;

  if (nothing) {
    return <EmptyState title="No task qualifications yet" text="When a task is assigned to you, or required for your role or department, it appears here with your progress." action={<Link to="/lms/ojt/tasks"><Button>See the task catalogue</Button></Link>} />;
  }

  return (
    <div className="space-y-4 pb-6">
      {data.to_acknowledge.length > 0 && (
        <Section title={`Waiting for your acknowledgement (${data.to_acknowledge.length})`}>
          <ul className="-my-2 divide-y divide-gray-100">
            {data.to_acknowledge.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 py-2 text-[13px]">
                <StatusTag tone={o.result === 'PASS' ? 'good' : 'bad'}>{o.result === 'PASS' ? 'Passed' : 'Not passed'}</StatusTag>
                <span className="min-w-0 flex-1"><span className="font-medium text-gray-900">{o.task_title}</span><span className="text-gray-500"> · {KIND[o.kind] ?? o.kind} {o.seq} on {fmtDate(o.performed_at)}, recorded by {o.trainer_name}</span></span>
                <Link to={`/lms/ojt/qualifications/${o.qualification_id}?ack=${o.id}`}><Button size="small" type="primary" icon={<PenLine size={12} />}>Review and acknowledge</Button></Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {data.not_assigned.length > 0 && (
        <Section title="Required for your role or department, not yet assigned">
          <ul className="space-y-1.5 text-[13px] text-gray-800">
            {data.not_assigned.map((t) => <li key={t.task_id} className="flex flex-wrap items-center gap-2"><span className="font-medium">{t.task_title}</span><span className="text-gray-500">{t.task_code}</span>{t.gxp_critical && <GxpTag />}</li>)}
          </ul>
          <p className="mt-2 text-[12px] text-gray-500">Ask your supervisor or the training coordinator to assign these to you.</p>
        </Section>
      )}

      <Section title={`In progress (${open.length})`}>
        {open.length === 0 ? <p className="text-[13px] text-gray-500">Nothing in progress.</p> : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {open.map((r) => (
              <Link key={r.id} to={`/lms/ojt/qualifications/${r.id}`} className="group block rounded-lg border border-gray-200 p-3 hover:border-blue-300 hover:bg-blue-50/30">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-gray-900">{r.task_title}</div>
                    <div className="mt-0.5 text-[11px] text-gray-500">{r.qualification_no} · {r.task_code} v{r.task_version}{r.cycle > 1 ? ' · requalification' : ''}</div>
                  </div>
                  <OjtStatusTag status={r.status} />
                </div>
                <div className="mt-3"><ProgressBars p={r.progress} /></div>
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                  {r.gxp_critical && <GxpTag />}
                  {r.due_date && <span className="text-gray-600">Due <DueDate date={r.due_date} late={r.overdue} /></span>}
                  <span className="ml-auto inline-flex items-center gap-0.5 font-medium text-blue-700">{nextStep(r)}<ChevronRight size={13} /></span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Section>

      <Section title={`Qualifications held and ended (${held.length})`}>
        <div className="-m-4 overflow-x-auto">
          <Table<QualificationRow>
            size="small" rowKey="id" dataSource={held} pagination={false} locale={{ emptyText: 'No qualification granted yet.' }}
            onRow={(r) => ({ onClick: () => nav(`/lms/ojt/qualifications/${r.id}`), className: 'cursor-pointer' })}
            columns={[
              { title: 'Task', render: (_, r) => <span className="inline-flex items-center gap-2"><BadgeCheck size={14} className={r.status === 'QUALIFIED' ? 'text-emerald-600' : 'text-gray-300'} /><span className="font-medium text-gray-900">{r.task_title}</span></span> },
              { title: 'Record', dataIndex: 'qualification_no', width: 150 },
              { title: 'Status', width: 140, render: (_, r) => <OjtStatusTag status={r.status} /> },
              { title: 'Qualified', width: 120, render: (_, r) => fmtDate(r.qualified_at) },
              { title: 'Valid until', width: 220, render: (_, r) => (r.status === 'QUALIFIED' ? (r.expires_at ? <DueDate date={r.expires_at} /> : 'No expiry') : fmtDate(r.expires_at)) },
              { title: 'Next step', width: 190, render: (_, r) => nextStep(r) && <span className="font-medium text-blue-700">{nextStep(r)}</span> },
            ]}
          />
        </div>
      </Section>
    </div>
  );
}
