// Trainer queue: observations I can record, acknowledgements I am waiting
// for, and assessments I can make.
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Table, Tabs } from 'antd';
import { DueDate, ErrorState, Loading, StatusTag, fmtDate } from '@/components/record/RecordParts';
import { KIND, useTrainerQueue, type PendingObservation, type QualificationRow } from './api';
import { EmptyState, GxpTag, ProgressBars } from './parts';

const person = { title: 'Person', render: (_: unknown, r: QualificationRow) => <div><div className="font-medium text-gray-900">{r.user_name}</div><div className="text-[11px] text-gray-500">{r.department_name ?? 'No department'}</div></div> };
const task = { title: 'Task', render: (_: unknown, r: QualificationRow) => <div className="flex flex-wrap items-center gap-2"><span>{r.task_title}</span>{r.gxp_critical && <GxpTag />}</div> };

export default function TrainerQueuePage() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data, isLoading, isError, error, refetch } = useTrainerQueue();
  if (isLoading) return <Loading label="Loading the trainer queue" />;
  if (isError || !data) return <ErrorState error={error} what="The trainer queue" onRetry={() => refetch()} />;

  const open = (r: { id: string }) => ({ onClick: () => nav(`/lms/ojt/qualifications/${r.id}`), className: 'cursor-pointer' });
  const count = (n: number) => <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ${n ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>{n}</span>;
  const tabs = [
    ...(data.can_train ? [{
      key: 'record',
      label: <span>Observations to record{count(data.to_record.length)}</span>,
      children: data.to_record.length === 0
        ? <EmptyState title="No one is waiting to be observed" text="People in training appear here when you are a named trainer for their task, hold a role allowed to train it, or are qualified for it yourself." />
        : (
          <Table<QualificationRow> size="small" rowKey="id" dataSource={data.to_record} pagination={{ pageSize: 25, hideOnSinglePage: true }} onRow={open} scroll={{ x: 900 }}
            columns={[
              person, task,
              { title: 'Progress', width: 200, render: (_, r) => <ProgressBars p={r.progress} compact /> },
              { title: 'Next', width: 190, render: (_, r) => (r.progress.observationsLeft ? 'Supervised observation' : 'Independent demonstration') },
              { title: 'Due', width: 220, render: (_, r) => <DueDate date={r.due_date} late={r.overdue} /> },
            ]} />
        ),
    }] : []),
    {
      key: 'ack',
      label: <span>Waiting for the trainee{count(data.awaiting_acknowledgement.length)}</span>,
      children: data.awaiting_acknowledgement.length === 0
        ? <EmptyState title="Nothing is waiting" text="Every observation you recorded has been acknowledged by the trainee." />
        : (
          <Table<PendingObservation> size="small" rowKey="id" dataSource={data.awaiting_acknowledgement} pagination={{ pageSize: 25, hideOnSinglePage: true }} scroll={{ x: 800 }}
            onRow={(o) => ({ onClick: () => nav(`/lms/ojt/qualifications/${o.qualification_id}`), className: 'cursor-pointer' })}
            columns={[
              { title: 'Person', dataIndex: 'user_name', render: (v: string) => <span className="font-medium text-gray-900">{v}</span> },
              { title: 'Task', dataIndex: 'task_title' },
              { title: 'Performance', render: (_, o) => `${KIND[o.kind] ?? o.kind} ${o.seq}` },
              { title: 'Result', width: 110, render: (_, o) => <StatusTag tone={o.result === 'PASS' ? 'good' : 'bad'}>{o.result === 'PASS' ? 'Passed' : 'Not passed'}</StatusTag> },
              { title: 'Recorded', width: 120, render: (_, o) => fmtDate(o.trainer_signed_at) },
              { title: 'Waiting', width: 110, render: (_, o) => <span className={(o.days_waiting ?? 0) >= 3 ? 'font-semibold text-red-700' : 'text-gray-700'}>{o.days_waiting === 0 ? 'Today' : `${o.days_waiting} ${o.days_waiting === 1 ? 'day' : 'days'}`}</span> },
            ]} />
        ),
    },
    ...(data.can_assess ? [{
      key: 'assess',
      label: <span>Assessments to make{count(data.to_assess.length)}</span>,
      children: data.to_assess.length === 0
        ? <EmptyState title="No assessment is waiting" text="A record comes here when every required observation is passed and acknowledged." />
        : (
          <Table<QualificationRow> size="small" rowKey="id" dataSource={data.to_assess} pagination={{ pageSize: 25, hideOnSinglePage: true }} onRow={open} scroll={{ x: 800 }}
            columns={[
              person, task,
              { title: 'Record', dataIndex: 'qualification_no', width: 150 },
              { title: 'Progress', width: 200, render: (_, r) => <ProgressBars p={r.progress} compact /> },
              { title: 'Due', width: 220, render: (_, r) => <DueDate date={r.due_date} late={r.overdue} /> },
            ]} />
        ),
    }] : []),
  ];
  const active = tabs.some((t) => t.key === params.get('tab')) ? params.get('tab')! : tabs[0]!.key;

  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 pb-3">
      <Tabs size="small" activeKey={active} onChange={(k) => setParams({ tab: k }, { replace: true })} items={tabs} />
    </div>
  );
}
