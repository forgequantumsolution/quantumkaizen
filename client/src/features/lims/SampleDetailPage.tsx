import { useState } from 'react';
import ConnectedRecords from '@/components/record/ConnectedRecords';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { App, Button, DatePicker, Input, InputNumber, Modal, Radio, Select, Spin, Table } from 'antd';
import { ArrowLeft, TestTube, History, Boxes, Plus, ArrowRightLeft, FileBadge, Trash2, PackageCheck, Check, X, Tag, FileText } from 'lucide-react';
import { formatDate, formatDateTime } from '@/lib/utils';
import { useGenerateCoa } from '@/lib/api/coa';
import type { Dayjs } from 'dayjs';
import { QRCodeSVG } from 'qrcode.react';
import PageContainer from '@/components/layout/PageContainer';
import UnitSelect from './UnitSelect';
import { useHasPermission } from '@/stores/authStore';
import {
  useSample, useTransitionSample, useAddCustody, useAddAliquot, useStorageLocations, useDeleteSample, useReceiveSample,
  SAMPLE_STATUS_LABELS, RECEIPT_CHECKS, RECEIPT_DECISION_LABELS, SAMPLING_PLAN_LABELS,
  type SampleStatus, type CustodyAction, type Aliquot, type ReceiptDecision, type SampleDetail,
} from '@/lib/api/samples';
import { STATUS_BADGE, isSampleOverdue } from './SampleListPage';
import SampleTestsPanel from './SampleTestsPanel';
import LabelPrintDialog, { sampleLabel } from './LabelPrint';

// Lifecycle progression only. Final RELEASE/REJECT is an e-signed disposition
// (see SampleTestsPanel) — gated on reviewed tests + no OOS — not a free enum hop.
const NEXT: Record<SampleStatus, { status: SampleStatus; label: string; danger?: boolean }[]> = {
  REGISTERED: [{ status: 'IN_TESTING', label: 'Start Testing' }, { status: 'CANCELLED', label: 'Cancel', danger: true }],
  IN_TESTING: [{ status: 'IN_REVIEW', label: 'Send to Review' }],
  IN_REVIEW: [{ status: 'IN_TESTING', label: 'Return to Testing' }],
  RELEASED: [], REJECTED: [], CANCELLED: [],
};
const CUSTODY_ACTIONS: CustodyAction[] = ['RECEIVED', 'TRANSFERRED', 'STORED', 'RETURNED', 'DISPOSED'];

export default function SampleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const nav = useNavigate();
  const { modal, message } = App.useApp();
  const canUpdate = useHasPermission('sample.update');

  const canGenerateCoa = useHasPermission('coa.create');
  const { data: s, isLoading } = useSample(id);
  const transitionMut = useTransitionSample(id ?? '');
  const deleteMut = useDeleteSample();
  const generateCoaMut = useGenerateCoa();
  const { data: storage } = useStorageLocations();
  const storageOpts = (storage?.data ?? []).map((x) => ({ value: x.id, label: `${x.code} — ${x.name}` }));

  const [custodyOpen, setCustodyOpen] = useState(false);
  const [aliquotOpen, setAliquotOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [labelOpen, setLabelOpen] = useState(false);
  const canReadResults = useHasPermission('result.read');

  if (isLoading || !s) {
    return <PageContainer><div className="flex items-center justify-center py-32"><Spin /></div></PageContainer>;
  }

  const doTransition = (status: SampleStatus, label: string, danger?: boolean) =>
    modal.confirm({
      title: `${label}?`, okText: label, okButtonProps: { danger }, centered: true,
      onOk: async () => { try { await transitionMut.mutateAsync({ status }); message.success('Status updated'); } catch (e) { message.error(extractErr(e)); } },
    });

  const doDelete = () =>
    modal.confirm({
      title: 'Delete this sample?', okText: 'Delete', okButtonProps: { danger: true }, centered: true,
      content: 'Only registered samples can be deleted. This soft-deletes the record.',
      onOk: async () => { try { await deleteMut.mutateAsync(s.id); message.success('Sample deleted'); nav('/lims/samples'); } catch (e) { message.error(extractErr(e)); } },
    });

  const doGenerateCoa = async () => {
    try {
      const coa = await generateCoaMut.mutateAsync({ sample_id: s.id, conclusion: null });
      message.success(`Generated ${coa.coa_number}`);
      nav(`/lims/coa/${coa.id}`);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <PageContainer>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <Link to="/lims/samples" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900"><ArrowLeft size={14} /> Back</Link>
          <span className="text-gray-300">·</span>
          <span className="font-mono text-sm text-gray-700">{s.sample_number}</span>
          <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${STATUS_BADGE[s.status]}`}>{SAMPLE_STATUS_LABELS[s.status]}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button icon={<Tag size={14} />} onClick={() => setLabelOpen(true)}>Print label</Button>
          {canReadResults && <Button icon={<FileText size={14} />} onClick={() => nav(`/lims/samples/${s.id}/record`)}>Analytical record</Button>}
          {canUpdate && !s.receipt_status && s.status === 'REGISTERED' && (
            <Button icon={<PackageCheck size={14} />} onClick={() => setReceiptOpen(true)}>Record receipt</Button>
          )}
          {canUpdate && NEXT[s.status].map((t) => (
            <Button key={t.status} danger={t.danger} type={t.danger ? 'default' : 'primary'} onClick={() => doTransition(t.status, t.label, t.danger)} loading={transitionMut.isPending}>
              {t.label}
            </Button>
          ))}
          {canGenerateCoa && s.status === 'RELEASED' && (
            <Button type="primary" icon={<FileBadge size={14} />} onClick={doGenerateCoa} loading={generateCoaMut.isPending}>
              Generate CoA
            </Button>
          )}
          {canUpdate && s.status === 'REGISTERED' && (
            <Button danger icon={<Trash2 size={14} />} onClick={doDelete} loading={deleteMut.isPending}>Delete</Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        {/* Info */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 p-5">
          <h2 className="text-lg font-semibold text-gray-900 mb-3 flex items-center gap-2"><TestTube size={18} className="text-gray-400" />{s.product_name}</h2>
          <div className="flex items-end gap-8 flex-wrap mb-4 pb-4 border-b border-gray-100">
            <div>
              <div className="text-[11px] text-gray-500 uppercase tracking-wide">A.R. No.</div>
              <div className="text-xl font-semibold font-mono text-gray-900 mt-0.5">{s.ar_number ?? '—'}</div>
            </div>
            <div>
              <div className="text-[11px] text-gray-500 uppercase tracking-wide">Due</div>
              <div className={`text-sm mt-0.5 ${isSampleOverdue(s) ? 'text-red-600 font-semibold' : 'text-gray-900'}`}>
                {s.due_at ? formatDate(s.due_at) : '—'}{isSampleOverdue(s) && ' · overdue'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-gray-500 uppercase tracking-wide">Receipt in QC</div>
              <div className="text-sm text-gray-900 mt-0.5">{s.receipt_status ? RECEIPT_DECISION_LABELS[s.receipt_status] : 'Not recorded'}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
            <Field label="Batch" value={s.batch_no ?? '—'} mono />
            <Field label="Type" value={s.sample_type ?? '—'} />
            <Field label="Priority" value={s.priority ?? '—'} />
            <Field label="Specification" value={s.specification_label ?? '—'} />
            <Field label="Lab" value={s.lab_name ?? '—'} />
            <Field label="Quantity" value={s.quantity != null ? `${s.quantity} ${s.unit ?? ''}` : '—'} />
            <Field label="Source" value={s.source_site ?? '—'} />
            <Field label="Current Location" value={s.current_location_name ?? '—'} />
            <Field label="Sampling Point" value={s.sampling_point_name ?? '—'} />
            <Field label="Sampling Plan" value={s.sampling_plan ? SAMPLING_PLAN_LABELS[s.sampling_plan] : '—'} />
            <Field label="Containers" value={containersText(s)} />
            {s.customer_name && <Field label="Customer" value={s.customer_name} />}
            {s.supplier_name && <Field label="Supplier" value={s.supplier_name} />}
            <Field label="Collected" value={s.collected_at ? formatDate(s.collected_at) : '—'} />
            <Field label="Received" value={s.received_at ? formatDate(s.received_at) : '—'} />
          </div>
          {s.remarks && <p className="text-sm text-gray-600 mt-3 pt-3 border-t border-gray-100">{s.remarks}</p>}
        </div>
        {/* Barcode */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 flex flex-col items-center justify-center text-center">
          <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-2">Sample Barcode</div>
          <QRCodeSVG value={s.barcode} size={120} />
          <div className="font-mono text-sm text-gray-800 mt-2">{s.barcode}</div>
        </div>
      </div>

      <ReceiptCard s={s} />

      {/* Aliquots */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><Boxes size={15} className="text-gray-500" />Aliquots &amp; Storage ({s.aliquots.length})</h3>
          {canUpdate && s.status !== 'RELEASED' && s.status !== 'REJECTED' && <Button size="small" icon={<Plus size={13} />} onClick={() => setAliquotOpen(true)}>Add Aliquot</Button>}
        </div>
        <Table<Aliquot> size="small" rowKey="id" dataSource={s.aliquots} pagination={false}
          locale={{ emptyText: 'No aliquots drawn yet.' }}
          columns={[
            { title: 'Code', dataIndex: 'code', width: 180, render: (v: string) => <span className="font-mono">{v}</span> },
            { title: 'Storage', render: (_: unknown, r) => r.storage_location_name ?? '—' },
            { title: 'Temp', dataIndex: 'temp_zone', width: 100, render: (v: string | null) => v ?? '—' },
            { title: 'Qty', width: 100, render: (_: unknown, r) => (r.quantity != null ? `${r.quantity} ${r.unit ?? ''}` : '—') },
            { title: 'Expiry', width: 110, render: (_: unknown, r) => (r.expiry_at ? formatDate(r.expiry_at) : '—') },
          ]}
        />
      </div>

      {/* Tests & Results (LIMS 2.0 — assign → enter results → review → disposition) */}
      <div className="mb-4">
        <SampleTestsPanel sampleId={s.id} status={s.status} canRelease={s.status !== 'RELEASED' && s.status !== 'REJECTED'} />
      </div>

      {/* Chain of custody */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><History size={15} className="text-gray-500" />Chain of Custody ({s.custody_events.length})</h3>
          {canUpdate && s.status !== 'RELEASED' && s.status !== 'REJECTED' && <Button size="small" icon={<ArrowRightLeft size={13} />} onClick={() => setCustodyOpen(true)}>Record Event</Button>}
        </div>
        <ol className="relative border-l border-gray-200 ml-2">
          {s.custody_events.map((c) => (
            <li key={c.id} className="ml-4 pb-4 last:pb-0">
              <span className="absolute -left-1.5 mt-1.5 w-3 h-3 rounded-full bg-blue-500 border-2 border-white" />
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium text-gray-900">{c.action.replace(/_/g, ' ')}</span>
                {(c.from_location_name || c.to_location_name) && (
                  <span className="text-[11px] text-gray-500">{c.from_location_name ?? '—'} → {c.to_location_name ?? '—'}</span>
                )}
                <span className="text-[11px] text-gray-400 ml-auto">{formatDateTime(c.occurred_at)}</span>
              </div>
              {(c.handler_name || c.remarks) && <div className="text-[11px] text-gray-500 mt-0.5">{[c.handler_name, c.remarks].filter(Boolean).join(' · ')}</div>}
            </li>
          ))}
        </ol>
      </div>

      <ConnectedRecords type="Sample" id={id!} className="mt-4" />

      <CustodyModal open={custodyOpen} onClose={() => setCustodyOpen(false)} id={id!} storageOpts={storageOpts} currentLocId={s.current_location_id} />
      <ReceiptModal open={receiptOpen} onClose={() => setReceiptOpen(false)} id={id!} />
      <AliquotModal open={aliquotOpen} onClose={() => setAliquotOpen(false)} id={id!} storageOpts={storageOpts} />
      <LabelPrintDialog label={labelOpen ? sampleLabel(s) : null} onClose={() => setLabelOpen(false)} />
    </PageContainer>
  );
}

const containersText = (s: SampleDetail): string => {
  if (s.containers_total == null && s.containers_sampled == null) return '—';
  if (s.containers_total == null) return `${s.containers_sampled} sampled`;
  return s.containers_sampled != null ? `${s.containers_sampled} sampled of ${s.containers_total} received` : `${s.containers_total} received`;
};

const RECEIPT_BADGE: Record<ReceiptDecision, string> = {
  ACCEPTED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ACCEPTED_WITH_REMARKS: 'bg-amber-50 text-amber-700 border-amber-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
};

/** The receipt as it was recorded. Read-only: a receipt is recorded once. */
function ReceiptCard({ s }: { s: SampleDetail }) {
  if (!s.receipt_status) return null;
  const checklist = s.receipt_checklist ?? [];
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><PackageCheck size={15} className="text-gray-500" />Receipt in QC</h3>
        <span className="inline-flex items-center gap-2">
          <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${RECEIPT_BADGE[s.receipt_status]}`}>{RECEIPT_DECISION_LABELS[s.receipt_status]}</span>
          <span className="text-[11px] text-gray-500">{formatDateTime(s.receipt_at)}</span>
        </span>
      </div>
      {checklist.length > 0 && (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 mb-3">
          {checklist.map((c) => (
            <li key={c.key} className="flex items-start gap-2 text-sm text-gray-800">
              {c.ok
                ? <Check size={15} className="text-emerald-600 shrink-0 mt-0.5" aria-label="Yes" />
                : <X size={15} className="text-red-600 shrink-0 mt-0.5" aria-label="No" />}
              <span>{c.label}<span className="sr-only"> — {c.ok ? 'Yes' : 'No'}</span></span>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
        <Field label="Temperature on receipt" value={s.receipt_temp_c != null ? `${s.receipt_temp_c} °C` : '—'} />
        <div className="col-span-2"><Field label="Remarks" value={s.receipt_remarks || '—'} /></div>
      </div>
      {s.receipt_status === 'REJECTED' && <p className="text-[12px] text-red-700 mt-3">The sample was rejected at receipt. It is cancelled and cannot be tested.</p>}
    </div>
  );
}

const RECEIPT_REMARKS_MIN = 10;

function ReceiptModal({ open, onClose, id }: { open: boolean; onClose: () => void; id: string }) {
  const { message } = App.useApp();
  const mut = useReceiveSample(id);
  const [answers, setAnswers] = useState<Record<string, boolean | undefined>>({});
  const [decision, setDecision] = useState<ReceiptDecision>('ACCEPTED');
  const [temp, setTemp] = useState<number | null>(null);
  const [remarks, setRemarks] = useState('');

  const reset = () => { setAnswers({}); setDecision('ACCEPTED'); setTemp(null); setRemarks(''); };

  const allAnswered = RECEIPT_CHECKS.every((c) => answers[c.key] !== undefined);
  const failed = RECEIPT_CHECKS.filter((c) => answers[c.key] === false).length;
  const remarksLength = remarks.trim().length;
  const needsRemarks = decision !== 'ACCEPTED';
  // The same rules the server applies.
  const problem = !allAnswered ? 'Answer every check.'
    : decision === 'ACCEPTED' && failed > 0 ? `${failed} check${failed === 1 ? '' : 's'} answered No: accept with remarks or reject the sample.`
    : needsRemarks && remarksLength < RECEIPT_REMARKS_MIN ? `Give remarks of at least ${RECEIPT_REMARKS_MIN} characters (${remarksLength}/${RECEIPT_REMARKS_MIN}).`
    : null;

  const submit = async () => {
    if (problem) return;
    try {
      await mut.mutateAsync({
        decision,
        checklist: RECEIPT_CHECKS.map((c) => ({ key: c.key, ok: answers[c.key] === true })),
        temperature_c: temp,
        remarks: remarks.trim() || null,
      });
      message.success(decision === 'REJECTED' ? 'Sample rejected at receipt' : 'Receipt recorded');
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Modal
      title="Record receipt in QC" open={open} onCancel={onClose} centered destroyOnClose width={620} afterClose={reset}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={mut.isPending}>Cancel</Button>,
        <Button key="ok" type="primary" danger={decision === 'REJECTED'} disabled={!!problem} loading={mut.isPending} onClick={submit}>
          {decision === 'REJECTED' ? 'Reject sample' : 'Record receipt'}
        </Button>,
      ]}
    >
      <div className="space-y-3">
        <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
          {RECEIPT_CHECKS.map((c) => (
            <li key={c.key} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="text-sm text-gray-800">{c.label}</span>
              <Radio.Group
                size="small" optionType="button" buttonStyle="solid" className="shrink-0"
                value={answers[c.key] === undefined ? undefined : answers[c.key] ? 'yes' : 'no'}
                onChange={(e) => setAnswers((p) => ({ ...p, [c.key]: e.target.value === 'yes' }))}
                options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
              />
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-[160px_1fr] gap-3">
          <F label="Temperature (°C)"><InputNumber value={temp ?? undefined} onChange={(v) => setTemp(v ?? null)} min={-100} max={100} className="w-full" placeholder="Optional" /></F>
          <F label="Decision *">
            <Radio.Group value={decision} onChange={(e) => setDecision(e.target.value)} optionType="button" buttonStyle="solid"
              options={[{ value: 'ACCEPTED', label: 'Accept' }, { value: 'ACCEPTED_WITH_REMARKS', label: 'Accept with remarks' }, { value: 'REJECTED', label: 'Reject' }]} />
          </F>
        </div>
        <F label={needsRemarks ? 'Remarks *' : 'Remarks'}>
          <Input.TextArea rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={1000}
            placeholder={needsRemarks ? 'What was found, and why the sample is accepted or rejected' : 'Optional'} />
        </F>
        {decision === 'REJECTED' && <div className="text-[12px] text-red-700">A rejected sample is cancelled and cannot be tested.</div>}
        {problem && <div className="text-[12px] text-amber-700">{problem}</div>}
      </div>
    </Modal>
  );
}

function CustodyModal({ open, onClose, id, storageOpts, currentLocId }: { open: boolean; onClose: () => void; id: string; storageOpts: { value: string; label: string }[]; currentLocId: string | null }) {
  const { message } = App.useApp();
  const mut = useAddCustody(id);
  const [action, setAction] = useState<CustodyAction>('TRANSFERRED');
  const [toLoc, setToLoc] = useState<string | undefined>();
  const [handler, setHandler] = useState('');
  const [remarks, setRemarks] = useState('');
  const submit = async () => {
    try { await mut.mutateAsync({ action, from_location_id: currentLocId, to_location_id: toLoc ?? null, handler_name: handler || null, remarks: remarks || null }); message.success('Custody event recorded'); onClose(); setToLoc(undefined); setHandler(''); setRemarks(''); }
    catch (e) { message.error(extractErr(e)); }
  };
  return (
    <Modal title="Record Custody Event" open={open} onCancel={onClose} onOk={submit} okText="Record" okButtonProps={{ loading: mut.isPending }} centered>
      <div className="space-y-3">
        <F label="Action"><Select value={action} onChange={setAction} className="w-full" options={CUSTODY_ACTIONS.map((a) => ({ value: a, label: a }))} /></F>
        <F label="To location"><Select value={toLoc} onChange={setToLoc} allowClear showSearch optionFilterProp="label" placeholder="Destination" className="w-full" options={storageOpts} /></F>
        <F label="Handler"><Input value={handler} onChange={(e) => setHandler(e.target.value)} /></F>
        <F label="Remarks"><Input.TextArea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></F>
      </div>
    </Modal>
  );
}

function AliquotModal({ open, onClose, id, storageOpts }: { open: boolean; onClose: () => void; id: string; storageOpts: { value: string; label: string }[] }) {
  const { message } = App.useApp();
  const mut = useAddAliquot(id);
  const [loc, setLoc] = useState<string | undefined>();
  const [temp, setTemp] = useState('');
  const [qty, setQty] = useState<number | null>(null);
  const [unit, setUnit] = useState('');
  const [expiry, setExpiry] = useState<Dayjs | null>(null);
  const submit = async () => {
    try { await mut.mutateAsync({ storage_location_id: loc ?? null, temp_zone: temp || null, quantity: qty, unit: unit || null, expiry_at: expiry ? expiry.toISOString() : null }); message.success('Aliquot created'); onClose(); setLoc(undefined); setTemp(''); setQty(null); setUnit(''); setExpiry(null); }
    catch (e) { message.error(extractErr(e)); }
  };
  return (
    <Modal title="Add Aliquot" open={open} onCancel={onClose} onOk={submit} okText="Create" okButtonProps={{ loading: mut.isPending }} centered>
      <div className="space-y-3">
        <F label="Storage location"><Select value={loc} onChange={setLoc} allowClear showSearch optionFilterProp="label" className="w-full" options={storageOpts} /></F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Temp zone"><Input value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="2-8°C" /></F>
          <F label="Expiry"><DatePicker value={expiry ?? undefined} onChange={(d) => setExpiry(d ?? null)} className="w-full" /></F>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <F label="Quantity"><InputNumber value={qty ?? undefined} onChange={(v) => setQty(v ?? null)} min={0} className="w-full" /></F>
          <F label="Unit"><Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="mL" /></F>
        </div>
      </div>
    </Modal>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  // `mono` renders the value in the data typeface (Roboto Mono) for GMP-critical
  // identifiers/quantities — lot/batch codes, IDs — per FQS-QK-UIUX-002 §5.
  return <div><div className="text-[11px] text-gray-500 uppercase tracking-wide">{label}</div><div className={`text-sm text-gray-900 mt-0.5${mono ? ' font-mono' : ''}`}>{value}</div></div>;
}
function F({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className="block text-[11px] font-medium text-gray-600 mb-1">{label}</label>{children}</div>;
}
function extractErr(err: unknown): string {
  return (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'Operation failed';
}
