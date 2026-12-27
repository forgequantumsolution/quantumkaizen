/**
 * Supplier qualification: the rules, as pure functions with no database access.
 *
 *  - approved supplier list (ASL) moves                  `checkAslTransition`
 *  - qualification steps by risk class                   `qualificationSteps`
 *  - what blocks a qualification decision                `decisionBlockers`
 *  - certificate expiry notices                          `certificateNoticeDue`
 *  - requalification due date                            `requalificationDue`
 *  - scorecard arithmetic                                `computeScore`
 *  - SCAR moves                                          `checkScarTransition`
 *
 * Everything here ships with defaults that QA must confirm per site and market
 * (see DEFAULT_CONFIG). Unit tests: tests/unit/supplier-quality.test.ts.
 */

export const DAY_MS = 86_400_000;

// ─────────────────────────── Vocabulary ───────────────────────────

export const SUPPLIER_TYPES = ['API_MANUFACTURER', 'EXCIPIENT', 'PACKAGING', 'CONTRACT_MANUFACTURER', 'CONTRACT_LAB', 'SERVICE', 'DISTRIBUTOR', 'OTHER'] as const;
export const RISK_CLASSES = ['CRITICAL', 'MAJOR', 'MINOR'] as const;
export const MATERIAL_CATEGORIES = ['API', 'EXCIPIENT', 'PACKAGING', 'RAW_MATERIAL', 'SERVICE', 'OTHER'] as const;
export const ASL_STATUSES = ['PENDING', 'APPROVED', 'CONDITIONAL', 'SUSPENDED', 'DISQUALIFIED'] as const;
export const QUALIFICATION_TYPES = ['INITIAL', 'REQUALIFICATION', 'FOR_CAUSE'] as const;
export const QUALIFICATION_DECISIONS = ['APPROVED', 'CONDITIONAL', 'REJECTED'] as const;
export const STEP_KEYS = ['QUESTIONNAIRE_SENT', 'QUESTIONNAIRE_RECEIVED', 'QUESTIONNAIRE_ASSESSED', 'DOCUMENTS_COLLECTED', 'AUDIT', 'TRIAL_BATCHES', 'QUALITY_AGREEMENT'] as const;
export const STEP_STATUSES = ['PENDING', 'IN_PROGRESS', 'DONE', 'NOT_APPLICABLE'] as const;
export const CERT_TYPES = ['GMP', 'WHO_GMP', 'GDP', 'ISO_9001', 'ISO_15378', 'ISO_13485', 'MANUFACTURING_LICENCE', 'TSE_BSE', 'CEP', 'DMF', 'OTHER'] as const;
export const AGREEMENT_STATUSES = ['DRAFT', 'EFFECTIVE', 'SUPERSEDED', 'TERMINATED'] as const;
export const SCAR_SOURCES = ['REJECTION', 'COMPLAINT', 'AUDIT_FINDING', 'OTHER'] as const;
export const SCAR_STATUSES = ['OPEN', 'RESPONSE_RECEIVED', 'VERIFICATION', 'CLOSED', 'CANCELLED'] as const;
export const SCAR_SEVERITIES = ['CRITICAL', 'MAJOR', 'MINOR'] as const;

export type RiskClass = (typeof RISK_CLASSES)[number];
export type AslStatus = (typeof ASL_STATUSES)[number];
export type QualificationDecision = (typeof QUALIFICATION_DECISIONS)[number];
export type StepKey = (typeof STEP_KEYS)[number];
export type StepStatus = (typeof STEP_STATUSES)[number];
export type ScarStatus = (typeof SCAR_STATUSES)[number];

export const STEP_LABELS: Record<StepKey, string> = {
  QUESTIONNAIRE_SENT: 'Questionnaire sent',
  QUESTIONNAIRE_RECEIVED: 'Questionnaire received',
  QUESTIONNAIRE_ASSESSED: 'Questionnaire assessed',
  DOCUMENTS_COLLECTED: 'Documents collected',
  AUDIT: 'Supplier audit',
  TRIAL_BATCHES: 'Trial or sample batches evaluated',
  QUALITY_AGREEMENT: 'Quality agreement signed',
};

/** A refused rule: `code` is stable, `message` is for the person reading it. */
export interface Refusal { ok: false; code: string; message: string }
export type Check = { ok: true } | Refusal;
const no = (code: string, message: string): Refusal => ({ ok: false, code, message });
const OK: Check = { ok: true };

// ─────────────────────────── Settings ───────────────────────────

export interface ScoreWeights { quality: number; delivery: number; complaints: number; scar: number; audit: number }
export interface SupplierQualityConfig {
  /** Years between qualifications, by risk class. */
  requalYears: Record<RiskClass, number>;
  scoreWeights: ScoreWeights;
  /** Days before a certificate expires at which a notice goes out. */
  certNoticeDays: number[];
}

export const DEFAULT_CONFIG: SupplierQualityConfig = {
  requalYears: { CRITICAL: 2, MAJOR: 3, MINOR: 5 },
  scoreWeights: { quality: 40, delivery: 20, complaints: 15, scar: 10, audit: 15 },
  certNoticeDays: [60, 30, 7],
};

/** Points taken off a component score per event. Fixed; the weights are what a site configures. */
export const SCORE_PENALTIES = {
  complaint: 20,
  scarOpen: 10,
  scarOverdue: 20,
  findingCritical: 25,
  findingMajor: 10,
  findingMinor: 2,
} as const;

const posNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Stored settings merged over the defaults; anything missing or not a sensible number falls back. */
export const resolveConfig = (stored?: { requalYears?: unknown; scoreWeights?: unknown; certNoticeDays?: unknown } | null): SupplierQualityConfig => {
  const ry = (stored?.requalYears ?? {}) as Record<string, unknown>;
  const sw = (stored?.scoreWeights ?? {}) as Record<string, unknown>;
  const days = Array.isArray(stored?.certNoticeDays) ? (stored!.certNoticeDays as unknown[]).filter(posNumber).map((d) => Math.round(d)) : [];
  const weight = (k: keyof ScoreWeights) => (typeof sw[k] === 'number' && Number.isFinite(sw[k]) && (sw[k] as number) >= 0 ? (sw[k] as number) : DEFAULT_CONFIG.scoreWeights[k]);
  return {
    requalYears: {
      CRITICAL: posNumber(ry.CRITICAL) ? ry.CRITICAL : DEFAULT_CONFIG.requalYears.CRITICAL,
      MAJOR: posNumber(ry.MAJOR) ? ry.MAJOR : DEFAULT_CONFIG.requalYears.MAJOR,
      MINOR: posNumber(ry.MINOR) ? ry.MINOR : DEFAULT_CONFIG.requalYears.MINOR,
    },
    scoreWeights: { quality: weight('quality'), delivery: weight('delivery'), complaints: weight('complaints'), scar: weight('scar'), audit: weight('audit') },
    certNoticeDays: days.length ? [...new Set(days)].sort((a, b) => b - a) : DEFAULT_CONFIG.certNoticeDays,
  };
};

// ─────────────────────────── Approved supplier list ───────────────────────────

/**
 * Allowed moves. A move to the same status (approved → approved, conditional →
 * conditional) is a requalification: the status stands and the dates move on.
 */
export const ASL_MOVES: Record<AslStatus, AslStatus[]> = {
  PENDING: ['APPROVED', 'CONDITIONAL', 'DISQUALIFIED'],
  APPROVED: ['APPROVED', 'CONDITIONAL', 'SUSPENDED', 'DISQUALIFIED'],
  CONDITIONAL: ['APPROVED', 'CONDITIONAL', 'SUSPENDED', 'DISQUALIFIED'],
  SUSPENDED: ['APPROVED', 'CONDITIONAL', 'DISQUALIFIED'],
  DISQUALIFIED: ['PENDING'],
};

export interface AslTransitionInput {
  from: AslStatus;
  to: AslStatus;
  /** Risk class on the supplier's profile. */
  riskClass?: string | null;
  /** Decision of the supplier's most recent decided qualification, if any. */
  qualificationDecision?: string | null;
  conditions?: string | null;
}

/** Whether an ASL line may move from one status to another, and if not, why. */
export const checkAslTransition = (i: AslTransitionInput): Check => {
  if (!ASL_MOVES[i.from]?.includes(i.to)) {
    return no('ASL_MOVE_NOT_ALLOWED', `A listing that is ${i.from.toLowerCase()} cannot be changed to ${i.to.toLowerCase()}.`);
  }
  if (i.to === 'APPROVED' || i.to === 'CONDITIONAL') {
    if (!i.riskClass) return no('RISK_CLASS_REQUIRED', 'Give the supplier a risk class before approving it.');
    if (i.to === 'APPROVED' && i.qualificationDecision !== 'APPROVED') {
      return no('QUALIFICATION_REQUIRED', 'Full approval needs a qualification that was decided as approved.');
    }
    if (i.to === 'CONDITIONAL') {
      if (i.qualificationDecision !== 'APPROVED' && i.qualificationDecision !== 'CONDITIONAL') {
        return no('QUALIFICATION_REQUIRED', 'Conditional approval needs a qualification that was decided as approved or conditional.');
      }
      if (!i.conditions?.trim()) return no('CONDITIONS_REQUIRED', 'State the conditions of a conditional approval.');
    }
  }
  return OK;
};

/** True when a status lets material be received from the supplier. */
export const isUsableStatus = (status: string): boolean => status === 'APPROVED' || status === 'CONDITIONAL';

/** The best status a supplier holds across its listings, for a one-word summary. */
export const overallStatus = (statuses: string[]): AslStatus | 'NOT_LISTED' => {
  for (const s of ['APPROVED', 'CONDITIONAL', 'PENDING', 'SUSPENDED', 'DISQUALIFIED'] as const) if (statuses.includes(s)) return s;
  return 'NOT_LISTED';
};

// ─────────────────────────── Qualification steps ───────────────────────────

export interface StepPlan { key: StepKey; label: string; sequence: number; required: boolean }

/** Steps that may be skipped, by risk class. Everything else is required. */
const OPTIONAL_STEPS: Record<RiskClass, StepKey[]> = {
  CRITICAL: [],
  MAJOR: ['AUDIT'],
  MINOR: ['AUDIT', 'TRIAL_BATCHES', 'QUALITY_AGREEMENT'],
};

/** The steps of a qualification for a risk class, in order, each marked required or optional. */
export const qualificationSteps = (riskClass: RiskClass): StepPlan[] =>
  STEP_KEYS.map((key, i) => ({ key, label: STEP_LABELS[key], sequence: i + 1, required: !OPTIONAL_STEPS[riskClass].includes(key) }));

export interface StepState { stepKey: string; required: boolean; status: string; result?: string | null }

/** Whether a step may be given this status and result. */
export const checkStepUpdate = (step: { required: boolean }, status: string, result?: string | null): Check => {
  if (status === 'NOT_APPLICABLE' && step.required) return no('STEP_REQUIRED', 'This step is required for the supplier’s risk class and cannot be marked not applicable.');
  if (status === 'DONE' && result !== 'PASS' && result !== 'FAIL') return no('STEP_RESULT_REQUIRED', 'Give the result of a completed step: pass or fail.');
  return OK;
};

const label = (key: string) => STEP_LABELS[key as StepKey] ?? key;

/**
 * What stands in the way of a decision, as sentences. Empty means it may be made.
 *  - approved: every required step done and passed, no step failed
 *  - conditional: conditions stated, the questionnaire assessed, no step failed
 *  - rejected: always possible
 */
export const decisionBlockers = (steps: StepState[], decision: QualificationDecision, conditions?: string | null): string[] => {
  if (decision === 'REJECTED') return [];
  const out: string[] = [];
  for (const s of steps) if (s.status === 'DONE' && s.result === 'FAIL') out.push(`${label(s.stepKey)} failed.`);
  if (decision === 'APPROVED') {
    for (const s of steps) if (s.required && s.status !== 'DONE') out.push(`${label(s.stepKey)} is not complete.`);
  } else {
    if (!conditions?.trim()) out.push('State the conditions of a conditional approval.');
    const assessed = steps.find((s) => s.stepKey === 'QUESTIONNAIRE_ASSESSED');
    if (!assessed || assessed.status !== 'DONE') out.push(`${label('QUESTIONNAIRE_ASSESSED')} is not complete.`);
  }
  return out;
};

// ─────────────────────────── Certificates ───────────────────────────

/** Whole days from `today` to `expiry` (negative once past), counted on calendar days in UTC. */
export const daysUntil = (expiry: Date, today: Date): number => {
  const utc = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((utc(expiry) - utc(today)) / DAY_MS);
};

/**
 * Which expiry notice is due today for a certificate, or null for none.
 *
 * Returns the tightest band the certificate has entered (60, 30 or 7 days
 * before expiry, or 0 once expired) unless a notice for that band or a tighter
 * one was already sent. So each band is announced once, and a sweep that
 * missed a few days still sends the right notice on its next run.
 */
export const certificateNoticeDue = (
  expiry: Date | null | undefined,
  today: Date,
  lastNoticeDays: number | null | undefined,
  thresholds: number[] = DEFAULT_CONFIG.certNoticeDays,
): number | null => {
  if (!expiry) return null;
  const left = daysUntil(expiry, today);
  const bands = [...new Set([...thresholds, 0])].sort((a, b) => a - b);
  const band = left < 0 ? 0 : bands.find((b) => b > 0 && left <= b);
  if (band === undefined) return null;
  if (lastNoticeDays !== null && lastNoticeDays !== undefined && lastNoticeDays <= band) return null;
  return band;
};

export type CertificateState = 'VALID' | 'EXPIRING' | 'EXPIRED' | 'NO_EXPIRY';
/** State of a certificate today; "expiring" means inside the widest notice band. */
export const certificateState = (expiry: Date | null | undefined, today: Date, thresholds: number[] = DEFAULT_CONFIG.certNoticeDays): CertificateState => {
  if (!expiry) return 'NO_EXPIRY';
  const left = daysUntil(expiry, today);
  if (left < 0) return 'EXPIRED';
  return left <= Math.max(...thresholds) ? 'EXPIRING' : 'VALID';
};

// ─────────────────────────── Requalification ───────────────────────────

/** Date the next qualification is due: the configured number of years after `from`. */
export const requalificationDue = (riskClass: RiskClass, from: Date, requalYears: Record<RiskClass, number> = DEFAULT_CONFIG.requalYears): Date => {
  const months = Math.round(requalYears[riskClass] * 12);
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth() + months;
  // Clamp to the last day of the target month (29 Feb + 2 years → 28 Feb).
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(from.getUTCDate(), lastDay)));
};

export type DueState = 'OVERDUE' | 'DUE_SOON' | 'NOT_DUE';
export const dueState = (due: Date | null | undefined, today: Date, soonDays = 90): DueState => {
  if (!due) return 'NOT_DUE';
  const left = daysUntil(due, today);
  return left < 0 ? 'OVERDUE' : left <= soonDays ? 'DUE_SOON' : 'NOT_DUE';
};

// ─────────────────────────── Scorecard ───────────────────────────

/** Period figures. Null or undefined means "no data", which is not the same as zero. */
export interface ScoreInput {
  lotsReceived?: number | null;
  lotsRejected?: number | null;
  complaints?: number | null;
  scarsOpen?: number | null;
  scarsOverdue?: number | null;
  auditFindingsCritical?: number | null;
  auditFindingsMajor?: number | null;
  auditFindingsMinor?: number | null;
  deliveriesTotal?: number | null;
  deliveriesOnTime?: number | null;
}
export type ScoreComponents = Record<keyof ScoreWeights, number | null>;
export interface ScoreResult {
  /** 0 to 100, one decimal; null when no component had data. */
  score: number | null;
  grade: 'A' | 'B' | 'C' | 'D' | null;
  components: ScoreComponents;
  /** Sum of the weights of the components that had data. */
  weightUsed: number;
}

const has = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number) => Math.max(0, Math.min(100, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

export const gradeFor = (score: number | null): ScoreResult['grade'] => (score === null ? null : score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : 'D');

/**
 * Score of a period: each component is 0 to 100, and the score is their
 * weighted mean over the components that have data. A component without data
 * (no lots received, deliveries not recorded, no audit in the period) is left
 * out and the remaining weights are scaled up, so missing data neither rewards
 * nor punishes a supplier.
 *
 *   quality     100 × (1 − rejected ÷ received)            no data when received is 0 or missing
 *   delivery    100 × on time ÷ deliveries                 no data when deliveries is 0 or missing
 *   complaints  100 − 20 per complaint                     no data when not recorded
 *   scar        100 − 10 per open − 20 per overdue          no data when neither is recorded
 *   audit       100 − 25 critical − 10 major − 2 minor     no data when no finding count is recorded
 */
export const computeScore = (i: ScoreInput, weights: ScoreWeights = DEFAULT_CONFIG.scoreWeights): ScoreResult => {
  const p = SCORE_PENALTIES;
  const components: ScoreComponents = {
    quality: has(i.lotsReceived) && i.lotsReceived > 0 ? clamp(100 * (1 - (i.lotsRejected ?? 0) / i.lotsReceived)) : null,
    delivery: has(i.deliveriesTotal) && i.deliveriesTotal > 0 && has(i.deliveriesOnTime) ? clamp((100 * i.deliveriesOnTime) / i.deliveriesTotal) : null,
    complaints: has(i.complaints) ? clamp(100 - p.complaint * i.complaints) : null,
    scar: has(i.scarsOpen) || has(i.scarsOverdue) ? clamp(100 - p.scarOpen * (i.scarsOpen ?? 0) - p.scarOverdue * (i.scarsOverdue ?? 0)) : null,
    audit: has(i.auditFindingsCritical) || has(i.auditFindingsMajor) || has(i.auditFindingsMinor)
      ? clamp(100 - p.findingCritical * (i.auditFindingsCritical ?? 0) - p.findingMajor * (i.auditFindingsMajor ?? 0) - p.findingMinor * (i.auditFindingsMinor ?? 0))
      : null,
  };
  let total = 0;
  let weightUsed = 0;
  for (const k of Object.keys(components) as (keyof ScoreWeights)[]) {
    const c = components[k];
    const w = weights[k] ?? 0;
    if (c === null || !(w > 0)) continue;
    total += c * w;
    weightUsed += w;
  }
  const score = weightUsed > 0 ? round1(total / weightUsed) : null;
  for (const k of Object.keys(components) as (keyof ScoreWeights)[]) if (components[k] !== null) components[k] = round1(components[k]!);
  return { score, grade: gradeFor(score), components, weightUsed };
};

// ─────────────────────────── SCAR ───────────────────────────

export const SCAR_MOVES: Record<ScarStatus, ScarStatus[]> = {
  OPEN: ['RESPONSE_RECEIVED', 'CANCELLED'],
  RESPONSE_RECEIVED: ['VERIFICATION', 'OPEN', 'CANCELLED'],
  VERIFICATION: ['CLOSED', 'OPEN'],
  CLOSED: [],
  CANCELLED: [],
};

export interface ScarTransitionInput {
  from: ScarStatus;
  to: ScarStatus;
  rootCause?: string | null;
  correctiveAction?: string | null;
  verificationNote?: string | null;
  /** Why a response is sent back, or why the request is cancelled. */
  note?: string | null;
}

export const checkScarTransition = (i: ScarTransitionInput): Check => {
  if (!SCAR_MOVES[i.from]?.includes(i.to)) return no('SCAR_MOVE_NOT_ALLOWED', `A request that is ${i.from.replace(/_/g, ' ').toLowerCase()} cannot be moved to ${i.to.replace(/_/g, ' ').toLowerCase()}.`);
  if (i.to === 'RESPONSE_RECEIVED' && (!i.rootCause?.trim() || !i.correctiveAction?.trim())) {
    return no('SCAR_RESPONSE_INCOMPLETE', 'Record the supplier’s root cause and corrective action before logging the response.');
  }
  if (i.to === 'OPEN' && !i.note?.trim()) return no('SCAR_NOTE_REQUIRED', 'Say why the response is being sent back to the supplier.');
  if (i.to === 'CANCELLED' && !i.note?.trim()) return no('SCAR_NOTE_REQUIRED', 'Say why the request is being cancelled.');
  if (i.to === 'CLOSED' && !i.verificationNote?.trim()) return no('SCAR_VERIFICATION_REQUIRED', 'Record how the corrective action was verified before closing.');
  return OK;
};

export const isScarOpen = (status: string): boolean => status !== 'CLOSED' && status !== 'CANCELLED';
export const isScarOverdue = (s: { status: string; dueDate: Date }, today: Date): boolean => isScarOpen(s.status) && daysUntil(s.dueDate, today) < 0;

// ─────────────────────────── Periods ───────────────────────────

/** "2026-Q4" for a date, the default scorecard period. */
export const quarterOf = (d: Date): { label: string; start: Date; end: Date } => {
  const y = d.getUTCFullYear();
  const q = Math.floor(d.getUTCMonth() / 3);
  return { label: `${y}-Q${q + 1}`, start: new Date(Date.UTC(y, q * 3, 1)), end: new Date(Date.UTC(y, q * 3 + 3, 0, 23, 59, 59, 999)) };
};
