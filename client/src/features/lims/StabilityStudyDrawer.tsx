import { useEffect, useState } from 'react';
import { App, Button, Drawer, Input, InputNumber, Select, Space } from 'antd';
import { Plus, X } from 'lucide-react';
import { F, extractErr } from './resources/shared';
import {
  CLIMATIC_ZONES, CONDITION_KIND_LABELS, STUDY_TYPE_LABELS, useCreateStudy, useStabilityPresets, useUpdateStudy,
  type ClimaticZone, type ConditionInput, type ConditionKind, type PresetCondition, type Study, type StudyType, type StudyUpsert,
} from '@/lib/api/stability';

const DEFAULT_TIMEPOINTS = '0,3,6,9,12,18,24';
const DEFAULT_ZONE: ClimaticZone = 'IVb';
const DEFAULT_WINDOW = 7;

type Fields = Omit<StudyUpsert, 'conditions'>;
const blank = (): Fields => ({ product_name: '', title: '', timepoints_months: DEFAULT_TIMEPOINTS, climatic_zone: DEFAULT_ZONE, pull_window_days: DEFAULT_WINDOW });
const emptyCondition = (): ConditionInput => ({ name: '', temp_zone: '', temp_c: null, rh_pct: null, kind: null });

/** The longest schedule among the preset's conditions; every time point of a shorter one is in it. */
const presetTimepoints = (cs: PresetCondition[]): string =>
  [...new Set(cs.flatMap((c) => c.timepoints_months.split(',').map((x) => parseInt(x.trim(), 10)).filter((x) => !Number.isNaN(x))))].sort((a, b) => a - b).join(',');

/**
 * Create a study, or edit the protocol of a draft when `study` is given.
 * Saving an edit clears the protocol approval on the server.
 */
export default function StabilityStudyDrawer({ open, study, onClose, onDone }: { open: boolean; study?: Study | null; onClose: () => void; onDone: (s: Study) => void }) {
  const { message } = App.useApp();
  const createMut = useCreateStudy();
  const updateMut = useUpdateStudy(study?.id ?? '');
  const { data: presets } = useStabilityPresets(open);
  const editing = !!study;

  const [f, setF] = useState<Fields>(blank);
  const [conditions, setConditions] = useState<ConditionInput[]>([emptyCondition()]);
  const [preset, setPreset] = useState<string | undefined>();
  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setF((p) => ({ ...p, [k]: v }));
  const setCond = (i: number, patch: Partial<ConditionInput>) => setConditions((cs) => cs.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));

  useEffect(() => {
    if (!open) return;
    setPreset(undefined);
    if (study) {
      setF({
        product_name: study.product_name, product_id: study.product_id, title: study.title, batch_no: study.batch_no, packaging: study.packaging,
        timepoints_months: study.timepoints_months, protocol_no: study.protocol_no, study_type: study.study_type, climatic_zone: study.climatic_zone,
        pull_window_days: study.pull_window_days, proposed_shelf_life_months: study.proposed_shelf_life_months,
      });
      setConditions(study.conditions.map((c) => ({ name: c.name, temp_zone: c.temp_zone, storage_location_id: c.storage_location_id, orientation: c.orientation, temp_c: c.temp_c, rh_pct: c.rh_pct, kind: c.kind })));
    } else {
      setF(blank()); setConditions([emptyCondition()]);
    }
  }, [open, study]);

  const presetOptions = [
    ...(presets?.zones ?? []).map((z) => ({ value: `zone:${z.zone}`, label: z.label })),
    ...(presets?.cold.length ? [{ value: 'cold:fridge', label: 'Refrigerated product (5 °C, accelerated at 25 °C / 60 % RH)' }, { value: 'cold:freezer', label: 'Frozen product (−20 °C)' }] : []),
  ];
  const applyPreset = (key: string) => {
    if (!presets) return;
    setPreset(key);
    const zone = presets.zones.find((z) => `zone:${z.zone}` === key);
    const list = zone ? zone.conditions : presets.cold.filter((c) => (key === 'cold:freezer' ? c.kind === 'FREEZER' : c.kind !== 'FREEZER'));
    if (!list.length) return;
    setConditions(list.map((c) => ({ name: c.name, kind: c.kind, temp_c: c.temp_c, rh_pct: c.rh_pct, temp_zone: `${c.temp_c} °C${c.rh_pct != null ? ` / ${c.rh_pct} % RH` : ''}` })));
    setF((p) => ({ ...p, timepoints_months: presetTimepoints(list), climatic_zone: zone ? zone.zone : p.climatic_zone }));
  };

  const pending = createMut.isPending || updateMut.isPending;
  const submit = async () => {
    if (!f.product_name?.trim()) return message.error('Product name is required');
    if (!f.title?.trim()) return message.error('Title is required');
    const conds = conditions.filter((c) => c.name.trim()).map((c) => ({
      name: c.name.trim(), temp_zone: c.temp_zone?.trim() || null, storage_location_id: c.storage_location_id ?? null, orientation: c.orientation ?? null,
      temp_c: c.temp_c ?? null, rh_pct: c.rh_pct ?? null, kind: c.kind ?? null,
    }));
    const body: StudyUpsert = {
      product_name: f.product_name.trim(), product_id: f.product_id ?? null, title: f.title.trim(),
      batch_no: f.batch_no?.trim() || null, packaging: f.packaging?.trim() || null,
      timepoints_months: f.timepoints_months?.trim() || DEFAULT_TIMEPOINTS,
      protocol_no: f.protocol_no?.trim() || null, study_type: f.study_type ?? null, climatic_zone: f.climatic_zone ?? null,
      pull_window_days: f.pull_window_days ?? DEFAULT_WINDOW, proposed_shelf_life_months: f.proposed_shelf_life_months ?? null,
      // An edit replaces the conditions; a new study may add them later.
      conditions: editing ? conds : conds.length ? conds : undefined,
    };
    try {
      const saved = editing ? await updateMut.mutateAsync(body) : await createMut.mutateAsync(body);
      message.success(editing ? `${saved.code} saved. The protocol needs approval again.` : `Created ${saved.code}`);
      onDone(saved);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Drawer
      title={editing ? `Edit protocol ${study?.code ?? ''}` : 'New Stability Study'} open={open} onClose={onClose} width={620} destroyOnClose
      footer={<Space className="flex justify-end"><Button onClick={onClose}>Cancel</Button><Button type="primary" onClick={submit} loading={pending}>{editing ? 'Save' : 'Create'}</Button></Space>}
    >
      <div className="space-y-3">
        {editing && study?.protocol_approved_at && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            This protocol is approved. Saving any change clears the approval, and it must be approved again before the study can start.
          </div>
        )}
        <F label="Product / Material *"><Input value={f.product_name} onChange={(e) => set('product_name', e.target.value)} /></F>
        <F label="Title *"><Input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. Paracetamol 500 mg tablets: long-term and accelerated" /></F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Batch No."><Input value={f.batch_no ?? ''} onChange={(e) => set('batch_no', e.target.value)} /></F>
          <F label="Packaging"><Input value={f.packaging ?? ''} onChange={(e) => set('packaging', e.target.value)} placeholder="HDPE bottle…" /></F>
          <F label="Protocol No."><Input value={f.protocol_no ?? ''} onChange={(e) => set('protocol_no', e.target.value)} maxLength={60} placeholder="e.g. STP/2026/014" /></F>
          <F label="Study type">
            <Select<StudyType> value={f.study_type ?? undefined} onChange={(v) => set('study_type', v ?? null)} allowClear className="w-full" placeholder="Choose"
              options={(Object.keys(STUDY_TYPE_LABELS) as StudyType[]).map((t) => ({ value: t, label: STUDY_TYPE_LABELS[t] }))} />
          </F>
          <F label="Climatic zone" hint="India is Zone IVb.">
            <Select<ClimaticZone> value={f.climatic_zone ?? undefined} onChange={(v) => set('climatic_zone', v ?? null)} allowClear className="w-full"
              options={CLIMATIC_ZONES.map((z) => ({ value: z, label: `Zone ${z}` }))} />
          </F>
          <F label="Proposed shelf life (months)">
            <InputNumber value={f.proposed_shelf_life_months ?? null} onChange={(v) => set('proposed_shelf_life_months', v)} min={1} max={120} precision={0} className="w-full" />
          </F>
          <F label="Pull window (± days)" hint="A pull outside this window needs a reason.">
            <InputNumber value={f.pull_window_days ?? null} onChange={(v) => set('pull_window_days', v)} min={0} max={60} precision={0} className="w-full" />
          </F>
        </div>

        <div className="rounded-md border border-gray-200 bg-gray-50/60 p-3 space-y-3">
          <F label="Use preset" hint={presets?.tolerance ? `ICH Q1A(R2) conditions. ${presets.tolerance}` : 'ICH Q1A(R2) conditions for the market.'}>
            <Select value={preset} onChange={applyPreset} className="w-full" placeholder="Fill conditions and time points from an ICH preset" options={presetOptions} />
          </F>
          <F label="Timepoints (months)" hint="Long-term conditions get every time point; accelerated stops at 6 months and intermediate at 12.">
            <Input value={f.timepoints_months ?? ''} onChange={(e) => set('timepoints_months', e.target.value)} placeholder={DEFAULT_TIMEPOINTS} />
          </F>
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-[11px] font-medium text-gray-600">Conditions</label>
              <Button size="small" icon={<Plus size={13} />} onClick={() => setConditions((cs) => [...cs, emptyCondition()])}>Add</Button>
            </div>
            <div className="space-y-2">
              {conditions.map((c, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input size="small" value={c.name} onChange={(e) => setCond(i, { name: e.target.value })} placeholder="Name * (e.g. Long-term)" className="flex-1 min-w-0" />
                  <Select<ConditionKind> size="small" value={c.kind ?? undefined} onChange={(v) => setCond(i, { kind: v ?? null })} allowClear placeholder="Kind" style={{ width: 120 }}
                    options={(Object.keys(CONDITION_KIND_LABELS) as ConditionKind[]).map((k) => ({ value: k, label: CONDITION_KIND_LABELS[k] }))} />
                  <InputNumber size="small" value={c.temp_c ?? null} onChange={(v) => setCond(i, { temp_c: v })} min={-90} max={80} placeholder="°C" style={{ width: 70 }} aria-label="Temperature in °C" />
                  <InputNumber size="small" value={c.rh_pct ?? null} onChange={(v) => setCond(i, { rh_pct: v })} min={0} max={100} placeholder="% RH" style={{ width: 76 }} aria-label="Relative humidity in %" />
                  <button type="button" aria-label="Remove condition" onClick={() => setConditions((cs) => cs.filter((_, idx) => idx !== i))} className="text-gray-400 hover:text-red-600"><X size={14} /></button>
                </div>
              ))}
              {conditions.length === 0 && <div className="text-[11px] text-gray-400">No conditions. {editing ? 'A study needs at least one before its protocol can be approved.' : 'You can add them later on the study.'}</div>}
            </div>
          </div>
        </div>
      </div>
    </Drawer>
  );
}
