import { useEffect, useState } from 'react';
import { App, Button, DatePicker, Input, InputNumber, Modal, Space, Table } from 'antd';
import { Award, Plus } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import UnitSelect from '../UnitSelect';
import SignDialog, { type SignValues } from './SignDialog';
import {
  EMPTY, F, ListHeader, StatusCell, endOfDayIso, extractErr, fmtQty, startOfDayIso, statusOptions, type StatusMeta,
} from './shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate, formatDateTime } from '@/lib/utils';
import {
  useReferenceStandards, useCreateReferenceStandard, useReleaseReferenceStandard, useRecallReferenceStandard,
  useDisposeReferenceStandard, useIssueReferenceStandard,
  type ReferenceStandard, type RefStdStatus, type StandardIssuance,
} from '@/lib/api/labInventory';
import { usePageFilter } from '@/store/usePageFilter';

export const REF_STD_STATUS: Record<RefStdStatus, StatusMeta> = {
  QUARANTINE: { label: 'Quarantine', tone: 'amber' },
  RELEASED: { label: 'Released', tone: 'green' },
  RECALLED: { label: 'Recalled', tone: 'red' },
  DISPOSED: { label: 'Disposed', tone: 'gray' },
};

type SignKind = 'release' | 'recall' | 'dispose';
const SIGN_COPY: Record<SignKind, { verb: string; done: string; text: (r: ReferenceStandard) => string }> = {
  release: {
    verb: 'Release', done: 'released',
    text: (r) => `You are signing that ${r.name} (lot ${r.lot_no}) is fit for use. The person who entered the standard cannot release it.`,
  },
  recall: {
    verb: 'Recall', done: 'recalled',
    text: (r) => `You are signing that ${r.name} (lot ${r.lot_no}) is withdrawn from use. It can no longer be issued.`,
  },
  dispose: {
    verb: 'Dispose', done: 'disposed',
    text: (r) => `You are signing that ${r.name} (lot ${r.lot_no}) has been disposed of. This cannot be undone.`,
  },
};

/** Which signed moves the server accepts from each status (REFSTD_MOVES in the service). */
const canMove = (r: ReferenceStandard, kind: SignKind): boolean => {
  if (kind === 'release') return r.status === 'QUARANTINE' && !r.expired;
  if (kind === 'recall') return r.status === 'QUARANTINE' || r.status === 'RELEASED';
  return r.status !== 'DISPOSED';
};

export default function ReferenceStandardsPage() {
  const { message } = App.useApp();
  const canCreate = useHasPermission('ref_standard.create');
  const canRelease = useHasPermission('ref_standard.release');
  const canIssue = useHasPermission('ref_standard.issue');

  const [search, setSearch] = usePageFilter<string>('lims.resources.reference-standards', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.resources.reference-standards', 'status', undefined);
  const { data, isLoading } = useReferenceStandards({ search: search || undefined, status });
  const rows = data?.data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [sign, setSign] = useState<{ kind: SignKind; row: ReferenceStandard } | null>(null);
  const [issuing, setIssuing] = useState<ReferenceStandard | null>(null);
  const releaseMut = useReleaseReferenceStandard();
  const recallMut = useRecallReferenceStandard();
  const disposeMut = useDisposeReferenceStandard();
  const signMut = { release: releaseMut, recall: recallMut, dispose: disposeMut };

  const onSign = async (v: SignValues) => {
    if (!sign) return;
    try {
      await signMut[sign.kind].mutateAsync({ id: sign.row.id, ...v });
      message.success(`${sign.row.code} ${SIGN_COPY[sign.kind].done}`);
      setSign(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <PageContainer>
      <ListHeader
        icon={Award}
        title="Reference Standards"
        subtitle="Primary standards with potency, stock and an issuance log. Expand a row to see what was issued."
        search={search} onSearch={setSearch} searchPlaceholder="Search code / name / lot…"
        status={status} onStatus={setStatus} statuses={statusOptions(REF_STD_STATUS)}
        action={canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>New Reference Standard</Button>}
      />

      <Table<ReferenceStandard>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No reference standards match.')}
        expandable={{ expandedRowRender: (r) => <IssuanceLog standard={r} /> }}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 110, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          {
            title: 'Name', dataIndex: 'name', width: 230,
            render: (v: string, r) => (
              <div>
                <div className="text-gray-900">{v}</div>
                {(r.source || r.storage) && <div className="text-[11px] text-gray-500">{[r.source, r.storage].filter(Boolean).join(' · ')}</div>}
              </div>
            ),
          },
          { title: 'Lot No', dataIndex: 'lot_no', width: 130, render: (v: string) => <span className="font-mono text-xs">{v}</span> },
          { title: 'Potency', dataIndex: 'potency', width: 90, align: 'right', render: (v: number) => `${v}%` },
          { title: 'In stock', width: 110, align: 'right', render: (_: unknown, r) => fmtQty(r.quantity, r.unit) },
          { title: 'Received', width: 120, render: (_: unknown, r) => formatDate(r.received_at) },
          { title: 'Expiry', width: 120, render: (_: unknown, r) => formatDate(r.expiry_at) },
          { title: 'Issued', width: 80, align: 'right', render: (_: unknown, r) => r.issuances?.length ?? 0 },
          { title: 'Status', width: 170, render: (_: unknown, r) => <StatusCell status={r.status} meta={REF_STD_STATUS} expired={r.expired} /> },
          {
            title: '', width: 260, align: 'right',
            render: (_: unknown, r) => (
              <Space size={4}>
                {canRelease && canMove(r, 'release') && <Button size="small" type="primary" ghost onClick={() => setSign({ kind: 'release', row: r })}>Release</Button>}
                {canIssue && r.status === 'RELEASED' && !r.expired && <Button size="small" onClick={() => setIssuing(r)}>Issue</Button>}
                {canRelease && canMove(r, 'recall') && <Button size="small" danger onClick={() => setSign({ kind: 'recall', row: r })}>Recall</Button>}
                {canRelease && canMove(r, 'dispose') && <Button size="small" danger type="text" onClick={() => setSign({ kind: 'dispose', row: r })}>Dispose</Button>}
              </Space>
            ),
          },
        ]}
      />

      <CreateRefStdModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <IssueModal standard={issuing} onClose={() => setIssuing(null)} />
      <SignDialog
        open={!!sign}
        title={sign ? `${SIGN_COPY[sign.kind].verb} ${sign.row.code}` : ''}
        description={sign ? SIGN_COPY[sign.kind].text(sign.row) : undefined}
        confirmLabel={sign ? `Sign & ${SIGN_COPY[sign.kind].verb.toLowerCase()}` : undefined}
        danger={sign?.kind !== 'release'}
        loading={releaseMut.isPending || recallMut.isPending || disposeMut.isPending}
        onCancel={() => setSign(null)}
        onConfirm={onSign}
      />
    </PageContainer>
  );
}

function IssuanceLog({ standard }: { standard: ReferenceStandard }) {
  const log = standard.issuances ?? [];
  if (!log.length) return <div className="text-sm text-gray-400 py-1">Nothing has been issued from {standard.code} yet.</div>;
  return (
    <Table<StandardIssuance>
      size="small" rowKey="id" dataSource={log} pagination={false}
      columns={[
        { title: 'Issued at', width: 170, render: (_: unknown, i) => formatDateTime(i.issued_at) },
        { title: 'Quantity', width: 110, align: 'right', render: (_: unknown, i) => fmtQty(i.quantity, standard.unit) },
        { title: 'Issued to', dataIndex: 'issued_to', width: 180 },
        { title: 'Purpose', dataIndex: 'purpose' },
        { title: 'Issued by', dataIndex: 'issued_by_name', width: 170, render: (v: string | null) => v ?? '—' },
      ]}
    />
  );
}

function CreateRefStdModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const createMut = useCreateReferenceStandard();
  const [name, setName] = useState('');
  const [source, setSource] = useState('');
  const [lotNo, setLotNo] = useState('');
  const [potency, setPotency] = useState<number | null>(null);
  const [quantity, setQuantity] = useState<number | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [received, setReceived] = useState<Dayjs | null>(null);
  const [expiry, setExpiry] = useState<Dayjs | null>(null);
  const [storage, setStorage] = useState('');

  useEffect(() => {
    if (open) {
      setName(''); setSource(''); setLotNo(''); setPotency(null); setQuantity(null); setUnit(null);
      setReceived(dayjs()); setExpiry(null); setStorage('');
    }
  }, [open]);

  const submit = async () => {
    if (!name.trim()) return message.error('Name is required');
    if (!lotNo.trim()) return message.error('Lot number is required');
    if (potency == null || potency <= 0 || potency > 110) return message.error('Potency must be above 0 and at most 110 %');
    if (quantity == null || quantity <= 0) return message.error('Enter a quantity greater than zero');
    if (!unit?.trim()) return message.error('Unit is required');
    if (!expiry) return message.error('Expiry date is required');
    try {
      const r = await createMut.mutateAsync({
        name: name.trim(), source: source.trim() || null, lot_no: lotNo.trim(), potency, quantity, unit: unit.trim(),
        received_at: received ? startOfDayIso(received) : null, expiry_at: endOfDayIso(expiry), storage: storage.trim() || null,
      });
      message.success(`${r.code} created in quarantine`);
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal title="New Reference Standard" open={open} onCancel={onClose} onOk={submit} okText="Create" okButtonProps={{ loading: createMut.isPending }} centered destroyOnClose>
      <div className="space-y-3">
        <F label="Name *"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Paracetamol RS" /></F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Source"><Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. USP, EP, in-house" /></F>
          <F label="Lot No *"><Input value={lotNo} onChange={(e) => setLotNo(e.target.value)} /></F>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <F label="Potency % *"><InputNumber value={potency} onChange={setPotency} min={0} max={110} className="w-full" /></F>
          <F label="Quantity *"><InputNumber value={quantity} onChange={setQuantity} min={0} className="w-full" /></F>
          <F label="Unit *"><UnitSelect value={unit} onChange={setUnit} placeholder="mg, g…" /></F>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <F label="Received date"><DatePicker value={received} onChange={setReceived} className="w-full" /></F>
          <F label="Expiry date *"><DatePicker value={expiry} onChange={setExpiry} className="w-full" /></F>
        </div>
        <F label="Storage"><Input value={storage} onChange={(e) => setStorage(e.target.value)} placeholder="e.g. 2–8 °C, desiccator" /></F>
        <p className="text-[11px] text-gray-500">A new standard starts in quarantine and must be released by a second person.</p>
      </div>
    </Modal>
  );
}

function IssueModal({ standard, onClose }: { standard: ReferenceStandard | null; onClose: () => void }) {
  const { message } = App.useApp();
  const issueMut = useIssueReferenceStandard();
  const [quantity, setQuantity] = useState<number | null>(null);
  const [issuedTo, setIssuedTo] = useState('');
  const [purpose, setPurpose] = useState('');

  useEffect(() => { if (standard) { setQuantity(null); setIssuedTo(''); setPurpose(''); } }, [standard]);

  const submit = async () => {
    if (!standard) return;
    if (quantity == null || quantity <= 0) return message.error('Enter the quantity to issue');
    if (!issuedTo.trim()) return message.error('Say who the standard is issued to');
    if (!purpose.trim()) return message.error('Purpose is required');
    try {
      const r = await issueMut.mutateAsync({ id: standard.id, quantity, issued_to: issuedTo.trim(), purpose: purpose.trim() });
      message.success(`Issued — ${fmtQty(r.quantity, r.unit)} left in ${r.code}`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Modal title={`Issue — ${standard?.code ?? ''}`} open={!!standard} onCancel={onClose} onOk={submit} okText="Issue" okButtonProps={{ loading: issueMut.isPending }} centered destroyOnClose>
      <div className="space-y-3">
        <p className="text-sm text-gray-600">{standard?.name} — {fmtQty(standard?.quantity, standard?.unit)} in stock.</p>
        <F label="Quantity *">
          <InputNumber value={quantity} onChange={setQuantity} min={0} max={standard?.quantity} addonAfter={standard?.unit} className="w-full" />
        </F>
        <F label="Issued to *"><Input value={issuedTo} onChange={(e) => setIssuedTo(e.target.value)} placeholder="Analyst or section" /></F>
        <F label="Purpose *"><Input.TextArea rows={2} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Assay of batch B-1042" /></F>
      </div>
    </Modal>
  );
}
