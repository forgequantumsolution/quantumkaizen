/**
 * The side record of an enrollment (cycle, extra attempts) and the one way to
 * take a course again. Reads fall back to the defaults until migration
 * 20261230100000_lms_training_management is applied, so exams and lessons keep working.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { isMissingTable } from '../../lib/feature-setup';
import { nextNumber } from '../../lib/lims-kit';
import { writeTrail } from '../audit/compliance.service';
import { needsAttendance, validUntil } from './training.rules';

export const TRAINING_MIGRATION = '20261230100000_lms_training_management';

export interface Control { cycle: number; cycleStartedAt: Date | null; extraAttempts: number }
const DEFAULT: Control = { cycle: 1, cycleStartedAt: null, extraAttempts: 0 };

/** The value, or `fallback` while the tables are missing. */
export const ifReady = async <T>(read: () => Promise<T>, fallback: T): Promise<T> => {
  try { return await read(); } catch (e) { if (isMissingTable(e)) return fallback; throw e; }
};

export const controlOf = (enrollmentId: string): Promise<Control> =>
  ifReady(async () => (await prisma.lmsEnrollmentControl.findUnique({ where: { enrollmentId } })) ?? DEFAULT, DEFAULT);

/** Finished attempts of the present cycle. */
export const attemptsUsed = async (assessmentId: string, userId: string, c: Control) =>
  prisma.lmsAssessmentAttempt.count({
    where: { assessmentId, userId, status: { in: ['SUBMITTED', 'GRADED'] }, ...(c.cycleStartedAt ? { startedAt: { gte: c.cycleStartedAt } } : {}) },
  });

/** Classroom and blended courses: has the person passed a closed session in this cycle? */
export const attendancePending = async (courseType: string, enrollmentId: string, c: Control): Promise<boolean> => {
  if (!needsAttendance(courseType)) return false;
  return ifReady(async () => {
    const rows = await prisma.lmsSessionAttendance.findMany({
      where: { enrollmentId, status: 'ATTENDED', session: { status: 'COMPLETED', isDeleted: false, ...(c.cycleStartedAt ? { startsAt: { gte: c.cycleStartedAt } } : {}) } },
      select: { score: true, session: { select: { passingScore: true } } },
    });
    return !rows.some((r) => r.session.passingScore === null || (r.score ?? -1) >= r.session.passingScore);
  }, false);
};

/**
 * Start the course again for one person. A completion is first copied to the
 * training record, so the earlier cycle stays in the person's history; its
 * exam attempts stay too and no longer count against the attempts allowed.
 */
export const startNewCycle = async (enrollmentId: string, opts: { dueDate: Date | null; reason: string; userId?: string }): Promise<void> => {
  const e = await prisma.lmsEnrollment.findUniqueOrThrow({ where: { id: enrollmentId }, include: { course: true } });
  const c = await prisma.lmsEnrollmentControl.findUnique({ where: { enrollmentId } });
  const cycle = c?.cycle ?? 1;
  const now = new Date();
  const completed = e.status === 'COMPLETED' && e.completedAt;
  const recordNo = completed ? await nextNumber('TRN', { perYear: true }) : null;
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    // Two requests at once: only the one that still finds the status it read goes on.
    const claimed = await tx.lmsEnrollment.updateMany({
      where: { id: enrollmentId, status: e.status, completedAt: e.completedAt },
      data: { status: 'ASSIGNED', progressPct: 0, startedAt: null, completedAt: null, score: null, dueDate: opts.dueDate, certificateId: null, esignatureId: null, waivedById: null, waiverReason: null },
    });
    if (!claimed.count) return;
    if (completed && recordNo) {
      await tx.lmsTrainingRecord.create({
        data: {
          recordNo, origin: 'CYCLE', userId: e.userId, enrollmentId, courseId: e.courseId, courseCode: e.course.code, title: e.course.title, courseVersion: e.courseVersion,
          cycle, completedAt: e.completedAt!, score: e.score, certificateId: e.certificateId, expiresAt: validUntil(e.completedAt!, e.course.validityMonths), signatureId: e.esignatureId, createdById: opts.userId ?? null,
        },
      });
    }
    await tx.lmsLessonProgress.deleteMany({ where: { enrollmentId } });
    // An attempt left open belongs to the cycle that is over.
    await tx.lmsAssessmentAttempt.deleteMany({ where: { enrollmentId, status: 'IN_PROGRESS' } });
    const next = { cycle: cycle + 1, cycleStartedAt: now, extraAttempts: 0, remindersSent: [], lastOverdueNoticeAt: null, escalatedAt: null };
    await tx.lmsEnrollmentControl.upsert({ where: { enrollmentId }, create: { enrollmentId, ...next }, update: next });
  });
  await writeTrail({ entityType: 'LmsEnrollment', entityId: enrollmentId, action: 'UPDATE', field: 'cycle', oldValue: String(cycle), newValue: String(cycle + 1), reason: opts.reason }, opts.userId);
};
