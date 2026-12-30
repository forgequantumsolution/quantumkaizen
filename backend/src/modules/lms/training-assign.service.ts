/** Training management, part 1: who may see whom, the assignment register, and the steps on one assignment. */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, Conflict, NotFound } from '../../lib/httpError';
import { assertOtherPerson, signedChange, verifySigner } from '../../lib/lims-kit';
import { userNames } from '../../lib/record-lookups';
import { getEffectivePermissionKeys, resolveSiteScope } from '../../middleware/permissions';
import { writeTrail } from '../audit/compliance.service';
import { notify } from '../escalation/notify';
import { startNewCycle } from './training-control';
import { DAY, OPEN_STATUSES, PERM, isOpen, isOverdue, shownStatus, validUntil } from './training.rules';
import type { BulkExtend, Extend, In, RegisterQuery, Retrain, Signed } from './training.schema';

// ─────────────────────────── Access ───────────────────────────

/** Ids of the people this user may see, or null for everyone. Site scope applies to people. */
export const visiblePeople = async (viewerId: string): Promise<string[] | null> => {
  const scope = await resolveSiteScope(viewerId);
  if (scope.all) return null;
  const rows = await prisma.user.findMany({ where: { OR: [{ siteId: { in: scope.siteIds } }, { siteId: null }, { managerId: viewerId }, { id: viewerId }] }, select: { id: true } });
  return rows.map((r) => r.id);
};

export const assertVisible = async (viewerId: string, userIds: string[]) => {
  const allowed = await visiblePeople(viewerId);
  if (allowed) {
    const set = new Set(allowed);
    if (userIds.some((u) => !set.has(u))) throw NotFound('Person not found');
  }
  const found = await prisma.user.count({ where: { id: { in: userIds } } });
  if (found !== new Set(userIds).size) throw NotFound('Person not found');
};

/** A person's own training file, their manager, or someone who reads reports for that site. */
export const assertMayReadFile = async (viewerId: string, userId: string) => {
  if (viewerId === userId) return;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { managerId: true } });
  if (!u) throw NotFound('Person not found');
  if (u.managerId === viewerId) return;
  if (!(await getEffectivePermissionKeys(viewerId)).has(PERM.report)) throw NotFound('Person not found');
  await assertVisible(viewerId, [userId]);
};

export const peopleCards = async (ids: string[]) => {
  const rows = await prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true, employeeId: true, designation: true, department: { select: { name: true } } } });
  return new Map(rows.map((u) => [u.id, { name: u.name, employee_id: u.employeeId, designation: u.designation, department: u.department?.name ?? null }]));
};

// ─────────────────────────── Register ───────────────────────────

export const register = async (f: In<typeof RegisterQuery>, viewerId: string) => {
  const now = new Date();
  const base: Prisma.LmsEnrollmentWhereInput = { course: { isDeleted: false, ...(f.course ? { code: f.course } : {}) } };
  const and: Prisma.LmsEnrollmentWhereInput[] = [];
  const allowed = await visiblePeople(viewerId);
  if (allowed) and.push({ userId: { in: allowed } });
  if (f.user_id) and.push({ userId: f.user_id });
  if (f.department_id) and.push({ userId: { in: (await prisma.user.findMany({ where: { departmentId: f.department_id }, select: { id: true } })).map((u) => u.id) } });
  if (f.q) {
    const has = { contains: f.q, mode: 'insensitive' as const };
    const people = await prisma.user.findMany({ where: { OR: [{ name: has }, { employeeId: has }] }, select: { id: true } });
    and.push({ OR: [{ userId: { in: people.map((u) => u.id) } }, { course: { OR: [{ title: has }, { code: has }] } }] });
  }
  const scope: Prisma.LmsEnrollmentWhereInput = { ...base, AND: and };
  const late: Prisma.LmsEnrollmentWhereInput = { status: { in: [...OPEN_STATUSES] }, dueDate: { lt: now } };
  const byStatus = (s: string): Prisma.LmsEnrollmentWhereInput =>
    s === 'OVERDUE' ? late : s === 'ASSIGNED' || s === 'IN_PROGRESS' ? { status: s, OR: [{ dueDate: null }, { dueDate: { gte: now } }] } : { status: s as never };
  const where: Prisma.LmsEnrollmentWhereInput = {
    AND: [scope, ...(f.status ? [byStatus(f.status)] : []), ...(f.due_days ? [{ status: { in: [...OPEN_STATUSES] }, dueDate: { gte: now, lte: new Date(now.getTime() + f.due_days * DAY) } }] : [])],
  };
  const [rows, total, statuses, overdue] = await Promise.all([
    prisma.lmsEnrollment.findMany({ where, include: { course: { select: { code: true, title: true, type: true, validityMonths: true } } }, orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { assignedAt: 'desc' }], skip: (f.page - 1) * f.page_size, take: f.page_size }),
    prisma.lmsEnrollment.count({ where }),
    prisma.lmsEnrollment.groupBy({ by: ['status'], where: scope, _count: true }),
    prisma.lmsEnrollment.count({ where: { AND: [scope, late] } }),
  ]);
  const [people, names, controls] = await Promise.all([
    peopleCards(rows.map((r) => r.userId)), userNames(rows.map((r) => r.waivedById)),
    prisma.lmsEnrollmentControl.findMany({ where: { enrollmentId: { in: rows.map((r) => r.id) } } }),
  ]);
  const ctl = new Map(controls.map((c) => [c.enrollmentId, c]));
  const count = (s: string) => statuses.find((x) => x.status === s)?._count ?? 0;
  return {
    total, page: f.page, page_size: f.page_size,
    totals: { open: OPEN_STATUSES.reduce((n, s) => n + count(s), 0), overdue, completed: count('COMPLETED'), failed: count('FAILED'), waived: count('WAIVED') },
    data: rows.map((r) => ({
      id: r.id, user_id: r.userId, person: people.get(r.userId) ?? null, course_id: r.courseId, course_code: r.course.code, course_title: r.course.title, course_type: r.course.type, course_version: r.courseVersion,
      status: shownStatus(r, now), source: r.source, progress_pct: r.progressPct, score: r.score, assigned_at: r.assignedAt, due_date: r.dueDate, completed_at: r.completedAt,
      valid_until: r.completedAt ? validUntil(r.completedAt, r.course.validityMonths) : null, waiver_reason: r.waiverReason, waived_by_name: r.waivedById ? names.get(r.waivedById) ?? null : null,
      cycle: ctl.get(r.id)?.cycle ?? 1, extra_attempts: ctl.get(r.id)?.extraAttempts ?? 0,
    })),
  };
};

// ─────────────────────────── Steps on one assignment ───────────────────────────

const load = async (id: string, actorId: string) => {
  const e = await prisma.lmsEnrollment.findUnique({ where: { id }, include: { course: { select: { title: true, code: true } } } });
  if (!e) throw NotFound('Assignment not found');
  await assertVisible(actorId, [e.userId]);
  return e;
};
type Row = Awaited<ReturnType<typeof load>>;
const tell = (e: Row, title: string, body: string) => notify({ userId: e.userId, type: 'SYSTEM', title: `${title}: ${e.course.title}`, body, entityType: 'LmsEnrollment', entityId: e.id }).catch(() => undefined);
const resetNotices = (enrollmentId: string) => {
  const clear = { remindersSent: [], lastOverdueNoticeAt: null, escalatedAt: null };
  return prisma.lmsEnrollmentControl.upsert({ where: { enrollmentId }, create: { enrollmentId, ...clear }, update: clear });
};

/** The person does not need this training. Signed, and never for oneself. */
export const waive = async (id: string, input: In<typeof Signed>, actorId: string) => {
  const e = await load(id, actorId);
  if (!isOpen(e.status) && e.status !== 'FAILED') throw Conflict('Only training that is still open can be waived');
  assertOtherPerson(actorId, [e.userId], 'OWN_WAIVER', 'You cannot waive your own training.');
  const sign = { entityType: 'LmsEnrollment', entityId: id, meaning: 'Waived', reason: input.reason };
  const signer = await verifySigner({ ...sign, credential: input.credential }, actorId);
  await signedChange(sign, signer, async (tx) => {
    const n = await tx.lmsEnrollment.updateMany({ where: { id, status: e.status }, data: { status: 'WAIVED', waivedById: actorId, waiverReason: input.reason } });
    if (!n.count) throw Conflict('This assignment has just changed. Reload it.');
  });
  await writeTrail({ entityType: 'LmsEnrollment', entityId: id, action: 'UPDATE', field: 'status', oldValue: e.status, newValue: 'WAIVED', reason: input.reason }, actorId);
  await tell(e, 'Training waived', input.reason);
  return { ok: true };
};

export const extend = async (id: string, input: In<typeof Extend>, actorId: string) => {
  const e = await load(id, actorId);
  if (!isOpen(e.status)) throw Conflict('Only training that is still open can get a new due date');
  if (input.due_date.getTime() < Date.now()) throw BadRequest('The new due date must be in the future');
  await prisma.lmsEnrollment.update({ where: { id }, data: { dueDate: input.due_date } });
  await resetNotices(id);
  await writeTrail({ entityType: 'LmsEnrollment', entityId: id, action: 'UPDATE', field: 'due_date', oldValue: e.dueDate?.toISOString() ?? null, newValue: input.due_date.toISOString(), reason: input.reason }, actorId);
  await tell(e, 'New due date', `Due ${input.due_date.toISOString().slice(0, 10)}. ${input.reason}`);
  return { ok: true };
};

export const extendMany = async (input: In<typeof BulkExtend>, actorId: string) => {
  let changed = 0;
  const skipped: string[] = [];
  for (const id of input.ids) {
    try { await extend(id, input, actorId); changed += 1; } catch (e) { if ((e as { status?: number }).status === 409) skipped.push(id); else throw e; }
  }
  return { changed, skipped: skipped.length };
};

/** One more exam attempt for someone who has used them all. */
export const extraAttempt = async (id: string, reason: string, actorId: string) => {
  const e = await load(id, actorId);
  if (e.status !== 'FAILED') throw Conflict('An extra attempt can be given only after all attempts were used');
  assertOtherPerson(actorId, [e.userId], 'OWN_ATTEMPT', 'You cannot give yourself an extra attempt.');
  await prisma.$transaction(async (tx) => {
    const n = await tx.lmsEnrollment.updateMany({ where: { id, status: 'FAILED' }, data: { status: 'IN_PROGRESS' } });
    if (!n.count) throw Conflict('This assignment has just changed. Reload it.');
    await tx.lmsEnrollmentControl.upsert({ where: { enrollmentId: id }, create: { enrollmentId: id, extraAttempts: 1 }, update: { extraAttempts: { increment: 1 } } });
  });
  await writeTrail({ entityType: 'LmsEnrollment', entityId: id, action: 'UPDATE', field: 'extra_attempt', newValue: '+1', reason }, actorId);
  await tell(e, 'You have one more exam attempt', reason);
  return { ok: true };
};

/** Take the course again; the earlier completion stays in the training file. */
export const retrain = async (id: string, input: In<typeof Retrain>, actorId?: string) => {
  const e = actorId ? await load(id, actorId) : await prisma.lmsEnrollment.findUniqueOrThrow({ where: { id }, include: { course: { select: { title: true, code: true } } } });
  if (isOpen(e.status)) throw Conflict('This training is already open');
  await startNewCycle(id, { dueDate: input.due_date, reason: input.reason, userId: actorId });
  await notify({ userId: e.userId, type: 'TASK_ASSIGNED', title: `Retraining: ${e.course.title}`, body: `${input.reason}${input.due_date ? ` · due ${input.due_date.toISOString().slice(0, 10)}` : ''}`, entityType: 'LmsEnrollment', entityId: id }).catch(() => undefined);
  return { ok: true };
};

/** Everything that happened to one assignment, newest first. */
export const assignmentHistory = async (id: string, viewerId: string) => {
  const e = await load(id, viewerId);
  const [trail, attempts, records] = await Promise.all([
    prisma.auditTrailEntry.findMany({ where: { entityType: 'LmsEnrollment', entityId: id }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prisma.lmsAssessmentAttempt.findMany({ where: { enrollmentId: id }, orderBy: { startedAt: 'desc' }, include: { assessment: { select: { title: true } } } }),
    prisma.lmsTrainingRecord.findMany({ where: { enrollmentId: id }, orderBy: { completedAt: 'desc' } }),
  ]);
  const names = await userNames([...trail.map((t) => t.userId), e.assignedById]);
  return {
    assigned_by_name: e.assignedById ? names.get(e.assignedById) ?? null : null,
    trail: trail.map((t) => ({ id: t.id, at: t.createdAt, by: t.userId ? names.get(t.userId) ?? null : 'System', action: t.action, field: t.field, old_value: t.oldValue, new_value: t.newValue, reason: t.reason })),
    attempts: attempts.map((a) => ({ id: a.id, title: a.assessment.title, attempt_no: a.attemptNo, status: a.status, score: a.score, passed: a.passed, started_at: a.startedAt, submitted_at: a.submittedAt })),
    earlier: records.map((r) => ({ id: r.id, record_no: r.recordNo, cycle: r.cycle, completed_at: r.completedAt, score: r.score, expires_at: r.expiresAt })),
  };
};
