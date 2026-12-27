/**
 * Risk Management analytics — trend, overdue and category (Pareto) views.
 *
 * Every figure here is aggregated in Postgres (groupBy / count / aggregate, or a
 * date_trunc roll-up for the monthly trend). Nothing pulls a result set into
 * memory to reduce it in JS: a mature register holds tens of thousands of score
 * snapshots and the dashboard must not be the thing that pages them all in.
 */
import { Prisma, RiskControlStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { loadScoringFramework } from './risk-framework.service';
import { computeScore } from './risk-scoring.service';
import type { ByCategoryQuery, OverdueQuery, OverviewQuery, TrendQuery } from './risk-analytics.schema';

// ── Trend ───────────────────────────────────────────────────────────────────

/** `YYYY-MM` for a date, in the same (server) zone Postgres date_trunc uses. */
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** The last `count` month keys, oldest first, ending with the month of `now`. */
const monthWindow = (count: number, now: Date) => {
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    months.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  }
  return months;
};

type TrendRow = { month: string; level_code: string; count: number; avg_score: number };

/**
 * Residual-score movement over time, built from the immutable score snapshots
 * rather than the risks' current columns — the whole point of the trend is to
 * show where a risk *was*, which the mutable columns can no longer answer.
 *
 * Only RESIDUAL and REVIEW snapshots are counted: those are the two stages that
 * write the residual columns (see risk.service.scoreRisk).
 */
export const getTrend = async (q: TrendQuery, now = new Date()) =>
  levelTrend(monthWindow(q.months, now), new Date(now.getFullYear(), now.getMonth() - (q.months - 1), 1), null, q);

/** The trend for an explicit month list; `to` (exclusive) closes the window for a past calendar year. */
const levelTrend = async (months: string[], from: Date, to: Date | null, q: { registerId?: string; siteId?: string }) => {
  const conditions: Prisma.Sql[] = [
    Prisma.sql`s."createdAt" >= ${from}`,
    Prisma.sql`s."stage" IN ('RESIDUAL', 'REVIEW')`,
  ];
  if (to) conditions.push(Prisma.sql`s."createdAt" < ${to}`);
  if (q.registerId) conditions.push(Prisma.sql`r."registerId" = ${q.registerId}`);
  if (q.siteId) conditions.push(Prisma.sql`r."siteId" = ${q.siteId}`);

  const rows = await prisma.$queryRaw<TrendRow[]>(Prisma.sql`
    SELECT to_char(date_trunc('month', s."createdAt"), 'YYYY-MM') AS month,
           s."levelCode"                                          AS level_code,
           COUNT(*)::int                                          AS count,
           AVG(s."score")::float8                                 AS avg_score
      FROM "RiskScoreSnapshot" s
      JOIN "Risk" r ON r."id" = s."riskId"
     WHERE ${Prisma.join(conditions, ' AND ')}
     GROUP BY 1, 2
     ORDER BY 1, 2
  `);

  // Level display metadata is on the framework; the snapshot only denormalises
  // the code. One lookup covers every code the window produced.
  const codes = [...new Set(rows.map((r) => r.level_code))];
  const defs = codes.length
    ? await prisma.riskLevelDef.findMany({
        where: { code: { in: codes } },
        select: { code: true, label: true, color: true, order: true },
        orderBy: { order: 'asc' },
      })
    : [];
  const meta = new Map(defs.map((d) => [d.code, d]));

  const byCode = new Map<string, Map<string, number>>();
  // Weighted monthly average, reconstructed from the per-level group counts —
  // exact, and it saves a second pass over the snapshot table.
  const monthTotals = new Map<string, { n: number; sum: number }>();
  for (const row of rows) {
    const series = byCode.get(row.level_code) ?? new Map<string, number>();
    series.set(row.month, (series.get(row.month) ?? 0) + row.count);
    byCode.set(row.level_code, series);

    const total = monthTotals.get(row.month) ?? { n: 0, sum: 0 };
    total.n += row.count;
    total.sum += row.avg_score * row.count;
    monthTotals.set(row.month, total);
  }

  const series = codes
    .sort((a, b) => (meta.get(a)?.order ?? 0) - (meta.get(b)?.order ?? 0) || a.localeCompare(b))
    .map((code) => ({
      level_code: code,
      level_label: meta.get(code)?.label ?? code,
      color: meta.get(code)?.color ?? null,
      counts: months.map((m) => byCode.get(code)?.get(m) ?? 0),
      total: months.reduce((acc, m) => acc + (byCode.get(code)?.get(m) ?? 0), 0),
    }));

  return {
    months,
    series,
    avg_residual: months.map((m) => {
      const t = monthTotals.get(m);
      return t && t.n > 0 ? Math.round((t.sum / t.n) * 100) / 100 : null;
    }),
    scored_counts: months.map((m) => monthTotals.get(m)?.n ?? 0),
    total_snapshots: rows.reduce((acc, r) => acc + r.count, 0),
  };
};

// ── Overdue ─────────────────────────────────────────────────────────────────

/** A control still owing work: past due and neither verified nor cancelled. */
const OPEN_CONTROL_STATUSES: RiskControlStatus[] = [
  RiskControlStatus.PLANNED,
  RiskControlStatus.IN_PROGRESS,
  RiskControlStatus.IMPLEMENTED,
  RiskControlStatus.INEFFECTIVE,
];

const daysBetween = (from: Date, to: Date) =>
  Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86_400_000));

/**
 * Everything past due in one payload — the "what needs attention today" panel.
 * Rows are capped by `limit`; the counts are always the true unbounded totals,
 * so a truncated list never understates the backlog.
 */
export const getOverdue = async (q: OverdueQuery, now = new Date()) => {
  const riskWhere: Prisma.RiskWhereInput = {};
  if (q.registerId) riskWhere.registerId = q.registerId;
  if (q.siteId) riskWhere.siteId = q.siteId;

  const reviewWhere: Prisma.RiskReviewWhereInput = {
    reviewedAt: null,
    dueAt: { lt: now },
    risk: { ...riskWhere, status: { not: 'CLOSED' } },
  };
  const controlWhere: Prisma.RiskControlWhereInput = {
    dueDate: { lt: now },
    status: { in: OPEN_CONTROL_STATUSES },
    ...(q.registerId || q.siteId ? { risk: riskWhere } : {}),
  };

  const [reviews, reviewCount, controls, controlCount, risksPastReview, controlsByStatus] =
    await Promise.all([
      prisma.riskReview.findMany({
        where: reviewWhere,
        orderBy: { dueAt: 'asc' },
        take: q.limit,
        select: {
          id: true,
          dueAt: true,
          overdueAt: true,
          risk: {
            select: {
              id: true,
              riskNumber: true,
              title: true,
              status: true,
              ownerId: true,
              siteId: true,
              residualScore: true,
              register: { select: { id: true, registerNumber: true, name: true } },
            },
          },
        },
      }),
      prisma.riskReview.count({ where: reviewWhere }),
      prisma.riskControl.findMany({
        where: controlWhere,
        orderBy: { dueDate: 'asc' },
        take: q.limit,
        select: {
          id: true,
          controlNumber: true,
          title: true,
          type: true,
          hierarchy: true,
          status: true,
          ownerId: true,
          dueDate: true,
          capaId: true,
          actionItemId: true,
          risk: {
            select: {
              id: true,
              riskNumber: true,
              title: true,
              register: { select: { id: true, registerNumber: true, name: true } },
            },
          },
        },
      }),
      prisma.riskControl.count({ where: controlWhere }),
      prisma.risk.count({
        where: { ...riskWhere, nextReviewAt: { lt: now }, status: { not: 'CLOSED' } },
      }),
      prisma.riskControl.groupBy({
        by: ['status'],
        where: controlWhere,
        _count: { _all: true },
      }),
    ]);

  return {
    overdue_reviews: reviews.map((r) => ({
      id: r.id,
      due_at: r.dueAt,
      overdue_at: r.overdueAt,
      days_overdue: daysBetween(r.dueAt, now),
      risk_id: r.risk.id,
      risk_number: r.risk.riskNumber,
      title: r.risk.title,
      status: r.risk.status,
      owner_id: r.risk.ownerId,
      site_id: r.risk.siteId,
      residual_score: r.risk.residualScore,
      register: r.risk.register,
    })),
    overdue_controls: controls.map((c) => ({
      id: c.id,
      control_number: c.controlNumber,
      title: c.title,
      type: c.type,
      hierarchy: c.hierarchy,
      status: c.status,
      owner_id: c.ownerId,
      due_date: c.dueDate,
      days_overdue: c.dueDate ? daysBetween(c.dueDate, now) : 0,
      capa_id: c.capaId,
      action_item_id: c.actionItemId,
      risk_id: c.risk.id,
      risk_number: c.risk.riskNumber,
      risk_title: c.risk.title,
      register: c.risk.register,
    })),
    counts: {
      overdue_reviews: reviewCount,
      overdue_controls: controlCount,
      risks_past_review_date: risksPastReview,
      overdue_controls_by_status: Object.fromEntries(
        controlsByStatus.map((s) => [s.status, s._count._all]),
      ),
      total: reviewCount + controlCount,
      truncated: reviewCount > reviews.length || controlCount > controls.length,
    },
  };
};

// ── By category (Pareto) ────────────────────────────────────────────────────

/**
 * Risk counts and mean residual score per category, ordered descending with a
 * running cumulative share so the client can draw a Pareto without a second
 * call and without re-deriving the ordering itself.
 */
export const getByCategory = async (q: ByCategoryQuery) => {
  const where: Prisma.RiskWhereInput = {};
  if (q.registerId) where.registerId = q.registerId;
  if (q.siteId) where.siteId = q.siteId;
  if (!q.includeClosed) where.status = { not: 'CLOSED' };

  const grouped = await prisma.risk.groupBy({
    by: ['categoryId'],
    where,
    _count: { _all: true },
    _avg: { residualScore: true, initialScore: true },
    _max: { residualScore: true },
  });

  const ids = grouped.map((g) => g.categoryId).filter((id): id is string => id !== null);
  const categories = ids.length
    ? await prisma.riskCategory.findMany({
        where: { id: { in: ids } },
        select: { id: true, code: true, name: true, color: true, parentId: true },
      })
    : [];
  const byId = new Map(categories.map((c) => [c.id, c]));

  const total = grouped.reduce((acc, g) => acc + g._count._all, 0);
  const round = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);

  const rows = grouped
    .map((g) => {
      const cat = g.categoryId ? byId.get(g.categoryId) : undefined;
      return {
        category_id: g.categoryId,
        category_code: cat?.code ?? null,
        category_name: cat?.name ?? 'Uncategorised',
        color: cat?.color ?? null,
        parent_id: cat?.parentId ?? null,
        risk_count: g._count._all,
        avg_residual_score: round(g._avg.residualScore),
        avg_initial_score: round(g._avg.initialScore),
        max_residual_score: g._max.residualScore,
        share: total > 0 ? Math.round((g._count._all / total) * 10000) / 100 : 0,
      };
    })
    .sort((a, b) => b.risk_count - a.risk_count || a.category_name.localeCompare(b.category_name));

  let running = 0;
  const data = rows.map((r) => {
    running += r.risk_count;
    return { ...r, cumulative_share: total > 0 ? Math.round((running / total) * 10000) / 100 : 0 };
  });

  return { total, include_closed: q.includeClosed, categories: data };
};

// ── Overview (the dashboard board) ──────────────────────────────────────────

const DAY = 86_400_000;
const PENDING_ASSESSMENT = ['PENDING_REVIEW', 'PENDING_APPROVAL'] as const;
const OPEN_ASSESSMENT = ['DRAFT', 'IN_ASSESSMENT', 'PENDING_REVIEW', 'PENDING_APPROVAL', 'PERIODIC_REVIEW'] as const;
const AGE_BUCKETS: [string, number][] = [['0-30 d', 30], ['31-90 d', 90], ['91-180 d', 180], ['181-365 d', 365], ['> 365 d', Infinity]];
const LIST = 10;

/**
 * Everything the risk dashboard shows, in one payload. `perms` is the caller's
 * effective permission set: the route already demands `risk.read`, and the
 * controls, reviews, assessments and registers blocks are each built only when
 * the caller also holds that module's read key — a block that is missing from
 * the response was withheld, not empty.
 *
 * Open risks are read once with a slim select (the heat map needs each risk's
 * factor values, which cannot be grouped in SQL) and the per-risk figures are
 * derived from that one read; everything historical is counted in Postgres.
 */
export const getOverview = async (perms: Set<string>, q: OverviewQuery, now = new Date()) => {
  const can = (key: string) => perms.has(key);
  const from = q.year ? new Date(q.year, 0, 1) : new Date(now.getFullYear(), now.getMonth() - (q.months - 1), 1);
  const to = q.year ? new Date(q.year + 1, 0, 1) : new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const months = q.year ? Array.from({ length: 12 }, (_, i) => monthKey(new Date(q.year!, i, 1))) : monthWindow(q.months, now);
  const in30 = new Date(now.getTime() + 30 * DAY);

  const scope: Prisma.RiskWhereInput = {};
  if (q.registerId) scope.registerId = q.registerId;
  if (q.siteId) scope.siteId = q.siteId;
  const open: Prisma.RiskWhereInput = { ...scope, status: { not: 'CLOSED' } };
  const breakdown = q.includeClosed ? scope : open;

  const scopeSql = [
    ...(q.registerId ? [Prisma.sql`r."registerId" = ${q.registerId}`] : []),
    ...(q.siteId ? [Prisma.sql`r."siteId" = ${q.siteId}`] : []),
  ];
  const perMonth = (column: 'identifiedAt' | 'closedAt') => {
    const col = Prisma.raw(`r."${column}"`);
    return prisma.$queryRaw<{ month: string; count: number }[]>(Prisma.sql`
      SELECT to_char(date_trunc('month', ${col}), 'YYYY-MM') AS month, COUNT(*)::int AS count
        FROM "Risk" r
       WHERE ${Prisma.join([Prisma.sql`${col} >= ${from}`, Prisma.sql`${col} < ${to}`, ...scopeSql], ' AND ')}
       GROUP BY 1
    `);
  };

  // ── Optional blocks, each behind its own read key (started here, awaited with the rest) ──
  const controlRisk: Prisma.RiskControlWhereInput = q.registerId || q.siteId ? { risk: scope } : {};
  const overdueControl: Prisma.RiskControlWhereInput = { ...controlRisk, dueDate: { lt: now }, status: { in: OPEN_CONTROL_STATUSES } };
  const controlsQ = can('risk_control.read')
    ? Promise.all([
        prisma.riskControl.groupBy({ by: ['status'], where: controlRisk, _count: { _all: true } }),
        prisma.riskControl.groupBy({ by: ['status', 'isEffective'], where: { ...controlRisk, status: { in: ['IMPLEMENTED', 'VERIFIED', 'INEFFECTIVE'] } }, _count: { _all: true } }),
        prisma.riskControl.count({ where: overdueControl }),
        prisma.riskControl.count({ where: { ...controlRisk, dueDate: { gte: now, lt: in30 }, status: { in: ['PLANNED', 'IN_PROGRESS'] } } }),
        prisma.riskControl.findMany({
          where: overdueControl, orderBy: { dueDate: 'asc' }, take: LIST,
          select: { id: true, controlNumber: true, title: true, status: true, dueDate: true, risk: { select: { id: true, riskNumber: true } } },
        }),
        prisma.riskControl.groupBy({ by: ['riskId'], where: { status: { not: 'CANCELLED' }, risk: open } }),
      ])
    : null;

  const pendingReview: Prisma.RiskReviewWhereInput = { reviewedAt: null, risk: open };
  const reviewsQ = can('risk_review.read')
    ? Promise.all([
        prisma.riskReview.count({ where: { ...pendingReview, dueAt: { lt: now } } }),
        prisma.riskReview.count({ where: { ...pendingReview, dueAt: { gte: now, lt: in30 } } }),
        prisma.riskReview.findMany({
          where: { ...pendingReview, dueAt: { lt: now } }, orderBy: { dueAt: 'asc' }, take: LIST,
          select: { id: true, dueAt: true, risk: { select: { id: true, riskNumber: true, title: true, status: true } } },
        }),
        prisma.riskReview.groupBy({ by: ['outcome'], where: { reviewedAt: { gte: from, lt: to }, risk: scope }, _count: { _all: true } }),
        prisma.$queryRaw<{ done: number; on_time: number }[]>(Prisma.sql`
          SELECT COUNT(*)::int AS done, COUNT(*) FILTER (WHERE v."reviewedAt" <= v."dueAt")::int AS on_time
            FROM "RiskReview" v
            JOIN "Risk" r ON r."id" = v."riskId"
           WHERE ${Prisma.join([Prisma.sql`v."reviewedAt" >= ${from}`, Prisma.sql`v."reviewedAt" < ${to}`, ...scopeSql], ' AND ')}
        `),
      ])
    : null;

  const assessmentScope: Prisma.RiskAssessmentWhereInput = {};
  if (q.registerId) assessmentScope.registerId = q.registerId;
  if (q.siteId) assessmentScope.siteId = q.siteId;
  const assessmentsQ = can('risk_assessment.read')
    ? Promise.all([
        prisma.riskAssessment.groupBy({ by: ['status'], where: assessmentScope, _count: { _all: true } }),
        prisma.riskAssessment.count({ where: { ...assessmentScope, nextReviewAt: { lt: now }, status: { in: ['APPROVED', 'PERIODIC_REVIEW'] } } }),
        prisma.riskAssessment.findMany({
          where: { ...assessmentScope, status: { in: [...PENDING_ASSESSMENT] } }, orderBy: { updatedAt: 'asc' }, take: LIST,
          select: { id: true, assessmentNumber: true, title: true, status: true, updatedAt: true },
        }),
      ])
    : null;

  const [risks, byStatus, newInPeriod, closedInPeriod, opened, closed, levelDefs, frameworks, firstRisk, trend, byCategory, byDepartment, byRegister, controls, reviews, assessments] =
    await Promise.all([
      prisma.risk.findMany({
        where: open,
        select: {
          id: true, riskNumber: true, title: true, status: true, treatment: true, frameworkId: true, ownerId: true,
          initialFactors: true, residualFactors: true, initialScore: true, residualScore: true,
          initialLevelId: true, residualLevelId: true, identifiedAt: true, nextReviewAt: true,
        },
      }),
      prisma.risk.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
      prisma.risk.count({ where: { ...scope, identifiedAt: { gte: from, lt: to } } }),
      prisma.risk.count({ where: { ...scope, closedAt: { gte: from, lt: to } } }),
      perMonth('identifiedAt'),
      perMonth('closedAt'),
      prisma.riskLevelDef.findMany({ select: { id: true, frameworkId: true, code: true, label: true, color: true, order: true, acceptance: true, maxScore: true } }),
      prisma.riskFramework.findMany({ where: { isActive: true }, select: { id: true, name: true, isDefault: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] }),
      prisma.risk.aggregate({ _min: { identifiedAt: true } }),
      levelTrend(months, from, to, q),
      prisma.risk.groupBy({ by: ['categoryId'], where: breakdown, _count: { _all: true } }),
      prisma.risk.groupBy({ by: ['departmentId'], where: breakdown, _count: { _all: true } }),
      can('risk_register.read') ? prisma.risk.groupBy({ by: ['registerId'], where: breakdown, _count: { _all: true } }) : null,
      controlsQ, reviewsQ, assessmentsQ,
    ]);

  // ── Per-risk figures ──
  const levelById = new Map(levelDefs.map((l) => [l.id, l]));
  const levelsInFramework = new Map<string, number>();
  for (const l of levelDefs) levelsInFramework.set(l.frameworkId, Math.max(levelsInFramework.get(l.frameworkId) ?? 0, l.order));
  const level = (id: string | null) => (id ? levelById.get(id) ?? null : null);
  /** The level a risk stands at today: residual once assessed, the initial level until then. */
  const current = (r: (typeof risks)[number]) => level(r.residualLevelId) ?? level(r.initialLevelId);
  const above = risks.filter((r) => { const l = current(r); return !!l && l.acceptance !== 'ACCEPTABLE'; });
  const unacceptable = above.filter((r) => current(r)!.acceptance === 'UNACCEPTABLE');

  type LevelRow = { code: string; label: string; color: string; order: number; acceptance: string; initial: number; residual: number; current: number };
  const levelRows = new Map<string, LevelRow>();
  const levelRow = (l: (typeof levelDefs)[number]) => {
    let row = levelRows.get(l.code);
    if (!row) { row = { code: l.code, label: l.label, color: l.color, order: l.order, acceptance: l.acceptance, initial: 0, residual: 0, current: 0 }; levelRows.set(l.code, row); }
    return row;
  };
  const noLevel = { initial: 0, residual: 0, current: 0 };
  const usedFrameworks = new Map<string, number>();
  const reductions: number[] = [];
  const ageing = AGE_BUCKETS.map(([bucket]) => ({ bucket, count: 0 }));
  for (const r of risks) {
    const [li, lr, lc] = [level(r.initialLevelId), level(r.residualLevelId), current(r)];
    if (li) levelRow(li).initial += 1; else noLevel.initial += 1;
    if (lr) levelRow(lr).residual += 1; else noLevel.residual += 1;
    if (lc) levelRow(lc).current += 1; else noLevel.current += 1;
    if (r.frameworkId) usedFrameworks.set(r.frameworkId, (usedFrameworks.get(r.frameworkId) ?? 0) + 1);
    if (r.initialScore && r.residualScore != null) reductions.push(((r.initialScore - r.residualScore) / r.initialScore) * 100);
    const age = (now.getTime() - r.identifiedAt.getTime()) / DAY;
    ageing[AGE_BUCKETS.findIndex(([, max]) => age <= max)].count += 1;
  }

  // Review schedule from each open risk's next review date: what is already late, then six months ahead.
  const ahead = Array.from({ length: 6 }, (_, i) => monthKey(new Date(now.getFullYear(), now.getMonth() + i, 1)));
  const schedule = new Map<string, number>([['Overdue', 0], ...ahead.map((m): [string, number] => [m, 0])]);
  for (const r of risks) {
    if (!r.nextReviewAt) continue;
    const key = r.nextReviewAt < now ? 'Overdue' : monthKey(r.nextReviewAt);
    if (schedule.has(key)) schedule.set(key, schedule.get(key)! + 1);
  }

  // Worst first: acceptance class, then how far up the framework's own ladder, then the score.
  const ACCEPTANCE_RANK: Record<string, number> = { UNACCEPTABLE: 2, ALARP: 1, ACCEPTABLE: 0 };
  const weight = (r: (typeof risks)[number]) => {
    const l = current(r);
    if (!l) return -1;
    const ladder = levelsInFramework.get(l.frameworkId) || 1;
    const score = r.residualScore ?? r.initialScore ?? 0;
    return ACCEPTANCE_RANK[l.acceptance] * 100 + (l.order / ladder) * 10 + (l.maxScore ? Math.min(1, score / l.maxScore) : 0);
  };
  const ranked = [...above].sort((a, b) => weight(b) - weight(a) || a.identifiedAt.getTime() - b.identifiedAt.getTime());

  // ── Heat map for one framework: both stages, every cell, with the level the scoring engine gives that cell ──
  // The framework asked for, unless the scope holds no open risk scored with it.
  const frameworkId = (q.frameworkId && usedFrameworks.has(q.frameworkId) ? q.frameworkId : undefined)
    ?? frameworks.find((f) => f.isDefault && usedFrameworks.has(f.id))?.id
    ?? [...usedFrameworks.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    ?? frameworks.find((f) => f.isDefault)?.id;
  // ── Names for the ids gathered above ──
  const top = ranked.slice(0, 8);
  const unowned = above.filter((r) => !r.ownerId);
  const undecided = above.filter((r) => !r.treatment);
  const covered = controls ? new Set(controls[5].map((g) => g.riskId)) : null;
  const uncovered = covered ? ranked.filter((r) => !covered.has(r.id)) : [];
  const present = (list: (string | null)[]) => list.filter((id): id is string => !!id);
  const [categories, departments, registers, owners, loaded] = await Promise.all([
    prisma.riskCategory.findMany({ where: { id: { in: present(byCategory.map((g) => g.categoryId)) } }, select: { id: true, name: true } }),
    prisma.department.findMany({ where: { id: { in: present(byDepartment.map((g) => g.departmentId)) } }, select: { id: true, name: true } }),
    byRegister ? prisma.riskRegister.findMany({ where: { id: { in: byRegister.map((g) => g.registerId) } }, select: { id: true, registerNumber: true, name: true } }) : null,
    prisma.user.findMany({ where: { id: { in: present([...ranked.slice(0, 8), ...above].map((r) => r.ownerId)) } }, select: { id: true, name: true } }),
    frameworkId ? loadScoringFramework(frameworkId).catch(() => null) : null,
  ]);
  let heatmap = null;
  if (loaded && loaded.row.factors.length >= 2) {
    const [rowFactor, colFactor] = loaded.row.factors;
    const inFramework = risks.filter((r) => r.frameworkId === loaded.row.id);
    const tally = (stage: 'initialFactors' | 'residualFactors') => {
      const cells = new Map<string, number>();
      let unscored = 0;
      for (const r of inFramework) {
        const f = r[stage] as Record<string, number> | null;
        if (!f || f[rowFactor.key] === undefined || f[colFactor.key] === undefined) { unscored += 1; continue; }
        const key = `${f[rowFactor.key]}:${f[colFactor.key]}`;
        cells.set(key, (cells.get(key) ?? 0) + 1);
      }
      return { cells, unscored };
    };
    const [initial, residual] = [tally('initialFactors'), tally('residualFactors')];
    // A cell has one level only when the two axes are the whole score; with a
    // third factor (FMEA detection) the same cell spans several levels.
    const twoAxis = loaded.row.factors.length === 2;
    const cellLevel = (row: number, col: number) => {
      if (!twoAxis) return null;
      try {
        const l = computeScore(loaded.scoring, { [rowFactor.key]: row, [colFactor.key]: col }).level;
        return { code: l.code, label: l.label, color: l.color };
      } catch { return null; }
    };
    const axis = (f: typeof rowFactor) => ({ key: f.key, label: f.label, levels: f.levels.map((l) => ({ rank: l.rank, label: l.label })).sort((a, b) => a.rank - b.rank) });
    heatmap = {
      framework: { id: loaded.row.id, name: loaded.row.name },
      total: inFramework.length,
      two_axis: twoAxis,
      row: axis(rowFactor),
      col: axis(colFactor),
      cells: rowFactor.levels.flatMap((rl) => colFactor.levels.map((cl) => ({
        row: rl.rank, col: cl.rank,
        initial: initial.cells.get(`${rl.rank}:${cl.rank}`) ?? 0,
        residual: residual.cells.get(`${rl.rank}:${cl.rank}`) ?? 0,
        level: cellLevel(rl.rank, cl.rank),
      }))),
      unscored: { initial: initial.unscored, residual: residual.unscored },
    };
  }

  const nameOf = (rows: { id: string; name: string }[]) => new Map(rows.map((x) => [x.id, x.name]));
  const [categoryName, departmentName, ownerName] = [nameOf(categories), nameOf(departments), nameOf(owners)];
  const bars = (rows: { name: string; count: number }[]) => rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const riskRow = (r: (typeof risks)[number]) => {
    const l = current(r);
    return {
      id: r.id, risk_number: r.riskNumber, title: r.title, status: r.status, treatment: r.treatment,
      score: r.residualScore ?? r.initialScore, stage: r.residualScore != null ? 'RESIDUAL' : 'INITIAL',
      level: l ? { code: l.code, label: l.label, color: l.color, acceptance: l.acceptance } : null,
      owner: r.ownerId ? ownerName.get(r.ownerId) ?? null : null, has_owner: !!r.ownerId, identified_at: r.identifiedAt,
    };
  };
  const counts = <K extends string>(rows: { status: K; _count: { _all: number } }[]) => rows.map((x) => ({ key: x.status, count: x._count._all })).sort((a, b) => b.count - a.count);
  const sum = (rows: { _count: { _all: number } }[]) => rows.reduce((a, x) => a + x._count._all, 0);
  const monthCount = (rows: { month: string; count: number }[], m: string) => rows.find((x) => x.month === m)?.count ?? 0;
  const total = sum(byStatus);
  const firstYear = firstRisk._min.identifiedAt?.getFullYear() ?? now.getFullYear();

  return {
    generated_at: now,
    period: { from, to, months: months.length, year: q.year ?? null },
    years: Array.from({ length: now.getFullYear() - firstYear + 1 }, (_, i) => now.getFullYear() - i),
    include_closed: q.includeClosed,
    risks: {
      total,
      open: risks.length,
      closed: total - risks.length,
      by_status: counts(byStatus),
      new_in_period: newInPeriod,
      closed_in_period: closedInPeriod,
      above_acceptable: above.length,
      unacceptable: unacceptable.length,
      unscored: risks.filter((r) => r.initialScore == null).length,
      residual_assessed: risks.filter((r) => r.residualScore != null).length,
      no_owner: unowned.length,
      no_treatment_decision: undecided.length,
      reviews_past_due: schedule.get('Overdue') ?? 0,
      reviews_due_30d: risks.filter((r) => r.nextReviewAt && r.nextReviewAt >= now && r.nextReviewAt < in30).length,
      reduction: { pct: reductions.length ? Math.round((reductions.reduce((a, x) => a + x, 0) / reductions.length) * 10) / 10 : null, risks: reductions.length },
      by_level: [...levelRows.values()].sort((a, b) => a.order - b.order),
      no_level: noLevel,
      by_treatment: ['REDUCE', 'AVOID', 'TRANSFER', 'ACCEPT', 'NONE'].map((key) => ({ key, count: risks.filter((r) => (r.treatment ?? 'NONE') === key).length })),
      ageing,
      monthly: months.map((month) => ({ month, opened: monthCount(opened, month), closed: monthCount(closed, month) })),
      level_trend: { series: trend.series, snapshots: trend.total_snapshots },
      review_schedule: [...schedule.entries()].map(([month, reviews]) => ({ month, reviews })),
      by_category: bars(byCategory.map((g) => ({ name: g.categoryId ? categoryName.get(g.categoryId) ?? 'Unknown' : 'Uncategorised', count: g._count._all }))),
      by_department: bars(byDepartment.map((g) => ({ name: g.departmentId ? departmentName.get(g.departmentId) ?? 'Unknown' : 'No department', count: g._count._all }))),
      top: top.map(riskRow),
      // Risks standing above an acceptable level that nobody owns or that have no treatment decision yet.
      unattended: [...new Set([...unowned, ...undecided])].sort((a, b) => weight(b) - weight(a)).slice(0, LIST).map(riskRow),
    },
    heatmap,
    frameworks: frameworks.filter((f) => usedFrameworks.has(f.id)).map((f) => ({ id: f.id, name: f.name, open_risks: usedFrameworks.get(f.id)! })),
    ...(byRegister && registers ? {
      registers: bars(byRegister.map((g) => { const reg = registers.find((x) => x.id === g.registerId); return { id: g.registerId, name: reg?.name ?? 'Unknown', number: reg?.registerNumber ?? '', count: g._count._all }; })),
    } : {}),
    ...(controls ? {
      controls: {
        total: sum(controls[0]),
        by_status: counts(controls[0]),
        overdue: controls[2],
        due_30d: controls[3],
        awaiting_verification: controls[1].filter((g) => g.status === 'IMPLEMENTED').reduce((a, g) => a + g._count._all, 0),
        effectiveness: {
          effective: controls[1].filter((g) => g.status !== 'INEFFECTIVE' && g.isEffective === true).reduce((a, g) => a + g._count._all, 0),
          ineffective: controls[1].filter((g) => g.status === 'INEFFECTIVE' || g.isEffective === false).reduce((a, g) => a + g._count._all, 0),
          not_verified: controls[1].filter((g) => g.status !== 'INEFFECTIVE' && g.isEffective === null).reduce((a, g) => a + g._count._all, 0),
        },
        overdue_list: controls[4].map((c) => ({ id: c.id, control_number: c.controlNumber, title: c.title, status: c.status, due_date: c.dueDate, days_overdue: c.dueDate ? daysBetween(c.dueDate, now) : 0, risk_id: c.risk.id, risk_number: c.risk.riskNumber })),
        risks_without_controls: uncovered.length,
        risks_without_controls_list: uncovered.slice(0, LIST).map(riskRow),
      },
    } : {}),
    ...(reviews ? {
      reviews: {
        overdue: reviews[0],
        due_30d: reviews[1],
        overdue_list: reviews[2].map((v) => ({ id: v.id, due_at: v.dueAt, days_overdue: daysBetween(v.dueAt, now), risk_id: v.risk.id, risk_number: v.risk.riskNumber, title: v.risk.title, status: v.risk.status })),
        completed_in_period: reviews[4][0]?.done ?? 0,
        on_time_in_period: reviews[4][0]?.on_time ?? 0,
        outcomes: reviews[3].filter((g) => g.outcome).map((g) => ({ key: g.outcome as string, count: g._count._all })).sort((a, b) => b.count - a.count),
      },
    } : {}),
    ...(assessments ? {
      assessments: {
        total: sum(assessments[0]),
        by_status: counts(assessments[0]),
        open: assessments[0].filter((g) => (OPEN_ASSESSMENT as readonly string[]).includes(g.status)).reduce((a, g) => a + g._count._all, 0),
        pending_approval: assessments[0].filter((g) => (PENDING_ASSESSMENT as readonly string[]).includes(g.status)).reduce((a, g) => a + g._count._all, 0),
        review_overdue: assessments[1],
        pending_list: assessments[2].map((a) => ({ id: a.id, assessment_number: a.assessmentNumber, title: a.title, status: a.status, since: a.updatedAt })),
      },
    } : {}),
  };
};
