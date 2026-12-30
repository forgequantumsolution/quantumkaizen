import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { App, Button, Drawer, Input, InputNumber, Select, Space, Spin, Table } from 'antd';
import { Eye, ShieldCheck } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import UnitSelect from './UnitSelect';
import SignDialog, { type SignValues } from './resources/SignDialog';
import { ReadinessLines } from './BatchReadiness';
import { EMPTY, F, ListHeader, StatusCell, extractErr, fmtQty, statusOptions, type StatusMeta } from './resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate, formatDateTime } from '@/lib/utils';
import { MATERIAL_TYPE_LABELS } from '@/lib/api/product';
import { useBatch } from '@/lib/api/batches';
import {
  useMarketRelease, useReleaseRecord, useReleaseRecords,
  type ReleaseRecord, type ReleaseStatus,
} from '@/lib/api/batchReleases';
import { usePageFilter } from '@/store/usePageFilter';

export const RELEASE_STATUS: Record<ReleaseStatus, StatusMeta> = {
  QC_APPROVED: { label: 'QC approved', tone: 'blue' },
  RELEASED: { label: 'Released', tone: 'green' },
  REJECTED: { label: 'Rejected', tone: 'red' },
};

/** Only manufactured batches go on to a market release; received materials end at the QC decision. */
const needsMarketRelease = (r: ReleaseRecord): boolean =>
  r.status === 'QC_APPROVED' && (r.material_type === 'FP' || r.material_type === 'IPC');

const byAt = (name: string | null, at: string | null): ReactNode =>
  name || at ? <span>{name ?? '—'}<span className="block text-[11px] text-gray-500">{formatDateTime(at)}</span></span> : '—';

export default function BatchReleasePage() {
  const canRelease = useHasPermission('batch.release');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.batch-release', 'status', undefined);
  const { data, isLoading } = useReleaseRecords({ status: status as ReleaseStatus | undefined });
  const rows = data?.data ?? [];

  const [viewingId, setViewingId] = useState<string | null>(null);
  const [releasing, setReleasing] = useState<ReleaseRecord | null>(null);

  return (
    <PageContainer>
      <ListHeader
        icon={ShieldCheck}
        title="Batch Release"
        subtitle="The QC usage decision on each batch and, for manufactured batches, the QA release to a market. Received materials (RM/PM) are closed by the QC decision; the QC decision itself is recorded from the Batches tab."
        status={status} onStatus={setStatus} statuses={statusOptions(RELEASE_STATUS)}
      />

      <Table<ReleaseRecord>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No release records match.')}
        onRow={(r) => ({ onClick: () => setViewingId(r.id), style: { cursor: 'pointer' } })}
        columns={[
          { title: 'Cert. No.', dataIndex: 'cert_no', width: 150, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Batch', dataIndex: 'batch_no', width: 140, render: (v: string) => <span className="font-mono">{v}</span> },
          {
            title: 'Product', width: 240,
            render: (_: unknown, r) => <span><span className="font-mono text-xs text-gray-500">{r.product_code}</span> {r.product_name}</span>,
          },
          { title: 'Type', width: 150, render: (_: unknown, r) => (r.material_type ? MATERIAL_TYPE_LABELS[r.material_type] : '—') },
          { title: 'Status', width: 120, render: (_: unknown, r) => <StatusCell status={r.status} meta={RELEASE_STATUS} /> },
          {
            title: 'QC decision', width: 190,
            render: (_: unknown, r) => (r.status === 'REJECTED' ? byAt(r.rejected_by, r.rejected_at) : byAt(r.qc_decision_by, r.qc_decision_at)),
          },
          { title: 'Released', width: 190, render: (_: unknown, r) => byAt(r.released_by, r.released_at) },
          { title: 'Market', dataIndex: 'market', width: 110, render: (v: string | null) => v ?? '—' },
          { title: 'Qty released', width: 130, align: 'right', render: (_: unknown, r) => fmtQty(r.qty_released, r.unit) },
          {
            title: '', width: 250, align: 'right',
            render: (_: unknown, r) => (
              <Space size={4} onClick={(e) => e.stopPropagation()}>
                <Button size="small" icon={<Eye size={12} />} onClick={() => setViewingId(r.id)}>View</Button>
                {canRelease && needsMarketRelease(r) && <Button size="small" type="primary" onClick={() => setReleasing(r)}>Release to market (QA)</Button>}
              </Space>
            ),
          },
        ]}
      />

      <ReleaseDrawer
        id={viewingId} onClose={() => setViewingId(null)}
        canRelease={canRelease} onRelease={(r) => { setViewingId(null); setReleasing(r); }}
      />
      <MarketReleaseDialog record={releasing} onClose={() => setReleasing(null)} />
    </PageContainer>
  );
}

function ReleaseDrawer({ id, onClose, canRelease, onRelease }: { id: string | null; onClose: () => void; canRelease: boolean; onRelease: (r: ReleaseRecord) => void }) {
  const { data: rec, isLoading, error } = useReleaseRecord(id ?? undefined);

  let body: ReactNode;
  if (isLoading) body = <div className="flex items-center justify-center py-24"><Spin /></div>;
  else if (!rec) body = <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{extractErr(error, 'The release record could not be loaded.')}</div>;
  else {
    const received = rec.material_type === 'RM' || rec.material_type === 'PM';
    body = (
      <div className="space-y-5">
        <StatusCell status={rec.status} meta={RELEASE_STATUS} />

        <Section title="Batch">
          <Field label="Batch no" value={<span className="font-mono">{rec.batch_no}</span>} />
          <Field label="Material type" value={rec.material_type ? MATERIAL_TYPE_LABELS[rec.material_type] : '—'} />
          <Field label="Product" value={`${rec.product_code} — ${rec.product_name}`} wide />
          <Field label="Batch size" value={fmtQty(rec.batch_size, rec.batch_unit)} />
          <Field label="Mfg / expiry" value={`${formatDate(rec.mfg_date)} / ${formatDate(rec.exp_date)}`} />
        </Section>

        <Section title="Decision">
          {rec.status === 'REJECTED' ? (
            <>
              <Field label="Rejected by" value={rec.rejected_by ?? '—'} />
              <Field label="Rejected at" value={formatDateTime(rec.rejected_at)} />
              <Field label="Reason" value={rec.reject_reason ?? '—'} wide />
            </>
          ) : (
            <>
              <Field label="QC decision by" value={rec.qc_decision_by ?? '—'} />
              <Field label="QC decision at" value={formatDateTime(rec.qc_decision_at)} />
            </>
          )}
          <Field label="Remarks" value={rec.remarks ?? '—'} wide />
        </Section>

        {received ? (
          <p className="text-[12px] text-gray-500">Received materials (RM/PM) are closed by the QC decision; there is no market release.</p>
        ) : rec.status !== 'REJECTED' && (
          <Section title="Market release (QA)">
            {rec.status === 'RELEASED' ? (
              <>
                <Field label="Released by" value={rec.released_by ?? '—'} />
                <Field label="Released at" value={formatDateTime(rec.released_at)} />
                <Field label="Market" value={rec.market ?? '—'} />
                <Field label="Quantity released" value={fmtQty(rec.qty_released, rec.unit)} />
              </>
            ) : (
              <div className="col-span-2 text-sm text-gray-500">Not released yet. The release is signed by a different person from the QC decision.</div>
            )}
          </Section>
        )}

        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-2">Readiness</div>
          <ReadinessLines lines={rec.readiness ?? []} />
        </div>
      </div>
    );
  }

  return (
    <Drawer
      title={rec ? `Release record ${rec.cert_no}` : 'Release record'} open={!!id} onClose={onClose} width={560} destroyOnClose
      extra={rec && canRelease && needsMarketRelease(rec) && <Button size="small" type="primary" onClick={() => onRelease(rec)}>Release to market (QA)</Button>}
    >
      {body}
    </Drawer>
  );
}

function MarketReleaseDialog({ record, onClose }: { record: ReleaseRecord | null; onClose: () => void }) {
  const { message } = App.useApp();
  const releaseMut = useMarketRelease();
  // The batch carries the markets it may go to; reading it needs batch.read, which this page already requires.
  const { data: batch } = useBatch(record?.batch_id);
  const markets = useMemo(
    () => (batch?.markets ?? '').split(',').map((m) => m.trim()).filter(Boolean),
    [batch?.markets],
  );

  const [market, setMarket] = useState('');
  const [qty, setQty] = useState<number | null>(null);
  const [unit, setUnit] = useState<string | null>(null);

  useEffect(() => {
    if (record) { setMarket(''); setQty(record.batch_size); setUnit(record.batch_unit); }
  }, [record]);
  // With a single market on the batch there is nothing to choose.
  useEffect(() => { if (record && markets.length === 1) setMarket(markets[0]); }, [record, markets]);

  const overBatch = record?.batch_size != null && qty != null && qty > record.batch_size;
  const valid = market.trim().length > 0 && qty != null && qty > 0 && !overBatch;

  const onSign = async (v: SignValues) => {
    if (!record || !valid || qty == null) return;
    try {
      const r = await releaseMut.mutateAsync({ id: record.id, market: market.trim(), qty_released: qty, unit: unit?.trim() || null, ...v });
      message.success(`Batch ${r.batch_no} released to ${r.market ?? market.trim()}`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <SignDialog
      open={!!record}
      title={`Release batch ${record?.batch_no ?? ''} to market`}
      description="You are signing the QA release of this QC-approved batch. You must not be the person who signed the QC decision."
      confirmLabel="Sign & release"
      confirmDisabled={!valid}
      loading={releaseMut.isPending}
      onCancel={onClose}
      onConfirm={onSign}
    >
      <F label="Market *" hint={markets.length > 0 ? `Markets on the batch: ${markets.join(', ')}.` : 'No markets are recorded on the batch; the server checks the market you enter.'}>
        {markets.length > 0 ? (
          <Select value={market || undefined} onChange={setMarket} className="w-full" placeholder="Choose a market" options={markets.map((m) => ({ value: m, label: m }))} />
        ) : (
          <Input value={market} onChange={(e) => setMarket(e.target.value)} maxLength={120} placeholder="e.g. IN" />
        )}
      </F>
      <div className="grid grid-cols-2 gap-3">
        <F label="Quantity released *" hint={overBatch ? <span className="text-red-600">More than the batch size ({fmtQty(record?.batch_size, record?.batch_unit)}).</span> : `Batch size: ${fmtQty(record?.batch_size, record?.batch_unit)}.`}>
          <InputNumber value={qty} onChange={setQty} min={0} className="w-full" status={overBatch ? 'error' : undefined} />
        </F>
        <F label="Unit"><UnitSelect value={unit} onChange={setUnit} placeholder="kg, L…" /></F>
      </div>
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
