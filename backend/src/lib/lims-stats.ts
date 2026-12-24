/**
 * LIMS 3.0 — regression for stability data (ICH Q1E). Pure functions.
 *
 * A straight line is fitted to the results of one attribute at one storage
 * condition. The shelf life it supports is the time at which the one-sided
 * 95 % confidence limit of the mean line meets the specification limit.
 */

// one-sided 95 % Student t, by degrees of freedom
const T95 = [NaN, 6.314, 2.920, 2.353, 2.132, 2.015, 1.943, 1.895, 1.860, 1.833, 1.812, 1.796, 1.782, 1.771, 1.761, 1.753, 1.746, 1.740, 1.734, 1.729, 1.725, 1.721, 1.717, 1.714, 1.711, 1.708, 1.706, 1.703, 1.701, 1.699, 1.697];
export const t95 = (df: number): number => (df < 1 ? NaN : df <= 30 ? T95[df] : 1.645);

export interface Point { x: number; y: number }
export interface Regression {
  n: number; slope: number; intercept: number; r2: number | null;
  /** Residual standard deviation. */
  s: number;
  /** One-sided 95 % confidence limits of the mean line at time x. */
  lower: (x: number) => number; upper: (x: number) => number; predict: (x: number) => number;
}

/** Least-squares line. Needs at least 3 points at 2 or more different times. */
export const regress = (pts: Point[]): Regression | null => {
  const n = pts.length;
  if (n < 3) return null;
  const mx = pts.reduce((a, p) => a + p.x, 0) / n;
  const my = pts.reduce((a, p) => a + p.y, 0) / n;
  const sxx = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const sxy = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0);
  const syy = pts.reduce((a, p) => a + (p.y - my) ** 2, 0);
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const sse = Math.max(0, pts.reduce((a, p) => a + (p.y - (intercept + slope * p.x)) ** 2, 0));
  const s = Math.sqrt(sse / (n - 2));
  const t = t95(n - 2);
  const half = (x: number) => t * s * Math.sqrt(1 / n + (x - mx) ** 2 / sxx);
  const predict = (x: number) => intercept + slope * x;
  return { n, slope, intercept, r2: syy === 0 ? null : 1 - sse / syy, s, predict, lower: (x) => predict(x) - half(x), upper: (x) => predict(x) + half(x) };
};

export interface ShelfLife {
  /** Months at which a confidence limit meets a specification limit; null when it does not within the search range. */
  crossing_months: number | null;
  /** Longest shelf life the data may support: the crossing, capped at twice the period covered and at 12 months beyond it. */
  supported_months: number | null;
  /** Which limit is met first. */
  limiting: 'lower' | 'upper' | null;
  note: string;
}

/**
 * Shelf life supported by a fitted line against the limits.
 * `covered` is the last time point with data. Extrapolation is capped as in
 * ICH Q1E: not beyond twice the period covered, and not more than 12 months past it.
 */
export const shelfLife = (r: Regression, limits: { lower?: number | null; upper?: number | null }, covered: number, searchTo = 120): ShelfLife => {
  const lo = limits.lower ?? null; const hi = limits.upper ?? null;
  if (lo == null && hi == null) return { crossing_months: null, supported_months: null, limiting: null, note: 'No numeric limit to compare with.' };
  const EPS = 1e-9; // a limit that is exactly met is still met
  const fails = (x: number): 'lower' | 'upper' | null => (lo != null && r.lower(x) < lo - EPS ? 'lower' : hi != null && r.upper(x) > hi + EPS ? 'upper' : null);
  if (fails(0)) return { crossing_months: 0, supported_months: 0, limiting: fails(0), note: 'The confidence limit is outside the specification at the start of the study.' };
  let crossing: number | null = null; let limiting: 'lower' | 'upper' | null = null;
  for (let i = 1; i <= searchTo * 10; i++) {
    const f = fails(i / 10);
    if (f) { crossing = (i - 1) / 10; limiting = f; break; }
  }
  const cap = Math.min(covered * 2, covered + 12);
  if (crossing == null) return { crossing_months: null, supported_months: Math.floor(cap), limiting: null, note: `No limit is met within ${searchTo} months. Capped at ${Math.floor(cap)} months by the period covered (${covered} months).` };
  const supported = Math.floor(Math.min(crossing, cap));
  return { crossing_months: crossing, supported_months: supported, limiting, note: crossing > cap ? `The ${limiting} limit is met at ${crossing} months; capped at ${Math.floor(cap)} months by the period covered (${covered} months).` : `The ${limiting} limit is met at ${crossing} months.` };
};
