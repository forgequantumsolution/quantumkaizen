/**
 * Training management: the daily sweep (jobs/worker.ts, guarded by
 * `moduleActive('lms')`). Reminders before the due date, overdue notices,
 * escalation to the manager, re-certification, effectiveness checks and
 * tomorrow's sessions. What is due is decided in training.rules.ts.
 */
import { prisma, prismaBase } from '../../lib/prisma';
import { isMissingTable } from '../../lib/feature-setup';
import { nextNumber } from '../../lib/lims-kit';
import { notify } from '../escalation/notify';
import { syncMatrix } from './lms-assign.service';
import { DAY, OPEN_STATUSES, REMINDER_DAYS, escalationDue, noticeAgain, reminderDue } from './training.rules';

const day = (d: Date) => d.toISOString().slice(0, 10);

export const runTrainingSweep = async (now: Date = new Date()) => {
  try {
    return await sweep(now);
  } catch (e) {
    if (isMissingTable(e)) return 'skipped: migration not applied' as const;
    throw e;
  }
};

const sweep = async (now: Date) => {
  const result = { reminders: 0, overdue: 0, escalated: 0, recertified: 0, checksCreated: 0, checksLate: 0, sessionReminders: 0 };

  const open = await prisma.lmsEnrollment.findMany({
    where: { status: { in: [...OPEN_STATUSES] }, dueDate: { not: null, lte: new Date(now.getTime() + Math.max(...REMINDER_DAYS) * DAY) }, course: { isDeleted: false } },
    select: { id: true, userId: true, dueDate: true, course: { select: { code: true, title: true } } }, take: 20_000,
  });
  const [controls, users] = await Promise.all([
    prisma.lmsEnrollmentControl.findMany({ where: { enrollmentId: { in: open.map((e) => e.id) } } }),
    prisma.user.findMany({ where: { id: { in: [...new Set(open.map((e) => e.userId))] }, isActive: true }, select: { id: true, name: true, managerId: true } }),
  ]);
  const ctl = new Map(controls.map((c) => [c.enrollmentId, c]));
  const people = new Map(users.map((u) => [u.id, u]));
  // A notice stamp is not a change to the record: written without an audit entry.
  const stamp = (enrollmentId: string, data: { remindersSent?: number[]; lastOverdueNoticeAt?: Date; escalatedAt?: Date }) =>
    prismaBase.lmsEnrollmentControl.upsert({ where: { enrollmentId }, create: { enrollmentId, ...data }, update: data });

  for (const e of open) {
    const u = people.get(e.userId);
    if (!u) continue;
    const c = ctl.get(e.id);
    const link = { entityType: 'LmsEnrollment', entityId: e.id };
    const step = reminderDue(e.dueDate, now, c?.remindersSent ?? []);
    if (step !== null) {
      await notify({ userId: e.userId, type: 'SYSTEM', title: `Training due ${step === 1 ? 'tomorrow' : 'soon'}: ${e.course.title}`, body: `${e.course.code} · due ${day(e.dueDate!)}`, ...link });
      await stamp(e.id, { remindersSent: [...(c?.remindersSent ?? []), step] });
      result.reminders += 1;
    }
    if (e.dueDate! >= now) continue;
    if (noticeAgain(c?.lastOverdueNoticeAt ?? null, now)) {
      await notify({ userId: e.userId, type: 'OVERDUE', title: `Training overdue: ${e.course.title}`, body: `${e.course.code} · was due ${day(e.dueDate!)}`, ...link });
      await stamp(e.id, { lastOverdueNoticeAt: now });
      result.overdue += 1;
    }
    if (u.managerId && escalationDue(e.dueDate, c?.escalatedAt ?? null, now)) {
      await notify({ userId: u.managerId, type: 'ESCALATED', title: `${u.name} has overdue training: ${e.course.title}`, body: `${e.course.code} · was due ${day(e.dueDate!)}`, ...link });
      await stamp(e.id, { escalatedAt: now });
      result.escalated += 1;
    }
  }

  result.recertified = (await syncMatrix(undefined, { recertOnly: true })).reopened;

  // Effectiveness checks: one per completion of a course whose rule asks for it.
  for (const r of await prisma.lmsCourseRule.findMany({ where: { effectivenessDays: { not: null } } })) {
    const done = await prisma.lmsEnrollment.findMany({ where: { status: 'COMPLETED', completedAt: { gte: r.effectivenessFrom ?? r.updatedAt }, course: { code: r.courseCode } }, select: { id: true, userId: true, courseId: true, completedAt: true } });
    const [cycles, have, managers] = await Promise.all([
      prisma.lmsEnrollmentControl.findMany({ where: { enrollmentId: { in: done.map((d) => d.id) } }, select: { enrollmentId: true, cycle: true } }),
      prisma.lmsEffectivenessCheck.findMany({ where: { enrollmentId: { in: done.map((d) => d.id) } }, select: { enrollmentId: true, cycle: true } }),
      prisma.user.findMany({ where: { id: { in: done.map((d) => d.userId) }, isActive: true }, select: { id: true, managerId: true } }),
    ]);
    for (const e of done) {
      const u = managers.find((m) => m.id === e.userId);
      const cycle = cycles.find((c) => c.enrollmentId === e.id)?.cycle ?? 1;
      if (!u || have.some((h) => h.enrollmentId === e.id && h.cycle === cycle)) continue;
      await prisma.lmsEffectivenessCheck.create({ data: { checkNo: await nextNumber('TEC', { perYear: true }), enrollmentId: e.id, cycle, userId: e.userId, courseId: e.courseId, evaluatorId: u.managerId, dueDate: new Date(e.completedAt!.getTime() + r.effectivenessDays! * DAY) } });
      result.checksCreated += 1;
    }
  }
  const late = await prisma.lmsEffectivenessCheck.findMany({ where: { status: 'PENDING', evaluatorId: { not: null }, dueDate: { lte: now } } });
  for (const c of late.filter((x) => noticeAgain(x.lastNoticeAt, now))) {
    await notify({ userId: c.evaluatorId!, type: 'OVERDUE', title: `Effectiveness check due: ${c.checkNo}`, body: `Was due ${day(c.dueDate)}`, entityType: 'LmsEffectivenessCheck', entityId: c.id });
    await prismaBase.lmsEffectivenessCheck.update({ where: { id: c.id }, data: { lastNoticeAt: now } });
    result.checksLate += 1;
  }

  const soon = await prisma.lmsClassroomSession.findMany({ where: { status: 'SCHEDULED', isDeleted: false, startsAt: { gte: now, lt: new Date(now.getTime() + DAY) } }, include: { attendance: { where: { status: 'REGISTERED' } } } });
  for (const s of soon) {
    for (const a of s.attendance) {
      await notify({ userId: a.userId, type: 'SYSTEM', title: `Session within 24 hours: ${s.title}`, body: s.location, entityType: 'LmsClassroomSession', entityId: s.id });
      result.sessionReminders += 1;
    }
  }
  return result;
};
