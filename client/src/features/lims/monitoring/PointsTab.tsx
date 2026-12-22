import { useEffect, useState } from 'react';
import { App, Button, Input, Modal, Radio, Select, Switch, Table } from 'antd';
import { Pencil, Plus } from 'lucide-react';
import { EMPTY, F, Pill, extractErr } from '../resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDate, formatDateTime } from '@/lib/utils';
import {
  FREQUENCY_LABELS, WATER_SYSTEM_LABELS, parameterMeta, parametersFor, useCreatePoint, useMonitoringPoints, useUpdatePoint,
  type MonFrequency, type MonitoringCatalog, type MonitoringPoint, type PointKind,
} from '@/lib/api/monitoring';

export default function PointsTab({ catalog }: { catalog: MonitoringCatalog | undefined }) {
  const canManage = useHasPermission('monitoring.manage');
  const [kind, setKind] = useState<PointKind | undefined>();
  const { data, isLoading } = useMonitoringPoints({ kind });
  const rows = data?.data ?? [];
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<MonitoringPoint | null>(null);

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <Select
          value={kind} onChange={(v) => setKind(v || undefined)} allowClear placeholder="Rooms and water" style={{ width: 200 }}
          options={[{ value: 'EM', label: 'Rooms (environmental)' }, { value: 'WATER', label: 'Water' }]}
        />
        {canManage && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>New point</Button>}
      </div>

      <Table<MonitoringPoint>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No sampling points yet.')}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 140, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Kind', width: 100, render: (_: unknown, r) => (r.kind === 'EM' ? 'Room' : 'Water') },
          { title: 'Room', dataIndex: 'room', width: 150, render: (v: string | null) => v ?? '—' },
          { title: 'Location', dataIndex: 'location', width: 240 },
          { title: 'Grade / system', width: 150, render: (_: unknown, r) => (r.kind === 'EM' ? `Grade ${r.grade ?? '—'}` : r.water_system ? `${r.water_system} · ${WATER_SYSTEM_LABELS[r.water_system] ?? ''}` : '—') },
          {
            title: 'Parameters', width: 320,
            render: (_: unknown, r) => <span className="flex flex-wrap gap-1">{r.parameters.map((p) => <Pill key={p} tone="gray">{parameterMeta(catalog, r.kind, p).label}</Pill>)}</span>,
          },
          { title: 'Frequency', width: 120, render: (_: unknown, r) => FREQUENCY_LABELS[r.frequency] ?? r.frequency },
          { title: 'Last sampled', width: 160, render: (_: unknown, r) => <span className="text-xs">{r.last_sampled_at ? formatDateTime(r.last_sampled_at) : 'Never'}</span> },
          {
            title: 'Next due', width: 170,
            render: (_: unknown, r) => (
              <span className="inline-flex items-center gap-1.5 text-xs">
                {r.next_due_at ? formatDate(r.next_due_at) : '—'}
                {r.overdue && <Pill tone="red">Overdue</Pill>}
              </span>
            ),
          },
          { title: 'In use', width: 90, render: (_: unknown, r) => (r.is_active ? <Pill tone="green">Active</Pill> : <Pill tone="gray">Not in use</Pill>) },
          {
            title: '', width: 80, align: 'right', fixed: 'right',
            render: (_: unknown, r) => (canManage ? <Button size="small" icon={<Pencil size={12} />} onClick={() => setEditing(r)}>Edit</Button> : null),
          },
        ]}
      />

      {canManage && <PointDialog open={createOpen} point={null} catalog={catalog} onClose={() => setCreateOpen(false)} />}
      {canManage && <PointDialog open={!!editing} point={editing} catalog={catalog} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Create, or edit when `point` is given. Code, kind and grade / water system are fixed once the point exists. */
function PointDialog({ open, point, catalog, onClose }: { open: boolean; point: MonitoringPoint | null; catalog: MonitoringCatalog | undefined; onClose: () => void }) {
  const { message } = App.useApp();
  const createMut = useCreatePoint();
  const updateMut = useUpdatePoint();
  const editing = !!point;

  const [code, setCode] = useState('');
  const [kind, setKind] = useState<PointKind>('EM');
  const [room, setRoom] = useState('');
  const [location, setLocation] = useState('');
  const [grade, setGrade] = useState<string | undefined>();
  const [system, setSystem] = useState<string | undefined>();
  const [parameters, setParameters] = useState<string[]>([]);
  const [frequency, setFrequency] = useState<MonFrequency>('WEEKLY');
  const [active, setActive] = useState(true);

  useEffect(() => {
    if (!open) return;
    setCode(point?.code ?? ''); setKind(point?.kind ?? 'EM'); setRoom(point?.room ?? ''); setLocation(point?.location ?? '');
    setGrade(point?.grade ?? undefined); setSystem(point?.water_system ?? undefined); setParameters(point?.parameters ?? []);
    setFrequency(point?.frequency ?? 'WEEKLY'); setActive(point?.is_active ?? true);
  }, [open, point]);

  const scope = kind === 'EM' ? grade : system;
  const allowed = parametersFor(catalog, kind, scope);
  // Changing the grade or the system drops the choices that no longer apply.
  const chosen = parameters.filter((p) => allowed.includes(p));

  const problem = !editing && code.trim().length < 2 ? 'Enter a code of at least 2 characters.'
    : location.trim().length < 2 ? 'Describe the location (at least 2 characters).'
    : !scope ? (kind === 'EM' ? 'Select the cleanroom grade.' : 'Select the water system.')
    : chosen.length === 0 ? 'Choose at least one parameter.'
    : null;
  const pending = createMut.isPending || updateMut.isPending;

  const submit = async () => {
    if (problem) return;
    try {
      if (point) {
        const u = await updateMut.mutateAsync({ id: point.id, room: room.trim() || null, location: location.trim(), parameters: chosen, frequency, is_active: active });
        message.success(`${u.code} saved`);
      } else {
        const c = await createMut.mutateAsync({
          code: code.trim(), kind, room: room.trim() || null, location: location.trim(),
          grade: kind === 'EM' ? grade : null, water_system: kind === 'WATER' ? system : null, parameters: chosen, frequency,
        });
        message.success(`Point ${c.code} created`);
      }
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal
      title={point ? `Edit point ${point.code}` : 'New sampling point'} open={open} onCancel={onClose} centered destroyOnClose width={560} maskClosable={!pending}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={pending}>Cancel</Button>,
        <Button key="ok" type="primary" disabled={!!problem} loading={pending} onClick={submit}>{point ? 'Save' : 'Create point'}</Button>,
      ]}
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <F label="Code *" hint={editing ? 'The code cannot be changed.' : undefined}>
            <Input value={code} onChange={(e) => setCode(e.target.value)} maxLength={40} disabled={editing} placeholder="For example: EM-A-01" className="font-mono" />
          </F>
          <F label="Kind *">
            <Radio.Group
              value={kind} disabled={editing} optionType="button" buttonStyle="solid"
              onChange={(e) => { setKind(e.target.value); setParameters([]); }}
              options={[{ value: 'EM', label: 'Room' }, { value: 'WATER', label: 'Water' }]}
            />
          </F>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <F label="Room"><Input value={room} onChange={(e) => setRoom(e.target.value)} maxLength={120} placeholder="For example: Filling room 2" /></F>
          {kind === 'EM' ? (
            <F label="Cleanroom grade *" hint={editing ? 'Fixed once the point exists.' : undefined}>
              <Select value={grade} onChange={setGrade} disabled={editing} className="w-full" placeholder="Grade" options={(catalog?.grades ?? []).map((g) => ({ value: g, label: `Grade ${g}` }))} />
            </F>
          ) : (
            <F label="Water system *" hint={editing ? 'Fixed once the point exists.' : undefined}>
              <Select value={system} onChange={setSystem} disabled={editing} className="w-full" placeholder="System" options={(catalog?.water_systems ?? []).map((s) => ({ value: s, label: `${s} — ${WATER_SYSTEM_LABELS[s] ?? s}` }))} />
            </F>
          )}
        </div>
        <F label="Location *" hint="Where exactly the sample is taken."><Input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} placeholder="For example: Under LAF, left of filling needle" /></F>
        <F label={kind === 'EM' ? 'Methods *' : 'Parameters *'} hint={scope ? `Only those with a limit for ${kind === 'EM' ? `Grade ${scope}` : scope} are listed.` : `Select the ${kind === 'EM' ? 'grade' : 'water system'} first.`}>
          <Select
            mode="multiple" value={chosen} onChange={setParameters} disabled={!scope} className="w-full" placeholder="Choose" optionFilterProp="label"
            options={allowed.map((p) => ({ value: p, label: parameterMeta(catalog, kind, p).label }))}
          />
        </F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Frequency *">
            <Select value={frequency} onChange={setFrequency} className="w-full" options={(catalog?.frequencies ?? ['WEEKLY']).map((f) => ({ value: f, label: FREQUENCY_LABELS[f] ?? f }))} />
          </F>
          {editing && (
            <F label="In use" hint={active ? undefined : 'Results cannot be recorded at a point that is not in use.'}>
              <Switch checked={active} onChange={setActive} checkedChildren="Active" unCheckedChildren="Not in use" />
            </F>
          )}
        </div>
        {problem && <div className="text-[12px] text-amber-700">{problem}</div>}
      </div>
    </Modal>
  );
}
