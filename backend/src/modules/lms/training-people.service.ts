/** Training management, part 3: job descriptions, induction, the employee training file, the team view and "what do I have to do". */
import type { LmsInductionItem, LmsJobDescription } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Conflict, NotFound } from '../../lib/httpError';
import { assertOtherPerson, nextNumber, refuse, signedChange, verifySigner } from '../../lib/lims-kit';
import { userNames } from '../../lib/record-lookups';
import { getEffectivePermissionKeys } from '../../middleware/permissions';
import { notify } from '../escalation/notify';
import { enrollIfAbsent, latestPublished } from './lms-assign.service';
import { assertMayReadFile, assertVisible, peopleCards, visiblePeople } from './training-assign.service';
import { DAY, OPEN_STATUSES, PERM, isOpen, isOverdue, shownStatus, validUntil } from './training.rules';
import type { In, InductionStart, JobBody, PeopleQuery, Signed, TemplateBody } from './training.schema';

const deptNames = async (ids: (string | null)[]) =>
  new Map((await prisma.department.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((d) => [d.id, d.name]));

/** Assign the current version of each course; courses with no published version are left out. */
const assignCourses = async (courseIds: string[], curriculumIds: string[], userIds: string[], dueDate: Date | null, actorId: string, sourceRef: string) => {
  const linked = curriculumIds.length ? await prisma.lmsCurriculumCourse.findMany({ where: { curriculumId: { in: curriculumIds }, curriculum: { isDeleted: false } }, select: { courseId: true } }) : [];
  let assigned = 0;
  for (const cid of new Set([...courseIds, ...linked.map((l) => l.courseId)])) {
    const course = await latestPublished(cid).catch(() => null);
    if (!course) continue;
    for (const u of userIds) if (await enrollIfAbsent(course, u, 'DIRECT', { dueDate, assignedById: actorId, sourceRef })) assigned += 1;
  }
  return assigned;
};

// ─────────────────────────── Job descriptions ───────────────────────────

const jobOut = (j: LmsJobDescription, names: Map<string, string>, depts: Map<string, string>, counts = { accepted: 0, waiting: 0 }) => ({
  id: j.id, code: j.code, version: j.version, is_latest_version: j.isLatestVersion, title: j.title, department_id: j.departmentId, department_name: j.departmentId ? depts.get(j.departmentId) ?? null : null, reports_to: j.reportsTo, purpose: j.purpose,
  responsibilities: j.responsibilities, qualification: j.qualification, experience: j.experience, course_ids: j.courseIds, curriculum_ids: j.curriculumIds, due_within_days: j.dueWithinDays, status: j.status,
  created_by_id: j.createdById, created_by_name: j.createdById ? names.get(j.createdById) ?? null : null, approved_by_name: j.approvedById ? names.get(j.approvedById) ?? null : null, approved_at: j.approvedAt, ...counts,
});
const jobRow = async (id: string) => {
  const j = await prisma.lmsJobDescription.findUnique({ where: { id } });
  if (!j) throw NotFound('Job description not found');
  return j;
};
const jobData = (b: In<typeof JobBody>) => ({
  title: b.title, departmentId: b.department_id, reportsTo: b.reports_to, purpose: b.purpose, responsibilities: b.responsibilities, qualification: b.qualification, experience: b.experience, courseIds: b.course_ids, curriculumIds: b.curriculum_ids, dueWithinDays: b.due_within_days,
});

export const listJobs = async () => {
  const rows = await prisma.lmsJobDescription.findMany({ where: { status: { not: 'SUPERSEDED' } }, orderBy: [{ title: 'asc' }, { version: 'desc' }] });
  const [names, depts, held] = await Promise.all([
    userNames(rows.flatMap((r) => [r.createdById, r.approvedById])), deptNames(rows.map((r) => r.departmentId)),
    prisma.lmsJobAssignment.groupBy({ by: ['jobId', 'status'], where: { status: { in: ['ASSIGNED', 'ACCEPTED'] } }, _count: true }),
  ]);
  const n = (id: string, s: string) => held.find((h) => h.jobId === id && h.status === s)?._count ?? 0;
  return { data: rows.map((r) => jobOut(r, names, depts, { accepted: n(r.id, 'ACCEPTED'), waiting: n(r.id, 'ASSIGNED') })) };
};

/** Set-up staff see everyone who holds it; a holder sees the text and their own line. */
export const getJob = async (id: string, viewerId: string) => {
  const j = await jobRow(id);
  const keys = await getEffectivePermissionKeys(viewerId);
  const staff = keys.has(PERM.assignments) || keys.has(PERM.setUp);
  const all = await prisma.lmsJobAssignment.findMany({ where: { jobId: id }, orderBy: { assignedAt: 'desc' } });
  if (!staff && !all.some((a) => a.userId === viewerId)) throw NotFound('Job description not found');
  const allowed = staff ? await visiblePeople(viewerId) : [viewerId];
  const shown = allowed ? all.filter((a) => allowed.includes(a.userId)) : all;
  const [names, depts, people, courses, curricula, versions] = await Promise.all([
    userNames([j.createdById, j.approvedById]), deptNames([j.departmentId]), peopleCards(shown.map((a) => a.userId)),
    prisma.lmsCourse.findMany({ where: { id: { in: j.courseIds } }, select: { id: true, code: true, title: true } }), prisma.lmsCurriculum.findMany({ where: { id: { in: j.curriculumIds } }, select: { id: true, code: true, title: true } }),
    prisma.lmsJobDescription.findMany({ where: { code: j.code }, orderBy: { version: 'desc' }, select: { id: true, version: true, status: true, approvedAt: true } }),
  ]);
  return {
    ...jobOut(j, names, depts, { accepted: all.filter((a) => a.status === 'ACCEPTED').length, waiting: all.filter((a) => a.status === 'ASSIGNED').length }), courses, curricula,
    versions: versions.map((v) => ({ id: v.id, version: v.version, status: v.status, approved_at: v.approvedAt })),
    holders: shown.map((a) => ({ id: a.id, user_id: a.userId, person: people.get(a.userId) ?? null, status: a.status, assigned_at: a.assignedAt, accepted_at: a.acceptedAt, ended_at: a.endedAt, end_reason: a.endReason, is_me: a.userId === viewerId })),
  };
};

export const createJob = async (b: In<typeof JobBody>, actorId: string) => {
  const j = await prisma.lmsJobDescription.create({ data: { ...jobData(b), code: await nextNumber('JD'), createdById: actorId } });
  return getJob(j.id, actorId);
};
export const updateJob = async (id: string, b: In<typeof JobBody>, actorId: string) => {
  const n = await prisma.lmsJobDescription.updateMany({ where: { id, status: 'DRAFT' }, data: { ...jobData(b), createdById: actorId } });
  if (!n.count) { await jobRow(id); throw Conflict('An approved job description cannot be edited. Start a new version.'); }
  return getJob(id, actorId);
};
export const newJobVersion = async (id: string, actorId: string) => {
  const j = await jobRow(id);
  if (j.status !== 'APPROVED') throw Conflict('Only an approved job description can get a new version');
  const open = await prisma.lmsJobDescription.findFirst({ where: { code: j.code, status: 'DRAFT' } });
  if (open) return getJob(open.id, actorId);
  const { id: _i, createdAt: _c, updatedAt: _u, ...copy } = j;
  const n = await prisma.lmsJobDescription.create({ data: { ...copy, version: j.version + 1, isLatestVersion: false, status: 'DRAFT', createdById: actorId, approvedById: null, approvedAt: null, signatureId: null } });
  return getJob(n.id, actorId);
};

/** Approving a new version asks everyone who held the old one to accept the new one. */
export const approveJob = async (id: string, input: In<typeof Signed>, actorId: string) => {
  const j = await jobRow(id);
  if (j.status !== 'DRAFT') throw Conflict('Only a draft can be approved');
  assertOtherPerson(actorId, [j.createdById], 'OWN_DRAFT', 'You cannot approve a job description that you wrote or changed last.');
  const sign = { entityType: 'LmsJobDescription', entityId: id, meaning: 'Approved', reason: input.reason };
  const signer = await verifySigner({ ...sign, credential: input.credential }, actorId);
  const { result: holders, signatureId } = await signedChange(sign, signer, async (tx) => {
    const n = await tx.lmsJobDescription.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'APPROVED', isLatestVersion: true, approvedById: actorId, approvedAt: new Date() } });
    if (!n.count) throw Conflict('Only a draft can be approved');
    const older = await tx.lmsJobDescription.findMany({ where: { code: j.code, id: { not: id }, status: 'APPROVED' }, select: { id: true } });
    const held = await tx.lmsJobAssignment.findMany({ where: { jobId: { in: older.map((o) => o.id) }, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, select: { userId: true } });
    await tx.lmsJobDescription.updateMany({ where: { id: { in: older.map((o) => o.id) } }, data: { status: 'SUPERSEDED', isLatestVersion: false } });
    await tx.lmsJobAssignment.updateMany({ where: { jobId: { in: older.map((o) => o.id) }, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, data: { status: 'ENDED', endedAt: new Date(), endReason: `Replaced by version ${j.version}` } });
    return [...new Set(held.map((h) => h.userId))];
  });
  await prisma.lmsJobDescription.update({ where: { id }, data: { signatureId } });
  if (holders.length) await giveJob(id, holders, actorId);
  return getJob(id, actorId);
};
export const retireJob = async (id: string, reason: string, actorId: string) => {
  const j = await jobRow(id);
  if (j.status !== 'APPROVED') throw Conflict('Only an approved job description can be retired');
  await prisma.$transaction([
    prisma.lmsJobDescription.update({ where: { id }, data: { status: 'RETIRED' } }),
    prisma.lmsJobAssignment.updateMany({ where: { jobId: id, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, data: { status: 'ENDED', endedAt: new Date(), endReason: reason } }),
  ]);
  return getJob(id, actorId);
};

const giveJob = async (id: string, userIds: string[], actorId: string) => {
  const j = await jobRow(id);
  if (j.status !== 'APPROVED') throw Conflict('Approve the job description before giving it to people');
  const have = new Set((await prisma.lmsJobAssignment.findMany({ where: { jobId: id, userId: { in: userIds }, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, select: { userId: true } })).map((a) => a.userId));
  const fresh = userIds.filter((u) => !have.has(u));
  for (const userId of fresh) {
    const a = await prisma.lmsJobAssignment.create({ data: { jobId: id, userId, assignedById: actorId } });
    await notify({ userId, type: 'TASK_ASSIGNED', title: `Read and accept your job description: ${j.title}`, body: `${j.code} version ${j.version}`, entityType: 'LmsJobAssignment', entityId: a.id }).catch(() => undefined);
  }
  const courses = await assignCourses(j.courseIds, j.curriculumIds, fresh, new Date(Date.now() + j.dueWithinDays * DAY), actorId, id);
  return { given: fresh.length, already: userIds.length - fresh.length, courses_assigned: courses };
};
export const assignJob = async (id: string, userIds: string[], actorId: string) => {
  await assertVisible(actorId, userIds);
  return giveJob(id, userIds, actorId);
};
export const acceptJob = async (assignmentId: string, input: In<typeof Signed>, userId: string) => {
  const a = await prisma.lmsJobAssignment.findUnique({ where: { id: assignmentId } });
  if (!a || a.userId !== userId) throw NotFound('Job description not found');
  if (a.status !== 'ASSIGNED') throw Conflict('This job description is not waiting for you');
  const sign = { entityType: 'LmsJobAssignment', entityId: assignmentId, meaning: 'Read, understood and accepted', reason: input.reason };
  const signer = await verifySigner({ ...sign, credential: input.credential }, userId);
  const { signatureId } = await signedChange(sign, signer, async (tx) => {
    const n = await tx.lmsJobAssignment.updateMany({ where: { id: assignmentId, status: 'ASSIGNED' }, data: { status: 'ACCEPTED', acceptedAt: new Date() } });
    if (!n.count) throw Conflict('This job description is not waiting for you');
  });
  await prisma.lmsJobAssignment.update({ where: { id: assignmentId }, data: { signatureId } });
  return { ok: true };
};
export const endJob = async (assignmentId: string, reason: string, actorId: string) => {
  const a = await prisma.lmsJobAssignment.findUnique({ where: { id: assignmentId } });
  if (!a) throw NotFound('Assignment not found');
  await assertVisible(actorId, [a.userId]);
  if (a.status === 'ENDED') throw Conflict('Already ended');
  await prisma.lmsJobAssignment.update({ where: { id: assignmentId }, data: { status: 'ENDED', endedAt: new Date(), endReason: reason } });
  return { ok: true };
};

// ─────────────────────────── Induction ───────────────────────────

interface TemplateItem { title: string; area: string | null; course_id: string | null }
export const listTemplates = async () => {
  const rows = await prisma.lmsInductionTemplate.findMany({ orderBy: { name: 'asc' } });
  const depts = await deptNames(rows.map((r) => r.departmentId));
  return { data: rows.map((r) => ({ id: r.id, name: r.name, department_id: r.departmentId, department_name: r.departmentId ? depts.get(r.departmentId) ?? null : null, is_active: r.isActive, items: r.items as unknown as TemplateItem[] })) };
};
export const saveTemplate = async (id: string | null, b: In<typeof TemplateBody>, actorId: string) => {
  const data = { name: b.name, departmentId: b.department_id, isActive: b.is_active, items: b.items };
  if (id && !(await prisma.lmsInductionTemplate.findUnique({ where: { id } }))) throw NotFound('Template not found');
  const t = id ? await prisma.lmsInductionTemplate.update({ where: { id }, data }) : await prisma.lmsInductionTemplate.create({ data: { ...data, createdById: actorId } });
  return { id: t.id };
};

export const startInduction = async (b: In<typeof InductionStart>, actorId: string) => {
  await assertVisible(actorId, [b.user_id]);
  const t = await prisma.lmsInductionTemplate.findFirst({ where: { id: b.template_id, isActive: true } });
  if (!t) throw NotFound('Template not found');
  if (await prisma.lmsInduction.count({ where: { userId: b.user_id, status: 'IN_PROGRESS' } })) throw Conflict('This person already has an induction in progress');
  const items = t.items as unknown as TemplateItem[];
  const i = await prisma.lmsInduction.create({
    data: { inductionNo: await nextNumber('IND', { perYear: true }), userId: b.user_id, templateName: t.name, dueDate: b.due_date, createdById: actorId, items: { create: items.map((x, seq) => ({ seq: seq + 1, title: x.title, area: x.area, courseId: x.course_id })) } },
  });
  await assignCourses(items.map((x) => x.course_id).filter((x): x is string => !!x), [], [b.user_id], b.due_date, actorId, i.id);
  await notify({ userId: b.user_id, type: 'TASK_ASSIGNED', title: 'Your induction has started', body: `${i.inductionNo} · ${items.length} items`, entityType: 'LmsInduction', entityId: i.id }).catch(() => undefined);
  return getInduction(i.id, actorId);
};

/** An item with a course is done when any version of that course is completed; the others are ticked off by the person who conducted them. */
const itemsOut = async (userId: string, items: LmsInductionItem[]) => {
  const linked = await prisma.lmsCourse.findMany({ where: { id: { in: items.map((i) => i.courseId).filter((x): x is string => !!x) } }, select: { id: true, code: true } });
  const done = linked.length ? await prisma.lmsEnrollment.findMany({ where: { userId, status: { in: ['COMPLETED', 'WAIVED'] }, course: { code: { in: linked.map((c) => c.code) } } }, select: { completedAt: true, course: { select: { code: true } } } }) : [];
  const names = await userNames(items.map((i) => i.doneById));
  return items.sort((a, b) => a.seq - b.seq).map((i) => {
    const code = linked.find((c) => c.id === i.courseId)?.code;
    const e = code ? done.find((d) => d.course.code === code) : undefined;
    return {
      id: i.id, seq: i.seq, title: i.title, area: i.area, course_id: i.courseId, done: i.courseId ? !!e : !!i.doneAt, done_at: i.courseId ? e?.completedAt ?? null : i.doneAt, done_by_name: i.doneById ? names.get(i.doneById) ?? null : null,
      remarks: i.remarks, acknowledged_at: i.acknowledgedAt, needs_acknowledgement: !i.courseId && !!i.doneAt && !i.acknowledgedAt,
    };
  });
};
const inductionRow = async (id: string) => {
  const i = await prisma.lmsInduction.findUnique({ where: { id }, include: { items: true } });
  if (!i) throw NotFound('Induction not found');
  return i;
};
export const getInduction = async (id: string, viewerId: string) => {
  const i = await inductionRow(id);
  const mine = i.userId === viewerId;
  const keys = await getEffectivePermissionKeys(viewerId);
  if (!mine) {
    if (!keys.has(PERM.assignments) && !keys.has(PERM.assign)) throw NotFound('Induction not found');
    await assertVisible(viewerId, [i.userId]);
  }
  const [people, items, names] = await Promise.all([peopleCards([i.userId]), itemsOut(i.userId, i.items), userNames([i.completedById])]);
  const left = items.filter((x) => !x.done || x.needs_acknowledgement).length;
  return {
    id: i.id, induction_no: i.inductionNo, user_id: i.userId, person: people.get(i.userId) ?? null, template_name: i.templateName, due_date: i.dueDate, status: i.status, created_at: i.createdAt, completed_at: i.completedAt,
    completed_by_name: i.completedById ? names.get(i.completedById) ?? null : null, items, left, is_mine: mine,
    can: { conduct: i.status === 'IN_PROGRESS' && !mine && keys.has(PERM.assign), complete: i.status === 'IN_PROGRESS' && !mine && keys.has(PERM.assign) && left === 0 },
  };
};
export const listInductions = async (viewerId: string) => {
  const allowed = await visiblePeople(viewerId);
  const rows = await prisma.lmsInduction.findMany({ where: allowed ? { userId: { in: allowed } } : {}, include: { items: true }, orderBy: [{ status: 'desc' }, { createdAt: 'desc' }], take: 300 });
  const people = await peopleCards(rows.map((r) => r.userId));
  const data = [];
  for (const r of rows) {
    const items = await itemsOut(r.userId, r.items);
    data.push({ id: r.id, induction_no: r.inductionNo, user_id: r.userId, person: people.get(r.userId) ?? null, template_name: r.templateName, due_date: r.dueDate, status: r.status, total: items.length, done: items.filter((x) => x.done && !x.needs_acknowledgement).length, overdue: r.status === 'IN_PROGRESS' && !!r.dueDate && r.dueDate.getTime() < Date.now() });
  }
  return { data };
};
export const conductItem = async (id: string, itemId: string, remarks: string | null, actorId: string) => {
  const i = await inductionRow(id);
  await assertVisible(actorId, [i.userId]);
  assertOtherPerson(actorId, [i.userId], 'OWN_INDUCTION', 'The person being inducted cannot tick off their own items.');
  const n = await prisma.lmsInductionItem.updateMany({ where: { id: itemId, inductionId: id, doneAt: null, courseId: null, induction: { status: 'IN_PROGRESS' } }, data: { doneAt: new Date(), doneById: actorId, remarks } });
  if (!n.count) throw Conflict('This item is already done, or is completed through its course');
  return getInduction(id, actorId);
};
export const acknowledgeItems = async (id: string, userId: string) => {
  const i = await inductionRow(id);
  if (i.userId !== userId) throw NotFound('Induction not found');
  await prisma.lmsInductionItem.updateMany({ where: { inductionId: id, doneAt: { not: null }, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
  return getInduction(id, userId);
};
export const completeInduction = async (id: string, input: In<typeof Signed>, actorId: string) => {
  const view = await getInduction(id, actorId);
  if (view.status !== 'IN_PROGRESS') throw Conflict('This induction is already complete');
  assertOtherPerson(actorId, [view.user_id], 'OWN_INDUCTION', 'You cannot complete your own induction.');
  if (view.left) throw refuse('ITEMS_LEFT', `${view.left} items are not done or not acknowledged yet.`, 409);
  const sign = { entityType: 'LmsInduction', entityId: id, meaning: 'Induction completed', reason: input.reason };
  const signer = await verifySigner({ ...sign, credential: input.credential }, actorId);
  const { signatureId } = await signedChange(sign, signer, async (tx) => {
    const n = await tx.lmsInduction.updateMany({ where: { id, status: 'IN_PROGRESS' }, data: { status: 'COMPLETED', completedAt: new Date(), completedById: actorId } });
    if (!n.count) throw Conflict('This induction is already complete');
  });
  await prisma.lmsInduction.update({ where: { id }, data: { signatureId } });
  return getInduction(id, actorId);
};

// ─────────────────────────── Team view and training file ───────────────────────────

/** "team" = people who report to the viewer. "all" needs the reports permission, and stays within the viewer's sites. */
export const listPeople = async (f: In<typeof PeopleQuery>, viewerId: string) => {
  const mayAll = (await getEffectivePermissionKeys(viewerId)).has(PERM.report);
  const all = f.scope === 'all' && mayAll;
  const allowed = all ? await visiblePeople(viewerId) : null;
  const where = {
    isActive: true, ...(all ? (allowed ? { id: { in: allowed } } : {}) : { managerId: viewerId }), ...(f.department_id ? { departmentId: f.department_id } : {}),
    ...(f.q ? { OR: [{ name: { contains: f.q, mode: 'insensitive' as const } }, { employeeId: { contains: f.q, mode: 'insensitive' as const } }] } : {}),
  };
  const [users, total] = await Promise.all([
    prisma.user.findMany({ where, orderBy: { name: 'asc' }, skip: (f.page - 1) * f.page_size, take: f.page_size, select: { id: true, name: true, employeeId: true, designation: true, department: { select: { name: true } } } }),
    prisma.user.count({ where }),
  ]);
  const ids = users.map((u) => u.id);
  const [enr, jobs, inductions] = await Promise.all([
    prisma.lmsEnrollment.findMany({ where: { userId: { in: ids }, course: { isDeleted: false } }, select: { userId: true, status: true, dueDate: true, completedAt: true } }),
    prisma.lmsJobAssignment.findMany({ where: { userId: { in: ids }, status: { in: ['ASSIGNED', 'ACCEPTED'] } }, select: { userId: true, status: true, job: { select: { title: true } } } }),
    prisma.lmsInduction.findMany({ where: { userId: { in: ids }, status: 'IN_PROGRESS' }, select: { userId: true } }),
  ]);
  return {
    total, page: f.page, page_size: f.page_size, may_see_all: mayAll,
    data: users.map((u) => {
      const mine = enr.filter((e) => e.userId === u.id && e.status !== 'WAIVED');
      const done = mine.filter((e) => e.status === 'COMPLETED');
      const job = jobs.filter((j) => j.userId === u.id);
      return {
        user_id: u.id, name: u.name, employee_id: u.employeeId, designation: u.designation, department: u.department?.name ?? null, assigned: mine.length, completed: done.length, open: mine.filter((e) => isOpen(e.status)).length, overdue: mine.filter((e) => isOverdue(e)).length,
        percent: mine.length ? Math.round((done.length / mine.length) * 100) : null, last_completed_at: done.reduce<Date | null>((m, e) => (e.completedAt && (!m || e.completedAt > m) ? e.completedAt : m), null),
        job: job.length ? { title: job.map((j) => j.job.title).join(', '), accepted: job.every((j) => j.status === 'ACCEPTED') } : null, in_induction: inductions.some((i) => i.userId === u.id),
      };
    }),
  };
};

/** Everything an inspector asks to see about one person's training, on one page. */
export const trainingFile = async (userId: string, viewerId: string) => {
  await assertMayReadFile(viewerId, userId);
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, name: true, employeeId: true, designation: true, joinDate: true, department: { select: { name: true } }, site: { select: { name: true } }, manager: { select: { name: true } } } });
  const now = new Date();
  const [enr, records, jobs, inductions, ojt, sessions, trainer, checks, certs] = await Promise.all([
    prisma.lmsEnrollment.findMany({ where: { userId, course: { isDeleted: false } }, include: { course: { select: { code: true, title: true, type: true, validityMonths: true } } }, orderBy: { assignedAt: 'desc' } }),
    prisma.lmsTrainingRecord.findMany({ where: { userId }, orderBy: { completedAt: 'desc' } }),
    prisma.lmsJobAssignment.findMany({ where: { userId }, include: { job: { select: { id: true, code: true, version: true, title: true } } }, orderBy: { assignedAt: 'desc' } }),
    prisma.lmsInduction.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
    prisma.lmsOjtQualification.findMany({ where: { userId }, include: { task: { select: { title: true } } }, orderBy: { createdAt: 'desc' } }),
    prisma.lmsSessionAttendance.findMany({ where: { userId, session: { isDeleted: false, status: { not: 'CANCELLED' } } }, include: { session: { select: { id: true, sessionNo: true, title: true, startsAt: true, trainerId: true, status: true } } }, orderBy: { session: { startsAt: 'desc' } } }),
    prisma.lmsTrainer.findUnique({ where: { userId } }),
    prisma.lmsEffectivenessCheck.findMany({ where: { userId, status: { not: 'PENDING' } }, orderBy: { evaluatedAt: 'desc' } }),
    prisma.lmsCertificate.findMany({ where: { userId }, select: { id: true, serial: true } }),
  ]);
  const trainers = new Map((await prisma.lmsTrainer.findMany({ where: { id: { in: sessions.map((s) => s.session.trainerId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  const titles = new Map((await prisma.lmsCourse.findMany({ where: { id: { in: checks.map((c) => c.courseId) } }, select: { id: true, title: true } })).map((c) => [c.id, c.title]));
  const names = await userNames([...enr.map((e) => e.waivedById), ...records.map((r) => r.verifiedById), ...inductions.map((i) => i.completedById), ...checks.map((c) => c.evaluatedById)]);
  const serial = new Map(certs.map((c) => [c.id, c.serial]));
  const who = (x: string | null) => (x ? names.get(x) ?? null : null);
  const counted = enr.filter((e) => e.status !== 'WAIVED');
  return {
    as_of: now,
    person: { id: u.id, name: u.name, employee_id: u.employeeId, designation: u.designation, department: u.department?.name ?? null, site: u.site?.name ?? null, manager: u.manager?.name ?? null, join_date: u.joinDate },
    summary: { assigned: counted.length, completed: counted.filter((e) => e.status === 'COMPLETED').length, open: counted.filter((e) => isOpen(e.status)).length, overdue: counted.filter((e) => isOverdue(e, now)).length, hours_external: records.filter((r) => r.origin === 'EXTERNAL' && r.status === 'VERIFIED').reduce((n, r) => n + (r.hours ?? 0), 0) },
    jobs: jobs.map((a) => ({ id: a.id, job_id: a.job.id, code: a.job.code, version: a.job.version, title: a.job.title, status: a.status, assigned_at: a.assignedAt, accepted_at: a.acceptedAt, ended_at: a.endedAt, end_reason: a.endReason })),
    inductions: inductions.map((i) => ({ id: i.id, induction_no: i.inductionNo, name: i.templateName, status: i.status, completed_at: i.completedAt, completed_by_name: who(i.completedById) })),
    courses: enr.map((e) => ({
      id: e.id, code: e.course.code, title: e.course.title, type: e.course.type, version: e.courseVersion, status: shownStatus(e, now), assigned_at: e.assignedAt, due_date: e.dueDate, completed_at: e.completedAt, score: e.score,
      valid_until: e.completedAt ? validUntil(e.completedAt, e.course.validityMonths) : null, certificate_id: e.certificateId, certificate: e.certificateId ? serial.get(e.certificateId) ?? null : null, waiver_reason: e.waiverReason, waived_by_name: who(e.waivedById),
    })),
    earlier: records.filter((r) => r.origin === 'CYCLE').map((r) => ({ id: r.id, record_no: r.recordNo, code: r.courseCode, title: r.title, version: r.courseVersion, cycle: r.cycle, completed_at: r.completedAt, score: r.score, valid_until: r.expiresAt })),
    external: records.filter((r) => r.origin === 'EXTERNAL').map((r) => ({ id: r.id, record_no: r.recordNo, title: r.title, provider: r.provider, completed_at: r.completedAt, hours: r.hours, score: r.score, valid_until: r.expiresAt, status: r.status, verified_by_name: who(r.verifiedById) })),
    sessions: sessions.map((s) => ({ id: s.session.id, session_no: s.session.sessionNo, title: s.session.title, starts_at: s.session.startsAt, trainer: s.session.trainerId ? trainers.get(s.session.trainerId) ?? null : null, status: s.status, score: s.score })),
    on_the_job: ojt.map((q) => ({ id: q.id, qualification_no: q.qualificationNo, title: q.task.title, status: q.status, qualified_at: q.qualifiedAt, expires_at: q.expiresAt })),
    effectiveness: checks.map((c) => ({ id: c.id, check_no: c.checkNo, title: titles.get(c.courseId) ?? '', status: c.status, method: c.method, evaluated_at: c.evaluatedAt, evaluated_by_name: who(c.evaluatedById) })),
    trainer: trainer ? { trainer_no: trainer.trainerNo, status: trainer.status, valid_until: trainer.validUntil } : null,
  };
};

// ─────────────────────────── What do I have to do ───────────────────────────

export type TodoKind = 'JOB' | 'INDUCTION' | 'COURSE' | 'SESSION' | 'FEEDBACK' | 'EVALUATE';
export const myTodo = async (userId: string) => {
  const now = new Date();
  const [jobs, induction, courses, sessions, feedback, checks, trainer] = await Promise.all([
    prisma.lmsJobAssignment.findMany({ where: { userId, status: 'ASSIGNED' }, include: { job: { select: { title: true, code: true, version: true } } } }),
    prisma.lmsInduction.findMany({ where: { userId, status: 'IN_PROGRESS' }, include: { items: true } }),
    prisma.lmsEnrollment.findMany({ where: { userId, status: { in: [...OPEN_STATUSES] }, course: { isDeleted: false } }, include: { course: { select: { title: true, code: true, type: true, estimatedMinutes: true } } }, orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }] }),
    prisma.lmsSessionAttendance.findMany({ where: { userId, status: 'REGISTERED', session: { status: 'SCHEDULED', isDeleted: false, startsAt: { gte: new Date(now.getTime() - DAY) } } }, include: { session: true }, orderBy: { session: { startsAt: 'asc' } } }),
    prisma.lmsSessionAttendance.findMany({ where: { userId, status: 'ATTENDED', feedbackAt: null, session: { status: 'COMPLETED', isDeleted: false, closedAt: { gte: new Date(now.getTime() - 60 * DAY) } } }, include: { session: true } }),
    prisma.lmsEffectivenessCheck.findMany({ where: { evaluatorId: userId, status: 'PENDING', dueDate: { lte: new Date(now.getTime() + 7 * DAY) } }, orderBy: { dueDate: 'asc' } }),
    prisma.lmsTrainer.findUnique({ where: { userId } }),
  ]);
  const teaching = trainer ? await prisma.lmsClassroomSession.findMany({ where: { trainerId: trainer.id, status: 'SCHEDULED', isDeleted: false }, orderBy: { startsAt: 'asc' }, take: 10 }) : [];
  const [people, titles] = await Promise.all([peopleCards(checks.map((c) => c.userId)), prisma.lmsCourse.findMany({ where: { id: { in: checks.map((c) => c.courseId) } }, select: { id: true, title: true } })]);
  const items: { kind: TodoKind; id: string; title: string; detail: string; due: Date | null; late: boolean; progress: number | null; to: string }[] = [
    ...jobs.map((a) => ({ kind: 'JOB' as const, id: a.id, title: `Accept your job description: ${a.job.title}`, detail: `${a.job.code} · version ${a.job.version}`, due: null, late: false, progress: null, to: `/lms/people/jobs/${a.jobId}` })),
    ...induction.map((i) => {
      const waiting = i.items.filter((x) => x.doneAt && !x.acknowledgedAt).length;
      return { kind: 'INDUCTION' as const, id: i.id, title: `Induction: ${i.templateName}`, detail: waiting ? `${waiting} ${waiting === 1 ? 'item needs' : 'items need'} your acknowledgement` : 'In progress', due: i.dueDate, late: !!i.dueDate && i.dueDate < now, progress: null, to: `/lms/people/inductions/${i.id}` };
    }),
    ...courses.map((e) => ({ kind: 'COURSE' as const, id: e.id, title: e.course.title, detail: `${e.course.code}${e.course.estimatedMinutes ? ` · ${e.course.estimatedMinutes} min` : ''}`, due: e.dueDate, late: isOverdue(e, now), progress: e.progressPct, to: `/lms/learn/${e.id}` })),
    ...feedback.map((a) => ({ kind: 'FEEDBACK' as const, id: a.id, title: `Give feedback: ${a.session.title}`, detail: a.session.sessionNo ?? '', due: null, late: false, progress: null, to: `/lms/classroom/sessions/${a.sessionId}` })),
    ...checks.map((c) => ({ kind: 'EVALUATE' as const, id: c.id, title: `Check effectiveness: ${titles.find((t) => t.id === c.courseId)?.title ?? 'training'}`, detail: `${c.checkNo} · ${people.get(c.userId)?.name ?? ''}`, due: c.dueDate, late: c.dueDate < now, progress: null, to: `/lms/planning/effectiveness?check=${c.id}` })),
  ];
  // Late first, then by due date, then what has no date.
  items.sort((a, b) => Number(b.late) - Number(a.late) || (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity) || 0);
  const session = (s: { id: string; title: string; sessionNo: string | null; startsAt: Date; endsAt: Date | null; location: string | null; mode: string; meetingUrl: string | null }, role: 'PARTICIPANT' | 'TRAINER') => ({ id: s.id, title: s.title, session_no: s.sessionNo, starts_at: s.startsAt, ends_at: s.endsAt, location: s.location, mode: s.mode, meeting_url: s.meetingUrl, role });
  return {
    items, late: items.filter((i) => i.late).length, sessions: [...sessions.map((a) => session(a.session, 'PARTICIPANT')), ...teaching.map((s) => session(s, 'TRAINER'))].sort((a, b) => a.starts_at.getTime() - b.starts_at.getTime()),
    team: await prisma.user.count({ where: { managerId: userId, isActive: true } }),
  };
};
