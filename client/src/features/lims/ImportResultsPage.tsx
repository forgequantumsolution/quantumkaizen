import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { App, Button, Checkbox, Drawer, Input, Select, Space, Spin, Steps, Table } from 'antd';
import { Download, FileUp, RotateCcw, Upload } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import SignDialog, { type SignValues } from './resources/SignDialog';
import { EMPTY, F, ListHeader, Pill, StatusCell, extractErr, extractErrCode, type StatusMeta } from './resources/shared';
import { useHasPermission } from '@/stores/authStore';
import { formatDateTime } from '@/lib/utils';
import { fileToBase64, formatBytes } from '@/lib/api/limsFiles';
import {
  MAPPING_FIELDS, downloadImportFile, useCommitImport, useImportRecord, useImportRecords, useImportTemplates, useInspectFile, usePreviewImport,
  type ColumnMapping, type CommitResult, type DecimalSeparator, type Delimiter, type ImportFileBody, type ImportRecord, type ImportStatus,
  type InspectResult, type MappingField, type PreviewResult, type PreviousImport, type RowOutcome, type RowStatus,
} from '@/lib/api/instrumentImport';

const MAX_FILE_BYTES = 2 * 1024 * 1024;

const INSTRUMENT_LABELS: Record<string, string> = {
  BALANCE: 'Balance', HPLC: 'HPLC / CDS summary', KF: 'Karl Fischer titrator', PH: 'pH meter', OTHER: 'Other instrument',
};

const FIELD_LABELS: Record<MappingField, { label: string; hint?: string }> = {
  sample_number: { label: 'Sample number *', hint: 'Sample number, AR number or barcode.' },
  test: { label: 'Test', hint: 'Test name as on the sample. Map this, the parameter, or both.' },
  parameter: { label: 'Parameter', hint: 'Analyte / peak name within the test.' },
  value: { label: 'Result value *' },
  unit: { label: 'Unit', hint: 'Checked against the unit of the result.' },
  instrument: { label: 'Instrument ID', hint: 'Equipment code from the register.' },
  analysed_at: { label: 'Analysed at' },
  analyst: { label: 'Analyst' },
};

export const ROW_STATUS: Record<RowStatus, StatusMeta> = {
  matched: { label: 'Matched', tone: 'green' },
  incomplete: { label: 'Incomplete row', tone: 'gray' },
  sample_not_found: { label: 'Sample not found', tone: 'red' },
  test_not_found: { label: 'Test not found', tone: 'red' },
  ambiguous: { label: 'More than one match', tone: 'amber' },
  locked: { label: 'Test locked', tone: 'gray' },
  already_has_result: { label: 'Already has a result', tone: 'amber' },
  value_not_numeric: { label: 'Value not numeric', tone: 'red' },
  unit_mismatch: { label: 'Unit mismatch', tone: 'red' },
  instrument_not_found: { label: 'Instrument not found', tone: 'red' },
  duplicate_in_file: { label: 'Duplicate in file', tone: 'amber' },
  blocked: { label: 'Not allowed', tone: 'red' },
};
const ROW_STATUS_ORDER = Object.keys(ROW_STATUS) as RowStatus[];

const OUTCOME: Record<RowOutcome, StatusMeta> = {
  IMPORTED: { label: 'Imported', tone: 'green' },
  SKIPPED: { label: 'Skipped', tone: 'gray' },
  FAILED: { label: 'Failed', tone: 'red' },
};

const IMPORT_STATUS: Record<ImportStatus, StatusMeta> = {
  COMPLETED: { label: 'Completed', tone: 'green' },
  COMPLETED_WITH_ERRORS: { label: 'Completed with errors', tone: 'amber' },
  FAILED: { label: 'Nothing imported', tone: 'red' },
  COMMITTING: { label: 'Interrupted', tone: 'amber' },
};

const EVALUATION: Record<string, StatusMeta> = {
  PASS: { label: 'Pass', tone: 'green' }, OOS: { label: 'OOS', tone: 'red' }, OOT: { label: 'OOT', tone: 'amber' }, NA: { label: 'N/A', tone: 'gray' }, PENDING: { label: 'Pending', tone: 'gray' },
};

const DELIMITER_OPTIONS: { value: Delimiter | 'auto'; label: string }[] = [
  { value: 'auto', label: 'Detect automatically' }, { value: ',', label: 'Comma ( , )' }, { value: ';', label: 'Semicolon ( ; )' }, { value: '\t', label: 'Tab' }, { value: '|', label: 'Pipe ( | )' },
];
const delimiterName = (d: string) => DELIMITER_OPTIONS.find((o) => o.value === d)?.label ?? d;

const NOT_SET_UP = 'Importing is not set up yet on this system: the database update for instrument imports has not been applied. You can read and check a file, but not import it. Ask your administrator.';

type Step = 0 | 1 | 2 | 3;

export default function ImportResultsPage() {
  const { message } = App.useApp();
  const canCheck = useHasPermission('result.read');
  const canCommit = useHasPermission('instrument_import.commit');
  const canEnter = useHasPermission('result.enter');

  const [step, setStep] = useState<Step>(0);
  // Step 1 — the file
  const [instrumentType, setInstrumentType] = useState<string>('HPLC');
  const [picked, setPicked] = useState<{ name: string; size: number; base64: string } | null>(null);
  const [pasted, setPasted] = useState('');
  const [hasHeader, setHasHeader] = useState(true);
  const [delimiter, setDelimiter] = useState<Delimiter | 'auto'>('auto');
  const fileRef = useRef<HTMLInputElement>(null);
  // Step 2 — the columns
  const [inspected, setInspected] = useState<InspectResult | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [decimal, setDecimal] = useState<DecimalSeparator>('.');
  // Step 3 — the check
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [filter, setFilter] = useState<RowStatus | null>(null);
  const [signing, setSigning] = useState(false);
  // Step 4 — the outcome
  const [done, setDone] = useState<CommitResult | null>(null);

  const inspectMut = useInspectFile();
  const previewMut = usePreviewImport();
  const commitMut = useCommitImport();
  const { data: templates } = useImportTemplates();

  const fileBody = (): ImportFileBody => ({
    ...(picked ? { file_name: picked.name, content_base64: picked.base64 } : { content_text: pasted }),
    ...(delimiter !== 'auto' ? { delimiter } : {}),
    has_header: hasHeader,
    instrument_type: instrumentType,
  });
  const hasContent = !!picked || pasted.trim().length > 0;

  const onPick = async (file: File) => {
    if (file.size === 0) return message.error('The file is empty.');
    if (file.size > MAX_FILE_BYTES) return message.error(`The file is ${formatBytes(file.size)}; the limit is ${formatBytes(MAX_FILE_BYTES)}. Split it and import the parts.`);
    try {
      setPicked({ name: file.name, size: file.size, base64: await fileToBase64(file) });
      setPasted('');
    } catch (e) { message.error(extractErr(e, 'The file could not be read.')); }
  };

  const readFile = async () => {
    try {
      const r = await inspectMut.mutateAsync(fileBody());
      setInspected(r);
      setMapping(r.suggested_mapping);
      setDecimal(r.suggested_decimal);
      setPreview(null);
      setStep(1);
    } catch (e) { message.error(extractErr(e, 'The file could not be read.')); }
  };

  const mappingProblem = !mapping.sample_number
    ? 'Choose the column that holds the sample number.'
    : !mapping.value
      ? 'Choose the column that holds the result value.'
      : !mapping.test && !mapping.parameter
        ? 'Choose the column that holds the test or the parameter.'
        : null;

  const checkRows = async () => {
    try {
      const r = await previewMut.mutateAsync({ ...fileBody(), mapping, decimal });
      setPreview(r);
      setFilter(null);
      setStep(2);
    } catch (e) { message.error(extractErr(e, 'The rows could not be checked.')); }
  };

  const onSign = async (v: SignValues) => {
    if (!preview) return;
    try {
      const r = await commitMut.mutateAsync({ ...fileBody(), mapping, decimal, expected_sha256: preview.file.sha256, ...v });
      setDone(r);
      setSigning(false);
      setStep(3);
      message.success(`${r.counts.imported} result${r.counts.imported === 1 ? '' : 's'} imported (${r.code})`);
    } catch (e) {
      // A wrong credential or a short reason: stay in the dialog. Anything else: back to the check.
      const code = extractErrCode(e);
      if (!code?.startsWith('SIGNATURE_')) setSigning(false);
      message.error(extractErr(e, 'The import failed.'));
    }
  };

  const startOver = () => {
    setStep(0); setPicked(null); setPasted(''); setInspected(null); setMapping({}); setPreview(null); setDone(null); setFilter(null);
  };

  const shownRows = useMemo(() => (preview ? (filter ? preview.rows.filter((r) => r.status === filter) : preview.rows) : []), [preview, filter]);
  const matched = preview?.counts.matched ?? 0;

  return (
    <PageContainer>
      <ListHeader
        icon={<FileUp size={22} className="text-gray-500" />}
        title="Import Results"
        subtitle="Load results exported from an instrument (balance, HPLC / CDS summary, KF titrator, pH meter) against existing sample tests. Each row is checked first; only matched rows are written, through the same checks as a typed result, and an existing result is never overwritten."
        action={step > 0 && step < 3 ? <Button icon={<RotateCcw size={13} />} onClick={startOver}>Start over</Button> : undefined}
      />

      <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
        <Steps
          size="small" current={step}
          items={[{ title: 'File' }, { title: 'Columns' }, { title: 'Check' }, { title: 'Result' }]}
        />
      </div>

      {/* ── 1. File ─────────────────────────────────────────────────────── */}
      {step === 0 && (
        <>
          <Panel title="Instrument file">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <F label="Instrument type" hint="The column mapping last used for this type is offered again.">
                <Select
                  className="w-full" value={instrumentType} onChange={setInstrumentType}
                  options={(templates?.instrument_types ?? Object.keys(INSTRUMENT_LABELS)).map((t) => ({ value: t, label: INSTRUMENT_LABELS[t] ?? t }))}
                />
              </F>
              <F label="Column separator">
                <Select className="w-full" value={delimiter} onChange={setDelimiter} options={DELIMITER_OPTIONS} />
              </F>
              <F label="Header">
                <Checkbox checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)}>The first row holds the column names</Checkbox>
              </F>
            </div>

            <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
              <F label="Upload a CSV file" hint={`.csv, .txt or .tsv, up to ${formatBytes(MAX_FILE_BYTES)} and 500 rows. The file is kept with the import exactly as uploaded.`}>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button icon={<Upload size={13} />} onClick={() => fileRef.current?.click()}>Choose file</Button>
                  {picked
                    ? <span className="text-sm text-gray-700"><span className="font-mono">{picked.name}</span> <span className="text-gray-500">({formatBytes(picked.size)})</span> <Button type="link" size="small" onClick={() => setPicked(null)}>Remove</Button></span>
                    : <span className="text-sm text-gray-400">No file chosen</span>}
                </div>
                <input
                  ref={fileRef} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void onPick(f); e.target.value = ''; }}
                />
              </F>
              <F label="Or paste the rows" hint="Copy the rows from the instrument software or a spreadsheet, column names included.">
                <Input.TextArea
                  rows={5} value={pasted} disabled={!!picked} spellCheck={false} className="font-mono text-xs"
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder={'Sample ID,Test,Result,Unit\nS-2026-0001,Assay,99.6,%'}
                />
              </F>
            </div>

            <div className="mt-4 flex justify-end">
              <Button type="primary" disabled={!hasContent} loading={inspectMut.isPending} onClick={readFile}>Read file</Button>
            </div>
          </Panel>

          <PastImports />
        </>
      )}

      {/* ── 2. Columns ──────────────────────────────────────────────────── */}
      {step === 1 && inspected && (
        <>
          {!inspected.set_up && <Notice tone="amber">{NOT_SET_UP}</Notice>}
          <PreviousImportsNotice items={inspected.previous_imports} />
          <FileFactsPanel file={inspected.file} />

          <Panel title="Which column holds what">
            {inspected.mapping_from_import && (
              <p className="mb-3 text-[12px] text-gray-500">These are the columns used for the last {INSTRUMENT_LABELS[instrumentType] ?? instrumentType} import ({inspected.mapping_from_import}). Change them if this file is laid out differently.</p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {MAPPING_FIELDS.map((f) => (
                <F key={f} label={FIELD_LABELS[f].label} hint={FIELD_LABELS[f].hint}>
                  <Select
                    className="w-full" allowClear placeholder="Not in the file" value={mapping[f] ?? undefined}
                    onChange={(v) => setMapping((m) => ({ ...m, [f]: v ?? null }))}
                    options={inspected.file.headers.map((h) => ({ value: h, label: h }))}
                  />
                </F>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <F label="Decimal separator" hint="A number written any other way is reported, never guessed.">
                <Select
                  className="w-full" value={decimal} onChange={setDecimal}
                  options={[{ value: '.', label: 'Point — 99.5' }, { value: ',', label: 'Comma — 99,5' }]}
                />
              </F>
            </div>
          </Panel>

          <Panel title={`First rows of the file (${inspected.file.row_count} in all)`}>
            <Table
              size="small" rowKey="line" pagination={false} scroll={{ x: 'max-content' }}
              dataSource={inspected.sample_rows}
              columns={[
                { title: 'Line', dataIndex: 'line', width: 60, render: (v: number) => <span className="text-gray-500 tabular-nums">{v}</span> },
                ...inspected.file.headers.map((h, i) => ({ title: h, key: h, render: (_: unknown, r: { cells: string[] }) => <span className="font-mono text-xs">{r.cells[i] || '—'}</span> })),
              ]}
            />
          </Panel>

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <Button onClick={() => setStep(0)}>Back</Button>
            <Space>
              {mappingProblem && <span className="text-[12px] text-gray-500">{mappingProblem}</span>}
              {!canCheck && <span className="text-[12px] text-gray-500">Checking rows needs the permission to view results.</span>}
              <Button type="primary" disabled={!!mappingProblem || !canCheck} loading={previewMut.isPending} onClick={checkRows}>Check rows</Button>
            </Space>
          </div>
        </>
      )}

      {/* ── 3. Check ────────────────────────────────────────────────────── */}
      {step === 2 && preview && (
        <>
          {!preview.set_up && <Notice tone="amber">{NOT_SET_UP}</Notice>}
          <PreviousImportsNotice items={preview.previous_imports} />
          <FileFactsPanel file={preview.file} />

          <Panel title="Check">
            <p className="text-sm text-gray-700">
              <span className="font-semibold">{matched}</span> of {preview.counts.total} row{preview.counts.total === 1 ? '' : 's'} can be imported. Nothing has been written yet.
            </p>
            <div className="mt-3 flex items-center gap-2 flex-wrap">
              <FilterChip active={filter === null} onClick={() => setFilter(null)}>All · {preview.counts.total}</FilterChip>
              {ROW_STATUS_ORDER.filter((s) => preview.counts[s] > 0).map((s) => (
                <FilterChip key={s} active={filter === s} onClick={() => setFilter(filter === s ? null : s)}>
                  <Pill tone={ROW_STATUS[s].tone}>{ROW_STATUS[s].label}</Pill> <span className="tabular-nums">{preview.counts[s]}</span>
                </FilterChip>
              ))}
            </div>
          </Panel>

          <Table
            size="small" rowKey="line" dataSource={shownRows} pagination={{ pageSize: 50, showSizeChanger: false, hideOnSinglePage: true }}
            scroll={{ x: 'max-content' }} locale={EMPTY('No rows with this status.')}
            columns={[
              { title: 'Line', dataIndex: 'line', width: 60, render: (v: number) => <span className="text-gray-500 tabular-nums">{v}</span> },
              { title: 'Status', width: 170, render: (_: unknown, r) => <StatusCell status={r.status} meta={ROW_STATUS} /> },
              {
                title: 'Sample', width: 160,
                render: (_: unknown, r) => r.sample_id
                  ? <Link to={`/lims/samples/${r.sample_id}`} target="_blank" className="font-mono text-blue-600">{r.sample_number}</Link>
                  : <span className="font-mono">{r.sample_number || '—'}</span>,
              },
              {
                title: 'Test / parameter', width: 260,
                render: (_: unknown, r) => r.matched_test
                  ? <span>{r.matched_test}{r.matched_parameter && r.matched_parameter !== r.matched_test ? <span className="text-gray-500"> / {r.matched_parameter}</span> : null}</span>
                  : <span className="text-gray-500">{[r.test, r.parameter].filter(Boolean).join(' / ') || '—'}</span>,
              },
              {
                title: 'Value', width: 120, align: 'right',
                render: (_: unknown, r) => r.numeric_value != null
                  ? <span className="tabular-nums">{r.numeric_value}</span>
                  : <span className="font-mono text-xs text-gray-500">{r.raw_value || '—'}</span>,
              },
              {
                title: 'Unit', width: 110,
                render: (_: unknown, r) => <span>{r.unit ?? r.expected_unit ?? '—'}{r.status === 'unit_mismatch' && r.expected_unit ? <span className="block text-[11px] text-gray-500">expected {r.expected_unit}</span> : null}</span>,
              },
              { title: 'Instrument', dataIndex: 'instrument', width: 120, render: (v: string | null) => v ?? '—' },
              { title: 'Analysed at', dataIndex: 'analysed_at', width: 170, render: (v: string | null) => v ?? '—' },
              { title: 'Analyst', dataIndex: 'analyst', width: 130, render: (v: string | null) => v ?? '—' },
              { title: 'What to do', dataIndex: 'message', render: (v: string | null) => <span className="text-[12px] text-gray-600">{v ?? ''}</span> },
            ]}
          />

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <Button onClick={() => setStep(1)}>Back to columns</Button>
            <Space>
              {(!canCommit || !canEnter) && <span className="text-[12px] text-gray-500">Importing needs the permissions to import instrument results and to enter results.</span>}
              <Button
                type="primary" disabled={matched === 0 || !preview.set_up || !canCommit || !canEnter}
                onClick={() => setSigning(true)}
              >
                Sign &amp; import {matched} result{matched === 1 ? '' : 's'}
              </Button>
            </Space>
          </div>

          <SignDialog
            open={signing}
            title={`Import ${matched} result${matched === 1 ? '' : 's'} from ${preview.file.name}`}
            description={<>You are signing the import of {matched} result{matched === 1 ? '' : 's'}. {preview.counts.total - matched > 0 ? `${preview.counts.total - matched} other row${preview.counts.total - matched === 1 ? ' is' : 's are'} skipped and reported. ` : ''}Each value is checked against its specification as a typed result would be; an out-of-specification value opens an investigation.</>}
            confirmLabel="Sign & import"
            reasonPlaceholder="For example: results of run 0412 on HPLC-01"
            loading={commitMut.isPending}
            onCancel={() => setSigning(false)}
            onConfirm={onSign}
          />
        </>
      )}

      {/* ── 4. Result ───────────────────────────────────────────────────── */}
      {step === 3 && done && (
        <>
          <Panel title={`Import ${done.code}`}>
            <div className="flex items-center gap-2 flex-wrap">
              <StatusCell status={done.status} meta={IMPORT_STATUS} />
              <span className="text-sm text-gray-700">
                {done.counts.imported} imported · {done.counts.skipped} skipped · {done.counts.failed} failed · {done.counts.total} rows in the file
              </span>
            </div>
            {(done.out_of_spec > 0 || done.out_of_trend > 0) && (
              <div className="mt-3">
                <Notice tone="red">
                  {done.out_of_spec > 0 && <>{done.out_of_spec} result{done.out_of_spec === 1 ? ' is' : 's are'} out of specification. </>}
                  {done.out_of_trend > 0 && <>{done.out_of_trend} result{done.out_of_trend === 1 ? ' is' : 's are'} out of trend. </>}
                  An investigation was opened where one is due: see <Link to="/lims/oos" className="underline">OOS / OOT investigations</Link>.
                </Notice>
              </div>
            )}
            <p className="mt-3 text-[12px] text-gray-500">
              File <span className="font-mono">{done.file.name}</span> · SHA-256 <span className="font-mono break-all">{done.file.sha256}</span>. The file, this list and your signature are kept with the import.
            </p>
          </Panel>

          <Table
            size="small" rowKey="line" dataSource={done.rows} pagination={{ pageSize: 50, showSizeChanger: false, hideOnSinglePage: true }} scroll={{ x: 'max-content' }}
            columns={[
              { title: 'Line', dataIndex: 'line', width: 60, render: (v: number) => <span className="text-gray-500 tabular-nums">{v}</span> },
              { title: 'Outcome', width: 110, render: (_: unknown, r) => <StatusCell status={r.outcome} meta={OUTCOME} /> },
              {
                title: 'Sample', width: 160,
                render: (_: unknown, r) => r.sample_id
                  ? <Link to={`/lims/samples/${r.sample_id}`} className="font-mono text-blue-600">{r.sample_number}</Link>
                  : <span className="font-mono">{r.sample_number || '—'}</span>,
              },
              { title: 'Test / parameter', width: 260, render: (_: unknown, r) => [r.matched_test ?? r.test, r.matched_parameter ?? r.parameter].filter((v, i, a) => v && a.indexOf(v) === i).join(' / ') || '—' },
              { title: 'Value', width: 110, align: 'right', render: (_: unknown, r) => r.numeric_value ?? r.raw_value ?? '—' },
              { title: 'Unit', width: 90, render: (_: unknown, r) => r.unit ?? r.expected_unit ?? '—' },
              { title: 'Evaluation', width: 110, render: (_: unknown, r) => (r.evaluation ? <StatusCell status={r.evaluation} meta={EVALUATION} /> : '—') },
              { title: 'Note', render: (_: unknown, r) => <span className="text-[12px] text-gray-600">{r.outcome === 'SKIPPED' ? `${ROW_STATUS[r.status].label}. ${r.message ?? ''}` : r.message ?? ''}</span> },
            ]}
          />

          <div className="flex justify-end">
            <Button type="primary" onClick={startOver}>Import another file</Button>
          </div>
        </>
      )}
    </PageContainer>
  );
}

// ── Past imports ─────────────────────────────────────────────────────────────

function PastImports() {
  const { data, isLoading, error } = useImportRecords();
  const [openId, setOpenId] = useState<string | null>(null);
  const notSetUp = extractErrCode(error) === 'INTEGRATION_NOT_SET_UP';

  return (
    <Panel title="Past imports">
      {notSetUp ? (
        <Notice tone="amber">{NOT_SET_UP}</Notice>
      ) : error ? (
        <Notice tone="red">{extractErr(error, 'Past imports could not be loaded.')}</Notice>
      ) : (
        <Table<ImportRecord>
          size="small" rowKey="id" loading={isLoading} dataSource={data?.data ?? []} pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }}
          scroll={{ x: 'max-content' }} locale={EMPTY('No file has been imported yet.')}
          onRow={(r) => ({ onClick: () => setOpenId(r.id), style: { cursor: 'pointer' } })}
          columns={[
            { title: 'Import', dataIndex: 'code', width: 140, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
            { title: 'File', dataIndex: 'file_name', width: 260, ellipsis: true },
            { title: 'Instrument', dataIndex: 'instrument_type', width: 160, render: (v: string | null) => (v ? INSTRUMENT_LABELS[v] ?? v : '—') },
            { title: 'Status', width: 180, render: (_: unknown, r) => <StatusCell status={r.status} meta={IMPORT_STATUS} /> },
            { title: 'Imported', width: 100, align: 'right', render: (_: unknown, r) => <span className="tabular-nums">{r.counts.imported} / {r.counts.total}</span> },
            { title: 'By', width: 220, render: (_: unknown, r) => <span>{r.imported_by ?? '—'}<span className="block text-[11px] text-gray-500">{formatDateTime(r.imported_at)}</span></span> },
          ]}
        />
      )}
      <ImportDrawer id={openId} onClose={() => setOpenId(null)} />
    </Panel>
  );
}

function ImportDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { message } = App.useApp();
  const { data: rec, isLoading, error } = useImportRecord(id ?? undefined);
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    if (!rec) return;
    setDownloading(true);
    try { await downloadImportFile(rec); } catch (e) { message.error(extractErr(e, 'Download failed')); } finally { setDownloading(false); }
  };

  let body: ReactNode;
  if (isLoading) body = <div className="flex items-center justify-center py-24"><Spin /></div>;
  else if (!rec) body = <Notice tone="red">{extractErr(error, 'The import could not be loaded.')}</Notice>;
  else {
    body = (
      <div className="space-y-5">
        <div className="flex items-center gap-2 flex-wrap">
          <StatusCell status={rec.status} meta={IMPORT_STATUS} />
          <span className="text-sm text-gray-700">{rec.counts.imported} imported · {rec.counts.skipped} skipped · {rec.counts.failed} failed · {rec.counts.total} rows</span>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3">
          <Fact label="File" value={<span className="font-mono">{rec.file_name}</span>} />
          <Fact label="Size / encoding" value={`${formatBytes(rec.file_size)} · ${rec.encoding}`} />
          <Fact label="SHA-256" value={<span className="font-mono text-xs break-all">{rec.file_sha256}</span>} wide />
          <Fact label="Imported by" value={rec.imported_by ?? '—'} />
          <Fact label="Imported at" value={formatDateTime(rec.imported_at)} />
          <Fact label="Instrument type" value={rec.instrument_type ? INSTRUMENT_LABELS[rec.instrument_type] ?? rec.instrument_type : '—'} />
          <Fact label="Source" value={rec.source === 'PASTE' ? 'Pasted text' : 'Uploaded file'} />
          <Fact label="Reason (signed)" value={rec.reason ?? '—'} wide />
        </div>
        <Table
          size="small" rowKey="line" dataSource={rec.rows} pagination={{ pageSize: 25, showSizeChanger: false, hideOnSinglePage: true }} scroll={{ x: 'max-content' }}
          columns={[
            { title: 'Line', dataIndex: 'line', width: 55 },
            { title: 'Outcome', width: 100, render: (_: unknown, r) => <StatusCell status={r.outcome} meta={OUTCOME} /> },
            { title: 'Sample', dataIndex: 'sample_number', width: 140, render: (v: string | null) => <span className="font-mono">{v ?? '—'}</span> },
            { title: 'Test / parameter', width: 200, render: (_: unknown, r) => [r.test, r.parameter].filter((v, i, a) => v && a.indexOf(v) === i).join(' / ') || '—' },
            { title: 'Value', width: 90, align: 'right', render: (_: unknown, r) => r.numeric_value ?? r.raw_value ?? '—' },
            { title: 'Unit', dataIndex: 'unit', width: 70, render: (v: string | null) => v ?? '—' },
            { title: 'Evaluation', width: 100, render: (_: unknown, r) => (r.evaluation ? <StatusCell status={r.evaluation} meta={EVALUATION} /> : '—') },
            { title: 'Note', render: (_: unknown, r) => <span className="text-[12px] text-gray-600">{r.outcome === 'SKIPPED' ? `${ROW_STATUS[r.status]?.label ?? r.status}. ${r.message ?? ''}` : r.message ?? ''}</span> },
          ]}
        />
      </div>
    );
  }

  return (
    <Drawer
      title={rec ? `Import ${rec.code}` : 'Import'} open={!!id} onClose={onClose} width={860} destroyOnClose
      extra={rec && <Button size="small" icon={<Download size={12} />} loading={downloading} onClick={download}>Original file</Button>}
    >
      {body}
    </Drawer>
  );
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-3">{title}</div>
      {children}
    </div>
  );
}

function Notice({ tone, children }: { tone: 'amber' | 'red'; children: ReactNode }) {
  const cls = tone === 'red' ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800';
  return <div className={`rounded-lg border px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

function Fact({ label, value, wide }: { label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'col-span-2' : undefined}>
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className="text-sm text-gray-900 mt-0.5 break-words">{value}</div>
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button" onClick={onClick} aria-pressed={active}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] font-medium ${active ? 'border-gold-500 bg-gold-50 text-gray-900' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
    >
      {children}
    </button>
  );
}

function FileFactsPanel({ file }: { file: InspectResult['file'] }) {
  return (
    <Panel title="File">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3">
        <Fact label="Name" value={<span className="font-mono">{file.name}</span>} />
        <Fact label="Size" value={`${formatBytes(file.size)} · ${file.row_count} row${file.row_count === 1 ? '' : 's'}`} />
        <Fact label="Encoding / separator" value={`${file.encoding} · ${delimiterName(file.delimiter)}`} />
        <Fact label="Source" value={file.source === 'PASTE' ? 'Pasted text' : 'Uploaded file'} />
        <Fact label="SHA-256 of the content as received" value={<span className="font-mono text-xs break-all">{file.sha256}</span>} wide />
      </div>
    </Panel>
  );
}

function PreviousImportsNotice({ items }: { items: PreviousImport[] }) {
  if (!items.length) return null;
  return (
    <Notice tone="amber">
      This exact content was imported before: {items.map((p) => `${p.code} (${p.rows_imported} result${p.rows_imported === 1 ? '' : 's'}, ${formatDateTime(p.imported_at)}${p.imported_by ? `, ${p.imported_by}` : ''})`).join('; ')}.
      Results that are already recorded are skipped, never overwritten.
    </Notice>
  );
}
