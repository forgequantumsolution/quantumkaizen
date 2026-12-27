/**
 * LMS certificates + reporting service (Phase 6).
 *
 * Certificates are issued on exam pass (see lms-exam.service.ts). Here we expose
 * a learner's certificates, a public QR-verification endpoint (no auth), a
 * compliance dashboard (completion / overdue / expiring / by-department), and a
 * per-employee training transcript. PDFs are rendered client-side (print), so we
 * return structured data rather than binary files.
 */
import { prisma } from '../../lib/prisma';
import { Forbidden, NotFound } from '../../lib/httpError';
import type { ReportFilter } from './lms.schema';

const DAY = 24 * 3600 * 1000;

const resolveNames = async (userIds: string[]) => {
  const ids = [...new Set(userIds)];
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, departmentId: true } })
    : [];
  return new Map(users.map((u) => [u.id, u]));
};

// ─────────────────────────── Certificates ───────────────────────────
export const listMyCertificates = async (userId: string) => {
  const rows = await prisma.lmsCertificate.findMany({
    where: { userId },
    include: { course: { select: { title: true, code: true } } },
    orderBy: { issuedAt: 'desc' },
  });
  const now = Date.now();
  return rows.map((c) => ({
    id: c.id,
    serial: c.serial,
    course_id: c.courseId,
    course_title: c.course.title,
    course_code: c.course.code,
    issued_at: c.issuedAt,
    expires_at: c.expiresAt,
    expired: !!c.expiresAt && c.expiresAt.getTime() < now,
    verify_token: c.verifyToken,
  }));
};

export const getCertificate = async (id: string, userId: string) => {
  const c = await prisma.lmsCertificate.findUnique({
    where: { id },
    include: { course: { select: { title: true, code: true } } },
  });
  if (!c) throw NotFound('Certificate not found');
  if (c.userId !== userId) throw Forbidden('This certificate belongs to another user');
  const names = await resolveNames([c.userId]);
  return {
    id: c.id,
    serial: c.serial,
    course_title: c.course.title,
    course_code: c.course.code,
    holder_name: names.get(c.userId)?.name ?? null,
    issued_at: c.issuedAt,
    expires_at: c.expiresAt,
    expired: !!c.expiresAt && c.expiresAt.getTime() < Date.now(),
    verify_token: c.verifyToken,
  };
};

// Public — no auth. Returns minimal validity info for a QR scan.
export const verifyCertificate = async (token: string) => {
  const c = await prisma.lmsCertificate.findFirst({
    where: { verifyToken: token },
    include: { course: { select: { title: true, code: true } } },
  });
  if (!c) return { valid: false as const };
  const names = await resolveNames([c.userId]);
  const expired = !!c.expiresAt && c.expiresAt.getTime() < Date.now();
  return {
    valid: !expired,
    expired,
    serial: c.serial,
    course_title: c.course.title,
    holder_name: names.get(c.userId)?.name ?? null,
    issued_at: c.issuedAt,
    expires_at: c.expiresAt,
  };
};

// ─────────────────────── Shared reporting data access ───────────────────────
// Enrolled users, resolved with their org dimensions (department / role / site)
// so the dashboard can break completion down along any of them.
type OrgUser = {
  id: string;
  name: string;
  departmentId: string | null;
  departmentName: string | null;
  roleId: string | null;
  roleName: string | null;
  siteId: string | null;
  siteName: string | null;
};

// Turn the org filters (role/department/site) into the set of user IDs they
// match. Returns null when no org filter is set, meaning "don't restrict".
const resolveFilterUserIds = async (f: ReportFilter): Promise<string[] | null> => {
  const and: Record<string, string>[] = [];
  if (f.role_id) and.push({ roleId: f.role_id });
  if (f.department_id) and.push({ departmentId: f.department_id });
  if (f.site_id) and.push({ siteId: f.site_id });
  if (!and.length) return null;
  const users = await prisma.user.findMany({ where: { AND: and }, select: { id: true } });
  return users.map((u) => u.id);
};

const loadOrgUsers = async (userIds: string[]): Promise<Map<string, OrgUser>> => {
  const ids = [...new Set(userIds)];
  const users = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          name: true,
          department: { select: { id: true, name: true } },
          role: { select: { id: true, name: true } },
          site: { select: { id: true, name: true } },
        },
      })
    : [];
  return new Map(
    users.map((u) => [
      u.id,
      {
        id: u.id,
        name: u.name,
        departmentId: u.department?.id ?? null,
        departmentName: u.department?.name ?? null,
        roleId: u.role?.id ?? null,
        roleName: u.role?.name ?? null,
        siteId: u.site?.id ?? null,
        siteName: u.site?.name ?? null,
      },
    ]),
  );
};

// Enrollments matching the filter, joined with course + certificate + org user.
const loadReportEnrollments = async (f: ReportFilter, userIds: string[] | null) => {
  const where: Record<string, unknown> = {
    course: f.course_id ? { isDeleted: false, id: f.course_id } : { isDeleted: false },
  };
  if (userIds) where.userId = { in: userIds };
  if (f.from || f.to) {
    where.assignedAt = { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) };
  }
  const enrollments = await prisma.lmsEnrollment.findMany({
    where,
    include: {
      course: { select: { code: true, title: true, type: true } },
      certificate: { select: { serial: true, expiresAt: true } },
    },
    orderBy: { assignedAt: 'desc' },
  });
  const orgUsers = await loadOrgUsers(enrollments.map((e) => e.userId));
  return { enrollments, orgUsers };
};

type ReportEnrollment = Awaited<ReturnType<typeof loadReportEnrollments>>['enrollments'][number];
const isOverdue = (e: ReportEnrollment, now: number) =>
  !!e.dueDate && e.dueDate.getTime() < now && e.status !== 'COMPLETED' && e.status !== 'WAIVED';

// ─────────────────────────── Compliance dashboard ───────────────────────────
// Filterable by department / role / site / course / assigned-date range. Returns
// a headline summary plus completion broken down by each org dimension, an
// assessment (exam) pass/fail rollup, and certificates expiring in the next 60d.
export const complianceReport = async (filter: ReportFilter = {}) => {
  const now = Date.now();
  const userIds = await resolveFilterUserIds(filter);
  const { enrollments, orgUsers } = await loadReportEnrollments(filter, userIds);

  const total = enrollments.length;
  const completed = enrollments.filter((e) => e.status === 'COMPLETED').length;
  const inProgress = enrollments.filter((e) => e.status === 'IN_PROGRESS' || e.status === 'ASSIGNED').length;
  const failed = enrollments.filter((e) => e.status === 'FAILED').length;
  const overdue = enrollments.filter((e) => isOverdue(e, now)).length;

  const matrix = enrollments.filter((e) => e.source === 'MATRIX');
  const matrixCompleted = matrix.filter((e) => e.status === 'COMPLETED').length;

  // Generic grouping over any org dimension, sharing the same completion/overdue
  // roll-up so by-department / by-role / by-site stay consistent.
  const groupBy = (keyOf: (u?: OrgUser) => string | null, labelOf: (u?: OrgUser) => string | null) => {
    const map = new Map<string, { key: string; name: string; total: number; completed: number; overdue: number }>();
    for (const e of enrollments) {
      const u = orgUsers.get(e.userId);
      const key = keyOf(u) ?? 'none';
      const label = key === 'none' ? 'Unassigned' : labelOf(u) ?? 'Unknown';
      const row = map.get(key) ?? { key, name: label, total: 0, completed: 0, overdue: 0 };
      row.total++;
      if (e.status === 'COMPLETED') row.completed++;
      if (isOverdue(e, now)) row.overdue++;
      map.set(key, row);
    }
    return [...map.values()]
      .map((d) => ({ ...d, completion_rate: d.total ? Math.round((d.completed / d.total) * 100) : 0 }))
      .sort((a, b) => b.total - a.total);
  };

  // Assessment (exam) analytics — decided attempts only (pass/fail determined),
  // scoped by the same user/course/date filters.
  const attemptWhere: Record<string, unknown> = { passed: { not: null } };
  if (userIds) attemptWhere.userId = { in: userIds };
  if (filter.course_id) attemptWhere.assessment = { courseId: filter.course_id };
  if (filter.from || filter.to) {
    attemptWhere.submittedAt = { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) };
  }
  const attempts = await prisma.lmsAssessmentAttempt.findMany({
    where: attemptWhere,
    select: { userId: true, score: true, passed: true },
  });
  const attScored = attempts.filter((a) => a.score !== null);
  const attPassed = attempts.filter((a) => a.passed === true).length;

  // Expiring certificates (next 60 days), scoped to the filtered users.
  const horizon = new Date(now + 60 * DAY);
  const certWhere: Record<string, unknown> = { expiresAt: { not: null, gte: new Date(now), lte: horizon } };
  if (userIds) certWhere.userId = { in: userIds };
  const expiringRows = await prisma.lmsCertificate.findMany({
    where: certWhere,
    include: { course: { select: { title: true } } },
    orderBy: { expiresAt: 'asc' },
  });
  const expCertNames = await resolveNames(expiringRows.map((c) => c.userId));

  return {
    summary: {
      total,
      completed,
      in_progress: inProgress,
      failed,
      overdue,
      completion_rate: total ? Math.round((completed / total) * 100) : 0,
      matrix_total: matrix.length,
      matrix_coverage: matrix.length ? Math.round((matrixCompleted / matrix.length) * 100) : 0,
    },
    by_department: groupBy((u) => u?.departmentId ?? null, (u) => u?.departmentName ?? null),
    by_role: groupBy((u) => u?.roleId ?? null, (u) => u?.roleName ?? null),
    by_site: groupBy((u) => u?.siteId ?? null, (u) => u?.siteName ?? null),
    assessment: {
      attempts: attempts.length,
      passed: attPassed,
      failed: attempts.length - attPassed,
      pass_rate: attempts.length ? Math.round((attPassed / attempts.length) * 100) : 0,
      avg_score: attScored.length
        ? Math.round(attScored.reduce((s, a) => s + (a.score ?? 0), 0) / attScored.length)
        : 0,
      learners: new Set(attempts.map((a) => a.userId)).size,
    },
    expiring_certificates: expiringRows.map((c) => ({
      id: c.id,
      serial: c.serial,
      course_title: c.course.title,
      holder_name: expCertNames.get(c.userId)?.name ?? null,
      expires_at: c.expiresAt,
    })),
  };
};

// ─────────────────────────── CSV export ───────────────────────────
const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : '');

// Enrollment-level CSV of the (filtered) training records — one row per
// enrollment, with the learner's org context and completion/certificate state.
export const enrollmentsCsv = async (filter: ReportFilter = {}) => {
  const userIds = await resolveFilterUserIds(filter);
  const { enrollments, orgUsers } = await loadReportEnrollments(filter, userIds);
  const header = [
    'Employee', 'Department', 'Role', 'Site', 'Course Code', 'Course Title', 'Type',
    'Version', 'Status', 'Source', 'Progress %', 'Score', 'Due Date', 'Assigned',
    'Completed', 'Certificate', 'Cert Expires',
  ];
  const rows = enrollments.map((e) => {
    const u = orgUsers.get(e.userId);
    return [
      u?.name ?? e.userId, u?.departmentName ?? '', u?.roleName ?? '', u?.siteName ?? '',
      e.course.code, e.course.title, e.course.type, e.courseVersion, e.status, e.source,
      e.progressPct, e.score ?? '', day(e.dueDate), day(e.assignedAt), day(e.completedAt),
      e.certificate?.serial ?? '', day(e.certificate?.expiresAt),
    ];
  });
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
};

// ─────────────────────────── Per-employee transcript ───────────────────────────
export const transcript = async (userId: string) => {
  const enrollments = await prisma.lmsEnrollment.findMany({
    where: { userId, course: { isDeleted: false } },
    include: { course: { select: { title: true, code: true, type: true } }, certificate: true },
    orderBy: { assignedAt: 'desc' },
  });
  const names = await resolveNames([userId]);
  const now = Date.now();
  return {
    user_id: userId,
    user_name: names.get(userId)?.name ?? null,
    items: enrollments.map((e) => ({
      enrollment_id: e.id,
      course_code: e.course.code,
      course_title: e.course.title,
      course_type: e.course.type,
      course_version: e.courseVersion,
      status: e.status,
      source: e.source,
      progress_pct: e.progressPct,
      score: e.score,
      due_date: e.dueDate,
      assigned_at: e.assignedAt,
      completed_at: e.completedAt,
      certificate_serial: e.certificate?.serial ?? null,
      certificate_expires_at: e.certificate?.expiresAt ?? null,
      certificate_expired: !!e.certificate?.expiresAt && e.certificate.expiresAt.getTime() < now,
    })),
  };
};

// ─────────────────────────── Training overview board ───────────────────────────
// One call for the Training dashboard (KPI strip, status, ageing, trends,
// worklist, snapshot). Read-only, derived from the same enrolment rows as the
// compliance report, so the totals agree with the Reports page. "State" figures
// (status, overdue, due dates, certificates) are as of now; "flow" figures
// (assigned, completed, exam results) cover the chosen period.
export interface OverviewFilter { days: number; year?: number; departmentId?: string }

/** Monday 00:00 UTC of the week holding `d`. */
const weekStart = (d: Date) => {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x;
};
const monthKey = (d: Date) => d.toISOString().slice(0, 7);
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : null);
const OVERDUE_BUCKETS: [string, number][] = [['1–7 d', 7], ['8–14 d', 14], ['15–30 d', 30], ['31–60 d', 60], ['> 60 d', Infinity]];
const NO_DEPARTMENT = 'none';

export const overview = async (filter: OverviewFilter) => {
  const now = new Date();
  const nowMs = now.getTime();
  const since = filter.year ? new Date(Date.UTC(filter.year, 0, 1)) : new Date(nowMs - filter.days * DAY);
  const until = filter.year && filter.year !== now.getUTCFullYear() ? new Date(Date.UTC(filter.year + 1, 0, 1)) : new Date(nowMs + 1);
  const inPeriod = (d: Date | null | undefined): d is Date => !!d && d >= since && d < until;

  const [{ enrollments: allEnrollments, orgUsers }, allAttempts, allCerts, courseStatus, matrixRules] = await Promise.all([
    loadReportEnrollments({}, null),
    prisma.lmsAssessmentAttempt.findMany({
      where: { status: { not: 'IN_PROGRESS' }, assessment: { isDeleted: false } },
      select: {
        id: true, userId: true, status: true, score: true, passed: true, submittedAt: true, attemptNo: true,
        assessment: { select: { title: true, course: { select: { code: true, title: true, isDeleted: true } }, module: { select: { course: { select: { code: true, title: true, isDeleted: true } } } } } },
      },
    }),
    prisma.lmsCertificate.findMany({
      where: { course: { isDeleted: false } },
      select: { id: true, serial: true, userId: true, issuedAt: true, expiresAt: true, course: { select: { code: true, title: true } } },
    }),
    prisma.lmsCourse.groupBy({ by: ['status'], where: { isDeleted: false, isLatestVersion: true }, _count: true }),
    prisma.lmsTrainingMatrixRule.count({ where: { isDeleted: false, isActive: true } }),
  ]);

  // Users seen only on attempts or certificates still need a name and department.
  const extraIds = [...allAttempts, ...allCerts].map((r) => r.userId).filter((id) => !orgUsers.has(id));
  for (const [id, u] of await loadOrgUsers(extraIds)) orgUsers.set(id, u);
  const deptOf = (userId: string) => orgUsers.get(userId)?.departmentId ?? NO_DEPARTMENT;
  const nameOf = (userId: string) => orgUsers.get(userId)?.name ?? 'Unknown user';

  // Department choices come from the unfiltered rows, so the filter never loses its own options.
  const deptNames = new Map<string, string>();
  for (const e of allEnrollments) {
    const u = orgUsers.get(e.userId);
    deptNames.set(u?.departmentId ?? NO_DEPARTMENT, u?.departmentId ? u.departmentName ?? 'Unknown' : 'No department');
  }
  const departments = [...deptNames].map(([id, name]) => ({ id, name })).sort((a, b) => Number(a.id === NO_DEPARTMENT) - Number(b.id === NO_DEPARTMENT) || a.name.localeCompare(b.name));

  const inScope = (userId: string) => !filter.departmentId || deptOf(userId) === filter.departmentId;
  const enrollments = allEnrollments.filter((e) => inScope(e.userId));
  const attempts = allAttempts.filter((a) => inScope(a.userId) && !(a.assessment.course ?? a.assessment.module?.course)?.isDeleted);
  const certs = allCerts.filter((c) => inScope(c.userId));

  // ── Enrolments: where every assignment stands today ──
  const required = enrollments.filter((e) => e.status !== 'WAIVED');
  const overdue = enrollments.filter((e) => isOverdue(e, nowMs));
  const overdueIds = new Set(overdue.map((e) => e.id));
  const open = enrollments.filter((e) => e.status !== 'COMPLETED' && e.status !== 'WAIVED');
  const completed = enrollments.filter((e) => e.status === 'COMPLETED');
  const onTrack = (status: string) => enrollments.filter((e) => e.status === status && !overdueIds.has(e.id)).length;
  const dueWithin = (days: number) => open.filter((e) => e.dueDate && e.dueDate.getTime() >= nowMs && e.dueDate.getTime() <= nowMs + days * DAY);
  const completedInPeriod = completed.filter((e) => inPeriod(e.completedAt));
  const withDue = completedInPeriod.filter((e) => e.dueDate);
  const onTime = withDue.filter((e) => e.completedAt! <= e.dueDate!).length;
  const matrix = required.filter((e) => e.source === 'MATRIX');

  const ageing = OVERDUE_BUCKETS.map(([bucket]) => ({ bucket, count: 0 }));
  for (const e of overdue) {
    const days = (nowMs - e.dueDate!.getTime()) / DAY;
    ageing[OVERDUE_BUCKETS.findIndex(([, max]) => days <= max)].count += 1;
  }

  // ── Weekly flow over the period ──
  const lastWeek = weekStart(new Date(until.getTime() - 1));
  const weeksN = Math.min(54, Math.max(4, Math.round((lastWeek.getTime() - weekStart(since).getTime()) / (7 * DAY)) + 1));
  const firstWeek = new Date(lastWeek.getTime() - (weeksN - 1) * 7 * DAY);
  const weekly = Array.from({ length: weeksN }, (_, i) => ({ week: new Date(firstWeek.getTime() + i * 7 * DAY).toISOString().slice(0, 10), assigned: 0, completed: 0, passed: 0, failed: 0 }));
  const weekOf = (d: Date): (typeof weekly)[number] | undefined => weekly[Math.floor((weekStart(d).getTime() - firstWeek.getTime()) / (7 * DAY))];
  for (const e of enrollments) {
    if (inPeriod(e.assignedAt)) { const w = weekOf(e.assignedAt); if (w) w.assigned += 1; }
    if (e.status === 'COMPLETED' && inPeriod(e.completedAt)) { const w = weekOf(e.completedAt); if (w) w.completed += 1; }
  }

  // ── Breakdowns ──
  const tally = <K extends string>(rows: typeof enrollments, keyOf: (e: (typeof enrollments)[number]) => K) => {
    const m = new Map<K, number>();
    for (const e of rows) m.set(keyOf(e), (m.get(keyOf(e)) ?? 0) + 1);
    return [...m].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
  };
  const deptRows = new Map<string, { id: string; name: string; total: number; completed: number; overdue: number }>();
  for (const e of required) {
    const id = deptOf(e.userId);
    const row = deptRows.get(id) ?? { id, name: deptNames.get(id) ?? 'Unknown', total: 0, completed: 0, overdue: 0 };
    row.total += 1;
    if (e.status === 'COMPLETED') row.completed += 1;
    if (overdueIds.has(e.id)) row.overdue += 1;
    deptRows.set(id, row);
  }
  const courseRows = new Map<string, { code: string; title: string; overdue: number; open: number }>();
  for (const e of open) {
    const row = courseRows.get(e.course.code) ?? { code: e.course.code, title: e.course.title, overdue: 0, open: 0 };
    row.open += 1;
    if (overdueIds.has(e.id)) row.overdue += 1;
    courseRows.set(e.course.code, row);
  }

  // ── Certificates: only the latest one a person holds for a course counts ──
  const current = new Map<string, (typeof certs)[number]>();
  for (const c of certs) {
    const k = `${c.userId}|${c.course.code}`;
    const held = current.get(k);
    if (!held || c.issuedAt > held.issuedAt) current.set(k, c);
  }
  const held = [...current.values()];
  const expired = held.filter((c) => c.expiresAt && c.expiresAt.getTime() < nowMs);
  const expiringIn = (days: number) => held.filter((c) => c.expiresAt && c.expiresAt.getTime() >= nowMs && c.expiresAt.getTime() <= nowMs + days * DAY);

  // ── What is coming: assignments due and certificates expiring, next six months ──
  const ahead = Array.from({ length: 6 }, (_, i) => ({ month: monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1))), due: 0, expiring: 0 }));
  const aheadOf = (d: Date) => ahead.find((m) => m.month === monthKey(d));
  for (const e of open) if (e.dueDate && e.dueDate.getTime() >= nowMs) { const m = aheadOf(e.dueDate); if (m) m.due += 1; }
  for (const c of held) if (c.expiresAt && c.expiresAt.getTime() >= nowMs) { const m = aheadOf(c.expiresAt); if (m) m.expiring += 1; }

  // ── Exams: decided attempts submitted in the period ──
  const courseOf = (a: (typeof attempts)[number]) => a.assessment.course ?? a.assessment.module?.course ?? null;
  const decided = attempts.filter((a) => a.passed !== null && inPeriod(a.submittedAt));
  const scored = decided.filter((a) => a.score !== null);
  const passed = decided.filter((a) => a.passed).length;
  const examRows = new Map<string, { code: string; title: string; passed: number; failed: number }>();
  for (const a of decided) {
    const c = courseOf(a);
    const code = c?.code ?? '—';
    const row = examRows.get(code) ?? { code, title: c?.title ?? a.assessment.title, passed: 0, failed: 0 };
    if (a.passed) row.passed += 1; else row.failed += 1;
    examRows.set(code, row);
    const w = weekOf(a.submittedAt!);
    if (w) { if (a.passed) w.passed += 1; else w.failed += 1; }
  }
  const awaiting = attempts.filter((a) => a.status === 'SUBMITTED').sort((a, b) => +(a.submittedAt ?? now) - +(b.submittedAt ?? now));

  // ── Worklist: overdue first, then what falls due in the next 30 days ──
  const pending = [...overdue, ...dueWithin(30)]
    .sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime());

  const firstYear = allEnrollments.reduce((y, e) => Math.min(y, e.assignedAt.getUTCFullYear()), now.getUTCFullYear());
  const learners = new Set(enrollments.map((e) => e.userId));
  const statusCount = Object.fromEntries(courseStatus.map((c) => [c.status, c._count])) as Record<string, number | undefined>;

  return {
    generated_at: now,
    period_days: filter.year ? null : filter.days,
    year: filter.year ?? null,
    years: Array.from({ length: now.getUTCFullYear() - firstYear + 1 }, (_, i) => now.getUTCFullYear() - i),
    department_id: filter.departmentId ?? null,
    departments,
    summary: {
      total: enrollments.length,
      required: required.length,
      open: open.length,
      not_started: enrollments.filter((e) => e.status === 'ASSIGNED').length,
      in_progress: enrollments.filter((e) => e.status === 'IN_PROGRESS').length,
      completed: completed.length,
      failed: enrollments.filter((e) => e.status === 'FAILED').length,
      waived: enrollments.length - required.length,
      overdue: overdue.length,
      overdue_over_30_days: overdue.filter((e) => nowMs - e.dueDate!.getTime() > 30 * DAY).length,
      due_7d: dueWithin(7).length,
      due_30d: dueWithin(30).length,
      no_due_date: open.filter((e) => !e.dueDate).length,
      learners: learners.size,
      learners_with_open: new Set(open.map((e) => e.userId)).size,
      learners_with_overdue: new Set(overdue.map((e) => e.userId)).size,
      // Compliance: required training that is not past its due date.
      compliance_pct: pct(required.length - overdue.length, required.length),
      // Same definition as the Reports page (completed of all enrolments).
      completion_rate: pct(completed.length, enrollments.length),
      assigned_in_period: enrollments.filter((e) => inPeriod(e.assignedAt)).length,
      completed_in_period: completedInPeriod.length,
      on_time: { on_time: onTime, with_due_date: withDue.length, pct: pct(onTime, withDue.length) },
      matrix_total: matrix.length,
      matrix_coverage: pct(matrix.filter((e) => e.status === 'COMPLETED').length, matrix.length),
    },
    // Each enrolment appears once: overdue wins over its stored status.
    by_status: [
      { key: 'NOT_STARTED', count: onTrack('ASSIGNED') },
      { key: 'IN_PROGRESS', count: onTrack('IN_PROGRESS') },
      { key: 'COMPLETED', count: completed.length },
      { key: 'OVERDUE', count: overdue.length + onTrack('OVERDUE') },
      { key: 'FAILED', count: onTrack('FAILED') },
      { key: 'WAIVED', count: enrollments.length - required.length },
    ],
    overdue_ageing: ageing,
    weekly,
    by_department: [...deptRows.values()].map((d) => ({ ...d, completion_rate: pct(d.completed, d.total) ?? 0 })).sort((a, b) => b.total - a.total),
    by_course_type: tally(enrollments, (e) => e.course.type),
    by_source: tally(enrollments, (e) => e.source),
    overdue_courses: [...courseRows.values()].filter((c) => c.overdue > 0).sort((a, b) => b.overdue - a.overdue).slice(0, 8),
    ahead,
    exams: {
      attempts: decided.length,
      passed,
      failed: decided.length - passed,
      pass_rate: pct(passed, decided.length),
      avg_score: scored.length ? Math.round(scored.reduce((s, a) => s + (a.score ?? 0), 0) / scored.length) : null,
      awaiting_grading: awaiting.length,
      by_course: [...examRows.values()].map((c) => ({ ...c, pass_rate: pct(c.passed, c.passed + c.failed) ?? 0 })).sort((a, b) => b.passed + b.failed - (a.passed + a.failed)).slice(0, 8),
    },
    certificates: {
      held: held.length,
      valid: held.length - expired.length,
      expired: expired.length,
      expiring_30d: expiringIn(30).length,
      expiring_60d: expiringIn(60).length,
    },
    courses: {
      published: statusCount.PUBLISHED ?? 0,
      in_review: statusCount.IN_REVIEW ?? 0,
      draft: statusCount.DRAFT ?? 0,
      active_matrix_rules: matrixRules,
    },
    worklist: {
      assignments_total: pending.length,
      assignments: pending.slice(0, 60).map((e) => ({
        id: e.id,
        learner: nameOf(e.userId),
        department: orgUsers.get(e.userId)?.departmentName ?? null,
        course_code: e.course.code,
        course_title: e.course.title,
        status: e.status,
        progress_pct: e.progressPct,
        due_date: e.dueDate!,
        overdue: overdueIds.has(e.id),
      })),
      grading: awaiting.slice(0, 30).map((a) => ({
        id: a.id,
        learner: nameOf(a.userId),
        assessment: a.assessment.title,
        course_code: courseOf(a)?.code ?? null,
        attempt_no: a.attemptNo,
        submitted_at: a.submittedAt,
        waiting_days: a.submittedAt ? Math.floor((nowMs - a.submittedAt.getTime()) / DAY) : 0,
      })),
    },
  };
};
