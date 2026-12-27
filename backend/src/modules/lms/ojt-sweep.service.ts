/**
 * On-the-job training: the daily sweep (jobs/worker.ts, guarded by
 * `moduleActive('lms')`). Marks qualifications that have run out as expired,
 * and sends the notices that are due: expiry in 60 / 30 / 7 days, training
 * past its due date, and observations waiting for the trainee's
 * acknowledgement. Which notice is due is decided by pure functions in
 * ojt.rules.ts; this file reads, sends and stamps.
 *
 * Until migration 20261228140000_lms_on_the_job_training is applied the sweep
 * does nothing and says so.
 */
import { prisma, prismaBase } from '../../lib/prisma';
import { isMissingTable } from '../../lib/feature-setup';
import { notify } from '../escalation/notify';
import { ACK_REMINDER_DAYS, IN_PROGRESS, ackNoticeDue, expiryNoticeDue, overdueNoticeDue, type OjtStatus } from './ojt.rules';
import { ENTITY, move } from './ojt.service';

const DAY = 86_400_000;
const day = (d: Date) => d.toISOString().slice(0, 10);

export const runOjtSweep = async (now: Date = new Date()) => {
  try {
    return await sweep(now);
  } catch (e) {
    if (isMissingTable(e)) return 'skipped: migration not applied' as const;
    throw e;
  }
};

const sweep = async (now: Date) => {
  const result = { expired: 0, expiryNotices: 0, overdueNotices: 0, acknowledgementNotices: 0 };
  const people = async (ids: (string | null)[]) => [...new Set(ids.filter((x): x is string => !!x))];

  // 1. Qualifications that have run out.
  const ranOut = await prisma.lmsOjtQualification.findMany({ where: { status: 'QUALIFIED', expiresAt: { lte: now } }, take: 1000 });
  for (const q of ranOut) {
    await move(q, { to: 'EXPIRED' }, null, true);
    result.expired += 1;
  }

  // 2. Expiry notices, to the person and their supervisor. Not for a
  //    qualification that a later cycle has already renewed.
  const soon = await prisma.lmsOjtQualification.findMany({
    where: { status: 'QUALIFIED', expiresAt: { gt: now, lte: new Date(now.getTime() + 61 * DAY) } },
    select: { id: true, qualificationNo: true, userId: true, supervisorId: true, taskCode: true, cycle: true, expiresAt: true, expiryNoticesSent: true, task: { select: { title: true } } },
    take: 2000,
  });
  for (const q of soon) {
    const due = expiryNoticeDue(q.expiresAt, now, q.expiryNoticesSent);
    if (due === null) continue;
    const renewed = await prisma.lmsOjtQualification.count({ where: { userId: q.userId, taskCode: q.taskCode, cycle: { gt: q.cycle }, status: 'QUALIFIED' } });
    if (!renewed) {
      const days = Math.ceil((q.expiresAt!.getTime() - now.getTime()) / DAY);
      for (const userId of await people([q.userId, q.supervisorId])) {
        await notify({ userId, type: 'EXPIRING', title: `Qualification expires in ${days} ${days === 1 ? 'day' : 'days'}: ${q.task.title}`, body: `${q.qualificationNo} · expires ${day(q.expiresAt!)}. Start the requalification before then.`, entityType: ENTITY, entityId: q.id });
        result.expiryNotices += 1;
      }
    }
    // A reminder stamp, not a change to the record: written without an audit entry.
    await prismaBase.lmsOjtQualification.update({ where: { id: q.id }, data: { expiryNoticesSent: { push: due } } });
  }

  // 3. Training past its due date.
  const late = await prisma.lmsOjtQualification.findMany({
    where: { status: { in: IN_PROGRESS }, dueDate: { lt: now } },
    select: { id: true, qualificationNo: true, userId: true, supervisorId: true, status: true, dueDate: true, lastOverdueNoticeAt: true, task: { select: { title: true } } },
    take: 2000,
  });
  for (const q of late) {
    if (!overdueNoticeDue({ status: q.status as OjtStatus, dueDate: q.dueDate, lastOverdueNoticeAt: q.lastOverdueNoticeAt }, now)) continue;
    for (const userId of await people([q.userId, q.supervisorId])) {
      await notify({ userId, type: 'OVERDUE', title: `Qualification overdue: ${q.task.title}`, body: `${q.qualificationNo} · was due ${day(q.dueDate!)}`, entityType: ENTITY, entityId: q.id });
      result.overdueNotices += 1;
    }
    await prismaBase.lmsOjtQualification.update({ where: { id: q.id }, data: { lastOverdueNoticeAt: now } });
  }

  // 4. Observations the trainee has not acknowledged.
  const waiting = await prisma.lmsOjtObservation.findMany({
    where: { acknowledgedAt: null, trainerSignedAt: { lt: new Date(now.getTime() - ACK_REMINDER_DAYS * DAY) } },
    select: { id: true, trainerSignedAt: true, acknowledgedAt: true, lastAckNoticeAt: true, qualification: { select: { id: true, qualificationNo: true, userId: true, supervisorId: true, task: { select: { title: true } } } } },
    take: 2000,
  });
  for (const o of waiting) {
    if (!ackNoticeDue(o, now)) continue;
    const q = o.qualification;
    for (const userId of await people([q.userId, q.supervisorId])) {
      await notify({ userId, type: 'OVERDUE', title: `Observation waiting for acknowledgement: ${q.task.title}`, body: `${q.qualificationNo} · recorded ${day(o.trainerSignedAt)}`, entityType: ENTITY, entityId: q.id });
      result.acknowledgementNotices += 1;
    }
    await prismaBase.lmsOjtObservation.update({ where: { id: o.id }, data: { lastAckNoticeAt: now } });
  }
  return result;
};
