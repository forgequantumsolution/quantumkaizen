import { useEffect, useState } from 'react';
import { App, Button, Checkbox, DatePicker, Input, InputNumber, Modal, Space, Table } from 'antd';
import { FlaskConical, Plus } from 'lucide-react';
import type { Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import UnitSelect from '../UnitSelect';
import SignDialog, { type SignValues } from './SignDialog';
import { EMPTY, F, ListHeader, StatusCell, endOfDayIso, extractErr, fmtQty, statusOptions, type StatusMeta } from './shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate } from '@/lib/utils';
import {
  useReagents, useCreateReagent, useReleaseReagent, useQuarantineReagent, useConsumeReagent,
  type Reagent, type ReagentStatus,
} from '@/lib/api/labInventory';
import { usePageFilter } from '@/store/usePageFilter';

export const REAGENT_STATUS: Record<ReagentStatus, StatusMeta> = {
  QUARANTINE: { label: 'Quarantine', tone: 'amber' },
  IN_USE: { label: 'In use', tone: 'green' },
  CONSUMED: { label: 'Consumed', tone: 'gray' },
};

type SignAction = { kind: 'release' | 'quarantine'; row: Reagent };

export default function ReagentsPage() {
  const { message } = App.useApp();
  const canCreate = useHasPermission('reagent.create');
  const canRelease = useHasPermission('reagent.release');
  const canUpdate = useHasPermission('reagent.update');

  const [search, setSearch] = usePageFilter<string>('lims.resources.reagents', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.resources.reagents', 'status', undefined);
  const { data, isLoading } = useReagents({ search: search || undefined, status });
  const rows = data?.data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [sign, setSign] = useState<SignAction | null>(null);
  const [using, setUsing] = useState<Reagent | null>(null);
  const releaseMut = useReleaseReagent();
  const quarantineMut = useQuarantineReagent();

  const onSign = async (v: SignValues) => {
    if (!sign) return;
    try {
      if (sign.kind === 'release') await releaseMut.mutateAsync({ id: sign.row.id, ...v });
      else await quarantineMut.mutateAsync({ id: sign.row.id, ...v });
      message.success(sign.kind === 'release' ? `${sign.row.code} released for use` : `${sign.row.code} moved to quarantine`);
      setSign(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <PageContainer>
      <ListHeader
        icon={FlaskConical}
        title="Reagents"
        subtitle="Reagent lots with expiry and stock. A GxP lot starts in quarantine and is released by a second person."
        search={search} onSearch={setSearch} searchPlaceholder="Search code / name / lot…"
        status={status} onStatus={setStatus} statuses={statusOptions(REAGENT_STATUS)}
        action={canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>New Reagent</Button>}
      />

      <Table<Reagent>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No reagent lots match.')}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 110, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          {
            title: 'Name', dataIndex: 'name', width: 240,
            render: (v: string, r) => (
              <div>
                <div className="text-gray-900">{v}{!r.is_gxp && <span className="ml-1.5 text-[10px] text-gray-400 uppercase">non-GxP</span>}</div>
                {r.remarks && <div className="text-[11px] text-gray-500 truncate max-w-[260px]">{r.remarks}</div>}
              </div>
            ),
          },
          { title: 'Grade', dataIndex: 'grade', width: 110, render: (v: string | null) => v ?? '—' },
          { title: 'Lot No', dataIndex: 'lot_no', width: 130, render: (v: string) => <span className="font-mono text-xs">{v}</span> },
          { title: 'Supplier', dataIndex: 'supplier_name', width: 150, render: (v: string | null) => v ?? '—' },
          { title: 'In stock', width: 110, align: 'right', render: (_: unknown, r) => fmtQty(r.quantity, r.unit) },
          { title: 'Expiry', width: 120, render: (_: unknown, r) => formatDate(r.expiry_at) },
          { title: 'Status', width: 170, render: (_: unknown, r) => <StatusCell status={r.status} meta={REAGENT_STATUS} expired={r.expired} /> },
          {
            title: '', width: 220, align: 'right',
            render: (_: unknown, r) => (
              <Space size={4}>
                {canRelease && r.status === 'QUARANTINE' && !r.expired && <Button size="small" type="primary" ghost onClick={() => setSign({ kind: 'release', row: r })}>Release</Button>}
                {canUpdate && r.status === 'IN_USE' && <Button size="small" onClick={() => setUsing(r)}>Record use</Button>}
                {canUpdate && r.status === 'IN_USE' && <Button size="small" danger onClick={() => setSign({ kind: 'quarantine', row: r })}>Quarantine</Button>}
              </Space>
            ),
          },
        ]}
      />

      <CreateReagentModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <RecordUseModal reagent={using} onClose={() => setUsing(null)} />
      <SignDialog
        open={!!sign}
        title={sign?.kind === 'release' ? `Release ${sign.row.code}` : `Quarantine ${sign?.row.code ?? ''}`}
        description={sign?.kind === 'release'
          ? `You are signing that ${sign.row.name} (lot ${sign.row.lot_no}) is fit for use. The person who entered the lot cannot release it.`
          : `You are signing that ${sign?.row.name ?? ''} (lot ${sign?.row.lot_no ?? ''}) is taken out of use.`}
        confirmLabel={sign?.kind === 'release' ? 'Sign & release' : 'Sign & quarantine'}
        danger={sign?.kind === 'quarantine'}
        loading={releaseMut.isPending || quarantineMut.isPending}
        onCancel={() => setSign(null)}
        onConfirm={onSign}
      />
    </PageContainer>
  );
}

function CreateReagentModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const createMut = useCreateReagent();
  const [name, setName] = useState('');
  const [grade, setGrade] = useState('');
  const [lotNo, setLotNo] = useState('');
  const [supplier, setSupplier] = useState('');
  const [quantity, setQuantity] = useState<number | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [expiry, setExpiry] = useState<Dayjs | null>(null);
  const [isGxp, setIsGxp] = useState(true);
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    if (open) {
      setName(''); setGrade(''); setLotNo(''); setSupplier(''); setQuantity(null); setUnit(null);
      setExpiry(null); setIsGxp(true); setRemarks('');
    }
  }, [open]);

  const submit = async () => {
    if (!name.trim()) return message.error('Name is required');
    if (!lotNo.trim()) return message.error('Lot number is required');
    if (quantity == null || quantity <= 0) return message.error('Enter a quantity greater than zero');
    if (!unit?.trim()) return message.error('Unit is required');
    if (!expiry) return message.error('Expiry date is required');
    try {
      const r = await createMut.mutateAsync({
        name: name.trim(), grade: grade.trim() || null, lot_no: lotNo.trim(), supplier_name: supplier.trim() || null,
        quantity, unit: unit.trim(), expiry_at: endOfDayIso(expiry), is_gxp: isGxp, remarks: remarks.trim() || null,
      });
      message.success(`${r.code} created${r.status === 'QUARANTINE' ? ' in quarantine' : ''}`);
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal title="New Reagent" open={open} onCancel={onClose} onOk={submit} okText="Create" okButtonProps={{ loading: createMut.isPending }} centered destroyOnClose>
      <div className="space-y-3">
        <F label="Name *"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acetonitrile" /></F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Grade"><Input value={grade} onChange={(e) => setGrade(e.target.value)} placeholder="e.g. HPLC" /></F>
          <F label="Lot No *"><Input value={lotNo} onChange={(e) => setLotNo(e.target.value)} /></F>
        </div>
        <F label="Supplier"><Input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></F>
        <div className="grid grid-cols-3 gap-3">
          <F label="Quantity *"><InputNumber value={quantity} onChange={setQuantity} min={0} className="w-full" /></F>
          <F label="Unit *"><UnitSelect value={unit} onChange={setUnit} placeholder="mL, g…" /></F>
          <F label="Expiry date *"><DatePicker value={expiry} onChange={setExpiry} className="w-full" /></F>
        </div>
        <Checkbox checked={isGxp} onChange={(e) => setIsGxp(e.target.checked)}>GxP reagent</Checkbox>
        <p className="text-[11px] text-gray-500 -mt-1">
          {isGxp ? 'Starts in quarantine and must be released by a second person.' : 'Goes straight into use without a release step.'}
        </p>
        <F label="Remarks"><Input.TextArea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></F>
      </div>
    </Modal>
  );
}

function RecordUseModal({ reagent, onClose }: { reagent: Reagent | null; onClose: () => void }) {
  const { message } = App.useApp();
  const consumeMut = useConsumeReagent();
  const [quantity, setQuantity] = useState<number | null>(null);
  const [remarks, setRemarks] = useState('');

  useEffect(() => { if (reagent) { setQuantity(null); setRemarks(''); } }, [reagent]);

  const submit = async () => {
    if (!reagent) return;
    if (quantity == null || quantity <= 0) return message.error('Enter the quantity used');
    try {
      const r = await consumeMut.mutateAsync({ id: reagent.id, quantity, remarks: remarks.trim() || null });
      message.success(r.status === 'CONSUMED' ? `${r.code} fully consumed` : `${fmtQty(r.quantity, r.unit)} left in ${r.code}`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Modal title={`Record use — ${reagent?.code ?? ''}`} open={!!reagent} onCancel={onClose} onOk={submit} okText="Record" okButtonProps={{ loading: consumeMut.isPending }} centered destroyOnClose>
      <div className="space-y-3">
        <p className="text-sm text-gray-600">{reagent?.name} — {fmtQty(reagent?.quantity, reagent?.unit)} in stock.</p>
        <F label="Quantity used *">
          <InputNumber value={quantity} onChange={setQuantity} min={0} max={reagent?.quantity} addonAfter={reagent?.unit} className="w-full" />
        </F>
        <F label="Remarks" hint="Replaces the remarks shown on the lot.">
          <Input.TextArea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </F>
      </div>
    </Modal>
  );
}
