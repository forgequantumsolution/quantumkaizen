/**
 * On-the-job training: the views across records. "My qualifications", the
 * trainer queue, the people × tasks matrix and the board. Read-only.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { getEffectivePermissionKeys, resolveSiteScope, siteFilterFor } from '../../middleware/permissions';
import { IN_PROGRESS, PERMISSIONS, STATUS_NAMES, cellState, requiredTaskCodes, type CellState, type OjtStatus, type RequirementFact } from './ojt.rules';
import { buildWhere, findRows, inScope, rowsOut } from './ojt.service';
import type { BoardInput, MatrixInput } from './ojt.schema';

const DAY = 86_400_000;

const requirementFacts = async (): Promise<RequirementFact[]> =>
  (await prisma.lmsOjtRequirement.findMany({ where: { isActive: true }, select: { taskCode: true, targetType: true, targetId: true, isActive: true } }))
    .map((r) => ({ ...r, targetType: r.targetType as RequirementFact['targetType'] }));

// ─────────────────────────── My qualifications ───────────────────────────

/** What I must qualify for, how far I am, and what is waiting for me to acknowledge. */
export const my = async (userId: string) => {
  const now = new Date();
  const [rows, me, reqs] = await Promise.all([
    findRows({ userId }, 500, 0, [{ taskCode: 'asc' }, { cycle: 'desc' }]),
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, roleId: true, departmentId: true } }),
    requirementFacts(),
  ]);
  // The latest cycle of each task is the one that counts; earlier ones are history.
  const latest = rows.filter((r, i) => rows.findIndex((x) => x.taskCode === r.taskCode) === i);
  const required = me ? requiredTaskCodes(me, reqs) : [];
  const missingCodes = required.filter((c) => !rows.some((r) => r.taskCode === c));
  const [missing, toAck] = await Promise.all([
    missingCodes.length ? prisma.lmsOjtTask.findMany({ where: { code: { in: missingCodes }, status: 'ACTIVE' }, select: { id: true, code: true, title: true, gxpCritical: true } }) : [],
    prisma.lmsOjtObservation.findMany({
      where: { acknowledgedAt: null, qualification: { userId } },
      orderBy: { trainerSignedAt: 'asc' },
      select: { id: true, kind: true, seq: true, result: true, performedAt: true, trainerName: true, trainerSignedAt: true, qualification: { select: { id: true, qualificationNo: true, task: { select: { title: true } } } } },
    }),
  ]);
  const out = await rowsOut(latest, now);
  return {
    data: out.map((r) => ({ ...r, required: required.includes(r.task_code) })),
    /** Required by my role or department, with no record opened yet. */
    not_assigned: missing.map((t) => ({ task_id: t.id, task_code: t.code, task_title: t.title, gxp_critical: t.gxpCritical })),
    to_acknowledge: toAck.map((o) => ({
      id: o.id, kind: o.kind, seq: o.seq, result: o.result, performed_at: o.performedAt, trainer_name: o.trainerName, trainer_signed_at: o.trainerSignedAt,
      qualification_id: o.qualification.id, qualification_no: o.qualification.qualificationNo, task_title: o.qualification.task.title,
    })),
  };
};

// ─────────────────────────── Trainer queue ───────────────────────────

/** Observations I can record, acknowledgements I am waiting for, and assessments I can make. */
export const queue = async (userId: string) => {
  const now = new Date();
  const [keys, scope, me] = await Promise.all([
    getEffectivePermissionKeys(userId),
    resolveSiteScope(userId),
    prisma.user.findUnique({ where: { id: userId }, select: { roleId: true } }),
  ]);
  const site: Prisma.LmsOjtQualificationWhereInput = scope.all ? {} : { OR: [{ siteId: null }, { siteId: { in: scope.siteIds } }] };

  let toRecord: Awaited<ReturnType<typeof rowsOut>> = [];
  if (keys.has(PERMISSIONS.train)) {
    // Tasks I am currently qualified for: I may train those without being named.
    const mine = await prisma.lmsOjtQualification.findMany({ where: { userId, status: 'QUALIFIED', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { taskCode: true } });
    const qualifiedCodes = [...new Set(mine.map((m) => m.taskCode))];
    const eligible: Prisma.LmsOjtQualificationWhereInput[] = [{ task: { trainerUserIds: { has: userId } } }];
    if (me?.roleId) eligible.push({ task: { trainerRoleIds: { has: me.roleId } } });
    if (qualifiedCodes.length) eligible.push({ taskCode: { in: qualifiedCodes } });
    toRecord = await rowsOut(await findRows({ AND: [site, { status: 'IN_TRAINING', userId: { not: userId } }, { OR: eligible }] }, 300, 0, [{ dueDate: 'asc' }, { createdAt: 'asc' }]), now);
    // A record whose programme is complete only waits for acknowledgements: nothing to record.
    toRecord = toRecord.filter((r) => !r.progress.complete);
  }

  const awaiting = await prisma.lmsOjtObservation.findMany({
    where: { trainerId: userId, acknowledgedAt: null },
    orderBy: { trainerSignedAt: 'asc' },
    take: 300,
    select: { id: true, kind: true, seq: true, result: true, performedAt: true, trainerSignedAt: true, qualification: { select: { id: true, qualificationNo: true, userId: true, task: { select: { title: true } } } } },
  });
  const names = new Map((await prisma.user.findMany({ where: { id: { in: [...new Set(awaiting.map((a) => a.qualification.userId))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));

  const toAssess = keys.has(PERMISSIONS.assess)
    ? await rowsOut(await findRows({ AND: [site, { status: 'AWAITING_ASSESSMENT', userId: { not: userId } }] }, 300, 0, [{ sentForAssessmentAt: 'asc' }]), now)
    : [];

  return {
    can_train: keys.has(PERMISSIONS.train),
    can_assess: keys.has(PERMISSIONS.assess),
    to_record: toRecord,
    awaiting_acknowledgement: awaiting.map((o) => ({
      id: o.id, kind: o.kind, seq: o.seq, result: o.result, performed_at: o.performedAt, trainer_signed_at: o.trainerSignedAt,
      days_waiting: Math.floor((now.getTime() - o.trainerSignedAt.getTime()) / DAY),
      qualification_id: o.qualification.id, qualification_no: o.qualification.qualificationNo, task_title: o.qualification.task.title, user_name: names.get(o.qualification.userId) ?? 'Unknown user',
    })),
    to_assess: toAssess,
  };
};

// ─────────────────────────── Matrix ───────────────────────────

export const MATRIX_PEOPLE_LIMIT = 500;

/** People × tasks: what each person must hold and where they stand. */
export const matrix = async (q: MatrixInput, userId: string) => {
  const now = new Date();
  const scope = await resolveSiteScope(userId);
  const site = siteFilterFor(scope, q.site_id);
  const [tasks, reqs, people] = await Promise.all([
    prisma.lmsOjtTask.findMany({ where: { status: 'ACTIVE' }, orderBy: { code: 'asc' }, select: { id: true, code: true, title: true, gxpCritical: true, departmentId: true } }),
    requirementFacts(),
    prisma.user.findMany({
      where: { isActive: true, ...(site ? { siteId: site } : {}), ...(q.department_id ? { departmentId: q.department_id } : {}) },
      orderBy: { name: 'asc' },
      take: MATRIX_PEOPLE_LIMIT + 1,
      select: { id: true, name: true, employeeId: true, roleId: true, departmentId: true, siteId: true, department: { select: { name: true } }, role: { select: { name: true } } },
    }),
  ]);
  const capped = people.length > MATRIX_PEOPLE_LIMIT;
  const shown = people.slice(0, MATRIX_PEOPLE_LIMIT).filter((p) => inScope(scope, p.siteId));
  const records = await prisma.lmsOjtQualification.findMany({
    where: { userId: { in: shown.map((p) => p.id) } },
    orderBy: { cycle: 'desc' },
    select: { id: true, userId: true, taskCode: true, status: true, expiresAt: true, dueDate: true, requiredObservations: true, requiredDemonstrations: true },
  });
  const latest = new Map<string, (typeof records)[number]>();
  for (const r of records) if (!latest.has(`${r.userId}|${r.taskCode}`)) latest.set(`${r.userId}|${r.taskCode}`, r);

  const totals: Record<string, number> = {};
  const rows = shown.map((p) => {
    const required = requiredTaskCodes(p, reqs);
    const cells: Record<string, { state: CellState; qualification_id: string | null; expires_at: Date | null; required: boolean }> = {};
    for (const t of tasks) {
      const rec = latest.get(`${p.id}|${t.code}`) ?? null;
      const isRequired = required.includes(t.code);
      const state = cellState(isRequired, rec ? { status: rec.status as OjtStatus, expiresAt: rec.expiresAt } : null, now);
      if (state === 'NOT_REQUIRED') continue;
      cells[t.code] = { state, qualification_id: rec?.id ?? null, expires_at: rec?.expiresAt ?? null, required: isRequired };
      totals[state] = (totals[state] ?? 0) + 1;
    }
    return { id: p.id, name: p.name, employee_id: p.employeeId, department_name: p.department?.name ?? null, role_name: p.role?.name ?? null, required_count: required.length, cells };
  });
  return {
    tasks: tasks.map((t) => ({ id: t.id, code: t.code, title: t.title, gxp_critical: t.gxpCritical })),
    people: q.only_involved ? rows.filter((r) => Object.keys(r.cells).length > 0) : rows,
    totals,
    capped,
  };
};

// ─────────────────────────── Board ───────────────────────────

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

/** Figures for the on-the-job training board. Status figures are as of now; observations cover the months asked for. */
export const board = async (q: BoardInput, userId: string) => {
  const now = new Date();
  const where = await buildWhere({ site_id: q.site_id }, userId, now);
  const all = await prisma.lmsOjtQualification.findMany({
    where,
    orderBy: { cycle: 'desc' },
    select: { id: true, qualificationNo: true, userId: true, taskCode: true, status: true, expiresAt: true, dueDate: true, sentForAssessmentAt: true, task: { select: { title: true, gxpCritical: true } } },
  });
  // One row per person and task: the latest cycle.
  const seen = new Set<string>();
  const latest = all.filter((r) => { const k = `${r.userId}|${r.taskCode}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(latest.map((r) => r.userId))] } }, select: { id: true, name: true, department: { select: { name: true } } } });
  const u = new Map(users.map((x) => [x.id, x]));

  const count = (f: (r: (typeof latest)[number]) => boolean) => latest.filter(f).length;
  const inProgress = (r: (typeof latest)[number]) => IN_PROGRESS.includes(r.status as OjtStatus);
  const expiring = latest.filter((r) => r.status === 'QUALIFIED' && r.expiresAt && r.expiresAt.getTime() > now.getTime() && r.expiresAt.getTime() - now.getTime() <= 60 * DAY)
    .sort((a, b) => a.expiresAt!.getTime() - b.expiresAt!.getTime());
  const overdue = latest.filter((r) => inProgress(r) && r.dueDate && r.dueDate.getTime() < now.getTime());

  const byDept = new Map<string, { department: string; qualified: number; in_training: number; expired: number }>();
  for (const r of latest) {
    const name = u.get(r.userId)?.department?.name ?? 'No department';
    const row = byDept.get(name) ?? { department: name, qualified: 0, in_training: 0, expired: 0 };
    if (r.status === 'QUALIFIED') row.qualified += 1;
    else if (inProgress(r)) row.in_training += 1;
    else if (r.status === 'EXPIRED') row.expired += 1;
    byDept.set(name, row);
  }

  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (q.months - 1), 1));
  const obs = await prisma.lmsOjtObservation.findMany({ where: { performedAt: { gte: since }, qualification: where }, select: { performedAt: true, result: true } });
  const months: { month: string; passed: number; failed: number }[] = [];
  for (let i = 0; i < q.months; i += 1) months.push({ month: monthKey(new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth() + i, 1))), passed: 0, failed: 0 });
  for (const o of obs) { const m = months.find((x) => x.month === monthKey(o.performedAt)); if (m) { if (o.result === 'PASS') m.passed += 1; else m.failed += 1; } }

  const pendingAck = await prisma.lmsOjtObservation.count({ where: { acknowledgedAt: null, qualification: where } });

  // Required by a role, department or person, with no record opened.
  const scope = await resolveSiteScope(userId);
  const site = siteFilterFor(scope, q.site_id);
  const [reqs, people, activeCodes] = await Promise.all([
    requirementFacts(),
    prisma.user.findMany({ where: { isActive: true, ...(site ? { siteId: site } : {}) }, select: { id: true, roleId: true, departmentId: true } }),
    prisma.lmsOjtTask.findMany({ where: { status: 'ACTIVE' }, select: { code: true } }),
  ]);
  const active = new Set(activeCodes.map((t) => t.code));
  let gaps = 0;
  if (reqs.length) for (const p of people) for (const code of requiredTaskCodes(p, reqs)) if (active.has(code) && !seen.has(`${p.id}|${code}`)) gaps += 1;

  const line = (r: (typeof latest)[number]) => ({
    id: r.id, qualification_no: r.qualificationNo, user_name: u.get(r.userId)?.name ?? 'Unknown user', department_name: u.get(r.userId)?.department?.name ?? null,
    task_title: r.task.title, gxp_critical: r.task.gxpCritical, status: r.status, status_name: STATUS_NAMES[r.status as OjtStatus] ?? r.status,
    expires_at: r.expiresAt, due_date: r.dueDate, sent_for_assessment_at: r.sentForAssessmentAt,
  });
  return {
    as_of: now,
    summary: {
      total: latest.length,
      qualified: count((r) => r.status === 'QUALIFIED'),
      in_training: count((r) => r.status === 'IN_TRAINING'),
      not_started: count((r) => r.status === 'NOT_STARTED' || r.status === 'PREREQUISITES_PENDING'),
      awaiting_assessment: count((r) => r.status === 'AWAITING_ASSESSMENT'),
      expired: count((r) => r.status === 'EXPIRED'),
      disqualified: count((r) => r.status === 'DISQUALIFIED'),
      expiring_60d: expiring.length,
      expiring_30d: expiring.filter((r) => r.expiresAt!.getTime() - now.getTime() <= 30 * DAY).length,
      overdue: overdue.length,
      pending_acknowledgement: pendingAck,
      required_not_assigned: gaps,
      gxp_critical_not_qualified: count((r) => r.task.gxpCritical && r.status !== 'QUALIFIED'),
    },
    by_department: [...byDept.values()].sort((a, b) => b.qualified + b.in_training + b.expired - (a.qualified + a.in_training + a.expired)).slice(0, 12),
    observations_by_month: months,
    expiring: expiring.slice(0, 50).map(line),
    overdue: overdue.sort((a, b) => a.dueDate!.getTime() - b.dueDate!.getTime()).slice(0, 50).map(line),
    awaiting_assessment: latest.filter((r) => r.status === 'AWAITING_ASSESSMENT').slice(0, 50).map(line),
  };
};
