// Code 128 (ISO/IEC 15417): subset B with automatic switch to subset C for digit runs.
// Pure functions; the React symbol lives in features/lims/CoaDocument.tsx.

// ── Code 128 ────────────────────────────────────────────────────────────────
/** Element widths (bar, space, bar, space, bar, space) for symbol values 0–105, and the stop pattern (106). */
export const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
export const C128 = { CODE_C: 99, CODE_B: 100, START_B: 104, START_C: 105, STOP: 106 } as const;

const isDigit = (c: string) => c >= '0' && c <= '9';
const digitRun = (t: string, i: number) => { let n = 0; while (i + n < t.length && isDigit(t[i + n])) n++; return n; };

/**
 * Symbol values for `text`: start code, data (with subset switches), modulo-103 check symbol, stop.
 * Printable ASCII (32–127) only. Subset C is used for a leading run of ≥4 digits (or an all-digit even string),
 * a trailing run of ≥4 digits, or an inner run of ≥6 digits — the usual length-minimising rules.
 */
export function code128Values(text: string, opts: { allowC?: boolean } = {}): number[] {
  const allowC = opts.allowC !== false;
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c < 32 || c > 127) throw new Error(`Code 128 subset B cannot encode character ${JSON.stringify(ch)}`);
  }
  if (!text) throw new Error('Nothing to encode');
  const data: number[] = [];
  const lead = allowC ? digitRun(text, 0) : 0;
  let set: 'B' | 'C' = lead >= 4 || (lead === text.length && lead >= 2 && lead % 2 === 0) ? 'C' : 'B';
  const startVal = set === 'C' ? C128.START_C : C128.START_B;
  let i = 0;
  while (i < text.length) {
    if (set === 'C') {
      if (digitRun(text, i) >= 2) { data.push(Number(text.slice(i, i + 2))); i += 2; continue; }
      data.push(C128.CODE_B); set = 'B'; continue;
    }
    const run = allowC ? digitRun(text, i) : 0;
    if (run >= 4 && (i + run === text.length || run >= 6)) {
      if (run % 2 === 1) { data.push(text.charCodeAt(i) - 32); i++; }
      data.push(C128.CODE_C); set = 'C'; continue;
    }
    data.push(text.charCodeAt(i) - 32); i++;
  }
  const vals = [startVal, ...data];
  const check = vals.reduce((sum, v, k) => sum + v * (k === 0 ? 1 : k), 0) % 103;
  return [...vals, check, C128.STOP];
}

/** Bar modules (true = dark), without quiet zones. */
export function code128Modules(text: string): boolean[] {
  const out: boolean[] = [];
  for (const v of code128Values(text)) {
    const p = CODE128_PATTERNS[v];
    for (let k = 0; k < p.length; k++) for (let w = 0; w < Number(p[k]); w++) out.push(k % 2 === 0);
  }
  return out;
}

export interface Code128Options {
  /** Narrow bar (X-dimension) in mm. 0.25 mm = 2 dots on a 203 dpi thermal printer. */
  moduleMm?: number;
  /** Bar height in mm (excluding text). */
  heightMm?: number;
  /** Quiet zone each side, in modules (standard minimum is 10). */
  quietModules?: number;
  /** Shrink the X-dimension so the symbol (incl. quiet zones) fits this width. */
  maxWidthMm?: number;
  /** Human-readable interpretation below the bars. */
  showText?: boolean;
  fontMm?: number;
}

/** Geometry for rendering: bar rectangles in module units plus the physical size. */
export function code128Layout(text: string, o: Code128Options = {}) {
  const mods = code128Modules(text);
  const quiet = o.quietModules ?? 10;
  const total = mods.length + quiet * 2;
  let x = o.moduleMm ?? 0.25;
  if (o.maxWidthMm && total * x > o.maxWidthMm) x = o.maxWidthMm / total;
  const bars: { x: number; w: number }[] = [];
  for (let i = 0; i < mods.length; i++) {
    if (!mods[i]) continue;
    let w = 1;
    while (mods[i + w]) w++;
    bars.push({ x: i + quiet, w });
    i += w - 1;
  }
  const heightMm = o.heightMm ?? 12;
  const fontMm = o.fontMm ?? 2.6;
  const textMm = o.showText === false ? 0 : fontMm * 1.35;
  return { bars, modules: total, moduleMm: x, widthMm: total * x, heightMm, textMm, fontMm, totalHeightMm: heightMm + textMm };
}
