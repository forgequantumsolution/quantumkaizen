/**
 * Instrument result import: the rules, as pure functions (no database).
 *
 *   file text ──parseCsv──▶ records ──mapRecords──▶ rows ──matchRows──▶ one status per row
 *
 * The service (instrument-import.service.ts) reads the samples, tests and
 * instruments a file refers to and hands them to `matchRows`; nothing here
 * writes or decides anything the service could not show the analyst first.
 */
import { parseCsv, type CsvRecord, type Delimiter } from '../../lib/csv';

// ─────────────────────────── Mapping ───────────────────────────

export const MAPPING_FIELDS = ['sample_number', 'test', 'parameter', 'value', 'unit', 'instrument', 'analysed_at', 'analyst'] as const;
export type MappingField = (typeof MAPPING_FIELDS)[number];
/** Field → name of the column in the file that holds it. */
export type ColumnMapping = Partial<Record<MappingField, string | null>>;

export type DecimalSeparator = '.' | ',';

export interface ParsedFile {
  delimiter: Delimiter;
  headers: string[];
  /** Data records, the header record removed. */
  records: CsvRecord[];
}

/**
 * Column names from the first record. Empty names become "Column N" and a
 * repeated name gets " (2)", " (3)"…, so every column can be mapped by name.
 */
export const headerNames = (cells: string[]): string[] => {
  const seen = new Map<string, number>();
  return cells.map((raw, i) => {
    const base = raw.trim() || `Column ${i + 1}`;
    const n = (seen.get(base.toLowerCase()) ?? 0) + 1;
    seen.set(base.toLowerCase(), n);
    return n === 1 ? base : `${base} (${n})`;
  });
};

export const readFile = (text: string, opts: { delimiter?: Delimiter; hasHeader?: boolean } = {}): ParsedFile => {
  const { delimiter, records } = parseCsv(text, opts.delimiter);
  if (!records.length) return { delimiter, headers: [], records: [] };
  if (opts.hasHeader === false) {
    const width = records.reduce((w, r) => Math.max(w, r.cells.length), 0);
    return { delimiter, headers: Array.from({ length: width }, (_, i) => `Column ${i + 1}`), records };
  }
  return { delimiter, headers: headerNames(records[0]!.cells), records: records.slice(1) };
};

const SYNONYMS: Record<MappingField, string[]> = {
  sample_number: ['sample number', 'sample no', 'sample id', 'sampleid', 'sample', 'sample name', 'ar number', 'ar no', 'a.r. no', 'lims id', 'sample code', 'barcode'],
  test: ['test', 'test name', 'method', 'determination', 'analysis'],
  parameter: ['parameter', 'analyte', 'component', 'peak', 'peak name', 'compound', 'name'],
  value: ['result', 'value', 'result value', 'reading', 'amount', 'final result', 'net weight', 'weight', 'ph', 'water content', 'assay', 'concentration'],
  unit: ['unit', 'units', 'uom', 'result unit'],
  instrument: ['instrument', 'instrument id', 'instrument code', 'instrument no', 'equipment', 'equipment id', 'device', 'device id', 'balance id', 'system'],
  analysed_at: ['analysed at', 'analyzed at', 'date', 'date time', 'datetime', 'timestamp', 'analysis date', 'acquired', 'acquisition date', 'injection date', 'time'],
  analyst: ['analyst', 'operator', 'user', 'analysed by', 'analyzed by', 'performed by', 'acquired by'],
};

const tidy = (s: string) => s.toLowerCase().replace(/[_\-./]+/g, ' ').replace(/\s+/g, ' ').trim();

/** A first guess at the mapping from the column names. The analyst confirms or changes it. */
export const suggestMapping = (headers: string[]): ColumnMapping => {
  const out: ColumnMapping = {};
  const used = new Set<string>();
  // Exact names first for every field, then looser "contains" matches, so "Sample ID" is not taken by "name".
  for (const exact of [true, false]) {
    for (const field of MAPPING_FIELDS) {
      if (out[field]) continue;
      const hit = headers.find((h) => !used.has(h) && SYNONYMS[field].some((s) => (exact ? tidy(h) === s : tidy(h).includes(s) && s.length >= 4)));
      if (hit) { out[field] = hit; used.add(hit); }
    }
  }
  return out;
};

/** Problems with a mapping, in words. Empty when the mapping can be used. */
export const mappingProblems = (mapping: ColumnMapping, headers: string[]): string[] => {
  const problems: string[] = [];
  if (!mapping.sample_number) problems.push('Choose the column that holds the sample number.');
  if (!mapping.value) problems.push('Choose the column that holds the result value.');
  if (!mapping.test && !mapping.parameter) problems.push('Choose the column that holds the test or the parameter.');
  const chosen = MAPPING_FIELDS.map((f) => mapping[f]).filter((c): c is string => !!c);
  for (const c of chosen) if (!headers.includes(c)) problems.push(`The file has no column named "${c}".`);
  const twice = chosen.filter((c, i) => chosen.indexOf(c) !== i);
  for (const c of new Set(twice)) problems.push(`Column "${c}" is mapped more than once.`);
  return problems;
};

// ─────────────────────────── Values ───────────────────────────

/**
 * A number exactly as written, or null. Strict on purpose: no thousands
 * separators (comma, point or space), no units, no "<" or ">" prefixes. "1,234" read with the wrong
 * decimal separator would be wrong by a factor of 1000, so with "." a comma is
 * refused, and with "," a point is refused.
 */
export const parseNumber = (raw: string | null | undefined, decimal: DecimalSeparator = '.'): number | null => {
  if (raw == null) return null;
  // Spaces around the number are dropped; a space inside it ("1 234") is not a number.
  const s = raw.replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '').replace(/\u2212/g, '-');
  if (!s) return null;
  const re = decimal === ',' ? /^[+-]?(\d+(,\d*)?|,\d+)([eE][+-]?\d+)?$/ : /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
  if (!re.test(s)) return null;
  const n = Number(decimal === ',' ? s.replace(',', '.') : s);
  return Number.isFinite(n) ? n : null;
};

/** Units compared without regard to case, spaces or the two micro signs. */
export const normaliseUnit = (u: string | null | undefined): string => {
  const s = (u ?? '').toLowerCase().replace(/[\s\u00a0]+/g, '').replace(/[\u00b5\u03bc]/g, 'u');
  if (s === 'percent' || s === 'pct') return '%';
  return s;
};
export const unitsAgree = (fileUnit: string | null | undefined, resultUnit: string | null | undefined): boolean => {
  const a = normaliseUnit(fileUnit);
  const b = normaliseUnit(resultUnit);
  return !a || !b || a === b;
};

/**
 * An analysis time is stored as a point in time only when the file states the
 * time zone (ISO 8601 with "Z" or an offset). Anything else is kept as the text
 * the instrument wrote, because guessing a zone or a day/month order would put
 * a wrong time on the record.
 */
export const parseInstant = (raw: string | null | undefined): Date | null => {
  const s = (raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i.test(s)) return null;
  const d = new Date(s.replace(' ', 'T').replace(/\s+/g, '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  return Number.isNaN(d.getTime()) ? null : d;
};

// ─────────────────────────── Rows ───────────────────────────

export interface ImportRow {
  /** Line of the file the row came from. */
  line: number;
  sampleNumber: string;
  test: string;
  parameter: string;
  rawValue: string;
  unit: string;
  instrument: string;
  analysedAt: string;
  analyst: string;
  /** Every cell of the record by column name, as written. */
  raw: Record<string, string>;
}

export const mapRecords = (file: ParsedFile, mapping: ColumnMapping): ImportRow[] => {
  const index = (field: MappingField) => { const c = mapping[field]; return c ? file.headers.indexOf(c) : -1; };
  const at = Object.fromEntries(MAPPING_FIELDS.map((f) => [f, index(f)])) as Record<MappingField, number>;
  const cell = (r: CsvRecord, i: number) => (i >= 0 ? (r.cells[i] ?? '').trim() : '');
  return file.records.map((r) => ({
    line: r.line,
    sampleNumber: cell(r, at.sample_number),
    test: cell(r, at.test),
    parameter: cell(r, at.parameter),
    rawValue: cell(r, at.value),
    unit: cell(r, at.unit),
    instrument: cell(r, at.instrument),
    analysedAt: cell(r, at.analysed_at),
    analyst: cell(r, at.analyst),
    raw: Object.fromEntries(file.headers.map((h, i) => [h, r.cells[i] ?? ''])),
  }));
};

// ─────────────────────────── Matching ───────────────────────────

export const ROW_STATUSES = [
  'matched', 'incomplete', 'sample_not_found', 'test_not_found', 'ambiguous', 'locked', 'already_has_result',
  'value_not_numeric', 'unit_mismatch', 'instrument_not_found', 'duplicate_in_file', 'blocked',
] as const;
export type RowStatus = (typeof ROW_STATUSES)[number];

export interface SampleRef { id: string; sampleNumber: string; arNumber: string | null; barcode: string | null }
export interface ResultRef { id: string; analyteName: string; unit: string | null; hasValue: boolean }
export interface TestRef {
  id: string;
  sampleId: string;
  testName: string;
  status: string;
  reviewStatus: string;
  results: ResultRef[];
}
export interface InstrumentRef { id: string; code: string }

export interface MatchContext {
  samples: SampleRef[];
  tests: TestRef[];
  instruments: InstrumentRef[];
  decimal?: DecimalSeparator;
}

export interface MatchedRow extends ImportRow {
  status: RowStatus;
  message: string;
  numericValue: number | null;
  sampleId: string | null;
  sampleTestId: string | null;
  resultId: string | null;
  instrumentId: string | null;
  /** What the row was matched to, for the preview. */
  matchedTest: string | null;
  matchedParameter: string | null;
  expectedUnit: string | null;
}

/** How identifiers are compared: case and surrounding or repeated spaces do not matter. */
export const key = (s: string | null | undefined): string => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const base = (row: ImportRow): MatchedRow => ({
  ...row, status: 'matched', message: '', numericValue: null, sampleId: null, sampleTestId: null, resultId: null,
  instrumentId: null, matchedTest: null, matchedParameter: null, expectedUnit: null,
});

/**
 * One status per row. Only `matched` rows are ever written. The order of the
 * checks is the order an analyst would fix them in: is the row complete, does
 * the sample exist, does it have this test, can the result be written, is the
 * value usable.
 */
export const matchRows = (rows: ImportRow[], ctx: MatchContext): MatchedRow[] => {
  const samples = new Map<string, SampleRef>();
  // The sample number wins over an AR number or barcode that happens to read the same.
  for (const s of ctx.samples) { if (s.barcode) samples.set(key(s.barcode), s); }
  for (const s of ctx.samples) { if (s.arNumber) samples.set(key(s.arNumber), s); }
  for (const s of ctx.samples) samples.set(key(s.sampleNumber), s);
  const testsBySample = new Map<string, TestRef[]>();
  for (const t of ctx.tests) testsBySample.set(t.sampleId, [...(testsBySample.get(t.sampleId) ?? []), t]);
  const instruments = new Map(ctx.instruments.map((e) => [key(e.code), e]));

  const out = rows.map((row): MatchedRow => {
    const r = base(row);
    const fail = (status: RowStatus, message: string): MatchedRow => ({ ...r, status, message });

    if (!row.sampleNumber) return fail('incomplete', 'No sample number on this row.');
    if (!row.test && !row.parameter) return fail('incomplete', 'No test or parameter on this row.');
    if (!row.rawValue) return fail('incomplete', 'No result value on this row.');

    const sample = samples.get(key(row.sampleNumber));
    if (!sample) return fail('sample_not_found', `No sample "${row.sampleNumber}".`);
    r.sampleId = sample.id;

    const all = testsBySample.get(sample.id) ?? [];
    const live = all.filter((t) => t.status !== 'CANCELLED');
    type Hit = { test: TestRef; result: ResultRef };
    const pairs = (tests: TestRef[]): Hit[] => tests.flatMap((t) => t.results.map((result) => ({ test: t, result })));
    const byParameter = (hits: Hit[], name: string) => hits.filter((h) => key(h.result.analyteName) === key(name));

    let hits: Hit[];
    if (row.test && row.parameter) {
      const tests = live.filter((t) => key(t.testName) === key(row.test));
      if (!tests.length) {
        const cancelled = all.some((t) => t.status === 'CANCELLED' && key(t.testName) === key(row.test));
        return fail('test_not_found', cancelled ? `Test "${row.test}" on this sample was cancelled.` : `Sample ${sample.sampleNumber} has no test "${row.test}".`);
      }
      hits = byParameter(pairs(tests), row.parameter);
      if (!hits.length) return fail('test_not_found', `Test "${row.test}" has no parameter "${row.parameter}".`);
    } else {
      // One column for "test or parameter": a test name first, then a parameter name on any test of the sample.
      const name = row.test || row.parameter;
      const tests = row.test ? live.filter((t) => key(t.testName) === key(name)) : [];
      hits = tests.length ? pairs(tests) : byParameter(pairs(live), name);
      if (!hits.length) {
        return fail('test_not_found', all.length ? `Sample ${sample.sampleNumber} has no test or parameter "${name}".` : `Sample ${sample.sampleNumber} has no tests assigned.`);
      }
    }
    if (hits.length > 1) {
      const where = [...new Set(hits.map((h) => `${h.test.testName} / ${h.result.analyteName}`))].slice(0, 4).join('; ');
      return fail('ambiguous', `More than one result fits (${where}). Map both the test and the parameter column, or enter this one by hand.`);
    }
    const { test, result } = hits[0]!;
    r.sampleTestId = test.id;
    r.resultId = result.id;
    r.matchedTest = test.testName;
    r.matchedParameter = result.analyteName;
    r.expectedUnit = result.unit;

    if (test.reviewStatus === 'APPROVED') return fail('locked', 'This test has been reviewed and approved; it is locked.');
    if (result.hasValue) return fail('already_has_result', 'A result is already recorded. An import never overwrites it; change it by hand with a reason if it is wrong.');

    const n = parseNumber(row.rawValue, ctx.decimal ?? '.');
    if (n == null) return fail('value_not_numeric', `"${row.rawValue}" is not a number${(ctx.decimal ?? '.') === '.' && row.rawValue.includes(',') ? ' (if the file uses a decimal comma, choose that option)' : ''}.`);
    r.numericValue = n;

    if (!unitsAgree(row.unit, result.unit)) return fail('unit_mismatch', `The file gives "${row.unit}" but the result is recorded in "${result.unit}".`);

    if (row.instrument) {
      const inst = instruments.get(key(row.instrument));
      if (!inst) return fail('instrument_not_found', `No instrument with code "${row.instrument}" in the equipment register.`);
      r.instrumentId = inst.id;
    }
    return r;
  });

  // Two rows for one result (replicates, re-injections): a person decides which one counts.
  const perResult = new Map<string, number>();
  for (const r of out) if (r.status === 'matched' && r.resultId) perResult.set(r.resultId, (perResult.get(r.resultId) ?? 0) + 1);
  return out.map((r) =>
    r.status === 'matched' && r.resultId && (perResult.get(r.resultId) ?? 0) > 1
      ? { ...r, status: 'duplicate_in_file' as const, message: 'The file has more than one row for this result. None of them is imported.' }
      : r,
  );
};

export const countByStatus = (rows: Array<{ status: RowStatus }>): Record<RowStatus, number> => {
  const counts = Object.fromEntries(ROW_STATUSES.map((s) => [s, 0])) as Record<RowStatus, number>;
  for (const r of rows) counts[r.status] += 1;
  return counts;
};

/** Rows that go to the result-entry service together: one call per test and instrument. */
export const groupForEntry = (rows: MatchedRow[]): Array<{ sampleTestId: string; instrumentId: string | null; rows: MatchedRow[] }> => {
  const groups = new Map<string, { sampleTestId: string; instrumentId: string | null; rows: MatchedRow[] }>();
  for (const r of rows) {
    if (r.status !== 'matched' || !r.sampleTestId || !r.resultId || r.numericValue == null) continue;
    const k = `${r.sampleTestId}|${r.instrumentId ?? ''}`;
    const g = groups.get(k) ?? { sampleTestId: r.sampleTestId, instrumentId: r.instrumentId, rows: [] };
    g.rows.push(r);
    groups.set(k, g);
  }
  return [...groups.values()];
};
