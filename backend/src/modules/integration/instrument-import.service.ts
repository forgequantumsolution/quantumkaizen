/**
 * Instrument result import (docs/integrations/instrument-import.md).
 *
 *   inspect   read the file: columns, a first guess at the mapping
 *   preview   match every row to a sample test and say what would happen — writes nothing
 *   commit    e-signed; writes the matched rows through `enterResults`, the
 *             same function manual result entry uses, so the specification
 *             check, OOS/OOT investigation, start-of-test gate and audit trail
 *             are the ones a typed result gets. A result that already has a
 *             value is never overwritten.
 *
 * What is kept (ALCOA+): the file exactly as received, its SHA-256, name and
 * size, who imported it and when, the mapping used, and one row per line of
 * the file with its outcome and the result it was written to.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError, NotFound } from '../../lib/httpError';
import { recordAudit } from '../../lib/audit';
import { getAuditContext, runWithAuditContext } from '../../lib/audit-context';
import { commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';
import { moduleState } from '../../lib/modules/state';
import { CsvError, decodeText, type DecodedText } from '../../lib/csv';
import { assertTestCanStart, enterResults } from '../sample-testing/sample-testing.service';
import { requiredFormula } from '../calc-formula/calc-formula.service';
import {
  countByStatus, groupForEntry, mapRecords, mappingProblems, matchRows, parseInstant, readFile, suggestMapping,
  MAPPING_FIELDS, type ColumnMapping, type MatchedRow, type ParsedFile, type TestRef,
} from './instrument-import.logic';
import { isMissingTable, notSetUp, whenSetUp } from './integration-setup';
import { MAX_FILE_BYTES, MAX_ROWS, type CommitInput, type InspectInput, type ListImportsQuery, type PreviewInput } from './instrument-import.schema';

const WHAT = 'Instrument result import';
export const INSTRUMENT_TYPES = ['BALANCE', 'HPLC', 'KF', 'PH', 'OTHER'] as const;

// ─────────────────────────── The file ───────────────────────────

interface LoadedFile {
  name: string;
  source: 'UPLOAD' | 'PASTE';
  bytes: Buffer;
  sha256: string;
  encoding: DecodedText['encoding'];
  parsed: ParsedFile;
}

const loadFile = (input: InspectInput): LoadedFile => {
  const pasted = input.content_text != null;
  let bytes: Buffer;
  if (pasted) bytes = Buffer.from(input.content_text!, 'utf8');
  else {
    const b64 = input.content_base64!.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) throw refuse('FILE_UNREADABLE', 'The file content is not valid base64.');
    bytes = Buffer.from(b64, 'base64');
  }
  if (!bytes.length) throw refuse('FILE_EMPTY', 'The file is empty.');
  if (bytes.length > MAX_FILE_BYTES) throw refuse('FILE_TOO_LARGE', `The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB. Split it and import the parts.`, 413);
  // The hash is of the bytes exactly as received, before any decoding.
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const { text, encoding } = decodeText(bytes);
  if (text.includes('\u0000')) throw refuse('FILE_UNREADABLE', 'This does not look like a text file. Export the results as CSV.');
  let parsed: ParsedFile;
  try {
    parsed = readFile(text, { delimiter: input.delimiter, hasHeader: input.has_header });
  } catch (e) {
    if (e instanceof CsvError) throw refuse('FILE_UNREADABLE', e.message);
    throw e;
  }
  if (!parsed.records.length) throw refuse('FILE_EMPTY', input.has_header === false ? 'The file has no rows.' : 'The file has a header row but no result rows.');
  if (parsed.records.length > MAX_ROWS) throw refuse('FILE_TOO_MANY_ROWS', `The file has ${parsed.records.length} rows; at most ${MAX_ROWS} can be imported at once. Split it and import the parts.`);
  return { name: input.file_name?.trim() || (pasted ? 'pasted-data.csv' : 'instrument-export.csv'), source: pasted ? 'PASTE' : 'UPLOAD', bytes, sha256, encoding, parsed };
};

const describeFile = (f: LoadedFile) => ({
  name: f.name, source: f.source, sha256: f.sha256, size: f.bytes.length, encoding: f.encoding,
  delimiter: f.parsed.delimiter, headers: f.parsed.headers, row_count: f.parsed.records.length,
});

/** Earlier imports of exactly this content. Empty (not an error) while the tables are not there. */
const earlierImports = async (sha256: string) => {
  try {
    const rows = await prisma.instrumentImport.findMany({
      where: { fileSha256: sha256 }, orderBy: { importedAt: 'desc' }, take: 5,
      select: { id: true, code: true, fileName: true, importedByName: true, importedAt: true, rowsImported: true, status: true },
    });
    return { setUp: true, rows: rows.map((r) => ({ id: r.id, code: r.code, file_name: r.fileName, imported_by: r.importedByName, imported_at: r.importedAt, rows_imported: r.rowsImported, status: r.status })) };
  } catch (e) {
    if (isMissingTable(e)) return { setUp: false, rows: [] };
    throw e;
  }
};

const assertLims = async (forWriting: boolean) => {
  const state = await moduleState('lims');
  if (state === 'off' || (forWriting && state !== 'on')) {
    throw refuse('MODULE_NOT_AVAILABLE', state === 'off' ? 'The laboratory module (LIMS) is not available.' : 'The laboratory module (LIMS) is read-only: results cannot be imported.', 403);
  }
};

// ─────────────────────────── Mapping templates ───────────────────────────

/**
 * The mapping last used for each instrument type. Kept nowhere of its own: it
 * is read back from the import records, so there is no template table.
 */
export const listTemplates = async () => {
  try {
    const rows = await prisma.instrumentImport.findMany({
      where: { instrumentType: { not: null }, status: { not: 'FAILED' } }, orderBy: { importedAt: 'desc' }, distinct: ['instrumentType'], take: 50,
      select: { instrumentType: true, mapping: true, options: true, importedAt: true, importedByName: true, code: true },
    });
    return { set_up: true, instrument_types: INSTRUMENT_TYPES, data: rows.map((r) => ({ instrument_type: r.instrumentType, mapping: r.mapping, options: r.options, last_used_at: r.importedAt, last_used_by: r.importedByName, from_import: r.code })) };
  } catch (e) {
    if (isMissingTable(e)) return { set_up: false, instrument_types: INSTRUMENT_TYPES, data: [] };
    throw e;
  }
};

// ─────────────────────────── Inspect ───────────────────────────

export const inspectFile = async (input: InspectInput) => {
  const f = loadFile(input);
  let mapping = suggestMapping(f.parsed.headers);
  let mappingFrom: string | null = null;
  if (input.instrument_type) {
    const saved = (await listTemplates()).data.find((t) => t.instrument_type === input.instrument_type);
    const m = (saved?.mapping ?? null) as ColumnMapping | null;
    // A saved mapping is offered only when this file has every column it names.
    if (m && !mappingProblems(m, f.parsed.headers).length) { mapping = m; mappingFrom = saved!.from_import; }
  }
  const earlier = await earlierImports(f.sha256);
  return {
    file: describeFile(f),
    sample_rows: f.parsed.records.slice(0, 5).map((r) => ({ line: r.line, cells: f.parsed.headers.map((_, i) => r.cells[i] ?? '') })),
    suggested_mapping: mapping,
    mapping_from_import: mappingFrom,
    // A file whose numbers are written "99,5" with ";" between columns uses a decimal comma.
    suggested_decimal: f.parsed.delimiter === ';' ? ',' : '.',
    set_up: earlier.setUp,
    previous_imports: earlier.rows,
  };
};

// ─────────────────────────── Preview ───────────────────────────

const cleanMapping = (m: PreviewInput['mapping']): ColumnMapping =>
  Object.fromEntries(MAPPING_FIELDS.map((f) => [f, m[f]?.trim() || null])) as ColumnMapping;

const variants = (values: string[]): string[] => [...new Set(values.flatMap((v) => [v, v.toUpperCase(), v.toLowerCase()]))];

/** Run `task` over `items`, a few at a time. */
const pooled = async <T, R>(items: T[], size: number, task: (item: T) => Promise<R>): Promise<R[]> => {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await task(items[i]!);
  }));
  return out;
};

interface Built {
  file: LoadedFile;
  mapping: ColumnMapping;
  decimal: '.' | ',';
  rows: MatchedRow[];
}

/** Everything the preview shows, and exactly what a commit would write. Reads only. */
const build = async (input: PreviewInput, userId?: string): Promise<Built> => {
  const file = loadFile(input);
  const mapping = cleanMapping(input.mapping);
  const problems = mappingProblems(mapping, file.parsed.headers);
  if (problems.length) throw new HttpError(400, problems[0]!, { code: 'MAPPING_INVALID', problems });
  const decimal = input.decimal ?? '.';
  const rows = mapRecords(file.parsed, mapping);

  const sampleRefs = [...new Set(rows.map((r) => r.sampleNumber).filter(Boolean))];
  const refs = variants(sampleRefs);
  const samples = refs.length
    ? await prisma.sample.findMany({
        where: { isDeleted: false, OR: [{ sampleNumber: { in: refs } }, { arNumber: { in: refs } }, { barcode: { in: refs } }] },
        select: { id: true, sampleNumber: true, arNumber: true, barcode: true },
      })
    : [];
  const tests = samples.length
    ? await prisma.sampleTest.findMany({
        where: { sampleId: { in: samples.map((s) => s.id) } },
        select: {
          id: true, sampleId: true, testName: true, status: true, reviewStatus: true, testDefinition: { select: { methodId: true } },
          results: { select: { id: true, analyteName: true, unit: true, numericValue: true, textValue: true } },
        },
      })
    : [];
  const codes = variants([...new Set(rows.map((r) => r.instrument).filter(Boolean))]);
  const instruments = codes.length ? await prisma.equipment.findMany({ where: { isDeleted: false, code: { in: codes } }, select: { id: true, code: true } }) : [];

  const testRefs: TestRef[] = tests.map((t) => ({
    id: t.id, sampleId: t.sampleId, testName: t.testName, status: t.status, reviewStatus: t.reviewStatus,
    results: t.results.map((r) => ({ id: r.id, analyteName: r.analyteName, unit: r.unit, hasValue: r.numericValue != null || (r.textValue != null && r.textValue !== '') })),
  }));
  let matched = matchRows(rows, { samples, tests: testRefs, instruments, decimal });

  // The gate result entry applies before it accepts a value: sample accepted and not
  // dispositioned, method approved and valid, analyst authorised, instrument in service
  // and in calibration; and a method with an approved formula takes no typed (or imported) value.
  const methodOf = new Map(tests.map((t) => [t.id, t.testDefinition?.methodId ?? null]));
  const groups = groupForEntry(matched);
  const refusals = await pooled(groups, 6, async (g): Promise<{ code: string; message: string } | null> => {
    try {
      await assertTestCanStart(g.sampleTestId, userId, g.instrumentId);
      const must = await requiredFormula(methodOf.get(g.sampleTestId));
      return must ? { code: 'FORMULA_REQUIRED', message: `This method must be calculated with ${must.code} v${must.version}; its result cannot be imported as a value.` } : null;
    } catch (e) {
      if (e instanceof HttpError) return { code: (e.details as { code?: string } | undefined)?.code ?? 'BLOCKED', message: e.message };
      throw e;
    }
  });
  const blocked = new Map<MatchedRow, string>();
  groups.forEach((g, i) => { const r = refusals[i]; if (r) for (const row of g.rows) blocked.set(row, r.message); });
  if (blocked.size) matched = matched.map((r) => (blocked.has(r) ? { ...r, status: 'blocked' as const, message: blocked.get(r)! } : r));

  return { file, mapping, decimal, rows: matched };
};

const serializeRow = (r: MatchedRow) => ({
  line: r.line, status: r.status, message: r.message || null,
  sample_number: r.sampleNumber, test: r.test || null, parameter: r.parameter || null, raw_value: r.rawValue, numeric_value: r.numericValue,
  unit: r.unit || null, expected_unit: r.expectedUnit, instrument: r.instrument || null, analysed_at: r.analysedAt || null, analyst: r.analyst || null,
  matched_test: r.matchedTest, matched_parameter: r.matchedParameter, sample_id: r.sampleId, sample_test_id: r.sampleTestId, result_id: r.resultId,
});

export const previewImport = async (input: PreviewInput, userId?: string) => {
  await assertLims(false);
  const b = await build(input, userId);
  const earlier = await earlierImports(b.file.sha256);
  return {
    file: describeFile(b.file), mapping: b.mapping, decimal: b.decimal,
    set_up: earlier.setUp, previous_imports: earlier.rows,
    counts: { total: b.rows.length, ...countByStatus(b.rows) },
    rows: b.rows.map(serializeRow),
  };
};

// ─────────────────────────── Commit ───────────────────────────

const message = (e: unknown): string => (e instanceof HttpError ? e.message : 'The result could not be written.');

export const commitImport = async (input: CommitInput, userId?: string) => {
  await assertLims(true);
  const b = await build(input, userId);
  if (b.file.sha256 !== input.expected_sha256.toLowerCase()) {
    throw refuse('FILE_CHANGED', 'The content is not the content that was previewed. Preview it again before importing.', 409);
  }
  const groups = groupForEntry(b.rows);
  if (!groups.length) throw refuse('NOTHING_TO_IMPORT', 'No row of this file can be imported. See the status of each row in the preview.');
  // Before the signature is asked for: is there somewhere to keep the import record?
  if (!(await earlierImports(b.file.sha256)).setUp) throw notSetUp(WHAT);

  const signer = await verifySigner({ credential: input.credential, reason: input.reason }, userId);
  const reason = (input.reason ?? '').trim();

  // The import record and every row of the file are written first, so that
  // whatever happens next there is a record of what was attempted.
  const code = await nextNumber('IMP', { perYear: true });
  const importId = randomUUID();
  const rowIds = new Map<MatchedRow, string>(b.rows.map((r) => [r, randomUUID()]));
  const matchedCount = groups.reduce((n, g) => n + g.rows.length, 0);
  await whenSetUp(WHAT, () => prisma.$transaction([
    prisma.instrumentImport.create({
      data: {
        id: importId, code, fileName: b.file.name, fileSha256: b.file.sha256, fileSize: b.file.bytes.length, content: b.file.bytes, encoding: b.file.encoding,
        source: b.file.source, instrumentType: input.instrument_type?.trim() || null, mapping: b.mapping as Prisma.InputJsonValue,
        options: { delimiter: b.file.parsed.delimiter, decimal: b.decimal, has_header: input.has_header !== false },
        status: 'COMMITTING', rowsTotal: b.rows.length, rowsMatched: matchedCount, reason,
        importedById: signer.userId, importedByName: signer.userName,
      },
    }),
    prisma.instrumentImportRow.createMany({
      data: b.rows.map((r) => ({
        id: rowIds.get(r)!, importId, lineNumber: r.line, raw: r.raw as Prisma.InputJsonValue,
        sampleNumber: r.sampleNumber || null, testName: r.matchedTest ?? (r.test || null), parameter: r.matchedParameter ?? (r.parameter || null),
        rawValue: r.rawValue || null, numericValue: r.numericValue, unit: r.unit || null, instrumentCode: r.instrument || null,
        analysedAtRaw: r.analysedAt || null, analysedAt: parseInstant(r.analysedAt), analyst: r.analyst || null,
        status: r.status, outcome: 'SKIPPED', message: r.message || null, sampleId: r.sampleId, sampleTestId: r.sampleTestId, resultId: r.resultId,
      })),
    }),
  ]));

  // Result entry, one test at a time, through the same function as manual entry.
  // Audit entries written from here carry source IMPORT.
  const ambient = getAuditContext();
  const asImport = <T>(fn: () => Promise<T>): Promise<T> => (ambient ? runWithAuditContext({ ...ambient, source: 'IMPORT' }, fn) : fn());
  const outcomes = new Map<MatchedRow, { outcome: 'IMPORTED' | 'FAILED'; evaluation: string | null; message: string | null }>();
  // The outcome of a test's rows is saved as soon as the test is done, so an
  // interrupted import still shows how far it got (its status stays COMMITTING).
  const saveOutcomes = async (rows: MatchedRow[]) => {
    const buckets = new Map<string, { ids: string[]; data: { outcome: string; evaluation: string | null; message?: string } }>();
    for (const row of rows) {
      const o = outcomes.get(row)!;
      const k = `${o.outcome}|${o.evaluation ?? ''}|${o.message ?? ''}`;
      const bucket = buckets.get(k) ?? { ids: [], data: { outcome: o.outcome, evaluation: o.evaluation, ...(o.message ? { message: o.message } : {}) } };
      bucket.ids.push(rowIds.get(row)!);
      buckets.set(k, bucket);
    }
    for (const bucket of buckets.values()) await prisma.instrumentImportRow.updateMany({ where: { id: { in: bucket.ids } }, data: bucket.data });
  };
  for (const g of groups) {
    try {
      const test = await asImport(() => enterResults(g.sampleTestId, { instrument_id: g.instrumentId, results: g.rows.map((r) => ({ result_id: r.resultId!, numeric_value: r.numericValue })) }, signer.userId));
      const evaluations = new Map(test.results.map((r) => [r.id, r.evaluation]));
      for (const r of g.rows) outcomes.set(r, { outcome: 'IMPORTED', evaluation: evaluations.get(r.resultId!) ?? null, message: null });
    } catch (e) {
      // enterResults writes all of a test's values in one transaction: none of this group was saved.
      if (!(e instanceof HttpError)) console.error(`[instrument-import] ${code}: result entry failed for test ${g.sampleTestId}`, e);
      for (const r of g.rows) outcomes.set(r, { outcome: 'FAILED', evaluation: null, message: message(e) });
    }
    await saveOutcomes(g.rows);
    if (outcomes.get(g.rows[0]!)!.outcome === 'IMPORTED') {
      await asImport(() => recordAudit({
        entityType: 'SampleTest', entityId: g.sampleTestId, action: 'IMPORT', field: 'results', module: 'LIMS',
        newValue: `${g.rows.length} result(s) imported from instrument file "${b.file.name}" (${code}, SHA-256 ${b.file.sha256.slice(0, 16)}…)`, reason,
      }, { userId: signer.userId }));
    }
  }

  const imported = [...outcomes.values()].filter((o) => o.outcome === 'IMPORTED').length;
  const failed = outcomes.size - imported;
  const skipped = b.rows.length - outcomes.size;
  const status = imported === 0 ? 'FAILED' : failed ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED';
  const summary = `${imported} imported, ${skipped} skipped, ${failed} failed of ${b.rows.length} row(s)`;

  const signatureId = await commitSignature({ entityType: 'InstrumentImport', entityId: importId, meaning: `Instrument results imported (${code}: ${summary})`, reason }, signer);
  await prisma.instrumentImport.update({ where: { id: importId }, data: { status, rowsImported: imported, rowsFailed: failed, rowsSkipped: skipped, signatureId, completedAt: new Date() } });
  await asImport(() => recordAudit({
    entityType: 'InstrumentImport', entityId: importId, entityLabel: code, action: 'IMPORT', module: 'LIMS',
    newValue: `File "${b.file.name}" (SHA-256 ${b.file.sha256}): ${summary}`, reason, signatureId,
  }, { userId: signer.userId }));

  return {
    id: importId, code, status, file: describeFile(b.file),
    counts: { total: b.rows.length, matched: matchedCount, imported, skipped, failed },
    out_of_spec: [...outcomes.values()].filter((o) => o.evaluation === 'OOS').length,
    out_of_trend: [...outcomes.values()].filter((o) => o.evaluation === 'OOT').length,
    rows: b.rows.map((r) => ({ ...serializeRow(r), outcome: outcomes.get(r)?.outcome ?? 'SKIPPED', evaluation: outcomes.get(r)?.evaluation ?? null, message: outcomes.get(r)?.message ?? (r.message || null) })),
  };
};

// ─────────────────────────── History ───────────────────────────

const serializeImport = (i: Prisma.InstrumentImportGetPayload<{ select: typeof importSelect }>) => ({
  id: i.id, code: i.code, file_name: i.fileName, file_sha256: i.fileSha256, file_size: i.fileSize, encoding: i.encoding, source: i.source,
  instrument_type: i.instrumentType, mapping: i.mapping, options: i.options, status: i.status,
  counts: { total: i.rowsTotal, matched: i.rowsMatched, imported: i.rowsImported, skipped: i.rowsSkipped, failed: i.rowsFailed },
  reason: i.reason, imported_by: i.importedByName, imported_at: i.importedAt, completed_at: i.completedAt,
});
// Everything except the file content.
const importSelect = {
  id: true, code: true, fileName: true, fileSha256: true, fileSize: true, encoding: true, source: true, instrumentType: true, mapping: true, options: true,
  status: true, rowsTotal: true, rowsMatched: true, rowsImported: true, rowsSkipped: true, rowsFailed: true, reason: true, importedByName: true,
  importedAt: true, completedAt: true,
} satisfies Prisma.InstrumentImportSelect;

export const listImports = async (q: ListImportsQuery) =>
  whenSetUp(WHAT, async () => {
    const rows = await prisma.instrumentImport.findMany({ orderBy: { importedAt: 'desc' }, take: q.limit ?? 50, select: importSelect });
    return { data: rows.map(serializeImport) };
  });

export const getImport = async (id: string) =>
  whenSetUp(WHAT, async () => {
    const i = await prisma.instrumentImport.findUnique({ where: { id }, select: { ...importSelect, rows: { orderBy: { lineNumber: 'asc' } } } });
    if (!i) throw NotFound('Import not found');
    return {
      ...serializeImport(i),
      rows: i.rows.map((r) => ({
        line: r.lineNumber, status: r.status, outcome: r.outcome, message: r.message, sample_number: r.sampleNumber, test: r.testName, parameter: r.parameter,
        raw_value: r.rawValue, numeric_value: r.numericValue, unit: r.unit, instrument: r.instrumentCode, analysed_at: r.analysedAtRaw, analyst: r.analyst,
        evaluation: r.evaluation, sample_id: r.sampleId, sample_test_id: r.sampleTestId, result_id: r.resultId,
      })),
    };
  });

/** The file exactly as it was received, to check against the recorded SHA-256. */
export const getImportFile = async (id: string, userId?: string) =>
  whenSetUp(WHAT, async () => {
    const i = await prisma.instrumentImport.findUnique({ where: { id }, select: { fileName: true, content: true, fileSha256: true } });
    if (!i) throw NotFound('Import not found');
    await recordAudit({ entityType: 'InstrumentImport', entityId: id, action: 'DOWNLOAD', field: 'content', newValue: i.fileName, module: 'LIMS' }, { userId });
    return i;
  });
