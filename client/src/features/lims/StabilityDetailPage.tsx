import { useEffect, useState } from 'react';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { Link, useParams } from 'react-router-dom';
import { App, Button, DatePicker, Input, InputNumber, Modal, Select, Spin, Table, Tabs, Tooltip } from 'antd';
import { ArrowLeft, FlaskConical, Thermometer, CalendarClock, Plus, Play, CheckCircle2, Pencil, ShieldCheck, AlertTriangle } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { formatDate, formatDateTime } from '@/lib/utils';
import ReasonDialog from './ReasonDialog';
import SignDialog, { MIN_REASON_LENGTH, type SignValues } from './resources/SignDialog';
import { EMPTY, F, Pill, extractErr, extractErrCode } from './resources/shared';
import StabilityStudyDrawer from './StabilityStudyDrawer';
import StabilityReportSection from './StabilityReport';
import {
  useStabilityStudy, useAddCondition, useActivateStudy, useCompleteStudy, usePullTimepoint, useApproveProtocol, useReportExcursion, useCloseStabilityExcursion,
  STUDY_STATUS_BADGE, PULL_STATUS_BADGE, STUDY_TYPE_LABELS, CONDITION_KIND_LABELS, conditionSetPoint,
  type Condition, type ConditionKind, type Pull, type StabilityExcursion, type Study,
} from '@/lib/api/stability';

export default function StabilityDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { modal, message } = App.useApp();
  const user = useAuthStore((s) => s.user);
  const canUpdate = useHasPermission('stability.update');
  const canExecute = useHasPermission('stability.execute');
  const canApprove = useHasPermission('stability.approve');

  const { data: s, isLoading } = useStabilityStudy(id);
  const activateMut = useActivateStudy(id ?? '');
  const completeMut = useCompleteStudy(id ?? '');
  const approveMut = useApproveProtocol(id ?? '');
  const pullMut = usePullTimepoint();

  const [condOpen, setCondOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [activateOpen, setActivateOpen] = useState(false);
  const [startDate, setStartDate] = useState<Dayjs | null>(null);
  // A pull outside its window: the server's explanation, shown while a reason is asked for.
  const [latePull, setLatePull] = useState<{ pull: Pull; message: string } | null>(null);
  const [tab, setTab] = useState('protocol');

  if (isLoading || !s) {
    return <PageContainer><div className="flex items-center justify-center py-32"><Spin /></div></PageContainer>;
  }

  const draft = s.status === 'DRAFT';
  const approved = !!s.protocol_approved_at;
  const isAuthor = !!user?.id && user.id === s.created_by_id;
  const openExcursions = s.excursions.filter((e) => e.status === 'OPEN').length;

  const sortedPulls = [...s.pulls].sort((a, b) => {
    const d = a.scheduled_date.localeCompare(b.scheduled_date);
    return d !== 0 ? d : a.timepoint_months - b.timepoint_months;
  });

  const doActivate = async () => {
    try {
      await activateMut.mutateAsync({ start_date: startDate ? startDate.toISOString() : null });
      message.success('Study activated. The pull schedule has been generated.');
      setActivateOpen(false); setStartDate(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  const doApprove = async (v: SignValues) => {
    try {
      await approveMut.mutateAsync(v);
      message.success('Protocol approved. The study can now be activated.');
      setApproveOpen(false);
    } catch (e) { message.error(extractErr(e), extractErrCode(e) === 'APPROVER_IS_AUTHOR' ? 8 : undefined); }
  };

  const doComplete = () =>
    modal.confirm({
      title: 'Complete study?', okText: 'Complete', centered: true,
      content: openExcursions ? `${openExcursions} excursion${openExcursions === 1 ? ' is' : 's are'} still open. The study cannot be completed until every excursion is closed.` : 'No more samples can be pulled once the study is completed.',
      onOk: async () => { try { await completeMut.mutateAsync(); message.success('Study completed'); } catch (e) { message.error(extractErr(e), 8); } },
    });

  const pullWith = async (pull: Pull, lateReason?: string) => {
    try {
      const res = await pullMut.mutateAsync({ pullId: pull.id, late_reason: lateReason });
      message.success(`Pulled: sample ${res.sample_number} registered`);
      setLatePull(null);
    } catch (e) {
      // Outside the window: ask for the reason and try again.
      if (extractErrCode(e) === 'PULL_OUTSIDE_WINDOW') setLatePull({ pull, message: extractErr(e) });
      else message.error(extractErr(e));
    }
  };
  const doPull = (pull: Pull) => {
    const now = Date.now();
    const outside = now < new Date(pull.window_from).getTime() || now > new Date(pull.window_to).getTime();
    if (outside) {
      const days = Math.round(Math.abs(now - new Date(pull.scheduled_date).getTime()) / 86_400_000);
      setLatePull({ pull, message: `This pull is ${days} day${days === 1 ? '' : 's'} ${now < new Date(pull.scheduled_date).getTime() ? 'before' : 'after'} its date, outside the ±${s.pull_window_days}-day window.` });
    } else void pullWith(pull);
  };

  const protocolTab = (
    <>
      {/* Conditions */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><Thermometer size={15} className="text-gray-500" />Conditions ({s.conditions.length})</h3>
          {canUpdate && draft && <Button size="small" icon={<Plus size={13} />} onClick={() => setCondOpen(true)}>Add Condition</Button>}
        </div>
        <Table<Condition> size="small" rowKey="id" dataSource={s.conditions} pagination={false}
          locale={{ emptyText: 'No conditions defined yet.' }}
          columns={[
            { title: 'Name', dataIndex: 'name' },
            { title: 'Kind', width: 140, render: (_: unknown, c) => (c.kind ? CONDITION_KIND_LABELS[c.kind] : '—') },
            { title: 'Set point', width: 180, render: (_: unknown, c) => conditionSetPoint(c) },
            { title: 'Orientation', dataIndex: 'orientation', width: 160, render: (v: string | null) => v ?? '—' },
          ]}
        />
      </div>

      {/* Pull schedule */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5 mb-1"><CalendarClock size={15} className="text-gray-500" />Pull Schedule ({s.pulls.length})</h3>
        <p className="text-[11px] text-gray-500 mb-3">A sample may be pulled within ±{s.pull_window_days} day{s.pull_window_days === 1 ? '' : 's'} of its date. Outside that window a reason is recorded.</p>
        <Table<Pull> size="small" rowKey="id" dataSource={sortedPulls} pagination={false} scroll={{ x: 'max-content' }}
          locale={{ emptyText: draft ? 'Activate the study to generate the pull schedule.' : 'No pulls scheduled.' }}
          columns={[
            { title: 'Condition', width: 240, render: (_: unknown, r) => r.condition_name ?? '—' },
            { title: 'Timepoint', dataIndex: 'timepoint_label', width: 100 },
            { title: 'Scheduled', width: 120, render: (_: unknown, r) => formatDate(r.scheduled_date) },
            { title: 'Window', width: 220, render: (_: unknown, r) => <span className="text-xs text-gray-600">{formatDate(r.window_from)} to {formatDate(r.window_to)}</span> },
            {
              title: 'Status', width: 110,
              render: (_: unknown, r) => <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${PULL_STATUS_BADGE[r.status]}`}>{r.status}</span>,
            },
            {
              title: 'Pulled', width: 220,
              render: (_: unknown, r) => (r.pulled_at ? (
                <span className="text-xs">
                  {formatDateTime(r.pulled_at)}{r.pulled_by && <span className="text-gray-500"> · {r.pulled_by}</span>}
                  {r.late_reason && <Tooltip title={`Outside the window: ${r.late_reason}`}><span className="ml-1"><Pill tone="amber">Outside window</Pill></span></Tooltip>}
                </span>
              ) : '—'),
            },
            {
              title: 'Sample', width: 90,
              render: (_: unknown, r) => (r.sample_id ? <Link to={`/lims/samples/${r.sample_id}`} className="font-mono text-blue-600 hover:underline">View</Link> : '—'),
            },
            {
              title: 'Action', width: 90,
              render: (_: unknown, r) =>
                canExecute && s.status === 'ACTIVE' && (r.status === 'DUE' || r.status === 'SCHEDULED') ? (
                  <Button size="small" type="primary" loading={pullMut.isPending && pullMut.variables?.pullId === r.id} onClick={() => doPull(r)}>Pull</Button>
                ) : null,
            },
          ]}
        />
      </div>
    </>
  );

  return (
    <PageContainer>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Link to="/lims/stability" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft size={14} /> Back</Link>
          <span className="text-gray-300">·</span>
          <span className="font-mono text-sm text-gray-700">{s.code}</span>
          <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${STUDY_STATUS_BADGE[s.status]}`}>{s.status}</span>
          {draft && (approved ? <Pill tone="green">Protocol approved</Pill> : <Pill tone="amber">Protocol not approved</Pill>)}
          {openExcursions > 0 && <Pill tone="red">{openExcursions} open excursion{openExcursions === 1 ? '' : 's'}</Pill>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {canUpdate && draft && <Button icon={<Pencil size={14} />} onClick={() => setEditOpen(true)}>Edit protocol</Button>}
          {canApprove && draft && !approved && <Button type="primary" icon={<ShieldCheck size={14} />} onClick={() => setApproveOpen(true)}>Approve protocol</Button>}
          {canUpdate && draft && (
            <Tooltip title={approved ? undefined : 'The protocol must be approved before the study starts.'}>
              <Button type={approved ? 'primary' : 'default'} icon={<Play size={14} />} disabled={!approved} onClick={() => setActivateOpen(true)} loading={activateMut.isPending}>Activate Study</Button>
            </Tooltip>
          )}
          {canUpdate && s.status === 'ACTIVE' && <Button icon={<CheckCircle2 size={14} />} onClick={doComplete} loading={completeMut.isPending}>Complete</Button>}
        </div>
      </div>

      {draft && (
        <div className={`rounded-lg border px-4 py-3 mb-4 text-sm ${approved ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
          <div className="font-semibold">
            {approved
              ? `Step 3 of 3: activate the study. The protocol was approved by ${s.protocol_approved_by ?? '—'} on ${formatDateTime(s.protocol_approved_at)}.`
              : 'Step 2 of 3: the protocol must be approved by a second person before the study can be activated.'}
          </div>
          <div className="text-xs mt-0.5">Editing a draft, or adding a condition, clears the approval: the changed protocol must be approved again.</div>
        </div>
      )}

      {/* Info */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
        <h2 className="text-lg font-semibold text-gray-900 mb-3 flex items-center gap-2"><FlaskConical size={18} className="text-gray-400" />{s.title}</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          <Field label="Product" value={s.product_name} />
          <Field label="Batch" value={s.batch_no ?? '—'} />
          <Field label="Packaging" value={s.packaging ?? '—'} />
          <Field label="Start Date" value={s.start_date ? formatDate(s.start_date) : '—'} />
          <Field label="Protocol No." value={s.protocol_no ?? '—'} />
          <Field label="Study type" value={s.study_type ? STUDY_TYPE_LABELS[s.study_type] : '—'} />
          <Field label="Climatic zone" value={s.climatic_zone ? `Zone ${s.climatic_zone}` : '—'} />
          <Field label="Proposed shelf life" value={s.proposed_shelf_life_months != null ? `${s.proposed_shelf_life_months} months` : '—'} />
          <Field label="Timepoints (months)" value={s.timepoints_months} />
          <Field label="Pull window" value={`± ${s.pull_window_days} days`} />
          <Field label="Protocol approved" value={approved ? `${s.protocol_approved_by ?? '—'} · ${formatDateTime(s.protocol_approved_at)}` : 'Not approved'} />
        </div>
      </div>

      <Tabs
        activeKey={tab} onChange={setTab} destroyOnHidden
        items={[
          { key: 'protocol', label: 'Conditions & schedule', children: protocolTab },
          { key: 'excursions', label: <span className="inline-flex items-center gap-1.5">Excursions ({s.excursions.length}){openExcursions > 0 && <AlertTriangle size={13} className="text-red-600" />}</span>, children: <ExcursionsSection study={s} /> },
          { key: 'report', label: 'Report', children: <StabilityReportSection studyId={s.id} printedBy={user?.name} /> },
        ]}
      />

      <AddConditionModal open={condOpen} onClose={() => setCondOpen(false)} id={id!} approved={approved} />
      <StabilityStudyDrawer open={editOpen} study={s} onClose={() => setEditOpen(false)} onDone={() => setEditOpen(false)} />

      <SignDialog
        open={approveOpen}
        title={`Approve protocol ${s.code}`}
        description={`${s.conditions.length} condition${s.conditions.length === 1 ? '' : 's'}, time points ${s.timepoints_months} months. The protocol must be approved by a person other than the one who wrote it.`}
        confirmLabel="Sign & approve"
        reasonPlaceholder="For example: protocol reviewed against ICH Q1A(R2) and found suitable"
        loading={approveMut.isPending}
        onCancel={() => setApproveOpen(false)}
        onConfirm={doApprove}
      >
        {isAuthor && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            You wrote this protocol. The server will refuse your approval: ask a second person to approve it.
          </div>
        )}
      </SignDialog>

      <Modal title="Activate Study" open={activateOpen} onCancel={() => setActivateOpen(false)} onOk={doActivate} okText="Activate" okButtonProps={{ loading: activateMut.isPending }} centered>
        <p className="text-sm text-gray-600 mb-3">Activating generates the timepoint pull schedule across all conditions. Pick a start date or leave blank to use today. The protocol cannot be edited afterwards.</p>
        <F label="Start date"><DatePicker value={startDate ?? undefined} onChange={(d) => setStartDate(d ?? null)} className="w-full" /></F>
      </Modal>

      <ConnectedRecords type="StabilityStudy" id={id!} className="mt-4" />

      <ReasonDialog
        open={!!latePull}
        title={`Pull ${latePull?.pull.timepoint_label ?? ''} outside its window`}
        description={latePull?.message}
        reasonLabel="Reason for pulling outside the window *"
        placeholder="For example: chamber maintenance on the scheduled date"
        confirmLabel="Pull sample"
        loading={pullMut.isPending}
        onCancel={() => setLatePull(null)}
        onConfirm={(reason) => latePull && pullWith(latePull.pull, reason)}
      />
    </PageContainer>
  );
}

// ─── Excursions ────────────────────────────────────────────────────────────

function ExcursionsSection({ study }: { study: Study }) {
  const canUpdate = useHasPermission('stability.update');
  const canApprove = useHasPermission('stability.approve');
  const [reportOpen, setReportOpen] = useState(false);
  const [closing, setClosing] = useState<StabilityExcursion | null>(null);

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><AlertTriangle size={15} className="text-gray-500" />Storage excursions ({study.excursions.length})</h3>
        {canUpdate && <Button size="small" icon={<Plus size={13} />} onClick={() => setReportOpen(true)}>Report excursion</Button>}
      </div>
      <p className="text-[11px] text-gray-500 mb-3">A departure of the chamber from its set point. Each excursion is closed with an impact assessment and a signature; a study cannot be completed while one is open.</p>
      <Table<StabilityExcursion>
        size="small" rowKey="id" dataSource={study.excursions} pagination={false} scroll={{ x: 'max-content' }} locale={EMPTY('No excursion has been reported.')}
        columns={[
          { title: 'No.', dataIndex: 'code', width: 130, render: (v: string) => <span className="font-mono">{v}</span> },
          { title: 'Condition', width: 220, render: (_: unknown, e) => e.condition_name ?? 'All conditions' },
          { title: 'Started', width: 160, render: (_: unknown, e) => <span className="text-xs">{formatDateTime(e.started_at)}</span> },
          { title: 'Ended', width: 160, render: (_: unknown, e) => <span className="text-xs">{e.ended_at ? formatDateTime(e.ended_at) : 'Not ended'}</span> },
          {
            title: 'Readings', width: 200,
            render: (_: unknown, e) => <span className="text-xs font-mono">{[e.min_temp_c != null && `min ${e.min_temp_c} °C`, e.max_temp_c != null && `max ${e.max_temp_c} °C`, e.max_rh_pct != null && `max ${e.max_rh_pct} % RH`].filter(Boolean).join(' · ') || '—'}</span>,
          },
          {
            title: 'Description / impact', width: 360,
            render: (_: unknown, e) => (
              <span className="text-xs whitespace-pre-wrap">
                {e.description}
                {e.impact && <span className="block mt-1 text-gray-700"><b>Impact:</b> {e.impact}</span>}
                {e.deviation_ref && <span className="block font-mono text-gray-500">Deviation {e.deviation_ref}</span>}
              </span>
            ),
          },
          { title: 'Reported by', dataIndex: 'reported_by', width: 130, render: (v: string | null) => v ?? '—' },
          {
            title: 'Status', width: 190,
            render: (_: unknown, e) => (e.status === 'OPEN' ? <Pill tone="red">Open</Pill> : <span className="text-xs"><Pill tone="green">Closed</Pill><span className="block text-[11px] text-gray-500">{e.closed_by} · {formatDate(e.closed_at)}</span></span>),
          },
          {
            title: '', width: 90, align: 'right', fixed: 'right',
            render: (_: unknown, e) => (canApprove && e.status === 'OPEN' ? <Button size="small" onClick={() => setClosing(e)}>Close</Button> : null),
          },
        ]}
      />
      {canUpdate && <ReportExcursionDialog open={reportOpen} study={study} onClose={() => setReportOpen(false)} />}
      {canApprove && <CloseExcursionDialog excursion={closing} onClose={() => setClosing(null)} />}
    </div>
  );
}

function ReportExcursionDialog({ open, study, onClose }: { open: boolean; study: Study; onClose: () => void }) {
  const { message } = App.useApp();
  const mut = useReportExcursion(study.id);
  const [conditionId, setConditionId] = useState<string | undefined>();
  const [startedAt, setStartedAt] = useState<Dayjs | null>(null);
  const [endedAt, setEndedAt] = useState<Dayjs | null>(null);
  const [minTemp, setMinTemp] = useState<number | null>(null);
  const [maxTemp, setMaxTemp] = useState<number | null>(null);
  const [maxRh, setMaxRh] = useState<number | null>(null);
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (open) { setConditionId(undefined); setStartedAt(dayjs()); setEndedAt(null); setMinTemp(null); setMaxTemp(null); setMaxRh(null); setDescription(''); }
  }, [open]);

  const descLength = description.trim().length;
  const problem = !startedAt ? 'Enter when the excursion started.'
    : startedAt.valueOf() > Date.now() + 5 * 60_000 ? 'An excursion cannot start in the future.'
    : endedAt && endedAt.isBefore(startedAt) ? 'The excursion ends before it starts.'
    : minTemp == null && maxTemp == null && maxRh == null ? 'Record at least one reading: lowest or highest temperature, or highest humidity.'
    : descLength < MIN_REASON_LENGTH ? `Describe what happened (${descLength}/${MIN_REASON_LENGTH}).`
    : null;

  const submit = async () => {
    if (problem || !startedAt) return;
    try {
      const e = await mut.mutateAsync({
        condition_id: conditionId ?? null, started_at: startedAt.toISOString(), ended_at: endedAt ? endedAt.toISOString() : null,
        min_temp_c: minTemp, max_temp_c: maxTemp, max_rh_pct: maxRh, description: description.trim(),
      });
      message.success(`Excursion ${e.code} reported`);
      onClose();
    } catch (err) { message.error(extractErr(err)); }
  };

  return (
    <Modal
      title="Report storage excursion" open={open} onCancel={onClose} centered destroyOnClose width={560} maskClosable={!mut.isPending}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={mut.isPending}>Cancel</Button>,
        <Button key="ok" type="primary" disabled={!!problem} loading={mut.isPending} onClick={submit}>Report excursion</Button>,
      ]}
    >
      <div className="space-y-3">
        <F label="Condition" hint="Leave empty when every condition of the study was affected.">
          <Select value={conditionId} onChange={(v) => setConditionId(v || undefined)} allowClear className="w-full" placeholder="All conditions"
            options={study.conditions.map((c) => ({ value: c.id, label: `${c.name}${c.temp_c != null ? ` (${conditionSetPoint(c)})` : ''}` }))} />
        </F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Started *"><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" value={startedAt} onChange={(d) => setStartedAt(d)} className="w-full" /></F>
          <F label="Ended" hint="Can be recorded when the excursion is closed."><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" value={endedAt} onChange={(d) => setEndedAt(d)} className="w-full" /></F>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <F label="Lowest temp. (°C)"><InputNumber value={minTemp} onChange={setMinTemp} className="w-full" /></F>
          <F label="Highest temp. (°C)"><InputNumber value={maxTemp} onChange={setMaxTemp} className="w-full" /></F>
          <F label="Highest humidity (% RH)"><InputNumber value={maxRh} onChange={setMaxRh} min={0} max={100} className="w-full" /></F>
        </div>
        <F label="What happened *" hint={descLength >= MIN_REASON_LENGTH ? undefined : `At least ${MIN_REASON_LENGTH} characters (${descLength}/${MIN_REASON_LENGTH}).`}>
          <Input.TextArea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} placeholder="For example: chamber door left open during loading; power failure" />
        </F>
        {problem && <div className="text-[12px] text-amber-700">{problem}</div>}
      </div>
    </Modal>
  );
}

function CloseExcursionDialog({ excursion, onClose }: { excursion: StabilityExcursion | null; onClose: () => void }) {
  const { message } = App.useApp();
  const mut = useCloseStabilityExcursion();
  const [impact, setImpact] = useState('');
  const [endedAt, setEndedAt] = useState<Dayjs | null>(null);
  const [deviation, setDeviation] = useState('');

  useEffect(() => {
    if (excursion) { setImpact(''); setDeviation(''); setEndedAt(excursion.ended_at ? dayjs(excursion.ended_at) : null); }
  }, [excursion]);

  const impactLength = impact.trim().length;
  const endBad = !!excursion && !!endedAt && endedAt.isBefore(dayjs(excursion.started_at));
  const valid = impactLength >= MIN_REASON_LENGTH && !!endedAt && !endBad;

  const onSign = async (v: SignValues) => {
    if (!excursion || !valid || !endedAt) return;
    try {
      await mut.mutateAsync({ id: excursion.id, impact: impact.trim(), ended_at: endedAt.toISOString(), deviation_ref: deviation.trim() || null, ...v });
      message.success(`Excursion ${excursion.code} closed`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <SignDialog
      open={!!excursion}
      title={`Close excursion ${excursion?.code ?? ''}`}
      description={excursion ? `${excursion.condition_name ?? 'All conditions'}, started ${formatDateTime(excursion.started_at)}. Record the impact on the study and sign.` : undefined}
      confirmLabel="Sign & close"
      confirmDisabled={!valid}
      loading={mut.isPending}
      onCancel={onClose}
      onConfirm={onSign}
    >
      <F label="Ended *" hint={endBad ? <span className="text-red-600">The excursion ends before it starts.</span> : !endedAt ? 'Record when the excursion ended before closing it.' : undefined}>
        <DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" value={endedAt} onChange={(d) => setEndedAt(d)} className="w-full" status={endBad ? 'error' : undefined} />
      </F>
      <F label="Impact assessment *" hint={impactLength >= MIN_REASON_LENGTH ? undefined : `At least ${MIN_REASON_LENGTH} characters (${impactLength}/${MIN_REASON_LENGTH}).`}>
        <Input.TextArea rows={4} value={impact} onChange={(e) => setImpact(e.target.value)} maxLength={4000} placeholder="Effect on the samples and on the conclusions of the study" />
      </F>
      <F label="Deviation number"><Input value={deviation} onChange={(e) => setDeviation(e.target.value)} maxLength={60} placeholder="If a deviation was raised" /></F>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 pt-1">Your signature</div>
    </SignDialog>
  );
}

function AddConditionModal({ open, onClose, id, approved }: { open: boolean; onClose: () => void; id: string; approved: boolean }) {
  const { message } = App.useApp();
  const mut = useAddCondition(id);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ConditionKind | undefined>();
  const [tempC, setTempC] = useState<number | null>(null);
  const [rh, setRh] = useState<number | null>(null);
  const [orientation, setOrientation] = useState('');
  const submit = async () => {
    if (!name.trim()) return message.error('Name is required');
    try {
      await mut.mutateAsync({
        name: name.trim(), kind: kind ?? null, temp_c: tempC, rh_pct: rh,
        temp_zone: tempC != null ? `${tempC} °C${rh != null ? ` / ${rh} % RH` : ''}` : null, orientation: orientation.trim() || null,
      });
      message.success(approved ? 'Condition added. The protocol needs approval again.' : 'Condition added');
      onClose(); setName(''); setKind(undefined); setTempC(null); setRh(null); setOrientation('');
    } catch (e) { message.error(extractErr(e)); }
  };
  return (
    <Modal title="Add Condition" open={open} onCancel={onClose} onOk={submit} okText="Add" okButtonProps={{ loading: mut.isPending }} centered>
      <div className="space-y-3">
        {approved && <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Adding a condition clears the protocol approval.</div>}
        <F label="Name *"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Long-term 30 °C / 75 % RH" /></F>
        <div className="grid grid-cols-3 gap-3">
          <F label="Kind">
            <Select<ConditionKind> value={kind} onChange={(v) => setKind(v ?? undefined)} allowClear className="w-full"
              options={(Object.keys(CONDITION_KIND_LABELS) as ConditionKind[]).map((k) => ({ value: k, label: CONDITION_KIND_LABELS[k] }))} />
          </F>
          <F label="Temperature (°C)"><InputNumber value={tempC} onChange={setTempC} min={-90} max={80} className="w-full" /></F>
          <F label="Humidity (% RH)"><InputNumber value={rh} onChange={setRh} min={0} max={100} className="w-full" /></F>
        </div>
        <F label="Orientation"><Input value={orientation} onChange={(e) => setOrientation(e.target.value)} placeholder="Upright / Inverted" /></F>
      </div>
    </Modal>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return <div><div className="text-[11px] text-gray-500 uppercase tracking-wide">{label}</div><div className="text-sm text-gray-900 mt-0.5">{value}</div></div>;
}
