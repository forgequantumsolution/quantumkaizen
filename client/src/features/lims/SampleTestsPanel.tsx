import { useCallback, useState, useEffect, useRef } from 'react';
import { App, Button, Input, InputNumber, Modal, Radio, Select, Table, Tooltip } from 'antd';
import { Info, Plus, ClipboardCheck, ShieldCheck, Play, Upload, FlaskRound, Microscope, FileText, History } from 'lucide-react';
import SignDialog, { type SignValues } from './resources/SignDialog';
import ReasonDialog from './ReasonDialog';
import InstrumentSelect from './InstrumentSelect';
import RecordFiles from './RecordFiles';
import TextResultInput from './TextResultInput';
import RunUsagePanel from './columns/RunUsagePanel';
import { CalcAction, CalcTag } from './CalcDialog';
import { useUsableFormulas, formulaLabel } from '@/lib/api/calcFormulas';
import { extractErrCode } from './resources/shared';
import { formatDateTime } from '@/lib/utils';
import { useHasPermission } from '@/stores/authStore';
import {
  useSampleTestsForSample, useAssignTests, useStartTest, useEnterResults, useReviewTest, useDisposeSample, useResultHistory,
  SAMPLE_TEST_STATUS_BADGE, SAMPLE_TEST_STATUS_LABELS, EVALUATION_BADGE, EVALUATION_LABELS,
  OVERALL_RESULT_BADGE, acceptanceText, alertLimitText, buildResultRows, missingVerdict, previewEvaluation,
  type SampleTest, type Result, type AssignTestsBody, type EnterResultsBody, type ResultEdits,
} from '@/lib/api/testing';
import { useTestPanels, useTestDefinitions } from '@/lib/api/testDefinition';

function extractErr(err: unknown): string {
  return (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'Operation failed';
}

export default function SampleTestsPanel({ sampleId, canRelease, status, openTest }: {
  sampleId: string; canRelease?: boolean; status?: string;
  /** Set from outside to show one test; a new object shows it again. */
  openTest?: { id: string } | null;
}) {
  const canEnter = useHasPermission('result.enter');
  const canDispose = useHasPermission('sample.dispose');

  const { data, isLoading } = useSampleTestsForSample(sampleId);
  const tests = data?.data ?? [];

  const [assignOpen, setAssignOpen] = useState(false);
  const [disposeMode, setDisposeMode] = useState<'RELEASED' | 'REJECTED' | null>(null);

  // Disposition only makes sense once there are tests to release against.
  const showDisposition = canRelease && tests.length > 0;
  const allReviewed = tests.length > 0 && tests.every((t) => t.review_status === 'APPROVED');
  const anyOos = tests.some((t) => t.overall_result === 'OOS' || t.overall_result === 'FAIL');
  // Release is gated (matches the backend): sample in review, every test approved, no OOS.
  const canReleaseNow = status === 'IN_REVIEW' && allReviewed && !anyOos;
  const releaseHint = anyOos ? 'Out-of-spec results present' : !allReviewed ? 'All tests must be review-approved' : status !== 'IN_REVIEW' ? 'Send the sample to review first' : '';

  // One test at a time. Opens on the first one that still needs work, then stays where the user puts it.
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { if (openTest) setPicked(openTest.id); }, [openTest]);
  const selected = tests.some((t) => t.id === picked) ? picked : null;
  useEffect(() => {
    if (selected || tests.length === 0) return;
    const todo = tests.find((t) => t.status === 'PENDING' || t.status === 'IN_PROGRESS')
      ?? tests.find((t) => t.status === 'COMPLETED') ?? tests[0]!;
    setPicked(todo.id);
  }, [selected, tests]);

  const [unsaved, setUnsaved] = useState<Record<string, boolean>>({});
  const onUnsaved = useCallback((id: string, dirty: boolean) => setUnsaved((p) => (!!p[id] === dirty ? p : { ...p, [id]: dirty })), []);

  const assignButton = canEnter && (
    <Button size="small" icon={<Plus size={13} />} onClick={() => setAssignOpen(true)}>Assign Tests</Button>
  );

  return (
    <div id="step-testing" className="bg-white rounded-xl border border-gray-200">
      {isLoading ? (
        <div className="text-sm text-gray-500 py-10 text-center">Loading tests…</div>
      ) : tests.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-sm text-gray-500 mb-3">No tests assigned yet.</p>
          {assignButton}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[270px_minmax(0,1fr)]">
          <div className="border-b lg:border-b-0 lg:border-r border-gray-200 p-3">
            <div className="flex items-center justify-between gap-2 mb-2 pl-2">
              <h3 className="text-sm font-semibold text-gray-900">Tests</h3>
              {assignButton}
            </div>
            <ul className="space-y-1">
              {tests.map((t) => (
                <li key={t.id}>
                  <button
                    type="button" aria-current={t.id === selected} onClick={() => setPicked(t.id)}
                    className={`w-full text-left rounded-lg px-3 py-2 border ${t.id === selected ? 'bg-amber-50/70 border-amber-300' : 'border-transparent hover:bg-gray-50'}`}
                  >
                    <span className="block text-sm font-medium text-gray-900 truncate" title={t.test_name}>{t.test_name}</span>
                    <span className="flex items-center gap-1.5 flex-wrap mt-1">
                      <span className={`px-1.5 py-0.5 text-[11px] font-medium rounded border ${SAMPLE_TEST_STATUS_BADGE[t.status]}`}>{SAMPLE_TEST_STATUS_LABELS[t.status]}</span>
                      {t.overall_result && <span className={`px-1.5 py-0.5 text-[11px] font-medium rounded border ${OVERALL_RESULT_BADGE[t.overall_result]}`}>{t.overall_result}</span>}
                      {unsaved[t.id] && <span className="text-[11px] font-medium text-amber-700">Not saved</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="min-w-0">
            {/* The others stay mounted but hidden, so values typed and not yet saved are kept. */}
            {tests.map((t) => <div key={t.id} hidden={t.id !== selected}><TestCard test={t} canEnter={canEnter} onUnsaved={onUnsaved} /></div>)}
          </div>
        </div>
      )}

      {showDisposition && (
        <div id="step-decision" className="px-5 py-3 border-t border-gray-200 flex items-center justify-between flex-wrap gap-2 rounded-b-xl lg:pr-24">
          <div className="text-sm text-gray-700 flex items-center gap-1.5">
            <ShieldCheck size={15} className="text-gray-400" />Final decision (e-signed)
            {!canReleaseNow && releaseHint && <span className="text-amber-700">· {releaseHint}</span>}
          </div>
          {canDispose && (
            <div className="flex items-center gap-2">
              <Button type="primary" disabled={!canReleaseNow} onClick={() => setDisposeMode('RELEASED')}>Release</Button>
              <Button danger onClick={() => setDisposeMode('REJECTED')}>Reject</Button>
            </div>
          )}
        </div>
      )}

      <AssignModal open={assignOpen} onClose={() => setAssignOpen(false)} sampleId={sampleId} />
      <DisposeModal sampleId={sampleId} mode={disposeMode} onClose={() => setDisposeMode(null)} />
    </div>
  );
}

function TestCard({ test, canEnter, onUnsaved }: { test: SampleTest; canEnter: boolean; onUnsaved: (testId: string, dirty: boolean) => void }) {
  const { message } = App.useApp();
  const canReview = useHasPermission('result.review');
  const startMut = useStartTest(test.id);
  const enterMut = useEnterResults(test.id);
  const [reviewOpen, setReviewOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // edited (unsaved) values keyed by result_id
  const [edits, setEdits] = useState<ResultEdits>({});
  useEffect(() => { setEdits({}); }, [test.id, test.results.length]);
  const dirty = Object.keys(edits).length > 0;
  useEffect(() => { onUnsaved(test.id, dirty); }, [onUnsaved, test.id, dirty]);

  const isText = (r: Result) => r.min_value == null && r.max_value == null;
  const started = test.status !== 'PENDING';
  const editable = canEnter && started && test.status !== 'REVIEWED' && test.status !== 'CANCELLED';

  // Approved calculation formulas for this test's method. A required one means
  // the numeric result comes from the calculation and cannot be typed in.
  const canReadFormulas = useHasPermission('result.read');
  const { required: requiredFormula, options: formulaOptions } = useUsableFormulas(test.method_id, canReadFormulas);
  const canCalculate = editable && formulaOptions.length > 0;

  // The instrument decides which checks apply: its calibration now, its raw data at review.
  const canPickInstrument = useHasPermission('equipment.read');
  const [instrumentId, setInstrumentId] = useState<string | undefined>();
  const start = async () => {
    try { await startMut.mutateAsync({ instrument_id: instrumentId }); message.success('Test started — enter the measured results'); }
    catch (e) { message.error(extractErr(e)); }
  };

  // Rows waiting for a change reason: set when a value that was already saved is being replaced.
  const [pendingRows, setPendingRows] = useState<EnterResultsBody['results'] | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const { data: historyData } = useResultHistory(started ? test.id : undefined);
  const history = historyData?.data ?? [];

  const submitRows = async (rows: EnterResultsBody['results'], changeReason?: string) => {
    try {
      await enterMut.mutateAsync({ results: rows, ...(changeReason ? { change_reason: changeReason } : {}) });
      message.success('Results saved');
      setEdits({});
      setPendingRows(null);
    } catch (e) {
      // The server found a changed value we did not: ask for the reason and try again.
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

  // #3 — instrument-style CSV import: lines of "Analyte,Value" fill the grid.
  const onImportFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const byAnalyte = new Map<string, string>();
      String(reader.result ?? '').split(/\r?\n/).forEach((line) => {
        const [a, ...rest] = line.split(',');
        if (a && rest.length) byAnalyte.set(a.trim().toLowerCase(), rest.join(',').trim());
      });
      const next: typeof edits = {};
      let filled = 0;
      for (const r of test.results) {
        const v = byAnalyte.get(r.analyte_name.trim().toLowerCase());
        if (v == null || v === '') continue;
        if (isText(r)) { next[r.id] = { text_value: v }; filled++; }
        // A numeric result with a required formula is calculated, never imported.
        else if (!requiredFormula) { const n = Number(v); if (!Number.isNaN(n)) { next[r.id] = { numeric_value: n }; filled++; } }
      }
      if (!filled) return message.warning('No matching analytes found in the file (expected "Analyte,Value" lines)');
      setEdits((p) => ({ ...p, ...next }));
      message.success(`Imported ${filled} value(s) — review, then Save Results`);
    };
    reader.readAsText(file);
  };

  // method / execution context line
  const context = [
    test.technique,
    test.method_name ? `${test.method_name}${test.sop_ref ? ` (${test.sop_ref})` : ''}` : test.sop_ref,
    test.instrument_name,
  ].filter(Boolean);

  return (
    <div className="p-5">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-base font-semibold text-gray-900">{test.test_name}</span>
          <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${SAMPLE_TEST_STATUS_BADGE[test.status]}`}>{SAMPLE_TEST_STATUS_LABELS[test.status]}</span>
          {test.overall_result && (
            <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${OVERALL_RESULT_BADGE[test.overall_result]}`}>{test.overall_result}</span>
          )}
          {test.analyst_name && <span className="text-[11px] text-gray-500">· {test.analyst_name}</span>}
        </div>
        <div className="flex items-center gap-2">
          {canEnter && !started && canPickInstrument && !test.instrument_id && <InstrumentSelect size="small" className="w-56" value={instrumentId} onChange={setInstrumentId} />}
          {canEnter && !started && (
            <Button size="small" type="primary" icon={<Play size={13} />} loading={startMut.isPending} onClick={start}>Start Test</Button>
          )}
          {editable && (
            <>
              <Tooltip title='Import a CSV of "Analyte,Value" lines (e.g. an instrument export)'>
                <Button size="small" icon={<Upload size={13} />} onClick={() => fileRef.current?.click()}>Import CSV</Button>
              </Tooltip>
              <Button size="small" type="primary" loading={enterMut.isPending} onClick={save}>Save Results</Button>
            </>
          )}
          {canReview && test.status === 'COMPLETED' && (
            <Button size="small" icon={<ClipboardCheck size={13} />} onClick={() => setReviewOpen(true)}>Review</Button>
          )}
        </div>
      </div>

      {/* #1 — what the test is + how it's run */}
      {context.length > 0 && (
        <div className="flex items-center gap-3 text-[11px] text-gray-500 mb-2 flex-wrap">
          {test.technique && <span className="inline-flex items-center gap-1"><Microscope size={12} />{test.technique}</span>}
          {(test.method_name || test.sop_ref) && <span className="inline-flex items-center gap-1"><FileText size={12} />{test.method_name}{test.sop_ref ? ` · ${test.sop_ref}` : ''}</span>}
          {test.instrument_name && <span className="inline-flex items-center gap-1"><FlaskRound size={12} />{test.instrument_name}</span>}
        </div>
      )}
      {/* #1 — guidance / state hint */}
      {!started ? (
        <div className="text-xs text-amber-700 mb-3">Not started. Choose the instrument if the test uses one, then click <b>Start Test</b> to begin and record the measured results.</div>
      ) : editable ? (
        <div className="text-xs text-gray-500 mb-3">Enter the measured value for each analyte, then save. <Tooltip title="A value outside the acceptance range is flagged OOS when you save. One inside it but outside the alert limits is flagged OOT. Changing a value that was already saved needs a reason."><Info size={13} className="inline -mt-0.5 text-gray-400" tabIndex={0} aria-label="How results are checked" /></Tooltip>{requiredFormula ? <> Numeric results of this method are calculated with <b>{formulaLabel(requiredFormula)}</b>: use <b>Calculate</b> and enter the raw data.</> : null}</div>
      ) : null}
      {test.guidance && <div className="text-[11px] text-gray-400 mb-2 italic">{test.guidance}</div>}

      {test.results.length === 0 ? (
        <p className="text-sm text-gray-500 rounded-md border border-dashed border-gray-300 px-3 py-3">No analytes to measure are listed for this test.</p>
      ) : <Table<Result>
        size="small" rowKey="id" dataSource={test.results} pagination={false} scroll={{ x: 700 }}
        columns={[
          { title: 'Analyte', dataIndex: 'analyte_name', ellipsis: true },
          {
            title: 'Acceptance', width: 170,
            render: (_: unknown, r) => {
              const alert = alertLimitText(r);
              return (
                <div>
                  <span className="text-gray-600">{acceptanceText(r)}</span>
                  {alert && <div className="text-[10px] text-amber-700">Alert limits: {alert}</div>}
                </div>
              );
            },
          },
          { title: 'Unit', dataIndex: 'unit', width: 70, render: (v: string | null) => v ?? '—' },
          {
            title: 'Result', width: 230,
            render: (_: unknown, r) => {
              const calcTag = r.calc_record
                ? <div className="mt-1"><CalcTag record={r.calc_record} label={r.calculation} subject={r.analyte_name} /></div>
                : null;
              if (!editable) {
                // Analytical result value in the data typeface (FQS-QK-UIUX-002 §5).
                return <div><span className="text-sm text-gray-900 font-mono tabular">{r.numeric_value ?? r.text_value ?? '—'}</span>{calcTag}</div>;
              }
              if (isText(r)) return <TextResultInput result={r} edit={edits[r.id]} onChange={(v) => setEdits((p) => ({ ...p, [r.id]: v }))} />;
              if (requiredFormula) {
                // The server refuses a typed value for this method: the number comes from the calculation.
                return (
                  <div>
                    <div className="flex items-center gap-1.5">
                      <InputNumber size="small" className="w-full" value={r.numeric_value ?? undefined} readOnly placeholder="Calculated" />
                      <CalcAction test={test} result={r} primary />
                    </div>
                    <div className="text-[10px] text-gray-500 mt-0.5">Value comes from the calculation ({formulaLabel(requiredFormula)}).</div>
                    {calcTag}
                  </div>
                );
              }
              const val = edits[r.id]?.numeric_value ?? r.numeric_value ?? undefined;
              // #4 — live OOS preview as you type
              const preview = edits[r.id]?.numeric_value !== undefined ? previewEvaluation(r, edits[r.id]?.numeric_value ?? null) : null;
              return (
                <div>
                  <div className="flex items-center gap-1.5">
                    <InputNumber size="small" className="w-full" value={val ?? undefined} status={preview === 'OOS' ? 'error' : preview === 'OOT' ? 'warning' : undefined}
                      onChange={(v) => setEdits((p) => ({ ...p, [r.id]: { numeric_value: v ?? null } }))} />
                    {canCalculate && <CalcAction test={test} result={r} />}
                  </div>
                  {preview === 'OOS' && <div className="text-[10px] text-state-oos mt-0.5">⚠ Out of spec — will raise an investigation</div>}
                  {preview === 'OOT' && <div className="text-[10px] text-amber-700 mt-0.5">⚠ Within specification but outside the alert limits (out of trend)</div>}
                  {calcTag}
                </div>
              );
            },
          },
          {
            title: 'Evaluation', width: 120,
            render: (_: unknown, r) => {
              const preview = edits[r.id]?.numeric_value !== undefined ? previewEvaluation(r, edits[r.id]?.numeric_value ?? null) : null;
              if (preview) {
                return <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border border-dashed ${EVALUATION_BADGE[preview]}`}>{EVALUATION_LABELS[preview]} ?</span>;
              }
              return <span className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded border ${EVALUATION_BADGE[r.evaluation]}`}>{EVALUATION_LABELS[r.evaluation]}</span>;
            },
          },
        ]}
      />}

      {history.length > 0 && (
        <div className="mt-2">
          <button type="button" className="inline-flex items-center gap-1 text-[12px] text-blue-600 hover:text-blue-800" onClick={() => setHistoryOpen((o) => !o)}>
            <History size={12} />{historyOpen ? 'Hide history' : `History (${history.length} earlier value${history.length === 1 ? '' : 's'})`}
          </button>
          {historyOpen && (
            <ul className="mt-2 divide-y divide-gray-100 rounded-md border border-gray-200 bg-white">
              {history.map((h) => (
                <li key={h.id} className="px-3 py-2 text-[12px]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-gray-800">{h.analyte_name}</span>
                    <span className="font-mono text-gray-700 line-through">{h.numeric_value ?? h.text_value ?? '—'}{h.unit ? ` ${h.unit}` : ''}</span>
                    <span className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded border ${EVALUATION_BADGE[h.evaluation] ?? EVALUATION_BADGE.PENDING}`}>{EVALUATION_LABELS[h.evaluation] ?? h.evaluation}</span>
                    {h.calc_record && <CalcTag record={h.calc_record} subject={`${h.analyte_name} (earlier value)`} />}
                    <span className="text-gray-400 ml-auto">{h.changed_by ?? '—'} · {formatDateTime(h.changed_at)}</span>
                  </div>
                  {h.reason && <div className="text-gray-500 mt-0.5">Reason for change: {h.reason}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Column and consumables used: its own records and endpoints (features/lims/columns); result entry is not involved. */}
      {test.status !== 'CANCELLED' && <RunUsagePanel sampleTestId={test.id} started={started} />}

      {test.status !== 'CANCELLED' && (
        <RecordFiles
          entityType="SampleTest" entityId={test.id} title="Raw data"
          locked={test.status === 'REVIEWED' || test.review_status === 'APPROVED'}
          hint={test.instrument_id
            ? 'This test has an instrument assigned: it cannot be approved at review without at least one active raw-data file (chromatogram, printout, instrument export).'
            : 'Attach the printouts and instrument exports behind the results. Files are never deleted, only withdrawn with a reason.'}
        />
      )}

      <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onImportFile(f); e.target.value = ''; }} />

      <ReasonDialog
        open={!!pendingRows}
        title="Reason for changing a saved result"
        description="You are replacing a value that was already saved. The earlier value is kept in the history together with this reason."
        reasonLabel="Reason for change *"
        placeholder="For example: transcription error, corrected against the printout"
        confirmLabel="Save results"
        loading={enterMut.isPending}
        onCancel={() => setPendingRows(null)}
        onConfirm={(reason) => { if (pendingRows) void submitRows(pendingRows, reason); }}
      />
      <ReviewModal open={reviewOpen} onClose={() => setReviewOpen(false)} test={test} />
    </div>
  );
}

type AssignMode = 'product' | 'panel' | 'tests';

function AssignModal({ open, onClose, sampleId }: { open: boolean; onClose: () => void; sampleId: string }) {
  const { message } = App.useApp();
  const mut = useAssignTests(sampleId);
  const [mode, setMode] = useState<AssignMode>('product');
  const [panelId, setPanelId] = useState<string | undefined>();
  const [defIds, setDefIds] = useState<string[]>([]);

  const { data: panels } = useTestPanels();
  const { data: defs } = useTestDefinitions({ status: 'APPROVED' });

  useEffect(() => { if (open) { setMode('product'); setPanelId(undefined); setDefIds([]); } }, [open]);

  const submit = async () => {
    let body: AssignTestsBody;
    if (mode === 'product') body = { from_product: true };
    else if (mode === 'panel') { if (!panelId) return message.error('Select a panel'); body = { panel_id: panelId }; }
    else { if (!defIds.length) return message.error('Select at least one test'); body = { test_definition_ids: defIds }; }
    try {
      const res = await mut.mutateAsync(body);
      message.success(`Assigned ${res.assigned} test(s)${res.spec_version ? ` · spec ${res.spec_version.code}` : ' · no spec bound'}`);
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <Modal title="Assign Tests" open={open} onCancel={onClose} onOk={submit} okText="Assign" okButtonProps={{ loading: mut.isPending }} centered destroyOnClose>
      <div className="space-y-3">
        <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} optionType="button" buttonStyle="solid" size="small"
          options={[{ value: 'product', label: 'Product panel' }, { value: 'panel', label: 'Pick a panel' }, { value: 'tests', label: 'Pick tests' }]} />
        {mode === 'product' && (
          <p className="text-sm text-gray-600">Assign the tests from this product&apos;s default panel. The active specification version is applied automatically. Requires the sample to be linked to a product that has a default panel.</p>
        )}
        {mode === 'panel' && (
          <div><label className="block text-[11px] font-medium text-gray-600 mb-1">Test panel</label>
            <Select value={panelId} onChange={setPanelId} showSearch optionFilterProp="label" className="w-full" placeholder="Select a panel"
              options={(panels?.data ?? []).map((p) => ({ value: p.id, label: `${p.code} — ${p.name} (${p.item_count} tests)` }))} /></div>
        )}
        {mode === 'tests' && (
          <div><label className="block text-[11px] font-medium text-gray-600 mb-1">Tests</label>
            <Select mode="multiple" value={defIds} onChange={setDefIds} showSearch optionFilterProp="label" className="w-full" placeholder="Select one or more tests"
              options={(defs?.data ?? []).map((d) => ({ value: d.id, label: `${d.code} — ${d.name}` }))} /></div>
        )}
      </div>
    </Modal>
  );
}

function ReviewModal({ open, onClose, test }: { open: boolean; onClose: () => void; test: SampleTest }) {
  const { message } = App.useApp();
  const mut = useReviewTest(test.id);
  const [decision, setDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  useEffect(() => { if (open) setDecision('APPROVED'); }, [open]);

  const decide = async (v: SignValues) => {
    try {
      await mut.mutateAsync({ decision, ...v });
      message.success(decision === 'APPROVED' ? 'Test approved' : 'Test rejected and returned to the analyst for rework');
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <SignDialog
      open={open}
      title={`Review — ${test.test_name}`}
      description="You are signing your review of this test. The reviewer must not be the analyst who entered the results."
      confirmLabel={decision === 'APPROVED' ? 'Sign & approve' : 'Sign & reject'}
      danger={decision === 'REJECTED'}
      loading={mut.isPending}
      onCancel={onClose}
      onConfirm={decide}
    >
      <F label="Decision *">
        <Radio.Group value={decision} onChange={(e) => setDecision(e.target.value)} optionType="button" buttonStyle="solid" size="small"
          options={[{ value: 'APPROVED', label: 'Approve' }, { value: 'REJECTED', label: 'Reject' }]} />
        <div className="mt-1 text-[11px] text-gray-500">
          {decision === 'APPROVED'
            ? `Approving locks the results.${test.instrument_id ? ' This test has an instrument assigned, so at least one active raw-data file must be attached.' : ''}`
            : 'A rejected test goes back to In Progress for rework and returns to review once the results are saved again.'}
        </div>
      </F>
    </SignDialog>
  );
}

function DisposeModal({ sampleId, mode, onClose }: { sampleId: string; mode: 'RELEASED' | 'REJECTED' | null; onClose: () => void }) {
  const { message } = App.useApp();
  const mut = useDisposeSample(sampleId);
  // Keep the last mode while the dialog closes so its title does not flip.
  const [shown, setShown] = useState<'RELEASED' | 'REJECTED'>('RELEASED');
  useEffect(() => { if (mode) setShown(mode); }, [mode]);

  const submit = async (v: SignValues) => {
    if (!mode) return;
    try {
      await mut.mutateAsync({ disposition: mode, ...v });
      message.success(mode === 'RELEASED' ? 'Sample released' : 'Sample rejected');
      onClose();
    } catch (e) { message.error(extractErr(e)); }
  };

  return (
    <SignDialog
      open={mode != null}
      title={shown === 'REJECTED' ? 'Reject Sample' : 'Release Sample'}
      description={shown === 'REJECTED'
        ? 'You are signing the rejection of this sample. This is final.'
        : 'You are signing the release of this sample: every test is review-approved and none is out of specification.'}
      confirmLabel={shown === 'REJECTED' ? 'Sign & reject' : 'Sign & release'}
      danger={shown === 'REJECTED'}
      loading={mut.isPending}
      onCancel={onClose}
      onConfirm={submit}
    />
  );
}

function F({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className="block text-[11px] font-medium text-gray-600 mb-1">{label}</label>{children}</div>;
}
