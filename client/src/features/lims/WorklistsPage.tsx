import { formatDate } from '@/lib/utils';
import { useState, useEffect } from 'react';
import { App, Button, Drawer, Input, InputNumber, Select, Space, Table } from 'antd';
import { Layers, TestTube, Plus, Search } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { useHasPermission } from '@/stores/authStore';
import {
  useWorklists, useWorklist, useCreateWorklist, useUpdateWorklist, useCloseWorklist, useEnterResults,
  useSampleTests, useRemoveTestFromWorklist,
  WORKLIST_STATUS_BADGE, WORKLIST_STATUS_LABELS, SAMPLE_TEST_STATUS_BADGE, SAMPLE_TEST_STATUS_LABELS,
  EVALUATION_BADGE, EVALUATION_LABELS, OVERALL_RESULT_BADGE, acceptanceText, buildResultRows, missingVerdict, type ResultEdits,
  type Worklist, type WorklistStatus, type WorklistUpsert, type SampleTest, type Result, type EnterResultsBody,
} from '@/lib/api/testing';
import InstrumentSelect from './InstrumentSelect';
import ReasonDialog from './ReasonDialog';
import TextResultInput from './TextResultInput';
import { CalcAction, CalcTag } from './CalcDialog';
import { useUsableFormulas, formulaLabel } from '@/lib/api/calcFormulas';
import { extractErrCode } from './resources/shared';
import ListTable from '@/components/shared/ListTable';
import PageToolbar from '@/components/layout/PageToolbar';
import { usePageFilter } from '@/store/usePageFilter';

function extractErr(err: unknown): string {
  return (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'Operation failed';
}

export default function WorklistsPage() {
  const canCreate = useHasPermission('worklist.create');
  const [status, setStatus] = usePageFilter<WorklistStatus | undefined>('lims.worklists', 'status', undefined);
  const [search, setSearch] = usePageFilter<string>('lims.worklists', 'search', '');
  const { data, isLoading } = useWorklists({ status, search: search || undefined });
  const rows = data?.data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  return (
    <PageContainer>
      <PageToolbar
        icon={Layers} title="Worklists"
        description="Group sample tests into analyst worklists for batched result entry."
      >
        <Select value={status} onChange={setStatus} allowClear placeholder="All statuses" style={{ width: 160 }}
          options={Object.entries(WORKLIST_STATUS_LABELS).map(([v, label]) => ({ value: v, label }))} />
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none z-10" />
          <Input placeholder="Search code / name…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" style={{ width: 260 }} />
        </div>
        {canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreateOpen(true)}>New Worklist</Button>}
      </PageToolbar>

      <ListTable<Worklist>
        name="lims.worklists" rowKey="id" loading={isLoading} dataSource={rows}
        onRow={(r) => ({ onClick: () => setDetailId(r.id), style: { cursor: 'pointer' } })}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 140, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Name', dataIndex: 'name', ellipsis: true, width: 300 },
          { title: 'Analyst', dataIndex: 'analyst_name', width: 160, render: (v: string | null) => v ?? '—' },
          { title: 'Instrument', dataIndex: 'instrument_name', width: 160, ellipsis: true, render: (v: string | null) => v ?? '—' },
          { title: '# Tests', dataIndex: 'test_count', width: 90, align: 'right' },
          {
            title: 'Status', width: 120,
            render: (_: unknown, r) => <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${WORKLIST_STATUS_BADGE[r.status]}`}>{WORKLIST_STATUS_LABELS[r.status]}</span>,
          },
          { title: 'Created', width: 120, render: (_: unknown, r) => formatDate(r.created_at) },
        ]}
      />

      <CreateDrawer open={createOpen} onClose={() => setCreateOpen(false)} onDone={(id) => { setCreateOpen(false); setDetailId(id); }} />
      <DetailDrawer id={detailId} onClose={() => setDetailId(null)} />
    </PageContainer>
  );
}

function CreateDrawer({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (id: string) => void }) {
  const { message } = App.useApp();
  const mut = useCreateWorklist();
  const [f, setF] = useState<WorklistUpsert>({ name: '' });
  const set = <K extends keyof WorklistUpsert>(k: K, v: WorklistUpsert[K]) => setF((p) => ({ ...p, [k]: v }));

  const submit = async () => {
    if (!f.name?.trim()) return message.error('Name is required');
    try {
      const created = await mut.mutateAsync({ ...f, analyst_name: f.analyst_name || undefined, instrument_id: f.instrument_id || undefined, notes: f.notes || undefined });
      message.success(`Created ${created.code}`);
      setF({ name: '' });
      onDone(created.id);
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Drawer title="New Worklist" open={open} onClose={onClose} width={460} destroyOnClose
      footer={<Space className="flex justify-end"><Button onClick={onClose}>Cancel</Button><Button type="primary" onClick={submit} loading={mut.isPending}>Create</Button></Space>}>
      <div className="space-y-3">
        <F label="Name *"><Input value={f.name} onChange={(e) => set('name', e.target.value)} /></F>
        <F label="Analyst"><Input value={f.analyst_name ?? ''} onChange={(e) => set('analyst_name', e.target.value)} /></F>
        <F label="Instrument"><InstrumentSelect className="w-full" value={f.instrument_id || undefined} onChange={(v) => set('instrument_id', v ?? '')} /></F>
        <F label="Notes"><Input.TextArea rows={3} value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></F>
      </div>
    </Drawer>
  );
}

function DetailDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { message } = App.useApp();
  const canUpdate = useHasPermission('worklist.update');
  const { data: wl, isLoading } = useWorklist(id ?? undefined);
  const updateMut = useUpdateWorklist(id ?? '');
  const addMut = useUpdateWorklist(id ?? ''); // its own, so Add and Save do not show as busy together
  const closeMut = useCloseWorklist(id ?? '');

  const [suitability, setSuitability] = useState('');
  useEffect(() => { setSuitability(wl?.system_suitability ?? ''); }, [wl?.id, wl?.system_suitability]);

  const editable = canUpdate && wl?.status !== 'CLOSED';
  const [addSel, setAddSel] = useState<string[]>([]);
  useEffect(() => { setAddSel([]); }, [wl?.id]);
  const { data: unassigned } = useSampleTests({ unassigned: true }, { enabled: id != null && editable });
  const removeMut = useRemoveTestFromWorklist();
  // Which tests are being removed now, so only their own buttons show as busy.
  const [removingIds, setRemovingIds] = useState<string[]>([]);

  const saveSuitability = async () => {
    if (!wl) return;
    try {
      await updateMut.mutateAsync({ name: wl.name, analyst_name: wl.analyst_name ?? undefined, instrument_id: wl.instrument_id ?? undefined, notes: wl.notes ?? undefined, system_suitability: suitability || undefined, status: wl.status });
      message.success('Worklist saved');
    } catch (e) { message.error(extractErr(e)); }
  };

  const addTests = async () => {
    if (!wl || addSel.length === 0) return;
    try {
      await addMut.mutateAsync({ name: wl.name, analyst_name: wl.analyst_name ?? undefined, instrument_id: wl.instrument_id ?? undefined, notes: wl.notes ?? undefined, status: wl.status, sample_test_ids: addSel });
      message.success(`Added ${addSel.length} test(s)`);
      setAddSel([]);
    } catch (e) { message.error(extractErr(e)); }
  };

  const removeTest = async (testId: string) => {
    setRemovingIds((ids) => [...ids, testId]);
    try { await removeMut.mutateAsync(testId); message.success('Removed from worklist'); }
    catch (e) { message.error(extractErr(e)); }
    finally { setRemovingIds((ids) => ids.filter((x) => x !== testId)); }
  };

  const close = async () => {
    try { await closeMut.mutateAsync(); message.success('Worklist closed'); }
    catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Drawer
      title={wl ? <span className="flex items-center gap-2"><TestTube size={16} className="text-gray-400" /><span className="font-mono text-blue-600">{wl.code}</span><span className="text-gray-900">{wl.name}</span></span> : 'Worklist'}
      open={id != null} onClose={onClose} width={760} destroyOnClose
      footer={wl && canUpdate && wl.status !== 'CLOSED' ? (
        <Space className="flex justify-end"><Button danger onClick={close} loading={closeMut.isPending}>Close Worklist</Button></Space>
      ) : undefined}>
      {isLoading || !wl ? (
        <div className="text-sm text-gray-400 py-6 text-center">Loading…</div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2 flex-wrap text-sm">
            <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${WORKLIST_STATUS_BADGE[wl.status]}`}>{WORKLIST_STATUS_LABELS[wl.status]}</span>
            {wl.analyst_name && <span className="text-gray-600">Analyst: {wl.analyst_name}</span>}
            {wl.instrument_id && <span className="text-gray-600">· Instrument: {wl.instrument_name ?? wl.instrument_id}</span>}
            <span className="text-gray-500">· {wl.test_count} test(s)</span>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-gray-600 mb-1">System Suitability</label>
            <Input.TextArea rows={2} value={suitability} onChange={(e) => setSuitability(e.target.value)} disabled={!canUpdate || wl.status === 'CLOSED'} />
            {canUpdate && wl.status !== 'CLOSED' && (
              <div className="mt-2 flex justify-end"><Button size="small" onClick={saveSuitability} loading={updateMut.isPending}>Save</Button></div>
            )}
          </div>

          {editable && (
            <div className="border border-dashed border-gray-200 rounded-lg p-3">
              <label className="block text-[11px] font-medium text-gray-600 mb-1">Add tests to this worklist</label>
              <div className="flex items-center gap-2">
                <Select
                  mode="multiple" value={addSel} onChange={setAddSel} className="flex-1" allowClear showSearch optionFilterProp="label"
                  placeholder="Pick unassigned tests…"
                  options={(unassigned?.data ?? []).map((t) => ({ value: t.id, label: `${t.sample_number ?? ''} · ${t.test_name} (${SAMPLE_TEST_STATUS_LABELS[t.status]})` }))}
                  notFoundContent={<span className="text-xs text-gray-400">No unassigned tests</span>}
                />
                <Button type="primary" disabled={addSel.length === 0} loading={addMut.isPending} onClick={addTests}>Add</Button>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {(wl.tests ?? []).length === 0 ? (
              <div className="text-sm text-gray-400 py-4 text-center">No tests in this worklist.</div>
            ) : (
              (wl.tests ?? []).map((t) => <WorklistTestCard key={t.id} test={t} editable={editable} onRemove={() => removeTest(t.id)} removing={removingIds.includes(t.id)} />)
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

function WorklistTestCard({ test, editable, onRemove, removing }: { test: SampleTest; editable: boolean; onRemove: () => void; removing: boolean }) {
  const { message } = App.useApp();
  const enterMut = useEnterResults(test.id);
  const [edits, setEdits] = useState<ResultEdits>({});
  useEffect(() => { setEdits({}); }, [test.id, test.results.length]);

  const isText = (r: Result) => r.min_value == null && r.max_value == null;
  const canEdit = editable && test.status !== 'REVIEWED' && test.status !== 'CANCELLED';

  // Calculating saves a result, so it needs the same permission as result entry.
  const canEnter = useHasPermission('result.enter');
  const canReadFormulas = useHasPermission('result.read');
  const { required: requiredFormula, options: formulaOptions } = useUsableFormulas(test.method_id, canReadFormulas);
  const canCalculate = canEdit && canEnter && formulaOptions.length > 0;

  // Rows waiting for a change reason: set when a value that was already saved is being replaced.
  const [pendingRows, setPendingRows] = useState<EnterResultsBody['results'] | null>(null);

  const submitRows = async (rows: EnterResultsBody['results'], changeReason?: string) => {
    try {
      await enterMut.mutateAsync({ results: rows, ...(changeReason ? { change_reason: changeReason } : {}) });
      message.success('Results saved');
      setEdits({});
      setPendingRows(null);
    } catch (e) {
      if (extractErrCode(e) === 'CHANGE_REASON_REQUIRED' && !changeReason) { setPendingRows(rows); message.warning(extractErr(e)); return; }
      message.error(extractErr(e));
    }
  };

  const save = () => {
    const { rows, changed } = buildResultRows(test.results, edits);
    if (rows.length === 0) return message.info('No changes to save');
    const unjudged = missingVerdict(test.results, edits);
    if (unjudged) return message.warning(`Say whether ${unjudged.analyte_name} complies`);
    if (changed > 0) return setPendingRows(rows);
    void submitRows(rows);
  };

  return (
    <div className="border border-gray-200 rounded-lg p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <div className="flex items-center gap-2 min-w-0">
          {test.sample_number && <span className="font-mono text-[12px] text-blue-600">{test.sample_number}</span>}
          {test.product_name && <span className="text-[11px] text-gray-500">{test.product_name}</span>}
          <span className="text-sm font-medium text-gray-900">{test.test_name}</span>
          <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${SAMPLE_TEST_STATUS_BADGE[test.status]}`}>{SAMPLE_TEST_STATUS_LABELS[test.status]}</span>
          {test.overall_result && (
            <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${OVERALL_RESULT_BADGE[test.overall_result]}`}>{test.overall_result}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {editable && <Button size="small" danger loading={removing} onClick={onRemove}>Remove</Button>}
          {canEdit && <Button size="small" type="primary" loading={enterMut.isPending} onClick={save}>Save Results</Button>}
        </div>
      </div>

      <Table<Result>
        size="small" rowKey="id" dataSource={test.results} pagination={false}
        locale={{ emptyText: 'No analytes.' }}
        columns={[
          { title: 'Analyte', dataIndex: 'analyte_name', ellipsis: true },
          { title: 'Spec Limit', width: 170, render: (_: unknown, r) => acceptanceText(r) },
          { title: 'Unit', dataIndex: 'unit', width: 70, render: (v: string | null) => v ?? '—' },
          {
            title: 'Result', width: 230,
            render: (_: unknown, r) => {
              const calcTag = r.calc_record
                ? <div className="mt-1"><CalcTag record={r.calc_record} label={r.calculation} subject={r.analyte_name} /></div>
                : null;
              if (!canEdit) return <div><span className="text-sm text-gray-900">{r.numeric_value ?? r.text_value ?? '—'}</span>{calcTag}</div>;
              if (isText(r)) return <TextResultInput result={r} edit={edits[r.id]} onChange={(v) => setEdits((p) => ({ ...p, [r.id]: v }))} />;
              if (requiredFormula) {
                // The server refuses a typed value for this method: the number comes from the calculation.
                return (
                  <div>
                    <div className="flex items-center gap-1.5">
                      <InputNumber size="small" className="w-full" value={r.numeric_value ?? undefined} readOnly placeholder="Calculated" />
                      {canCalculate && <CalcAction test={test} result={r} primary />}
                    </div>
                    <div className="text-[10px] text-gray-500 mt-0.5">Value comes from the calculation ({formulaLabel(requiredFormula)}).</div>
                    {calcTag}
                  </div>
                );
              }
              const val = edits[r.id]?.numeric_value ?? r.numeric_value ?? undefined;
              return (
                <div>
                  <div className="flex items-center gap-1.5">
                    <InputNumber size="small" className="w-full" value={val ?? undefined} onChange={(v) => setEdits((p) => ({ ...p, [r.id]: { numeric_value: v ?? null } }))} />
                    {canCalculate && <CalcAction test={test} result={r} />}
                  </div>
                  {calcTag}
                </div>
              );
            },
          },
          {
            title: 'Eval', width: 100,
            render: (_: unknown, r) => <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${EVALUATION_BADGE[r.evaluation]}`}>{EVALUATION_LABELS[r.evaluation]}</span>,
          },
        ]}
      />
      <ReasonDialog
        open={!!pendingRows}
        title="Reason for changing a saved result"
        description="You are replacing a value that was already saved. The earlier value is kept in the history together with this reason."
        reasonLabel="Reason for change *"
        confirmLabel="Save results"
        loading={enterMut.isPending}
        onCancel={() => setPendingRows(null)}
        onConfirm={(reason) => { if (pendingRows) void submitRows(pendingRows, reason); }}
      />
    </div>
  );
}

function F({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className="block text-[11px] font-medium text-gray-600 mb-1">{label}</label>{children}</div>;
}
