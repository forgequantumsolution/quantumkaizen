/**
 * On-the-job training (task qualification): the rules, with no database.
 *
 * A person qualifies for a task by performing it under supervision a set
 * number of times, then on their own, each performance signed by a trainer
 * and acknowledged by the trainee; an assessor then grants the qualification,
 * which may expire. Everything that decides something lives here so it can be
 * unit-tested: the status flow, prerequisites, whether an observation passes,
 * how many are still needed, who may train, expiry and requalification, the
 * notices that are due, and whether a person is qualified on a given date.
 */
import type { TransitionRule } from '../../lib/record-transition';

// ─────────────────────────── Vocabulary ───────────────────────────

export const STATUSES = ['NOT_STARTED', 'PREREQUISITES_PENDING', 'IN_TRAINING', 'AWAITING_ASSESSMENT', 'QUALIFIED', 'EXPIRED', 'DISQUALIFIED'] as const;
export type OjtStatus = (typeof STATUSES)[number];
export const STATUS_NAMES: Record<OjtStatus, string> = {
  NOT_STARTED: 'Not started',
  PREREQUISITES_PENDING: 'Prerequisites pending',
  IN_TRAINING: 'In training',
  AWAITING_ASSESSMENT: 'Awaiting assessment',
  QUALIFIED: 'Qualified',
  EXPIRED: 'Expired',
  DISQUALIFIED: 'Disqualified',
};
/** Statuses in which the person is still working toward the qualification. */
export const IN_PROGRESS: OjtStatus[] = ['NOT_STARTED', 'PREREQUISITES_PENDING', 'IN_TRAINING', 'AWAITING_ASSESSMENT'];
/** Statuses that end a qualification cycle; a new cycle (requalification) may follow. */
export const ENDED: OjtStatus[] = ['EXPIRED', 'DISQUALIFIED'];

export const TASK_STATUSES = ['DRAFT', 'ACTIVE', 'SUPERSEDED', 'RETIRED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_STATUS_NAMES: Record<TaskStatus, string> = { DRAFT: 'Draft', ACTIVE: 'In use', SUPERSEDED: 'Replaced by a newer version', RETIRED: 'Retired' };

export const REQUAL_RULES = ['FULL', 'REDUCED'] as const;
export type RequalRule = (typeof REQUAL_RULES)[number];
export const OBSERVATION_KINDS = ['SUPERVISED', 'INDEPENDENT'] as const;
export type ObservationKind = (typeof OBSERVATION_KINDS)[number];
export const REQUIREMENT_TARGETS = ['ROLE', 'DEPARTMENT', 'USER'] as const;
export type RequirementTarget = (typeof REQUIREMENT_TARGETS)[number];

/** Defaults for a new task. A site may change them per task. */
export const DEFAULTS = { requiredObservations: 3, requiredDemonstrations: 1, validityMonths: 24, requalObservations: 1, requalDemonstrations: 1 } as const;

export const PERMISSIONS = {
  read: 'lms_ojt.read',
  write: 'lms_ojt.write',
  train: 'lms_ojt.train',
  assess: 'lms_ojt.assess',
  report: 'lms_ojt.report',
} as const;

const DAY = 86_400_000;

// ─────────────────────────── Prerequisites ───────────────────────────

export interface PrerequisiteItem {
  kind: 'COURSE' | 'DOCUMENT';
  id: string;
  label: string;
  met: boolean;
  /** Why it is not met, or when it was met, in plain words. */
  note: string;
}

export interface CourseCompletion { courseCode: string; completedAt: Date | null; expiresAt: Date | null }

/** A course is met by a completion of any version of it that has not expired at `at`. */
export const courseMet = (courseCode: string, completions: CourseCompletion[], at: Date): { met: boolean; note: string } => {
  const mine = completions.filter((c) => c.courseCode === courseCode && c.completedAt && c.completedAt.getTime() <= at.getTime());
  if (!mine.length) return { met: false, note: 'Course not completed' };
  const valid = mine.filter((c) => !c.expiresAt || c.expiresAt.getTime() > at.getTime());
  if (!valid.length) return { met: false, note: 'Course completion has expired' };
  const latest = valid.reduce((a, b) => (a.completedAt!.getTime() >= b.completedAt!.getTime() ? a : b));
  return { met: true, note: `Completed ${latest.completedAt!.toISOString().slice(0, 10)}` };
};

export const prerequisitesMet = (items: PrerequisiteItem[]) => items.every((i) => i.met);
export const prerequisitesMissing = (items: PrerequisiteItem[]) => items.filter((i) => !i.met).map((i) => `${i.kind === 'COURSE' ? 'complete the course' : 'read and acknowledge'} "${i.label}"`);

// ─────────────────────────── Observations ───────────────────────────

export interface TaskStep { id: string; seq: number; text: string; critical: boolean }
export interface StepAnswer { step_id: string; ok: boolean; note?: string | null }
export interface StepResult extends TaskStep { ok: boolean; note: string | null }

export type ObservationVerdict =
  | { ok: true; result: 'PASS' | 'FAIL'; steps: StepResult[]; failedCritical: string[]; missed: string[] }
  | { ok: false; message: string };

/**
 * The outcome of one observed performance. Every step of the checklist must be
 * answered. A critical step not done correctly fails the observation; a step
 * that is not critical is recorded as missed and the observation still passes.
 */
export const judgeObservation = (steps: TaskStep[], answers: StepAnswer[]): ObservationVerdict => {
  const byId = new Map(answers.map((a) => [a.step_id, a]));
  const unknown = answers.filter((a) => !steps.some((s) => s.id === a.step_id));
  if (unknown.length) return { ok: false, message: 'The checklist does not match the task. Reload the page and record the observation again.' };
  const unanswered = steps.filter((s) => !byId.has(s.id));
  if (unanswered.length) return { ok: false, message: `Mark every step of the checklist: ${unanswered.length} ${unanswered.length === 1 ? 'step is' : 'steps are'} not marked.` };
  const out: StepResult[] = [...steps].sort((a, b) => a.seq - b.seq).map((s) => ({ ...s, ok: byId.get(s.id)!.ok, note: (byId.get(s.id)!.note ?? '').trim() || null }));
  const failedCritical = out.filter((s) => s.critical && !s.ok).map((s) => s.text);
  const missed = out.filter((s) => !s.critical && !s.ok).map((s) => s.text);
  return { ok: true, result: failedCritical.length ? 'FAIL' : 'PASS', steps: out, failedCritical, missed };
};

export interface ObservationFact { kind: ObservationKind; result: 'PASS' | 'FAIL'; acknowledged: boolean; voided?: boolean }
export interface Required { observations: number; demonstrations: number }

export interface Progress {
  /** Passed and acknowledged supervised observations (capped at what is required). */
  observations: number;
  demonstrations: number;
  required: Required;
  /** Signed by the trainer, waiting for the trainee to acknowledge. */
  awaitingAck: number;
  failed: number;
  observationsLeft: number;
  demonstrationsLeft: number;
  complete: boolean;
}

/** How far a person is. Only a passed observation that the trainee has acknowledged counts. */
export const progressOf = (obs: ObservationFact[], required: Required): Progress => {
  const live = obs.filter((o) => !o.voided);
  const counted = (kind: ObservationKind) => live.filter((o) => o.kind === kind && o.result === 'PASS' && o.acknowledged).length;
  const observations = counted('SUPERVISED');
  const demonstrations = counted('INDEPENDENT');
  const observationsLeft = Math.max(0, required.observations - observations);
  const demonstrationsLeft = Math.max(0, required.demonstrations - demonstrations);
  return {
    observations, demonstrations, required,
    awaitingAck: live.filter((o) => !o.acknowledged).length,
    failed: live.filter((o) => o.result === 'FAIL').length,
    observationsLeft, demonstrationsLeft,
    complete: observationsLeft === 0 && demonstrationsLeft === 0,
  };
};

/** What is still missing before the record can go for assessment, in plain words. */
export const missingForAssessment = (p: Progress): string[] => {
  const out: string[] = [];
  if (p.observationsLeft) out.push(`${p.observationsLeft} more supervised ${p.observationsLeft === 1 ? 'observation' : 'observations'} passed and acknowledged (${p.observations} of ${p.required.observations})`);
  if (p.demonstrationsLeft) out.push(`${p.demonstrationsLeft} more independent ${p.demonstrationsLeft === 1 ? 'demonstration' : 'demonstrations'} passed and acknowledged (${p.demonstrations} of ${p.required.demonstrations})`);
  if (p.awaitingAck) out.push(`the trainee must acknowledge ${p.awaitingAck} recorded ${p.awaitingAck === 1 ? 'observation' : 'observations'}`);
  return out;
};

/**
 * Which kind of performance may be recorded next. Independent demonstrations
 * start only after the supervised observations are all passed (a pending
 * acknowledgement does not hold the next one back, but an unacknowledged
 * observation does not count).
 */
export const nextObservationKind = (p: Progress): ObservationKind | null =>
  p.observationsLeft > 0 ? 'SUPERVISED' : p.demonstrationsLeft > 0 ? 'INDEPENDENT' : null;

export const canRecordKind = (kind: ObservationKind, p: Progress): { ok: true } | { ok: false; message: string } => {
  if (kind === 'INDEPENDENT' && p.observationsLeft > 0) {
    return { ok: false, message: `An independent demonstration can be recorded after the supervised observations are passed and acknowledged (${p.observations} of ${p.required.observations} so far).` };
  }
  return { ok: true };
};

// ─────────────────────────── Who may train and assess ───────────────────────────

export interface TrainerFacts {
  trainerId: string;
  traineeId: string;
  /** Trainers named on the task. */
  namedTrainerIds: string[];
  /** Roles allowed to train the task. */
  trainerRoleIds: string[];
  trainerRoleId?: string | null;
  /** The trainer holds a current qualification for the same task. */
  trainerQualified: boolean;
}
export type Eligibility = { ok: true; basis: 'NAMED_TRAINER' | 'ROLE' | 'QUALIFIED' } | { ok: false; code: 'TRAINER_IS_TRAINEE' | 'TRAINER_NOT_ELIGIBLE'; message: string };

/** A trainer is another person who is named on the task, holds a role the task allows, or is currently qualified for the task. */
export const trainerEligibility = (f: TrainerFacts): Eligibility => {
  if (f.trainerId === f.traineeId) return { ok: false, code: 'TRAINER_IS_TRAINEE', message: 'You cannot sign an observation of your own performance.' };
  if (f.namedTrainerIds.includes(f.trainerId)) return { ok: true, basis: 'NAMED_TRAINER' };
  if (f.trainerRoleId && f.trainerRoleIds.includes(f.trainerRoleId)) return { ok: true, basis: 'ROLE' };
  if (f.trainerQualified) return { ok: true, basis: 'QUALIFIED' };
  return { ok: false, code: 'TRAINER_NOT_ELIGIBLE', message: 'Only a named trainer for this task, a role allowed to train it, or a person currently qualified for it can sign an observation.' };
};

/** The assessor who grants (or refuses) a qualification is a second person: never the trainee. */
export const assessorAllowed = (assessorId: string, traineeId: string): { ok: true } | { ok: false; message: string } =>
  assessorId === traineeId ? { ok: false, message: 'You cannot assess or grant your own qualification.' } : { ok: true };

// ─────────────────────────── Expiry and requalification ───────────────────────────

/** `months` after `from`, on the same day of the month, or its last day when the month is shorter (31 Jan + 1 month = 28/29 Feb). */
export const addMonths = (from: Date, months: number): Date => {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
};

/** When a qualification granted on `qualifiedAt` runs out. No date when the task has no validity period (0). */
export const expiryDate = (qualifiedAt: Date, validityMonths: number | null | undefined): Date | null =>
  validityMonths && validityMonths > 0 ? addMonths(qualifiedAt, validityMonths) : null;

export interface RequalTask { requiredObservations: number; requiredDemonstrations: number; requalRule: RequalRule; requalObservations: number; requalDemonstrations: number }

/**
 * What a new qualification cycle asks for. The first qualification, and one
 * after a disqualification, is always the full programme. After an expiry (or
 * a renewal started before it), the task's rule decides: full, or the reduced
 * number of observations.
 */
export const requiredFor = (task: RequalTask, previous: OjtStatus | null): Required & { reduced: boolean } => {
  const full = { observations: task.requiredObservations, demonstrations: task.requiredDemonstrations, reduced: false };
  if (!previous || previous === 'DISQUALIFIED') return full;
  if (task.requalRule !== 'REDUCED') return full;
  return {
    observations: Math.min(task.requalObservations, task.requiredObservations),
    demonstrations: Math.min(task.requalDemonstrations, task.requiredDemonstrations),
    reduced: true,
  };
};

/** Days before expiry from which a renewal may be started while the person is still qualified. */
export const RENEWAL_WINDOW_DAYS = 60;

export interface CycleFact { status: OjtStatus; expiresAt: Date | null }
/** Whether a new cycle may be opened, given the person's cycles for the task so far. */
export const canRequalify = (cycles: CycleFact[], now: Date): { ok: true; previous: OjtStatus } | { ok: false; message: string } => {
  if (!cycles.length) return { ok: false, message: 'There is no earlier qualification to renew.' };
  if (cycles.some((c) => IN_PROGRESS.includes(c.status))) return { ok: false, message: 'A qualification for this task is already in progress for this person.' };
  const current = cycles.find((c) => c.status === 'QUALIFIED');
  if (current) {
    if (!current.expiresAt) return { ok: false, message: 'This qualification does not expire, so there is nothing to renew.' };
    const days = Math.ceil((current.expiresAt.getTime() - now.getTime()) / DAY);
    if (days > RENEWAL_WINDOW_DAYS) return { ok: false, message: `Renewal can be started in the last ${RENEWAL_WINDOW_DAYS} days before expiry (${days} days left).` };
    return { ok: true, previous: 'QUALIFIED' };
  }
  const last = cycles[cycles.length - 1]!;
  return { ok: true, previous: last.status };
};

// ─────────────────────────── Status flow ───────────────────────────

export interface OjtFacts {
  /** What is still missing among the prerequisites (empty when all are met). */
  prerequisitesMissing: string[];
  /** What is still missing before assessment (observations, acknowledgements). */
  assessmentMissing: string[];
  /** The acting user is the trainee. */
  actorIsTrainee: boolean;
}

const notTrainee = (label: string) => (f: OjtFacts) => (f.actorIsTrainee ? [`another person must ${label}`] : []);

/**
 * Every move of a qualification record. `system.ojt` is not a permission
 * anyone holds: it marks the moves only the application makes (expiry on the
 * daily tick, and the automatic step to assessment when the last observation
 * is acknowledged).
 */
export const SYSTEM = 'system.ojt';
export const TRANSITIONS: TransitionRule<OjtStatus, OjtFacts>[] = [
  { from: ['NOT_STARTED'], to: 'PREREQUISITES_PENDING', label: 'Start', permission: PERMISSIONS.read, signed: false, reasonRequired: false,
    missing: (f) => (f.prerequisitesMissing.length ? [] : ['the prerequisites are already met, so the training can start']) },
  { from: ['NOT_STARTED', 'PREREQUISITES_PENDING'], to: 'IN_TRAINING', label: 'Start training', permission: PERMISSIONS.read, signed: false, reasonRequired: false,
    missing: (f) => f.prerequisitesMissing },
  { from: ['IN_TRAINING'], to: 'AWAITING_ASSESSMENT', label: 'Send for assessment', permission: PERMISSIONS.train, signed: false, reasonRequired: false,
    missing: (f) => f.assessmentMissing },
  { from: ['AWAITING_ASSESSMENT'], to: 'QUALIFIED', label: 'Grant qualification', permission: PERMISSIONS.assess, signed: true, reasonRequired: true, meaning: 'Qualification granted',
    missing: (f) => [...f.assessmentMissing, ...notTrainee('grant the qualification')(f)] },
  { from: ['AWAITING_ASSESSMENT'], to: 'IN_TRAINING', label: 'Return to training', permission: PERMISSIONS.assess, signed: false, reasonRequired: true,
    missing: notTrainee('decide the assessment') },
  { from: ['QUALIFIED'], to: 'EXPIRED', label: 'Mark expired', permission: SYSTEM, signed: false, reasonRequired: false },
  { from: ['NOT_STARTED', 'PREREQUISITES_PENDING', 'IN_TRAINING', 'AWAITING_ASSESSMENT', 'QUALIFIED'], to: 'DISQUALIFIED', label: 'Disqualify', permission: PERMISSIONS.assess, signed: true, reasonRequired: true, meaning: 'Disqualified',
    missing: notTrainee('disqualify') },
];

/** The stages shown on the record's stepper. */
export const STAGES: OjtStatus[] = ['NOT_STARTED', 'PREREQUISITES_PENDING', 'IN_TRAINING', 'AWAITING_ASSESSMENT', 'QUALIFIED'];

// ─────────────────────────── Is this person qualified? ───────────────────────────

export interface QualificationFact {
  status: OjtStatus;
  qualifiedAt: Date | null;
  expiresAt: Date | null;
  disqualifiedAt: Date | null;
}
export interface QualifiedAnswer {
  qualified: boolean;
  /** The status that applied at the date asked about. */
  status: OjtStatus | 'NONE';
  expiresAt: Date | null;
  reason: string;
}

/** The state of one cycle on a given date, from its dates alone (so a past date is answered as it was then). */
export const statusAt = (q: QualificationFact, at: Date): OjtStatus => {
  const t = at.getTime();
  if (!q.qualifiedAt || q.qualifiedAt.getTime() > t) {
    // Not yet qualified at that date. A record stopped before it was ever granted stays disqualified from that moment.
    if (q.disqualifiedAt && q.disqualifiedAt.getTime() <= t) return 'DISQUALIFIED';
    return IN_PROGRESS.includes(q.status) ? q.status : 'IN_TRAINING';
  }
  if (q.disqualifiedAt && q.disqualifiedAt.getTime() <= t) return 'DISQUALIFIED';
  if (q.expiresAt && q.expiresAt.getTime() <= t) return 'EXPIRED';
  return 'QUALIFIED';
};

/**
 * Whether a person was qualified for a task on a date, from all their cycles
 * for that task. One cycle that was in force on that date is enough.
 */
export const qualifiedAt = (cycles: QualificationFact[], at: Date): QualifiedAnswer => {
  if (!cycles.length) return { qualified: false, status: 'NONE', expiresAt: null, reason: 'No qualification record for this task' };
  const states = cycles.map((c) => ({ c, s: statusAt(c, at) }));
  const good = states.filter((x) => x.s === 'QUALIFIED');
  if (good.length) {
    // The one that lasts longest; no expiry beats any date.
    const best = good.reduce((a, b) => ((a.c.expiresAt?.getTime() ?? Infinity) >= (b.c.expiresAt?.getTime() ?? Infinity) ? a : b));
    return { qualified: true, status: 'QUALIFIED', expiresAt: best.c.expiresAt, reason: best.c.expiresAt ? `Qualified until ${best.c.expiresAt.toISOString().slice(0, 10)}` : 'Qualified, no expiry' };
  }
  // Not qualified: report the most recent cycle's state on that date.
  const latest = states[states.length - 1]!;
  const reason: Record<OjtStatus, string> = {
    NOT_STARTED: 'Qualification not started',
    PREREQUISITES_PENDING: 'Prerequisites not yet met',
    IN_TRAINING: 'Still in training',
    AWAITING_ASSESSMENT: 'Awaiting assessment',
    QUALIFIED: 'Qualified',
    EXPIRED: `Qualification expired${latest.c.expiresAt ? ` on ${latest.c.expiresAt.toISOString().slice(0, 10)}` : ''}`,
    DISQUALIFIED: 'Disqualified',
  };
  return { qualified: false, status: latest.s, expiresAt: latest.c.expiresAt, reason: reason[latest.s] };
};

// ─────────────────────────── Notices ───────────────────────────

/** Days before expiry on which a notice goes out. */
export const EXPIRY_NOTICE_DAYS = [60, 30, 7] as const;

/**
 * The expiry notice due now, if any: the nearest threshold that has been
 * reached and not yet sent. One notice at a time, so a qualification first
 * seen 5 days before expiry gets the 7-day notice only, not three at once.
 * Nothing is sent once the date has passed (the record is then expired).
 */
export const expiryNoticeDue = (expiresAt: Date | null, now: Date, sent: number[]): number | null => {
  if (!expiresAt) return null;
  const days = Math.ceil((expiresAt.getTime() - now.getTime()) / DAY);
  if (days < 0) return null;
  const reached = EXPIRY_NOTICE_DAYS.filter((d) => days <= d);
  if (!reached.length) return null;
  const nearest = Math.min(...reached);
  return sent.some((s) => s <= nearest) ? null : nearest;
};

/** Days between reminders for the same late record. */
export const OVERDUE_REMINDER_DAYS = 7;
/** Days a recorded observation may wait for the trainee's acknowledgement before a reminder. */
export const ACK_REMINDER_DAYS = 3;

/** Whether a reminder is due for training that has passed its due date. */
export const overdueNoticeDue = (q: { status: OjtStatus; dueDate: Date | null; lastOverdueNoticeAt: Date | null }, now: Date): boolean => {
  if (!q.dueDate || !IN_PROGRESS.includes(q.status)) return false;
  if (q.dueDate.getTime() >= now.getTime()) return false;
  return !q.lastOverdueNoticeAt || now.getTime() - q.lastOverdueNoticeAt.getTime() >= OVERDUE_REMINDER_DAYS * DAY;
};

/** Whether a reminder is due for an observation the trainee has not acknowledged. */
export const ackNoticeDue = (o: { trainerSignedAt: Date; acknowledgedAt: Date | null; lastAckNoticeAt: Date | null }, now: Date): boolean => {
  if (o.acknowledgedAt) return false;
  if (now.getTime() - o.trainerSignedAt.getTime() < ACK_REMINDER_DAYS * DAY) return false;
  return !o.lastAckNoticeAt || now.getTime() - o.lastAckNoticeAt.getTime() >= OVERDUE_REMINDER_DAYS * DAY;
};

// ─────────────────────────── Requirements (training matrix) ───────────────────────────

export interface RequirementFact { taskCode: string; targetType: RequirementTarget; targetId: string; isActive: boolean }
export interface PersonFact { id: string; roleId: string | null; departmentId: string | null }

/** The task codes a person must qualify for, from the active requirements. */
export const requiredTaskCodes = (person: PersonFact, reqs: RequirementFact[]): string[] => [
  ...new Set(
    reqs
      .filter((r) => r.isActive)
      .filter((r) => (r.targetType === 'USER' && r.targetId === person.id) || (r.targetType === 'ROLE' && !!person.roleId && r.targetId === person.roleId) || (r.targetType === 'DEPARTMENT' && !!person.departmentId && r.targetId === person.departmentId))
      .map((r) => r.taskCode),
  ),
];

/** What one cell of the matrix shows. */
export type CellState = OjtStatus | 'REQUIRED' | 'EXPIRING' | 'NOT_REQUIRED';
export const cellState = (required: boolean, latest: { status: OjtStatus; expiresAt: Date | null } | null, now: Date): CellState => {
  if (!latest) return required ? 'REQUIRED' : 'NOT_REQUIRED';
  if (latest.status === 'QUALIFIED' && latest.expiresAt) {
    if (latest.expiresAt.getTime() <= now.getTime()) return 'EXPIRED';
    if (latest.expiresAt.getTime() - now.getTime() <= RENEWAL_WINDOW_DAYS * DAY) return 'EXPIRING';
  }
  return latest.status;
};
