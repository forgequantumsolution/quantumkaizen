/**
 * Calibration analytics — every figure derived from this module's own records.
 *
 * Nothing here reads another module, and nothing is hardcoded: a fresh install
 * returns honest zeroes rather than plausible-looking demo numbers.
 */
import { Prisma } from '@prisma/client';
import type { CalibrationStatus, InstrumentKind } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { addDays, num, resolveConfig } from './calibration.lib';
import { probeIntegrations, resolveNames } from './integrations';
import type { AnalyticsQuery } from './calibration.schema';

const pct = (numer: number, denom: number): number | null =>
  denom === 0 ? null : Math.round((numer / denom) * 1000) / 10;

/**
 * Status counts that respect the clock.
 *
 * `calibrationStatus` is a stored derivation written only by the nightly sweep,
 * which needs Redis. Counting it directly means a dashboard reports 0 overdue
 * while instruments are days past due — the sweep simply has not run. Anything
 * time-driven must therefore be recounted from `calibrationDueAt` at read time.
 *
 * Terminal states are left alone: UNDER_CALIBRATION, OUT_OF_SERVICE,
 * LIMITED_USE and NOT_REQUIRED are set by events, not by the clock, and the
 * derivation deliberately lets them win over a due date.
 */
const TERMINAL_STATUSES = ['UNDER_CALIBRATION', 'OUT_OF_SERVICE', 'LIMITED_USE', 'NOT_REQUIRED'] as const;

export const liveStatusCounts = async (
  base: Prisma.CalibrationInstrumentWhereInput,
  cfg: { dueSoonWindowDays: number; graceDays: number },
) => {
  const now = new Date();
  const overdueBefore = addDays(now, -cfg.graceDays);
  const dueSoonBefore = addDays(now, cfg.dueSoonWindowDays);

  const clockDriven: Prisma.CalibrationInstrumentWhereInput = {
    ...base,
    calibrationStatus: { notIn: [...TERMINAL_STATUSES] },
    isCalibrationRequired: true,
  };

  const [terminal, overdue, dueSoon, clockTotal, exempt] = await Promise.all([
    prisma.calibrationInstrument.groupBy({
      by: ['calibrationStatus'],
      where: { ...base, calibrationStatus: { in: [...TERMINAL_STATUSES] } },
      _count: { _all: true },
    }),
    prisma.calibrationInstrument.count({ where: { ...clockDriven, calibrationDueAt: { lt: overdueBefore } } }),
    prisma.calibrationInstrument.count({
      where: { ...clockDriven, calibrationDueAt: { gte: overdueBefore, lte: dueSoonBefore } },
    }),
    prisma.calibrationInstrument.count({ where: clockDriven }),
    prisma.calibrationInstrument.count({
      where: { ...base, isCalibrationRequired: false, calibrationStatus: { notIn: [...TERMINAL_STATUSES] } },
    }),
  ]);

  const counts: Record<string, number> = Object.fromEntries(terminal.map((t) => [t.calibrationStatus, t._count._all]));
  counts.OVERDUE = overdue;
  counts.DUE_SOON = dueSoon;
  // No due date yet reads as calibrated, not overdue — it has missed nothing.
  counts.CALIBRATED = clockTotal - overdue - dueSoon;
  if (exempt) counts.NOT_REQUIRED = (counts.NOT_REQUIRED ?? 0) + exempt;

  const total = Object.values(counts).reduce((n, v) => n + v, 0);
  return {
    counts,
    total,
    by_status: Object.entries(counts)
      .filter(([, v]) => v > 0)
      .map(([status, count]) => ({ status: status as CalibrationStatus, count })),
  };
};

/** Headline KPIs for the module dashboard. */
export const getSummary = async (q: AnalyticsQuery) => {
  const siteFilter = q.site_id ? { siteId: q.site_id } : {};
  const now = new Date();
  const cfg = await resolveConfig(q.site_id ?? null);
  const soon = addDays(now, cfg.dueSoonWindowDays);
  const windowStart = addDays(now, -q.days);

  const liveBase: Prisma.CalibrationInstrumentWhereInput = { isDeleted: false, status: { not: 'RETIRED' }, ...siteFilter };

  const [live, byCriticality, total, dueSoon, overdue, openOot, events, lapsedStandards, missingPlans] =
    await Promise.all([
      liveStatusCounts(liveBase, cfg),
      prisma.calibrationInstrument.groupBy({
        by: ['criticality'],
        where: { isDeleted: false, status: { not: 'RETIRED' }, ...siteFilter },
        _count: { _all: true },
      }),
      prisma.calibrationInstrument.count({
        where: { isDeleted: false, status: { not: 'RETIRED' }, ...siteFilter },
      }),
      prisma.calibrationInstrument.count({
        where: {
          isDeleted: false,
          status: { not: 'RETIRED' },
          isCalibrationRequired: true,
          calibrationDueAt: { gte: now, lte: soon },
          ...siteFilter,
        },
      }),
      prisma.calibrationInstrument.count({
        where: {
          isDeleted: false,
          status: { not: 'RETIRED' },
          isCalibrationRequired: true,
          calibrationDueAt: { lt: now },
          ...siteFilter,
        },
      }),
      prisma.outOfToleranceAssessment.count({
        where: { isDeleted: false, status: { not: 'CLOSED' }, ...(q.site_id ? { event: { siteId: q.site_id } } : {}) },
      }),
      prisma.calibrationEvent.findMany({
        where: {
          isDeleted: false,
          status: 'APPROVED',
          performedAt: { gte: windowStart },
          ...(q.site_id ? { siteId: q.site_id } : {}),
        },
        select: { performedAt: true, scheduledFor: true, asFoundOutcome: true, overallOutcome: true },
      }),
      prisma.calibrationInstrument.count({
        where: {
          isDeleted: false,
          kind: 'REFERENCE_STANDARD',
          status: { not: 'RETIRED' },
          calibrationDueAt: { lt: now },
          ...siteFilter,
        },
      }),
      prisma.calibrationInstrument.count({
        where: {
          isDeleted: false,
          status: { not: 'RETIRED' },
          isCalibrationRequired: true,
          plans: { none: { isActive: true, isDeleted: false } },
          ...siteFilter,
        },
      }),
    ]);

  const statusMap = live.counts;
  const calibrated = statusMap.CALIBRATED ?? 0;

  // On-time = performed on or before the date it was scheduled for.
  const dated = events.filter((e) => e.performedAt && e.scheduledFor);
  const onTime = dated.filter((e) => e.performedAt!.getTime() <= e.scheduledFor!.getTime()).length;
  const asFoundFails = events.filter((e) => e.asFoundOutcome === 'FAIL').length;

  return {
    window_days: q.days,
    total_instruments: total,
    /**
     * Compliance = instruments in a healthy calibration state. Exempt and
     * retired instruments are excluded rather than counted as compliant, which
     * is the flattering version of this number.
     */
    compliance_rate: pct(calibrated + (statusMap.DUE_SOON ?? 0), total),
    calibrated,
    due_soon: dueSoon,
    overdue,
    under_calibration: statusMap.UNDER_CALIBRATION ?? 0,
    limited_use: statusMap.LIMITED_USE ?? 0,
    out_of_service: statusMap.OUT_OF_SERVICE ?? 0,
    not_required: statusMap.NOT_REQUIRED ?? 0,
    open_oot: openOot,
    lapsed_standards: lapsedStandards,
    instruments_without_plan: missingPlans,
    calibrations_completed: events.length,
    on_time_rate: pct(onTime, dated.length),
    as_found_failure_rate: pct(asFoundFails, events.length),
    by_status: live.by_status,
    by_criticality: byCriticality.map((c) => ({ criticality: c.criticality, count: c._count._all })),
  };
};

/** Forward calendar — what falls due, grouped by month. */
export const getSchedule = async (q: AnalyticsQuery) => {
  const from = new Date();
  const to = addDays(from, q.days);

  const [upcoming, overdue] = await Promise.all([
    prisma.calibrationInstrument.findMany({
      where: {
        isDeleted: false,
        status: { not: 'RETIRED' },
        isCalibrationRequired: true,
        calibrationDueAt: { gte: from, lte: to },
        ...(q.site_id ? { siteId: q.site_id } : {}),
      },
      select: {
        id: true,
        code: true,
        name: true,
        criticality: true,
        calibrationDueAt: true,
        calibrationStatus: true,
      },
      orderBy: { calibrationDueAt: 'asc' },
    }),
    prisma.calibrationInstrument.findMany({
      where: {
        isDeleted: false,
        status: { not: 'RETIRED' },
        isCalibrationRequired: true,
        calibrationDueAt: { lt: from },
        ...(q.site_id ? { siteId: q.site_id } : {}),
      },
      select: {
        id: true,
        code: true,
        name: true,
        criticality: true,
        calibrationDueAt: true,
        calibrationStatus: true,
      },
      orderBy: { calibrationDueAt: 'asc' },
    }),
  ]);

  const byMonth = new Map<string, number>();
  for (const i of upcoming) {
    if (!i.calibrationDueAt) continue;
    const key = i.calibrationDueAt.toISOString().slice(0, 7);
    byMonth.set(key, (byMonth.get(key) ?? 0) + 1);
  }

  const map = (i: (typeof upcoming)[number]) => ({
    instrument_id: i.id,
    code: i.code,
    name: i.name,
    criticality: i.criticality,
    calibration_status: i.calibrationStatus,
    due_at: i.calibrationDueAt,
  });

  return {
    overdue: overdue.map(map),
    upcoming: upcoming.map(map),
    by_month: [...byMonth.entries()].sort().map(([month, count]) => ({ month, count })),
  };
};

/** Performance per instrument category — where the failures concentrate. */
export const getByCategory = async (q: AnalyticsQuery) => {
  const categories = await prisma.equipmentCategory.findMany({
    where: { isDeleted: false },
    select: { id: true, name: true, kind: true, _count: { select: { instruments: true } } },
    orderBy: { name: 'asc' },
  });

  const windowStart = addDays(new Date(), -q.days);
  const rows = await Promise.all(
    categories
      .filter((c) => c._count.instruments > 0)
      .map(async (c) => {
        const [overdue, events] = await Promise.all([
          prisma.calibrationInstrument.count({
            where: {
              categoryId: c.id,
              isDeleted: false,
              status: { not: 'RETIRED' },
              calibrationDueAt: { lt: new Date() },
            },
          }),
          prisma.calibrationEvent.findMany({
            where: {
              isDeleted: false,
              status: 'APPROVED',
              performedAt: { gte: windowStart },
              instrument: { categoryId: c.id },
            },
            select: { asFoundOutcome: true },
          }),
        ]);
        const fails = events.filter((e) => e.asFoundOutcome === 'FAIL').length;
        return {
          category_id: c.id,
          category_name: c.name,
          kind: c.kind,
          instrument_count: c._count.instruments,
          overdue_count: overdue,
          calibrations: events.length,
          as_found_failure_rate: pct(fails, events.length),
        };
      }),
  );

  return { data: rows };
};

/** External provider scorecard — on-time delivery and as-found failure rate. */
export const getProviderPerformance = async (q: AnalyticsQuery) => {
  const providers = await prisma.calibrationProvider.findMany({
    where: { isDeleted: false },
    select: { id: true, code: true, name: true, type: true, accreditationExpiry: true },
  });

  const windowStart = addDays(new Date(), -q.days);
  const rows = await Promise.all(
    providers.map(async (p) => {
      const events = await prisma.calibrationEvent.findMany({
        where: { providerId: p.id, isDeleted: false, status: 'APPROVED', performedAt: { gte: windowStart } },
        select: { performedAt: true, scheduledFor: true, asFoundOutcome: true },
      });
      const dated = events.filter((e) => e.performedAt && e.scheduledFor);
      const onTime = dated.filter((e) => e.performedAt!.getTime() <= e.scheduledFor!.getTime()).length;
      const fails = events.filter((e) => e.asFoundOutcome === 'FAIL').length;
      return {
        provider_id: p.id,
        code: p.code,
        name: p.name,
        type: p.type,
        accreditation_lapsed: !!p.accreditationExpiry && p.accreditationExpiry.getTime() < Date.now(),
        calibrations: events.length,
        on_time_rate: pct(onTime, dated.length),
        as_found_failure_rate: pct(fails, events.length),
      };
    }),
  );

  return { data: rows.filter((r) => r.calibrations > 0 || r.accreditation_lapsed) };
};

/**
 * Out-of-tolerance trend and the exposure it represents — the number a quality
 * head is actually asked about after an inspection finding.
 */
export const getOotTrend = async (q: AnalyticsQuery) => {
  const windowStart = addDays(new Date(), -q.days);
  const rows = await prisma.outOfToleranceAssessment.findMany({
    where: { isDeleted: false, createdAt: { gte: windowStart } },
    select: {
      createdAt: true,
      status: true,
      disposition: true,
      affectedResultIds: true,
      affectedSampleIds: true,
      affectedBatchRefs: true,
      maxObservedError: true,
    },
  });

  const byMonth = new Map<string, { count: number; confirmed: number }>();
  for (const r of rows) {
    const key = r.createdAt.toISOString().slice(0, 7);
    const cur = byMonth.get(key) ?? { count: 0, confirmed: 0 };
    cur.count += 1;
    if (r.disposition === 'IMPACT_CONFIRMED') cur.confirmed += 1;
    byMonth.set(key, cur);
  }

  return {
    total: rows.length,
    open: rows.filter((r) => r.status !== 'CLOSED').length,
    impact_confirmed: rows.filter((r) => r.disposition === 'IMPACT_CONFIRMED').length,
    no_impact: rows.filter((r) => r.disposition === 'NO_IMPACT').length,
    total_affected_records: rows.reduce(
      (n, r) => n + r.affectedResultIds.length + r.affectedSampleIds.length + r.affectedBatchRefs.length,
      0,
    ),
    largest_error: rows.reduce<number | null>((acc, r) => {
      const v = num(r.maxObservedError);
      if (v === null) return acc;
      return acc === null || Math.abs(v) > Math.abs(acc) ? v : acc;
    }, null),
    by_month: [...byMonth.entries()].sort().map(([month, v]) => ({ month, ...v })),
  };
};

/**
 * What this deployment can actually do — read by the UI so it never offers a
 * "Raise CAPA" button that could only ever return a reason string.
 */
export const getCapabilities = async (siteId?: string | null) => {
  const cfg = await resolveConfig(siteId ?? null);
  const integrations = await probeIntegrations();
  return {
    industry_pack: cfg.industryPack,
    features: {
      msa: cfg.enableMsa,
      in_use_checks: cfg.enableInUseChecks,
      legal_metrology: cfg.enableLegalMetrology,
      aiq_groups: cfg.enableAiqGroups,
      usage_intervals: cfg.enableUsageIntervals,
    },
    integrations,
  };
};

// ─────────────────────────── Module overview ───────────────────────────

/**
 * One block per module surface, in a single round trip.
 *
 * The dashboard is the module's front door, so it should answer for every page
 * behind it — not just instruments. Fetching it as one call also means every
 * figure on screen is from the same instant; five independent queries would let
 * the KPI strip and the panels disagree while a sweep runs between them.
 */
export const getOverview = async (q: AnalyticsQuery) => {
  const now = new Date();
  const cfg = await resolveConfig(q.site_id ?? null);
  const site = q.site_id ? { siteId: q.site_id } : {};
  const eventSite = q.site_id ? { siteId: q.site_id } : {};
  const windowStart = addDays(now, -q.days);
  const liveInstrument = { isDeleted: false, status: { not: 'RETIRED' as const }, ...site };

  const [
    live,
    instByKind,
    instByCriticality,
    instTotal,
    withoutPlan,
    dueBuckets,
    nextDue,
    eventsByStatus,
    unassignedEvents,
    recentEvents,
    approvedInWindow,
    ootByStatus,
    recentOot,
    ootAgg,
    checksRecent,
    checksFailed,
    holdsOpen,
    standards,
    msaAll,
    providers,
    categoryStats,
  ] = await Promise.all([
    liveStatusCounts(liveInstrument, cfg),
    prisma.calibrationInstrument.groupBy({ by: ['kind'], where: liveInstrument, _count: { _all: true } }),
    prisma.calibrationInstrument.groupBy({ by: ['criticality'], where: liveInstrument, _count: { _all: true } }),
    prisma.calibrationInstrument.count({ where: liveInstrument }),
    prisma.calibrationInstrument.count({
      where: { ...liveInstrument, isCalibrationRequired: true, plans: { none: { isActive: true, isDeleted: false } } },
    }),
    Promise.all(
      [7, 30, 90].map((d) =>
        prisma.calibrationInstrument.count({
          where: { ...liveInstrument, isCalibrationRequired: true, calibrationDueAt: { gte: now, lte: addDays(now, d) } },
        }),
      ),
    ),
    prisma.calibrationInstrument.findMany({
      where: { ...liveInstrument, isCalibrationRequired: true, calibrationDueAt: { not: null } },
      select: { id: true, code: true, name: true, criticality: true, calibrationStatus: true, calibrationDueAt: true },
      orderBy: { calibrationDueAt: 'asc' },
      take: 6,
    }),
    prisma.calibrationEvent.groupBy({ by: ['status'], where: { isDeleted: false, ...eventSite }, _count: { _all: true } }),
    prisma.calibrationEvent.count({
      where: {
        isDeleted: false,
        ...eventSite,
        assignedToId: null,
        status: { in: ['PLANNED', 'SCHEDULED', 'IN_PROGRESS'] },
      },
    }),
    prisma.calibrationEvent.findMany({
      where: { isDeleted: false, ...eventSite },
      select: {
        id: true,
        eventNo: true,
        status: true,
        type: true,
        scheduledFor: true,
        performedAt: true,
        asFoundOutcome: true,
        overallOutcome: true,
        assignedToId: true,
        instrument: { select: { code: true, name: true } },
      },
      orderBy: [{ updatedAt: 'desc' }],
      take: 6,
    }),
    prisma.calibrationEvent.findMany({
      where: { isDeleted: false, status: 'APPROVED', performedAt: { gte: windowStart }, ...eventSite },
      select: { performedAt: true, scheduledFor: true, asFoundOutcome: true },
    }),
    prisma.outOfToleranceAssessment.groupBy({
      by: ['status'],
      where: { isDeleted: false, ...(q.site_id ? { event: { siteId: q.site_id } } : {}) },
      _count: { _all: true },
    }),
    prisma.outOfToleranceAssessment.findMany({
      where: { isDeleted: false, status: { not: 'CLOSED' }, ...(q.site_id ? { event: { siteId: q.site_id } } : {}) },
      select: {
        id: true,
        status: true,
        disposition: true,
        impactWindowFrom: true,
        impactWindowTo: true,
        affectedResultIds: true,
        affectedSampleIds: true,
        affectedBatchRefs: true,
        customerNotificationRequired: true,
        customerNotifiedAt: true,
        productHoldRequired: true,
        productHoldRef: true,
        event: { select: { eventNo: true, instrument: { select: { code: true, name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 6,
    }),
    prisma.outOfToleranceAssessment.findMany({
      where: { isDeleted: false, createdAt: { gte: windowStart } },
      select: { disposition: true, affectedResultIds: true, affectedSampleIds: true, affectedBatchRefs: true, maxObservedError: true },
    }),
    prisma.inUseVerification.findMany({
      where: { isDeleted: false, performedAt: { gte: addDays(now, -7) } },
      select: {
        id: true,
        performedAt: true,
        outcome: true,
        shift: true,
        batchRef: true,
        holdTriggered: true,
        instrument: { select: { code: true, name: true } },
      },
      orderBy: { performedAt: 'desc' },
      take: 6,
    }),
    prisma.inUseVerification.count({ where: { isDeleted: false, outcome: 'FAIL', performedAt: { gte: addDays(now, -7) } } }),
    prisma.inUseVerification.count({ where: { isDeleted: false, holdTriggered: true, holdRef: null } }),
    prisma.calibrationInstrument.findMany({
      where: { isDeleted: false, kind: 'REFERENCE_STANDARD', status: { not: 'RETIRED' }, ...site },
      select: { id: true, code: true, name: true, calibrationDueAt: true, calibrationStatus: true },
    }),
    prisma.msaStudy.findMany({
      where: { isDeleted: false },
      select: {
        id: true,
        studyNo: true,
        verdict: true,
        grrPercent: true,
        approvedAt: true,
        performedAt: true,
        instrument: { select: { code: true, name: true } },
      },
      orderBy: { performedAt: 'desc' },
    }),
    prisma.calibrationProvider.findMany({
      where: { isDeleted: false },
      select: { id: true, code: true, name: true, isActive: true, accreditationExpiry: true, _count: { select: { events: true } } },
    }),
    prisma.equipmentCategory.findMany({
      where: { isDeleted: false },
      select: { id: true, isActive: true, requiresMsa: true, requiresInUseCheck: true, _count: { select: { instruments: true } } },
    }),
  ]);

  const statusMap = live.counts;
  const evStatus = Object.fromEntries(eventsByStatus.map((s) => [s.status, s._count._all]));

  const datedApproved = approvedInWindow.filter((e) => e.performedAt && e.scheduledFor);
  const onTime = datedApproved.filter((e) => e.performedAt!.getTime() <= e.scheduledFor!.getTime()).length;
  const asFoundFails = approvedInWindow.filter((e) => e.asFoundOutcome === 'FAIL').length;

  const lapsedStandards = standards.filter((s) => s.calibrationDueAt && s.calibrationDueAt < now);
  const expiringStandards = standards.filter(
    (s) => s.calibrationDueAt && s.calibrationDueAt >= now && s.calibrationDueAt <= addDays(now, 60),
  );

  const lapsedProviders = providers.filter((p) => p.isActive && p.accreditationExpiry && p.accreditationExpiry < now);
  const expiringProviders = providers.filter(
    (p) => p.isActive && p.accreditationExpiry && p.accreditationExpiry >= now && p.accreditationExpiry <= addDays(now, 60),
  );

  // In-use checks owed right now, by the category's declared frequency.
  const monitored = await prisma.calibrationInstrument.findMany({
    where: { ...liveInstrument, status: 'ACTIVE', category: { requiresInUseCheck: true, isDeleted: false } },
    select: {
      id: true,
      category: { select: { inUseCheckFrequency: true } },
      inUseChecks: { orderBy: { performedAt: 'desc' }, take: 1, select: { performedAt: true } },
    },
  });
  const hoursFor = (f: string | null | undefined) =>
    f === 'DAILY' ? 24 : f === 'WEEKLY' ? 168 : f === 'MONTHLY' ? 720 : 8;
  const checksDue = monitored.filter((m) => {
    const last = m.inUseChecks[0];
    if (!last) return true;
    return now.getTime() - last.performedAt.getTime() > hoursFor(m.category?.inUseCheckFrequency) * 3_600_000;
  }).length;

  const openOot = ootByStatus.filter((o) => o.status !== 'CLOSED').reduce((n, o) => n + o._count._all, 0);
  const blocked =
    (cfg.blockUseWhenOverdue ? statusMap.OVERDUE ?? 0 : 0) + (cfg.blockUseWhenFailed ? statusMap.OUT_OF_SERVICE ?? 0 : 0);

  return {
    generated_at: now,
    window_days: q.days,
    config: {
      industry_pack: cfg.industryPack,
      due_soon_window_days: cfg.dueSoonWindowDays,
      enable_msa: cfg.enableMsa,
      enable_in_use_checks: cfg.enableInUseChecks,
      oot_impact_window: cfg.ootImpactWindow,
    },

    instruments: {
      total: instTotal,
      by_status: live.by_status,
      by_kind: instByKind.map((k) => ({ kind: k.kind, count: k._count._all })),
      by_criticality: instByCriticality.map((c) => ({ criticality: c.criticality, count: c._count._all })),
      without_plan: withoutPlan,
      /** Instruments the config currently forbids using to produce data. */
      blocked_for_use: blocked,
      compliance_rate: pct((statusMap.CALIBRATED ?? 0) + (statusMap.DUE_SOON ?? 0), instTotal),
    },

    schedule: {
      // Same live derivation the KPI strip reads — these two disagreeing is
      // exactly the bug this replaced.
      overdue: statusMap.OVERDUE ?? 0,
      due_7: dueBuckets[0] ?? 0,
      due_30: dueBuckets[1] ?? 0,
      due_90: dueBuckets[2] ?? 0,
      next: nextDue.map((i) => ({
        instrument_id: i.id,
        code: i.code,
        name: i.name,
        criticality: i.criticality,
        calibration_status: i.calibrationStatus,
        due_at: i.calibrationDueAt,
      })),
    },

    events: {
      scheduled: evStatus.SCHEDULED ?? 0,
      in_progress: evStatus.IN_PROGRESS ?? 0,
      pending_review: evStatus.PENDING_REVIEW ?? 0,
      pending_approval: evStatus.PENDING_APPROVAL ?? 0,
      rejected: evStatus.REJECTED ?? 0,
      approved_total: evStatus.APPROVED ?? 0,
      /** Everything sitting in someone's queue right now. */
      unassigned: unassignedEvents,
      open_workload:
        (evStatus.SCHEDULED ?? 0) + (evStatus.IN_PROGRESS ?? 0) + (evStatus.PENDING_REVIEW ?? 0) + (evStatus.PENDING_APPROVAL ?? 0),
      completed_in_window: approvedInWindow.length,
      on_time_rate: pct(onTime, datedApproved.length),
      as_found_failure_rate: pct(asFoundFails, approvedInWindow.length),
      recent: recentEvents.map((e) => ({
        id: e.id,
        event_no: e.eventNo,
        status: e.status,
        type: e.type,
        instrument_code: e.instrument?.code ?? null,
        instrument_name: e.instrument?.name ?? null,
        scheduled_for: e.scheduledFor,
        performed_at: e.performedAt,
        as_found_outcome: e.asFoundOutcome,
        overall_outcome: e.overallOutcome,
        assigned_to_id: e.assignedToId,
      })),
    },

    oot: {
      open: openOot,
      by_status: ootByStatus.map((o) => ({ status: o.status, count: o._count._all })),
      impact_confirmed: ootAgg.filter((o) => o.disposition === 'IMPACT_CONFIRMED').length,
      no_impact: ootAgg.filter((o) => o.disposition === 'NO_IMPACT').length,
      affected_records: ootAgg.reduce(
        (n, o) => n + o.affectedResultIds.length + o.affectedSampleIds.length + o.affectedBatchRefs.length,
        0,
      ),
      largest_error: ootAgg.reduce<number | null>((acc, o) => {
        const v = num(o.maxObservedError);
        if (v === null) return acc;
        return acc === null || Math.abs(v) > Math.abs(acc) ? v : acc;
      }, null),
      /** Obligations the pack demands but nobody has discharged yet. */
      awaiting_customer_notification: recentOot.filter((o) => o.customerNotificationRequired && !o.customerNotifiedAt).length,
      awaiting_product_hold: recentOot.filter((o) => o.productHoldRequired && !o.productHoldRef).length,
      recent: recentOot.map((o) => ({
        id: o.id,
        status: o.status,
        disposition: o.disposition,
        event_no: o.event?.eventNo ?? null,
        instrument_code: o.event?.instrument?.code ?? null,
        instrument_name: o.event?.instrument?.name ?? null,
        window_days: Math.max(0, Math.round((o.impactWindowTo.getTime() - o.impactWindowFrom.getTime()) / 86_400_000)),
        affected_total: o.affectedResultIds.length + o.affectedSampleIds.length + o.affectedBatchRefs.length,
      })),
    },

    checks: {
      enabled: cfg.enableInUseChecks,
      monitored_instruments: monitored.length,
      due_now: checksDue,
      failed_7d: checksFailed,
      holds_unreferenced: holdsOpen,
      recent: checksRecent.map((c) => ({
        id: c.id,
        instrument_code: c.instrument?.code ?? null,
        instrument_name: c.instrument?.name ?? null,
        performed_at: c.performedAt,
        shift: c.shift,
        outcome: c.outcome,
        batch_ref: c.batchRef,
        hold_triggered: c.holdTriggered,
      })),
    },

    standards: {
      total: standards.length,
      lapsed: lapsedStandards.length,
      expiring_60: expiringStandards.length,
      items: [...lapsedStandards, ...expiringStandards].slice(0, 6).map((s) => ({
        instrument_id: s.id,
        code: s.code,
        name: s.name,
        due_at: s.calibrationDueAt,
        is_lapsed: !!s.calibrationDueAt && s.calibrationDueAt < now,
      })),
    },

    msa: {
      enabled: cfg.enableMsa,
      total: msaAll.length,
      acceptable: msaAll.filter((m) => m.verdict === 'ACCEPTABLE').length,
      conditional: msaAll.filter((m) => m.verdict === 'CONDITIONAL').length,
      unacceptable: msaAll.filter((m) => m.verdict === 'UNACCEPTABLE').length,
      not_computed: msaAll.filter((m) => !m.verdict).length,
      awaiting_approval: msaAll.filter((m) => m.verdict && !m.approvedAt).length,
      recent: msaAll.slice(0, 5).map((m) => ({
        id: m.id,
        study_no: m.studyNo,
        instrument_code: m.instrument?.code ?? null,
        verdict: m.verdict,
        grr_percent: num(m.grrPercent),
        approved: !!m.approvedAt,
      })),
    },

    providers: {
      total: providers.length,
      active: providers.filter((p) => p.isActive).length,
      accreditation_lapsed: lapsedProviders.length,
      accreditation_expiring_60: expiringProviders.length,
      items: [...lapsedProviders, ...expiringProviders].slice(0, 5).map((p) => ({
        provider_id: p.id,
        code: p.code,
        name: p.name,
        expires: p.accreditationExpiry,
        is_lapsed: !!p.accreditationExpiry && p.accreditationExpiry < now,
      })),
    },

    categories: {
      total: categoryStats.length,
      active: categoryStats.filter((c) => c.isActive).length,
      in_use: categoryStats.filter((c) => c._count.instruments > 0).length,
      requiring_msa: categoryStats.filter((c) => c.requiresMsa).length,
      requiring_checks: categoryStats.filter((c) => c.requiresInUseCheck).length,
    },
  };
};

// ─────────────────────────── Dashboard board ───────────────────────────

/**
 * The module dashboard, one block per surface.
 *
 * Unlike `getOverview`, a block is computed and sent only when the caller holds
 * the read permission of the page it summarises, so the board never shows
 * figures from a page the user may not open. Pack-dependent blocks (in-use
 * checks, MSA) are also left out when the site's configuration disables them.
 *
 * Filters: a reporting window (rolling days or a calendar year) for everything
 * counted "in the period", plus site and instrument kind, which narrow every
 * block except providers.
 */
export interface BoardFilter {
  days: number;
  /** A calendar year; when given it replaces `days`. */
  year?: number;
  siteId?: string;
  kind?: InstrumentKind;
}

const DAY_MS = 86_400_000;
const OPEN_EVENT_STATUSES = ['SCHEDULED', 'IN_PROGRESS', 'PENDING_REVIEW', 'PENDING_APPROVAL'] as const;
const OVERDUE_BUCKETS: [string, number][] = [['1–7', 7], ['8–30', 30], ['31–60', 60], ['61–90', 90], ['> 90', Infinity]];

/** Monday 00:00 UTC of the week holding `d`. */
const weekStartUtc = (d: Date) => {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x;
};
const monthStartUtc = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** Trend buckets covering the window: weeks for a short window, months for a long one. */
const trendBuckets = <T extends object>(since: Date, until: Date, zero: () => T) => {
  const weekly = until.getTime() - since.getTime() <= 100 * DAY_MS;
  const start = weekly ? weekStartUtc : monthStartUtc;
  const last = start(new Date(until.getTime() - 1));
  const rows: ({ key: string } & T)[] = [];
  const index = new Map<string, number>();
  for (let d = start(since); d <= last; d = weekly ? new Date(d.getTime() + 7 * DAY_MS) : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    const key = weekly ? d.toISOString().slice(0, 10) : d.toISOString().slice(0, 7);
    index.set(key, rows.length);
    rows.push({ key, ...zero() });
  }
  const at = (d: Date | null | undefined) => {
    if (!d || d < since || d >= until) return undefined;
    const s = start(d);
    const i = index.get(weekly ? s.toISOString().slice(0, 10) : s.toISOString().slice(0, 7));
    return i === undefined ? undefined : rows[i];
  };
  return { granularity: weekly ? ('week' as const) : ('month' as const), rows, at };
};

const topCounts = (labels: (string | null | undefined)[], take = 8) => {
  const m = new Map<string, number>();
  for (const l of labels) if (l) m.set(l, (m.get(l) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, take).map(([label, count]) => ({ label, count }));
};

export const getBoard = async (keys: Set<string>, filter: BoardFilter) => {
  const now = new Date();
  const year = filter.year;
  const since = year ? new Date(Date.UTC(year, 0, 1)) : new Date(now.getTime() - filter.days * DAY_MS);
  const until = year && year !== now.getUTCFullYear() ? new Date(Date.UTC(year + 1, 0, 1)) : new Date(now.getTime() + 1);
  const inWindow = { gte: since, lt: until };
  const cfg = await resolveConfig(filter.siteId ?? null);
  const can = (perm: string) => keys.has(perm);
  const when = <T>(ok: boolean, fn: () => Promise<T>): Promise<T | undefined> => (ok ? fn() : Promise.resolve(undefined));

  const site = filter.siteId ? { siteId: filter.siteId } : {};
  const kind = filter.kind ? { kind: filter.kind } : {};
  const liveInstrument: Prisma.CalibrationInstrumentWhereInput = { isDeleted: false, status: { not: 'RETIRED' }, ...site, ...kind };
  const eventScope: Prisma.CalibrationEventWhereInput = { isDeleted: false, ...site, ...(filter.kind ? { instrument: { kind: filter.kind } } : {}) };
  const ootScope: Prisma.OutOfToleranceAssessmentWhereInput = {
    isDeleted: false,
    ...(filter.siteId || filter.kind ? { event: { ...site, ...(filter.kind ? { instrument: { kind: filter.kind } } : {}) } } : {}),
  };
  const checkScope: Prisma.InUseVerificationWhereInput = {
    isDeleted: false,
    ...(filter.siteId || filter.kind ? { instrument: { ...site, ...kind } } : {}),
  };

  // ── Instruments: one read, every figure derived from it so they cannot disagree ──
  const instrumentsBlock = async () => {
    const [rows, withoutPlan] = await Promise.all([
      prisma.calibrationInstrument.findMany({
        where: liveInstrument,
        select: {
          id: true, code: true, name: true, kind: true, criticality: true, calibrationStatus: true, isCalibrationRequired: true,
          calibrationDueAt: true, location: true, departmentId: true, category: { select: { name: true } },
        },
      }),
      prisma.calibrationInstrument.count({
        where: { ...liveInstrument, isCalibrationRequired: true, plans: { none: { isActive: true, isDeleted: false } } },
      }),
    ]);
    const names = await resolveNames({ departmentIds: rows.map((r) => r.departmentId) });
    const overdueBefore = addDays(now, -cfg.graceDays);
    const dueSoonBefore = addDays(now, cfg.dueSoonWindowDays);
    // Same derivation as liveStatusCounts: event-driven states win, the clock decides the rest.
    const statusOf = (r: (typeof rows)[number]): CalibrationStatus => {
      if ((TERMINAL_STATUSES as readonly string[]).includes(r.calibrationStatus)) return r.calibrationStatus;
      if (!r.isCalibrationRequired) return 'NOT_REQUIRED';
      if (r.calibrationDueAt && r.calibrationDueAt < overdueBefore) return 'OVERDUE';
      if (r.calibrationDueAt && r.calibrationDueAt <= dueSoonBefore) return 'DUE_SOON';
      return 'CALIBRATED';
    };
    const live = rows.map((r) => ({ ...r, live: statusOf(r) }));
    const n = (s: CalibrationStatus) => live.filter((r) => r.live === s).length;
    const overdue = live.filter((r) => r.live === 'OVERDUE');
    const clock = live.filter((r) => r.live === 'OVERDUE' || r.live === 'DUE_SOON' || r.live === 'CALIBRATED');
    const dueWithin = (d: number) => clock.filter((r) => r.calibrationDueAt && r.calibrationDueAt >= now && r.calibrationDueAt <= addDays(now, d)).length;

    const ageing = OVERDUE_BUCKETS.map(([bucket]) => ({ bucket, count: 0 }));
    for (const r of overdue) {
      const age = (now.getTime() - r.calibrationDueAt!.getTime()) / DAY_MS;
      ageing[OVERDUE_BUCKETS.findIndex(([, max]) => age <= max)].count += 1;
    }

    // Workload ahead: instruments falling due in each of the next twelve months.
    const forecast = Array.from({ length: 12 }, (_, i) => ({
      month: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)).toISOString().slice(0, 7),
      count: 0,
    }));
    for (const r of clock) {
      if (!r.calibrationDueAt || r.calibrationDueAt < now) continue;
      const slot = forecast.find((f) => f.month === r.calibrationDueAt!.toISOString().slice(0, 7));
      if (slot) slot.count += 1;
    }

    return {
      total: live.length,
      in_service: live.filter((r) => r.live !== 'OUT_OF_SERVICE' && r.live !== 'UNDER_CALIBRATION').length,
      by_status: (['CALIBRATED', 'DUE_SOON', 'OVERDUE', 'UNDER_CALIBRATION', 'LIMITED_USE', 'OUT_OF_SERVICE', 'NOT_REQUIRED'] as const).map((status) => ({ status, count: n(status) })),
      /** Same definition as the overview: calibrated or due soon, over every live instrument. */
      compliance_rate: pct(n('CALIBRATED') + n('DUE_SOON'), live.length),
      in_date: n('CALIBRATED') + n('DUE_SOON'),
      overdue: overdue.length,
      overdue_critical: overdue.filter((r) => r.criticality === 'CRITICAL').length,
      due_7: dueWithin(7),
      due_30: dueWithin(30),
      without_plan: withoutPlan,
      blocked_for_use: (cfg.blockUseWhenOverdue ? overdue.length : 0) + (cfg.blockUseWhenFailed ? n('OUT_OF_SERVICE') : 0),
      overdue_ageing: ageing,
      forecast,
      by_category: topCounts(live.map((r) => r.category?.name ?? 'Uncategorised')),
      by_location: topCounts(live.map((r) => r.location?.trim() || null)),
      by_department: topCounts(live.map((r) => (r.departmentId ? names.departments.get(r.departmentId) ?? null : null))),
      by_kind: topCounts(live.map((r) => r.kind)),
      by_criticality: (['CRITICAL', 'MAJOR', 'MINOR', 'INDICATIVE'] as const).map((criticality) => ({ criticality, count: live.filter((r) => r.criticality === criticality).length })),
      /** Overdue first, then what falls due inside the due-soon window. */
      attention: live
        .filter((r) => r.live === 'OVERDUE' || r.live === 'DUE_SOON')
        .sort((a, b) => a.calibrationDueAt!.getTime() - b.calibrationDueAt!.getTime())
        .slice(0, 25)
        .map((r) => ({ id: r.id, code: r.code, name: r.name, criticality: r.criticality, status: r.live, due_at: r.calibrationDueAt })),
    };
  };

  const standardsBlock = async () => {
    const rows = await prisma.calibrationInstrument.findMany({
      where: { isDeleted: false, status: { not: 'RETIRED' }, kind: 'REFERENCE_STANDARD', ...site },
      select: { calibrationDueAt: true },
    });
    return {
      total: rows.length,
      lapsed: rows.filter((s) => s.calibrationDueAt && s.calibrationDueAt < now).length,
      expiring_60: rows.filter((s) => s.calibrationDueAt && s.calibrationDueAt >= now && s.calibrationDueAt <= addDays(now, 60)).length,
    };
  };

  const eventsBlock = async () => {
    const [byStatus, unassigned, pastSchedule, approved, scheduled, open] = await Promise.all([
      prisma.calibrationEvent.groupBy({ by: ['status'], where: eventScope, _count: { _all: true } }),
      prisma.calibrationEvent.count({ where: { ...eventScope, assignedToId: null, status: { in: ['PLANNED', 'SCHEDULED', 'IN_PROGRESS'] } } }),
      prisma.calibrationEvent.count({ where: { ...eventScope, scheduledFor: { lt: now }, status: { in: ['PLANNED', 'SCHEDULED', 'IN_PROGRESS'] } } }),
      prisma.calibrationEvent.findMany({
        where: { ...eventScope, status: 'APPROVED', performedAt: inWindow },
        select: { performedAt: true, scheduledFor: true, asFoundOutcome: true, providerType: true },
      }),
      prisma.calibrationEvent.findMany({
        where: { ...eventScope, status: { not: 'CANCELLED' }, scheduledFor: inWindow },
        select: { scheduledFor: true },
      }),
      prisma.calibrationEvent.findMany({
        where: { ...eventScope, status: { in: [...OPEN_EVENT_STATUSES] } },
        select: { id: true, eventNo: true, status: true, scheduledFor: true, instrument: { select: { code: true, name: true } } },
        orderBy: [{ scheduledFor: { sort: 'asc', nulls: 'last' } }],
        take: 25,
      }),
    ]);
    const st = Object.fromEntries(byStatus.map((s) => [s.status, s._count._all]));
    const dated = approved.filter((e) => e.performedAt && e.scheduledFor);
    const onTime = dated.filter((e) => e.performedAt!.getTime() <= e.scheduledFor!.getTime()).length;
    const judged = approved.filter((e) => e.asFoundOutcome && e.asFoundOutcome !== 'NOT_PERFORMED');
    const passed = judged.filter((e) => e.asFoundOutcome === 'PASS').length;

    const trend = trendBuckets(since, until, () => ({ scheduled: 0, completed: 0, as_found_pass: 0, as_found_fail: 0 }));
    for (const e of scheduled) { const b = trend.at(e.scheduledFor); if (b) b.scheduled += 1; }
    for (const e of approved) {
      const b = trend.at(e.performedAt);
      if (!b) continue;
      b.completed += 1;
      if (e.asFoundOutcome === 'PASS') b.as_found_pass += 1;
      else if (e.asFoundOutcome === 'FAIL' || e.asFoundOutcome === 'CONDITIONAL') b.as_found_fail += 1;
    }

    return {
      scheduled: st.SCHEDULED ?? 0,
      in_progress: st.IN_PROGRESS ?? 0,
      pending_review: st.PENDING_REVIEW ?? 0,
      pending_approval: st.PENDING_APPROVAL ?? 0,
      rejected: st.REJECTED ?? 0,
      open_workload: OPEN_EVENT_STATUSES.reduce((sum, s) => sum + (st[s] ?? 0), 0),
      unassigned,
      past_schedule: pastSchedule,
      completed: approved.length,
      on_time: { on_time: onTime, with_schedule: dated.length, pct: pct(onTime, dated.length) },
      /** First pass = found within tolerance on arrival, before any adjustment. */
      first_pass: { pass: passed, judged: judged.length, pct: pct(passed, judged.length) },
      by_provider_type: (['INTERNAL', 'EXTERNAL', 'MANUFACTURER'] as const).map((type) => ({ type, count: approved.filter((e) => e.providerType === type).length })),
      granularity: trend.granularity,
      trend: trend.rows,
      open: open.map((e) => ({
        id: e.id, event_no: e.eventNo, status: e.status, scheduled_for: e.scheduledFor,
        instrument_code: e.instrument?.code ?? null, instrument_name: e.instrument?.name ?? null,
      })),
    };
  };

  const ootBlock = async () => {
    const [byStatus, openRows, opened, closed] = await Promise.all([
      prisma.outOfToleranceAssessment.groupBy({ by: ['status'], where: ootScope, _count: { _all: true } }),
      prisma.outOfToleranceAssessment.findMany({
        where: { ...ootScope, status: { not: 'CLOSED' } },
        select: {
          id: true, status: true, createdAt: true, customerNotificationRequired: true, customerNotifiedAt: true, productHoldRequired: true, productHoldRef: true,
          event: { select: { eventNo: true, instrument: { select: { code: true, name: true } } } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.outOfToleranceAssessment.findMany({
        where: { ...ootScope, createdAt: inWindow },
        select: { createdAt: true, disposition: true, affectedResultIds: true, affectedSampleIds: true, affectedBatchRefs: true },
      }),
      prisma.outOfToleranceAssessment.findMany({ where: { ...ootScope, status: 'CLOSED', approvedAt: inWindow }, select: { approvedAt: true } }),
    ]);
    const age = (d: Date) => Math.floor((now.getTime() - d.getTime()) / DAY_MS);
    const trend = trendBuckets(since, until, () => ({ opened: 0, closed: 0 }));
    for (const o of opened) { const b = trend.at(o.createdAt); if (b) b.opened += 1; }
    for (const o of closed) { const b = trend.at(o.approvedAt); if (b) b.closed += 1; }
    return {
      open: openRows.length,
      /** Raised but nobody has started the impact assessment. */
      open_unassessed: openRows.filter((o) => o.status === 'OPEN').length,
      open_over_30_days: openRows.filter((o) => age(o.createdAt) > 30).length,
      by_status: (['OPEN', 'IMPACT_IN_PROGRESS', 'PENDING_QA_APPROVAL', 'CLOSED'] as const).map((status) => ({
        status, count: byStatus.find((s) => s.status === status)?._count._all ?? 0,
      })),
      opened: opened.length,
      closed: closed.length,
      impact_confirmed: opened.filter((o) => o.disposition === 'IMPACT_CONFIRMED').length,
      affected_records: opened.reduce((sum, o) => sum + o.affectedResultIds.length + o.affectedSampleIds.length + o.affectedBatchRefs.length, 0),
      awaiting_customer_notification: openRows.filter((o) => o.customerNotificationRequired && !o.customerNotifiedAt).length,
      awaiting_product_hold: openRows.filter((o) => o.productHoldRequired && !o.productHoldRef).length,
      granularity: trend.granularity,
      trend: trend.rows,
      oldest_open: openRows.slice(0, 25).map((o) => ({
        id: o.id, status: o.status, age_days: age(o.createdAt), event_no: o.event?.eventNo ?? null,
        instrument_code: o.event?.instrument?.code ?? null, instrument_name: o.event?.instrument?.name ?? null,
      })),
    };
  };

  const checksBlock = async () => {
    const [monitored, inPeriod, holds] = await Promise.all([
      prisma.calibrationInstrument.findMany({
        where: { ...liveInstrument, status: 'ACTIVE', category: { requiresInUseCheck: true, isDeleted: false } },
        select: {
          category: { select: { inUseCheckFrequency: true } },
          inUseChecks: { where: { isDeleted: false }, orderBy: { performedAt: 'desc' }, take: 1, select: { performedAt: true } },
        },
      }),
      prisma.inUseVerification.findMany({ where: { ...checkScope, performedAt: inWindow }, select: { performedAt: true, outcome: true } }),
      prisma.inUseVerification.count({ where: { ...checkScope, holdTriggered: true, holdRef: null } }),
    ]);
    const hoursFor = (f: string | null | undefined) => (f === 'DAILY' ? 24 : f === 'WEEKLY' ? 168 : f === 'MONTHLY' ? 720 : 8);
    const dueNow = monitored.filter((m) => {
      const last = m.inUseChecks[0];
      return !last || now.getTime() - last.performedAt.getTime() > hoursFor(m.category?.inUseCheckFrequency) * 3_600_000;
    }).length;
    const trend = trendBuckets(since, until, () => ({ pass: 0, not_pass: 0 }));
    for (const c of inPeriod) {
      const b = trend.at(c.performedAt);
      if (!b || c.outcome === 'NOT_PERFORMED') continue;
      if (c.outcome === 'PASS') b.pass += 1; else b.not_pass += 1;
    }
    return {
      monitored_instruments: monitored.length,
      due_now: dueNow,
      performed: inPeriod.length,
      failed: inPeriod.filter((c) => c.outcome === 'FAIL').length,
      holds_unreferenced: holds,
      granularity: trend.granularity,
      trend: trend.rows,
    };
  };

  const providersBlock = async () => {
    const rows = await prisma.calibrationProvider.findMany({ where: { isDeleted: false, isActive: true }, select: { accreditationExpiry: true } });
    return {
      active: rows.length,
      accreditation_lapsed: rows.filter((p) => p.accreditationExpiry && p.accreditationExpiry < now).length,
      accreditation_expiring_60: rows.filter((p) => p.accreditationExpiry && p.accreditationExpiry >= now && p.accreditationExpiry <= addDays(now, 60)).length,
    };
  };

  const msaBlock = async () => {
    const rows = await prisma.msaStudy.findMany({
      where: { isDeleted: false, ...(filter.siteId || filter.kind ? { instrument: { ...site, ...kind } } : {}) },
      select: { verdict: true, approvedAt: true },
    });
    return {
      total: rows.length,
      unacceptable: rows.filter((m) => m.verdict === 'UNACCEPTABLE').length,
      awaiting_approval: rows.filter((m) => m.verdict && !m.approvedAt).length,
    };
  };

  // Filter choices: the sites that actually hold instruments, and the years with calibration history.
  const siteChoices = async () => {
    const ids = await prisma.calibrationInstrument.findMany({
      where: { isDeleted: false, status: { not: 'RETIRED' }, siteId: { not: null } },
      select: { siteId: true },
      distinct: ['siteId'],
    });
    const names = await resolveNames({ siteIds: ids.map((i) => i.siteId) });
    return [...names.sites.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  };

  const [instruments, standards, events, oot, checks, providers, msa, sites, firstEvent] = await Promise.all([
    when(can('calibration_instrument.read'), instrumentsBlock),
    when(can('calibration_standard.read'), standardsBlock),
    when(can('calibration_event.read'), eventsBlock),
    when(can('calibration_oot.read'), ootBlock),
    when(cfg.enableInUseChecks && can('calibration_check.read'), checksBlock),
    when(can('calibration_provider.read'), providersBlock),
    when(cfg.enableMsa && can('msa_study.read'), msaBlock),
    when(can('calibration_instrument.read'), siteChoices),
    prisma.calibrationEvent.findFirst({ where: { isDeleted: false, performedAt: { not: null } }, orderBy: { performedAt: 'asc' }, select: { performedAt: true } }),
  ]);

  const thisYear = now.getUTCFullYear();
  const firstYear = Math.min(thisYear, firstEvent?.performedAt?.getUTCFullYear() ?? thisYear);

  return {
    generated_at: now,
    period_days: year ? null : filter.days,
    year: year ?? null,
    years: Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i),
    site_id: filter.siteId ?? null,
    kind: filter.kind ?? null,
    sites: sites ?? [],
    config: { industry_pack: cfg.industryPack, due_soon_window_days: cfg.dueSoonWindowDays },
    instruments,
    standards,
    events,
    oot,
    checks,
    providers,
    msa,
  };
};
