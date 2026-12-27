/**
 * Chromatography column register and usage log: the rules
 * (docs/PHARMA-feature-completion-plan.md, item 10).
 *
 * Pure: no database and no clock of its own, so every rule here is covered by
 * unit tests (backend/tests/unit/column-rules.test.ts). column.service.ts reads
 * and writes; this file decides.
 */
import type { TransitionRule } from '../../lib/record-transition';

// ─────────────────────────── Vocabulary ───────────────────────────

export const COLUMN_TYPES = ['HPLC', 'UPLC', 'GC'] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

/** Stationary phase classes. The free-text chemistry of the column (e.g. "C18, end-capped") stays on the column. */
export const PHASES = [
  'C18', 'C8', 'PHENYL', 'CYANO', 'AMINO', 'HILIC', 'SILICA', 'ION_EXCHANGE', 'SEC', 'CHIRAL',
  'GC_NON_POLAR', 'GC_MID_POLAR', 'GC_POLAR', 'OTHER',
] as const;
export type Phase = (typeof PHASES)[number];
export const PHASE_NAMES: Record<Phase, string> = {
  C18: 'C18 (ODS)', C8: 'C8', PHENYL: 'Phenyl', CYANO: 'Cyano', AMINO: 'Amino', HILIC: 'HILIC', SILICA: 'Silica (normal phase)',
  ION_EXCHANGE: 'Ion exchange', SEC: 'Size exclusion (SEC)', CHIRAL: 'Chiral',
  GC_NON_POLAR: 'GC non-polar (e.g. 1 / 5 type)', GC_MID_POLAR: 'GC mid-polar (e.g. 624 / 1701 type)', GC_POLAR: 'GC polar (wax)', OTHER: 'Other',
};

export const LIFECYCLES = ['NEW', 'QUALIFIED', 'IN_USE', 'UNDER_OBSERVATION', 'RETIRED'] as const;
export type Lifecycle = (typeof LIFECYCLES)[number];
export const LIFECYCLE_NAMES: Record<Lifecycle, string> = {
  NEW: 'New', QUALIFIED: 'Qualified', IN_USE: 'In use', UNDER_OBSERVATION: 'Under observation', RETIRED: 'Retired',
};

export const DEDICATION_POLICIES = ['REFUSE', 'ALLOW_WITH_JUSTIFICATION'] as const;
export type DedicationPolicy = (typeof DEDICATION_POLICIES)[number];

export const PERMISSIONS = {
  read: 'lab_column.read',
  create: 'lab_column.create',
  update: 'lab_column.update',
  use: 'lab_column.use',
  override: 'lab_column.override_dedication',
  configure: 'lab_column.configure',
} as const;

// ─────────────────────────── Settings ───────────────────────────

export interface PhaseDefault { maxInjections: number; maxAgeMonths: number }
export interface PerformanceLimits { minPlates: number | null; maxTailing: number | null; maxPressure: number | null; minResolution: number | null }
export interface ColumnConfig {
  /** Life of a new column by stationary phase, used when the column itself states none. */
  phaseDefaults: Record<string, PhaseDefault>;
  /** What happens when a dedicated column is used for something else. */
  dedicationPolicy: DedicationPolicy;
  /** Percentage of life at which the warning starts. */
  warnPct: number;
  /** Number of latest runs a trend is judged over. */
  trendRuns: number;
  /** Change across those runs, in percent, from which a steady drift is flagged. */
  trendChangePct: number;
  /** System suitability limits stated per method (method id → limits). */
  methodLimits: Record<string, Partial<PerformanceLimits>>;
}

/** Starting values. A laboratory sets its own in the column settings; these are not a recommendation for any method. */
export const DEFAULT_CONFIG: ColumnConfig = {
  phaseDefaults: {
    C18: { maxInjections: 3000, maxAgeMonths: 24 },
    C8: { maxInjections: 3000, maxAgeMonths: 24 },
    PHENYL: { maxInjections: 2500, maxAgeMonths: 24 },
    CYANO: { maxInjections: 2000, maxAgeMonths: 18 },
    AMINO: { maxInjections: 1500, maxAgeMonths: 12 },
    HILIC: { maxInjections: 1500, maxAgeMonths: 18 },
    SILICA: { maxInjections: 1500, maxAgeMonths: 18 },
    ION_EXCHANGE: { maxInjections: 1500, maxAgeMonths: 18 },
    SEC: { maxInjections: 1000, maxAgeMonths: 24 },
    CHIRAL: { maxInjections: 1000, maxAgeMonths: 24 },
    GC_NON_POLAR: { maxInjections: 5000, maxAgeMonths: 36 },
    GC_MID_POLAR: { maxInjections: 4000, maxAgeMonths: 36 },
    GC_POLAR: { maxInjections: 3000, maxAgeMonths: 24 },
    OTHER: { maxInjections: 2000, maxAgeMonths: 24 },
  },
  dedicationPolicy: 'REFUSE',
  warnPct: 90,
  trendRuns: 5,
  trendChangePct: 10,
  methodLimits: {},
};

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const posNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** The stored settings laid over the defaults; anything missing or malformed falls back to the default. */
export const mergeConfig = (stored: Partial<Record<keyof ColumnConfig, unknown>> | null | undefined): ColumnConfig => {
  const s = stored ?? {};
  const phaseDefaults = { ...DEFAULT_CONFIG.phaseDefaults };
  if (isRecord(s.phaseDefaults)) {
    for (const [k, v] of Object.entries(s.phaseDefaults)) {
      if (!isRecord(v)) continue;
      const inj = posNum(v.maxInjections);
      const age = posNum(v.maxAgeMonths);
      if (inj && age) phaseDefaults[k] = { maxInjections: Math.round(inj), maxAgeMonths: Math.round(age) };
    }
  }
  const methodLimits: ColumnConfig['methodLimits'] = {};
  if (isRecord(s.methodLimits)) {
    for (const [k, v] of Object.entries(s.methodLimits)) {
      if (!isRecord(v)) continue;
      methodLimits[k] = { minPlates: posNum(v.minPlates), maxTailing: posNum(v.maxTailing), maxPressure: posNum(v.maxPressure), minResolution: posNum(v.minResolution) };
    }
  }
  const pct = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : d);
  return {
    phaseDefaults,
    dedicationPolicy: s.dedicationPolicy === 'ALLOW_WITH_JUSTIFICATION' ? 'ALLOW_WITH_JUSTIFICATION' : 'REFUSE',
    warnPct: pct(s.warnPct, DEFAULT_CONFIG.warnPct, 50, 99),
    trendRuns: Math.round(pct(s.trendRuns, DEFAULT_CONFIG.trendRuns, 3, 20)),
    trendChangePct: pct(s.trendChangePct, DEFAULT_CONFIG.trendChangePct, 1, 90),
    methodLimits,
  };
};

/** Life limits for a stationary phase (falls back to "Other"). */
export const defaultsForPhase = (cfg: ColumnConfig, phase: string | null | undefined): PhaseDefault =>
  (phase && cfg.phaseDefaults[phase]) || cfg.phaseDefaults.OTHER || DEFAULT_CONFIG.phaseDefaults.OTHER;

/** The column's own limits, each one falling back to the limit stated for the method. */
export const resolveLimits = (own: Partial<PerformanceLimits> | null | undefined, method: Partial<PerformanceLimits> | null | undefined): PerformanceLimits => ({
  minPlates: own?.minPlates ?? method?.minPlates ?? null,
  maxTailing: own?.maxTailing ?? method?.maxTailing ?? null,
  maxPressure: own?.maxPressure ?? method?.maxPressure ?? null,
  minResolution: own?.minResolution ?? method?.minResolution ?? null,
});

// ─────────────────────────── Status ───────────────────────────

/**
 * The register keeps its original status column ("AVAILABLE | IN_USE |
 * QUARANTINED | RETIRED") in step, so the older screens, the lab overview and
 * the LIMS board keep reading something true.
 */
export const toBaseStatus = (l: Lifecycle): 'AVAILABLE' | 'QUARANTINED' | 'RETIRED' =>
  l === 'RETIRED' ? 'RETIRED' : l === 'NEW' || l === 'UNDER_OBSERVATION' ? 'QUARANTINED' : 'AVAILABLE';

/**
 * The status a column really has, from its original status and (when it has
 * one) the status on its extended record. A column registered before this
 * feature has no extended record; a column changed through the older signed
 * step ("Make available", "Quarantine", "Retire") is honoured.
 */
export const effectiveLifecycle = (baseStatus: string, profile: string | null | undefined): Lifecycle => {
  if (baseStatus === 'RETIRED' || profile === 'RETIRED') return 'RETIRED';
  if (!profile) return baseStatus === 'QUARANTINED' ? 'UNDER_OBSERVATION' : baseStatus === 'IN_USE' ? 'IN_USE' : 'QUALIFIED';
  if (baseStatus === 'QUARANTINED') return profile === 'NEW' ? 'NEW' : 'UNDER_OBSERVATION';
  if (profile === 'NEW' || profile === 'UNDER_OBSERVATION') return 'QUALIFIED';
  return (LIFECYCLES as readonly string[]).includes(profile) ? (profile as Lifecycle) : 'QUALIFIED';
};

/** What a move is judged on. */
export interface ColumnFacts { endOfLifeExceeded: boolean; endOfLifeReasons: string[] }

export const TRANSITIONS: readonly TransitionRule<Lifecycle, ColumnFacts>[] = [
  { from: ['NEW'], to: 'QUALIFIED', label: 'Qualify column', permission: PERMISSIONS.update, signed: true, reasonRequired: true, meaning: 'Qualified for use' },
  { from: ['QUALIFIED'], to: 'IN_USE', label: 'Put into use', permission: PERMISSIONS.use, signed: false, reasonRequired: false },
  { from: ['QUALIFIED', 'IN_USE'], to: 'UNDER_OBSERVATION', label: 'Place under observation', permission: PERMISSIONS.update, signed: true, reasonRequired: true, meaning: 'Placed under observation' },
  {
    from: ['UNDER_OBSERVATION'], to: 'IN_USE', label: 'Return to use', permission: PERMISSIONS.update, signed: true, reasonRequired: true, meaning: 'Returned to use',
    missing: (f) => (f.endOfLifeExceeded ? [`the column is past its end of life (${f.endOfLifeReasons.join('; ')}): raise its limit with a justification, or retire it`] : []),
  },
  { from: ['NEW', 'QUALIFIED', 'IN_USE', 'UNDER_OBSERVATION'], to: 'RETIRED', label: 'Retire column', permission: PERMISSIONS.update, signed: true, reasonRequired: true, meaning: 'Retired' },
];

// ─────────────────────────── Usage log ───────────────────────────

/** The part of a usage entry the rules read. */
export interface UsageEntry {
  id: string;
  /** The entry this one replaces (a correction), if any. */
  correctsId?: string | null;
  usedAt: Date;
  injections: number;
  pressureStart?: number | null;
  pressureEnd?: number | null;
  plates?: number | null;
  tailing?: number | null;
  resolution?: number | null;
}

/**
 * The entries that stand. The log is insert-only: a correction is a new entry
 * that names the one it replaces, and the replaced entry stops counting. A
 * correction can itself be corrected. Returned oldest first.
 */
export const effectiveEntries = <T extends UsageEntry>(entries: readonly T[]): T[] => {
  const replaced = new Set(entries.map((e) => e.correctsId).filter((x): x is string => !!x));
  return entries.filter((e) => !replaced.has(e.id)).sort((a, b) => a.usedAt.getTime() - b.usedAt.getTime());
};

/** Injections on the column: what it had when the log began, plus every entry that stands. */
export const cumulativeInjections = (entries: readonly UsageEntry[], opening = 0): number =>
  effectiveEntries(entries).reduce((sum, e) => sum + Math.max(0, e.injections), Math.max(0, opening));

// ─────────────────────────── End of life ───────────────────────────

const DAYS_PER_MONTH = 30.4375;
const DAY = 86_400_000;
const round1 = (n: number) => Math.round(n * 10) / 10;

export interface LifeInput {
  injections: number;
  maxInjections: number | null;
  /** The date the age is counted from (received date; registration date when none was recorded). */
  ageFrom: Date | null;
  maxAgeMonths: number | null;
}
export interface LifeStatus {
  injectionPct: number | null;
  agePct: number | null;
  ageMonths: number | null;
  /** The larger of the two percentages: how far through its life the column is. */
  lifePct: number;
  exceeded: boolean;
  /** At or above the warning percentage, but not yet past the end. */
  warning: boolean;
  reasons: string[];
}

/** Where a column is in its life, by injections and by age. Either limit ends it. */
export const endOfLife = (c: LifeInput, now: Date, warnPct = DEFAULT_CONFIG.warnPct): LifeStatus => {
  const injectionPct = c.maxInjections && c.maxInjections > 0 ? round1((c.injections / c.maxInjections) * 100) : null;
  const ageMonths = c.ageFrom ? round1(Math.max(0, now.getTime() - c.ageFrom.getTime()) / DAY / DAYS_PER_MONTH) : null;
  const agePct = ageMonths !== null && c.maxAgeMonths && c.maxAgeMonths > 0 ? round1((ageMonths / c.maxAgeMonths) * 100) : null;
  const reasons: string[] = [];
  const injOver = !!c.maxInjections && c.injections >= c.maxInjections;
  const ageOver = agePct !== null && agePct >= 100;
  if (injOver) reasons.push(`${c.injections} of ${c.maxInjections} injections used`);
  if (ageOver) reasons.push(`${ageMonths} months old against a limit of ${c.maxAgeMonths}`);
  const exceeded = injOver || ageOver;
  const lifePct = Math.max(injectionPct ?? 0, agePct ?? 0);
  const warning = !exceeded && lifePct >= warnPct;
  if (warning) {
    if ((injectionPct ?? 0) >= warnPct) reasons.push(`${injectionPct}% of the injection limit used`);
    if ((agePct ?? 0) >= warnPct) reasons.push(`${agePct}% of the age limit reached`);
  }
  return { injectionPct, agePct, ageMonths, lifePct, exceeded, warning, reasons };
};

// ─────────────────────────── Dedication ───────────────────────────

export interface Named { id?: string | null; name?: string | null }
export interface Dedication { product?: Named | null; method?: Named | null; test?: Named | null }
export interface UseContext { product?: Named | null; method?: Named | null; test?: Named | null }

const stated = (n?: Named | null) => !!(n && (n.id || (n.name ?? '').trim()));
const sameName = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const sameThing = (want: Named, got?: Named | null) =>
  !!got && ((!!want.id && !!got.id && want.id === got.id) || ((!want.id || !got.id) && sameName(want.name, got.name)));
const label = (n?: Named | null) => (n?.name ?? '').trim() || 'the one named on the column';

export interface DedicationCheck { dedicated: boolean; matches: boolean; mismatches: string[] }

/**
 * Is this use inside what the column is dedicated to? A column can be
 * dedicated to a product, a method and a test at once; every one that is
 * stated has to match. A use that does not say what it is for does not match.
 */
export const dedicationCheck = (d: Dedication, ctx: UseContext): DedicationCheck => {
  const mismatches: string[] = [];
  const dims: [keyof Dedication, string][] = [['product', 'product'], ['method', 'method'], ['test', 'test']];
  let dedicated = false;
  for (const [key, word] of dims) {
    const want = d[key];
    if (!stated(want)) continue;
    dedicated = true;
    const got = ctx[key];
    if (sameThing(want!, got)) continue;
    mismatches.push(stated(got)
      ? `dedicated to ${word} ${label(want)}; this run is for ${(got?.name ?? '').trim() || `another ${word}`}`
      : `dedicated to ${word} ${label(want)}; this run does not state a ${word}`);
  }
  return { dedicated, matches: mismatches.length === 0, mismatches };
};

export const OVERRIDE_JUSTIFICATION_MIN = 20;
export type DedicationDecision =
  | { ok: true; overridden: boolean }
  | { ok: false; code: 'COLUMN_DEDICATED' | 'OVERRIDE_JUSTIFICATION_REQUIRED' | 'OVERRIDE_NOT_PERMITTED'; message: string };

/**
 * May the use go ahead? Inside the dedication: yes. Outside it: refused,
 * unless the laboratory has chosen to allow it with a recorded justification
 * from a person who holds the override permission.
 */
export const dedicationDecision = (
  check: DedicationCheck,
  policy: DedicationPolicy,
  override: { justification?: string | null; permitted: boolean },
): DedicationDecision => {
  if (check.matches) return { ok: true, overridden: false };
  const why = check.mismatches.join('; ');
  if (policy !== 'ALLOW_WITH_JUSTIFICATION') {
    return { ok: false, code: 'COLUMN_DEDICATED', message: `This column cannot be used here: ${why}.` };
  }
  if (!override.permitted) {
    return { ok: false, code: 'OVERRIDE_NOT_PERMITTED', message: `This column is ${why}. Using it here needs a person with the permission to override a column dedication.` };
  }
  if ((override.justification ?? '').trim().length < OVERRIDE_JUSTIFICATION_MIN) {
    return { ok: false, code: 'OVERRIDE_JUSTIFICATION_REQUIRED', message: `This column is ${why}. Record a justification of at least ${OVERRIDE_JUSTIFICATION_MIN} characters to use it here.` };
  }
  return { ok: true, overridden: true };
};

// ─────────────────────────── Performance ───────────────────────────

export interface RunValues { plates?: number | null; tailing?: number | null; resolution?: number | null; pressureStart?: number | null; pressureEnd?: number | null }

const has = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
/** The pressure a run is judged on: the higher of the start and end readings. */
export const runPressure = (r: RunValues): number | null => {
  const vals = [r.pressureStart, r.pressureEnd].filter(has);
  return vals.length ? Math.max(...vals) : null;
};

/** One run against the limits. An empty list means the run is inside every limit that is stated. */
export const limitBreaches = (limits: PerformanceLimits, run: RunValues, unit = 'bar'): string[] => {
  const out: string[] = [];
  if (has(limits.minPlates) && has(run.plates) && run.plates < limits.minPlates) out.push(`theoretical plates ${run.plates} below the limit of ${limits.minPlates}`);
  if (has(limits.maxTailing) && has(run.tailing) && run.tailing > limits.maxTailing) out.push(`tailing factor ${run.tailing} above the limit of ${limits.maxTailing}`);
  const p = runPressure(run);
  if (has(limits.maxPressure) && p !== null && p > limits.maxPressure) out.push(`backpressure ${p} ${unit} above the limit of ${limits.maxPressure} ${unit}`);
  if (has(limits.minResolution) && has(run.resolution) && run.resolution < limits.minResolution) out.push(`resolution ${run.resolution} below the limit of ${limits.minResolution}`);
  return out;
};

/**
 * A steady drift across the latest `n` values: never once moving the good way,
 * and changed by at least `changePct` percent from the first to the last.
 */
const drifting = (values: number[], n: number, changePct: number, worse: 'down' | 'up'): number | null => {
  if (values.length < n) return null;
  const last = values.slice(-n);
  const first = last[0];
  const end = last[last.length - 1];
  if (!first) return null;
  for (let i = 1; i < last.length; i++) {
    if (worse === 'down' ? last[i] > last[i - 1] : last[i] < last[i - 1]) return null;
  }
  const change = ((end - first) / Math.abs(first)) * 100;
  const moved = worse === 'down' ? -change : change;
  return moved >= changePct ? round1(moved) : null;
};

/** Trends over the latest runs (oldest first): plates and resolution falling, tailing and pressure rising. */
export const trendFlags = (runs: readonly RunValues[], n = DEFAULT_CONFIG.trendRuns, changePct = DEFAULT_CONFIG.trendChangePct): string[] => {
  const series = (pick: (r: RunValues) => number | null | undefined) => runs.map(pick).filter(has);
  const out: string[] = [];
  const plates = drifting(series((r) => r.plates), n, changePct, 'down');
  if (plates !== null) out.push(`theoretical plates down ${plates}% over the last ${n} runs`);
  const tailing = drifting(series((r) => r.tailing), n, changePct, 'up');
  if (tailing !== null) out.push(`tailing factor up ${tailing}% over the last ${n} runs`);
  const pressure = drifting(series(runPressure), n, changePct, 'up');
  if (pressure !== null) out.push(`backpressure up ${pressure}% over the last ${n} runs`);
  const resolution = drifting(series((r) => r.resolution), n, changePct, 'down');
  if (resolution !== null) out.push(`resolution down ${resolution}% over the last ${n} runs`);
  return out;
};

export interface PerformanceStatus { flagged: boolean; breaches: string[]; trends: string[]; reasons: string[] }

/** The performance state of a column: the latest run against the limits, and the trends over the latest runs. */
export const performanceStatus = (
  limits: PerformanceLimits,
  entries: readonly UsageEntry[],
  cfg: Pick<ColumnConfig, 'trendRuns' | 'trendChangePct'> = DEFAULT_CONFIG,
  unit = 'bar',
): PerformanceStatus => {
  const runs = effectiveEntries(entries);
  const latest = runs[runs.length - 1];
  const breaches = latest ? limitBreaches(limits, latest, unit) : [];
  const trends = trendFlags(runs, cfg.trendRuns, cfg.trendChangePct);
  const reasons = [...breaches, ...trends];
  return { flagged: reasons.length > 0, breaches, trends, reasons };
};

// ─────────────────────────── Eligibility ───────────────────────────

export interface EligibilityInput {
  lifecycle: Lifecycle;
  life: LifeStatus;
  dedication: DedicationCheck;
  /** Methods the column is tied to in the register (empty = any method). */
  methodIds: readonly string[];
  performanceReasons: readonly string[];
}
export interface Blocker { code: string; message: string }
export interface Eligibility {
  eligible: boolean;
  blockers: Blocker[];
  warnings: string[];
  /** Not eligible only because of its dedication, and the laboratory allows that to be overridden with a justification. */
  overridable: boolean;
}

/** May this column be used for this run, and if not, why not. Every reason is returned, not only the first. */
export const columnEligibility = (c: EligibilityInput, ctx: UseContext, policy: DedicationPolicy): Eligibility => {
  const blockers: Blocker[] = [];
  if (c.lifecycle === 'RETIRED') blockers.push({ code: 'COLUMN_RETIRED', message: 'The column is retired.' });
  if (c.lifecycle === 'NEW') blockers.push({ code: 'COLUMN_NOT_QUALIFIED', message: 'The column has not been qualified yet.' });
  if (c.lifecycle === 'UNDER_OBSERVATION') blockers.push({ code: 'COLUMN_UNDER_OBSERVATION', message: 'The column is under observation.' });
  if (c.lifecycle !== 'RETIRED' && c.life.exceeded) blockers.push({ code: 'COLUMN_END_OF_LIFE', message: `The column is past its end of life (${c.life.reasons.join('; ')}).` });
  if (c.methodIds.length && ctx.method?.id && !c.methodIds.includes(ctx.method.id)) {
    blockers.push({ code: 'COLUMN_NOT_FOR_METHOD', message: 'The column is not assigned to this method.' });
  }
  if (!c.dedication.matches) blockers.push({ code: 'COLUMN_DEDICATED', message: `The column is ${c.dedication.mismatches.join('; ')}.` });
  const warnings: string[] = [];
  if (c.life.warning) warnings.push(`Near end of life: ${c.life.reasons.join('; ')}.`);
  if (c.performanceReasons.length) warnings.push(`Performance flagged: ${c.performanceReasons.join('; ')}.`);
  const overridable = policy === 'ALLOW_WITH_JUSTIFICATION' && blockers.length > 0 && blockers.every((b) => b.code === 'COLUMN_DEDICATED');
  return { eligible: blockers.length === 0, blockers, warnings, overridable };
};

// ─────────────────────────── Consumables used in a run ───────────────────────────

export const CONSUMABLE_TYPES = ['REAGENT', 'REFERENCE_STANDARD', 'WORKING_STANDARD', 'SOLUTION'] as const;
export type ConsumableType = (typeof CONSUMABLE_TYPES)[number];
export const CONSUMABLE_NAMES: Record<ConsumableType, string> = {
  REAGENT: 'Reagent', REFERENCE_STANDARD: 'Reference standard', WORKING_STANDARD: 'Working standard', SOLUTION: 'Solution',
};
/** The status in which each kind of item may be used. */
export const USABLE_STATUS: Record<ConsumableType, string> = {
  REAGENT: 'IN_USE', REFERENCE_STANDARD: 'RELEASED', WORKING_STANDARD: 'RELEASED', SOLUTION: 'IN_USE',
};
/** Reagents and reference standards carry stock that the use is taken from. */
export const HAS_STOCK: Record<ConsumableType, boolean> = { REAGENT: true, REFERENCE_STANDARD: true, WORKING_STANDARD: false, SOLUTION: false };

export interface ConsumableItem { type: ConsumableType; code: string; status: string; expiryAt: Date | null; quantity?: number | null; unit?: string | null }
export type ConsumableDecision = { ok: true } | { ok: false; code: 'CONSUMABLE_EXPIRED' | 'CONSUMABLE_NOT_RELEASED' | 'QUANTITY_REQUIRED' | 'INSUFFICIENT_STOCK'; message: string };

/** Is the item itself fit to use at this moment? An expired item is refused whatever its status says; so is one that is not released. */
export const consumableState = (item: ConsumableItem, at: Date): ConsumableDecision => {
  if (item.expiryAt && item.expiryAt.getTime() < at.getTime()) {
    return { ok: false, code: 'CONSUMABLE_EXPIRED', message: `${item.code} expired on ${item.expiryAt.toISOString().slice(0, 10)} and cannot be used.` };
  }
  if (item.status !== USABLE_STATUS[item.type]) {
    return { ok: false, code: 'CONSUMABLE_NOT_RELEASED', message: `${item.code} is not released for use (${item.status.replace(/_/g, ' ').toLowerCase()}).` };
  }
  return { ok: true };
};

/** May this quantity of the item be used at this moment? Adds the stock check for items that carry stock. */
export const consumableUsable = (item: ConsumableItem, quantity: number | null | undefined, at: Date): ConsumableDecision => {
  const state = consumableState(item, at);
  if (!state.ok) return state;
  if (HAS_STOCK[item.type]) {
    if (!(typeof quantity === 'number' && quantity > 0)) return { ok: false, code: 'QUANTITY_REQUIRED', message: `Enter the quantity of ${item.code} used.` };
    if (typeof item.quantity === 'number' && quantity > item.quantity) {
      return { ok: false, code: 'INSUFFICIENT_STOCK', message: `Only ${item.quantity}${item.unit ? ` ${item.unit}` : ''} of ${item.code} in stock.` };
    }
  }
  return { ok: true };
};

/** The lines of a run that stand: a withdrawn line and the line that withdrew it are left out. */
export const standingLines = <T extends { id: string; withdrawsId?: string | null }>(lines: readonly T[]): T[] => {
  const withdrawn = new Set(lines.map((l) => l.withdrawsId).filter((x): x is string => !!x));
  return lines.filter((l) => !l.withdrawsId && !withdrawn.has(l.id));
};

/** A first guess at the stationary phase class from the free-text chemistry, for columns registered before the class was recorded. */
export const guessPhase = (chemistry: string | null | undefined): Phase => {
  const c = (chemistry ?? '').toLowerCase();
  if (/c\s?18|ods|octadecyl/.test(c)) return 'C18';
  if (/c\s?8\b|octyl/.test(c)) return 'C8';
  if (/phenyl|pfp/.test(c)) return 'PHENYL';
  if (/cyano|\bcn\b/.test(c)) return 'CYANO';
  if (/amino|nh2/.test(c)) return 'AMINO';
  if (/hilic/.test(c)) return 'HILIC';
  if (/chiral/.test(c)) return 'CHIRAL';
  if (/\bsec\b|size.?exclusion|gel.?filtration/.test(c)) return 'SEC';
  if (/ion.?exchange|\bsax\b|\bscx\b|\bwax\b.*exchange/.test(c)) return 'ION_EXCHANGE';
  if (/wax|peg|polyethylene glycol/.test(c)) return 'GC_POLAR';
  if (/624|1701|\b35\b|\b50\b/.test(c)) return 'GC_MID_POLAR';
  if (/(db|hp|rtx|zb)-?\s?(1|5)\b|dimethylpolysiloxane/.test(c)) return 'GC_NON_POLAR';
  if (/silica/.test(c)) return 'SILICA';
  return 'OTHER';
};

/** Techniques for which a column is recorded. */
export const isChromatographic = (technique: string | null | undefined): boolean =>
  /\b(u?hplc|uplc|lc|gc|ic)\b|chromatograph/i.test((technique ?? '').replace(/[-/_]/g, ' '));
