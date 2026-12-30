// "Column and consumables used" on the test execution screen. Self-contained:
// it takes the id of the sample test and talks only to the column and
// run-usage addresses of lab inventory, never to result entry. It shows
// nothing when the user cannot read columns, when the test has not started, or
// when the feature is not set up on the server.
import { useState } from 'react';
import { Button, InputNumber, Modal, Select, Table, Tooltip } from 'antd';
import toast from 'react-hot-toast';
import { AlertTriangle, Ban, Cylinder, FlaskConical, Plus } from 'lucide-react';
import { apiError } from '@/components/record/recordApi';
import { ReasonModal, StatusTag, fmtDate, fmtDateTime } from '@/components/record/RecordParts';
import { useHasPermission } from '@/stores/authStore';
import UsageFormModal, { type UsageTarget } from './UsageFormModal';
import {
  CONSUMABLE_LABEL, CONSUMABLE_TYPES, num, useAddConsumable, useConsumableOptions, useRunUsage, useWithdrawConsumable,
  type ConsumableLine, type ConsumableType, type EligibleColumn, type RunUsage,
} from './api';

export default function RunUsagePanel({ sampleTestId, started }: { sampleTestId: string; /** The test has been started (it is no longer pending). */ started: boolean }) {
  const canRead = useHasPermission('lab_column.read');
  const canUse = useHasPermission('lab_column.use');
  const { data } = useRunUsage(sampleTestId, canRead && started);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [usage, setUsage] = useState<UsageTarget | null>(null);
  const [withdrawing, setWithdrawing] = useState<ConsumableLine | null>(null);
  const withdraw = useWithdrawConsumable(sampleTestId);
  if (!canRead || !started || !data) return null;

  const { test } = data;
  const editable = canUse && test.open;
  const runs = data.column_usage.filter((u) => !u.superseded);
  const start = (c: EligibleColumn) => {
    setPicking(false);
    setUsage({
      columnId: c.id, columnCode: c.code, pressureUnit: c.pressure_unit, overrideReasons: c.eligible ? undefined : c.reasons,
      test: { id: test.id, name: test.test_name, sampleRef: test.sample_ref, instrumentId: test.instrument_id, instrumentCode: test.instrument_code },
    });
  };

  return (
    <div className="mt-3 rounded-md border border-gray-200 bg-gray-50/60 p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-[12px] font-semibold text-gray-800">
          {test.chromatographic ? <Cylinder size={13} className="text-gray-500" /> : <FlaskConical size={13} className="text-gray-500" />}
          {test.chromatographic ? 'Column and consumables used' : 'Consumables used'}
        </h4>
        {editable && (
          <div className="flex items-center gap-2">
            {test.chromatographic && <Button size="small" icon={<Plus size={12} />} onClick={() => setPicking(true)}>Record column run</Button>}
            <Button size="small" icon={<Plus size={12} />} onClick={() => setAdding(true)}>Add reagent or standard</Button>
          </div>
        )}
      </div>

      {test.chromatographic && (runs.length === 0 ? (
        <p className="mb-2 text-[12px] text-amber-700">No column run recorded for this test yet.</p>
      ) : (
        <ul className="mb-2 space-y-1">
          {runs.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-gray-200 bg-white px-2.5 py-1.5 text-[12px]">
              <span className="font-medium text-gray-900">{u.column_code}</span>
              <span className="text-gray-600">{fmtDateTime(u.used_at)}</span>
              <span className="tabular-nums text-gray-700">{u.injections} injections</span>
              {u.plates !== null && <span className="tabular-nums text-gray-600">Plates {num(u.plates, 0)}</span>}
              {u.tailing !== null && <span className="tabular-nums text-gray-600">Tailing {num(u.tailing)}</span>}
              {u.resolution !== null && <span className="tabular-nums text-gray-600">Resolution {num(u.resolution)}</span>}
              {u.rsd_pct !== null && <span className="tabular-nums text-gray-600">%RSD {num(u.rsd_pct)}</span>}
              {u.breaches.length > 0 && <StatusTag tone="bad" title={u.breaches.join('; ')}><AlertTriangle size={11} aria-hidden />Outside limits</StatusTag>}
              {u.dedication_override && <StatusTag tone="warn" title={u.override_justification ?? undefined}>Outside dedication</StatusTag>}
              {u.corrects_id && <StatusTag tone="info" title={u.correction_reason ?? undefined}>Corrected</StatusTag>}
              <span className="ml-auto text-gray-500">{u.analyst_name ?? ''}</span>
              {editable && <Button size="small" type="link" className="!px-0" onClick={() => setUsage({ columnId: u.column_id, columnCode: u.column_code, pressureUnit: data.columns.find((c) => c.id === u.column_id)?.pressure_unit ?? 'bar', correcting: u })}>Correct</Button>}
            </li>
          ))}
        </ul>
      ))}

      {data.consumables.length === 0 ? (
        <p className="text-[12px] text-gray-500">No reagent, standard or solution recorded for this test yet.</p>
      ) : (
        <Table<ConsumableLine>
          size="small" rowKey="id" pagination={false} dataSource={data.consumables} scroll={{ x: 'max-content' }} rowClassName={(l) => (l.withdrawn ? 'opacity-60' : '')}
          columns={[
            { title: 'Item', render: (_, l) => <span className={l.withdrawn ? 'line-through' : ''}><span className="font-medium text-gray-900">{l.item_code}</span> {l.item_name}</span> },
            { title: 'Kind', render: (_, l) => l.item_type_name },
            { title: 'Lot', render: (_, l) => l.lot_no ?? '—' },
            { title: 'Quantity', align: 'right', render: (_, l) => (l.quantity === null ? '—' : `${num(l.quantity, 3)}${l.unit ? ` ${l.unit}` : ''}`) },
            { title: 'Expiry at use', render: (_, l) => (l.expiry_at ? fmtDate(l.expiry_at) : '—') },
            { title: 'Recorded', render: (_, l) => <span className="whitespace-nowrap">{fmtDateTime(l.used_at)}{l.used_by_name ? ` · ${l.used_by_name}` : ''}</span> },
            {
              title: '', align: 'right',
              render: (_, l) => (l.withdrawn
                ? <StatusTag tone="neutral" title={`${l.withdrawn_reason ?? ''}${l.withdrawn_by_name ? ` (${l.withdrawn_by_name})` : ''}`}>Withdrawn</StatusTag>
                : editable ? <Button size="small" type="link" danger className="!px-0" onClick={() => setWithdrawing(l)}>Withdraw</Button> : null),
            },
          ]}
        />
      )}

      <ColumnPicker open={picking} data={data} onCancel={() => setPicking(false)} onPick={start} />
      <AddConsumable open={adding} sampleTestId={sampleTestId} onClose={() => setAdding(false)} />
      <UsageFormModal target={usage} onClose={() => setUsage(null)} />
      <ReasonModal
        open={!!withdrawing} title={`Withdraw ${withdrawing?.item_code ?? ''} from this test`} busy={withdraw.isPending}
        intro="Use this for a line entered in error. The line stays on the record, marked withdrawn, with your reason. Stock already taken from the item is not put back: adjust it in Lab Resources if the material was not actually used."
        onCancel={() => setWithdrawing(null)}
        onOk={(reason) => withdrawing && withdraw.mutate({ lineId: withdrawing.id, reason }, { onSuccess: () => { toast.success('Line withdrawn'); setWithdrawing(null); }, onError: (e) => toast.error(apiError(e, 'The line could not be withdrawn.')) })}
      />
    </div>
  );
}

/** Every column that is not retired, eligible ones first; each ineligible one says why. */
function ColumnPicker({ open, data, onCancel, onPick }: { open: boolean; data: RunUsage; onCancel: () => void; onPick: (c: EligibleColumn) => void }) {
  const canOverride = data.can_override;
  return (
    <Modal open={open} onCancel={onCancel} footer={null} width={760} title="Choose the column used" destroyOnHidden>
      <p className="mb-2 text-[12px] text-gray-600">
        {[data.test.product_name, data.test.method].filter(Boolean).join(' · ') || data.test.test_name}. A column that cannot be used for this test is listed with the reason.
      </p>
      {data.columns.length === 0 ? <p className="py-8 text-center text-sm text-gray-500">No column is registered. Register one in Lab Resources, Columns.</p> : (
        <ul className="max-h-[52vh] divide-y divide-gray-100 overflow-y-auto rounded border border-gray-200">
          {data.columns.map((c) => {
            const allowed = c.eligible || (c.overridable && canOverride);
            return (
              <li key={c.id} className={`flex items-start gap-3 px-3 py-2 ${allowed ? '' : 'bg-gray-50'}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
                    <span className={`font-medium ${allowed ? 'text-gray-900' : 'text-gray-500'}`}>{c.code}</span>
                    <span className="text-gray-600">{c.chemistry}{c.dimensions ? ` · ${c.dimensions}` : ''}</span>
                    <span className="text-[11px] text-gray-500">{c.status_name} · {c.injections.toLocaleString('en-IN')} of {c.max_injections.toLocaleString('en-IN')} injections</span>
                  </div>
                  {c.dedicated_to.length > 0 && <div className="text-[11px] text-gray-500">Dedicated: {c.dedicated_to.join('; ')}</div>}
                  {c.reasons.map((r) => <div key={r} className="mt-0.5 flex items-start gap-1 text-[12px] text-red-700"><Ban size={12} className="mt-0.5 shrink-0" aria-hidden />{r}</div>)}
                  {c.warnings.map((w) => <div key={w} className="mt-0.5 flex items-start gap-1 text-[12px] text-amber-700"><AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />{w}</div>)}
                  {!c.eligible && c.overridable && <div className="mt-0.5 text-[12px] text-gray-600">{canOverride ? 'You may use it with a recorded justification.' : 'A person with the override permission may use it with a recorded justification.'}</div>}
                </div>
                <Tooltip title={allowed ? '' : 'This column cannot be used for this test'}>
                  <span><Button size="small" type={c.eligible ? 'primary' : 'default'} disabled={!allowed} onClick={() => onPick(c)}>{c.eligible ? 'Use' : 'Use with justification'}</Button></span>
                </Tooltip>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}

function AddConsumable({ open, sampleTestId, onClose }: { open: boolean; sampleTestId: string; onClose: () => void }) {
  const [type, setType] = useState<ConsumableType>('REAGENT');
  const [term, setTerm] = useState('');
  const [itemId, setItemId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState<number | null>(null);
  const options = useConsumableOptions(type, term, open);
  const add = useAddConsumable(sampleTestId);
  const item = options.data?.data.find((o) => o.id === itemId) ?? null;
  const reset = () => { setItemId(null); setQuantity(null); setTerm(''); };
  const close = () => { reset(); onClose(); };
  const valid = !!item && item.usable && (!item.has_stock || (!!quantity && quantity > 0 && (item.quantity === null || quantity <= item.quantity)));

  const submit = () => {
    if (!item) return;
    add.mutate({ item_type: type, item_id: item.id, quantity: quantity ?? null }, {
      onSuccess: () => { toast.success(`${item.code} recorded as used`); close(); },
      onError: (e) => toast.error(apiError(e, 'The item could not be recorded.')),
    });
  };

  return (
    <Modal open={open} onCancel={close} title="Add a reagent, standard or solution used" okText="Record as used" okButtonProps={{ disabled: !valid, loading: add.isPending }} onOk={submit} destroyOnHidden>
      <div className="space-y-3 pt-1">
        <label className="block text-[12px] font-medium text-gray-700">Kind
          <Select className="mt-1 w-full" value={type} onChange={(v) => { setType(v); reset(); }} options={CONSUMABLE_TYPES.map((t) => ({ value: t, label: CONSUMABLE_LABEL[t] }))} />
        </label>
        <label className="block text-[12px] font-medium text-gray-700">Item and lot
          <Select
            className="mt-1 w-full" showSearch allowClear filterOption={false} loading={options.isFetching} value={itemId} placeholder="Search by code, name or lot"
            onSearch={(t) => setTerm(t.trim())} onChange={(v) => { setItemId(v ?? null); setQuantity(null); }}
            notFoundContent={options.isFetching ? 'Searching' : 'Nothing found'}
            options={(options.data?.data ?? []).map((o) => ({
              value: o.id, disabled: !o.usable,
              label: `${o.code} · ${o.name}${o.lot_no ? ` · lot ${o.lot_no}` : ''}${o.expiry_at ? ` · expires ${fmtDate(o.expiry_at)}` : ''}${o.usable ? '' : ' · cannot be used'}`,
            }))}
          />
        </label>
        {item && !item.usable && <p className="text-[12px] text-red-700">{item.reason}</p>}
        {item?.has_stock && (
          <label className="block text-[12px] font-medium text-gray-700">Quantity used{item.unit ? ` (${item.unit})` : ''}
            <InputNumber className="mt-1 !w-full" min={0.001} max={item.quantity ?? undefined} value={quantity} onChange={setQuantity} />
            <span className="mt-1 block font-normal text-gray-500">In stock: {num(item.quantity, 3)}{item.unit ? ` ${item.unit}` : ''}. The quantity is taken from the stock of this lot.</span>
          </label>
        )}
        <p className="text-[12px] text-gray-500">An item that has expired or is not released cannot be recorded. Options that cannot be used are shown greyed out.</p>
      </div>
    </Modal>
  );
}
