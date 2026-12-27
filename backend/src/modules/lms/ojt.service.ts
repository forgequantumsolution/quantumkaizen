/**
 * On-the-job training / task qualification (docs/PHARMA-feature-completion-plan.md, item 9).
 *
 * The rules live in ojt.rules.ts; this file reads and writes. Every status
 * change of a qualification goes through `move()` (reached from `transition()`
 * for a person and from the sweep for the application). Courses, documents,
 * users, roles and departments are referenced by id, never copied.
 *
 * Gate for other modules: `isQualifiedFor(userId, taskCode, at?)`.
 */
import { randomUUID } from 'node:crypto';
import type { LmsOjtObservation, LmsOjtQualification, LmsOjtTask, LmsOjtTaskStep, Prisma } from '@prisma/client';
import { prisma, prismaBase } from '../../lib/prisma';
import { BadRequest, Conflict, NotFound } from '../../lib/httpError';
import { commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';
import { recordAudit } from '../../lib/audit';
import { isMissingTable } from '../../lib/feature-setup';
import { snake } from '../../lib/snake';
import { availableMoves, checkTransition } from '../../lib/record-transition';
import { lookupUsers, siteNames, userNames } from '../../lib/record-lookups';
import { moduleActive } from '../../lib/modules/state';
import { getEffectivePermissionKeys, resolveSiteScope, siteFilterFor, type SiteScope } from '../../middleware/permissions';
import { notify } from '../escalation/notify';
import {
  IN_PROGRESS, PERMISSIONS, STATUS_NAMES, SYSTEM, TASK_STATUS_NAMES, TRANSITIONS,
  assessorAllowed, canRecordKind, canRequalify, courseMet, expiryDate, judgeObservation, missingForAssessment, nextObservationKind,
  prerequisitesMissing, progressOf, qualifiedAt, requiredFor, requiredTaskCodes, trainerEligibility,
  type CourseCompletion, type ObservationKind, type OjtFacts, type OjtStatus, type PrerequisiteItem, type QualifiedAnswer,
  type RequalRule, type StepResult, type TaskStatus,
} from './ojt.rules';
import type {
  AcknowledgeInput, AssignInput, CreateRequirementInput, CreateTaskInput, ListInput, ObservationInput, RequalifyInput, SignedInput,
  TaskListInput, TransitionInput, UpdateRequirementInput, UpdateTaskInput,
} from './ojt.schema';

export const ENTITY = 'LmsOjtQualification';
export const TASK_ENTITY = 'LmsOjtTask';
export const OBSERVATION_ENTITY = 'LmsOjtObservation';
const DAY = 86_400_000;

type TaskWithSteps = LmsOjtTask & { steps: LmsOjtTaskStep[] };
type Keys = { has: (k: string) => boolean };
const EVERYTHING: Keys = { has: () => true };

// ─────────────────────────── Access ───────────────────────────

/** A record with no site belongs to no site in particular: anyone allowed to see records sees it. */
export const inScope = (scope: SiteScope, siteId: string | null) => scope.all || !siteId || scope.siteIds.includes(siteId);
const seesOthers = (keys: Keys) => [PERMISSIONS.report, PERMISSIONS.train, PERMISSIONS.assess, PERMISSIONS.write].some((k) => keys.has(k));

/** The qualification, if it is the user's own or one the user may see. */
const load = async (id: string, userId: string): Promise<LmsOjtQualification> => {
  const q = await prisma.lmsOjtQualification.findUnique({ where: { id } });
  if (!q) throw NotFound('Qualification record not found');
  if (q.userId === userId) return q;
  const keys = await getEffectivePermissionKeys(userId);
  if (!seesOthers(keys) || !inScope(await resolveSiteScope(userId), q.siteId)) throw NotFound('Qualification record not found');
  return q;
};

const taskOf = async (taskId: string): Promise<TaskWithSteps> => {
  const t = await prisma.lmsOjtTask.findUnique({ where: { id: taskId }, include: { steps: { orderBy: { seq: 'asc' } } } });
  if (!t) throw NotFound('Task not found');
  return t;
};

const activeTask = (code: string) =>
  prisma.lmsOjtTask.findFirst({ where: { code, status: 'ACTIVE' }, orderBy: { version: 'desc' }, include: { steps: { orderBy: { seq: 'asc' } } } });

/**
 * What a person may do on one record. Starting is the trainee's own step, or
 * that of someone who manages or trains; no one holds the application's own moves.
 */
const actingAs = (keys: Keys, isTrainee: boolean): Keys => ({
  has: (k) => k !== SYSTEM && (k === PERMISSIONS.read ? (isTrainee ? keys.has(k) : keys.has(PERMISSIONS.write) || keys.has(PERMISSIONS.train)) : keys.has(k)),
});

// ─────────────────────────── Gate for other modules ───────────────────────────

/**
 * Is this person qualified for the task, now or on a past date?
 *
 * Read-only. `taskCode` is the task's code (the same across its versions).
 * Answers from the dates on the person's qualification cycles, so a past date
 * is answered as it was then. When on-the-job training is not set up (the
 * migration is not applied) the answer is "not qualified" with that reason;
 * a caller that must not block on a missing feature should check `status`.
 *
 *   const a = await isQualifiedFor(analystId, 'OJT-T-0004');
 *   if (!a.qualified) throw refuse('NOT_QUALIFIED', a.reason);
 */
export const isQualifiedFor = async (userId: string, taskCode: string, at: Date = new Date()): Promise<QualifiedAnswer> => {
  try {
    const rows = await prisma.lmsOjtQualification.findMany({
      where: { userId, taskCode },
      orderBy: { cycle: 'asc' },
      select: { status: true, qualifiedAt: true, expiresAt: true, disqualifiedAt: true },
    });
    return qualifiedAt(rows.map((r) => ({ ...r, status: r.status as OjtStatus })), at);
  } catch (e) {
    if (isMissingTable(e)) return { qualified: false, status: 'NONE', expiresAt: null, reason: 'On-the-job training is not set up' };
    throw e;
  }
};

// ─────────────────────────── Prerequisites ───────────────────────────

/** The task's prerequisites for one person, checked now against course completions and document read receipts. */
export const prerequisitesFor = async (task: Pick<LmsOjtTask, 'prerequisiteCourseIds' | 'prerequisiteDocumentIds'>, userId: string, at: Date = new Date()): Promise<PrerequisiteItem[]> => {
  const out: PrerequisiteItem[] = [];

  if (task.prerequisiteCourseIds.length) {
    const courses = await prisma.lmsCourse.findMany({ where: { id: { in: task.prerequisiteCourseIds } }, select: { id: true, code: true, title: true } });
    const codes = [...new Set(courses.map((c) => c.code))];
    const done = codes.length
      ? await prisma.lmsEnrollment.findMany({
          where: { userId, status: 'COMPLETED', course: { code: { in: codes } } },
          select: { completedAt: true, course: { select: { code: true } }, certificate: { select: { expiresAt: true } } },
        })
      : [];
    const completions: CourseCompletion[] = done.map((d) => ({ courseCode: d.course.code, completedAt: d.completedAt, expiresAt: d.certificate?.expiresAt ?? null }));
    for (const id of task.prerequisiteCourseIds) {
      const c = courses.find((x) => x.id === id);
      if (!c) { out.push({ kind: 'COURSE', id, label: 'A course that no longer exists', met: false, note: 'Course not found: ask the task owner to correct the task' }); continue; }
      out.push({ kind: 'COURSE', id, label: `${c.code} ${c.title}`, ...courseMet(c.code, completions, at) });
    }
  }

  if (task.prerequisiteDocumentIds.length) {
    let checked = false;
    try {
      if (await moduleActive('dms')) {
        const docs = await prisma.document.findMany({ where: { id: { in: task.prerequisiteDocumentIds } }, select: { id: true, docNumber: true, title: true, currentVersionId: true } });
        const receipts = await prisma.documentReadReceipt.findMany({
          where: { userId, documentId: { in: task.prerequisiteDocumentIds }, status: 'ACKNOWLEDGED' },
          select: { documentId: true, versionId: true, acknowledgedAt: true },
        });
        for (const id of task.prerequisiteDocumentIds) {
          const d = docs.find((x) => x.id === id);
          if (!d) { out.push({ kind: 'DOCUMENT', id, label: 'A document that no longer exists', met: false, note: 'Document not found: ask the task owner to correct the task' }); continue; }
          const mine = receipts.filter((r) => r.documentId === id);
          const current = mine.find((r) => !d.currentVersionId || r.versionId === d.currentVersionId);
          out.push({
            kind: 'DOCUMENT', id, label: `${d.docNumber} ${d.title}`, met: !!current,
            note: current ? `Read and acknowledged ${current.acknowledgedAt?.toISOString().slice(0, 10) ?? ''}`.trim() : mine.length ? 'An earlier version was read; the version now in force has not been acknowledged' : 'Not read and acknowledged',
          });
        }
        checked = true;
      }
    } catch {
      checked = false;
    }
    // Document control switched off or unreadable: the document cannot be checked, and does not hold the person back.
    if (!checked) for (const id of task.prerequisiteDocumentIds) out.push({ kind: 'DOCUMENT', id, label: 'Controlled document', met: true, note: 'Not checked: document control is not available' });
  }
  return out;
};

// ─────────────────────────── Tasks ───────────────────────────

const taskRow = (t: LmsOjtTask, departments: Map<string, string>) => ({
  ...snake(t),
  status_name: TASK_STATUS_NAMES[t.status as TaskStatus] ?? t.status,
  department_name: t.departmentId ? departments.get(t.departmentId) ?? null : null,
});

const departmentNames = async () => new Map((await prisma.department.findMany({ select: { id: true, name: true } })).map((d) => [d.id, d.name]));

export const listTasks = async (q: TaskListInput) => {
  const and: Prisma.LmsOjtTaskWhereInput[] = [];
  // By default one row per task: its version in use, and any draft being prepared.
  if (!q.all_versions) and.push({ OR: [{ isLatestVersion: true }, { status: 'DRAFT' }] });
  if (q.status) and.push({ status: q.status });
  if (q.department_id) and.push({ departmentId: q.department_id });
  if (q.q) and.push({ OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q, mode: 'insensitive' } }, { area: { contains: q.q, mode: 'insensitive' } }] });
  const [rows, departments] = await Promise.all([
    prisma.lmsOjtTask.findMany({ where: { AND: and }, orderBy: [{ code: 'asc' }, { version: 'desc' }], take: 500, include: { _count: { select: { steps: true } } } }),
    departmentNames(),
  ]);
  const counts = await prisma.lmsOjtQualification.groupBy({ by: ['taskCode', 'status'], where: { taskCode: { in: [...new Set(rows.map((r) => r.code))] } }, _count: { _all: true } });
  const count = (code: string, statuses: string[]) => counts.filter((c) => c.taskCode === code && statuses.includes(c.status)).reduce((a, c) => a + c._count._all, 0);
  return {
    data: rows.map(({ _count, ...t }) => ({
      ...taskRow(t, departments),
      step_count: _count.steps,
      qualified_count: count(t.code, ['QUALIFIED']),
      in_progress_count: count(t.code, IN_PROGRESS),
    })),
  };
};

export const getTask = async (id: string, userId: string) => {
  const t = await taskOf(id);
  const keys = await getEffectivePermissionKeys(userId);
  const [departments, names, versions, courses, roles] = await Promise.all([
    departmentNames(),
    userNames([...t.trainerUserIds, t.createdById, t.publishedById, t.retiredById]),
    prisma.lmsOjtTask.findMany({ where: { code: t.code }, orderBy: { version: 'desc' }, select: { id: true, version: true, status: true, publishedAt: true, changeSummary: true, isLatestVersion: true } }),
    t.prerequisiteCourseIds.length ? prisma.lmsCourse.findMany({ where: { id: { in: t.prerequisiteCourseIds } }, select: { id: true, code: true, title: true } }) : [],
    t.trainerRoleIds.length ? prisma.role.findMany({ where: { id: { in: t.trainerRoleIds } }, select: { id: true, name: true } }) : [],
  ]);
  let documents: { id: string; label: string }[] = t.prerequisiteDocumentIds.map((d) => ({ id: d, label: 'Controlled document' }));
  try {
    if (t.prerequisiteDocumentIds.length && (await moduleActive('dms'))) {
      const docs = await prisma.document.findMany({ where: { id: { in: t.prerequisiteDocumentIds } }, select: { id: true, docNumber: true, title: true } });
      documents = t.prerequisiteDocumentIds.map((d) => { const x = docs.find((y) => y.id === d); return { id: d, label: x ? `${x.docNumber} ${x.title}` : 'A document that no longer exists' }; });
    }
  } catch { /* keep the plain labels */ }
  const canWrite = keys.has(PERMISSIONS.write);
  const hasDraft = versions.some((v) => v.status === 'DRAFT');
  return {
    ...taskRow(t, departments),
    steps: t.steps.map((s) => ({ id: s.id, seq: s.seq, text: s.text, critical: s.critical })),
    prerequisite_courses: t.prerequisiteCourseIds.map((c) => { const x = courses.find((y) => y.id === c); return { id: c, label: x ? `${x.code} ${x.title}` : 'A course that no longer exists' }; }),
    prerequisite_documents: documents,
    trainer_roles: roles.map((r) => ({ id: r.id, name: r.name })),
    trainer_users: t.trainerUserIds.map((u) => ({ id: u, name: names.get(u) ?? 'Unknown user' })),
    created_by_name: t.createdById ? names.get(t.createdById) ?? null : null,
    published_by_name: t.publishedById ? names.get(t.publishedById) ?? null : null,
    retired_by_name: t.retiredById ? names.get(t.retiredById) ?? null : null,
    versions: versions.map((v) => ({ ...snake(v), status_name: TASK_STATUS_NAMES[v.status as TaskStatus] ?? v.status })),
    can: {
      edit: canWrite && t.status === 'DRAFT',
      publish: canWrite && t.status === 'DRAFT',
      new_version: canWrite && t.status === 'ACTIVE' && t.isLatestVersion && !hasDraft,
      retire: canWrite && t.status === 'ACTIVE',
      assign: canWrite && t.status === 'ACTIVE',
    },
  };
};

const taskData = (input: UpdateTaskInput, userId: string) => ({
  title: input.title,
  description: input.description,
  departmentId: input.department_id,
  area: input.area,
  gxpCritical: input.gxp_critical,
  prerequisiteCourseIds: input.prerequisite_course_ids,
  prerequisiteDocumentIds: input.prerequisite_document_ids,
  requiredObservations: input.required_observations,
  requiredDemonstrations: input.required_demonstrations,
  trainerRoleIds: input.trainer_role_ids,
  trainerUserIds: input.trainer_user_ids,
  validityMonths: input.validity_months,
  requalRule: input.requal_rule,
  requalObservations: input.requal_observations,
  requalDemonstrations: input.requal_demonstrations,
  changeSummary: input.change_summary,
  updatedById: userId,
});
const stepData = (steps: UpdateTaskInput['steps'], userId: string, siteId: string | null) =>
  steps.map((s, i) => ({ seq: i + 1, text: s.text, critical: s.critical, siteId, createdById: userId, updatedById: userId }));

const assertCoursesExist = async (ids: string[]) => {
  if (!ids.length) return;
  const found = await prisma.lmsCourse.count({ where: { id: { in: ids }, isDeleted: false } });
  if (found !== ids.length) throw BadRequest('One of the prerequisite courses was not found');
};

export const createTask = async (input: CreateTaskInput, userId: string) => {
  await assertCoursesExist(input.prerequisite_course_ids);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { siteId: true } });
  const code = input.code ?? (await nextNumber('OJT-T', {
    existing: async (startsWith) => (await prisma.lmsOjtTask.findMany({ where: { code: { startsWith } }, select: { code: true } })).map((r) => r.code),
  }));
  if (await prisma.lmsOjtTask.findFirst({ where: { code }, select: { id: true } })) throw Conflict(`A task with the code ${code} already exists`);
  const siteId = user?.siteId ?? null;
  const t = await prisma.lmsOjtTask.create({
    data: { code, version: 1, status: 'DRAFT', siteId, createdById: userId, ...taskData(input, userId), steps: { create: stepData(input.steps, userId, siteId) } },
  });
  return getTask(t.id, userId);
};

export const updateTask = async (id: string, input: UpdateTaskInput, userId: string) => {
  const t = await taskOf(id);
  if (t.status !== 'DRAFT') throw refuse('TASK_LOCKED', 'A task that is in use cannot be changed. Create a new version, change that, and approve it.', 409);
  await assertCoursesExist(input.prerequisite_course_ids);
  // A draft's checklist has never been signed against, so it is replaced as a whole.
  await prisma.$transaction([
    prisma.lmsOjtTaskStep.deleteMany({ where: { taskId: id } }),
    prisma.lmsOjtTask.update({ where: { id }, data: { ...taskData(input, userId), steps: { create: stepData(input.steps, userId, t.siteId) } } }),
  ]);
  return getTask(id, userId);
};

/** Approve a draft for use (signed). It replaces the version in use; records already running stay on their version. */
export const publishTask = async (id: string, input: SignedInput, userId: string) => {
  const t = await taskOf(id);
  if (t.status !== 'DRAFT') throw refuse('TRANSITION_NOT_ALLOWED', 'Only a draft can be approved for use.', 409);
  if (!t.steps.length) throw refuse('RECORD_INCOMPLETE', 'Add at least one step to the checklist before approving the task.', 409);
  const meaning = 'Task approved for use';
  const signer = await verifySigner({ credential: input.credential, reason: input.reason, entityType: TASK_ENTITY, entityId: id, meaning }, userId);
  const now = new Date();
  await prismaBase.$transaction(async (tx) => {
    await tx.lmsOjtTask.updateMany({ where: { code: t.code, id: { not: id }, status: 'ACTIVE' }, data: { status: 'SUPERSEDED' } });
    await tx.lmsOjtTask.updateMany({ where: { code: t.code, id: { not: id } }, data: { isLatestVersion: false } });
    await tx.lmsOjtTask.update({ where: { id }, data: { status: 'ACTIVE', isLatestVersion: true, publishedAt: now, publishedById: userId, updatedById: userId } });
    await recordAudit(
      { entityType: TASK_ENTITY, entityId: id, entityLabel: `${t.code} v${t.version}`, action: 'APPROVE', module: 'LMS', field: 'status', oldValue: TASK_STATUS_NAMES.DRAFT, newValue: TASK_STATUS_NAMES.ACTIVE, reason: input.reason },
      { tx, userId },
    );
    await commitSignature({ entityType: TASK_ENTITY, entityId: id, meaning, reason: input.reason }, signer, { tx });
  });
  return getTask(id, userId);
};

export const newTaskVersion = async (id: string, userId: string) => {
  const t = await taskOf(id);
  if (t.status !== 'ACTIVE' || !t.isLatestVersion) throw refuse('TRANSITION_NOT_ALLOWED', 'A new version is started from the version in use.', 409);
  if (await prisma.lmsOjtTask.findFirst({ where: { code: t.code, status: 'DRAFT' }, select: { id: true } })) throw refuse('DRAFT_EXISTS', 'This task already has a draft version. Finish or change that one.', 409);
  const top = await prisma.lmsOjtTask.findFirst({ where: { code: t.code }, orderBy: { version: 'desc' }, select: { version: true } });
  const { id: _id, steps, createdAt: _c, updatedAt: _u, publishedAt: _p, publishedById: _pb, retiredAt: _r, retiredById: _rb, retireReason: _rr, changeSummary: _cs, ...copy } = t;
  const draft = await prisma.lmsOjtTask.create({
    data: {
      ...copy, version: (top?.version ?? t.version) + 1, status: 'DRAFT', isLatestVersion: false, createdById: userId, updatedById: userId,
      steps: { create: steps.map((s) => ({ seq: s.seq, text: s.text, critical: s.critical, siteId: s.siteId, createdById: userId, updatedById: userId })) },
    },
  });
  return getTask(draft.id, userId);
};

export const retireTask = async (id: string, reason: string, userId: string) => {
  const t = await taskOf(id);
  if (t.status !== 'ACTIVE') throw refuse('TRANSITION_NOT_ALLOWED', 'Only a task in use can be retired.', 409);
  await prismaBase.$transaction(async (tx) => {
    await tx.lmsOjtTask.update({ where: { id }, data: { status: 'RETIRED', retiredAt: new Date(), retiredById: userId, retireReason: reason, updatedById: userId } });
    await recordAudit(
      { entityType: TASK_ENTITY, entityId: id, entityLabel: `${t.code} v${t.version}`, action: 'TRANSITION', module: 'LMS', field: 'status', oldValue: TASK_STATUS_NAMES.ACTIVE, newValue: TASK_STATUS_NAMES.RETIRED, reason },
      { tx, userId },
    );
  });
  return getTask(id, userId);
};

// ─────────────────────────── Requirements ───────────────────────────

export const listRequirements = async () => {
  const rows = await prisma.lmsOjtRequirement.findMany({ orderBy: [{ taskCode: 'asc' }, { targetType: 'asc' }], take: 1000 });
  const codes = [...new Set(rows.map((r) => r.taskCode))];
  const [tasks, roles, departments, users] = await Promise.all([
    prisma.lmsOjtTask.findMany({ where: { code: { in: codes }, isLatestVersion: true }, select: { code: true, title: true, status: true } }),
    prisma.role.findMany({ where: { id: { in: rows.filter((r) => r.targetType === 'ROLE').map((r) => r.targetId) } }, select: { id: true, name: true } }),
    departmentNames(),
    userNames(rows.filter((r) => r.targetType === 'USER').map((r) => r.targetId)),
  ]);
  const target = (r: (typeof rows)[number]) =>
    r.targetType === 'ROLE' ? roles.find((x) => x.id === r.targetId)?.name : r.targetType === 'DEPARTMENT' ? departments.get(r.targetId) : users.get(r.targetId);
  return {
    data: rows.map((r) => {
      const t = tasks.find((x) => x.code === r.taskCode);
      return { ...snake(r), task_title: t?.title ?? null, task_status: t?.status ?? null, target_name: target(r) ?? 'No longer exists' };
    }),
  };
};

export const createRequirement = async (input: CreateRequirementInput, userId: string) => {
  if (!(await activeTask(input.task_code))) throw BadRequest('Choose a task that is in use');
  const exists =
    input.target_type === 'ROLE' ? await prisma.role.count({ where: { id: input.target_id } })
    : input.target_type === 'DEPARTMENT' ? await prisma.department.count({ where: { id: input.target_id } })
    : await prisma.user.count({ where: { id: input.target_id } });
  if (!exists) throw BadRequest('The selected role, department or person was not found');
  const where = { taskCode_targetType_targetId: { taskCode: input.task_code, targetType: input.target_type, targetId: input.target_id } };
  const existing = await prisma.lmsOjtRequirement.findUnique({ where });
  if (existing?.isActive) throw refuse('ALREADY_REQUIRED', 'This task is already required for that role, department or person.', 409);
  const row = existing
    ? await prisma.lmsOjtRequirement.update({ where: { id: existing.id }, data: { isActive: true, dueWithinDays: input.due_within_days ?? null, updatedById: userId } })
    : await prisma.lmsOjtRequirement.create({ data: { taskCode: input.task_code, targetType: input.target_type, targetId: input.target_id, dueWithinDays: input.due_within_days ?? null, createdById: userId, updatedById: userId } });
  return snake(row);
};

/** A requirement is switched off, never deleted: the records it produced stay. */
export const updateRequirement = async (id: string, input: UpdateRequirementInput, userId: string) => {
  if (!(await prisma.lmsOjtRequirement.findUnique({ where: { id }, select: { id: true } }))) throw NotFound('Requirement not found');
  const row = await prisma.lmsOjtRequirement.update({
    where: { id },
    data: { ...(input.is_active !== undefined ? { isActive: input.is_active } : {}), ...(input.due_within_days !== undefined ? { dueWithinDays: input.due_within_days } : {}), updatedById: userId },
  });
  return snake(row);
};

// ─────────────────────────── Opening a qualification cycle ───────────────────────────

interface OpenOptions { dueDate?: Date | null; supervisorId?: string | null; source: 'DIRECT' | 'REQUIREMENT' | 'REQUALIFICATION'; sourceRef?: string | null; actorId: string }

/** Create the next cycle of a person for a task. The caller has already decided that one may be opened. */
const openCycle = async (task: LmsOjtTask, user: { id: string; siteId: string | null; managerId: string | null }, previous: { cycle: number; status: OjtStatus } | null, o: OpenOptions) => {
  const need = requiredFor({ ...task, requalRule: task.requalRule as RequalRule }, previous?.status ?? null);
  const qualificationNo = await nextNumber('OJT', {
    perYear: true,
    existing: async (startsWith) => (await prisma.lmsOjtQualification.findMany({ where: { qualificationNo: { startsWith } }, select: { qualificationNo: true } })).map((r) => r.qualificationNo),
  });
  const q = await prisma.lmsOjtQualification.create({
    data: {
      qualificationNo, taskId: task.id, taskCode: task.code, taskVersion: task.version, userId: user.id, siteId: user.siteId,
      status: 'NOT_STARTED', cycle: (previous?.cycle ?? 0) + 1, previousStatus: previous?.status ?? null, reducedProgramme: need.reduced,
      requiredObservations: need.observations, requiredDemonstrations: need.demonstrations,
      supervisorId: o.supervisorId ?? user.managerId ?? null, dueDate: o.dueDate ?? null, source: o.source, sourceRef: o.sourceRef ?? null,
      createdById: o.actorId, updatedById: o.actorId,
    },
  });
  if (user.id !== o.actorId) {
    await notify({ userId: user.id, type: 'TASK_ASSIGNED', title: `Qualification to complete: ${task.title}`, body: `${qualificationNo}${o.dueDate ? `, due ${o.dueDate.toISOString().slice(0, 10)}` : ''}`, entityType: ENTITY, entityId: q.id }).catch(() => undefined);
  }
  return q;
};

const cyclesOf = (userIds: string[], taskCode: string) =>
  prisma.lmsOjtQualification.findMany({ where: { userId: { in: userIds }, taskCode }, orderBy: { cycle: 'asc' }, select: { id: true, userId: true, cycle: true, status: true, expiresAt: true } });

/** Assign a task to people. A person already qualified or in progress is left as they are and reported back. */
export const assign = async (input: AssignInput, userId: string) => {
  const task = await prisma.lmsOjtTask.findUnique({ where: { id: input.task_id } });
  if (!task || task.status !== 'ACTIVE') throw BadRequest('Choose a task that is in use');
  const scope = await resolveSiteScope(userId);
  const users = await prisma.user.findMany({ where: { id: { in: input.user_ids }, isActive: true }, select: { id: true, name: true, siteId: true, managerId: true } });
  const cycles = await cyclesOf(users.map((u) => u.id), task.code);
  const created: string[] = [];
  const skipped: { name: string; why: string }[] = [];
  for (const u of users) {
    if (!inScope(scope, u.siteId)) { skipped.push({ name: u.name, why: 'belongs to a site you cannot manage' }); continue; }
    const mine = cycles.filter((c) => c.userId === u.id);
    const open = mine.find((c) => IN_PROGRESS.includes(c.status as OjtStatus) || c.status === 'QUALIFIED');
    if (open) { skipped.push({ name: u.name, why: open.status === 'QUALIFIED' ? 'is already qualified' : 'already has this qualification in progress' }); continue; }
    const last = mine[mine.length - 1];
    const q = await openCycle(task, u, last ? { cycle: last.cycle, status: last.status as OjtStatus } : null, {
      dueDate: input.due_date, supervisorId: input.supervisor_id, source: last ? 'REQUALIFICATION' : 'DIRECT', actorId: userId,
    });
    created.push(q.id);
  }
  return { created: created.length, ids: created, skipped };
};

/** Open a record for everyone a requirement covers who has none yet for that task. */
export const applyRequirements = async (userId: string) => {
  const scope = await resolveSiteScope(userId);
  const site = siteFilterFor(scope);
  const [reqs, users] = await Promise.all([
    prisma.lmsOjtRequirement.findMany({ where: { isActive: true } }),
    prisma.user.findMany({ where: { isActive: true, ...(site ? { siteId: site } : {}) }, select: { id: true, siteId: true, managerId: true, roleId: true, departmentId: true } }),
  ]);
  const facts = reqs.map((r) => ({ taskCode: r.taskCode, targetType: r.targetType as 'ROLE' | 'DEPARTMENT' | 'USER', targetId: r.targetId, isActive: r.isActive }));
  const codes = [...new Set(reqs.map((r) => r.taskCode))];
  const tasks = new Map<string, LmsOjtTask>();
  for (const code of codes) { const t = await activeTask(code); if (t) tasks.set(code, t); }
  const have = new Set((await prisma.lmsOjtQualification.findMany({ where: { taskCode: { in: codes } }, select: { userId: true, taskCode: true } })).map((r) => `${r.userId}|${r.taskCode}`));
  let created = 0;
  for (const u of users) {
    for (const code of requiredTaskCodes(u, facts)) {
      const task = tasks.get(code);
      if (!task || have.has(`${u.id}|${code}`)) continue;
      const req = reqs.find((r) => r.taskCode === code && ((r.targetType === 'USER' && r.targetId === u.id) || (r.targetType === 'ROLE' && r.targetId === u.roleId) || (r.targetType === 'DEPARTMENT' && r.targetId === u.departmentId)));
      await openCycle(task, u, null, { dueDate: req?.dueWithinDays ? new Date(Date.now() + req.dueWithinDays * DAY) : null, source: 'REQUIREMENT', sourceRef: req?.id ?? null, actorId: userId });
      created += 1;
    }
  }
  return { created };
};

/** Start a new cycle after an expiry or a disqualification, or a renewal in the last weeks before expiry. */
export const requalify = async (id: string, input: RequalifyInput, userId: string) => {
  const q = await load(id, userId);
  const keys = await getEffectivePermissionKeys(userId);
  if (q.userId !== userId && !keys.has(PERMISSIONS.write) && !keys.has(PERMISSIONS.assess)) throw refuse('PERMISSION_DENIED', 'You do not have permission to start a requalification for another person.', 403);
  const cycles = await cyclesOf([q.userId], q.taskCode);
  const can = canRequalify(cycles.map((c) => ({ status: c.status as OjtStatus, expiresAt: c.expiresAt })), new Date());
  if (!can.ok) throw refuse('REQUALIFICATION_NOT_ALLOWED', can.message, 409);
  const task = await activeTask(q.taskCode);
  if (!task) throw refuse('TASK_NOT_IN_USE', 'This task is no longer in use, so it cannot be requalified.', 409);
  const user = await prisma.user.findUnique({ where: { id: q.userId }, select: { id: true, siteId: true, managerId: true, isActive: true } });
  if (!user?.isActive) throw BadRequest('This person is no longer active');
  const last = cycles[cycles.length - 1]!;
  const created = await openCycle(task, user, { cycle: last.cycle, status: can.previous }, {
    dueDate: input.due_date, supervisorId: input.supervisor_id ?? q.supervisorId, source: 'REQUALIFICATION', sourceRef: q.id, actorId: userId,
  });
  return getById(created.id, userId);
};

// ─────────────────────────── Output ───────────────────────────

const obsFacts = (obs: Pick<LmsOjtObservation, 'kind' | 'result' | 'acknowledgedAt'>[]) =>
  obs.map((o) => ({ kind: o.kind as ObservationKind, result: o.result as 'PASS' | 'FAIL', acknowledged: !!o.acknowledgedAt }));
const requiredOf = (q: Pick<LmsOjtQualification, 'requiredObservations' | 'requiredDemonstrations'>) => ({ observations: q.requiredObservations, demonstrations: q.requiredDemonstrations });

const factsFor = (q: LmsOjtQualification, prereqs: PrerequisiteItem[], obs: LmsOjtObservation[], actorId: string | null): OjtFacts => ({
  prerequisitesMissing: prerequisitesMissing(prereqs),
  assessmentMissing: missingForAssessment(progressOf(obsFacts(obs), requiredOf(q))),
  actorIsTrainee: !!actorId && actorId === q.userId,
});

/** Whether this person may sign an observation on the record, and on what basis. */
const trainerCheck = async (q: LmsOjtQualification, task: LmsOjtTask, trainerId: string) => {
  const trainer = await prisma.user.findUnique({ where: { id: trainerId }, select: { roleId: true } });
  return trainerEligibility({
    trainerId, traineeId: q.userId, namedTrainerIds: task.trainerUserIds, trainerRoleIds: task.trainerRoleIds, trainerRoleId: trainer?.roleId ?? null,
    trainerQualified: trainerId === q.userId ? false : (await isQualifiedFor(trainerId, q.taskCode)).qualified,
  });
};

const detail = async (q: LmsOjtQualification, userId: string) => {
  const keys = await getEffectivePermissionKeys(userId);
  const [task, obs, cycles, user] = await Promise.all([
    taskOf(q.taskId),
    prisma.lmsOjtObservation.findMany({ where: { qualificationId: q.id }, orderBy: { seq: 'asc' } }),
    prisma.lmsOjtQualification.findMany({ where: { userId: q.userId, taskCode: q.taskCode }, orderBy: { cycle: 'asc' }, select: { id: true, qualificationNo: true, cycle: true, status: true, taskVersion: true, qualifiedAt: true, expiresAt: true, disqualifiedAt: true } }),
    prisma.user.findUnique({ where: { id: q.userId }, select: { name: true, employeeId: true, designation: true, department: { select: { name: true } } } }),
  ]);
  const open = IN_PROGRESS.includes(q.status as OjtStatus);
  const [prereqs, names, sites, latest] = await Promise.all([
    // Prerequisites are checked live while the record is open; once it is decided they are history.
    open ? prerequisitesFor(task, q.userId) : Promise.resolve([] as PrerequisiteItem[]),
    userNames([q.supervisorId, q.qualifiedById, q.disqualifiedById, q.createdById, ...obs.map((o) => o.acknowledgedById)]),
    siteNames([q.siteId]),
    prisma.lmsOjtTask.findFirst({ where: { code: q.taskCode, status: 'ACTIVE' }, select: { id: true, version: true } }),
  ]);
  const progress = progressOf(obsFacts(obs), requiredOf(q));
  const facts = factsFor(q, prereqs, obs, userId);
  const isMine = q.userId === userId;
  const name = (id: string | null) => (id ? names.get(id) ?? null : null);

  // From "not started" exactly one of the two starts is offered, by whether the prerequisites are met.
  const moves = availableMoves(TRANSITIONS, q.status as OjtStatus, facts, actingAs(keys, isMine))
    .filter((m) => !(q.status === 'NOT_STARTED' && m.to === (facts.prerequisitesMissing.length ? 'IN_TRAINING' : 'PREREQUISITES_PENDING')));

  let record: { allowed: boolean; reason: string | null } = { allowed: false, reason: null };
  if (q.status === 'IN_TRAINING' && keys.has(PERMISSIONS.train)) {
    const e = await trainerCheck(q, task, userId);
    record = !e.ok ? { allowed: false, reason: e.message } : progress.complete ? { allowed: false, reason: 'Every required performance has been recorded.' } : { allowed: true, reason: null };
  }
  const requal = canRequalify(cycles.map((c) => ({ status: c.status as OjtStatus, expiresAt: c.expiresAt })), new Date());
  const isLatestCycle = cycles[cycles.length - 1]?.id === q.id;

  return {
    ...snake(q),
    status_name: STATUS_NAMES[q.status as OjtStatus] ?? q.status,
    is_mine: isMine,
    user_name: user?.name ?? 'Unknown user',
    employee_id: user?.employeeId ?? null,
    designation: user?.designation ?? null,
    department_name: user?.department?.name ?? null,
    site_name: q.siteId ? sites.get(q.siteId) ?? null : null,
    supervisor_name: name(q.supervisorId),
    qualified_by_name: name(q.qualifiedById),
    disqualified_by_name: name(q.disqualifiedById),
    created_by_name: name(q.createdById),
    overdue: open && !!q.dueDate && q.dueDate.getTime() < Date.now(),
    task: {
      id: task.id, code: task.code, version: task.version, title: task.title, description: task.description, area: task.area, gxp_critical: task.gxpCritical,
      validity_months: task.validityMonths, status: task.status,
      steps: task.steps.map((s) => ({ id: s.id, seq: s.seq, text: s.text, critical: s.critical })),
      /** A newer version is in use; this record stays on the version it began on. */
      newer_version: latest && latest.version > task.version ? latest.version : null,
    },
    prerequisites: prereqs,
    prerequisites_checked: open,
    progress,
    next_kind: q.status === 'IN_TRAINING' ? nextObservationKind(progress) : null,
    observations: obs.map((o) => ({
      id: o.id, kind: o.kind, seq: o.seq, performed_at: o.performedAt, context: o.context, comments: o.comments, result: o.result,
      steps: o.steps as unknown as StepResult[],
      trainer_id: o.trainerId, trainer_name: o.trainerName, trainer_basis: o.trainerBasis, trainer_signed_at: o.trainerSignedAt,
      acknowledged_at: o.acknowledgedAt, acknowledged_by_name: name(o.acknowledgedById), trainee_comment: o.traineeComment,
      can_acknowledge: isMine && !o.acknowledgedAt,
    })),
    moves,
    can: {
      record_observation: record,
      requalify: { allowed: isLatestCycle && requal.ok && (isMine || keys.has(PERMISSIONS.write) || keys.has(PERMISSIONS.assess)) && !!latest, reason: requal.ok ? (latest ? null : 'This task is no longer in use.') : requal.message },
    },
    cycles: cycles.map((c) => ({ ...snake(c), status_name: STATUS_NAMES[c.status as OjtStatus] ?? c.status })),
  };
};

export const getById = async (id: string, userId: string) => detail(await load(id, userId), userId);

// ─────────────────────────── List ───────────────────────────

export const buildWhere = async (q: Omit<ListInput, 'page' | 'page_size'>, userId: string, now: Date): Promise<Prisma.LmsOjtQualificationWhereInput> => {
  const scope = await resolveSiteScope(userId);
  const and: Prisma.LmsOjtQualificationWhereInput[] = [];
  if (q.site_id) and.push({ siteId: q.site_id });
  if (!scope.all) and.push({ OR: [{ siteId: null }, { siteId: { in: scope.siteIds } }] });
  if (q.status) and.push({ status: q.status });
  if (q.task_code) and.push({ taskCode: q.task_code });
  if (q.user_id) and.push({ userId: q.user_id });
  if (q.expiring_days) and.push({ status: 'QUALIFIED', expiresAt: { gte: now, lte: new Date(now.getTime() + q.expiring_days * DAY) } });
  if (q.overdue) and.push({ status: { in: IN_PROGRESS }, dueDate: { lt: now } });
  if (q.department_id || q.q) {
    const users = await prisma.user.findMany({
      where: { ...(q.department_id ? { departmentId: q.department_id } : {}), ...(q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { employeeId: { contains: q.q, mode: 'insensitive' } }] } : {}) },
      select: { id: true }, take: 2000,
    });
    const ids = users.map((u) => u.id);
    and.push(q.q ? { OR: [{ userId: { in: ids } }, { qualificationNo: { contains: q.q, mode: 'insensitive' } }, { task: { title: { contains: q.q, mode: 'insensitive' } } }] } : { userId: { in: ids } });
  }
  return { AND: and };
};

type ListRow = LmsOjtQualification & { task: { title: string; gxpCritical: boolean }; observations: { kind: string; result: string; acknowledgedAt: Date | null }[] };
const LIST_INCLUDE = { task: { select: { title: true, gxpCritical: true } }, observations: { select: { kind: true, result: true, acknowledgedAt: true } } } as const;

/** Rows as the lists, the queue and "My qualifications" show them. */
export const rowsOut = async (rows: ListRow[], now: Date) => {
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.userId, r.supervisorId].filter((x): x is string => !!x)))] } }, select: { id: true, name: true, department: { select: { name: true } } } });
  const u = new Map(users.map((x) => [x.id, x]));
  return rows.map(({ task, observations, ...r }) => ({
    ...snake(r),
    status_name: STATUS_NAMES[r.status as OjtStatus] ?? r.status,
    task_title: task.title,
    gxp_critical: task.gxpCritical,
    user_name: u.get(r.userId)?.name ?? 'Unknown user',
    department_name: u.get(r.userId)?.department?.name ?? null,
    supervisor_name: r.supervisorId ? u.get(r.supervisorId)?.name ?? null : null,
    progress: progressOf(obsFacts(observations), requiredOf(r)),
    overdue: IN_PROGRESS.includes(r.status as OjtStatus) && !!r.dueDate && r.dueDate.getTime() < now.getTime(),
    days_to_expiry: r.status === 'QUALIFIED' && r.expiresAt ? Math.ceil((r.expiresAt.getTime() - now.getTime()) / DAY) : null,
  }));
};
export const findRows = (where: Prisma.LmsOjtQualificationWhereInput, take: number, skip = 0, orderBy: Prisma.LmsOjtQualificationOrderByWithRelationInput[] = [{ createdAt: 'desc' }]) =>
  prisma.lmsOjtQualification.findMany({ where, include: LIST_INCLUDE, orderBy, take, skip });

export const list = async (q: ListInput, userId: string) => {
  const now = new Date();
  const where = await buildWhere(q, userId, now);
  const [total, rows] = await Promise.all([
    prisma.lmsOjtQualification.count({ where }),
    findRows(where, q.page_size, (q.page - 1) * q.page_size),
  ]);
  return { data: await rowsOut(rows, now), total, page: q.page, page_size: q.page_size };
};

export const EXPORT_LIMIT = 5000;
export const exportRows = async (q: ListInput, userId: string) => {
  const now = new Date();
  const where = await buildWhere(q, userId, now);
  const [total, rows] = await Promise.all([prisma.lmsOjtQualification.count({ where }), findRows(where, EXPORT_LIMIT)]);
  return { data: await rowsOut(rows, now), total, capped: total > EXPORT_LIMIT };
};

// ─────────────────────────── Status changes ───────────────────────────

const REFUSAL_STATUS = { TRANSITION_NOT_ALLOWED: 409, PERMISSION_DENIED: 403, RECORD_INCOMPLETE: 409, REASON_REQUIRED: 400, SIGNATURE_REQUIRED: 400 } as const;

interface MoveInput { to: OjtStatus; reason?: string | null; credential?: string | null; assessment_comments?: string | null; extra_observations?: number }

/**
 * The one way a qualification changes status. `actorId` null is the
 * application itself (expiry on the daily tick); `system` lets the application
 * make a move on a person's behalf that the person holds no permission for
 * (the step to assessment when the last observation is acknowledged).
 */
export const move = async (q: LmsOjtQualification, input: MoveInput, actorId: string | null, system = false): Promise<void> => {
  const from = q.status as OjtStatus;
  const task = await taskOf(q.taskId);
  const obs = await prisma.lmsOjtObservation.findMany({ where: { qualificationId: q.id } });
  const needsPrereqs = input.to === 'IN_TRAINING' || input.to === 'PREREQUISITES_PENDING';
  const prereqs = needsPrereqs && from !== 'AWAITING_ASSESSMENT' ? await prerequisitesFor(task, q.userId) : [];
  const facts = factsFor(q, prereqs, obs, actorId);
  const reason = (input.reason ?? '').trim();

  let permissions: Keys = EVERYTHING;
  if (!system) {
    if (!actorId) throw refuse('PERMISSION_DENIED', 'This change is made by the application only.', 403);
    const keys = await getEffectivePermissionKeys(actorId);
    // Starting is the trainee's own step, or a manager's; the other moves are never the trainee's.
    permissions = actingAs(keys, q.userId === actorId);
  }
  const check = checkTransition(TRANSITIONS, from, input.to, facts, { permissions, reason, hasCredential: !!input.credential }, STATUS_NAMES);
  if (!check.ok) throw refuse(check.code, check.message, REFUSAL_STATUS[check.code]);
  const { rule } = check;
  if (rule.to === 'QUALIFIED' && actorId) {
    const a = assessorAllowed(actorId, q.userId);
    if (!a.ok) throw refuse('ASSESSOR_IS_TRAINEE', a.message, 403);
  }
  const signer = rule.signed && actorId ? await verifySigner({ credential: input.credential, reason, entityType: ENTITY, entityId: q.id, meaning: rule.meaning }, actorId) : null;

  const now = new Date();
  const data: Prisma.LmsOjtQualificationUpdateInput = { status: rule.to, ...(actorId ? { updatedById: actorId } : {}) };
  if (rule.to === 'IN_TRAINING' && from !== 'AWAITING_ASSESSMENT') Object.assign(data, { startedAt: q.startedAt ?? now });
  if (rule.to === 'IN_TRAINING' && from === 'AWAITING_ASSESSMENT') {
    // Sent back by the assessor: more supervised observations are asked for.
    Object.assign(data, { requiredObservations: q.requiredObservations + (input.extra_observations ?? 1), assessmentComments: reason, sentForAssessmentAt: null });
  }
  if (rule.to === 'AWAITING_ASSESSMENT') Object.assign(data, { sentForAssessmentAt: now });
  if (rule.to === 'QUALIFIED') Object.assign(data, { qualifiedAt: now, qualifiedById: actorId, assessmentComments: input.assessment_comments ?? reason, expiresAt: expiryDate(now, task.validityMonths) });
  if (rule.to === 'EXPIRED') Object.assign(data, { expiredAt: now });
  if (rule.to === 'DISQUALIFIED') Object.assign(data, { disqualifiedAt: now, disqualifiedById: actorId, disqualifyReason: reason });

  // Unintercepted client inside one transaction: the status change, its
  // TRANSITION entry and the signature commit together, and the signature's
  // content hash is taken of the record as this transaction leaves it.
  await prismaBase.$transaction(async (tx) => {
    await tx.lmsOjtQualification.update({ where: { id: q.id }, data });
    await recordAudit(
      { entityType: ENTITY, entityId: q.id, entityLabel: q.qualificationNo, action: 'TRANSITION', module: 'LMS', field: 'status', oldValue: STATUS_NAMES[from], newValue: STATUS_NAMES[rule.to], reason: reason || (actorId ? null : 'Automatic') },
      { tx, ...(actorId ? { userId: actorId } : {}) },
    );
    if (signer && rule.meaning) await commitSignature({ entityType: ENTITY, entityId: q.id, meaning: rule.meaning, reason }, signer, { tx });
  });

  // Tell the people concerned. A failed notice never undoes the change.
  const tell = async (to: (string | null)[], type: 'TASK_ASSIGNED' | 'SYSTEM' | 'EXPIRING', title: string) => {
    for (const userId of new Set(to.filter((x): x is string => !!x && x !== actorId))) {
      await notify({ userId, type, title, body: `${q.qualificationNo} · ${task.title}`, entityType: ENTITY, entityId: q.id }).catch(() => undefined);
    }
  };
  if (rule.to === 'AWAITING_ASSESSMENT') await tell([q.supervisorId], 'TASK_ASSIGNED', 'Qualification ready for assessment');
  if (rule.to === 'QUALIFIED') await tell([q.userId, q.supervisorId], 'SYSTEM', 'Qualification granted');
  if (rule.to === 'IN_TRAINING' && from === 'AWAITING_ASSESSMENT') await tell([q.userId, q.supervisorId], 'TASK_ASSIGNED', 'Qualification returned to training');
  if (rule.to === 'DISQUALIFIED') await tell([q.userId, q.supervisorId], 'SYSTEM', 'Qualification withdrawn');
  if (rule.to === 'EXPIRED') await tell([q.userId, q.supervisorId], 'EXPIRING', 'Qualification expired');
};

export const transition = async (id: string, input: TransitionInput, userId: string) => {
  const q = await load(id, userId);
  let to = input.to;
  // "Start" is one button: it lands on prerequisites pending or in training by what is met.
  if (q.status === 'NOT_STARTED' && (to === 'IN_TRAINING' || to === 'PREREQUISITES_PENDING')) {
    const missing = prerequisitesMissing(await prerequisitesFor(await taskOf(q.taskId), q.userId));
    to = missing.length ? 'PREREQUISITES_PENDING' : 'IN_TRAINING';
  }
  await move(q, { ...input, to }, userId);
  return getById(id, userId);
};

// ─────────────────────────── Observations ───────────────────────────

const KIND_NAME: Record<ObservationKind, string> = { SUPERVISED: 'Supervised observation', INDEPENDENT: 'Independent demonstration' };

/** Record one observed performance, signed by the trainer. The trainee acknowledges it afterwards. */
export const recordObservation = async (id: string, input: ObservationInput, userId: string) => {
  const q = await load(id, userId);
  if (q.status !== 'IN_TRAINING') throw refuse('NOT_IN_TRAINING', `An observation can be recorded while the record is "${STATUS_NAMES.IN_TRAINING}". It is "${STATUS_NAMES[q.status as OjtStatus] ?? q.status}".`, 409);
  const task = await taskOf(q.taskId);
  const eligible = await trainerCheck(q, task, userId);
  if (!eligible.ok) throw refuse(eligible.code, eligible.message, 403);

  const existing = await prisma.lmsOjtObservation.findMany({ where: { qualificationId: id }, select: { kind: true, result: true, acknowledgedAt: true, seq: true } });
  const progress = progressOf(obsFacts(existing), requiredOf(q));
  if (progress.complete) throw refuse('NOTHING_TO_RECORD', 'Every required performance has been recorded and acknowledged.', 409);
  const kindOk = canRecordKind(input.kind, progress);
  if (!kindOk.ok) throw refuse('SUPERVISED_FIRST', kindOk.message, 409);
  if (input.kind === 'SUPERVISED' && progress.observationsLeft === 0) throw refuse('SUPERVISED_COMPLETE', 'The supervised observations are complete. Record an independent demonstration.', 409);
  if (q.startedAt && input.performed_at.getTime() < q.startedAt.getTime() - DAY) throw BadRequest('The performance cannot be dated before the training started');

  const verdict = judgeObservation(task.steps, input.steps);
  if (!verdict.ok) throw BadRequest(verdict.message);

  const meaning = 'Observation recorded by trainer';
  const obsId = randomUUID();
  const signer = await verifySigner({ credential: input.credential, reason: input.reason, entityType: OBSERVATION_ENTITY, entityId: obsId, meaning }, userId);
  const now = new Date();
  const seq = Math.max(0, ...existing.map((o) => o.seq)) + 1;
  await prismaBase.$transaction(async (tx) => {
    await tx.lmsOjtObservation.create({
      data: {
        id: obsId, qualificationId: id, kind: input.kind, seq, performedAt: input.performed_at, context: input.context, comments: input.comments,
        result: verdict.result, steps: verdict.steps as unknown as Prisma.InputJsonValue,
        trainerId: userId, trainerName: signer.userName, trainerBasis: eligible.basis, trainerSignedAt: now,
        siteId: q.siteId, createdById: userId, updatedById: userId,
      },
    });
    await recordAudit(
      { entityType: ENTITY, entityId: id, entityLabel: q.qualificationNo, action: 'UPDATE', module: 'LMS', field: 'observation', newValue: `${KIND_NAME[input.kind]} ${seq}: ${verdict.result === 'PASS' ? 'passed' : `not passed (${verdict.failedCritical.length} critical ${verdict.failedCritical.length === 1 ? 'step' : 'steps'})`}`, reason: input.reason },
      { tx, userId },
    );
    await commitSignature({ entityType: OBSERVATION_ENTITY, entityId: obsId, meaning, reason: input.reason }, signer, { tx });
  });
  await notify({ userId: q.userId, type: 'TASK_ASSIGNED', title: 'Acknowledge your observation', body: `${q.qualificationNo} · ${task.title} · ${KIND_NAME[input.kind].toLowerCase()} ${verdict.result === 'PASS' ? 'passed' : 'not passed'}`, entityType: ENTITY, entityId: id }).catch(() => undefined);
  return getById(id, userId);
};

/** The trainee's signed acknowledgement of an observation. When it completes the programme the record goes for assessment. */
export const acknowledgeObservation = async (id: string, obsId: string, input: AcknowledgeInput, userId: string) => {
  const q = await load(id, userId);
  if (q.userId !== userId) throw refuse('NOT_THE_TRAINEE', 'Only the person who was observed can acknowledge the observation.', 403);
  const o = await prisma.lmsOjtObservation.findFirst({ where: { id: obsId, qualificationId: id } });
  if (!o) throw NotFound('Observation not found');
  if (o.acknowledgedAt) throw refuse('ALREADY_ACKNOWLEDGED', 'This observation is already acknowledged.', 409);
  const meaning = 'Observation acknowledged by trainee';
  const signer = await verifySigner({ credential: input.credential, reason: input.reason, entityType: OBSERVATION_ENTITY, entityId: obsId, meaning }, userId);
  await prismaBase.$transaction(async (tx) => {
    await tx.lmsOjtObservation.update({ where: { id: obsId }, data: { acknowledgedAt: new Date(), acknowledgedById: userId, traineeComment: input.comment, updatedById: userId } });
    await recordAudit(
      { entityType: ENTITY, entityId: id, entityLabel: q.qualificationNo, action: 'UPDATE', module: 'LMS', field: 'observation', newValue: `${KIND_NAME[o.kind as ObservationKind] ?? o.kind} ${o.seq}: acknowledged by the trainee`, reason: input.reason },
      { tx, userId },
    );
    await commitSignature({ entityType: OBSERVATION_ENTITY, entityId: obsId, meaning, reason: input.reason }, signer, { tx });
  });
  // The last acknowledgement completes the programme: the application sends the record for assessment.
  if (q.status === 'IN_TRAINING') {
    const all = await prisma.lmsOjtObservation.findMany({ where: { qualificationId: id }, select: { kind: true, result: true, acknowledgedAt: true } });
    const p = progressOf(obsFacts(all), requiredOf(q));
    if (p.complete && p.awaitingAck === 0) await move(q, { to: 'AWAITING_ASSESSMENT' }, userId, true);
  }
  return getById(id, userId);
};

// ─────────────────────────── History and signatures ───────────────────────────

export const history = async (id: string, userId: string) => {
  await load(id, userId);
  const obsIds = (await prisma.lmsOjtObservation.findMany({ where: { qualificationId: id }, select: { id: true } })).map((o) => o.id);
  const rows = await prisma.auditTrailEntry.findMany({
    where: { OR: [{ entityType: ENTITY, entityId: id }, ...(obsIds.length ? [{ entityType: OBSERVATION_ENTITY, entityId: { in: obsIds } }] : [])] },
    orderBy: { createdAt: 'desc' },
    take: 500,
    select: { id: true, action: true, field: true, oldValue: true, newValue: true, reason: true, userName: true, userRole: true, createdAt: true },
  });
  return { data: rows.map((r) => snake(r)) };
};

export const signatures = async (id: string, userId: string) => {
  await load(id, userId);
  const obsIds = (await prisma.lmsOjtObservation.findMany({ where: { qualificationId: id }, select: { id: true } })).map((o) => o.id);
  const rows = await prisma.eSignature.findMany({
    where: { OR: [{ entityType: ENTITY, entityId: id }, ...(obsIds.length ? [{ entityType: OBSERVATION_ENTITY, entityId: { in: obsIds } }] : [])] },
    orderBy: { signedAt: 'asc' },
    select: { id: true, meaning: true, userName: true, signedAt: true, invalidatedAt: true, auditEntryId: true },
  });
  const entries = await prisma.auditTrailEntry.findMany({ where: { id: { in: rows.map((r) => r.auditEntryId).filter((x): x is string => !!x) } }, select: { id: true, reason: true } });
  const reasons = new Map(entries.map((e) => [e.id, e.reason]));
  return { data: rows.map((r) => ({ id: r.id, meaning: r.meaning, user_name: r.userName, signed_at: r.signedAt, invalidated_at: r.invalidatedAt, reason: r.auditEntryId ? reasons.get(r.auditEntryId) ?? null : null })) };
};

// ─────────────────────────── Pickers ───────────────────────────

const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });

export const lookups = {
  users: (q?: string) => lookupUsers(q),
  courses: async (q?: string) => {
    const rows = await prisma.lmsCourse.findMany({
      where: { isDeleted: false, status: 'PUBLISHED', isLatestVersion: true, ...(q ? { OR: [{ title: contains(q) }, { code: contains(q) }] } : {}) },
      orderBy: { title: 'asc' }, take: 50, select: { id: true, code: true, title: true },
    });
    return { available: true, data: rows.map((c) => ({ id: c.id, number: c.code, title: c.title })) };
  },
  documents: async (q?: string) => {
    try {
      if (!(await moduleActive('dms'))) return { available: false, data: [] };
      const rows = await prisma.document.findMany({
        where: { isDeleted: false, status: 'EFFECTIVE', ...(q ? { OR: [{ title: contains(q) }, { docNumber: contains(q) }] } : {}) },
        orderBy: { docNumber: 'asc' }, take: 50, select: { id: true, docNumber: true, title: true },
      });
      return { available: true, data: rows.map((d) => ({ id: d.id, number: d.docNumber, title: d.title })) };
    } catch {
      return { available: false, data: [] };
    }
  },
  roles: async (q?: string) => {
    const rows = await prisma.role.findMany({ where: q ? { name: contains(q) } : {}, orderBy: { name: 'asc' }, take: 100, select: { id: true, name: true } });
    return { available: true, data: rows };
  },
  departments: async (q?: string) => {
    const rows = await prisma.department.findMany({ where: q ? { name: contains(q) } : {}, orderBy: { name: 'asc' }, take: 200, select: { id: true, name: true } });
    return { available: true, data: rows };
  },
  tasks: async (q?: string) => {
    const rows = await prisma.lmsOjtTask.findMany({
      where: { status: 'ACTIVE', ...(q ? { OR: [{ title: contains(q) }, { code: contains(q) }] } : {}) },
      orderBy: { code: 'asc' }, take: 100, select: { id: true, code: true, title: true },
    });
    return { available: true, data: rows.map((t) => ({ id: t.id, number: t.code, title: t.title })) };
  },
};

