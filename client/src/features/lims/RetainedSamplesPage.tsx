import { useEffect, useState, type ReactNode } from 'react';
import { App, Button, DatePicker, Drawer, Input, InputNumber, Modal, Select, Space, Spin, Table, Tooltip } from 'antd';
import { Archive, Eye, Plus, Tag } from 'lucide-react';
import type { Dayjs } from 'dayjs';
import PageContainer from '@/components/layout/PageContainer';
import UnitSelect from './UnitSelect';
import ReasonDialog from './ReasonDialog';
import LabelPrintDialog, { retainedLabel } from './LabelPrint';
import SignDialog, { MIN_REASON_LENGTH, type SignValues } from './resources/SignDialog';
import { EMPTY, F, ListHeader, Pill, StatusCell, endOfDayIso, extractErr, fmtQty, statusOptions, type StatusMeta } from './resources/shared';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { formatDate, formatDateTime } from '@/lib/utils';
import { useBatches } from '@/lib/api/batches';
import { useStorageLocations } from '@/lib/api/samples';
import { useUserDirectory } from '@/features/admin/users/hooks';
import {
  useCreateRetained, useDestroyRetained, useHoldRetained, useRetainedSample, useRetainedSamples, useWithdrawRetained,
  type RetainedSample, type RetainedStatus, type RetainedWithdrawal,
} from '@/lib/api/retainedSamples';
import { usePageFilter } from '@/store/usePageFilter';

export const RETAINED_STATUS: Record<RetainedStatus, StatusMeta> = {
  RETAINED: { label: 'Retained', tone: 'green' },
  ON_HOLD: { label: 'On hold', tone: 'amber' },
  DESTROYED: { label: 'Destroyed', tone: 'gray' },
};

const DUE_SOON_DAYS = 30;

function RetainUntilCell({ r }: { r: RetainedSample }) {
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      {formatDate(r.retain_until)}
      {r.status !== 'DESTROYED' && (
        r.retention_over
          ? <Pill tone="red">Period over</Pill>
          : <span className={`text-[11px] font-medium whitespace-nowrap ${r.days_left <= DUE_SOON_DAYS ? 'text-amber-700' : 'text-gray-500'}`}>{r.days_left} day{r.days_left === 1 ? '' : 's'} left</span>
      )}
    </span>
  );
}

export default function RetainedSamplesPage() {
  const canManage = useHasPermission('retained.manage');
  const [search, setSearch] = usePageFilter<string>('lims.retained-samples', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.retained-samples', 'status', undefined);
  const { data, isLoading } = useRetainedSamples({ search: search || undefined, status: status as RetainedStatus | undefined });
  const rows = data?.data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [labelFor, setLabelFor] = useState<RetainedSample | null>(null);

  return (
    <PageContainer>
      <ListHeader
        icon={Archive}
        title="Retained Samples"
        subtitle="Reserve samples kept for each batch until the retention period is over. Every withdrawal is recorded; destruction is signed by two people."
        search={search} onSearch={setSearch} searchPlaceholder="Search code / batch / product…"
        status={status} onStatus={setStatus} statuses={statusOptions(RETAINED_STATUS)}
        action={canManage && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>New retained sample</Button>}
      />

      <Table<RetainedSample>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No retained samples match.')}
        onRow={(r) => ({ onClick: () => setViewingId(r.id), style: { cursor: 'pointer' } })}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 150, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Batch', dataIndex: 'batch_no', width: 140, render: (v: string) => <span className="font-mono">{v}</span> },
          { title: 'Product', dataIndex: 'product_name', width: 240, ellipsis: true },
          {
            title: 'Remaining / total', width: 160, align: 'right',
            render: (_: unknown, r) => <span className="font-mono">{fmtQty(r.qty_remaining)} / {fmtQty(r.qty, r.unit)}</span>,
          },
          {
            title: 'Location', width: 220,
            render: (_: unknown, r) => (r.storage_location_name || r.position
              ? <span>{r.storage_location_name ?? '—'}{r.position && <span className="text-[11px] text-gray-500"> · {r.position}</span>}</span>
              : '—'),
          },
          { title: 'Retain until', width: 230, render: (_: unknown, r) => <RetainUntilCell r={r} /> },
          { title: 'Status', width: 110, render: (_: unknown, r) => <StatusCell status={r.status} meta={RETAINED_STATUS} /> },
          {
            title: '', width: 170, align: 'right',
            render: (_: unknown, r) => (
              <Space size={4} onClick={(e) => e.stopPropagation()}>
                <Button size="small" icon={<Tag size={12} />} onClick={() => setLabelFor(r)}>Label</Button>
                <Button size="small" icon={<Eye size={12} />} onClick={() => setViewingId(r.id)}>View</Button>
              </Space>
            ),
          },
        ]}
      />

      {canManage && <CreateDrawer open={createOpen} onClose={() => setCreateOpen(false)} />}
      <RetainedDrawer id={viewingId} onClose={() => setViewingId(null)} />
      <LabelPrintDialog label={labelFor ? retainedLabel(labelFor) : null} onClose={() => setLabelFor(null)} />
    </PageContainer>
  );
}

// ─── Create ────────────────────────────────────────────────────────────────

function CreateDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const createMut = useCreateRetained();
  const [batchId, setBatchId] = useState<string | undefined>();
  const [qty, setQty] = useState<number | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [locationId, setLocationId] = useState<string | undefined>();
  const [position, setPosition] = useState('');
  const [until, setUntil] = useState<Dayjs | null>(null);
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    if (open) { setBatchId(undefined); setQty(null); setUnit(null); setLocationId(undefined); setPosition(''); setUntil(null); setRemarks(''); }
  }, [open]);

  const submit = async () => {
    if (!batchId) return message.error('Choose a batch');
    if (qty == null || qty <= 0) return message.error('Enter a quantity greater than zero');
    if (!unit?.trim()) return message.error('Unit is required');
    try {
      const r = await createMut.mutateAsync({
        batch_id: batchId, qty, unit: unit.trim(),
        storage_location_id: locationId ?? null,
        position: position.trim() || null,
        retain_until: until ? endOfDayIso(until) : null,
        remarks: remarks.trim() || null,
      });
      message.success(`Retained sample ${r.code} recorded, kept until ${formatDate(r.retain_until)}`);
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Drawer
      title="New retained sample" open={open} onClose={onClose} width={480} destroyOnClose
      footer={<Space className="flex justify-end"><Button onClick={onClose}>Cancel</Button><Button type="primary" onClick={submit} loading={createMut.isPending}>Save</Button></Space>}
    >
      {/* The pickers load their lists only while the drawer is open. */}
      {open && (
        <div className="space-y-3">
          <BatchField value={batchId} onChange={(id, batchUnit) => { setBatchId(id); if (batchUnit && !unit) setUnit(batchUnit); }} />
          <div className="grid grid-cols-2 gap-3">
            <F label="Quantity *"><InputNumber value={qty} onChange={setQty} min={0} className="w-full" /></F>
            <F label="Unit *"><UnitSelect value={unit} onChange={setUnit} placeholder="g, mL, units…" /></F>
          </div>
          <LocationField value={locationId} onChange={setLocationId} />
          <F label="Position" hint="Shelf, rack or box within the location."><Input value={position} onChange={(e) => setPosition(e.target.value)} maxLength={80} /></F>
          <F label="Retain until" hint="Leave empty to use the batch expiry plus one year. A shorter period is refused.">
            <DatePicker value={until} onChange={(d) => setUntil(d)} className="w-full" />
          </F>
          <F label="Remarks"><Input.TextArea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={1000} /></F>
        </div>
      )}
    </Drawer>
  );
}

function BatchField({ value, onChange }: { value: string | undefined; onChange: (id: string | undefined, unit?: string) => void }) {
  const canReadBatches = useHasPermission('batch.read');
  const { data, isLoading } = useBatches({}, canReadBatches);
  // A rejected batch cannot have a retained sample.
  const batches = (data?.data ?? []).filter((b) => b.status !== 'REJECTED');
  return (
    <F label="Batch *" hint={canReadBatches ? 'Rejected batches are not listed.' : 'You need permission to read batches to choose one.'}>
      <Select
        value={value} onChange={(v) => onChange(v || undefined, batches.find((b) => b.id === v)?.unit)}
        loading={isLoading} disabled={!canReadBatches} showSearch optionFilterProp="label" className="w-full"
        placeholder="Choose a batch" notFoundContent={isLoading ? 'Loading…' : 'No batch found.'}
        options={batches.map((b) => ({ value: b.id, label: `${b.batch_no} — ${b.product_name} (exp. ${formatDate(b.exp_date)})` }))}
      />
    </F>
  );
}

/** The storage master has its own permission; without it the location is simply left out. */
function LocationField({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const canReadStorage = useHasPermission('storage.read');
  if (!canReadStorage) return null;
  return <LocationSelect value={value} onChange={onChange} />;
}
function LocationSelect({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const { data, isLoading } = useStorageLocations();
  const locations = (data?.data ?? []).filter((l) => l.is_active || l.id === value);
  return (
    <F label="Storage location">
      <Select
        value={value} onChange={(v) => onChange(v || undefined)} allowClear showSearch optionFilterProp="label" loading={isLoading} className="w-full"
        placeholder="Where the sample is kept"
        options={locations.map((l) => ({ value: l.id, label: `${l.code} — ${l.name}${l.temp_zone ? ` (${l.temp_zone})` : ''}` }))}
      />
    </F>
  );
}

// ─── Detail ────────────────────────────────────────────────────────────────

type Action = 'withdraw' | 'hold' | 'destroy' | null;

function RetainedDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { message } = App.useApp();
  const canManage = useHasPermission('retained.manage');
  const canDestroy = useHasPermission('retained.destroy');
  const { data: r, isLoading, error } = useRetainedSample(id ?? undefined);
  const holdMut = useHoldRetained();
  const [action, setAction] = useState<Action>(null);

  useEffect(() => { setAction(null); }, [id]);

  const onHold = async (reason: string) => {
    if (!r) return;
    const hold = r.status !== 'ON_HOLD';
    try {
      await holdMut.mutateAsync({ id: r.id, hold, reason });
      message.success(hold ? `${r.code} placed on hold` : `Hold on ${r.code} released`);
      setAction(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  let body: ReactNode;
  if (isLoading) body = <div className="flex items-center justify-center py-24"><Spin /></div>;
  else if (!r) body = <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{extractErr(error, 'The retained sample could not be loaded.')}</div>;
  else {
    const live = r.status !== 'DESTROYED';
    const onHoldNow = r.status === 'ON_HOLD';
    const destroyBlocked = onHoldNow
      ? 'On hold: release the hold before destroying.'
      : !r.retention_over ? `The retention period runs until ${formatDate(r.retain_until)} (${r.days_left} day${r.days_left === 1 ? '' : 's'} left).`
      : null;
    body = (
      <div className="space-y-5">
        <StatusCell status={r.status} meta={RETAINED_STATUS} />

        {onHoldNow && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            On hold: {r.hold_reason ?? 'no reason recorded'}
          </div>
        )}

        <Section title="Sample">
          <Field label="Batch" value={<span className="font-mono">{r.batch_no}</span>} />
          <Field label="Product" value={r.product_name} />
          <Field label="Quantity kept" value={fmtQty(r.qty, r.unit)} />
          <Field label="Remaining" value={fmtQty(r.qty_remaining, r.unit)} />
          <Field label="Storage location" value={r.storage_location_name ?? '—'} />
          <Field label="Position" value={r.position ?? '—'} />
          <Field label="Retain until" value={<RetainUntilCell r={r} />} wide />
          <Field label="Remarks" value={r.remarks ?? '—'} wide />
          {!live && (
            <>
              <Field label="Destroyed" value={formatDateTime(r.destroyed_at)} />
              <Field label="Method" value={r.destroy_method ?? '—'} />
            </>
          )}
        </Section>

        {live && (canManage || canDestroy) && (
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              {canManage && <Button onClick={() => setAction('withdraw')} disabled={r.qty_remaining <= 0}>Withdraw</Button>}
              {canManage && <Button onClick={() => setAction('hold')}>{onHoldNow ? 'Release hold' : 'Hold'}</Button>}
              {canDestroy && (
                <Tooltip title={destroyBlocked ?? undefined}>
                  <Button danger disabled={!!destroyBlocked} onClick={() => setAction('destroy')}>Destroy</Button>
                </Tooltip>
              )}
            </div>
            {canDestroy && destroyBlocked && <div className="mt-1.5 text-[11px] text-gray-500">Destroy is not available: {destroyBlocked}</div>}
          </div>
        )}

        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-2">Withdrawals ({r.withdrawals.length})</div>
          <Table<RetainedWithdrawal>
            size="small" rowKey="id" dataSource={r.withdrawals} pagination={false} locale={EMPTY('Nothing has been withdrawn.')}
            columns={[
              { title: 'When', width: 150, render: (_: unknown, w) => <span className="text-xs">{formatDateTime(w.at)}</span> },
              { title: 'Qty', width: 90, align: 'right', render: (_: unknown, w) => fmtQty(w.qty, r.unit) },
              {
                title: 'Purpose',
                render: (_: unknown, w) => <span>{w.purpose}{w.reference && <span className="block text-[11px] text-gray-500 font-mono">{w.reference}</span>}</span>,
              },
              { title: 'By', dataIndex: 'by', width: 120, render: (v: string | null) => v ?? '—' },
            ]}
          />
        </div>

        <div className="text-[11px] text-gray-500">Recorded {formatDateTime(r.created_at)}</div>
      </div>
    );
  }

  return (
    <Drawer title={r ? `Retained sample ${r.code}` : 'Retained sample'} open={!!id} onClose={onClose} width={600} destroyOnClose>
      {body}
      <WithdrawDialog sample={action === 'withdraw' ? r ?? null : null} onClose={() => setAction(null)} />
      <ReasonDialog
        open={action === 'hold'}
        title={r?.status === 'ON_HOLD' ? 'Release hold' : 'Place on hold'}
        description={r?.status === 'ON_HOLD'
          ? 'The sample goes back to retained and can be destroyed once its retention period is over.'
          : 'A sample on hold cannot be destroyed, for example while a complaint or investigation is open.'}
        confirmLabel={r?.status === 'ON_HOLD' ? 'Release hold' : 'Place on hold'}
        loading={holdMut.isPending}
        onCancel={() => setAction(null)}
        onConfirm={onHold}
      />
      <DestroyDialog sample={action === 'destroy' ? r ?? null : null} onClose={() => setAction(null)} />
    </Drawer>
  );
}

function WithdrawDialog({ sample, onClose }: { sample: RetainedSample | null; onClose: () => void }) {
  const { message } = App.useApp();
  const withdrawMut = useWithdrawRetained();
  const [qty, setQty] = useState<number | null>(null);
  const [purpose, setPurpose] = useState('');
  const [reference, setReference] = useState('');

  useEffect(() => { if (sample) { setQty(null); setPurpose(''); setReference(''); } }, [sample]);

  const remaining = sample?.qty_remaining ?? 0;
  const tooMuch = qty != null && qty > remaining;
  const purposeLength = purpose.trim().length;
  const valid = qty != null && qty > 0 && !tooMuch && purposeLength >= MIN_REASON_LENGTH;

  const submit = async () => {
    if (!sample || !valid || qty == null) return;
    try {
      const r = await withdrawMut.mutateAsync({ id: sample.id, qty, purpose: purpose.trim(), reference: reference.trim() || null });
      message.success(`Withdrawn ${fmtQty(qty, sample.unit)}; ${fmtQty(r.qty_remaining, r.unit)} remaining`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Modal
      title={`Withdraw from ${sample?.code ?? ''}`} open={!!sample} onCancel={onClose} centered destroyOnClose
      footer={[
        <Button key="cancel" onClick={onClose} disabled={withdrawMut.isPending}>Cancel</Button>,
        <Button key="ok" type="primary" disabled={!valid} loading={withdrawMut.isPending} onClick={submit}>Withdraw</Button>,
      ]}
    >
      <div className="space-y-3">
        <F label="Quantity *" hint={tooMuch ? <span className="text-red-600">Only {fmtQty(remaining, sample?.unit)} remains.</span> : `Remaining: ${fmtQty(remaining, sample?.unit)}.`}>
          <InputNumber value={qty} onChange={setQty} min={0} status={tooMuch ? 'error' : undefined} addonAfter={sample?.unit} style={{ width: 200 }} />
        </F>
        <F label="Purpose *" hint={purposeLength >= MIN_REASON_LENGTH ? undefined : `At least ${MIN_REASON_LENGTH} characters (${purposeLength}/${MIN_REASON_LENGTH}).`}>
          <Input.TextArea rows={3} value={purpose} onChange={(e) => setPurpose(e.target.value)} maxLength={500} placeholder="For example: complaint investigation, regulatory query" />
        </F>
        <F label="Reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} placeholder="Complaint, deviation or request number" /></F>
      </div>
    </Modal>
  );
}

/** Destruction carries two signatures: the person destroying and a witness, who must be someone else. */
function DestroyDialog({ sample, onClose }: { sample: RetainedSample | null; onClose: () => void }) {
  const { message } = App.useApp();
  const destroyMut = useDestroyRetained();
  const currentUserId = useAuthStore((s) => s.user?.id);
  const { data: directory, isLoading: usersLoading } = useUserDirectory();
  const witnesses = (directory?.items ?? []).filter((u) => u.id !== currentUserId);

  const [method, setMethod] = useState('');
  const [witnessId, setWitnessId] = useState<string | undefined>();
  const [witnessCredential, setWitnessCredential] = useState('');

  useEffect(() => { if (!sample) { setMethod(''); setWitnessId(undefined); setWitnessCredential(''); } }, [sample]);

  const methodOk = method.trim().length >= 3;
  const valid = methodOk && !!witnessId && witnessCredential.length > 0;

  const onSign = async (v: SignValues) => {
    if (!sample || !valid || !witnessId) return;
    try {
      await destroyMut.mutateAsync({ id: sample.id, method: method.trim(), witness_id: witnessId, witness_credential: witnessCredential, ...v });
      message.success(`Retained sample ${sample.code} destroyed`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <SignDialog
      open={!!sample}
      title={`Destroy retained sample ${sample?.code ?? ''}`}
      description="Destruction is final and needs two signatures: yours and a witness's. The witness enters their own password here, in your presence."
      confirmLabel="Sign & destroy"
      danger
      confirmDisabled={!valid}
      loading={destroyMut.isPending}
      onCancel={onClose}
      onConfirm={onSign}
    >
      <F label="Method of destruction *" hint="At least 3 characters, for example: incineration through the approved waste vendor.">
        <Input value={method} onChange={(e) => setMethod(e.target.value)} maxLength={200} />
      </F>
      <div className="rounded-md border border-gray-200 bg-gray-50/60 p-3 space-y-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Witness signature</div>
        <F label="Witness *">
          <Select
            value={witnessId} onChange={setWitnessId} loading={usersLoading} showSearch optionFilterProp="label" className="w-full"
            placeholder="Choose the witness (not yourself)"
            options={witnesses.map((u) => ({ value: u.id, label: u.designation ? `${u.name} — ${u.designation}` : u.name }))}
          />
        </F>
        <F label="Witness's password or signature PIN *">
          <Input.Password value={witnessCredential} onChange={(e) => setWitnessCredential(e.target.value)} autoComplete="off" placeholder="Entered by the witness" />
        </F>
      </div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 pt-1">Your signature</div>
    </SignDialog>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-2">{title}</div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-3">{children}</div>
    </div>
  );
}

function Field({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : undefined}>
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className="text-sm text-gray-900 mt-0.5 whitespace-pre-wrap break-words">{value}</div>
    </div>
  );
}
