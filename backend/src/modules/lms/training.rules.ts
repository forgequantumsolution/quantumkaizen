/**
 * Training management: the rules, with no database access
 * (docs/LMS-industry-standard-upgrade-plan.md). Tested in tests/unit/lms-training-rules.test.ts.
 */
export const DAY = 86_400_000;

export const PERM = {
  my: 'lms_my.read',
  assignments: 'lms_enrollment.read',
  assign: 'lms_enrollment.assign',
  sessions: 'lms_session.read',
  runSessions: 'lms_session.write',
  setUp: 'lms_matrix.write',
  bank: 'lms_assessment.read',
  writeBank: 'lms_assessment.write',
  report: 'lms_report.read',
  courses: 'lms_course.write',
} as const;

export const OPEN_STATUSES = ['ASSIGNED', 'IN_PROGRESS', 'OVERDUE'] as const;
export const isOpen = (status: string) => (OPEN_STATUSES as readonly string[]).includes(status);

/** Overdue is worked out from the due date, so it is right between two daily sweeps. */
export const isOverdue = (e: { status: string; dueDate: Date | null }, now = new Date()) =>
  isOpen(e.status) && !!e.dueDate && e.dueDate.getTime() < now.getTime();

/** What the register shows: the stored status, with OVERDUE on top. */
export const shownStatus = (e: { status: string; dueDate: Date | null }, now = new Date()) => (isOverdue(e, now) ? 'OVERDUE' : e.status === 'OVERDUE' ? 'IN_PROGRESS' : e.status);

// ── Certificates and validity ──

/** Calendar months, clamped to the last day of a shorter month (31 Aug + 6 = 28 Feb). */
export const addMonths = (d: Date, months: number): Date => {
  const out = new Date(d);
  const day = out.getUTCDate();
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  out.setUTCDate(Math.min(day, new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate()));
  return out;
};
export const validUntil = (completedAt: Date, validityMonths: number | null | undefined) => (validityMonths ? addMonths(completedAt, validityMonths) : null);

// ── Lessons and exams ──

/** Slack for the last progress report of a player that reports every few seconds. */
export const VIEW_SLACK_SECONDS = 2;

/** A lesson with a minimum viewing time is complete only once that time was spent on it. */
export const lessonComplete = (l: { minViewSeconds: number | null; seconds: number; asked: boolean; already: boolean }) => {
  if (l.already) return true;
  if (l.minViewSeconds) return l.seconds >= l.minViewSeconds - VIEW_SLACK_SECONDS;
  return l.asked;
};

/** Viewing time may not grow faster than the clock: a report is capped by the time since the course was opened. */
export const creditedSeconds = (reported: number, stored: number, openedAt: Date | null, now = new Date()) => {
  const possible = openedAt ? Math.max(0, Math.floor((now.getTime() - openedAt.getTime()) / 1000) + 5) : reported;
  return Math.max(stored, Math.min(reported, possible));
};

export type ExamBlock = 'PASSED' | 'LESSONS_LEFT' | 'NO_ATTEMPTS' | 'NOT_OPEN' | 'ATTENDANCE_NEEDED' | null;
export const examBlock = (f: { status: string; lessonsLeft: number; used: number; allowed: number; attendanceNeeded: boolean; isFinal: boolean }): ExamBlock => {
  if (f.status === 'WAIVED') return 'NOT_OPEN';
  if (!f.isFinal) return f.used >= f.allowed ? 'NO_ATTEMPTS' : null;
  if (f.status === 'COMPLETED') return 'PASSED';
  if (f.used >= f.allowed) return 'NO_ATTEMPTS';
  if (f.lessonsLeft > 0) return 'LESSONS_LEFT';
  if (f.attendanceNeeded) return 'ATTENDANCE_NEEDED';
  return null;
};
export const EXAM_BLOCK_TEXT: Record<Exclude<ExamBlock, null>, string> = {
  PASSED: 'You have already passed this course.',
  LESSONS_LEFT: 'Finish the mandatory lessons before the exam.',
  NO_ATTEMPTS: 'No attempts are left. Ask your training coordinator for another one.',
  NOT_OPEN: 'This training has been waived.',
  ATTENDANCE_NEEDED: 'Your attendance at a classroom session must be recorded before the exam.',
};

/** Seconds after the time limit in which a submission still counts (signing, slow network). */
export const TIME_GRACE_SECONDS = 120;
export const timeUp = (startedAt: Date, limitMinutes: number | null, now = new Date()) =>
  !!limitMinutes && now.getTime() > startedAt.getTime() + limitMinutes * 60_000 + TIME_GRACE_SECONDS * 1000;

/** Classroom and blended courses need attendance; the rest do not. */
export const needsAttendance = (type: string) => type === 'CLASSROOM' || type === 'BLENDED';

// ── Notices ──

export const REMINDER_DAYS = [7, 1] as const;
export const OVERDUE_EVERY_DAYS = 7;
export const ESCALATE_AFTER_DAYS = 7;

/** The one reminder due now: the nearest step reached that was not sent. */
export const reminderDue = (dueDate: Date | null, now: Date, sent: number[]): number | null => {
  if (!dueDate) return null;
  const left = (dueDate.getTime() - now.getTime()) / DAY;
  if (left <= 0) return null;
  const step = [...REMINDER_DAYS].sort((a, b) => a - b).find((d) => left <= d);
  return step === undefined || sent.includes(step) ? null : step;
};
export const noticeAgain = (last: Date | null, now: Date, everyDays = OVERDUE_EVERY_DAYS) => !last || now.getTime() - last.getTime() >= everyDays * DAY;
export const escalationDue = (dueDate: Date | null, escalatedAt: Date | null, now: Date) =>
  !!dueDate && !escalatedAt && now.getTime() - dueDate.getTime() >= ESCALATE_AFTER_DAYS * DAY;

// ── Classroom ──

export type Attendance = 'REGISTERED' | 'ATTENDED' | 'ABSENT' | 'EXCUSED';

/** Attended, and scored enough when the session is assessed. */
export const sessionPassed = (a: { status: string; score: number | null }, passingScore: number | null) =>
  a.status === 'ATTENDED' && (passingScore === null || (a.score ?? -1) >= passingScore);

/** Why a session cannot be closed yet, or null. */
export const closeBlock = (s: { startsAt: Date; passingScore: number | null; people: { status: string; score: number | null }[] }, now = new Date()): string | null => {
  if (s.startsAt.getTime() > now.getTime()) return 'The session has not started yet.';
  if (!s.people.length) return 'No one is registered for this session.';
  const unmarked = s.people.filter((p) => p.status === 'REGISTERED').length;
  if (unmarked) return `Mark attendance for everyone first: ${unmarked} left.`;
  const unscored = s.passingScore === null ? 0 : s.people.filter((p) => p.status === 'ATTENDED' && p.score === null).length;
  if (unscored) return `Enter the score of everyone who attended: ${unscored} left.`;
  return null;
};

/** Whether a trainer may take a session of this course on this day; a sentence when not. */
export const trainerBlock = (t: { status: string; validUntil: Date | null; courseCodes: string[] }, courseCode: string, on: Date): string | null => {
  if (t.status !== 'APPROVED') return 'This trainer is not approved.';
  if (t.validUntil && t.validUntil.getTime() < on.getTime()) return 'The approval of this trainer runs out before the session.';
  if (t.courseCodes.length && !t.courseCodes.includes(courseCode)) return 'This trainer is not approved for this course.';
  return null;
};

export const overlaps = (a: { startsAt: Date; endsAt: Date | null }, b: { startsAt: Date; endsAt: Date | null }) => {
  const end = (x: { startsAt: Date; endsAt: Date | null }) => (x.endsAt ?? new Date(x.startsAt.getTime() + 3_600_000)).getTime();
  return a.startsAt.getTime() < end(b) && b.startsAt.getTime() < end(a);
};

// ── Question bank ──

const TEXT = ['SHORT_TEXT', 'LONG_TEXT'];
/** Why a question cannot be used, or null. */
export const questionFault = (q: { type: string; options: { text: string; is_correct: boolean }[] }): string | null => {
  if (TEXT.includes(q.type)) return q.options.length ? 'A written answer has no options.' : null;
  if (q.options.length < 2) return 'Give at least two options.';
  if (new Set(q.options.map((o) => o.text.trim().toLowerCase())).size !== q.options.length) return 'Two options have the same text.';
  const right = q.options.filter((o) => o.is_correct).length;
  if (!right) return 'Mark the correct option.';
  if (q.type !== 'MULTI' && right !== 1) return 'Mark exactly one correct option.';
  return null;
};

// ── Annual plan ──

/** A planned item whose month has passed. */
export const itemLate = (i: { status: string; month: number }, year: number, now = new Date()) =>
  i.status === 'PLANNED' && now.getTime() >= Date.UTC(year, i.month, 1);
