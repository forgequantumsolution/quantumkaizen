// A recall record: header with number, status and next actions; the stage
// stepper; then Details, Batches & distribution, Linked records, Attachments,
// Signatures and History. A mock recall is the same page, labelled as an exercise.
import { useState } from 'react';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Alert, Button, Empty, Popconfirm, Table, Tabs } from 'antd';
import toast from 'react-hot-toast';
import { ArrowLeft, CheckCircle2, FileText, PackageX, Pencil, Plus, ShieldAlert } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { apiError } from '@/components/record/recordApi';
import {
  AttachmentsPanel, DueDate, ErrorState, Field, Fields, HistoryPanel, LinkedRecordsPanel, Loading, MoveButtons, ReasonModal, Section, SignaturesPanel,
  StageStepper, StatusTag, fmtDate, fmtDateTime, fmtQty, words, type LinkKind,
} from '@/components/record/RecordParts';
import { useAuthStore } from '@/stores/authStore';
import MockBanner, { MockTag } from './components/MockBanner';
import RecallFormDrawer from './components/RecallFormDrawer';
import RecallDialogs, { type RecallDialog } from './components/RecallDialogs';
import ReconciliationTable from './components/ReconciliationTable';
import {
  CLASS_HINT, CLASS_LABEL, CLASS_TONE, DEPTH_LABEL, LEVEL_LABEL, RESULT_TONE, STAGES, STATUS, TRIGGER_LABEL, TYPE_LABEL, fmtHours, useRecall, useRecallAction,
  type AuthorityNotification, type DistributionLine, type EffectivenessCheck, type RecallBatch, type RecallReturn,
} from './api';

const TICKET_KINDS: LinkKind[] = [
  { value: 'DEVIATION', label: 'Deviation', entityType: 'TICKET', lookupUrl: '/recalls/lookups/tickets' },
  { value: 'CAPA', label: 'CAPA', entityType: 'TICKET', lookupUrl: '/recalls/lookups/tickets' },
  { value: 'OTHER', label: 'Other quality record', entityType: 'TICKET', lookupUrl: '/recalls/lookups/tickets' },
];
const COMPLAINT_KIND: LinkKind = { value: 'COMPLAINT', label: 'Market complaint', entityType: 'COMPLAINT', lookupUrl: '/recalls/lookups/complaints' };

const FORWARD: Record<string, string> = { INITIATED: 'NOTIFYING', NOTIFYING: 'RETRIEVING', RETRIEVING: 'EFFECTIVENESS_CHECK', EFFECTIVENESS_CHECK: 'CLOSED' };
const moveNote = (to: string, from: string, mock: boolean): string | undefined => {
  if (to === 'NOTIFYING' && from === 'INITIATED') return `Signing records the decision to recall. The class, depth, type and health hazard assessment are locked after this.${mock ? ' This is a mock recall: the signature is recorded against the exercise.' : ''}`;
  if (to === 'CANCELLED') return 'Signing records the decision that no recall is needed. The record is kept and marked cancelled.';
  if (to === 'CLOSED') return 'Closing locks the recall. Your signature is recorded with your name, the time and the reason.';
  if (to === 'EFFECTIVENESS_CHECK' && from === 'CLOSED') return 'The recall is opened again at the effectiveness check and can be edited.';
  return undefined;
};

type Withdraw = { kind: 'line'; row: DistributionLine } | { kind: 'return'; row: RecallReturn };

export default function RecallDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'details';
  const { data: r, isLoading, isError, error, refetch } = useRecall(id);
  const action = useRecallAction(id);
  const [dialog, setDialog] = useState<RecallDialog | null>(null);
  const [editing, setEditing] = useState(false);
  const [withdraw, setWithdraw] = useState<Withdraw | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const back = <Link to="/recalls/list" className="inline-flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:text-gray-900 print:hidden"><ArrowLeft size={14} /> Recalls</Link>;
  if (isLoading) return <PageContainer>{back}<Loading label="Loading the recall" /></PageContainer>;
  if (isError || !r) return <PageContainer>{back}<ErrorState error={error} what="The recall" onRetry={() => refetch()} /></PageContainer>;

  const base = `/recalls/${r.id}`;
  const open = r.status !== 'CLOSED' && r.status !== 'CANCELLED';
  const run = (v: Parameters<typeof action.mutate>[0], ok: string, done?: () => void) =>
    action.mutate(v, { onSuccess: () => { toast.success(ok); done?.(); }, onError: (e) => toast.error(apiError(e, 'The change could not be saved.')) });
  const add = (d: RecallDialog, label: string, primary = false) => <Button size="small" type={primary ? 'primary' : 'default'} icon={<Plus size={13} />} onClick={() => setDialog(d)}>{label}</Button>;
  const edit = (d: RecallDialog, label = 'Edit') => <Button size="small" icon={<Pencil size={12} />} onClick={() => setDialog(d)}>{label}</Button>;
  const num = (v: number) => <span className="tabular-nums">{fmtQty(v)}</span>;
  const liveLines = r.distributions.filter((d) => !d.is_withdrawn);
  const liveSelected = selected.filter((s) => liveLines.some((d) => d.id === s));
  const overall = r.reconciliation.overall;
  const linkKinds = hasPermission('complaint.read') ? [...TICKET_KINDS, COMPLAINT_KIND] : TICKET_KINDS;
  const empty = (text: string, cta?: React.ReactNode) => <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text}>{cta}</Empty>;

  const details = (
    <div className="space-y-4">
      <Section title="Recall" aside={r.editable.details && <Button size="small" icon={<Pencil size={12} />} onClick={() => setEditing(true)}>Edit</Button>}>
        <Fields>
          <Field label="Title" wide>{r.title}</Field>
          <Field label="Product">{r.product_name}{!r.product_id && <span className="ml-1.5 text-[11px] text-gray-500">(typed, not in the product list)</span>}</Field>
          <Field label="Started">{fmtDate(r.initiated_at)}</Field>
          <Field label="Triggered by">{[TRIGGER_LABEL[r.trigger_type] ?? words(r.trigger_type), r.trigger_reference].filter(Boolean).join(' · ')}</Field>
          <Field label="Class">{r.recall_class ? <span title={CLASS_HINT[r.recall_class]}><StatusTag tone={CLASS_TONE[r.recall_class] ?? 'neutral'}>{CLASS_LABEL[r.recall_class]}</StatusTag></span> : <span className="text-gray-500">Not set</span>}</Field>
          <Field label="Depth">{r.depth ? DEPTH_LABEL[r.depth] ?? words(r.depth) : <span className="text-gray-500">Not set</span>}</Field>
          <Field label="Type">{r.recall_type ? TYPE_LABEL[r.recall_type] ?? words(r.recall_type) : <span className="text-gray-500">Not set</span>}</Field>
          <Field label="Site">{r.site_name}</Field>
          <Field label="Recorded by">{r.created_by_name && `${r.created_by_name} on ${fmtDate(r.created_at)}`}</Field>
          <Field label="Reason for the recall" wide>{r.reason}</Field>
          <Field label="Health hazard assessment" wide>{r.health_hazard_summary ?? <span className="text-gray-500">Not written yet. It is needed before the recall decision can be signed.</span>}</Field>
        </Fields>
        {!r.editable.details && open && <p className="mt-3 text-[12px] text-gray-500">The class, depth, type and health hazard assessment were locked when the recall decision was signed.</p>}
      </Section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Section title="Coordination" aside={r.editable.coordination && edit({ kind: 'coordination' })}>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            <Field label="Recall coordinator">{r.coordinator_name ?? <span className="text-gray-500">Not assigned</span>}</Field>
            <Field label="Target completion"><DueDate date={r.target_completion_at} late={r.overdue} done={!open} /></Field>
            <Field label="Markets affected">{r.markets}</Field>
            <Field label="Time to trace" >{r.trace_completed_at ? `${fmtHours(r.time_to_trace_hours)} (list confirmed ${fmtDateTime(r.trace_completed_at)})` : <span className="text-gray-500">Distribution list not yet confirmed complete</span>}</Field>
          </dl>
        </Section>
        <Section title="Decision">
          {r.decided_at ? (
            <dl className="grid grid-cols-1 gap-y-3">
              <Field label={r.status === 'CANCELLED' ? 'Decided that no recall is needed' : 'Recall decided'}>{`${fmtDateTime(r.decided_at)}${r.decided_by_name ? ` by ${r.decided_by_name}` : ''} (signed)`}</Field>
              <Field label="Rationale">{r.status === 'CANCELLED' ? r.cancel_reason ?? r.decision_rationale : r.decision_rationale}</Field>
            </dl>
          ) : <p className="text-sm text-gray-600">Not decided yet. The decision to recall, or that no recall is needed, is signed by the person holding the decision permission.</p>}
        </Section>
      </div>

      <Section title="Closure" aside={<>{r.editable.closure && edit({ kind: 'closure' }, r.closure_summary ? 'Edit' : 'Write closure summary')}{r.status !== 'INITIATED' && <Link to={`${base}/report`}><Button size="small" icon={<FileText size={12} />}>{r.status === 'CLOSED' ? 'Closure report' : 'Report so far'}</Button></Link>}</>}>
        <Fields>
          <Field label="Closed">{r.status === 'CLOSED' ? `${fmtDateTime(r.closed_at)}${r.closed_by_name ? ` by ${r.closed_by_name}` : ''} (signed)` : <span className="text-gray-500">Not closed</span>}</Field>
          <Field label="Accounted for">{overall ? `${overall.accounted_pct === null ? '—' : `${overall.accounted_pct}%`} of ${fmtQty(overall.distributed)} ${overall.unit ?? ''} distributed` : r.accounted_pct !== null ? `${r.accounted_pct}%` : '—'}</Field>
          <Field label="Closure summary" wide>{r.closure_summary ?? <span className="text-gray-500">Not written yet. It is needed before the recall can be closed.</span>}</Field>
          {(r.unaccounted_justification || r.reconciliation.batches.some((b) => b.unaccounted > 0)) && <Field label="Justification for stock not accounted for" wide>{r.unaccounted_justification ?? <span className="text-gray-500">Not written yet. It is needed before closure while any distributed stock is not accounted for.</span>}</Field>}
        </Fields>
        {r.reopened_at && <p className="mt-3 text-[12px] text-gray-600">Reopened on {fmtDate(r.reopened_at)}: {r.reopen_reason}</p>}
      </Section>
    </div>
  );

  const batchesTab = (
    <div className="space-y-4">
      <Section title="Reconciliation">
        <ReconciliationTable reconciliation={r.reconciliation} />
      </Section>

      <Section title={`Affected batches (${r.batches.length})`} aside={r.editable.batches && add({ kind: 'batch' }, 'Add batch')}>
        {r.batches.length === 0 ? empty('No batches yet. Add each batch covered by the recall, with the quantity made and distributed.', r.editable.batches && add({ kind: 'batch' }, 'Add batch', true)) : (
          <Table<RecallBatch>
            size="small" rowKey="id" pagination={false} dataSource={r.batches} scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Batch', render: (_, b) => <span className="font-medium text-gray-900">{b.batch_no}{!b.batch_id && <span className="ml-1.5 text-[11px] font-normal text-gray-500">(typed)</span>}</span> },
              { title: 'Expiry', render: (_, b) => fmtDate(b.expiry_date) },
              { title: 'Manufactured', dataIndex: 'qty_manufactured', align: 'right', render: num },
              { title: 'Distributed', dataIndex: 'qty_distributed', align: 'right', render: num },
              { title: 'In stock', dataIndex: 'qty_in_stock', align: 'right', render: num },
              { title: 'Unit', dataIndex: 'unit' },
              { title: 'Consignees', dataIndex: 'lines', align: 'right' },
              { title: 'Remarks', dataIndex: 'remarks', render: (v: string | null) => v ?? '—' },
              ...(r.editable.batches ? [{
                title: '', width: 150, render: (_: unknown, b: RecallBatch) => (
                  <span className="whitespace-nowrap">
                    <Button size="small" type="link" onClick={() => setDialog({ kind: 'batch', row: b })}>Edit</Button>
                    {b.lines === 0 && (
                      <Popconfirm title={`Remove batch ${b.batch_no}?`} description="It has no consignees. The removal is recorded in the history." okText="Remove" okButtonProps={{ danger: true }} onConfirm={() => run({ method: 'delete', path: `/batches/${b.id}` }, 'Batch removed')}>
                        <Button size="small" type="link" danger disabled={action.isPending}>Remove</Button>
                      </Popconfirm>
                    )}
                  </span>
                ),
              }] : []),
            ]}
          />
        )}
      </Section>

      <Section
        title={`Distribution list (${liveLines.length} ${liveLines.length === 1 ? 'consignee' : 'consignees'})`}
        aside={<>
          {r.editable.notifications && liveSelected.length > 0 && <>
            <Button size="small" onClick={() => setDialog({ kind: 'notify', lineIds: liveSelected, mode: 'sent' })}>Record notification sent ({liveSelected.length})</Button>
            <Button size="small" onClick={() => setDialog({ kind: 'notify', lineIds: liveSelected, mode: 'acknowledged' })}>Record acknowledgement ({liveSelected.length})</Button>
          </>}
          {r.editable.distribution && r.batches.length > 0 && <>{add({ kind: 'line' }, 'Add consignee')}<Button size="small" onClick={() => setDialog({ kind: 'lines' })}>Paste a list</Button></>}
        </>}
      >
        {r.trace_completed_at ? (
          <p className="mb-3 flex items-center gap-1.5 text-[13px] text-emerald-800"><CheckCircle2 size={15} aria-hidden />List confirmed complete on {fmtDateTime(r.trace_completed_at)}{r.trace_completed_by_name ? ` by ${r.trace_completed_by_name}` : ''}. Time to trace: <b>{fmtHours(r.time_to_trace_hours)}</b>.</p>
        ) : r.editable.distribution && liveLines.length > 0 ? (
          <Alert
            className="mb-3" type="info" showIcon
            message="When every consignee is listed, confirm that the list is complete."
            description={`This records the time taken to trace the ${r.batches.length === 1 ? 'batch' : 'batches'}, measured from the start of the recall. It cannot be undone, and retrieval cannot start without it.`}
            action={
              <Popconfirm title="Confirm the distribution list is complete?" description="The time to trace is recorded now and cannot be changed." okText="Confirm" onConfirm={() => run({ method: 'post', path: '/distributions/trace-complete' }, 'Distribution list confirmed complete')}>
                <Button size="small" type="primary" loading={action.isPending}>Confirm list complete</Button>
              </Popconfirm>
            }
          />
        ) : null}
        {r.distributions.length === 0 ? empty(r.batches.length === 0 ? 'Add the affected batches first, then list who received them.' : 'No consignees yet. Add each customer that received the affected batches, or paste the list from a spreadsheet.', r.editable.distribution && r.batches.length > 0 && add({ kind: 'line' }, 'Add consignee', true)) : (
          <Table<DistributionLine>
            size="small" rowKey="id" dataSource={r.distributions} scroll={{ x: 'max-content' }}
            pagination={r.distributions.length > 25 ? { pageSize: 25, showSizeChanger: false } : false}
            rowClassName={(d) => (d.is_withdrawn ? 'opacity-50' : '')}
            rowSelection={r.editable.notifications ? { selectedRowKeys: liveSelected, onChange: (keys) => setSelected(keys as string[]), getCheckboxProps: (d) => ({ disabled: d.is_withdrawn }) } : undefined}
            columns={[
              { title: 'Consignee', render: (_, d) => <div><span className="font-medium text-gray-900">{d.consignee_name}</span>{d.is_withdrawn && <span className="ml-2 text-[11px] text-gray-600" title={d.withdrawn_reason ?? undefined}>Withdrawn: {d.withdrawn_reason}</span>}<div className="text-[12px] text-gray-500">{[d.consignee_type && words(d.consignee_type), d.country, d.contact].filter(Boolean).join(' · ')}</div></div> },
              { title: 'Batch', dataIndex: 'batch_no' },
              { title: 'Shipped', align: 'right', render: (_, d) => <span className="tabular-nums">{fmtQty(d.qty_shipped)} {d.unit}</span> },
              { title: 'Notified', render: (_, d) => (d.notified_at ? `${fmtDate(d.notified_at)}${d.notify_channel ? ` · ${words(d.notify_channel)}` : ''}` : d.is_withdrawn ? '—' : <StatusTag tone="warn">Not notified</StatusTag>) },
              { title: 'Acknowledged', render: (_, d) => (d.acknowledged_at ? fmtDate(d.acknowledged_at) : d.is_withdrawn || !d.notified_at ? '—' : <StatusTag tone="warn">Awaiting</StatusTag>) },
              { title: 'Returned', dataIndex: 'returned', align: 'right', render: num },
              { title: 'Destroyed', dataIndex: 'destroyed', align: 'right', render: num },
              { title: 'Outstanding', align: 'right', render: (_, d) => (d.is_withdrawn ? '—' : <span className={`tabular-nums ${d.outstanding > 0 ? 'font-semibold text-gray-900' : 'text-gray-600'}`}>{fmtQty(d.outstanding)}{d.over_returned > 0 && <span className="ml-1 text-[11px] font-normal text-amber-800">(+{fmtQty(d.over_returned)} over)</span>}</span>) },
              {
                title: '', width: 220, render: (_, d) => d.is_withdrawn ? null : (
                  <span className="whitespace-nowrap">
                    {r.editable.returns && <Button size="small" type="link" onClick={() => setDialog({ kind: 'return', lineId: d.id })}>Record return</Button>}
                    {r.editable.distribution && <Button size="small" type="link" onClick={() => setDialog({ kind: 'line', row: d })}>Edit</Button>}
                    {r.editable.distribution && <Button size="small" type="link" danger onClick={() => setWithdraw({ kind: 'line', row: d })}>Withdraw</Button>}
                  </span>
                ),
              },
            ]}
          />
        )}
        {r.editable.notifications && liveLines.length > 0 && liveSelected.length === 0 && <p className="mt-2 text-[12px] text-gray-500">Tick consignees to record a notification or an acknowledgement for several at once.</p>}
      </Section>

      <Section title={`Returns and destruction (${r.returns.filter((x) => !x.is_withdrawn).length})`} aside={r.editable.returns && liveLines.length > 0 && add({ kind: 'return' }, 'Record return')}>
        {r.returns.length === 0 ? empty('Nothing returned or destroyed yet. Record each quantity as it comes back, or as a consignee confirms destruction.') : (
          <Table<RecallReturn>
            size="small" rowKey="id" dataSource={r.returns} scroll={{ x: 'max-content' }} pagination={r.returns.length > 25 ? { pageSize: 25, showSizeChanger: false } : false}
            rowClassName={(x) => (x.is_withdrawn ? 'opacity-50' : '')}
            columns={[
              { title: 'Date', render: (_, x) => fmtDate(x.recorded_on) },
              { title: 'Consignee', render: (_, x) => x.consignee_name ?? '—' },
              { title: 'Batch', dataIndex: 'batch_no' },
              { title: 'What', render: (_, x) => (x.kind === 'RETURNED' ? 'Returned' : 'Destroyed at consignee') },
              { title: 'Quantity', align: 'right', render: (_, x) => <span className="tabular-nums">{fmtQty(x.quantity)} {x.unit}</span> },
              { title: 'Reference', render: (_, x) => x.reference ?? '—' },
              { title: 'Remarks', render: (_, x) => (x.is_withdrawn ? `Withdrawn: ${x.withdrawn_reason ?? ''}` : x.remarks ?? '—') },
              ...(r.editable.returns ? [{ title: '', width: 90, render: (_: unknown, x: RecallReturn) => (x.is_withdrawn ? null : <Button size="small" type="link" danger onClick={() => setWithdraw({ kind: 'return', row: x })}>Withdraw</Button>) }] : []),
            ]}
          />
        )}
      </Section>

      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-2">
        <Section title={`Authority notifications (${r.authorities.length})`} aside={r.editable.authorities && add({ kind: 'authority' }, 'Add')}>
          {r.authorities.length === 0 ? empty('No authority notifications recorded. Add each authority that must be told, with its deadline. The system tracks the dates; it does not decide who must be notified.') : (
            <Table<AuthorityNotification>
              size="small" rowKey="id" pagination={false} dataSource={r.authorities} scroll={{ x: 'max-content' }}
              columns={[
                { title: 'Authority', render: (_, a) => <span className="font-medium text-gray-900">{[a.authority, a.country].filter(Boolean).join(' · ')}</span> },
                { title: 'Deadline', render: (_, a) => <DueDate date={a.deadline_at} late={a.overdue} done={!!a.submitted_at} /> },
                { title: 'Submitted', render: (_, a) => (a.submitted_at ? fmtDate(a.submitted_at) : <StatusTag tone={a.overdue ? 'bad' : 'warn'}>Not submitted</StatusTag>) },
                { title: 'Reference', render: (_, a) => [a.reference, a.method].filter(Boolean).join(' · ') || '—' },
                ...(r.editable.authorities ? [{ title: '', width: 70, render: (_: unknown, a: AuthorityNotification) => <Button size="small" type="link" onClick={() => setDialog({ kind: 'authority', row: a })}>{a.submitted_at ? 'Edit' : 'Update'}</Button> }] : []),
              ]}
            />
          )}
        </Section>
        <Section title={`Effectiveness checks (${r.effectiveness.length})`} aside={r.editable.effectiveness && add({ kind: 'effectiveness' }, 'Record check')}>
          {r.effectiveness.length === 0 ? empty(r.editable.effectiveness ? 'No effectiveness check recorded. At least one is needed before the recall can be closed.' : 'Effectiveness checks are recorded once retrieval is under way.') : (
            <Table<EffectivenessCheck>
              size="small" rowKey="id" pagination={false} dataSource={r.effectiveness} scroll={{ x: 'max-content' }}
              columns={[
                { title: 'Date', render: (_, e) => fmtDate(e.checked_at) },
                { title: 'Level', render: (_, e) => <span title={LEVEL_LABEL[e.level]}>Level {e.level}</span> },
                { title: 'Contacted', align: 'right', render: (_, e) => <span className="tabular-nums">{e.consignees_contacted} of {e.consignees_total}{e.contacted_pct !== null && <span className="text-gray-500"> ({e.contacted_pct}%)</span>}</span> },
                { title: 'Confirmed', dataIndex: 'consignees_confirmed', align: 'right' },
                { title: 'Result', render: (_, e) => <StatusTag tone={RESULT_TONE[e.result] ?? 'neutral'}>{words(e.result)}</StatusTag> },
                { title: 'Findings', render: (_, e) => [e.method, e.remarks].filter(Boolean).join(' · ') || '—' },
              ]}
            />
          )}
        </Section>
      </div>
    </div>
  );

  return (
    <PageContainer>
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><PackageX size={20} className="text-gray-500" />{r.recall_no}</h1>
            {r.is_mock && <MockTag />}
            <StatusTag tone={STATUS[r.status]?.tone ?? 'neutral'}>{r.status_name}</StatusTag>
            {r.recall_class && <StatusTag tone={CLASS_TONE[r.recall_class] ?? 'neutral'}>{CLASS_LABEL[r.recall_class]}</StatusTag>}
            {(r.overdue || r.authorities_overdue > 0) && <StatusTag tone="bad"><ShieldAlert size={11} />{r.authorities_overdue > 0 ? 'Authority notification overdue' : 'Past target date'}</StatusTag>}
          </div>
          <p className="mt-1 text-[13px] text-gray-900">{r.title}</p>
          <p className="mt-0.5 text-[13px] text-gray-600">{[r.product_name, r.batch_numbers.length > 0 && `${r.batch_numbers.length === 1 ? 'Batch' : 'Batches'} ${r.batch_numbers.slice(0, 4).join(', ')}${r.batch_numbers.length > 4 ? ` and ${r.batch_numbers.length - 4} more` : ''}`, `started ${fmtDate(r.initiated_at)}`].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <MoveButtons
            moves={r.moves} busy={action.isPending} primary={FORWARD[r.status]}
            describe={(m) => moveNote(m.to, r.status, r.is_mock)}
            onMove={(req, done) => run({ method: 'post', path: '/transition', body: req }, 'Status updated', done)}
          />
        </div>
      </div>

      {r.is_mock && <MockBanner />}
      <StageStepper stages={STAGES} current={r.status} stopped={r.status === 'CANCELLED' ? 'No recall needed' : undefined} />

      <Tabs
        activeKey={tab} onChange={(k) => setParams((p) => { const n = new URLSearchParams(p); if (k === 'details') n.delete('tab'); else n.set('tab', k); return n; }, { replace: true })}
        destroyOnHidden
        items={[
          { key: 'details', label: 'Details', children: details },
          { key: 'batches', label: `Batches & distribution${r.batches.length ? ` (${r.batches.length})` : ''}`, children: batchesTab },
          {
            key: 'links', label: `Linked records${r.links.length ? ` (${r.links.length})` : ''}`,
            children: (
              <div className="space-y-4">
              <LinkedRecordsPanel
                links={r.links} kinds={linkKinds} canEdit={r.editable.links} busy={action.isPending}
                onAdd={(v, done) => run({ method: 'post', path: '/links', body: v }, 'Record linked', done)}
                onRemove={(l) => run({ method: 'delete', path: `/links/${l.id}` }, 'Record unlinked')}
                canRemove={(l) => l.entity_type !== 'COMPLAINT'}
              />
              <ConnectedRecords type="Recall" id={r.id} />
              </div>
            ),
          },
          { key: 'attachments', label: 'Attachments', children: <AttachmentsPanel base={base} canEdit={open && hasPermission('recall.update')} /> },
          { key: 'signatures', label: 'Signatures', children: <SignaturesPanel base={base} /> },
          { key: 'history', label: 'History', children: <HistoryPanel base={base} /> },
        ]}
      />

      <RecallFormDrawer open={editing} recall={r} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />
      <RecallDialogs
        dialog={dialog} recall={r} busy={action.isPending} onClose={() => setDialog(null)}
        onSubmit={(req) => run({ method: req.method, path: req.path, body: req.body }, req.ok, () => { setDialog(null); setSelected([]); })}
      />
      <ReasonModal
        open={!!withdraw} busy={action.isPending} onCancel={() => setWithdraw(null)}
        title={withdraw?.kind === 'line' ? `Withdraw ${withdraw.row.consignee_name} from the distribution list` : 'Withdraw this entry'}
        intro={withdraw?.kind === 'line' ? 'Use this for a consignee listed by mistake. The line is kept, marked withdrawn, and left out of the reconciliation.' : 'Use this for a return or destruction recorded by mistake. The entry is kept, marked withdrawn, and left out of the reconciliation.'}
        onOk={(reason) => withdraw && run({ method: 'post', path: `/${withdraw.kind === 'line' ? 'distributions' : 'returns'}/${withdraw.row.id}/withdraw`, body: { reason } }, 'Withdrawn', () => setWithdraw(null))}
      />
    </PageContainer>
  );
}
