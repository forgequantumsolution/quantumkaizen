/** Training management, part 2: trainers, classroom sessions with signed attendance, and training done elsewhere. */
import type { LmsTrainer, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, Conflict, NotFound } from '../../lib/httpError';
import { assertOtherPerson, nextNumber, refuse, signedChange, verifySigner } from '../../lib/lims-kit';
import { userNames } from '../../lib/record-lookups';
import { getEffectivePermissionKeys } from '../../middleware/permissions';
import { notify } from '../escalation/notify';
import { enrollIfAbsent, latestPublished } from './lms-assign.service';
import { recomputeEnrollment } from './lms-learn.service';
import { assertVisible, peopleCards, visiblePeople } from './training-assign.service';
import { PERM, closeBlock, needsAttendance, overlaps, sessionPassed, trainerBlock } from './training.rules';
import type { AddPeople, Attendance, Decision, ExternalRecord, Feedback, In, SessionCreate, SessionQuery, SessionUpdate, Signed, TrainerBody } from './training.schema';

// ─────────────────────────── Trainers ───────────────────────────

const trainerOut = (t: LmsTrainer, names: Map<string, string>, sessions = 0, rating: number | null = null) => ({
  id: t.id, trainer_no: t.trainerNo, user_id: t.userId, name: t.name, external: !t.userId, organisation: t.organisation, qualification: t.qualification, experience_years: t.experienceYears,
  subjects: t.subjects, course_codes: t.courseCodes, status: t.status, valid_until: t.validUntil, expired: !!t.validUntil && t.validUntil.getTime() < Date.now(), remarks: t.remarks,
  created_by_id: t.createdById, approved_by_name: t.approvedById ? names.get(t.approvedById) ?? null : null, approved_at: t.approvedAt, sessions, rating,
});

export const listTrainers = async () => {
  const rows = await prisma.lmsTrainer.findMany({ orderBy: { name: 'asc' } });
  const [names, counts, ratings] = await Promise.all([
    userNames(rows.map((r) => r.approvedById)),
    prisma.lmsClassroomSession.groupBy({ by: ['trainerId'], where: { trainerId: { not: null }, isDeleted: false, status: 'COMPLETED' }, _count: true }),
    prisma.lmsSessionAttendance.findMany({ where: { feedbackRating: { not: null }, session: { trainerId: { not: null } } }, select: { feedbackRating: true, session: { select: { trainerId: true } } } }),
  ]);
  const by = new Map(counts.map((c) => [c.trainerId, c._count]));
  return {
    data: rows.map((t) => {
      const mine = ratings.filter((r) => r.session.trainerId === t.id);
      return trainerOut(t, names, by.get(t.id) ?? 0, mine.length ? Math.round((mine.reduce((n, r) => n + r.feedbackRating!, 0) / mine.length) * 10) / 10 : null);
    }),
  };
};

const trainerData = async (b: In<typeof TrainerBody>) => {
  const user = b.user_id ? await prisma.user.findUnique({ where: { id: b.user_id }, select: { name: true } }) : null;
  if (b.user_id && !user) throw NotFound('Person not found');
  return {
    userId: b.user_id, name: user?.name ?? b.name!, organisation: b.user_id ? null : b.organisation, qualification: b.qualification, experienceYears: b.experience_years,
    subjects: b.subjects, courseCodes: b.course_codes, validUntil: b.valid_until, remarks: b.remarks,
  };
};
const trainerRow = async (id: string) => {
  const t = await prisma.lmsTrainer.findUnique({ where: { id } });
  if (!t) throw NotFound('Trainer not found');
  return t;
};

export const createTrainer = async (b: In<typeof TrainerBody>, actorId: string) => {
  if (b.user_id && (await prisma.lmsTrainer.findUnique({ where: { userId: b.user_id } }))) throw Conflict('This person is already in the trainer register');
  const t = await prisma.lmsTrainer.create({ data: { ...(await trainerData(b)), trainerNo: await nextNumber('TNR'), createdById: actorId } });
  return trainerOut(t, new Map());
};
/** A change to an approved trainer needs approval again. */
export const updateTrainer = async (id: string, b: In<typeof TrainerBody>, actorId: string) => {
  const old = await trainerRow(id);
  if (b.user_id !== old.userId) throw BadRequest('The person behind a trainer record cannot be changed. Add a new trainer.');
  const t = await prisma.lmsTrainer.update({ where: { id }, data: { ...(await trainerData(b)), status: 'PROPOSED', approvedById: null, approvedAt: null, signatureId: null, createdById: actorId } });
  return trainerOut(t, new Map());
};
export const approveTrainer = async (id: string, input: In<typeof Signed>, actorId: string) => {
  const t = await trainerRow(id);
  if (t.status === 'APPROVED') throw Conflict('This trainer is already approved');
  assertOtherPerson(actorId, [t.createdById, t.userId], 'OWN_TRAINER_RECORD', 'You cannot approve a trainer record that you entered or that is about you.');
  const sign = { entityType: 'LmsTrainer', entityId: id, meaning: 'Approved as trainer', reason: input.reason };
  const signer = await verifySigner({ ...sign, credential: input.credential }, actorId);
  const { signatureId } = await signedChange(sign, signer, (tx) => tx.lmsTrainer.update({ where: { id }, data: { status: 'APPROVED', approvedById: actorId, approvedAt: new Date() } }));
  await prisma.lmsTrainer.update({ where: { id }, data: { signatureId } });
  return { ok: true };
};
export const suspendTrainer = async (id: string, reason: string) => {
  const t = await trainerRow(id);
  if (t.status !== 'APPROVED') throw Conflict('Only an approved trainer can be suspended');
  await prisma.lmsTrainer.update({ where: { id }, data: { status: 'SUSPENDED', remarks: reason } });
  return { ok: true };
};

// ─────────────────────────── Sessions ───────────────────────────

const include = { course: { select: { id: true, code: true, title: true, type: true } }, attendance: true } satisfies Prisma.LmsClassroomSessionInclude;
type SessionRow = Prisma.LmsClassroomSessionGetPayload<{ include: typeof include }>;

const sessionRow = async (id: string): Promise<SessionRow> => {
  const s = await prisma.lmsClassroomSession.findFirst({ where: { id, isDeleted: false }, include });
  if (!s) throw NotFound('Session not found');
  return s;
};
const trainersOf = async (rows: { trainerId: string | null }[]) => {
  const t = await prisma.lmsTrainer.findMany({ where: { id: { in: rows.map((r) => r.trainerId).filter((x): x is string => !!x) } }, select: { id: true, name: true, userId: true } });
  return new Map(t.map((x) => [x.id, x]));
};
const sessionOut = (s: SessionRow, trainers: Awaited<ReturnType<typeof trainersOf>>) => {
  const n = (st: string) => s.attendance.filter((a) => a.status === st).length;
  const rated = s.attendance.filter((a) => a.feedbackRating !== null);
  return {
    id: s.id, session_no: s.sessionNo, title: s.title, status: s.status, mode: s.mode, location: s.location, starts_at: s.startsAt, ends_at: s.endsAt, capacity: s.capacity, passing_score: s.passingScore,
    course: s.course, trainer_id: s.trainerId, trainer_name: s.trainerId ? trainers.get(s.trainerId)?.name ?? null : null, registered: s.attendance.length, attended: n('ATTENDED'), absent: n('ABSENT') + n('EXCUSED'),
    rating: rated.length ? Math.round((rated.reduce((t, a) => t + a.feedbackRating!, 0) / rated.length) * 10) / 10 : null,
  };
};

export const listSessions = async (f: In<typeof SessionQuery>) => {
  const now = new Date();
  const has = f.q ? { contains: f.q, mode: 'insensitive' as const } : null;
  const rows = await prisma.lmsClassroomSession.findMany({
    where: {
      isDeleted: false, ...(f.course_id ? { courseId: f.course_id } : {}),
      // A session that has started stays under "upcoming" until it is closed.
      ...(f.when === 'upcoming' ? { status: { in: ['SCHEDULED', 'IN_PROGRESS'] } } : f.when === 'past' ? { status: { in: ['COMPLETED', 'CANCELLED'] } } : {}),
      ...(has ? { OR: [{ title: has }, { sessionNo: has }, { location: has }, { course: { title: has } }] } : {}),
    },
    include, orderBy: { startsAt: f.when === 'upcoming' ? 'asc' : 'desc' }, take: 300,
  });
  const trainers = await trainersOf(rows);
  return { data: rows.map((s) => ({ ...sessionOut(s, trainers), to_close: s.status === 'SCHEDULED' && (s.endsAt ?? s.startsAt) < now })) };
};

/** People who run sessions see the roster; a participant sees the session and their own line. */
export const getSession = async (id: string, viewerId: string) => {
  const s = await sessionRow(id);
  const keys = await getEffectivePermissionKeys(viewerId);
  const staff = keys.has(PERM.sessions) || keys.has(PERM.runSessions);
  if (!staff && !s.attendance.some((a) => a.userId === viewerId)) throw NotFound('Session not found');
  const list = staff ? s.attendance : s.attendance.filter((a) => a.userId === viewerId);
  const [trainers, people, names, signature] = await Promise.all([
    trainersOf([s]), peopleCards(list.map((a) => a.userId)), userNames([s.closedById, ...list.map((a) => a.markedById)]),
    s.signatureId ? prisma.eSignature.findUnique({ where: { id: s.signatureId } }) : null,
  ]);
  const run = keys.has(PERM.runSessions);
  const open = s.status === 'SCHEDULED';
  return {
    ...sessionOut(s, trainers), agenda: s.agenda, meeting_url: s.meetingUrl, cancel_reason: s.cancelReason, closed_at: s.closedAt, closed_by_name: s.closedById ? names.get(s.closedById) ?? null : null,
    signature: signature ? { name: signature.userName, meaning: signature.meaning, signed_at: signature.signedAt } : null,
    close_block: open ? closeBlock({ startsAt: s.startsAt, passingScore: s.passingScore, people: s.attendance }) : null,
    can: { edit: run && open, mark: run && open && s.startsAt.getTime() <= Date.now(), feedback: s.status === 'COMPLETED' && s.attendance.some((a) => a.userId === viewerId && a.status === 'ATTENDED' && a.feedbackAt === null) },
    roster: list
      .map((a) => ({
        user_id: a.userId, person: people.get(a.userId) ?? null, status: a.status, score: a.score, remarks: a.remarks, passed: sessionPassed(a, s.passingScore), marked_at: a.markedAt, marked_by_name: a.markedById ? names.get(a.markedById) ?? null : null,
        feedback_rating: a.feedbackRating, feedback_comment: a.feedbackComment, is_me: a.userId === viewerId,
      }))
      .sort((a, b) => (a.person?.name ?? '').localeCompare(b.person?.name ?? '')),
  };
};

const checkTrainer = async (trainerId: string | null, courseCode: string, at: { startsAt: Date; endsAt: Date | null }, exceptId?: string) => {
  if (!trainerId) return;
  const t = await trainerRow(trainerId);
  const block = trainerBlock(t, courseCode, at.startsAt);
  if (block) throw refuse('TRAINER_NOT_ALLOWED', block);
  const day = 86_400_000;
  const near = await prisma.lmsClassroomSession.findMany({ where: { trainerId, isDeleted: false, status: 'SCHEDULED', id: { not: exceptId }, startsAt: { gte: new Date(at.startsAt.getTime() - day), lte: new Date((at.endsAt ?? at.startsAt).getTime() + day) } } });
  const clash = near.find((s) => overlaps(s, at));
  if (clash) throw refuse('TRAINER_BUSY', `${t.name} already has a session at that time: ${clash.sessionNo ?? clash.title}.`, 409);
};
const sessionData = (b: In<typeof SessionUpdate>) => ({
  title: b.title, trainerId: b.trainer_id, mode: b.mode, location: b.location, meetingUrl: b.meeting_url, startsAt: b.starts_at, endsAt: b.ends_at, capacity: b.capacity, passingScore: b.passing_score, agenda: b.agenda,
});

export const createSession = async (b: In<typeof SessionCreate>, actorId: string) => {
  const course = await latestPublished(b.course_id);
  const { type } = await prisma.lmsCourse.findUniqueOrThrow({ where: { id: course.id }, select: { type: true } });
  if (!needsAttendance(type)) throw BadRequest('Sessions are for classroom and blended courses');
  if (b.capacity && b.user_ids.length > b.capacity) throw BadRequest(`The session has ${b.capacity} seats and ${b.user_ids.length} people were chosen`);
  await checkTrainer(b.trainer_id, course.code, { startsAt: b.starts_at, endsAt: b.ends_at });
  if (b.user_ids.length) await assertVisible(actorId, b.user_ids);
  const s = await prisma.lmsClassroomSession.create({ data: { ...sessionData(b), courseId: course.id, sessionNo: await nextNumber('TS', { perYear: true }), createdById: actorId } });
  if (b.plan_item_id) await prisma.lmsAnnualPlanItem.updateMany({ where: { id: b.plan_item_id, status: 'PLANNED' }, data: { sessionId: s.id } });
  if (b.user_ids.length) await addPeople(s.id, { user_ids: b.user_ids }, actorId);
  return getSession(s.id, actorId);
};

const when = (d: Date) => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(d);
const tellAll = async (s: SessionRow, title: string, body: string) => {
  for (const a of s.attendance) await notify({ userId: a.userId, type: 'SYSTEM', title: `${title}: ${s.title}`, body, entityType: 'LmsClassroomSession', entityId: s.id }).catch(() => undefined);
};

export const updateSession = async (id: string, b: In<typeof SessionUpdate>, actorId: string) => {
  const s = await sessionRow(id);
  if (s.status !== 'SCHEDULED') throw Conflict('Only a scheduled session can be changed');
  if (b.capacity && s.attendance.length > b.capacity) throw BadRequest(`${s.attendance.length} people are already registered`);
  await checkTrainer(b.trainer_id, s.course.code, { startsAt: b.starts_at, endsAt: b.ends_at }, id);
  await prisma.lmsClassroomSession.update({ where: { id }, data: sessionData(b) });
  if (s.startsAt.getTime() !== b.starts_at.getTime() || s.location !== b.location) await tellAll(s, 'Session changed', `Now ${when(b.starts_at)}${b.location ? ` · ${b.location}` : ''}`);
  return getSession(id, actorId);
};
export const cancelSession = async (id: string, reason: string) => {
  const s = await sessionRow(id);
  if (s.status !== 'SCHEDULED') throw Conflict('Only a scheduled session can be cancelled');
  await prisma.lmsClassroomSession.update({ where: { id }, data: { status: 'CANCELLED', cancelReason: reason } });
  await prisma.lmsAnnualPlanItem.updateMany({ where: { sessionId: id, status: 'PLANNED' }, data: { sessionId: null } });
  await tellAll(s, 'Session cancelled', reason);
  return { ok: true };
};

/** Registering someone also assigns them the course, so attendance has something to complete. */
export const addPeople = async (id: string, b: In<typeof AddPeople>, actorId: string) => {
  const s = await sessionRow(id);
  if (s.status !== 'SCHEDULED') throw Conflict('People can be added only to a scheduled session');
  await assertVisible(actorId, b.user_ids);
  const fresh = b.user_ids.filter((u) => !s.attendance.some((a) => a.userId === u));
  if (s.capacity && s.attendance.length + fresh.length > s.capacity) throw refuse('SESSION_FULL', `Only ${Math.max(0, s.capacity - s.attendance.length)} seats are left.`, 409);
  const course = await prisma.lmsCourse.findUniqueOrThrow({ where: { id: s.courseId }, select: { id: true, code: true, title: true, version: true, validityMonths: true } });
  for (const userId of fresh) {
    await enrollIfAbsent(course, userId, 'DIRECT', { dueDate: s.startsAt, assignedById: actorId, sourceRef: s.id });
    const e = await prisma.lmsEnrollment.findUnique({ where: { courseId_userId_courseVersion: { courseId: course.id, userId, courseVersion: course.version } }, select: { id: true } });
    await prisma.lmsSessionAttendance.upsert({ where: { sessionId_userId: { sessionId: id, userId } }, create: { sessionId: id, userId, enrollmentId: e?.id ?? null, registeredById: actorId }, update: {} });
    await notify({ userId, type: 'TASK_ASSIGNED', title: `Classroom session: ${s.title}`, body: `${when(s.startsAt)}${s.location ? ` · ${s.location}` : ''}`, entityType: 'LmsClassroomSession', entityId: id }).catch(() => undefined);
  }
  return { added: fresh.length };
};
export const removePerson = async (id: string, userId: string) => {
  const s = await sessionRow(id);
  if (s.status !== 'SCHEDULED') throw Conflict('The session is closed');
  const n = await prisma.lmsSessionAttendance.deleteMany({ where: { sessionId: id, userId, status: 'REGISTERED' } });
  if (!n.count) throw Conflict('Attendance is already marked for this person');
  return { ok: true };
};

export const markAttendance = async (id: string, b: In<typeof Attendance>, actorId: string) => {
  const s = await sessionRow(id);
  if (s.status !== 'SCHEDULED') throw Conflict('The session is closed');
  if (s.startsAt.getTime() > Date.now()) throw Conflict('Attendance can be marked once the session has started');
  assertOtherPerson(actorId, b.marks.map((m) => m.user_id), 'OWN_ATTENDANCE', 'You cannot mark your own attendance.');
  if (b.marks.some((m) => !s.attendance.some((a) => a.userId === m.user_id))) throw BadRequest('Someone on the list is not registered for this session');
  const now = new Date();
  await prisma.$transaction(b.marks.map((m) =>
    prisma.lmsSessionAttendance.update({
      where: { sessionId_userId: { sessionId: id, userId: m.user_id } },
      data: { status: m.status, score: m.status === 'ATTENDED' ? m.score : null, remarks: m.remarks, markedById: m.status === 'REGISTERED' ? null : actorId, markedAt: m.status === 'REGISTERED' ? null : now },
    })));
  return getSession(id, actorId);
};

/** The signed attendance sheet. Everyone who passed gets the course completed, unless lessons or an exam remain. */
export const closeSession = async (id: string, input: In<typeof Signed>, actorId: string) => {
  const s = await sessionRow(id);
  if (s.status !== 'SCHEDULED') throw Conflict('The session is already closed');
  assertOtherPerson(actorId, s.attendance.map((a) => a.userId), 'OWN_ATTENDANCE', 'A participant cannot sign the attendance sheet.');
  const block = closeBlock({ startsAt: s.startsAt, passingScore: s.passingScore, people: s.attendance });
  if (block) throw refuse('SESSION_NOT_READY', block, 409);
  const sign = { entityType: 'LmsClassroomSession', entityId: id, meaning: 'Attendance confirmed', reason: input.reason };
  const signer = await verifySigner({ ...sign, credential: input.credential }, actorId);
  const { signatureId } = await signedChange(sign, signer, async (tx) => {
    const n = await tx.lmsClassroomSession.updateMany({ where: { id, status: 'SCHEDULED' }, data: { status: 'COMPLETED', closedById: actorId, closedAt: new Date() } });
    if (!n.count) throw Conflict('The session is already closed');
  });
  await prisma.lmsClassroomSession.update({ where: { id }, data: { signatureId } });
  for (const a of s.attendance) if (a.enrollmentId && sessionPassed(a, s.passingScore)) await recomputeEnrollment(a.enrollmentId, a.userId);
  await prisma.lmsAnnualPlanItem.updateMany({ where: { sessionId: id, status: 'PLANNED' }, data: { status: 'DONE', completedOn: s.startsAt } });
  for (const a of s.attendance.filter((x) => x.status === 'ATTENDED')) await notify({ userId: a.userId, type: 'SYSTEM', title: `Give feedback: ${s.title}`, body: 'It takes a minute and helps improve the training.', entityType: 'LmsClassroomSession', entityId: id }).catch(() => undefined);
  return getSession(id, actorId);
};

export const giveFeedback = async (id: string, b: In<typeof Feedback>, userId: string) => {
  const n = await prisma.lmsSessionAttendance.updateMany({ where: { sessionId: id, userId, status: 'ATTENDED', feedbackAt: null, session: { status: 'COMPLETED' } }, data: { feedbackRating: b.rating, feedbackComment: b.comment, feedbackAt: new Date() } });
  if (!n.count) throw Conflict('Feedback can be given once, by those who attended, after the session is closed');
  return { ok: true };
};

// ─────────────────────────── Training done elsewhere ───────────────────────────

export const listExternal = async (viewerId: string) => {
  const allowed = await visiblePeople(viewerId);
  const rows = await prisma.lmsTrainingRecord.findMany({ where: { origin: 'EXTERNAL', ...(allowed ? { userId: { in: allowed } } : {}) }, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 500 });
  const [people, names] = await Promise.all([peopleCards(rows.map((r) => r.userId)), userNames([...rows.map((r) => r.verifiedById), ...rows.map((r) => r.createdById)])]);
  return {
    data: rows.map((r) => ({
      id: r.id, record_no: r.recordNo, user_id: r.userId, person: people.get(r.userId) ?? null, title: r.title, provider: r.provider, completed_at: r.completedAt, expires_at: r.expiresAt, hours: r.hours, score: r.score, remarks: r.remarks, status: r.status,
      created_by_id: r.createdById, created_by_name: r.createdById ? names.get(r.createdById) ?? null : null, verified_by_name: r.verifiedById ? names.get(r.verifiedById) ?? null : null, verified_at: r.verifiedAt, verify_note: r.verifyNote,
    })),
  };
};
/** Anyone may enter their own; entering for others needs the right to assign training. */
export const addExternal = async (b: In<typeof ExternalRecord>, actorId: string) => {
  if (b.user_id !== actorId) {
    if (!(await getEffectivePermissionKeys(actorId)).has(PERM.assign)) throw refuse('NOT_ALLOWED', 'You can enter only your own training.', 403);
    await assertVisible(actorId, [b.user_id]);
  }
  const r = await prisma.lmsTrainingRecord.create({
    data: { recordNo: await nextNumber('TRN', { perYear: true }), origin: 'EXTERNAL', status: 'PENDING', userId: b.user_id, title: b.title, provider: b.provider, completedAt: b.completed_at, expiresAt: b.expires_at, hours: b.hours, score: b.score, remarks: b.remarks, createdById: actorId },
  });
  return { id: r.id, record_no: r.recordNo };
};
export const decideExternal = async (id: string, input: In<typeof Decision>, actorId: string) => {
  const r = await prisma.lmsTrainingRecord.findFirst({ where: { id, origin: 'EXTERNAL' } });
  if (!r) throw NotFound('Record not found');
  await assertVisible(actorId, [r.userId]);
  if (r.status !== 'PENDING') throw Conflict('This record is already decided');
  assertOtherPerson(actorId, [r.createdById, r.userId], 'OWN_RECORD', 'You cannot verify a record that you entered or that is about you.');
  const sign = { entityType: 'LmsTrainingRecord', entityId: id, meaning: input.approve ? 'Evidence verified' : 'Evidence rejected', reason: input.reason };
  const signer = await verifySigner({ ...sign, credential: input.credential }, actorId);
  await signedChange(sign, signer, (tx) => tx.lmsTrainingRecord.update({ where: { id }, data: { status: input.approve ? 'VERIFIED' : 'REJECTED', verifiedById: actorId, verifiedAt: new Date(), verifyNote: input.reason } }));
  return { ok: true };
};
