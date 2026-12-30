/** Training management, part 5: training requests, the annual plan, effectiveness checks and the follow-up rules of a course. */
import { prisma } from '../../lib/prisma';
import { BadRequest, Conflict, NotFound } from '../../lib/httpError';
import { assertOtherPerson, nextNumber, refuse, signedChange, verifySigner } from '../../lib/lims-kit';
import { describeTickets, lookupTickets, userNames } from '../../lib/record-lookups';
import { getEffectivePermissionKeys } from '../../middleware/permissions';
import { moduleActive } from '../../lib/modules/state';
import { notify } from '../escalation/notify';
import { enrollIfAbsent, latestPublished } from './lms-assign.service';
import { assertVisible, peopleCards, retrain, visiblePeople } from './training-assign.service';
import { DAY, PERM, itemLate } from './training.rules';
import type { CheckQuery, CheckResult, In, NeedBody, NeedDecision, NeedQuery, PlanBody, PlanItemBody, PlanItemPatch, RuleBody, Signed } from './training.schema';

const courseTitles = async (ids: (string | null)[]) =>
  new Map((await prisma.lmsCourse.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, code: true, title: true } })).map((c) => [c.id, c]));

// ─────────────────────────── Requests ───────────────────────────

export const listNeeds = async (f: In<typeof NeedQuery>, viewerId: string) => {
  const staff = (await getEffectivePermissionKeys(viewerId)).has(PERM.assignments);
  const rows = await prisma.lmsTrainingNeed.findMany({ where: { ...(f.status ? { status: f.status } : {}), ...(f.mine || !staff ? { requestedById: viewerId } : {}) }, orderBy: { createdAt: 'desc' }, take: 500 });
  const [names, courses, people, tickets] = await Promise.all([
    userNames(rows.flatMap((r) => [r.requestedById, r.decidedById])), courseTitles(rows.map((r) => r.courseId)), peopleCards(rows.flatMap((r) => r.userIds)), describeTickets(rows.map((r) => r.sourceId).filter((x): x is string => !!x)),
  ]);
  return {
    data: rows.map((r) => ({
      id: r.id, need_no: r.needNo, title: r.title, reason: r.reason, source: r.source, source_id: r.sourceId, source_number: r.sourceNumber, source_type: r.sourceId ? tickets.get(r.sourceId)?.type ?? null : null, course: r.courseId ? courses.get(r.courseId) ?? null : null, priority: r.priority, needed_by: r.neededBy, status: r.status,
      people: r.userIds.map((u) => people.get(u)?.name).filter(Boolean), requested_by_id: r.requestedById, requested_by_name: r.requestedById ? names.get(r.requestedById) ?? null : null, created_at: r.createdAt,
      decided_by_name: r.decidedById ? names.get(r.decidedById) ?? null : null, decided_at: r.decidedAt, decision_reason: r.decisionReason,
    })),
  };
};
export const createNeed = async (b: In<typeof NeedBody>, actorId: string) => {
  let sourceNumber: string | null = null;
  if (b.source === 'QUALITY_RECORD') {
    if (!b.source_id) throw BadRequest('Choose the quality record this comes from');
    // Only a record the person can read may be pointed at.
    const number = (await describeTickets([b.source_id])).get(b.source_id)?.number;
    const readable = number ? (await lookupTickets(actorId, number)).data.some((t) => t.id === b.source_id) : false;
    if (!readable) throw NotFound('Quality record not found');
    sourceNumber = number!;
  }
  if (b.user_ids.length && b.user_ids.some((u) => u !== actorId)) await assertVisible(actorId, b.user_ids);
  const n = await prisma.lmsTrainingNeed.create({
    data: { needNo: await nextNumber('TNI', { perYear: true }), title: b.title, reason: b.reason, source: b.source, sourceId: b.source === 'QUALITY_RECORD' ? b.source_id : null, sourceNumber, courseId: b.course_id, userIds: b.user_ids, priority: b.priority, neededBy: b.needed_by, requestedById: actorId },
  });
  return { id: n.id, need_no: n.needNo };
};
/** Approval assigns the course at once when both the course and the people are named. */
export const decideNeed = async (id: string, b: In<typeof NeedDecision>, actorId: string) => {
  const n = await prisma.lmsTrainingNeed.findUnique({ where: { id } });
  if (!n) throw NotFound('Request not found');
  assertOtherPerson(actorId, [n.requestedById], 'OWN_REQUEST', 'You cannot decide on your own request.');
  const course = b.approve && n.courseId && n.userIds.length ? await latestPublished(n.courseId) : null;
  if (course) await assertVisible(actorId, n.userIds);
  const done = await prisma.lmsTrainingNeed.updateMany({ where: { id, status: 'REQUESTED' }, data: { status: b.approve ? 'APPROVED' : 'REJECTED', decidedById: actorId, decidedAt: new Date(), decisionReason: b.reason } });
  if (!done.count) throw Conflict('This request is already decided');
  let assigned = 0;
  if (course) {
    for (const userId of n.userIds) {
      if (await enrollIfAbsent(course, userId, 'DIRECT', { dueDate: n.neededBy, assignedById: actorId, sourceRef: n.id })) { assigned += 1; continue; }
      // Already trained: a request is a reason to train again.
      const e = await prisma.lmsEnrollment.findUnique({ where: { courseId_userId_courseVersion: { courseId: course.id, userId, courseVersion: course.version } } });
      if (e && ['COMPLETED', 'FAILED', 'WAIVED'].includes(e.status)) { await retrain(e.id, { due_date: n.neededBy, reason: `${n.needNo}: ${n.title}` }, actorId); assigned += 1; }
    }
  }
  if (n.requestedById) await notify({ userId: n.requestedById, type: 'SYSTEM', title: `Training request ${b.approve ? 'approved' : 'rejected'}: ${n.title}`, body: b.reason, entityType: 'LmsTrainingNeed', entityId: id }).catch(() => undefined);
  return { ok: true, assigned };
};
export const closeNeed = async (id: string) => {
  const n = await prisma.lmsTrainingNeed.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'CLOSED', closedAt: new Date() } });
  if (!n.count) throw Conflict('Only an approved request can be closed');
  return { ok: true };
};

// ─────────────────────────── Annual plan ───────────────────────────

export const listPlans = async () => {
  const rows = await prisma.lmsAnnualPlan.findMany({ include: { items: { select: { status: true, month: true } } }, orderBy: [{ year: 'desc' }, { createdAt: 'desc' }] });
  const depts = new Map((await prisma.department.findMany({ where: { id: { in: rows.map((r) => r.departmentId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((d) => [d.id, d.name]));
  return { data: rows.map((p) => ({ id: p.id, plan_no: p.planNo, year: p.year, title: p.title, department_name: p.departmentId ? depts.get(p.departmentId) ?? null : null, status: p.status, total: p.items.filter((i) => i.status !== 'DROPPED').length, done: p.items.filter((i) => i.status === 'DONE').length, late: p.status === 'APPROVED' ? p.items.filter((i) => itemLate(i, p.year)).length : 0 })) };
};
const planRow = async (id: string) => {
  const p = await prisma.lmsAnnualPlan.findUnique({ where: { id }, include: { items: { orderBy: [{ month: 'asc' }, { createdAt: 'asc' }] } } });
  if (!p) throw NotFound('Plan not found');
  return p;
};
export const getPlan = async (id: string) => {
  const p = await planRow(id);
  const [courses, names, sessions, dept] = await Promise.all([
    courseTitles(p.items.map((i) => i.courseId)), userNames([p.createdById, p.approvedById]), prisma.lmsClassroomSession.findMany({ where: { id: { in: p.items.map((i) => i.sessionId).filter((x): x is string => !!x) } }, select: { id: true, sessionNo: true, startsAt: true } }),
    p.departmentId ? prisma.department.findUnique({ where: { id: p.departmentId }, select: { name: true } }) : null,
  ]);
  return {
    id: p.id, plan_no: p.planNo, year: p.year, title: p.title, department_name: dept?.name ?? null, status: p.status, created_by_id: p.createdById, created_by_name: p.createdById ? names.get(p.createdById) ?? null : null, approved_by_name: p.approvedById ? names.get(p.approvedById) ?? null : null, approved_at: p.approvedAt,
    items: p.items.map((i) => {
      const s = sessions.find((x) => x.id === i.sessionId);
      return { id: i.id, topic: i.topic, course: i.courseId ? courses.get(i.courseId) ?? null : null, audience: i.audience, month: i.month, status: i.status, late: p.status === 'APPROVED' && itemLate(i, p.year), session: s ? { id: s.id, session_no: s.sessionNo, starts_at: s.startsAt } : null, completed_on: i.completedOn, remarks: i.remarks };
    }),
  };
};
export const createPlan = async (b: In<typeof PlanBody>, actorId: string) => {
  const p = await prisma.lmsAnnualPlan.create({ data: { planNo: await nextNumber('ATP', { perYear: true }), year: b.year, title: b.title, departmentId: b.department_id, createdById: actorId } });
  return getPlan(p.id);
};
/** A topic can be added after approval too (needs change during the year); the audit trail shows when. */
export const addPlanItem = async (id: string, b: In<typeof PlanItemBody>) => {
  const p = await planRow(id);
  if (p.status === 'CLOSED') throw Conflict('This plan is closed');
  await prisma.lmsAnnualPlanItem.create({ data: { planId: id, topic: b.topic, courseId: b.course_id, needId: b.need_id, audience: b.audience, month: b.month, remarks: b.remarks } });
  return getPlan(id);
};
export const updatePlanItem = async (id: string, itemId: string, b: In<typeof PlanItemPatch>) => {
  const p = await planRow(id);
  const item = p.items.find((i) => i.id === itemId);
  if (!item) throw NotFound('Topic not found');
  if (p.status === 'CLOSED') throw Conflict('This plan is closed');
  if (b.status && b.status !== 'PLANNED' && p.status !== 'APPROVED') throw Conflict('Approve the plan before recording progress');
  const moved = (b.month !== undefined && b.month !== item.month) || b.status === 'DROPPED';
  if (p.status === 'APPROVED' && moved && !b.remarks) throw refuse('REMARKS_NEEDED', 'Say in the remarks why an approved topic is moved or dropped.');
  await prisma.lmsAnnualPlanItem.update({ where: { id: itemId }, data: { topic: b.topic, audience: b.audience, month: b.month, status: b.status, remarks: b.remarks, ...(b.status ? { completedOn: b.status === 'DONE' ? new Date() : null } : {}) } });
  return getPlan(id);
};
export const removePlanItem = async (id: string, itemId: string) => {
  const p = await planRow(id);
  if (p.status !== 'DRAFT') throw Conflict('A topic of an approved plan is dropped with a reason, not deleted');
  await prisma.lmsAnnualPlanItem.deleteMany({ where: { id: itemId, planId: id } });
  return getPlan(id);
};
export const approvePlan = async (id: string, input: In<typeof Signed>, actorId: string) => {
  const p = await planRow(id);
  if (p.status !== 'DRAFT') throw Conflict('Only a draft plan can be approved');
  if (!p.items.length) throw BadRequest('Add at least one topic first');
  assertOtherPerson(actorId, [p.createdById], 'OWN_PLAN', 'You cannot approve a plan that you prepared.');
  const sign = { entityType: 'LmsAnnualPlan', entityId: id, meaning: 'Approved', reason: input.reason };
  const signer = await verifySigner({ ...sign, credential: input.credential }, actorId);
  const { signatureId } = await signedChange(sign, signer, async (tx) => {
    const n = await tx.lmsAnnualPlan.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'APPROVED', approvedById: actorId, approvedAt: new Date() } });
    if (!n.count) throw Conflict('Only a draft plan can be approved');
  });
  await prisma.lmsAnnualPlan.update({ where: { id }, data: { signatureId } });
  return getPlan(id);
};
export const closePlan = async (id: string) => {
  const p = await planRow(id);
  if (p.status !== 'APPROVED') throw Conflict('Only an approved plan can be closed');
  const open = p.items.filter((i) => i.status === 'PLANNED').length;
  if (open) throw Conflict(`${open} topics are still planned. Mark them done or dropped first.`);
  await prisma.lmsAnnualPlan.update({ where: { id }, data: { status: 'CLOSED' } });
  return getPlan(id);
};

// ─────────────────────────── Effectiveness ───────────────────────────

export const listChecks = async (f: In<typeof CheckQuery>, viewerId: string) => {
  const keys = await getEffectivePermissionKeys(viewerId);
  const staff = keys.has(PERM.report) || keys.has(PERM.assign);
  const allowed = staff ? await visiblePeople(viewerId) : null;
  const rows = await prisma.lmsEffectivenessCheck.findMany({
    where: { ...(f.status ? { status: f.status } : {}), ...(f.mine || !staff ? { evaluatorId: viewerId } : allowed ? { userId: { in: allowed } } : {}) }, orderBy: [{ dueDate: 'asc' }], take: 500,
  });
  const [people, courses, names] = await Promise.all([peopleCards(rows.map((r) => r.userId)), courseTitles(rows.map((r) => r.courseId)), userNames(rows.flatMap((r) => [r.evaluatorId, r.evaluatedById]))]);
  return {
    data: rows.map((r) => ({
      id: r.id, check_no: r.checkNo, user_id: r.userId, person: people.get(r.userId) ?? null, course: courses.get(r.courseId) ?? null, due_date: r.dueDate, late: r.status === 'PENDING' && r.dueDate.getTime() < Date.now(), status: r.status, method: r.method, findings: r.findings,
      evaluator_name: r.evaluatorId ? names.get(r.evaluatorId) ?? null : null, evaluated_by_name: r.evaluatedById ? names.get(r.evaluatedById) ?? null : null, evaluated_at: r.evaluatedAt, can_evaluate: r.status === 'PENDING' && r.userId !== viewerId && (r.evaluatorId === viewerId || keys.has(PERM.assign)),
    })),
  };
};
export const recordCheck = async (id: string, b: In<typeof CheckResult>, actorId: string) => {
  const c = await prisma.lmsEffectivenessCheck.findUnique({ where: { id } });
  if (!c) throw NotFound('Check not found');
  if (c.evaluatorId !== actorId) {
    if (!(await getEffectivePermissionKeys(actorId)).has(PERM.assign)) throw NotFound('Check not found');
    await assertVisible(actorId, [c.userId]);
  }
  if (c.status !== 'PENDING') throw Conflict('This check is already recorded');
  assertOtherPerson(actorId, [c.userId], 'OWN_CHECK', 'You cannot check the effectiveness of your own training.');
  const status = b.effective ? 'EFFECTIVE' : 'NOT_EFFECTIVE';
  const sign = { entityType: 'LmsEffectivenessCheck', entityId: id, meaning: b.effective ? 'Training effective' : 'Training not effective', reason: b.reason };
  const signer = await verifySigner({ ...sign, credential: b.credential }, actorId);
  const { signatureId } = await signedChange(sign, signer, async (tx) => {
    const n = await tx.lmsEffectivenessCheck.updateMany({ where: { id, status: 'PENDING' }, data: { status, method: b.method, findings: b.findings, evaluatedById: actorId, evaluatedAt: new Date() } });
    if (!n.count) throw Conflict('This check is already recorded');
  });
  await prisma.lmsEffectivenessCheck.update({ where: { id }, data: { signatureId } });
  let retraining = false;
  if (!b.effective && b.retrain) {
    const e = await prisma.lmsEnrollment.findUnique({ where: { id: c.enrollmentId }, select: { status: true } });
    if (e?.status === 'COMPLETED') { await retrain(c.enrollmentId, { due_date: new Date(Date.now() + 15 * DAY), reason: `${c.checkNo}: training was not effective` }, undefined); retraining = true; }
  }
  return { ok: true, retraining };
};

// ─────────────────────────── Follow-up rules of a course ───────────────────────────

const RULE = { effectivenessDays: null as number | null, retrainOnRevision: true, retrainDays: 15 };
export const listRules = async () => {
  const [courses, rules] = await Promise.all([
    prisma.lmsCourse.findMany({ where: { status: 'PUBLISHED', isLatestVersion: true, isDeleted: false }, select: { id: true, code: true, title: true, type: true, documentId: true, validityMonths: true }, orderBy: { title: 'asc' } }), prisma.lmsCourseRule.findMany(),
  ]);
  return {
    data: courses.map((c) => {
      const r = rules.find((x) => x.courseCode === c.code) ?? RULE;
      return { course_code: c.code, title: c.title, type: c.type, has_document: c.type === 'DOC_ACK' && !!c.documentId, validity_months: c.validityMonths, effectiveness_days: r.effectivenessDays, retrain_on_revision: r.retrainOnRevision, retrain_days: r.retrainDays };
    }),
  };
};
export const saveRule = async (courseCode: string, b: In<typeof RuleBody>, actorId: string) => {
  if (!(await prisma.lmsCourse.count({ where: { code: courseCode, isDeleted: false } }))) throw NotFound('Course not found');
  const old = await prisma.lmsCourseRule.findUnique({ where: { courseCode } });
  const data = {
    effectivenessDays: b.effectiveness_days, retrainOnRevision: b.retrain_on_revision, retrainDays: b.retrain_days, updatedById: actorId,
    // Switching the check on covers completions from now on, not years of old ones.
    effectivenessFrom: b.effectiveness_days === null ? null : old?.effectivenessDays ? old.effectivenessFrom : new Date(),
  };
  await prisma.lmsCourseRule.upsert({ where: { courseCode }, create: { courseCode, ...data }, update: data });
  return { ok: true };
};

/**
 * A new version of a document became effective: everyone who completed the
 * read-and-acknowledge course on the earlier version reads the new one.
 * Called by the DMS after the document is effective; it never fails that step.
 */
export const retrainOnDocument = async (documentId: string, versionLabel: string, actorId?: string): Promise<number> => {
  try {
    if (!(await moduleActive('lms'))) return 0;
    const courses = await prisma.lmsCourse.findMany({ where: { documentId, type: 'DOC_ACK', status: 'PUBLISHED', isLatestVersion: true, isDeleted: false }, select: { id: true, code: true, version: true } });
    let n = 0;
    for (const c of courses) {
      const rule = (await prisma.lmsCourseRule.findUnique({ where: { courseCode: c.code } })) ?? RULE;
      if (!rule.retrainOnRevision) continue;
      const done = await prisma.lmsEnrollment.findMany({ where: { courseId: c.id, courseVersion: c.version, status: 'COMPLETED' }, select: { id: true, userId: true } });
      const active = new Set((await prisma.user.findMany({ where: { id: { in: done.map((d) => d.userId) }, isActive: true }, select: { id: true } })).map((u) => u.id));
      for (const e of done.filter((d) => active.has(d.userId))) {
        await retrain(e.id, { due_date: new Date(Date.now() + rule.retrainDays * DAY), reason: `New document version ${versionLabel} is effective` }, undefined);
        n += 1;
      }
    }
    if (n) console.info(`[lms] document ${documentId}: ${n} people to retrain (by ${actorId ?? 'system'})`);
    return n;
  } catch (e) {
    console.error('[lms] retraining after a document revision failed:', (e as Error).message);
    return 0;
  }
};
