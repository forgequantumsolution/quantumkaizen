// Settings of the column register: life by stationary phase, the dedication
// rule, the warning and trend rules, and system suitability limits per method.
// Read by anyone who can see columns; changed with lab_column.configure.
import { useEffect, useState } from 'react';
import { Button, Drawer, Input, InputNumber, Radio, Table } from 'antd';
import toast from 'react-hot-toast';
import { Trash2 } from 'lucide-react';
import { apiError, type LookupOption } from '@/components/record/recordApi';
import { ErrorState, Loading, RemoteSelect } from '@/components/record/RecordParts';
import { useHasPermission } from '@/stores/authStore';
import { PHASES, PHASE_LABEL, REGISTER, useColumnSettings, useSaveSettings, type ColumnSettings, type Limits } from './api';

type Draft = Omit<ColumnSettings, 'phase_names' | 'methods'>;
interface MethodRow extends Limits { id: string; label: string }

export default function ColumnSettingsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const canEdit = useHasPermission('lab_column.configure');
  const q = useColumnSettings(open);
  const save = useSaveSettings();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [methods, setMethods] = useState<MethodRow[]>([]);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open || !q.data) return;
    const { phase_names: _n, methods: known, ...rest } = q.data;
    setDraft(rest);
    setMethods(Object.entries(rest.method_limits).map(([id, l]) => {
      const m = known.find((x) => x.id === id);
      return { id, label: m ? `${m.code} · ${m.name}` : id, ...l };
    }));
    setReason('');
  }, [open, q.data]);

  const submit = async () => {
    if (!draft) return;
    const method_limits = Object.fromEntries(methods.map(({ id, label: _l, ...l }) => [id, l]));
    try {
      await save.mutateAsync({ ...draft, method_limits, reason: reason.trim() });
      toast.success('Settings saved');
      onClose();
    } catch (e) {
      toast.error(apiError(e, 'The settings could not be saved.'));
    }
  };

  const setPhase = (phase: string, key: 'maxInjections' | 'maxAgeMonths', v: number | null) =>
    setDraft((d) => (d && v ? { ...d, phase_defaults: { ...d.phase_defaults, [phase]: { ...d.phase_defaults[phase], [key]: v } } } : d));
  const setMethod = (id: string, key: keyof Limits, v: number | null) => setMethods((rows) => rows.map((r) => (r.id === id ? { ...r, [key]: v } : r)));
  const limitCell = (key: keyof Limits) => (_: unknown, r: MethodRow) => <InputNumber size="small" style={{ width: 96 }} min={0.01} value={r[key] ?? null} disabled={!canEdit} onChange={(v) => setMethod(r.id, key, v)} aria-label={key} />;
  const head = (title: string, note: string) => <div className="mb-2 mt-6 first:mt-0"><h4 className="text-[13px] font-semibold text-gray-900">{title}</h4><p className="text-[12px] text-gray-500">{note}</p></div>;

  return (
    <Drawer
      open={open} onClose={onClose} width={760} destroyOnHidden title="Column register settings"
      footer={canEdit && draft ? (
        <div className="flex items-end gap-3">
          <label className="min-w-0 flex-1 text-[12px] font-medium text-gray-700">Reason for the change
            <Input className="mt-1" value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="At least 10 characters. Recorded in the audit trail." />
          </label>
          <Button onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button type="primary" loading={save.isPending} disabled={reason.trim().length < 10} onClick={submit}>Save settings</Button>
        </div>
      ) : undefined}
    >
      {q.isLoading ? <Loading label="Loading the settings" /> : q.isError || !draft ? <ErrorState error={q.error} what="The settings" onRetry={() => q.refetch()} /> : (
        <div>
          {!canEdit && <p className="mb-4 rounded border border-gray-200 bg-gray-50 px-3 py-2 text-[12px] text-gray-600">You can read these settings. Changing them needs the permission to configure the column register.</p>}

          {head('Use of a dedicated column for something else', 'What happens when a column dedicated to a product, method or test is chosen for another one.')}
          <Radio.Group
            value={draft.dedication_policy} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, dedication_policy: e.target.value })}
            options={[
              { value: 'REFUSE', label: 'Refuse it' },
              { value: 'ALLOW_WITH_JUSTIFICATION', label: 'Allow it with a recorded justification, by a person who holds the override permission' },
            ]}
            className="flex flex-col gap-1.5"
          />

          {head('Warning and trend rules', 'A column at the warning percentage of either life limit is marked "End of life near". A trend is a steady drift across the latest runs.')}
          <div className="flex flex-wrap gap-4 text-[12px] font-medium text-gray-700">
            <label>Warn at (% of life)<br /><InputNumber className="mt-1" min={50} max={99} value={draft.warn_pct} disabled={!canEdit} onChange={(v) => v && setDraft({ ...draft, warn_pct: v })} /></label>
            <label>Runs a trend is judged over<br /><InputNumber className="mt-1" min={3} max={20} precision={0} value={draft.trend_runs} disabled={!canEdit} onChange={(v) => v && setDraft({ ...draft, trend_runs: v })} /></label>
            <label>Flag a drift of at least (%)<br /><InputNumber className="mt-1" min={1} max={90} value={draft.trend_change_pct} disabled={!canEdit} onChange={(v) => v && setDraft({ ...draft, trend_change_pct: v })} /></label>
          </div>

          {head('Life of a new column by stationary phase', 'Used when a column is registered without its own limits. Changing these does not change columns already registered.')}
          <Table
            size="small" rowKey="phase" pagination={false} dataSource={PHASES.map((phase) => ({ phase, ...(draft.phase_defaults[phase] ?? draft.phase_defaults.OTHER) }))}
            columns={[
              { title: 'Stationary phase', render: (_, r) => PHASE_LABEL[r.phase] },
              { title: 'Maximum injections', width: 180, render: (_, r) => <InputNumber size="small" style={{ width: 130 }} min={1} precision={0} value={r.maxInjections} disabled={!canEdit} onChange={(v) => setPhase(r.phase, 'maxInjections', v)} aria-label={`Maximum injections, ${PHASE_LABEL[r.phase]}`} /> },
              { title: 'Maximum age (months)', width: 180, render: (_, r) => <InputNumber size="small" style={{ width: 110 }} min={1} max={240} precision={0} value={r.maxAgeMonths} disabled={!canEdit} onChange={(v) => setPhase(r.phase, 'maxAgeMonths', v)} aria-label={`Maximum age, ${PHASE_LABEL[r.phase]}`} /> },
            ]}
          />

          {head('System suitability limits by method', 'Where a method states its limits, a column dedicated to it takes them by default, and every run of that method is checked against them.')}
          <Table<MethodRow>
            size="small" rowKey="id" pagination={false} dataSource={methods} scroll={{ x: 'max-content' }} locale={{ emptyText: 'No method limits stated yet.' }}
            columns={[
              { title: 'Method', render: (_, r) => r.label },
              { title: 'Plates, at least', render: limitCell('minPlates') },
              { title: 'Tailing, at most', render: limitCell('maxTailing') },
              { title: 'Pressure, at most', render: limitCell('maxPressure') },
              { title: 'Resolution, at least', render: limitCell('minResolution') },
              { title: '', width: 40, render: (_, r) => canEdit && <Button type="text" size="small" aria-label={`Remove ${r.label}`} icon={<Trash2 size={13} />} onClick={() => setMethods((rows) => rows.filter((x) => x.id !== r.id))} /> },
            ]}
          />
          {canEdit && (
            <div className="mt-2 max-w-sm">
              <RemoteSelect<LookupOption>
                url={`${REGISTER}/lookups/methods`} value={null} placeholder="Add a method" label={(o) => [o.number, o.name].filter(Boolean).join(' · ')}
                onChange={(id, o) => { if (id && o && !methods.some((m) => m.id === id)) setMethods((rows) => [...rows, { id, label: [o.number, o.name].filter(Boolean).join(' · ') }]); }}
              />
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
