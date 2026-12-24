/**
 * LIMS 2.0 — L7 Stability (ICH Q1A). A study defines storage conditions and a
 * timepoint schedule; activating it generates the full pull schedule
 * (condition × timepoint). A due pull is pulled into a real Sample for testing.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, NotFound } from '../../lib/httpError';
import { writeTrail } from '../audit/compliance.service';
import { actorName, assertOtherPerson, commitSignature, nextNumber, refuse, SIGN_REASON_MIN, verifySigner } from '../../lib/lims-kit';
import { regress, shelfLife } from '../../lib/lims-stats';
import { roundHalfUp } from '../../lib/lims-calc';
import { registerSample } from '../sample/sample.service';
import type { z } from 'zod';
import type { StudyUpsertInput, ListStudyQuery, ConditionInput, ExcursionInput, CloseExcursionSchema, SignSchema } from './stability.schema';

const nextCode = () => nextNumber('STB', { perYear: true, existing: async (p) => (await prisma.stabilityStudy.findMany({ where: { code: { startsWith: p } }, select: { code: true } })).map((c) => c.code) });

const DAY = 86_400_000;
type ExcursionRow = Prisma.StabilityExcursionGetPayload<object>;
const serializeExcursion = (e: ExcursionRow) => ({
  id: e.id, code: e.code, study_id: e.studyId, condition_id: e.conditionId, condition_name: e.conditionName, started_at: e.startedAt, ended_at: e.endedAt,
  min_temp_c: e.minTempC, max_temp_c: e.maxTempC, max_rh_pct: e.maxRhPct, description: e.description, impact: e.impact, deviation_ref: e.deviationRef,
  status: e.status, reported_by: e.reportedByName, closed_by: e.closedByName, closed_at: e.closedAt,
});

/** ICH Q1A(R2) storage conditions by climatic zone. India is Zone IVb (hot and very humid). */
export const presets = () => ({
  zones: [
    { zone: 'IVb', label: 'Zone IVb: hot and very humid (India, ASEAN)', conditions: [
      { kind: 'LONG_TERM', name: 'Long-term 30 °C / 75 % RH', temp_c: 30, rh_pct: 75, timepoints_months: '0,3,6,9,12,18,24,36' },
      { kind: 'ACCELERATED', name: 'Accelerated 40 °C / 75 % RH', temp_c: 40, rh_pct: 75, timepoints_months: '0,3,6' }] },
    { zone: 'IVa', label: 'Zone IVa: hot and humid', conditions: [
      { kind: 'LONG_TERM', name: 'Long-term 30 °C / 65 % RH', temp_c: 30, rh_pct: 65, timepoints_months: '0,3,6,9,12,18,24,36' },
      { kind: 'ACCELERATED', name: 'Accelerated 40 °C / 75 % RH', temp_c: 40, rh_pct: 75, timepoints_months: '0,3,6' }] },
    { zone: 'II', label: 'Zone II: subtropical (EU, US, Japan)', conditions: [
      { kind: 'LONG_TERM', name: 'Long-term 25 °C / 60 % RH', temp_c: 25, rh_pct: 60, timepoints_months: '0,3,6,9,12,18,24,36' },
      { kind: 'INTERMEDIATE', name: 'Intermediate 30 °C / 65 % RH', temp_c: 30, rh_pct: 65, timepoints_months: '0,6,9,12' },
      { kind: 'ACCELERATED', name: 'Accelerated 40 °C / 75 % RH', temp_c: 40, rh_pct: 75, timepoints_months: '0,3,6' }] },
  ],
  cold: [
    { kind: 'REFRIGERATED', name: 'Refrigerator 5 °C ± 3 °C', temp_c: 5, rh_pct: null, timepoints_months: '0,3,6,9,12,18,24' },
    { kind: 'ACCELERATED', name: 'Accelerated (refrigerated product) 25 °C / 60 % RH', temp_c: 25, rh_pct: 60, timepoints_months: '0,3,6' },
    { kind: 'FREEZER', name: 'Freezer −20 °C ± 5 °C', temp_c: -20, rh_pct: null, timepoints_months: '0,3,6,9,12,18,24' },
  ],
  tolerance: 'Temperature ± 2 °C, relative humidity ± 5 % RH. A longer or wider departure is an excursion.',
});

const serializeStudy = (s: Prisma.StabilityStudyGetPayload<{ include: { conditions: true; pulls: true; excursions: true } }>) => ({
  id: s.id, code: s.code, product_id: s.productId, product_name: s.productName, batch_no: s.batchNo, title: s.title,
  spec_version_id: s.specVersionId, packaging: s.packaging, status: s.status, start_date: s.startDate,
  timepoints_months: s.timepointsMonths, created_at: s.createdAt, updated_at: s.updatedAt,
  protocol_no: s.protocolNo, study_type: s.studyType, climatic_zone: s.climaticZone, pull_window_days: s.pullWindowDays,
  proposed_shelf_life_months: s.proposedShelfLifeMonths, protocol_approved_by: s.protocolApprovedByName, protocol_approved_at: s.protocolApprovedAt,
  created_by_id: s.createdById,
  excursions: [...s.excursions].sort((a, b) => +b.startedAt - +a.startedAt).map(serializeExcursion),
  conditions: s.conditions.map((c) => ({ id: c.id, name: c.name, temp_zone: c.tempZone, storage_location_id: c.storageLocationId, orientation: c.orientation, temp_c: c.tempC, rh_pct: c.rhPct, kind: c.kind })),
  pulls: [...s.pulls].sort((a, b) => +a.scheduledDate - +b.scheduledDate).map((p) => ({
    id: p.id, condition_id: p.conditionId, condition_name: p.conditionName, timepoint_label: p.timepointLabel,
    timepoint_months: p.timepointMonths, scheduled_date: p.scheduledDate, status: p.status, sample_id: p.sampleId,
    pulled_at: p.pulledAt, tested_at: p.testedAt, pulled_by: p.pulledByName, late_reason: p.lateReason,
    window_from: new Date(+p.scheduledDate - s.pullWindowDays * DAY), window_to: new Date(+p.scheduledDate + s.pullWindowDays * DAY),
  })),
});

const fullStudy = async (id: string) => {
  const s = await prisma.stabilityStudy.findFirst({ where: { id, isDeleted: false }, include: { conditions: true, pulls: true, excursions: true } });
  if (!s) throw NotFound('Stability study not found');
  return s;
};

export const getStudy = async (id: string) => serializeStudy(await fullStudy(id));

export const listStudies = async (q: ListStudyQuery) => {
  const where: Prisma.StabilityStudyWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.search) where.OR = [{ code: { contains: q.search, mode: 'insensitive' } }, { title: { contains: q.search, mode: 'insensitive' } }, { productName: { contains: q.search, mode: 'insensitive' } }];
  const rows = await prisma.stabilityStudy.findMany({ where, orderBy: { createdAt: 'desc' }, include: { _count: { select: { pulls: true } } } });
  return { data: rows.map((s) => ({ id: s.id, code: s.code, title: s.title, product_name: s.productName, batch_no: s.batchNo, status: s.status, start_date: s.startDate, timepoints_months: s.timepointsMonths, pull_count: s._count.pulls, created_at: s.createdAt })) };
};

export const createStudy = async (input: StudyUpsertInput, userId?: string) => {
  const code = await nextCode();
  const s = await prisma.stabilityStudy.create({
    data: {
      code, productId: input.product_id ?? null, productName: input.product_name, batchNo: input.batch_no ?? null,
      title: input.title, specVersionId: input.spec_version_id ?? null, packaging: input.packaging ?? null,
      timepointsMonths: input.timepoints_months ?? '0,3,6,9,12,18,24', createdById: userId ?? null,
      protocolNo: input.protocol_no ?? null, studyType: input.study_type ?? null, climaticZone: input.climatic_zone ?? null,
      pullWindowDays: input.pull_window_days ?? 7, proposedShelfLifeMonths: input.proposed_shelf_life_months ?? null,
      conditions: { create: (input.conditions ?? []).map((c) => ({ name: c.name, tempZone: c.temp_zone ?? null, storageLocationId: c.storage_location_id ?? null, orientation: c.orientation ?? null, tempC: c.temp_c ?? null, rhPct: c.rh_pct ?? null, kind: c.kind ?? null })) },
    },
  });
  await writeTrail({ entityType: 'StabilityStudy', entityId: s.id, action: 'CREATE', newValue: code }, userId);
  return getStudy(s.id);
};

export const updateStudy = async (id: string, input: StudyUpsertInput, userId?: string) => {
  const s = await fullStudy(id);
  if (s.status !== 'DRAFT') throw BadRequest('Only draft studies can be edited');
  await prisma.stabilityStudy.update({ where: { id }, data: { productName: input.product_name ?? s.productName, productId: input.product_id ?? s.productId, batchNo: input.batch_no ?? s.batchNo, title: input.title ?? s.title, specVersionId: input.spec_version_id ?? s.specVersionId, packaging: input.packaging ?? s.packaging, timepointsMonths: input.timepoints_months ?? s.timepointsMonths,
    protocolNo: input.protocol_no ?? s.protocolNo, studyType: input.study_type ?? s.studyType, climaticZone: input.climatic_zone ?? s.climaticZone,
    pullWindowDays: input.pull_window_days ?? s.pullWindowDays, proposedShelfLifeMonths: input.proposed_shelf_life_months ?? s.proposedShelfLifeMonths,
    // an edited protocol must be approved again
    protocolApprovedAt: null, protocolApprovedById: null, protocolApprovedByName: null } });
  if (input.conditions) {
    await prisma.stabilityCondition.deleteMany({ where: { studyId: id } });
    await prisma.stabilityCondition.createMany({ data: input.conditions.map((c) => ({ studyId: id, name: c.name, tempZone: c.temp_zone ?? null, storageLocationId: c.storage_location_id ?? null, orientation: c.orientation ?? null, tempC: c.temp_c ?? null, rhPct: c.rh_pct ?? null, kind: c.kind ?? null })) });
  }
  await writeTrail({ entityType: 'StabilityStudy', entityId: id, action: 'UPDATE' }, userId);
  return getStudy(id);
};

export const addCondition = async (id: string, input: ConditionInput, userId?: string) => {
  const s = await fullStudy(id);
  await prisma.stabilityCondition.create({ data: { studyId: s.id, name: input.name, tempZone: input.temp_zone ?? null, storageLocationId: input.storage_location_id ?? null, orientation: input.orientation ?? null, tempC: input.temp_c ?? null, rhPct: input.rh_pct ?? null, kind: input.kind ?? null } });
  // the protocol changed: it must be approved again
  if (s.status === 'DRAFT' && s.protocolApprovedAt) await prisma.stabilityStudy.update({ where: { id }, data: { protocolApprovedAt: null, protocolApprovedById: null, protocolApprovedByName: null } });
  await writeTrail({ entityType: 'StabilityStudy', entityId: id, action: 'UPDATE', field: 'condition', newValue: input.name }, userId);
  return getStudy(id);
};

/** Approve the protocol (second person, e-signature). A study cannot start without it. */
export const approveProtocol = async (id: string, input: z.infer<typeof SignSchema>, userId?: string) => {
  const s = await fullStudy(id);
  if (s.status !== 'DRAFT') throw refuse('STUDY_NOT_DRAFT', 'Only the protocol of a draft study can be approved.');
  if (s.protocolApprovedAt) throw refuse('PROTOCOL_ALREADY_APPROVED', 'This protocol is already approved.');
  if (!s.conditions.length) throw refuse('NO_CONDITIONS', 'Add at least one storage condition first.');
  if (!s.timepointsMonths.split(',').some((x) => !Number.isNaN(parseInt(x.trim(), 10)))) throw refuse('NO_TIMEPOINTS', 'The protocol has no time points.');
  assertOtherPerson(userId, [s.createdById], 'APPROVER_IS_AUTHOR', 'A protocol must be approved by a person other than the one who wrote it.');
  const signer = await verifySigner(input, userId);
  await prisma.stabilityStudy.update({ where: { id }, data: { protocolApprovedById: signer.userId, protocolApprovedByName: signer.userName, protocolApprovedAt: new Date() } });
  await commitSignature({ entityType: 'StabilityStudy', entityId: id, meaning: 'Protocol approved', reason: input.reason ?? '' }, signer);
  return getStudy(id);
};

/** Activate → generate the full pull schedule (each condition × each timepoint). */
export const activateStudy = async (id: string, startDateIso: string | undefined, userId?: string) => {
  const s = await fullStudy(id);
  if (s.status !== 'DRAFT') throw BadRequest('Study is not in draft');
  if (!s.conditions.length) throw BadRequest('Add at least one storage condition first');
  if (!s.protocolApprovedAt) throw refuse('PROTOCOL_NOT_APPROVED', 'The protocol must be approved before the study starts.');
  const start = startDateIso ? new Date(startDateIso) : new Date();
  const months = s.timepointsMonths.split(',').map((x) => parseInt(x.trim(), 10)).filter((x) => !isNaN(x));
  if (!months.length) throw BadRequest('No valid timepoints');

  const pulls: Prisma.StabilityPullCreateManyInput[] = [];
  // Accelerated storage runs for 6 months and intermediate for 12 (ICH Q1A); only long-term runs the full schedule.
  const lastMonth = (kind: string | null) => (kind === 'ACCELERATED' ? 6 : kind === 'INTERMEDIATE' ? 12 : Infinity);
  for (const c of s.conditions) {
    for (const mo of months.filter((m) => m <= lastMonth(c.kind))) {
      const d = new Date(start);
      d.setMonth(d.getMonth() + mo);
      pulls.push({ studyId: id, conditionId: c.id, conditionName: c.name, timepointLabel: `${mo}M`, timepointMonths: mo, scheduledDate: d, status: 'SCHEDULED' });
    }
  }
  await prisma.$transaction([
    prisma.stabilityPull.deleteMany({ where: { studyId: id } }),
    prisma.stabilityPull.createMany({ data: pulls }),
    prisma.stabilityStudy.update({ where: { id }, data: { status: 'ACTIVE', startDate: start } }),
  ]);
  await writeTrail({ entityType: 'StabilityStudy', entityId: id, action: 'TRANSITION', field: 'status', oldValue: 'DRAFT', newValue: 'ACTIVE', reason: `Generated ${pulls.length} pulls` }, userId);
  return getStudy(id);
};

/** Pull a timepoint → register a stability Sample and link it. Outside the pull window a reason is required. */
export const pullTimepoint = async (pullId: string, input: { late_reason?: string | null } = {}, userId?: string) => {
  const pull = await prisma.stabilityPull.findUnique({ where: { id: pullId } });
  if (!pull) throw NotFound('Pull not found');
  if (pull.status === 'PULLED' || pull.status === 'TESTED') throw BadRequest('Already pulled');
  const study = await prisma.stabilityStudy.findUnique({ where: { id: pull.studyId } });
  if (study?.status !== 'ACTIVE') throw refuse('STUDY_NOT_ACTIVE', 'Samples can be pulled only from an active study.');
  const window = (study.pullWindowDays ?? 7) * DAY;
  const offset = Date.now() - pull.scheduledDate.getTime();
  const reason = (input.late_reason ?? '').trim();
  if (Math.abs(offset) > window && reason.length < SIGN_REASON_MIN) {
    throw refuse('PULL_OUTSIDE_WINDOW', `This pull is ${Math.round(Math.abs(offset) / DAY)} days ${offset < 0 ? 'before' : 'after'} its date, outside the ±${study.pullWindowDays}-day window. Give a reason of at least ${SIGN_REASON_MIN} characters.`);
  }
  const sample = await registerSample({
    product_name: study.productName, product_id: study.productId ?? undefined, batch_no: study.batchNo ?? null, sample_type: 'Stability',
    specification_id: null, remarks: `${study.code} · ${pull.conditionName} · ${pull.timepointLabel}`,
  } as never, userId);
  await prisma.stabilityPull.update({ where: { id: pullId }, data: { status: 'PULLED', sampleId: sample.id, pulledAt: new Date(), pulledByName: await actorName(userId), lateReason: Math.abs(offset) > window ? reason : null } });
  await writeTrail({ entityType: 'StabilityStudy', entityId: pull.studyId, action: 'UPDATE', field: 'pull', newValue: `${pull.timepointLabel} pulled → ${sample.sample_number}`, reason: Math.abs(offset) > window ? reason : undefined }, userId);
  return { pull_id: pullId, sample_id: sample.id, sample_number: sample.sample_number };
};

// ── excursions ───────────────────────────────────────────────────────────────
export const reportExcursion = async (studyId: string, input: ExcursionInput, userId?: string) => {
  const s = await fullStudy(studyId);
  const cond = input.condition_id ? s.conditions.find((c) => c.id === input.condition_id) : null;
  if (input.condition_id && !cond) throw refuse('CONDITION_NOT_FOUND', 'That storage condition is not part of this study.');
  const startedAt = new Date(input.started_at); const endedAt = input.ended_at ? new Date(input.ended_at) : null;
  if (Number.isNaN(startedAt.getTime()) || (endedAt && Number.isNaN(endedAt.getTime()))) throw refuse('DATE_INVALID', 'The date is not valid.');
  if (startedAt.getTime() > Date.now() + 5 * 60_000) throw refuse('DATE_IN_FUTURE', 'An excursion cannot start in the future.');
  if (endedAt && endedAt < startedAt) throw refuse('END_BEFORE_START', 'The excursion ends before it starts.');
  if (input.min_temp_c == null && input.max_temp_c == null && input.max_rh_pct == null) throw refuse('READING_REQUIRED', 'Record at least one reading: lowest or highest temperature, or highest humidity.');
  const code = await nextNumber('EXC', { perYear: true });
  const e = await prisma.stabilityExcursion.create({ data: { code, studyId, conditionId: cond?.id ?? null, conditionName: cond?.name ?? null, startedAt, endedAt, minTempC: input.min_temp_c ?? null, maxTempC: input.max_temp_c ?? null, maxRhPct: input.max_rh_pct ?? null, description: input.description, reportedById: userId ?? null, reportedByName: await actorName(userId) } });
  await writeTrail({ entityType: 'StabilityStudy', entityId: studyId, action: 'UPDATE', field: 'excursion', newValue: `${code} reported` }, userId);
  return serializeExcursion(e);
};

/** Close an excursion with its impact assessment (e-signed). */
export const closeExcursion = async (excursionId: string, input: z.infer<typeof CloseExcursionSchema>, userId?: string) => {
  const e = await prisma.stabilityExcursion.findUnique({ where: { id: excursionId } });
  if (!e) throw NotFound('Excursion not found');
  if (e.status !== 'OPEN') throw refuse('EXCURSION_NOT_OPEN', 'This excursion is already closed.');
  const endedAt = input.ended_at ? new Date(input.ended_at) : e.endedAt;
  if (!endedAt) throw refuse('END_REQUIRED', 'Record when the excursion ended before closing it.');
  if (endedAt < e.startedAt) throw refuse('END_BEFORE_START', 'The excursion ends before it starts.');
  const signer = await verifySigner(input, userId);
  const u = await prisma.stabilityExcursion.update({ where: { id: excursionId }, data: { status: 'CLOSED', impact: input.impact, endedAt, deviationRef: (input.deviation_ref ?? '').trim() || null, closedById: signer.userId, closedByName: signer.userName, closedAt: new Date() } });
  await commitSignature({ entityType: 'StabilityExcursion', entityId: excursionId, meaning: 'Excursion closed', reason: input.reason ?? '' }, signer);
  return serializeExcursion(u);
};

// ── report ───────────────────────────────────────────────────────────────────
/**
 * Stability report: for each storage condition and attribute, the result at
 * every time point, the fitted line and the shelf life the data supports
 * (ICH Q1E). Only reviewed results count.
 */
export const studyReport = async (id: string) => {
  const s = await fullStudy(id);
  const pulls = s.pulls.filter((p) => p.sampleId);
  const tests = await prisma.sampleTest.findMany({
    where: { sampleId: { in: pulls.map((p) => p.sampleId as string) }, status: { not: 'CANCELLED' } },
    include: { results: true },
  });
  const bySample = new Map<string, typeof tests>();
  for (const t of tests) bySample.set(t.sampleId, [...(bySample.get(t.sampleId) ?? []), t]);

  const conditions = s.conditions.map((c) => {
    const mine = pulls.filter((p) => p.conditionId === c.id).sort((a, b) => a.timepointMonths - b.timepointMonths);
    const attrs = new Map<string, { test: string; analyte: string; unit: string | null; lower: number | null; upper: number | null; decimals: number | null; points: { months: number; value: number | null; text: string | null; evaluation: string; reviewed: boolean }[] }>();
    for (const p of mine) {
      for (const t of bySample.get(p.sampleId as string) ?? []) {
        for (const r of t.results) {
          if (r.numericValue == null && !r.textValue) continue;
          const key = `${t.testName}|${r.analyteName}`;
          const a = attrs.get(key) ?? { test: t.testName, analyte: r.analyteName, unit: r.unit, lower: r.minValue, upper: r.maxValue, decimals: r.decimals, points: [] };
          a.points.push({ months: p.timepointMonths, value: r.numericValue, text: r.textValue, evaluation: r.evaluation, reviewed: t.reviewStatus === 'APPROVED' });
          attrs.set(key, a);
        }
      }
    }
    const attributes = [...attrs.values()].map((a) => {
      const pts = a.points.filter((p) => p.reviewed && p.value != null).map((p) => ({ x: p.months, y: p.value as number }));
      const fit = regress(pts);
      const covered = pts.length ? Math.max(...pts.map((p) => p.x)) : 0;
      const life = fit ? shelfLife(fit, { lower: a.lower, upper: a.upper }, covered) : null;
      return {
        ...a,
        regression: fit ? { n: fit.n, slope: roundHalfUp(fit.slope, 5), intercept: roundHalfUp(fit.intercept, 4), r2: fit.r2 == null ? null : roundHalfUp(fit.r2, 4), residual_sd: roundHalfUp(fit.s, 4),
          line: [0, covered, Math.max(covered, s.proposedShelfLifeMonths ?? covered)].filter((x, i, arr) => arr.indexOf(x) === i).map((x) => ({ months: x, fit: roundHalfUp(fit.predict(x), 4), lower95: roundHalfUp(fit.lower(x), 4), upper95: roundHalfUp(fit.upper(x), 4) })) } : null,
        shelf_life: life,
        any_oos: a.points.some((p) => p.evaluation === 'OOS'),
      };
    });
    const supported = attributes.map((a) => a.shelf_life?.supported_months).filter((x): x is number => x != null);
    return {
      id: c.id, name: c.name, kind: c.kind, temp_c: c.tempC, rh_pct: c.rhPct,
      timepoints: mine.map((p) => ({ months: p.timepointMonths, label: p.timepointLabel, status: p.status, pulled_at: p.pulledAt, sample_id: p.sampleId })),
      attributes,
      supported_shelf_life_months: supported.length ? Math.min(...supported) : null,
    };
  });
  const longTerm = conditions.filter((c) => c.kind === 'LONG_TERM' || /long/i.test(c.name));
  const basis = (longTerm.length ? longTerm : conditions).map((c) => c.supported_shelf_life_months).filter((x): x is number => x != null);
  return {
    study: { id: s.id, code: s.code, title: s.title, product_name: s.productName, batch_no: s.batchNo, packaging: s.packaging, status: s.status, start_date: s.startDate, protocol_no: s.protocolNo, study_type: s.studyType, climatic_zone: s.climaticZone, proposed_shelf_life_months: s.proposedShelfLifeMonths, protocol_approved_by: s.protocolApprovedByName, protocol_approved_at: s.protocolApprovedAt },
    conditions,
    excursions: s.excursions.map(serializeExcursion),
    open_excursions: s.excursions.filter((e) => e.status === 'OPEN').length,
    supported_shelf_life_months: basis.length ? Math.min(...basis) : null,
    method: 'Linear regression of reviewed results against time for each attribute. The supported shelf life is where the one-sided 95 % confidence limit of the mean meets the specification limit, capped at twice the period covered and at 12 months beyond it (ICH Q1E). It is the shortest of the attributes at the long-term condition. One batch is evaluated; pooling of batches is not done here.',
  };
};

export const completeStudy = async (id: string, userId?: string) => {
  const st = await fullStudy(id);
  if (st.status !== 'ACTIVE') throw refuse('STUDY_NOT_ACTIVE', 'Only an active study can be completed.');
  const open = st.excursions.filter((e) => e.status === 'OPEN').length;
  if (open) throw refuse('EXCURSION_OPEN', `${open} excursion${open === 1 ? ' is' : 's are'} still open. Close ${open === 1 ? 'it' : 'them'} with an impact assessment first.`);
  await prisma.stabilityStudy.update({ where: { id }, data: { status: 'COMPLETED' } });
  await writeTrail({ entityType: 'StabilityStudy', entityId: id, action: 'TRANSITION', field: 'status', newValue: 'COMPLETED' }, userId);
  return getStudy(id);
};

/** Cron sweep — flag SCHEDULED pulls whose date has arrived as DUE. */
export const flagDuePulls = async () => {
  const res = await prisma.stabilityPull.updateMany({ where: { status: 'SCHEDULED', scheduledDate: { lte: new Date() } }, data: { status: 'DUE' } });
  return res.count;
};
