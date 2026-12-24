/**
 * LIMS 3.0 — calculation engine for analytical results.
 *
 * The analyst enters raw data (peak areas, weights, volumes); the server works
 * out the result with the approved formula version, keeps every input and the
 * intermediate values, and rounds once, at the end, to the decimals of the
 * specification limit. A calculated result can never be typed in by hand.
 *
 * Re-implemented from the Quantum Kairoz LIMS engine. Pure functions, no I/O.
 */
export type CalcKind = 'assay' | 'related_substances' | 'dissolution' | 'water_kf' | 'loss_on_drying' | 'content_uniformity';
export type CalcInput = Record<string, number | string | number[] | Record<string, number | string>[]>;
export interface SpecLimits { decimals?: number | null; criterion?: string | null; lower?: number | null; upper?: number | null }
export interface FormulaVersion { id: string; code: string; name: string; version: number; kind: CalcKind; constants: Record<string, number> }
export interface CalcRecord {
  formulaId: string; code: string; name: string; version: number; kind: CalcKind; constants: Record<string, number>;
  inputs: CalcInput; steps: { label: string; value: string }[];
  unrounded: number; rounded: number; decimals: number;
  /** Outcome of an acceptance rule beyond the limit itself (dissolution stages, content uniformity). */
  complies?: boolean; stage?: string;
}

// ── Rounding ────────────────────────────────────────────────────────────────
/** Shown next to every calculated result. */
export const ROUNDING_RULE = 'Intermediate values are not rounded. The final value is rounded half up to the decimals of the specification limit and then compared with the limit (USP General Notices 7.20).';
/** Round half up (away from zero for negatives). The tiny tolerance corrects values such as 1.005 that a computer stores as 1.00499…. */
export function roundHalfUp(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const f = 10 ** decimals;
  const scaled = Math.abs(value) * f;
  return (Math.sign(value) * Math.floor(scaled + 0.5 + Math.max(1e-9, scaled * 1e-13))) / f;
}
/** Decimals a result is reported to: those of the specification test, else the most decimals used in its limits. */
export function reportingDecimals(st: SpecLimits): number {
  if (st.decimals != null) return st.decimals;
  const limits = [st.lower, st.upper].filter((x): x is number => x != null);
  // "NLT 95.0 %" is stored as the number 95, so the decimals are read from the text of the criterion
  const inText = ((st.criterion ?? '').match(/\d+(?:\.\d+)?/g) ?? []).filter((x) => limits.includes(Number(x)));
  return Math.min(6, Math.max(0, ...[...inText, ...limits.map(String)].map((x) => (x.split('.')[1] ?? '').length)));
}

// ── Inputs ──────────────────────────────────────────────────────────────────
export interface CalcColumn { key: string; label: string; unit?: string; type?: 'number' | 'text'; min?: number; above?: number; max?: number; optional?: boolean; initial?: number }
export interface CalcField extends CalcColumn {
  /** One number, a list of numbers, a table of rows, or a choice. */
  kind: 'number' | 'list' | 'rows' | 'choice';
  hint?: string;
  /** Allowed number of values / rows. */
  counts?: number[]; minCount?: number; maxCount?: number;
  columns?: CalcColumn[];
  choices?: { value: string; label: string }[];
  /** Value taken from the specification limit (the analyst cannot set it freely). */
  fromSpec?: 'lower';
}
export interface CalcKindDef {
  kind: CalcKind; code: string; name: string; reference: string; equation: string; legend: string;
  fields: CalcField[];
  /** Constants that belong to the approved formula version. */
  constants: { key: string; label: string; value: number; unit?: string; min: number; max: number }[];
}
const STD_FIELDS: CalcField[] = [
  { key: 'stdAreas', label: 'Standard peak areas', kind: 'list', above: 0, minCount: 1, maxCount: 10, hint: 'One value per injection' },
  { key: 'stdWeight', label: 'Standard weight', unit: 'mg', kind: 'number', above: 0, max: 100000 },
  { key: 'stdVolume', label: 'Standard: volume of the first flask', unit: 'mL', kind: 'number', above: 0, max: 100000 },
  { key: 'stdAliquot', label: 'Standard: volume taken for a second dilution', unit: 'mL', kind: 'number', above: 0, max: 100000, optional: true, hint: 'Leave empty if there is no second dilution' },
  { key: 'stdVolume2', label: 'Standard: volume of the second flask', unit: 'mL', kind: 'number', above: 0, max: 100000, optional: true },
  { key: 'potency', label: 'Standard potency', unit: '%', kind: 'number', above: 0, max: 110, hint: 'From the standard bound to this test' },
];
export const CALC_KINDS: Record<CalcKind, CalcKindDef> = {
  assay: {
    kind: 'assay', code: 'CALC-ASSAY', name: 'Assay by external standard', reference: 'USP <621>',
    equation: 'Assay (%) = (Au / As) × (Ws / Ds) × (Du / Wu) × (P / 100) × (C / L) × 100 × 100 / (100 − M)',
    legend: 'Au, As = mean peak area of sample and standard; Ws, Wu = weights (mg); Ds, Du = total dilution (mL) = first flask × second flask / volume taken; P = standard potency (%); C = average content weight per unit (mg) and L = label claim (mg), both left out for % w/w; M = water or loss on drying (%), 0 for the as-is basis',
    constants: [],
    fields: [...STD_FIELDS,
      { key: 'sampleAreas', label: 'Sample peak areas', kind: 'list', above: 0, minCount: 1, maxCount: 10, hint: 'One value per injection' },
      { key: 'sampleWeight', label: 'Sample weight', unit: 'mg', kind: 'number', above: 0, max: 1000000 },
      { key: 'sampleVolume', label: 'Sample: volume of the first flask', unit: 'mL', kind: 'number', above: 0, max: 100000 },
      { key: 'sampleAliquot', label: 'Sample: volume taken for a second dilution', unit: 'mL', kind: 'number', above: 0, max: 100000, optional: true, hint: 'Leave empty if there is no second dilution' },
      { key: 'sampleVolume2', label: 'Sample: volume of the second flask', unit: 'mL', kind: 'number', above: 0, max: 100000, optional: true },
      { key: 'avgContent', label: 'Average content weight per unit', unit: 'mg', kind: 'number', above: 0, max: 1000000, optional: true, hint: 'With the label claim: result in % of label claim. Leave both empty for % w/w' },
      { key: 'labelClaim', label: 'Label claim per unit', unit: 'mg', kind: 'number', above: 0, max: 1000000, optional: true },
      { key: 'moisture', label: 'Water or loss on drying', unit: '%', kind: 'number', min: 0, max: 99, optional: true, hint: 'Only for an anhydrous or dried basis' },
    ],
  },
  related_substances: {
    kind: 'related_substances', code: 'CALC-RS', name: 'Related substances', reference: 'USP <621>; ICH Q3B(R2)',
    equation: 'Impurity (%) = (Ai / As) × (Cs / Ct) × (P / 100) × (1 / RRF) × 100;  Total = sum of impurities at or above the reporting threshold',
    legend: 'Ai = impurity peak area; As = mean area of the diluted standard; Cs, Ct = concentration of standard and sample solution (mg/mL); P = standard potency (%); RRF = relative response factor',
    constants: [{ key: 'threshold', label: 'Reporting threshold', value: 0.05, unit: '%', min: 0, max: 1 }],
    fields: [
      { key: 'report', label: 'Value to report', kind: 'choice', choices: [{ value: 'single', label: 'Largest single impurity' }, { value: 'total', label: 'Total impurities' }] },
      { key: 'stdAreas', label: 'Standard peak areas', kind: 'list', above: 0, minCount: 1, maxCount: 10, hint: 'Diluted standard, one value per injection' },
      { key: 'stdConc', label: 'Standard concentration', unit: 'mg/mL', kind: 'number', above: 0, max: 1000 },
      { key: 'potency', label: 'Standard potency', unit: '%', kind: 'number', above: 0, max: 110, hint: 'From the standard bound to this test' },
      { key: 'testConc', label: 'Sample concentration', unit: 'mg/mL', kind: 'number', above: 0, max: 1000 },
      { key: 'impurities', label: 'Impurity peaks', kind: 'rows', minCount: 1, maxCount: 60, columns: [{ key: 'name', label: 'Impurity', type: 'text' }, { key: 'area', label: 'Peak area', min: 0 }, { key: 'rrf', label: 'RRF', above: 0, max: 100, initial: 1 }] },
    ],
  },
  dissolution: {
    kind: 'dissolution', code: 'CALC-DISS', name: 'Dissolution (Q)', reference: 'USP <711>, acceptance table 1',
    equation: 'Dissolved (%) = (Au / As) × (Ws / Ds) × (P / 100) × V × F / L × 100 for each unit; reported value = mean of all units',
    legend: 'Au = peak area of the unit; As = mean standard area; Ws = standard weight (mg); Ds = standard dilution (mL); P = potency (%); V = medium volume (mL); F = dilution factor of the sample; L = label claim (mg). Stage 1 (6 units): each ≥ Q + 5. Stage 2 (12): mean ≥ Q, none below Q − 15. Stage 3 (24): mean ≥ Q, at most 2 below Q − 15, none below Q − 25',
    constants: [],
    fields: [
      { key: 'q', label: 'Q', unit: '%', kind: 'number', above: 0, max: 100, fromSpec: 'lower', hint: 'The limit in the specification' }, ...STD_FIELDS,
      { key: 'medium', label: 'Medium volume', unit: 'mL', kind: 'number', above: 0, max: 5000 },
      { key: 'factor', label: 'Dilution factor of the sample', kind: 'number', above: 0, max: 100000, initial: 1, hint: '1 if injected undiluted' },
      { key: 'labelClaim', label: 'Label claim per unit', unit: 'mg', kind: 'number', above: 0, max: 1000000 },
      { key: 'unitAreas', label: 'Peak area of each unit', kind: 'list', min: 0, counts: [6, 12, 24], hint: '6 units (stage 1), 12 (stage 2) or 24 (stage 3), including the earlier stages' },
    ],
  },
  water_kf: {
    kind: 'water_kf', code: 'CALC-KF', name: 'Water by Karl Fischer', reference: 'USP <921> Method I',
    equation: 'Water (%) = (V − B) × F × 100 / W, mean of the determinations',
    legend: 'V = reagent used (mL); B = blank (mL); F = water equivalence factor (mg/mL); W = sample weight (mg)',
    constants: [],
    fields: [
      { key: 'factor', label: 'Water equivalence factor', unit: 'mg/mL', kind: 'number', above: 0, max: 50 },
      { key: 'blank', label: 'Blank', unit: 'mL', kind: 'number', min: 0, max: 50, initial: 0 },
      { key: 'titrations', label: 'Determinations', kind: 'rows', minCount: 1, maxCount: 10, columns: [{ key: 'volume', label: 'Reagent used', unit: 'mL', above: 0, max: 500 }, { key: 'weight', label: 'Sample weight', unit: 'mg', above: 0, max: 100000 }] },
    ],
  },
  loss_on_drying: {
    kind: 'loss_on_drying', code: 'CALC-LOD', name: 'Loss on drying', reference: 'USP <731>',
    equation: 'Loss (%) = (W2 − W3) × 100 / (W2 − W1), mean of the determinations',
    legend: 'W1 = empty bottle; W2 = bottle with sample before drying; W3 = bottle with sample after drying (g)',
    constants: [],
    fields: [{ key: 'weighings', label: 'Determinations', kind: 'rows', minCount: 1, maxCount: 10, columns: [
      { key: 'w1', label: 'W1 empty', unit: 'g', above: 0, max: 10000 }, { key: 'w2', label: 'W2 before drying', unit: 'g', above: 0, max: 10000 }, { key: 'w3', label: 'W3 after drying', unit: 'g', above: 0, max: 10000 }] }],
  },
  content_uniformity: {
    kind: 'content_uniformity', code: 'CALC-CU', name: 'Content uniformity (acceptance value)', reference: 'USP <905>',
    equation: 'AV = |M − X| + k × s',
    legend: 'X = mean content (%); s = standard deviation; k = 2.4 for 10 units, 2.0 for 30 units; M = X when X is between 98.5 and 101.5 (or the target T if T is above 101.5), otherwise the nearer of these two values. 10 units: AV ≤ L1. 30 units: AV ≤ L1 and no unit outside (1 ± L2/100) × M',
    constants: [{ key: 'l1', label: 'L1', value: 15, min: 1, max: 25 }, { key: 'l2', label: 'L2', value: 25, min: 1, max: 50 }],
    fields: [
      { key: 'target', label: 'Target content (T)', unit: '%', kind: 'number', min: 90, max: 115, initial: 100 },
      { key: 'contents', label: 'Content of each unit', unit: '%', kind: 'list', min: 0, max: 500, counts: [10, 30], hint: '10 units, or 30 including the first 10' },
    ],
  },
};
export const CALC_KIND_LIST = Object.values(CALC_KINDS);

// ── Calculation ─────────────────────────────────────────────────────────────
export interface CalcResult {
  value: number;
  /** The values worked out on the way, shown to the reviewer. */
  steps: { label: string; value: string }[];
  /** Acceptance rule that goes beyond comparing the value with the limit (dissolution stages, content uniformity). */
  complies?: boolean;
  stage?: string;
  /** More units must be tested before there is a result. */
  nextStage?: string;
}
export class CalcError extends Error {}
const stop = (m: string): never => { throw new CalcError(m); };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)); };
const show = (n: number) => String(Number(n.toPrecision(8)));

function checkNumber(where: string, c: CalcColumn, v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) stop(`${where} must be a number.`);
  const n = v as number;
  if (c.above != null && !(n > c.above)) stop(`${where} must be above ${c.above}.`);
  if (c.min != null && n < c.min) stop(`${where} must be ${c.min} or more.`);
  if (c.max != null && n > c.max) stop(`${where} must not be above ${c.max}.`);
  return n;
}
/** Checks every input and returns only the known ones (anything else that was sent is dropped). */
export function cleanInputs(kind: CalcKind, raw: unknown): CalcInput {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: CalcInput = {};
  const empty = (v: unknown) => v == null || v === '';
  for (const f of CALC_KINDS[kind].fields) {
    const v = src[f.key];
    if (f.kind === 'number') {
      if (empty(v)) { if (!f.optional) stop(`${f.label} is required.`); continue; }
      out[f.key] = checkNumber(f.label, f, v);
    } else if (f.kind === 'choice') {
      if (!f.choices!.some((c) => c.value === v)) stop(`Select: ${f.label.toLowerCase()}.`);
      out[f.key] = v as string;
    } else {
      const list = Array.isArray(v) ? v : [];
      if (f.counts && !f.counts.includes(list.length)) stop(`${f.label}: enter ${f.counts.join(', ').replace(/, (\d+)$/, ' or $1')} values (${list.length} entered).`);
      if (list.length < (f.minCount ?? 0)) stop(`${f.label}: at least ${f.minCount} required.`);
      if (list.length > (f.maxCount ?? 100)) stop(`${f.label}: at most ${f.maxCount ?? 100} allowed.`);
      out[f.key] = f.kind === 'list' ? list.map((x, i) => checkNumber(`${f.label}, value ${i + 1},`, f, x))
        : list.map((row, i) => Object.fromEntries(f.columns!.map((c) => {
          const x = (row as Record<string, unknown> | null)?.[c.key];
          if (c.type === 'text') { if (typeof x !== 'string' || !x.trim()) stop(`${f.label}, row ${i + 1}: ${c.label.toLowerCase()} is required.`); return [c.key, String(x).trim().slice(0, 80).replace(/[\uD800-\uDBFF]$/, '')]; }
          return [c.key, checkNumber(`${f.label}, row ${i + 1}: ${c.label}`, c, x)];
        })));
    }
  }
  return out;
}
/** Total dilution volume: first flask, or first flask × second flask / volume taken. */
function dilution(i: CalcInput, p: 'std' | 'sample', name: string): number {
  const v = i[`${p}Volume`] as number, a = i[`${p}Aliquot`] as number | undefined, v2 = i[`${p}Volume2`] as number | undefined;
  if ((a == null) !== (v2 == null)) stop(`${name} second dilution: enter both the volume taken and the volume of the second flask.`);
  if (a == null) return v;
  if (a > v || a > v2!) stop(`${name} second dilution: the volume taken cannot be larger than the flasks.`);
  return (v * v2!) / a;
}
const areaSteps = (xs: number[], name: string) => [{ label: `Mean ${name} area`, value: show(mean(xs)) }, ...(xs.length > 1 ? [{ label: `${name[0].toUpperCase()}${name.slice(1)} area %RSD`, value: show((sd(xs) / mean(xs)) * 100) }] : [])];

/** Calculates from inputs already checked by cleanInputs. `constants` come from the formula version. */
export function calculate(kind: CalcKind, i: CalcInput, constants: Record<string, number> = {}): CalcResult {
  const k = (key: string) => constants[key] ?? CALC_KINDS[kind].constants.find((c) => c.key === key)!.value;
  const n = (key: string) => i[key] as number;
  const list = (key: string) => i[key] as number[];
  const rows = (key: string) => i[key] as Record<string, number | string>[];
  switch (kind) {
    case 'assay': {
      const ds = dilution(i, 'std', 'Standard'), du = dilution(i, 'sample', 'Sample');
      if ((i.avgContent == null) !== (i.labelClaim == null)) stop('Enter both the average content weight and the label claim, or leave both empty.');
      const perUnit = i.avgContent == null ? 1 : n('avgContent') / n('labelClaim');
      const asIs = (mean(list('sampleAreas')) / mean(list('stdAreas'))) * (n('stdWeight') / ds) * (du / n('sampleWeight')) * (n('potency') / 100) * perUnit * 100;
      const value = asIs * (100 / (100 - ((i.moisture as number | undefined) ?? 0)));
      return { value, steps: [...areaSteps(list('stdAreas'), 'standard'), ...areaSteps(list('sampleAreas'), 'sample'),
        { label: 'Standard concentration (mg/mL)', value: show(n('stdWeight') / ds) }, { label: 'Sample concentration (mg/mL)', value: show(n('sampleWeight') / du) },
        ...(i.moisture ? [{ label: 'As-is result (%)', value: show(asIs) }] : []), { label: 'Basis', value: `${i.avgContent == null ? '% w/w' : '% of label claim'}${i.moisture ? ', anhydrous / dried' : ', as is'}` }] };
    }
    case 'related_substances': {
      const seen = new Set<string>();
      const each = rows('impurities').map((r) => {
        const name = String(r.name);
        if (seen.has(name.toLowerCase())) stop(`Impurity "${name}" is entered twice.`);
        seen.add(name.toLowerCase());
        return { name, pct: (Number(r.area) / mean(list('stdAreas'))) * (n('stdConc') / n('testConc')) * (n('potency') / 100) * (1 / Number(r.rrf)) * 100 };
      });
      const counted = each.filter((x) => x.pct >= k('threshold') - 1e-12);
      const total = counted.reduce((a, x) => a + x.pct, 0);
      const top = each.reduce((a, x) => (x.pct > a.pct ? x : a));
      return { value: i.report === 'total' ? total : top.pct, steps: [...each.map((x) => ({ label: `${x.name} (%)`, value: `${show(x.pct)}${counted.includes(x) ? '' : ` (below ${k('threshold')} %, not counted in the total)`}` })),
        { label: 'Largest single impurity (%)', value: `${show(top.pct)} (${top.name})` }, { label: 'Total impurities (%)', value: show(total) }] };
    }
    case 'dissolution': {
      const ds = dilution(i, 'std', 'Standard');
      const units = list('unitAreas').map((a) => (a / mean(list('stdAreas'))) * (n('stdWeight') / ds) * (n('potency') / 100) * n('medium') * n('factor') / n('labelClaim') * 100);
      const q = n('q'), m = mean(units), low = Math.min(...units), stage = units.length === 6 ? 1 : units.length === 12 ? 2 : 3;
      const r = (x: number) => roundHalfUp(x, 0); // USP <711> limits are whole percentages
      const ok = stage === 1 ? units.every((x) => r(x) >= q + 5) : stage === 2 ? r(m) >= q && units.every((x) => r(x) >= q - 15)
        : r(m) >= q && units.filter((x) => r(x) < q - 15).length <= 2 && units.every((x) => r(x) >= q - 25);
      return { value: m, complies: ok, stage: `Stage ${stage} (${units.length} units)`,
        nextStage: !ok && stage < 3 ? `Stage ${stage} is not met. Test ${stage === 1 ? '6' : '12'} more units and enter all ${stage === 1 ? '12' : '24'}.` : undefined,
        steps: [...areaSteps(list('stdAreas'), 'standard'), ...units.map((x, j) => ({ label: `Unit ${j + 1} (%)`, value: show(x) })), { label: 'Mean (%)', value: show(m) }, { label: 'Lowest unit (%)', value: show(low) }] };
    }
    case 'water_kf': {
      const each = rows('titrations').map((r, j) => {
        const v = Number(r.volume) - n('blank');
        if (v < 0) stop(`Determinations, row ${j + 1}: the reagent used is less than the blank.`);
        return (v * n('factor') * 100) / Number(r.weight);
      });
      if (each.some((x) => x > 100)) stop('The result is above 100 %. Check the weights, volumes and factor.');
      return { value: mean(each), steps: each.map((x, j) => ({ label: `Determination ${j + 1} (%)`, value: show(x) })) };
    }
    case 'loss_on_drying': {
      const each = rows('weighings').map((r, j) => {
        const [w1, w2, w3] = [Number(r.w1), Number(r.w2), Number(r.w3)];
        if (!(w2 > w1)) stop(`Determinations, row ${j + 1}: W2 must be more than W1.`);
        if (w3 > w2) stop(`Determinations, row ${j + 1}: W3 cannot be more than W2.`);
        if (w3 < w1) stop(`Determinations, row ${j + 1}: W3 cannot be less than W1.`);
        return ((w2 - w3) * 100) / (w2 - w1);
      });
      return { value: mean(each), steps: each.map((x, j) => ({ label: `Determination ${j + 1} (%)`, value: show(x) })) };
    }
    case 'content_uniformity': {
      const xs = list('contents'), X = mean(xs), s = sd(xs), kf = xs.length === 10 ? 2.4 : 2.0;
      const high = Math.max(101.5, n('target'));
      const M = X < 98.5 ? 98.5 : X > high ? high : X;
      const av = Math.abs(M - X) + kf * s;
      const outside = xs.filter((x) => x < (1 - k('l2') / 100) * M || x > (1 + k('l2') / 100) * M).length;
      const within = roundHalfUp(av, 1) <= k('l1');
      const ok = xs.length === 10 ? within : within && outside === 0;
      return { value: av, complies: ok, stage: `${xs.length} units`,
        nextStage: !ok && xs.length === 10 ? 'The acceptance value is above L1. Test 20 more units and enter all 30.' : undefined,
        steps: [{ label: 'Mean X (%)', value: show(X) }, { label: 'Standard deviation s', value: show(s) }, { label: 'k', value: String(kf) }, { label: 'Reference value M (%)', value: show(M) }, ...(xs.length === 30 ? [{ label: `Units outside the L2 range`, value: String(outside) }] : [])] };
    }
  }
}

/** Everything a submitted calculation stores: formula version, inputs, steps, unrounded and rounded result. */
export function runFormula(f: FormulaVersion, rawInputs: unknown, st: SpecLimits): CalcRecord & { nextStage?: string } {
  const inputs = cleanInputs(f.kind, rawInputs);
  for (const fld of CALC_KINDS[f.kind].fields) if (fld.fromSpec === 'lower' && st.lower != null && inputs[fld.key] !== st.lower) stop(`${fld.label} must be the limit in the specification (${st.lower}).`);
  const r = calculate(f.kind, inputs, f.constants);
  if (!Number.isFinite(r.value)) stop('The result cannot be calculated from these values.');
  const decimals = reportingDecimals(st);
  return { formulaId: f.id, code: f.code, name: f.name, version: f.version, kind: f.kind, constants: { ...f.constants }, inputs, steps: r.steps,
    unrounded: r.value, rounded: roundHalfUp(r.value, decimals), decimals, complies: r.complies, stage: r.stage, nextStage: r.nextStage };
}

/** Constants sent for a formula version: only known keys, each inside its allowed range. */
export function cleanConstants(kind: CalcKind, raw: unknown): Record<string, number> {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const c of CALC_KINDS[kind].constants) {
    const v = src[c.key] ?? c.value;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < c.min || v > c.max) stop(`${c.label} must be between ${c.min} and ${c.max}.`);
    out[c.key] = v as number;
  }
  return out;
}
