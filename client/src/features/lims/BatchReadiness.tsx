import { useState } from 'react';
import { App, Button, Drawer, Input, Spin, Tooltip } from 'antd';
import { CheckCircle2, XCircle } from 'lucide-react';
import SignDialog, { type SignValues } from './resources/SignDialog';
import { F, Pill, extractErr } from './resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { MATERIAL_TYPE_LABELS } from '@/lib/api/product';
import { useBatchReadiness, useQcDecision, type ReadinessLine } from '@/lib/api/batchReleases';

/** One line per check behind a usage decision: a tick or a cross, what was checked, and where it stands. */
export function ReadinessLines({ lines }: { lines: ReadinessLine[] }) {
  if (lines.length === 0) return <div className="text-sm text-gray-400">No checks recorded.</div>;
  return (
    <ul className="divide-y divide-gray-100 rounded-md border border-gray-200">
      {lines.map((l, i) => (
        <li key={`${l.item}-${l.reference}-${i}`} className="flex items-start gap-2.5 px-3 py-2">
          {l.ok
            ? <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" aria-label="Met" />
            : <XCircle size={16} className="text-red-600 shrink-0 mt-0.5" aria-label="Not met" />}
          <div className="min-w-0 flex-1">
            <div className="text-sm text-gray-900">{l.item}</div>
            <div className="text-[11px] text-gray-500 font-mono break-words">{l.reference}</div>
          </div>
          <span className={`text-[12px] font-medium whitespace-nowrap ${l.ok ? 'text-emerald-700' : 'text-red-700'}`}>{l.status}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The readiness checklist of a batch and, while it is still in quarantine or
 * under test, the signed QC usage decision.
 */
export function BatchDecisionDrawer({ batchId, onClose }: { batchId: string | null; onClose: () => void }) {
  const { message } = App.useApp();
  const canDecide = useHasPermission('batch.qc_decide');
  const { data, isLoading, error } = useBatchReadiness(batchId ?? undefined);
  const decideMut = useQcDecision();
  const [deciding, setDeciding] = useState<'APPROVE' | 'REJECT' | null>(null);
  const [remarks, setRemarks] = useState('');

  const open = (d: 'APPROVE' | 'REJECT') => { setRemarks(''); setDeciding(d); };

  const onSign = async (v: SignValues) => {
    if (!batchId || !deciding) return;
    try {
      const rec = await decideMut.mutateAsync({ batchId, decision: deciding, remarks: remarks.trim() || null, ...v });
      message.success(deciding === 'APPROVE' ? `Batch approved by QC — ${rec.cert_no}` : `Batch rejected — ${rec.cert_no}`);
      setDeciding(null);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  const undecided = data && (data.status === 'QUARANTINE' || data.status === 'UNDER_TEST');
  const received = data?.material_type === 'RM' || data?.material_type === 'PM';
  const notMet = data ? data.lines.filter((l) => !l.ok).length : 0;

  return (
    <Drawer title={data ? `Release — batch ${data.batch_no}` : 'Release'} open={!!batchId} onClose={onClose} width={560} destroyOnClose>
      {isLoading ? (
        <div className="flex items-center justify-center py-24"><Spin /></div>
      ) : !data ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{extractErr(error, 'The readiness of this batch could not be loaded.')}</div>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="text-sm text-gray-900">{data.product_name}</div>
            <div className="flex items-center gap-1.5 flex-wrap mt-1">
              <span className="text-[11px] text-gray-500">{data.material_type ? MATERIAL_TYPE_LABELS[data.material_type] : 'Material type not set'}</span>
              <Pill tone="gray">{data.status.replace(/_/g, ' ')}</Pill>
              {data.ready ? <Pill tone="green">Ready for a decision</Pill> : <Pill tone="red">{notMet} check{notMet === 1 ? '' : 's'} not met</Pill>}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-2">Readiness</div>
            <ReadinessLines lines={data.lines} />
          </div>

          <p className="text-[11px] text-gray-500">
            {received
              ? 'Received materials (raw and packaging) are closed by the QC decision: approval makes the stock unrestricted.'
              : 'After QC approval, QA releases the batch to a market from the Release tab. The two steps are signed by different people.'}
          </p>

          {undecided ? (
            canDecide ? (
              <div className="flex items-center gap-2 flex-wrap">
                <Tooltip title={data.ready ? undefined : 'Every readiness check must be met before the batch can be approved.'}>
                  <Button type="primary" disabled={!data.ready} onClick={() => open('APPROVE')}>Approve (QC)</Button>
                </Tooltip>
                <Button danger onClick={() => open('REJECT')}>Reject</Button>
                {!data.ready && <span className="text-[12px] text-amber-700">Not ready: {notMet} check{notMet === 1 ? '' : 's'} still to be met.</span>}
              </div>
            ) : (
              <div className="text-[12px] text-gray-500">You do not have permission to record the QC decision.</div>
            )
          ) : (
            <div className="text-[12px] text-gray-500">A decision is already recorded for this batch. See the Release tab for the record.</div>
          )}
        </div>
      )}

      <SignDialog
        open={!!deciding}
        title={deciding === 'REJECT' ? `Reject batch ${data?.batch_no ?? ''}` : `Approve batch ${data?.batch_no ?? ''} (QC)`}
        description={deciding === 'REJECT'
          ? 'You are signing the rejection of this batch. The stock is blocked and the batch is closed.'
          : 'You are signing the QC usage decision: every readiness check is met and the batch is approved.'}
        confirmLabel={deciding === 'REJECT' ? 'Sign & reject' : 'Sign & approve'}
        danger={deciding === 'REJECT'}
        loading={decideMut.isPending}
        onCancel={() => setDeciding(null)}
        onConfirm={onSign}
      >
        <F label="Remarks">
          <Input.TextArea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={1000} placeholder="Optional, printed on the record" />
        </F>
      </SignDialog>
    </Drawer>
  );
}
