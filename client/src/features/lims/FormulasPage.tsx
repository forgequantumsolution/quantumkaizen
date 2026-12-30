import { useEffect, useMemo, useState } from 'react';
import { App, Button, Drawer, Input, InputNumber, Select, Space, Table, Tooltip } from 'antd';
import { Calculator, Plus } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import SignDialog, { MIN_REASON_LENGTH, type SignValues } from './resources/SignDialog';
import { EquationBlock } from './CalcDialog';
import { EMPTY, F, ListHeader, StatusCell, extractErr, statusOptions, type StatusMeta } from './resources/shared';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { formatDateTime } from '@/lib/utils';
import { useMethods } from '@/lib/api/lims';
import {
  useApproveCalcFormula, useCalcFormulas, useCalcKinds, useCreateCalcFormula, useRetireCalcFormula,
  type CalcFormula, type CalcKindDef, type FormulaStatus,
} from '@/lib/api/calcFormulas';
import { usePageFilter } from '@/store/usePageFilter';

const FORMULA_STATUS: Record<FormulaStatus, StatusMeta> = {
  DRAFT: { label: 'Draft', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'green' },
  RETIRED: { label: 'Retired', tone: 'gray' },
};

export default function FormulasPage() {
  const { message } = App.useApp();
  const canManage = useHasPermission('calc_formula.manage');
  const canApprove = useHasPermission('calc_formula.approve');
  const currentUserId = useAuthStore((s) => s.user?.id);

  const [search, setSearch] = usePageFilter<string>('lims.formulas', 'search', '');
  const [status, setStatus] = usePageFilter<string | undefined>('lims.formulas', 'status', undefined);
  const { data, isLoading } = useCalcFormulas({ status: status as FormulaStatus | undefined });
  const { data: kinds } = useCalcKinds();
  const { data: methodsData } = useMethods();
  const methodName = useMemo(() => new Map((methodsData?.data ?? []).map((m) => [m.id, `${m.code} — ${m.name}`])), [methodsData]);

  const needle = search.trim().toLowerCase();
  const rows = (data?.data ?? []).filter((f) => !needle || `${f.code} ${f.name}`.toLowerCase().includes(needle));

  const [createOpen, setCreateOpen] = useState(false);
  const [signing, setSigning] = useState<{ formula: CalcFormula; action: 'approve' | 'retire' } | null>(null);
  // Keep the last one while the dialog closes so its text does not flip.
  const [shown, setShown] = useState<{ formula: CalcFormula; action: 'approve' | 'retire' } | null>(null);
  useEffect(() => { if (signing) setShown(signing); }, [signing]);

  const approveMut = useApproveCalcFormula();
  const retireMut = useRetireCalcFormula();

  const sign = async (v: SignValues) => {
    if (!signing) return;
    const { formula, action } = signing;
    try {
      await (action === 'approve' ? approveMut : retireMut).mutateAsync({ id: formula.id, ...v });
      message.success(`${formula.code} v${formula.version} ${action === 'approve' ? 'approved' : 'retired'}`);
      setSigning(null);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <PageContainer>
      <ListHeader
        icon={Calculator}
        title="Calculation Formulas"
        subtitle="Versioned formulas that work out a result from raw data. A version is approved with an e-signature by a second person and never edited; a change is a new version."
        search={search} onSearch={setSearch} searchPlaceholder="Search code / name…"
        status={status} onStatus={setStatus} statuses={statusOptions(FORMULA_STATUS)}
        action={canManage && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>New version</Button>}
      />

      <Table<CalcFormula>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }} locale={EMPTY('No formula versions match.')}
        expandable={{
          expandRowByClick: true,
          expandedRowRender: (f) => <FormulaDetail formula={f} def={kinds?.data.find((k) => k.kind === f.kind)} />,
        }}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 130, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Ver', dataIndex: 'version', width: 60, render: (v: number) => `v${v}` },
          { title: 'Name', dataIndex: 'name', width: 260, ellipsis: true },
          { title: 'Status', width: 110, render: (_: unknown, f) => <StatusCell status={f.status} meta={FORMULA_STATUS} /> },
          {
            title: 'Required for methods', width: 280,
            render: (_: unknown, f) => (f.method_ids.length === 0
              ? <span className="text-gray-400">None (can be picked for any method without a required formula)</span>
              : <span>{f.method_ids.map((id) => methodName.get(id) ?? 'Unknown method').join('; ')}</span>),
          },
          { title: 'Authored by', dataIndex: 'authored_by', width: 160, render: (v: string | null) => v ?? '—' },
          {
            title: 'Approved by / at', width: 220,
            render: (_: unknown, f) => (f.approved_by || f.approved_at
              ? <span>{f.approved_by ?? '—'}<span className="text-[11px] text-gray-500"> · {formatDateTime(f.approved_at)}</span></span>
              : '—'),
          },
          {
            title: '', width: 170, fixed: 'right',
            render: (_: unknown, f) => {
              const ownDraft = !!currentUserId && f.authored_by_id === currentUserId;
              return (
                <Space size={4} onClick={(e) => e.stopPropagation()}>
                  {canApprove && f.status === 'DRAFT' && (
                    <Tooltip title={ownDraft ? 'A formula must be approved by a person other than its author.' : undefined}>
                      <Button size="small" type="primary" disabled={ownDraft} onClick={() => setSigning({ formula: f, action: 'approve' })}>Approve</Button>
                    </Tooltip>
                  )}
                  {canApprove && f.status !== 'RETIRED' && (
                    <Button size="small" danger onClick={() => setSigning({ formula: f, action: 'retire' })}>Retire</Button>
                  )}
                </Space>
              );
            },
          },
        ]}
      />
      {kinds?.rounding_rule && <p className="mt-3 text-[11px] text-gray-400">{kinds.rounding_rule}</p>}

      <NewVersionDrawer open={createOpen} onClose={() => setCreateOpen(false)} kinds={kinds?.data ?? []} />

      <SignDialog
        open={!!signing}
        title={shown ? `${shown.action === 'approve' ? 'Approve' : 'Retire'} ${shown.formula.code} v${shown.formula.version}` : ''}
        description={shown?.action === 'approve'
          ? 'You are signing the approval of this formula version. The approved version before it is retired, and results will be calculated with this one.'
          : 'You are signing the retirement of this formula version. It can no longer be used to calculate results; results already calculated keep it.'}
        confirmLabel={shown?.action === 'approve' ? 'Sign & approve' : 'Sign & retire'}
        danger={shown?.action === 'retire'}
        loading={approveMut.isPending || retireMut.isPending}
        onCancel={() => setSigning(null)}
        onConfirm={sign}
      />
    </PageContainer>
  );
}

function FormulaDetail({ formula, def }: { formula: CalcFormula; def?: CalcKindDef }) {
  const constants = Object.entries(formula.constants ?? {});
  return (
    <div className="space-y-2 max-w-4xl py-1">
      <EquationBlock equation={formula.equation ?? def?.equation} legend={def?.legend} reference={formula.reference ?? def?.reference} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1 text-[12px] text-gray-700">
        <div>
          <span className="text-gray-500">Constants: </span>
          {constants.length === 0 ? 'None' : constants.map(([key, value]) => {
            const c = def?.constants.find((x) => x.key === key);
            return `${c?.label ?? key} = ${value}${c?.unit ? ` ${c.unit}` : ''}`;
          }).join(' · ')}
        </div>
        <div><span className="text-gray-500">Created: </span>{formatDateTime(formula.created_at)}</div>
        <div className="md:col-span-2"><span className="text-gray-500">Change note: </span>{formula.change_note ?? '—'}</div>
        {formula.retired_at && <div><span className="text-gray-500">Retired: </span>{formatDateTime(formula.retired_at)}</div>}
      </div>
    </div>
  );
}

function NewVersionDrawer({ open, onClose, kinds }: { open: boolean; onClose: () => void; kinds: CalcKindDef[] }) {
  const { message } = App.useApp();
  const mut = useCreateCalcFormula();
  const { data: methodsData } = useMethods();

  const [kind, setKind] = useState<string | undefined>();
  const [name, setName] = useState('');
  const [constants, setConstants] = useState<Record<string, number | null>>({});
  const [methodIds, setMethodIds] = useState<string[]>([]);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (open) { setKind(undefined); setName(''); setConstants({}); setMethodIds([]); setNote(''); }
  }, [open]);

  const def = kinds.find((k) => k.kind === kind);

  const pickKind = (k: string) => {
    const d = kinds.find((x) => x.kind === k);
    setKind(k);
    setName(d?.name ?? '');
    setConstants(Object.fromEntries((d?.constants ?? []).map((c) => [c.key, c.value])));
  };

  const constantError = (key: string): string | null => {
    const c = def?.constants.find((x) => x.key === key);
    const v = constants[key];
    if (!c) return null;
    return v == null || v < c.min || v > c.max ? `Must be between ${c.min} and ${c.max}.` : null;
  };
  const constantsOk = (def?.constants ?? []).every((c) => !constantError(c.key));
  const noteLength = note.trim().length;
  const noteOk = noteLength >= MIN_REASON_LENGTH;
  const nameOk = name.trim().length >= 3;
  const valid = !!def && nameOk && constantsOk && noteOk;

  const submit = async () => {
    if (!def || !valid) return;
    try {
      const created = await mut.mutateAsync({
        kind: def.kind,
        name: name.trim(),
        constants: Object.fromEntries(def.constants.map((c) => [c.key, constants[c.key] as number])),
        method_ids: methodIds,
        change_note: note.trim(),
      });
      message.success(`${created.code} v${created.version} saved as a draft. Another person must approve it.`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Drawer
      title="New formula version" open={open} onClose={onClose} width={560} destroyOnClose
      footer={<Space className="flex justify-end"><Button onClick={onClose}>Cancel</Button><Button type="primary" disabled={!valid} loading={mut.isPending} onClick={submit}>Save draft</Button></Space>}
    >
      <div className="space-y-3">
        <F label="Kind of calculation *" hint="Each kind has one formula code; saving writes its next version as a draft.">
          <Select
            className="w-full" value={kind} onChange={pickKind} placeholder="Select a calculation"
            options={kinds.map((k) => ({ value: k.kind, label: `${k.code} — ${k.name}` }))}
          />
        </F>

        {def && (
          <>
            <EquationBlock equation={def.equation} legend={def.legend} reference={def.reference} />

            <F label="Name *" hint={nameOk ? undefined : 'At least 3 characters.'}>
              <Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
            </F>

            {def.constants.length > 0 && (
              <div className="grid grid-cols-2 gap-3">
                {def.constants.map((c) => {
                  const err = constantError(c.key);
                  return (
                    <F key={c.key} label={`${c.label}${c.unit ? ` (${c.unit})` : ''} *`}
                      hint={err ? <span className="text-red-600">{err}</span> : `Allowed ${c.min} – ${c.max}. Default ${c.value}.`}>
                      <InputNumber
                        className="w-full" value={constants[c.key] ?? null} status={err ? 'error' : undefined}
                        onChange={(v) => setConstants((p) => ({ ...p, [c.key]: v ?? null }))}
                      />
                    </F>
                  );
                })}
              </div>
            )}

            <F label="Required for methods" hint="Tests on these methods must be calculated with this formula; their result can no longer be typed in. Leave empty to offer the formula for any method without a required one.">
              <Select
                mode="multiple" className="w-full" value={methodIds} onChange={setMethodIds} allowClear showSearch optionFilterProp="label"
                placeholder="No method (optional formula)"
                options={(methodsData?.data ?? []).map((m) => ({ value: m.id, label: `${m.code} — ${m.name}` }))}
              />
            </F>

            <F label="Change note *">
              <Input.TextArea rows={3} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="What is new in this version, and why?" />
              <div className={`mt-1 text-[11px] ${noteOk ? 'text-emerald-600' : 'text-gray-500'}`}>
                {noteOk ? 'Long enough.' : `At least ${MIN_REASON_LENGTH} characters (${noteLength}/${MIN_REASON_LENGTH}).`}
              </div>
            </F>
          </>
        )}
      </div>
    </Drawer>
  );
}
