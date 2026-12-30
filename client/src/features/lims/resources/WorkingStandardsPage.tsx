import { useEffect, useState } from 'react';
import { App, Button, Input, InputNumber, Modal, Select, Space, Table } from 'antd';
import { Beaker, Plus } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import SignDialog, { type SignValues } from './SignDialog';
import { EMPTY, F, ListHeader, StatusCell, extractErr, fmtQty, statusOptions, type StatusMeta } from './shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate } from '@/lib/utils';
import {
  useWorkingStandards, usePrepareWorkingStandard, useVerifyWorkingStandard, useRejectWorkingStandard, useReferenceStandards,
  type WorkingStandard, type WorkingStdStatus,
} from '@/lib/api/labInventory';
import { usePageFilter } from '@/store/usePageFilter';

export const WORKING_STD_STATUS: Record<WorkingStdStatus, StatusMeta> = {
  PENDING_VERIFICATION: { label: 'Pending verification', tone: 'amber' },
  RELEASED: { label: 'Released', tone: 'green' },
  REJECTED: { label: 'Rejected', tone: 'red' },
};

const MAX_SHELF_LIFE_DAYS = 1825;

export default function WorkingStandardsPage() {
  const { message } = App.useApp();
  const canCreate = useHasPermission('working_standard.create');
  const canVerify = useHasPermission('working_standard.verify');
  // The parent picker reads the reference-standard list, which has its own permission.
  const canReadParents = useHasPermission('ref_standard.read');

  const [search, setSearch] = usePageFilter<string>('lims.resources.working-standards', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.resources.working-standards', 'status', undefined);
  const { data, isLoading } = useWorkingStandards({ search: search || undefined, status });
  const rows = data?.data ?? [];

  const [prepareOpen, setPrepareOpen] = useState(false);
  const [sign, setSign] = useState<{ kind: 'verify' | 'reject'; row: WorkingStandard } | null>(null);
  const verifyMut = useVerifyWorkingStandard();
  const rejectMut = useRejectWorkingStandard();

  const onSign = async (v: SignValues) => {
    if (!sign) return;
    try {
      if (sign.kind === 'verify') await verifyMut.mutateAsync({ id: sign.row.id, ...v });
      else await rejectMut.mutateAsync({ id: sign.row.id, ...v });
      message.success(`${sign.row.code} ${sign.kind === 'verify' ? 'verified and released' : 'rejected'}`);
      setSign(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <PageContainer>
      <ListHeader
        icon={Beaker}
        title="Working Standards"
        subtitle="Prepared from a released reference standard and verified by a second person. Never outlives its parent."
        search={search} onSearch={setSearch} searchPlaceholder="Search code / name…"
        status={status} onStatus={setStatus} statuses={statusOptions(WORKING_STD_STATUS)}
        action={canCreate && canReadParents && <Button type="primary" icon={<Plus size={14} />} onClick={() => setPrepareOpen(true)}>Prepare Working Standard</Button>}
      />

      <Table<WorkingStandard>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No working standards match.')}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 110, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Name', dataIndex: 'name', width: 220 },
          {
            title: 'Reference standard', width: 220,
            render: (_: unknown, r) => <span><span className="font-mono text-xs text-gray-500">{r.reference_standard_code}</span> {r.reference_standard_name}</span>,
          },
          { title: 'Potency', dataIndex: 'potency', width: 90, align: 'right', render: (v: number) => `${v}%` },
          { title: 'Amount used', width: 120, align: 'right', render: (_: unknown, r) => fmtQty(r.amount_used, r.unit) },
          {
            title: 'Prepared', width: 170,
            render: (_: unknown, r) => <div><div>{formatDate(r.prepared_at)}</div><div className="text-[11px] text-gray-500">{r.prepared_by_name ?? '—'}</div></div>,
          },
          { title: 'Expiry', width: 120, render: (_: unknown, r) => formatDate(r.expiry_at) },
          { title: 'Status', width: 210, render: (_: unknown, r) => <StatusCell status={r.status} meta={WORKING_STD_STATUS} expired={r.expired} /> },
          {
            title: 'Decided', width: 170,
            render: (_: unknown, r) => (r.verified_at
              ? <div><div>{formatDate(r.verified_at)}</div><div className="text-[11px] text-gray-500">{r.verified_by_name ?? '—'}</div></div>
              : '—'),
          },
          {
            title: '', width: 160, align: 'right',
            render: (_: unknown, r) => (canVerify && r.status === 'PENDING_VERIFICATION' ? (
              <Space size={4}>
                {!r.expired && <Button size="small" type="primary" ghost onClick={() => setSign({ kind: 'verify', row: r })}>Verify</Button>}
                <Button size="small" danger onClick={() => setSign({ kind: 'reject', row: r })}>Reject</Button>
              </Space>
            ) : null),
          },
        ]}
      />

      <PrepareModal open={prepareOpen} onClose={() => setPrepareOpen(false)} />
      <SignDialog
        open={!!sign}
        title={sign ? `${sign.kind === 'verify' ? 'Verify' : 'Reject'} ${sign.row.code}` : ''}
        description={sign && (sign.kind === 'verify'
          ? `You are signing that ${sign.row.name} was prepared correctly and is released for use. The person who prepared it cannot verify it.`
          : `You are signing that ${sign.row.name} is rejected and must not be used. The person who prepared it cannot reject it.`)}
        confirmLabel={sign?.kind === 'verify' ? 'Sign & verify' : 'Sign & reject'}
        danger={sign?.kind === 'reject'}
        loading={verifyMut.isPending || rejectMut.isPending}
        onCancel={() => setSign(null)}
        onConfirm={onSign}
      />
    </PageContainer>
  );
}

function PrepareModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const prepareMut = usePrepareWorkingStandard();
  const { data, isLoading } = useReferenceStandards({ status: 'RELEASED' }, open);
  const parents = (data?.data ?? []).filter((r) => !r.expired);

  const [parentId, setParentId] = useState<string | undefined>();
  const [name, setName] = useState('');
  const [potency, setPotency] = useState<number | null>(null);
  const [shelfLife, setShelfLife] = useState<number | null>(null);
  const [amount, setAmount] = useState<number | null>(null);

  useEffect(() => {
    if (open) { setParentId(undefined); setName(''); setPotency(null); setShelfLife(null); setAmount(null); }
  }, [open]);

  const parent = parents.find((p) => p.id === parentId);

  const submit = async () => {
    if (!parent) return message.error('Choose a reference standard');
    if (!name.trim()) return message.error('Name is required');
    if (potency == null || potency <= 0 || potency > 110) return message.error('Potency must be above 0 and at most 110 %');
    if (shelfLife == null || !Number.isInteger(shelfLife) || shelfLife < 1 || shelfLife > MAX_SHELF_LIFE_DAYS) {
      return message.error(`Shelf life must be a whole number of days from 1 to ${MAX_SHELF_LIFE_DAYS}`);
    }
    if (amount == null || amount <= 0) return message.error('Enter the amount of reference standard used');
    try {
      const w = await prepareMut.mutateAsync({ reference_standard_id: parent.id, name: name.trim(), potency, shelf_life_days: shelfLife, amount });
      message.success(`${w.code} prepared — expires ${formatDate(w.expiry_at)}, awaiting verification`);
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal title="Prepare Working Standard" open={open} onCancel={onClose} onOk={submit} okText="Prepare" okButtonProps={{ loading: prepareMut.isPending }} centered destroyOnClose>
      <div className="space-y-3">
        <F label="Reference standard *" hint="Only released, in-date standards are listed.">
          <Select
            value={parentId} onChange={setParentId} loading={isLoading} showSearch optionFilterProp="label" className="w-full"
            placeholder="Choose the parent standard"
            notFoundContent={isLoading ? 'Loading…' : 'No released, in-date reference standard.'}
            options={parents.map((p) => ({ value: p.id, label: `${p.code} — ${p.name} (lot ${p.lot_no})` }))}
          />
        </F>
        <F label="Name *"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Paracetamol WS" /></F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Potency % *"><InputNumber value={potency} onChange={setPotency} min={0} max={110} className="w-full" /></F>
          <F label="Shelf life (days) *" hint={parent ? `Capped at the parent's expiry, ${formatDate(parent.expiry_at)}.` : `1 to ${MAX_SHELF_LIFE_DAYS} days.`}>
            <InputNumber value={shelfLife} onChange={setShelfLife} min={1} max={MAX_SHELF_LIFE_DAYS} precision={0} className="w-full" />
          </F>
        </div>
        <F label="Amount of reference standard used *" hint={parent ? `${fmtQty(parent.quantity, parent.unit)} of ${parent.code} in stock.` : 'Choose a reference standard to see its stock.'}>
          <InputNumber value={amount} onChange={setAmount} min={0} max={parent?.quantity} addonAfter={parent?.unit} disabled={!parent} className="w-full" />
        </F>
      </div>
    </Modal>
  );
}
