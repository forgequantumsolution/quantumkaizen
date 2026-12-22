/**
 * LIMS 3.0 — microbiology monitoring for sterile and non-sterile manufacture:
 *   • environmental monitoring of classified rooms (viable and non-viable),
 *   • water system monitoring (purified water, water for injection),
 *   • aseptic process simulation (media fill).
 *
 * A result is compared with the limit built in here, never with one typed by
 * the person recording it, and the limit in force is stored with the result.
 * An action-level result is an open excursion until a deviation is linked and
 * the excursion is closed with a signature.
 *
 * Built-in limits follow EU GMP Annex 1 (2022) Tables 5 and 6 for rooms and
 * Ph. Eur. / USP for water. Alert levels are set at a fraction of the action
 * level; a site that has set its own from trend data should review them.
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { actorName, commitSignature, nextNumber, refuse, SIGN_REASON_MIN, verifySigner } from '../../lib/lims-kit';

const DAY = 86_400_000;

// ── limits ──────────────────────────────────────────────────────────────────
export const GRADES = ['A', 'B', 'C', 'D'] as const;
export type Grade = (typeof GRADES)[number];
export const EM_METHODS = {
  settle_plate: { label: 'Settle plate (90 mm, 4 h)', unit: 'cfu/4 h', viable: true },
  active_air: { label: 'Active air sample', unit: 'cfu/m³', viable: true },
  contact_plate: { label: 'Contact plate (55 mm)', unit: 'cfu/plate', viable: true },
  glove_print: { label: 'Glove print (5 fingers)', unit: 'cfu/glove', viable: true },
  nvp_0_5: { label: 'Particles ≥ 0.5 µm', unit: 'particles/m³', viable: false },
  nvp_5_0: { label: 'Particles ≥ 5.0 µm', unit: 'particles/m³', viable: false },
} as const;
export type EmMethod = keyof typeof EM_METHODS;
export const WATER_PARAMS = {
  toc: { label: 'Total organic carbon', unit: 'ppb' },
  conductivity: { label: 'Conductivity (25 °C)', unit: 'µS/cm' },
  endotoxin: { label: 'Bacterial endotoxins', unit: 'EU/mL' },
  tamc: { label: 'Total aerobic microbial count', unit: 'cfu/100 mL' },
  nitrate: { label: 'Nitrates', unit: 'ppm' },
  ph: { label: 'pH', unit: '' },
} as const;
export type WaterParam = keyof typeof WATER_PARAMS;
export const WATER_SYSTEMS = ['PW', 'WFI'] as const;
export type WaterSystem = (typeof WATER_SYSTEMS)[number];
export const SESSIONS = ['AT_REST', 'IN_OPERATION'] as const;
export type Session = (typeof SESSIONS)[number];
export const FREQUENCY_DAYS: Record<string, number> = { EVERY_SESSION: 1, DAILY: 1, WEEKLY: 7, MONTHLY: 31 };

const VIABLE_ACTION: Record<Grade, Partial<Record<EmMethod, number>>> = {
  A: { active_air: 1, settle_plate: 1, contact_plate: 1, glove_print: 1 },
  B: { active_air: 10, settle_plate: 5, contact_plate: 5, glove_print: 5 },
  C: { active_air: 100, settle_plate: 50, contact_plate: 25 },
  D: { active_air: 200, settle_plate: 100, contact_plate: 50 },
};
// [≥0.5 µm, ≥5.0 µm] particles per m³; null = not defined for the grade
const PARTICLES: Record<Session, Record<Grade, [number, number] | null>> = {
  AT_REST: { A: [3520, 29], B: [3520, 29], C: [352000, 2930], D: [3520000, 29300] },
  IN_OPERATION: { A: [3520, 29], B: [352000, 2930], C: [3520000, 29300], D: null },
};

export interface Limits { alert?: number; action?: number; min?: number }

/** Room limits. A count AT the action level is an excursion (Grade A: any growth). */
export const emLimits = (grade: Grade, method: EmMethod, session: Session): Limits => {
  if (method === 'nvp_0_5' || method === 'nvp_5_0') {
    const l = PARTICLES[session][grade];
    if (!l) return {};
    const action = method === 'nvp_0_5' ? l[0] : l[1];
    return { alert: Math.round(action * 0.7), action };
  }
  const action = VIABLE_ACTION[grade][method];
  if (action == null) return {};
  return grade === 'A' ? { action: 1 } : { alert: Math.max(1, Math.round(action / 2)), action };
};
export const emStatus = (value: number, l: Limits) =>
  l.action != null && value >= l.action ? 'ACTION' : l.alert != null && value >= l.alert ? 'ALERT' : 'WITHIN';

/** Water limits. A value ABOVE the limit is an excursion; pH of purified water must stay within 5.0–7.0. */
export const waterLimits = (system: WaterSystem, p: WaterParam): Limits => {
  const wfi: Partial<Record<WaterParam, number>> = { toc: 500, conductivity: 1.3, endotoxin: 0.25, tamc: 10 };
  const pw: Partial<Record<WaterParam, number>> = { toc: 500, conductivity: 5.1, tamc: 10000, nitrate: 0.2 };
  if (p === 'ph') return system === 'PW' ? { min: 5, action: 7 } : {};
  const a = (system === 'PW' ? pw : wfi)[p];
  return a == null ? {} : { alert: Number((a * 0.7).toFixed(3)), action: a };
};
export const waterStatus = (value: number, l: Limits) =>
  (l.min != null && value < l.min) || (l.action != null && value > l.action) ? 'ACTION' : l.alert != null && value > l.alert ? 'ALERT' : 'WITHIN';

/** Everything the screens need to build their forms and show the limits. */
export const catalog = () => ({
  grades: GRADES, sessions: SESSIONS, water_systems: WATER_SYSTEMS, frequencies: Object.keys(FREQUENCY_DAYS),
  em_methods: Object.entries(EM_METHODS).map(([key, m]) => ({ key, ...m })),
  water_params: Object.entries(WATER_PARAMS).map(([key, m]) => ({ key, ...m })),
  em_limits: GRADES.flatMap((grade) => SESSIONS.flatMap((session) => (Object.keys(EM_METHODS) as EmMethod[]).map((method) => ({ grade, session, method, ...emLimits(grade, method, session) })))).filter((x) => x.action != null),
  water_limits: WATER_SYSTEMS.flatMap((system) => (Object.keys(WATER_PARAMS) as WaterParam[]).map((parameter) => ({ system, parameter, ...waterLimits(system, parameter) }))).filter((x) => x.action != null || x.min != null),
  media_fill: { min_units: MF_MIN_UNITS, incubation_days: MF_INCUBATION_DAYS, requalification_days: MF_REQUAL_DAYS },
  basis: 'Rooms: EU GMP Annex 1 (2022), Tables 5 and 6. Water: Ph. Eur. / USP. Alert levels are a fraction of the action level and should be reviewed against the site\'s own trend data.',
});

// ── schemas ─────────────────────────────────────────────────────────────────
const Signature = { credential: z.string().optional().nullable(), reason: z.string().optional().nullable() };
const emKeys = Object.keys(EM_METHODS) as [EmMethod, ...EmMethod[]];
const waterKeys = Object.keys(WATER_PARAMS) as [WaterParam, ...WaterParam[]];

export const PointSchema = z.object({
  code: z.string().trim().min(2).max(40),
  kind: z.enum(['EM', 'WATER']),
  room: z.string().trim().max(120).optional().nullable(),
  location: z.string().trim().min(2).max(200),
  grade: z.enum(GRADES).optional().nullable(),
  water_system: z.enum(WATER_SYSTEMS).optional().nullable(),
  parameters: z.array(z.string()).min(1),
  frequency: z.enum(['EVERY_SESSION', 'DAILY', 'WEEKLY', 'MONTHLY']).default('WEEKLY'),
});
export const PointUpdateSchema = z.object({
  room: z.string().trim().max(120).optional().nullable(),
  location: z.string().trim().min(2).max(200).optional(),
  parameters: z.array(z.string()).min(1).optional(),
  frequency: z.enum(['EVERY_SESSION', 'DAILY', 'WEEKLY', 'MONTHLY']).optional(),
  is_active: z.boolean().optional(),
});
export const ListPointsSchema = z.object({ kind: z.enum(['EM', 'WATER']).optional(), active: z.enum(['true', 'false']).optional() });
export const ResultSchema = z.object({
  point_id: z.string().min(1),
  parameter: z.string().min(1),
  session: z.enum(SESSIONS).optional().nullable(),
  value: z.number().min(0),
  organism: z.string().trim().max(200).optional().nullable(),
  batch_id: z.string().optional().nullable(),
  sampled_at: z.string().optional().nullable(),
  late_reason: z.string().trim().optional().nullable(),
  ...Signature,
});
export const ListResultsSchema = z.object({
  kind: z.enum(['EM', 'WATER']).optional(), point_id: z.string().optional(), parameter: z.string().optional(),
  status: z.enum(['WITHIN', 'ALERT', 'ACTION']).optional(), excursion: z.enum(['OPEN', 'CLOSED']).optional(),
  from: z.string().optional(), to: z.string().optional(), limit: z.coerce.number().int().min(1).max(1000).optional(),
});
export const CloseExcursionSchema = z.object({ deviation_ref: z.string().trim().min(3).max(60), note: z.string().trim().min(10).max(2000), ...Signature });
export const MediaFillSchema = z.object({
  line: z.string().trim().min(1).max(80),
  medium: z.string().trim().min(2).max(120),
  container: z.string().trim().min(2).max(120),
  shift: z.string().trim().max(40).optional().nullable(),
  operators: z.array(z.string().trim().min(1)).min(1, 'List the operators qualified by this run'),
  started_on: z.string().optional().nullable(),
  late_reason: z.string().trim().optional().nullable(),
  units_filled: z.number().int().min(1),
  units_rejected: z.number().int().min(0),
  units_incubated: z.number().int().min(1),
  incubation: z.string().trim().max(200).optional().nullable(),
  worst_case: z.string().trim().max(500).optional().nullable(),
  interventions: z.array(z.string().trim().min(1)).optional(),
  justification: z.string().trim().max(500).optional().nullable(),
});
export const ReadMediaFillSchema = z.object({ contaminated: z.number().int().min(0), deviation_ref: z.string().trim().max(60).optional().nullable(), ...Signature });

// ── helpers ─────────────────────────────────────────────────────────────────
/** A sample date may not be in the future; one more than a day old is a late entry and needs a reason. */
const sampleDate = (iso: string | null | undefined, lateReason: string | null | undefined, what = 'The sample date') => {
  const at = iso ? new Date(iso) : new Date();
  if (Number.isNaN(at.getTime())) throw refuse('DATE_INVALID', `${what} is not a valid date.`);
  if (at.getTime() > Date.now() + 5 * 60_000) throw refuse('DATE_IN_FUTURE', `${what} cannot be in the future.`);
  const late = Date.now() - at.getTime() > DAY;
  if (late && (lateReason ?? '').trim().length < SIGN_REASON_MIN) throw refuse('LATE_REASON_REQUIRED', `${what} is more than a day ago. Give the reason for the late entry (at least ${SIGN_REASON_MIN} characters).`);
  return { at, lateReason: late ? (lateReason ?? '').trim() : null };
};

type PointRow = Prisma.MonitoringPointGetPayload<{ include: { results: { take: 1; orderBy: { sampledAt: 'desc' } } } }>;
const serializePoint = (p: PointRow) => {
  const last = p.results[0]?.sampledAt ?? null;
  const dueAt = last ? new Date(last.getTime() + (FREQUENCY_DAYS[p.frequency] ?? 7) * DAY) : null;
  return {
    id: p.id, code: p.code, kind: p.kind, room: p.room, location: p.location, grade: p.grade, water_system: p.waterSystem,
    parameters: p.parameters, frequency: p.frequency, is_active: p.isActive, last_sampled_at: last, next_due_at: dueAt,
    overdue: p.isActive && (!dueAt || dueAt.getTime() < Date.now()), created_at: p.createdAt,
  };
};
type ResultRow = Prisma.MonitoringResultGetPayload<{ include: { point: true } }>;
const serializeResult = (r: ResultRow) => ({
  id: r.id, code: r.code, kind: r.kind, point_id: r.pointId, point_code: r.point.code, point_location: r.point.location, room: r.point.room,
  grade: r.point.grade, water_system: r.point.waterSystem, parameter: r.parameter,
  parameter_label: r.kind === 'EM' ? EM_METHODS[r.parameter as EmMethod]?.label ?? r.parameter : WATER_PARAMS[r.parameter as WaterParam]?.label ?? r.parameter,
  session: r.session, value: r.value, unit: r.unit, alert_limit: r.alertLimit, action_limit: r.actionLimit, min_limit: r.minLimit, status: r.status,
  organism: r.organism, batch_id: r.batchId, sampled_at: r.sampledAt, late_reason: r.lateReason, recorded_by: r.recordedByName,
  excursion_status: r.excursionStatus, deviation_ref: r.deviationRef, excursion_note: r.excursionNote, closed_by: r.closedByName, closed_at: r.closedAt, created_at: r.createdAt,
});

// ── points ──────────────────────────────────────────────────────────────────
const checkPointShape = (kind: string, grade: string | null | undefined, system: string | null | undefined, parameters: string[]) => {
  if (kind === 'EM') {
    if (!grade) throw refuse('GRADE_REQUIRED', 'Select the cleanroom grade of the point.');
    const bad = parameters.filter((m) => !(m in EM_METHODS) || emLimitsAny(grade as Grade, m as EmMethod) === false);
    if (bad.length) throw refuse('METHOD_NOT_APPLICABLE', `Not defined for Grade ${grade}: ${bad.join(', ')}.`);
  } else {
    if (!system) throw refuse('WATER_SYSTEM_REQUIRED', 'Select the water system of the point.');
    const bad = parameters.filter((p) => !(p in WATER_PARAMS) || (waterLimits(system as WaterSystem, p as WaterParam).action == null));
    if (bad.length) throw refuse('PARAMETER_NOT_APPLICABLE', `Not monitored for ${system}: ${bad.join(', ')}.`);
  }
};
const emLimitsAny = (grade: Grade, m: EmMethod) => SESSIONS.some((s) => emLimits(grade, m, s).action != null);

const pointInclude = { results: { take: 1, orderBy: { sampledAt: 'desc' as const } } };

export const listPoints = async (q: z.infer<typeof ListPointsSchema>) => {
  const rows = await prisma.monitoringPoint.findMany({ where: { kind: q.kind, isActive: q.active ? q.active === 'true' : undefined }, include: pointInclude, orderBy: [{ kind: 'asc' }, { code: 'asc' }] });
  return { data: rows.map(serializePoint) };
};

export const createPoint = async (input: z.infer<typeof PointSchema>, userId?: string) => {
  const parameters = [...new Set(input.parameters)];
  checkPointShape(input.kind, input.grade, input.water_system, parameters);
  if (await prisma.monitoringPoint.findUnique({ where: { code: input.code } })) throw refuse('POINT_EXISTS', `Point ${input.code} already exists.`, 409);
  const p = await prisma.monitoringPoint.create({
    data: { code: input.code, kind: input.kind, room: input.room ?? null, location: input.location, grade: input.kind === 'EM' ? input.grade : null, waterSystem: input.kind === 'WATER' ? input.water_system : null, parameters, frequency: input.frequency, createdById: userId ?? null },
    include: pointInclude,
  });
  return serializePoint(p);
};

export const updatePoint = async (id: string, input: z.infer<typeof PointUpdateSchema>) => {
  const p = await prisma.monitoringPoint.findUnique({ where: { id } });
  if (!p) throw NotFound('Monitoring point not found');
  const parameters = input.parameters ? [...new Set(input.parameters)] : undefined;
  if (parameters) checkPointShape(p.kind, p.grade, p.waterSystem, parameters);
  const u = await prisma.monitoringPoint.update({ where: { id }, data: { room: input.room === undefined ? undefined : input.room, location: input.location, parameters, frequency: input.frequency, isActive: input.is_active }, include: pointInclude });
  return serializePoint(u);
};

// ── results ─────────────────────────────────────────────────────────────────
export const listResults = async (q: z.infer<typeof ListResultsSchema>) => {
  const where: Prisma.MonitoringResultWhereInput = { kind: q.kind, pointId: q.point_id, parameter: q.parameter, status: q.status, excursionStatus: q.excursion };
  if (q.from || q.to) where.sampledAt = { gte: q.from ? new Date(q.from) : undefined, lte: q.to ? new Date(q.to) : undefined };
  const rows = await prisma.monitoringResult.findMany({ where, include: { point: true }, orderBy: { sampledAt: 'desc' }, take: q.limit ?? 300 });
  return { data: rows.map(serializeResult) };
};

/** Record a result (e-signed). The status comes from the built-in limit for the point. */
export const recordResult = async (input: z.infer<typeof ResultSchema>, userId?: string) => {
  const pt = await prisma.monitoringPoint.findUnique({ where: { id: input.point_id } });
  if (!pt) throw refuse('POINT_NOT_FOUND', 'Select a sampling point.', 404);
  if (!pt.isActive) throw refuse('POINT_INACTIVE', `${pt.code} is not in use.`);
  if (!pt.parameters.includes(input.parameter)) throw refuse('PARAMETER_NOT_DEFINED', `${input.parameter} is not monitored at ${pt.code}.`);
  let limits: Limits; let status: string; let unit: string; let session: Session | null = null;
  if (pt.kind === 'EM') {
    if (!input.session) throw refuse('SESSION_REQUIRED', 'State whether the room was at rest or in operation.');
    session = input.session;
    const method = input.parameter as EmMethod;
    if (!Number.isInteger(input.value)) throw refuse('COUNT_NOT_WHOLE', 'A count must be a whole number.');
    limits = emLimits(pt.grade as Grade, method, session);
    if (limits.action == null) throw refuse('LIMIT_NOT_DEFINED', `${EM_METHODS[method].label} has no limit for Grade ${pt.grade} ${session === 'AT_REST' ? 'at rest' : 'in operation'}.`);
    status = emStatus(input.value, limits);
    unit = EM_METHODS[method].unit;
    if (status !== 'WITHIN' && input.value > 0 && EM_METHODS[method].viable && !(input.organism ?? '').trim()) {
      throw refuse('ORGANISM_REQUIRED', 'This count is at or above the alert level. Identify the organism (genus / species) before saving.');
    }
  } else {
    const param = input.parameter as WaterParam;
    if (param === 'ph' && input.value > 14) throw refuse('VALUE_OUT_OF_RANGE', 'pH cannot be above 14.');
    limits = waterLimits(pt.waterSystem as WaterSystem, param);
    status = waterStatus(input.value, limits);
    unit = WATER_PARAMS[param].unit;
  }
  if (input.batch_id && !(await prisma.batch.findUnique({ where: { id: input.batch_id }, select: { id: true } }))) throw refuse('BATCH_NOT_FOUND', 'The batch does not exist.', 404);
  const when = sampleDate(input.sampled_at, input.late_reason);
  const signer = await verifySigner(input, userId);
  const code = await nextNumber(pt.kind === 'EM' ? 'EM' : 'WTR', { perYear: true, pad: 5 });
  const r = await prisma.monitoringResult.create({
    data: {
      code, pointId: pt.id, kind: pt.kind, parameter: input.parameter, session, value: input.value, unit,
      alertLimit: limits.alert ?? null, actionLimit: limits.action ?? null, minLimit: limits.min ?? null, status,
      organism: (input.organism ?? '').trim() || null, batchId: input.batch_id ?? null, sampledAt: when.at, lateReason: when.lateReason,
      recordedById: signer.userId, recordedByName: signer.userName, excursionStatus: status === 'ACTION' ? 'OPEN' : null,
    },
    include: { point: true },
  });
  await commitSignature({ entityType: 'MonitoringResult', entityId: r.id, meaning: status === 'ACTION' ? 'Result recorded: action level' : 'Result recorded', reason: [input.reason, when.lateReason && `Late entry: ${when.lateReason}`].filter(Boolean).join('. ') }, signer);
  return serializeResult(r);
};

/** Close an action-level excursion: the deviation raised for it and the outcome, e-signed. */
export const closeExcursion = async (id: string, input: z.infer<typeof CloseExcursionSchema>, userId?: string) => {
  const r = await prisma.monitoringResult.findUnique({ where: { id } });
  if (!r) throw NotFound('Result not found');
  if (r.excursionStatus !== 'OPEN') throw refuse('EXCURSION_NOT_OPEN', 'This result has no open excursion.');
  const signer = await verifySigner(input, userId);
  const u = await prisma.monitoringResult.update({ where: { id }, data: { excursionStatus: 'CLOSED', deviationRef: input.deviation_ref, excursionNote: input.note, closedByName: signer.userName, closedAt: new Date() }, include: { point: true } });
  await commitSignature({ entityType: 'MonitoringResult', entityId: id, meaning: 'Excursion closed', reason: input.reason ?? '' }, signer);
  return serializeResult(u);
};

/** Open excursions that block release of a batch (results recorded against it). */
export const openExcursionsForBatch = (batchId: string) =>
  prisma.monitoringResult.count({ where: { batchId, excursionStatus: 'OPEN' } });

// ── media fill ──────────────────────────────────────────────────────────────
export const MF_MIN_UNITS = 5000;
export const MF_INCUBATION_DAYS = 14;
export const MF_REQUAL_DAYS = 182; // twice a year for each line

type MfRow = Awaited<ReturnType<typeof prisma.mediaFill.findFirstOrThrow>>;
const serializeMf = (m: MfRow) => ({
  id: m.id, code: m.code, line: m.line, medium: m.medium, container: m.container, shift: m.shift, operators: m.operators, started_on: m.startedOn,
  units_filled: m.unitsFilled, units_rejected: m.unitsRejected, units_incubated: m.unitsIncubated, incubation: m.incubation, worst_case: m.worstCase,
  interventions: m.interventions, justification: m.justification, status: m.status, contaminated: m.contaminated, read_at: m.readAt, read_by: m.readByName,
  next_due: m.nextDue, deviation_ref: m.deviationRef, created_by: m.createdByName, created_at: m.createdAt,
  readable_from: new Date(m.startedOn.getTime() + MF_INCUBATION_DAYS * DAY),
});

export const listMediaFills = async () => ({ data: (await prisma.mediaFill.findMany({ orderBy: { startedOn: 'desc' }, take: 300 })).map(serializeMf) });

export const planMediaFill = async (input: z.infer<typeof MediaFillSchema>, userId?: string) => {
  if (input.units_rejected > input.units_filled) throw refuse('MF_UNITS_INCONSISTENT', 'Units rejected cannot exceed units filled.');
  const integral = input.units_filled - input.units_rejected;
  if (input.units_incubated > integral) throw refuse('MF_UNITS_INCONSISTENT', 'Units incubated cannot exceed units filled minus rejected.');
  if (input.units_incubated < integral) throw refuse('MF_ALL_INTEGRAL_UNITS_INCUBATED', `All ${integral} integral units must be incubated.`);
  if (input.units_filled < MF_MIN_UNITS && (input.justification ?? '').trim().length < SIGN_REASON_MIN) {
    throw refuse('MF_UNITS_TOO_LOW', `Fewer than ${MF_MIN_UNITS} units were filled. Record the justification (for example, a commercial batch size below ${MF_MIN_UNITS}).`);
  }
  const when = sampleDate(input.started_on, input.late_reason, 'The fill date');
  const code = await nextNumber('APS', { perYear: true, pad: 3 });
  const m = await prisma.mediaFill.create({
    data: {
      code, line: input.line, medium: input.medium, container: input.container, shift: input.shift ?? null, operators: [...new Set(input.operators)], startedOn: when.at,
      unitsFilled: input.units_filled, unitsRejected: input.units_rejected, unitsIncubated: input.units_incubated, incubation: input.incubation ?? null, worstCase: input.worst_case ?? null,
      interventions: input.interventions ?? [], justification: (input.justification ?? '').trim() || null, createdById: userId ?? null, createdByName: await actorName(userId),
    },
  });
  return serializeMf(m);
};

/** Read an incubated media fill (e-signed). Any contaminated unit fails the run. */
export const readMediaFill = async (id: string, input: z.infer<typeof ReadMediaFillSchema>, userId?: string) => {
  const m = await prisma.mediaFill.findUnique({ where: { id } });
  if (!m) throw NotFound('Media fill not found');
  if (m.status !== 'INCUBATING') throw refuse('MF_NOT_INCUBATING', 'Only an incubating media fill can be read.');
  if (Date.now() - m.startedOn.getTime() < MF_INCUBATION_DAYS * DAY) throw refuse('MF_INCUBATION_INCOMPLETE', `Incubation is not complete: ${MF_INCUBATION_DAYS} days are required.`);
  if (input.contaminated > m.unitsIncubated) throw refuse('MF_COUNT_INVALID', 'Contaminated units cannot exceed units incubated.');
  const failed = input.contaminated > 0;
  if (failed && !(input.deviation_ref ?? '').trim()) throw refuse('DEVIATION_REQUIRED', 'A failed media fill needs the number of the deviation raised for it.');
  const signer = await verifySigner(input, userId);
  const u = await prisma.mediaFill.update({
    where: { id },
    data: { status: failed ? 'FAILED' : 'PASSED', contaminated: input.contaminated, readAt: new Date(), readByName: signer.userName, deviationRef: (input.deviation_ref ?? '').trim() || null, nextDue: failed ? null : new Date(Date.now() + MF_REQUAL_DAYS * DAY) },
  });
  await commitSignature({ entityType: 'MediaFill', entityId: id, meaning: failed ? 'Media fill failed' : 'Media fill passed', reason: input.reason ?? '' }, signer);
  return serializeMf(u);
};

/** Is each filling line qualified for aseptic filling? Decided by its latest read run. */
export const lineStatus = async () => {
  const runs = await prisma.mediaFill.findMany({ orderBy: { startedOn: 'desc' } });
  const lines = [...new Set(runs.map((r) => r.line))].sort();
  return {
    data: lines.map((line) => {
      const mine = runs.filter((r) => r.line === line);
      const failed = mine.find((r) => r.status === 'FAILED');
      const passed = mine.find((r) => r.status === 'PASSED');
      const incubating = mine.filter((r) => r.status === 'INCUBATING').length;
      let qualified = true; let detail = '';
      if (failed && (!passed || failed.startedOn > passed.startedOn)) { qualified = false; detail = `Last media fill ${failed.code} failed`; }
      else if (!passed) { qualified = false; detail = 'No successful media fill'; }
      else if (passed.nextDue && passed.nextDue.getTime() < Date.now()) { qualified = false; detail = 'Requalification overdue'; }
      else detail = `Qualified by ${passed.code}`;
      return { line, qualified, detail, next_due: qualified || passed?.nextDue ? passed?.nextDue ?? null : null, incubating };
    }),
  };
};

// ── overview ────────────────────────────────────────────────────────────────
export const summary = async () => {
  const since = new Date(Date.now() - 30 * DAY);
  const [points, recent, open, mf] = await Promise.all([
    prisma.monitoringPoint.findMany({ where: { isActive: true }, include: pointInclude }),
    prisma.monitoringResult.groupBy({ by: ['kind', 'status'], where: { sampledAt: { gte: since } }, _count: true }),
    prisma.monitoringResult.count({ where: { excursionStatus: 'OPEN' } }),
    lineStatus(),
  ]);
  const overdue = points.map(serializePoint).filter((p) => p.overdue);
  const count = (kind: string, status?: string) => recent.filter((r) => r.kind === kind && (!status || r.status === status)).reduce((a, r) => a + r._count, 0);
  return {
    points: { em: points.filter((p) => p.kind === 'EM').length, water: points.filter((p) => p.kind === 'WATER').length, overdue: overdue.length, overdue_codes: overdue.slice(0, 10).map((p) => p.code) },
    last_30_days: { em: { total: count('EM'), alert: count('EM', 'ALERT'), action: count('EM', 'ACTION') }, water: { total: count('WATER'), alert: count('WATER', 'ALERT'), action: count('WATER', 'ACTION') } },
    open_excursions: open,
    lines: mf.data,
  };
};
