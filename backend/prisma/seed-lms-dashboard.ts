/**
 * Practice data for the Training overview board, so every widget has something
 * to show: eight published courses and, for each active user, an assignment to
 * every one of them spread over the last four months (completed on time and
 * late, in progress, due soon, overdue, failed, waived), with exam attempts
 * (passed, failed, waiting for grading) and certificates (in force, expiring,
 * expired).
 *
 *   npm run db:seed:lms-dashboard             add the practice rows
 *   npm run db:seed:lms-dashboard -- --remove take them out again
 *
 * Every course carries the code prefix DEMO-TRN- and every certificate the
 * serial prefix DEMO-TRN-CERT-; assignments, exams and attempts hang off those
 * courses, so removal touches nothing else. Running it twice adds nothing the
 * second time. It creates no users: it assigns to the active users already
 * there, who will see these courses under My Training until they are removed.
 */
import { prisma } from '../src/lib/prisma';

const DAY = 86_400_000;
const at = (days: number, hour = 10) => new Date(Date.now() + days * DAY + (hour - 12) * 3_600_000);
const P = 'DEMO-TRN-';
const pad = (n: number, w = 3) => String(n).padStart(w, '0');
const demo = { startsWith: P };

// code suffix, title, category, type, validity (months), exam pass mark (null = no exam)
const COURSES = [
  ['001', 'GMP Fundamentals', 'Quality', 'ELEARNING', 12, 70],
  ['002', 'Good Documentation Practice', 'Quality', 'ELEARNING', 12, 80],
  ['003', 'Data Integrity and ALCOA+', 'Quality', 'ELEARNING', 24, 80],
  ['004', 'SOP: Deviation Reporting', 'SOP', 'DOC_ACK', 12, null],
  ['005', 'SOP: Change Control', 'SOP', 'DOC_ACK', 12, null],
  ['006', 'Cleanroom Gowning Practical', 'EHS', 'CLASSROOM', 12, 70],
  ['007', 'Laboratory Safety', 'EHS', 'BLENDED', 24, 70],
  ['008', 'Analytical Method Validation', 'Laboratory', 'ELEARNING', null, 75],
] as const;

type Kind = 'DONE' | 'DONE_LATE' | 'IN_PROGRESS' | 'DUE_SOON' | 'OVERDUE' | 'FAILED' | 'NO_DUE' | 'WAIVED';
// One row per user slot, one column per course: a fixed pattern, so every run gives the same board.
const PATTERN: Kind[][] = [
  ['DONE', 'DONE', 'DONE', 'DONE', 'DONE_LATE', 'DONE', 'IN_PROGRESS', 'DUE_SOON'],
  ['DONE', 'DONE', 'DONE_LATE', 'DONE', 'DUE_SOON', 'OVERDUE', 'DONE', 'FAILED'],
  ['DONE', 'DONE_LATE', 'IN_PROGRESS', 'DONE', 'DONE', 'DUE_SOON', 'OVERDUE', 'FAILED'],
  ['DONE', 'DONE', 'DONE', 'OVERDUE', 'DONE', 'DONE', 'DUE_SOON', 'IN_PROGRESS'],
  ['DONE_LATE', 'IN_PROGRESS', 'DONE', 'DONE', 'OVERDUE', 'DONE', 'DONE', 'NO_DUE'],
  ['DONE', 'DUE_SOON', 'OVERDUE', 'DONE', 'DONE', 'IN_PROGRESS', 'WAIVED', 'FAILED'],
  ['DONE', 'DONE', 'DUE_SOON', 'DUE_SOON', 'NO_DUE', 'OVERDUE', 'DONE', 'DONE'],
  ['OVERDUE', 'DONE', 'DONE', 'IN_PROGRESS', 'DONE', 'DONE_LATE', 'DUE_SOON', 'WAIVED'],
];
const SOURCES = ['MATRIX', 'MATRIX', 'ROLE', 'DEPARTMENT', 'DIRECT', 'MATRIX', 'CURRICULUM', 'SELF'] as const;

async function remove() {
  const course = { code: demo };
  await prisma.lmsAssessmentAttempt.deleteMany({ where: { assessment: { course } } });
  await prisma.lmsEnrollment.deleteMany({ where: { course } });
  await prisma.lmsCertificate.deleteMany({ where: { serial: demo } });
  await prisma.lmsAssessment.deleteMany({ where: { course } });
  await prisma.lmsCourse.deleteMany({ where: course });
  console.log('Practice training rows removed.');
}

async function add() {
  if (await prisma.lmsCourse.findFirst({ where: { code: demo } })) {
    console.log('Practice training rows are already there. Use --remove first to rebuild them.');
    return;
  }
  const users = await prisma.user.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, take: PATTERN.length, select: { id: true } });
  if (!users.length) throw new Error('No active users found. Run npm run db:seed first.');
  const owner = users[0].id;

  const courses = [];
  for (const [n, title, category, type, validityMonths, passMark] of COURSES) {
    const course = await prisma.lmsCourse.create({ data: {
      code: `${P}${n}`, title, category, type, status: 'PUBLISHED', version: 1, isLatestVersion: true,
      description: 'Practice course for the Training overview board.',
      passingScore: passMark, validityMonths, estimatedMinutes: 30, effectiveDate: at(-130), publishedAt: at(-130), publishedById: owner,
      isCatalogVisible: false, allowSelfEnroll: false, ownerId: owner, createdById: owner,
    } });
    const exam = passMark == null ? null : await prisma.lmsAssessment.create({ data: { courseId: course.id, title: `${title}: final exam`, passingScore: passMark, maxAttempts: 3, requireESign: true, createdById: owner } });
    courses.push({ ...course, exam });
  }

  let certNo = 0;
  let waitingForGrading = 0;
  const counts: Record<string, number> = {};
  for (const [u, user] of users.entries()) {
    for (const [c, course] of courses.entries()) {
      const kind = PATTERN[u][c];
      const k = u * courses.length + c; // 0..63, spreads the dates
      counts[kind] = (counts[kind] ?? 0) + 1;
      const assignedAt = at(-(110 - ((k * 13) % 100)));               // 10 to 110 days ago
      const agoAssigned = Math.round((Date.now() - assignedAt.getTime()) / DAY);
      const base = { courseId: course.id, courseVersion: 1, userId: user.id, source: SOURCES[(u + c) % SOURCES.length], assignedById: owner, assignedAt };
      const attempt = (data: { attemptNo: number; status: 'SUBMITTED' | 'GRADED'; score?: number; passed?: boolean; submittedAt: Date }, enrollmentId: string) =>
        course.exam && prisma.lmsAssessmentAttempt.create({ data: {
          assessmentId: course.exam.id, enrollmentId, userId: user.id, ...data,
          startedAt: new Date(data.submittedAt.getTime() - 1_800_000), gradedAt: data.status === 'GRADED' ? data.submittedAt : null, gradedById: data.status === 'GRADED' ? owner : null,
        } });

      if (kind === 'DONE' || kind === 'DONE_LATE') {
        // Finished some days after assignment; due date just after (on time) or just before (late).
        const doneAgo = Math.max(1, Math.min(agoAssigned - (kind === 'DONE' ? 2 : 8), 2 + ((k * 7) % 80)));
        const completedAt = at(-doneAgo, 15);
        const dueDate = at(-doneAgo + (kind === 'DONE' ? 4 + (k % 9) : -(2 + (k % 6))));
        const score = course.exam ? 74 + ((k * 5) % 24) : null;
        const e = await prisma.lmsEnrollment.create({ data: { ...base, status: 'COMPLETED', dueDate, startedAt: new Date(completedAt.getTime() - 2 * DAY), completedAt, progressPct: 100, score } });
        // The first course's exam is the hard one: most people needed a second try.
        const retry = c === 0 ? u % 4 !== 3 : k % 5 === 0;
        if (retry) await attempt({ attemptNo: 1, status: 'GRADED', score: 45 + (k % 20), passed: false, submittedAt: new Date(completedAt.getTime() - DAY) }, e.id);
        if (course.exam) await attempt({ attemptNo: retry ? 2 : 1, status: 'GRADED', score: score!, passed: true, submittedAt: completedAt }, e.id);
        if (course.validityMonths) {
          certNo += 1;
          // Mostly a full validity period from completion; a few close to lapsing and one already lapsed.
          const expiresAt = certNo === 4 ? at(-9) : certNo % 9 === 2 ? at(12 + certNo) : certNo % 7 === 3 ? at(40 + certNo) : certNo % 5 === 1 ? at(70 + certNo * 3) : new Date(completedAt.getTime() + course.validityMonths * 30 * DAY);
          const cert = await prisma.lmsCertificate.create({ data: { serial: `${P}CERT-${pad(certNo, 4)}`, courseId: course.id, userId: user.id, issuedAt: completedAt, expiresAt, verifyToken: `demo-trn-cert-${pad(certNo, 4)}-${user.id.slice(0, 8)}` } });
          await prisma.lmsEnrollment.update({ where: { id: e.id }, data: { certificateId: cert.id } });
        }
      } else if (kind === 'IN_PROGRESS') {
        const e = await prisma.lmsEnrollment.create({ data: { ...base, status: 'IN_PROGRESS', dueDate: at(35 + (k % 100)), startedAt: at(-Math.min(agoAssigned, 6)), progressPct: 25 + ((k * 11) % 60) } });
        // A few have sat the exam and are waiting for a grader.
        if (course.exam && waitingForGrading < 4) { waitingForGrading += 1; await attempt({ attemptNo: 1, status: 'SUBMITTED', submittedAt: at(-[1, 3, 6, 10][waitingForGrading - 1]) }, e.id); }
      } else if (kind === 'DUE_SOON') {
        await prisma.lmsEnrollment.create({ data: { ...base, status: k % 2 ? 'ASSIGNED' : 'IN_PROGRESS', dueDate: at(2 + ((k * 3) % 27)), startedAt: k % 2 ? null : at(-4), progressPct: k % 2 ? 0 : 40 } });
      } else if (kind === 'OVERDUE') {
        await prisma.lmsEnrollment.create({ data: { ...base, status: k % 3 ? 'ASSIGNED' : 'IN_PROGRESS', dueDate: at(-Math.min(agoAssigned - 1, [3, 6, 11, 19, 26, 38, 52, 71][counts.OVERDUE % 8])), startedAt: k % 3 ? null : at(-Math.min(agoAssigned, 20)), progressPct: k % 3 ? 0 : 30 } });
      } else if (kind === 'FAILED') {
        const failedAt = at(-(4 + (k % 20)), 14);
        const e = await prisma.lmsEnrollment.create({ data: { ...base, status: 'FAILED', dueDate: at(20 + (k % 30)), startedAt: new Date(failedAt.getTime() - 3 * DAY), progressPct: 100, score: 48 + (k % 15) } });
        for (const no of [1, 2, 3]) await attempt({ attemptNo: no, status: 'GRADED', score: 40 + ((k + no * 7) % 30), passed: false, submittedAt: new Date(failedAt.getTime() - (3 - no) * DAY) }, e.id);
      } else if (kind === 'NO_DUE') {
        await prisma.lmsEnrollment.create({ data: { ...base, status: 'ASSIGNED', dueDate: null } });
      } else {
        await prisma.lmsEnrollment.create({ data: { ...base, status: 'WAIVED', dueDate: at(15), waivedById: owner, waiverReason: 'Practice data: equivalent qualification on file.' } });
      }
    }
  }
  console.log(`Practice training rows added: ${courses.length} courses, ${users.length * courses.length} assignments for ${users.length} users, ${certNo} certificates.`);
  console.log(Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · '));
}

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
