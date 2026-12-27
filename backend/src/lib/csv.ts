/**
 * Delimited-text reading for file imports. Pure: no database, no environment.
 *
 *  - `decodeText`  bytes → text. Honours a UTF-8 / UTF-16 byte-order mark and
 *                  falls back to Windows-1252 for files that are not valid
 *                  UTF-8 (older instrument software on Windows).
 *  - `parseCsv`    RFC 4180 fields: quoted fields, doubled quotes, delimiters
 *                  and line breaks inside quotes, CRLF / LF / CR line ends.
 *                  Blank lines are skipped; each record keeps the number of
 *                  the line it started on, so a message can point at the file.
 */

export type Delimiter = ',' | ';' | '\t' | '|';
export const DELIMITERS: Delimiter[] = [',', ';', '\t', '|'];

export interface DecodedText {
  text: string;
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';
}

export const decodeText = (bytes: Uint8Array): DecodedText => {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'windows-1252' };
  }
};

/** Removes a byte-order mark left at the start of already-decoded text (pasted content). */
export const stripBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/** Number of times each candidate delimiter appears outside quotes, per line, over the first lines. */
const delimiterCounts = (text: string, maxLines: number): Record<Delimiter, number[]> => {
  const counts: Record<Delimiter, number[]> = { ',': [], ';': [], '\t': [], '|': [] };
  let line: Record<Delimiter, number> = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let inQuotes = false;
  let chars = 0;
  let lines = 0;
  const flush = () => {
    if (chars > 0) {
      for (const d of DELIMITERS) counts[d].push(line[d]);
      lines += 1;
    }
    line = { ',': 0, ';': 0, '\t': 0, '|': 0 };
    chars = 0;
  };
  for (let i = 0; i < text.length && lines < maxLines; i += 1) {
    const c = text[i]!;
    if (c === '"') { inQuotes = !inQuotes; chars += 1; continue; }
    if (!inQuotes && (c === '\n' || c === '\r')) { flush(); continue; }
    if (!inQuotes && (DELIMITERS as string[]).includes(c)) line[c as Delimiter] += 1;
    if (c.trim() !== '') chars += 1;
  }
  if (lines < maxLines) flush();
  return counts;
};

/**
 * The delimiter a file uses: the candidate that splits every one of the first
 * lines into the same number of columns (the most columns wins), else the most
 * frequent one. A file with a single column reads as comma-separated.
 */
export const detectDelimiter = (text: string): Delimiter => {
  const counts = delimiterCounts(stripBom(text), 10);
  let best: Delimiter = ',';
  let bestScore = 0;
  for (const d of DELIMITERS) {
    const c = counts[d];
    if (!c.length) continue;
    const total = c.reduce((a, b) => a + b, 0);
    if (total === 0) continue;
    const consistent = c.every((n) => n === c[0]);
    // A consistent delimiter always beats an inconsistent one.
    const score = (consistent ? 1_000_000 : 0) + total;
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
};

export interface CsvRecord {
  /** 1-based number of the line in the file on which the record starts. */
  line: number;
  cells: string[];
}

export interface CsvParseResult {
  delimiter: Delimiter;
  records: CsvRecord[];
}

export class CsvError extends Error {
  constructor(message: string, public line: number) {
    super(message);
    this.name = 'CsvError';
  }
}

export const parseCsv = (input: string, delimiter?: Delimiter): CsvParseResult => {
  const text = stripBom(input);
  const delim = delimiter ?? detectDelimiter(text);
  const records: CsvRecord[] = [];

  let cells: string[] = [];
  let field = '';
  let inQuotes = false;
  let quoted = false; // the current field was opened with a quote
  let line = 1; // current line
  let startLine = 1; // line the current record started on
  let quoteLine = 1;

  const endField = () => {
    cells.push(quoted ? field : field.trim());
    field = '';
    quoted = false;
  };
  const endRecord = () => {
    endField();
    // A blank line is one empty, unquoted field.
    if (cells.some((c) => c !== '')) records.push({ line: startLine, cells });
    cells = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const c = text[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else inQuotes = false;
      } else {
        if (c === '\n') line += 1;
        field += c;
      }
      continue;
    }
    if (c === '"' && field.trim() === '' && !quoted) {
      inQuotes = true;
      quoted = true;
      quoteLine = line;
      field = '';
    } else if (c === delim) {
      endField();
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      endRecord();
      line += 1;
      startLine = line;
    } else if (!quoted || c.trim() !== '') {
      // Text after a closing quote is kept; trailing spaces after it are not.
      field += c;
    }
  }
  if (inQuotes) throw new CsvError(`A quoted field that starts on line ${quoteLine} is never closed.`, quoteLine);
  if (field !== '' || quoted || cells.length) endRecord();

  return { delimiter: delim, records };
};
