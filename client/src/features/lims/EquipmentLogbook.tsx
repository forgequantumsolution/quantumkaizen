import { useEffect, useState } from 'react';
import { App, Button, DatePicker, Input, Modal, Select, Table } from 'antd';
import { BookOpen, Plus, Printer } from 'lucide-react';
import dayjs, { type Dayjs } from 'dayjs';
import { EMPTY, F, Pill, extractErr } from './resources/shared';
import { DocShell, dDate, dTime, docCell, docNote, docTable, docTh, useLetterhead, usePrintDoc, type Letterhead } from './PrintDoc';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { formatDateTime } from '@/lib/utils';
import { LOG_KINDS, LOG_KIND_META, useAddEquipmentLog, useEquipmentLogs, type EquipmentLog, type LogKind } from '@/lib/api/equipmentLogs';

const DESCRIPTION_MIN = 5;

interface Instrument { id: string; code: string; name: string; serial_no?: string | null; location?: string | null }

/** The instrument logbook: every use, cleaning, maintenance, calibration and breakdown in time order. */
export default function EquipmentLogbook({ equipment }: { equipment: Instrument }) {
  const canAdd = useHasPermission('equipment.update');
  const userName = useAuthStore((s) => s.user?.name);
  const [kind, setKind] = useState<LogKind | undefined>();
  const { data, isLoading } = useEquipmentLogs(equipment.id, kind);
  const rows = data?.data ?? [];
  const [addOpen, setAddOpen] = useState(false);
  const org = useLetterhead();
  const { print, portal, printing } = usePrintDoc();

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 mt-4">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
        <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-1.5"><BookOpen size={15} className="text-gray-500" />Logbook ({rows.length})</h3>
        <div className="flex items-center gap-2 flex-wrap">
          <Select
            size="small" value={kind} onChange={(v) => setKind(v || undefined)} allowClear placeholder="All kinds" style={{ width: 150 }}
            options={LOG_KINDS.map((k) => ({ value: k, label: LOG_KIND_META[k].label }))}
          />
          <Button
            size="small" icon={<Printer size={13} />} loading={printing} disabled={rows.length === 0}
            onClick={() => print(<LogbookDocument equipment={equipment} rows={rows} kind={kind} org={org} printedBy={userName} />, { docNo: `${equipment.code} logbook`, footerRef: `${equipment.code} · Instrument logbook`, record: { type: 'Equipment', id: equipment.id } })}
          >Print</Button>
          {canAdd && <Button size="small" type="primary" icon={<Plus size={13} />} onClick={() => setAddOpen(true)}>Add entry</Button>}
        </div>
      </div>
      <p className="text-[11px] text-gray-500 mb-3">Use by a test is logged automatically when the instrument is chosen for the test. Entries cannot be edited or deleted; a mistake is corrected with a new entry.</p>
      <Table<EquipmentLog>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }} scroll={{ x: 'max-content' }}
        locale={EMPTY(kind ? 'No entries of this kind.' : 'The logbook is empty.')}
        columns={[
          {
            title: 'Date / time', width: 190,
            render: (_: unknown, l) => <span className="text-xs whitespace-nowrap">{formatDateTime(l.started_at)}{l.ended_at && <span className="block text-gray-500">to {formatDateTime(l.ended_at)}</span>}</span>,
          },
          {
            title: 'Kind', width: 150,
            render: (_: unknown, l) => <span className="inline-flex items-center gap-1"><Pill tone={LOG_KIND_META[l.kind]?.tone ?? 'gray'}>{LOG_KIND_META[l.kind]?.label ?? l.kind}</Pill>{l.sample_test_id && <span className="text-[10px] text-gray-400">auto</span>}</span>,
          },
          { title: 'Description', dataIndex: 'description', render: (v: string) => <span className="whitespace-pre-wrap">{v}</span> },
          { title: 'Reference', dataIndex: 'reference', width: 170, render: (v: string | null) => (v ? <span className="font-mono text-xs">{v}</span> : '—') },
          { title: 'By', dataIndex: 'by', width: 150, render: (v: string | null) => v ?? '—' },
        ]}
      />
      {canAdd && <AddEntryDialog open={addOpen} equipment={equipment} onClose={() => setAddOpen(false)} />}
      {portal}
    </div>
  );
}

function AddEntryDialog({ open, equipment, onClose }: { open: boolean; equipment: Instrument; onClose: () => void }) {
  const { message } = App.useApp();
  const addMut = useAddEquipmentLog();
  const [kind, setKind] = useState<LogKind | undefined>();
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [start, setStart] = useState<Dayjs | null>(null);
  const [end, setEnd] = useState<Dayjs | null>(null);

  useEffect(() => { if (open) { setKind(undefined); setDescription(''); setReference(''); setStart(dayjs()); setEnd(null); } }, [open]);

  const length = description.trim().length;
  const problem = !kind ? 'Choose the kind of entry.'
    : length < DESCRIPTION_MIN ? `Describe what was done (${length}/${DESCRIPTION_MIN}).`
    : start && start.valueOf() > Date.now() + 5 * 60_000 ? 'An entry cannot be dated in the future.'
    : start && end && end.isBefore(start) ? 'The end time is before the start time.'
    : null;

  const submit = async () => {
    if (problem || !kind) return;
    try {
      await addMut.mutateAsync({
        equipment_id: equipment.id, kind, description: description.trim(), reference: reference.trim() || null,
        started_at: start ? start.toISOString() : null, ended_at: end ? end.toISOString() : null,
      });
      message.success('Logbook entry added');
      onClose();
    } catch (e) { message.error(extractErr(e, 'Save failed')); }
  };

  return (
    <Modal
      title={`Add logbook entry: ${equipment.code}`} open={open} onCancel={onClose} centered destroyOnClose maskClosable={!addMut.isPending}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={addMut.isPending}>Cancel</Button>,
        <Button key="ok" type="primary" disabled={!!problem} loading={addMut.isPending} onClick={submit}>Add entry</Button>,
      ]}
    >
      <div className="space-y-3">
        <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">An entry cannot be edited or deleted once it is added. Check it before saving.</div>
        <F label="Kind *">
          <Select value={kind} onChange={setKind} className="w-full" placeholder="Choose" options={LOG_KINDS.map((k) => ({ value: k, label: LOG_KIND_META[k].label }))} />
        </F>
        <F label="Description *" hint={length >= DESCRIPTION_MIN ? undefined : `At least ${DESCRIPTION_MIN} characters (${length}/${DESCRIPTION_MIN}).`}>
          <Input.TextArea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} placeholder="What was done, and the outcome" />
        </F>
        <F label="Reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={80} placeholder="Work order, sample or certificate number" /></F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Start" hint="Empty means now."><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" value={start} onChange={(d) => setStart(d)} className="w-full" /></F>
          <F label="End"><DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY HH:mm" value={end} onChange={(d) => setEnd(d)} className="w-full" /></F>
        </div>
        {problem && <div className="text-[12px] text-amber-700">{problem}</div>}
      </div>
    </Modal>
  );
}

function LogbookDocument({ equipment, rows, kind, org, printedBy }: { equipment: Instrument; rows: EquipmentLog[]; kind?: LogKind; org: Letterhead | null; printedBy?: string }) {
  // Oldest first, as a paper logbook reads.
  const ordered = [...rows].sort((a, b) => a.started_at.localeCompare(b.started_at));
  return (
    <DocShell org={org} title="INSTRUMENT LOGBOOK" control={[['Instrument', equipment.code], ['Serial no.', equipment.serial_no ?? '—'], ['Entries', String(ordered.length)], ['Kind', kind ? LOG_KIND_META[kind].label : 'All'], ['Printed', dDate(new Date())]]}>
      <div style={{ fontSize: '2.8mm', fontWeight: 700, marginBottom: '2mm' }}>{equipment.name}{equipment.location ? ` · ${equipment.location}` : ''}</div>
      <table style={docTable}>
        <colgroup><col style={{ width: '8mm' }} /><col style={{ width: '36mm' }} /><col style={{ width: '22mm' }} /><col /><col style={{ width: '26mm' }} /><col style={{ width: '28mm' }} /></colgroup>
        <thead><tr><th style={docTh}>No.</th><th style={docTh}>Date / time</th><th style={docTh}>Kind</th><th style={docTh}>Description</th><th style={docTh}>Reference</th><th style={docTh}>By</th></tr></thead>
        <tbody>
          {ordered.map((l, i) => (
            <tr key={l.id}>
              <td style={{ ...docCell, textAlign: 'center' }}>{i + 1}</td>
              <td style={docCell}>{dTime(l.started_at)}{l.ended_at && <div>to {dTime(l.ended_at)}</div>}</td>
              <td style={{ ...docCell, fontWeight: 700 }}>{LOG_KIND_META[l.kind]?.label ?? l.kind}{l.sample_test_id && <div style={{ fontWeight: 400, fontSize: '2.1mm' }}>logged by the system</div>}</td>
              <td style={{ ...docCell, whiteSpace: 'pre-wrap' }}>{l.description}</td>
              <td style={docCell}>{l.reference ?? '—'}</td>
              <td style={docCell}>{l.by ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={docNote}>
        Entries are made in the electronic logbook and cannot be edited or deleted. Use by a test is logged by the system.
        {rows.length >= 300 && ' Only the 300 most recent entries are printed.'} Printed on {dTime(new Date())}{printedBy ? ` by ${printedBy}` : ''}.
      </div>
    </DocShell>
  );
}
