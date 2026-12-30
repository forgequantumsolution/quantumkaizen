import { useEffect, useState } from 'react';
import { App, Button, Input, InputNumber, Modal, Select, Space, Table } from 'antd';
import { Cylinder, Plus } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import SignDialog, { type SignValues } from './SignDialog';
import { EMPTY, F, ListHeader, StatusCell, extractErr, statusOptions, type StatusMeta } from './shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDateTime } from '@/lib/utils';
import { useMethods } from '@/lib/api/lims';
import {
  useLabColumns, useCreateLabColumn, useSetLabColumnStatus,
  type ColumnManualStatus, type ColumnStatus, type LabColumn,
} from '@/lib/api/labInventory';
import { usePageFilter } from '@/store/usePageFilter';

export const COLUMN_STATUS: Record<ColumnStatus, StatusMeta> = {
  AVAILABLE: { label: 'Available', tone: 'green' },
  IN_USE: { label: 'In use', tone: 'blue' },
  QUARANTINED: { label: 'Quarantined', tone: 'amber' },
  RETIRED: { label: 'Retired', tone: 'gray' },
};

/**
 * What a person may set by hand from each status (setColumnStatus in the
 * service): retired is final, and a column in use on a test can only be retired.
 */
const NEXT_STATUS: Record<ColumnStatus, ColumnManualStatus[]> = {
  AVAILABLE: ['QUARANTINED', 'RETIRED'],
  QUARANTINED: ['AVAILABLE', 'RETIRED'],
  IN_USE: ['RETIRED'],
  RETIRED: [],
};

const MOVE_COPY: Record<ColumnManualStatus, { button: string; done: string; text: string; danger: boolean }> = {
  AVAILABLE: { button: 'Make available', done: 'made available', text: 'is fit for use and available to tests again', danger: false },
  QUARANTINED: { button: 'Quarantine', done: 'quarantined', text: 'is taken out of use until it is checked', danger: true },
  RETIRED: { button: 'Retire', done: 'retired', text: 'is retired. A retired column cannot be brought back', danger: true },
};

export default function ColumnsPage() {
  const { message } = App.useApp();
  const canCreate = useHasPermission('lab_column.create');
  const canUpdate = useHasPermission('lab_column.update');

  const [search, setSearch] = usePageFilter<string>('lims.resources.columns', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.resources.columns', 'status', undefined);
  const { data, isLoading } = useLabColumns({ search: search || undefined, status });
  const rows = data?.data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [move, setMove] = useState<{ to: ColumnManualStatus; row: LabColumn } | null>(null);
  const statusMut = useSetLabColumnStatus();

  const onSign = async (v: SignValues) => {
    if (!move) return;
    try {
      await statusMut.mutateAsync({ id: move.row.id, status: move.to, ...v });
      message.success(`${move.row.code} ${MOVE_COPY[move.to].done}`);
      setMove(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <PageContainer>
      <ListHeader
        icon={Cylinder}
        title="Columns"
        subtitle="Chromatography columns with injection count against rated life. Expand a row for its history."
        search={search} onSearch={setSearch} searchPlaceholder="Search code / chemistry / serial…"
        status={status} onStatus={setStatus} statuses={statusOptions(COLUMN_STATUS)}
        action={canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>New Column</Button>}
      />

      <Table<LabColumn>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No columns match.')}
        expandable={{ expandedRowRender: (c) => <ColumnHistory column={c} /> }}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 110, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          {
            title: 'Chemistry', dataIndex: 'chemistry', width: 200,
            render: (v: string, c) => <div><div className="text-gray-900">{v}</div>{c.dimensions && <div className="text-[11px] text-gray-500">{c.dimensions}</div>}</div>,
          },
          { title: 'Serial No', dataIndex: 'serial_no', width: 140, render: (v: string) => <span className="font-mono text-xs">{v}</span> },
          { title: 'Manufacturer', dataIndex: 'manufacturer', width: 140, render: (v: string | null) => v ?? '—' },
          {
            title: 'Methods', width: 200,
            render: (_: unknown, c) => (c.methods.length
              ? <span className="text-xs text-gray-700">{c.methods.map((m) => m.code).join(', ')}</span>
              : <span className="text-gray-400">Any</span>),
          },
          { title: 'Life used', width: 210, render: (_: unknown, c) => <LifeBar column={c} /> },
          { title: 'Status', width: 120, render: (_: unknown, c) => <StatusCell status={c.status} meta={COLUMN_STATUS} /> },
          {
            title: '', width: 220, align: 'right',
            render: (_: unknown, c) => (canUpdate ? (
              <Space size={4}>
                {NEXT_STATUS[c.status].map((to) => (
                  <Button
                    key={to} size="small" danger={MOVE_COPY[to].danger} type={to === 'AVAILABLE' ? 'primary' : to === 'RETIRED' ? 'text' : 'default'}
                    ghost={to === 'AVAILABLE'} onClick={() => setMove({ to, row: c })}
                  >
                    {MOVE_COPY[to].button}
                  </Button>
                ))}
              </Space>
            ) : null),
          },
        ]}
      />

      <CreateColumnModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <SignDialog
        open={!!move}
        title={move ? `${MOVE_COPY[move.to].button} ${move.row.code}` : ''}
        description={move && `You are signing that ${move.row.chemistry} (serial ${move.row.serial_no}) ${MOVE_COPY[move.to].text}.`}
        confirmLabel={move ? `Sign & ${MOVE_COPY[move.to].button.toLowerCase()}` : undefined}
        danger={move ? MOVE_COPY[move.to].danger : false}
        loading={statusMut.isPending}
        onCancel={() => setMove(null)}
        onConfirm={onSign}
      />
    </PageContainer>
  );
}

/** Injections against rated life: amber from 80 %, red from 95 %. */
function LifeBar({ column }: { column: LabColumn }) {
  const pct = column.life_used_pct;
  const colour = pct >= 95 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500';
  const text = pct >= 95 ? 'text-red-700' : pct >= 80 ? 'text-amber-700' : 'text-gray-600';
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-[11px]">
        <span className="text-gray-600 tabular-nums">{column.injections.toLocaleString('en-IN')} / {column.max_injections.toLocaleString('en-IN')}</span>
        <span className={`font-medium tabular-nums ${text}`}>{pct}%</span>
      </div>
      <div
        className="mt-1 h-1.5 rounded-full bg-gray-200 overflow-hidden"
        role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} aria-label="Column life used"
      >
        <div className={`h-full rounded-full ${colour}`} style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
    </div>
  );
}

function ColumnHistory({ column }: { column: LabColumn }) {
  return (
    <div className="space-y-3">
      {column.methods.length > 0 && (
        <div className="text-sm text-gray-700">
          <span className="text-[11px] text-gray-500 uppercase tracking-wide mr-2">Methods</span>
          {column.methods.map((m) => `${m.code} — ${m.name}`).join('; ')}
        </div>
      )}
      <div>
        <div className="text-[11px] text-gray-500 uppercase tracking-wide mb-1">History</div>
        {column.events.length === 0 ? (
          <div className="text-sm text-gray-400">No history recorded.</div>
        ) : (
          <ul className="space-y-1">
            {column.events.map((e) => (
              <li key={e.id} className="text-sm text-gray-800 flex gap-3">
                <span className="text-gray-500 tabular-nums w-44 shrink-0">{formatDateTime(e.occurred_at)}</span>
                <span className="flex-1">{e.event}</span>
                <span className="text-gray-500">{e.by_name ?? '—'}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function CreateColumnModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const createMut = useCreateLabColumn();
  // The method list has its own permission; without it the column is simply not tied to methods.
  const canReadMethods = useHasPermission('method.read');

  const [chemistry, setChemistry] = useState('');
  const [dimensions, setDimensions] = useState('');
  const [serialNo, setSerialNo] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [maxInjections, setMaxInjections] = useState<number | null>(null);
  const [methodIds, setMethodIds] = useState<string[]>([]);

  useEffect(() => {
    if (open) { setChemistry(''); setDimensions(''); setSerialNo(''); setManufacturer(''); setMaxInjections(null); setMethodIds([]); }
  }, [open]);

  const submit = async () => {
    if (!chemistry.trim()) return message.error('Chemistry is required');
    if (!serialNo.trim()) return message.error('Serial number is required');
    if (maxInjections == null || !Number.isInteger(maxInjections) || maxInjections < 1) return message.error('Max injections must be a whole number above zero');
    try {
      const c = await createMut.mutateAsync({
        chemistry: chemistry.trim(), dimensions: dimensions.trim() || null, serial_no: serialNo.trim(),
        manufacturer: manufacturer.trim() || null, max_injections: maxInjections, method_ids: methodIds,
      });
      message.success(`${c.code} registered`);
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal title="New Column" open={open} onCancel={onClose} onOk={submit} okText="Create" okButtonProps={{ loading: createMut.isPending }} centered destroyOnClose>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <F label="Chemistry *"><Input value={chemistry} onChange={(e) => setChemistry(e.target.value)} placeholder="e.g. C18" /></F>
          <F label="Dimensions"><Input value={dimensions} onChange={(e) => setDimensions(e.target.value)} placeholder="e.g. 250 × 4.6 mm, 5 µm" /></F>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <F label="Serial No *"><Input value={serialNo} onChange={(e) => setSerialNo(e.target.value)} /></F>
          <F label="Manufacturer"><Input value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} /></F>
        </div>
        <F label="Max injections *" hint="Rated life. The life-used bar turns amber at 80 % and red at 95 %.">
          <InputNumber value={maxInjections} onChange={setMaxInjections} min={1} precision={0} style={{ width: 180 }} />
        </F>
        {canReadMethods && <MethodsField value={methodIds} onChange={setMethodIds} />}
      </div>
    </Modal>
  );
}

/** Separate component so the method list is only requested by users who may read it. */
function MethodsField({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { data, isLoading } = useMethods();
  const methods = (data?.data ?? []).filter((m) => m.is_active);
  return (
    <F label="Methods" hint="The test methods this column is used for. Optional.">
      <Select
        mode="multiple" value={value} onChange={onChange} loading={isLoading} optionFilterProp="label" className="w-full"
        placeholder="Choose methods"
        options={methods.map((m) => ({ value: m.id, label: `${m.code} — ${m.name}` }))}
      />
    </F>
  );
}
