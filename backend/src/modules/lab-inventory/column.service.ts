/**
 * Chromatography column register, usage log and the consumables used in a test
 * run (docs/PHARMA-feature-completion-plan.md, item 10).
 *
 * Built on top of the lab-resources register: `LabColumn` keeps the code, the
 * serial number, the injection counter and the original status; the extended
 * record (`LabColumnProfile`), the usage log (`LabColumnUsage`) and the
 * consumables of a run (`LabRunConsumable`) are companion tables. Nothing in
 * sample testing is changed: a run recorded from a test only carries the id of
 * that test.
 *
 * The rules live in column.rules.ts; this file reads and writes. Every status
 * change, by a person or by the end-of-life rule, goes through `applyMove()`.
 * The usage log and the consumable lines are insert-only: this file has no
 * update or delete of either.
 */
import type { LabColumn, LabColumnProfile, LabColumnUsage, LabRunConsumable, Prisma } from '@prisma/client';
import { prisma, prismaBase } from '../../lib/prisma';
import { BadRequest, NotFound } from '../../lib/httpError';
import { actorName, commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';
import { recordAudit } from '../../lib/audit';
import { availableMoves, checkTransition } from '../../lib/record-transition';
import { getEffectivePermissionKeys } from '../../middleware/permissions';
import { notify } from '../escalation/notify';
import { consumeReagent, issueRefStd } from './lab-inventory.service';
import {
  CONSUMABLE_NAMES, HAS_STOCK, LIFECYCLE_NAMES, PERMISSIONS, PHASE_NAMES, TRANSITIONS,
  columnEligibility, consumableState, consumableUsable, cumulativeInjections, dedicationCheck, dedicationDecision, defaultsForPhase,
  effectiveEntries, effectiveLifecycle, endOfLife, guessPhase, isChromatographic, limitBreaches, mergeConfig, performanceStatus,
  resolveLimits, runPressure, standingLines, toBaseStatus,
  type ColumnConfig, type ConsumableItem, type ConsumableType, type Dedication, type Eligibility, type Lifecycle, type LifeStatus,
  type PerformanceLimits, type Phase, type UseContext,
} from './column.rules';
import type {
  ConsumableInput, CorrectionInput, CreateInput, ListInput, SettingsInput, TransitionInput, UpdateInput, UsageInput,
} from './column.schema';

export const ENTITY = 'LabColumn';
const REFUSAL_STATUS: Record<string, number> = { TRANSITION_NOT_ALLOWED: 409, PERMISSION_DENIED: 403, RECORD_INCOMPLETE: 409, REASON_REQUIRED: 400, SIGNATURE_REQUIRED: 400 };
const like = (q: string) => ({ contains: q, mode: 'insensitive' as const });

// ─────────────────────────── Settings ───────────────────────────

export const getConfig = async (): Promise<ColumnConfig> => mergeConfig(await prisma.labColumnConfig.findUnique({ where: { id: 'default' } }));

const serConfig = (c: ColumnConfig) => ({
  phase_defaults: c.phaseDefaults, dedication_policy: c.dedicationPolicy, warn_pct: c.warnPct, trend_runs: c.trendRuns,
  trend_change_pct: c.trendChangePct, method_limits: c.methodLimits,
});

export const getSettings = async () => {
  const cfg = await getConfig();
  const ids = Object.keys(cfg.methodLimits);
  const methods = ids.length ? await prisma.testMethod.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } }) : [];
  return { ...serConfig(cfg), phase_names: PHASE_NAMES, methods };
};

/** Change the settings. The change and its reason are written to the audit trail. */
export const updateSettings = async (input: SettingsInput, userId: string) => {
  const before = await getConfig();
  const data = {
    phaseDefaults: input.phase_defaults as Prisma.InputJsonValue, dedicationPolicy: input.dedication_policy, warnPct: input.warn_pct,
    trendRuns: input.trend_runs, trendChangePct: input.trend_change_pct, methodLimits: input.method_limits as Prisma.InputJsonValue, updatedById: userId,
  };
  await prismaBase.$transaction(async (tx) => {
    await tx.labColumnConfig.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
    await recordAudit(
      {
        entityType: 'LabColumnConfig', entityId: 'default', entityLabel: 'Column register settings', action: 'CONFIG_CHANGE', module: 'LIMS',
        oldValue: JSON.stringify(serConfig(before)), newValue: JSON.stringify(serConfig(mergeConfig(data))), reason: input.reason,
      },
      { tx, userId },
    );
  });
  return getSettings();
};

// ─────────────────────────── Reading a column ───────────────────────────

type ColRow = Prisma.LabColumnGetPayload<{ include: { methods: { include: { method: { select: { id: true; code: true; name: true } } } } } }>;
const COL_INCLUDE = { methods: { include: { method: { select: { id: true, code: true, name: true } } } } } as const;

const ownLimits = (p: LabColumnProfile | null): Partial<PerformanceLimits> =>
  ({ minPlates: p?.minPlates ?? null, maxTailing: p?.maxTailing ?? null, maxPressure: p?.maxPressure ?? null, minResolution: p?.minResolution ?? null });

const dedicationOf = (p: LabColumnProfile | null): Dedication => ({
  product: { id: p?.dedicatedProductId, name: p?.dedicatedProductName },
  method: { id: p?.dedicatedMethodId, name: p?.dedicatedMethodName },
  test: { id: p?.dedicatedTestDefinitionId, name: p?.dedicatedTestName },
});

const lifeOf = (c: LabColumn, p: LabColumnProfile | null, cfg: ColumnConfig, now: Date): LifeStatus => {
  const phase = p?.phase ?? guessPhase(c.chemistry);
  return endOfLife(
    { injections: c.injections, maxInjections: c.maxInjections, ageFrom: p?.receivedAt ?? c.createdAt, maxAgeMonths: p?.maxAgeMonths ?? defaultsForPhase(cfg, phase).maxAgeMonths },
    now, cfg.warnPct,
  );
};

const reasonsOf = (p: LabColumnProfile | null): string[] =>
  (p?.performanceFlagged && Array.isArray(p.performanceReasons) ? p.performanceReasons.filter((x): x is string => typeof x === 'string') : []);

const serLife = (l: LifeStatus) => ({
  injection_pct: l.injectionPct, age_pct: l.agePct, age_months: l.ageMonths, life_pct: l.lifePct, exceeded: l.exceeded, warning: l.warning, reasons: l.reasons,
});

const serColumn = (c: ColRow, p: LabColumnProfile | null, cfg: ColumnConfig, now: Date) => {
  const phase = (p?.phase ?? guessPhase(c.chemistry)) as Phase;
  const status = effectiveLifecycle(c.status, p?.lifecycle);
  const d = dedicationOf(p);
  const dedicatedTo = [
    d.product?.name && `Product: ${d.product.name}`, d.method?.name && `Method: ${d.method.name}`, d.test?.name && `Test: ${d.test.name}`,
  ].filter((x): x is string => !!x);
  return {
    id: c.id, code: c.code, chemistry: c.chemistry, dimensions: c.dimensions, serial_no: c.serialNo, manufacturer: c.manufacturer,
    column_type: p?.columnType ?? 'HPLC', phase, phase_name: PHASE_NAMES[phase] ?? phase,
    part_no: p?.partNo ?? null, lot_no: p?.lotNo ?? null, length_mm: p?.lengthMm ?? null, inner_diameter_mm: p?.innerDiameterMm ?? null,
    particle_size_um: p?.particleSizeUm ?? null, received_at: p?.receivedAt ?? null, certificate_ref: p?.certificateRef ?? null,
    storage_solvent: p?.storageSolvent ?? null, storage_location: p?.storageLocation ?? null,
    instrument_id: p?.instrumentId ?? null, instrument_code: p?.instrumentCode ?? null,
    is_dedicated: dedicatedTo.length > 0, dedicated_to: dedicatedTo,
    dedicated_product_id: p?.dedicatedProductId ?? null, dedicated_product_name: p?.dedicatedProductName ?? null,
    dedicated_method_id: p?.dedicatedMethodId ?? null, dedicated_method_name: p?.dedicatedMethodName ?? null,
    dedicated_test_definition_id: p?.dedicatedTestDefinitionId ?? null, dedicated_test_name: p?.dedicatedTestName ?? null,
    dedication_note: p?.dedicationNote ?? null,
    status, status_name: LIFECYCLE_NAMES[status], status_reason: p?.statusReason ?? null, status_changed_at: p?.statusChangedAt ?? null,
    injections: c.injections, opening_injections: p?.openingInjections ?? c.injections, max_injections: c.maxInjections,
    max_age_months: p?.maxAgeMonths ?? defaultsForPhase(cfg, phase).maxAgeMonths, max_age_is_default: !p?.maxAgeMonths,
    age_from: p?.receivedAt ?? c.createdAt, first_used_at: p?.firstUsedAt ?? null, last_used_at: p?.lastUsedAt ?? null,
    life: serLife(lifeOf(c, p, cfg, now)),
    min_plates: p?.minPlates ?? null, max_tailing: p?.maxTailing ?? null, max_pressure: p?.maxPressure ?? null, min_resolution: p?.minResolution ?? null,
    pressure_unit: p?.pressureUnit ?? 'bar',
    performance_flagged: !!p?.performanceFlagged && status !== 'RETIRED', performance_reasons: reasonsOf(p), performance_flagged_at: p?.performanceFlaggedAt ?? null,
    methods: c.methods.map((m) => ({ id: m.methodId, code: m.method.code, name: m.method.name })),
    /** False for a column registered before the extended record existed and not yet completed. */
    has_profile: !!p, site_id: p?.siteId ?? null, created_at: c.createdAt, updated_at: p?.updatedAt ?? c.updatedAt,
  };
};
export type ColumnView = ReturnType<typeof serColumn>;

const loadColumn = async (id: string): Promise<ColRow> => {
  const c = await prisma.labColumn.findFirst({ where: { id, isDeleted: false }, include: COL_INCLUDE });
  if (!c) throw NotFound('Column not found');
  return c;
};

/**
 * The extended record of a column, created on first need for a column that was
 * registered before it existed. It starts from what the register already says:
 * the present status and the injections counted so far.
 */
const ensureProfile = async (c: LabColumn, userId?: string): Promise<LabColumnProfile> => {
  const found = await prisma.labColumnProfile.findUnique({ where: { columnId: c.id } });
  if (found) return found;
  return prisma.labColumnProfile.upsert({
    where: { columnId: c.id },
    update: {},
    create: {
      columnId: c.id, phase: guessPhase(c.chemistry), lifecycle: effectiveLifecycle(c.status, null), openingInjections: c.injections,
      receivedAt: c.createdAt, createdById: userId ?? null, updatedById: userId ?? null,
    },
  });
};

const serUsage = (u: LabColumnUsage, superseded: Set<string>) => ({
  id: u.id, column_id: u.columnId, corrects_id: u.correctsId, correction_reason: u.correctionReason, superseded: superseded.has(u.id),
  used_at: u.usedAt, analyst_id: u.analystId, analyst_name: u.analystName, instrument_id: u.instrumentId, instrument_code: u.instrumentCode,
  method_id: u.methodId, method_code: u.methodCode, test_definition_id: u.testDefinitionId, test_name: u.testName,
  product_id: u.productId, product_name: u.productName, batch_no: u.batchNo, sample_ref: u.sampleRef, sample_test_id: u.sampleTestId,
  mobile_phase: u.mobilePhase, injections: u.injections, pressure_start: u.pressureStart, pressure_end: u.pressureEnd,
  plates: u.plates, tailing: u.tailing, resolution: u.resolution, rsd_pct: u.rsdPct,
  wash_performed: u.washPerformed, wash_details: u.washDetails, storage_solvent_after: u.storageSolventAfter, remarks: u.remarks,
  dedication_override: u.dedicationOverride, override_justification: u.overrideJustification,
  breaches: Array.isArray(u.breaches) ? u.breaches.filter((x): x is string => typeof x === 'string') : [],
  created_at: u.createdAt,
});
const supersededIds = (rows: LabColumnUsage[]) => new Set(rows.map((r) => r.correctsId).filter((x): x is string => !!x));

// ─────────────────────────── List, record, board ───────────────────────────

const loadAll = async () => {
  const [cols, profiles, cfg] = await Promise.all([
    prisma.labColumn.findMany({ where: { isDeleted: false }, include: COL_INCLUDE, orderBy: { code: 'asc' } }),
    prisma.labColumnProfile.findMany(),
    getConfig(),
  ]);
  const byColumn = new Map(profiles.map((p) => [p.columnId, p]));
  const now = new Date();
  return { cfg, rows: cols.map((c) => serColumn(c, byColumn.get(c.id) ?? null, cfg, now)) };
};

/** A column that is near or past its end of life and still in the laboratory. */
const lifeNear = (c: ColumnView) => c.status !== 'RETIRED' && (c.life.warning || c.life.exceeded);

export const list = async (q: ListInput) => {
  const { rows } = await loadAll();
  const term = q.q?.toLowerCase();
  const data = rows.filter((c) =>
    (!q.status || c.status === q.status)
    && (!q.phase || c.phase === q.phase)
    && (!q.column_type || c.column_type === q.column_type)
    && (!q.dedication || (q.dedication === 'DEDICATED') === c.is_dedicated)
    && (!q.instrument_id || c.instrument_id === q.instrument_id)
    && (!q.product_id || c.dedicated_product_id === q.product_id)
    && (!q.near_end_of_life || lifeNear(c))
    && (!q.flagged || c.performance_flagged)
    && (!term || [c.code, c.chemistry, c.serial_no, c.manufacturer, c.part_no, c.lot_no, c.instrument_code, ...c.dedicated_to].some((v) => (v ?? '').toLowerCase().includes(term))));
  const live = rows.filter((c) => c.status !== 'RETIRED');
  return {
    data,
    counts: { all: rows.length, near_end_of_life: live.filter(lifeNear).length, flagged: live.filter((c) => c.performance_flagged).length },
    instruments: [...new Map(rows.filter((c) => c.instrument_id).map((c) => [c.instrument_id!, { id: c.instrument_id!, code: c.instrument_code ?? c.instrument_id! }])).values()],
  };
};

/** Figures for the lab-resources board: columns by status, near end of life, flagged. */
export const overview = async () => {
  const { rows } = await loadAll();
  const live = rows.filter((c) => c.status !== 'RETIRED');
  const brief = (c: ColumnView) => ({ id: c.id, code: c.code, chemistry: c.chemistry, status: c.status, status_name: c.status_name, life_pct: c.life.life_pct, reasons: c.life.reasons, performance_reasons: c.performance_reasons });
  return {
    total: rows.length,
    by_status: (Object.keys(LIFECYCLE_NAMES) as Lifecycle[]).map((s) => ({ status: s, name: LIFECYCLE_NAMES[s], count: rows.filter((c) => c.status === s).length })),
    near_end_of_life: live.filter(lifeNear).sort((a, b) => b.life.life_pct - a.life.life_pct).slice(0, 10).map(brief),
    near_end_of_life_count: live.filter(lifeNear).length,
    flagged: live.filter((c) => c.performance_flagged).slice(0, 10).map(brief),
    flagged_count: live.filter((c) => c.performance_flagged).length,
    dedicated_count: live.filter((c) => c.is_dedicated).length,
  };
};

export const getById = async (id: string, userId: string) => {
  const c = await loadColumn(id);
  const [p, cfg, permissions] = await Promise.all([prisma.labColumnProfile.findUnique({ where: { columnId: id } }), getConfig(), getEffectivePermissionKeys(userId)]);
  const usage = p ? await prisma.labColumnUsage.findMany({ where: { columnId: id }, orderBy: [{ usedAt: 'desc' }, { createdAt: 'desc' }], take: 2000 }) : [];
  const now = new Date();
  const view = serColumn(c, p, cfg, now);
  const life = lifeOf(c, p, cfg, now);
  const superseded = supersededIds(usage);
  const standing = effectiveEntries(usage);
  const latestMethod = standing[standing.length - 1]?.methodId ?? p?.dedicatedMethodId ?? null;
  const limits = resolveLimits(ownLimits(p), latestMethod ? cfg.methodLimits[latestMethod] : null);
  let running = p?.openingInjections ?? c.injections;
  return {
    ...view,
    effective_limits: { min_plates: limits.minPlates, max_tailing: limits.maxTailing, max_pressure: limits.maxPressure, min_resolution: limits.minResolution },
    settings: { warn_pct: cfg.warnPct, trend_runs: cfg.trendRuns, trend_change_pct: cfg.trendChangePct, dedication_policy: cfg.dedicationPolicy },
    moves: view.status === 'RETIRED' ? [] : availableMoves(TRANSITIONS, view.status, { endOfLifeExceeded: life.exceeded, endOfLifeReasons: life.reasons }, permissions),
    usage: usage.map((u) => serUsage(u, superseded)),
    /** The runs that stand, oldest first, for the trend charts. */
    trend: standing.map((u, i) => {
      running += u.injections;
      return { run: i + 1, used_at: u.usedAt, plates: u.plates, tailing: u.tailing, resolution: u.resolution, pressure: runPressure(u), injections_after: running };
    }),
  };
};

// ─────────────────────────── Pickers ───────────────────────────

export const lookupProducts = async (q?: string) => {
  const rows = await prisma.product.findMany({ where: { isDeleted: false, ...(q ? { OR: [{ name: like(q) }, { code: like(q) }] } : {}) }, orderBy: { name: 'asc' }, take: 30, select: { id: true, code: true, name: true, strength: true } });
  return { available: true, data: rows.map((p) => ({ id: p.id, number: p.code, name: [p.name, p.strength].filter(Boolean).join(' ') })) };
};
export const lookupMethods = async (q?: string) => {
  const rows = await prisma.testMethod.findMany({ where: { isDeleted: false, ...(q ? { OR: [{ name: like(q) }, { code: like(q) }] } : {}) }, orderBy: { code: 'asc' }, take: 30, select: { id: true, code: true, name: true, technique: true } });
  return { available: true, data: rows.map((m) => ({ id: m.id, number: m.code, name: m.name, type: m.technique })) };
};
export const lookupTests = async (q?: string) => {
  const rows = await prisma.testDefinition.findMany({ where: { isDeleted: false, ...(q ? { OR: [{ name: like(q) }, { code: like(q) }] } : {}) }, orderBy: { code: 'asc' }, take: 30, select: { id: true, code: true, name: true, technique: true } });
  return { available: true, data: rows.map((t) => ({ id: t.id, number: t.code, name: t.name, type: t.technique })) };
};
export const lookupInstruments = async (q?: string) => {
  const rows = await prisma.equipment.findMany({ where: { isDeleted: false, ...(q ? { OR: [{ name: like(q) }, { code: like(q) }] } : {}) }, orderBy: { code: 'asc' }, take: 30, select: { id: true, code: true, name: true, category: true, status: true } });
  return { available: true, data: rows.map((e) => ({ id: e.id, number: e.code, name: e.name, type: e.category, state: e.status })) };
};

// ─────────────────────────── Register: create and edit ───────────────────────────

type RegisterInput = Omit<UpdateInput, 'reason'>;

/** Names of linked records come from those records, never from what was typed beside an id. */
const resolveLinks = async (input: RegisterInput) => {
  const [product, method, test, instrument] = await Promise.all([
    input.dedicated_product_id ? prisma.product.findFirst({ where: { id: input.dedicated_product_id, isDeleted: false }, select: { name: true, strength: true } }) : null,
    input.dedicated_method_id ? prisma.testMethod.findFirst({ where: { id: input.dedicated_method_id, isDeleted: false }, select: { code: true, name: true } }) : null,
    input.dedicated_test_definition_id ? prisma.testDefinition.findFirst({ where: { id: input.dedicated_test_definition_id, isDeleted: false }, select: { code: true, name: true } }) : null,
    input.instrument_id ? prisma.equipment.findFirst({ where: { id: input.instrument_id, isDeleted: false }, select: { code: true } }) : null,
  ]);
  if (input.dedicated_product_id && !product) throw BadRequest('The selected product was not found');
  if (input.dedicated_method_id && !method) throw BadRequest('The selected method was not found');
  if (input.dedicated_test_definition_id && !test) throw BadRequest('The selected test was not found');
  if (input.instrument_id && !instrument) throw BadRequest('The selected instrument was not found');
  const productName = product ? [product.name, product.strength].filter(Boolean).join(' ') : input.dedicated_product_name;
  const methodName = method ? `${method.code} ${method.name}` : input.dedicated_method_name;
  const testName = test ? `${test.code} ${test.name}` : input.dedicated_test_name;
  return {
    dedicatedProductId: input.dedicated_product_id, dedicatedProductName: productName,
    dedicatedMethodId: input.dedicated_method_id, dedicatedMethodName: methodName,
    dedicatedTestDefinitionId: input.dedicated_test_definition_id, dedicatedTestName: testName,
    isDedicated: !!(productName || methodName || testName),
    instrumentId: input.instrument_id, instrumentCode: instrument?.code ?? null,
  };
};

const dimensionsText = (i: RegisterInput): string | null => {
  const size = [i.length_mm, i.inner_diameter_mm].filter((v): v is number => typeof v === 'number').join(' × ');
  const parts = [size && `${size} mm`, i.particle_size_um ? `${i.particle_size_um} µm` : ''].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
};

const profileData = (input: RegisterInput, links: Awaited<ReturnType<typeof resolveLinks>>, cfg: ColumnConfig) => {
  // Limits left empty default from the method the column is dedicated to, where the settings state them.
  const fromMethod = links.dedicatedMethodId ? cfg.methodLimits[links.dedicatedMethodId] : undefined;
  return {
    columnType: input.column_type, phase: input.phase, partNo: input.part_no, lotNo: input.lot_no, lengthMm: input.length_mm ?? null,
    innerDiameterMm: input.inner_diameter_mm ?? null, particleSizeUm: input.particle_size_um ?? null, receivedAt: input.received_at ?? null,
    certificateRef: input.certificate_ref, storageSolvent: input.storage_solvent, storageLocation: input.storage_location,
    ...links, dedicationNote: input.dedication_note,
    maxAgeMonths: input.max_age_months ?? defaultsForPhase(cfg, input.phase).maxAgeMonths,
    minPlates: input.min_plates ?? fromMethod?.minPlates ?? null, maxTailing: input.max_tailing ?? fromMethod?.maxTailing ?? null,
    maxPressure: input.max_pressure ?? fromMethod?.maxPressure ?? null, minResolution: input.min_resolution ?? fromMethod?.minResolution ?? null,
    pressureUnit: input.pressure_unit, siteId: input.site_id,
  };
};

/** Register a column. It starts as "New" and cannot be used until it is qualified. */
export const create = async (input: CreateInput, userId: string) => {
  const dup = await prisma.labColumn.findFirst({ where: { serialNo: input.serial_no, isDeleted: false } });
  if (dup) throw refuse('DUPLICATE_SERIAL', `Serial number ${input.serial_no} is already registered as ${dup.code}.`, 409);
  if (input.received_at && input.received_at.getTime() > Date.now()) throw refuse('RECEIVED_IN_FUTURE', 'The received date cannot be in the future.');
  const cfg = await getConfig();
  const links = await resolveLinks(input);
  const data = profileData(input, links, cfg);
  // Checked before anything is written, so a missing table leaves no half-registered column behind.
  await prisma.labColumnProfile.count();
  const c = await prisma.labColumn.create({
    data: {
      code: await nextNumber('COL'), chemistry: input.chemistry, dimensions: dimensionsText(input), serialNo: input.serial_no, manufacturer: input.manufacturer,
      status: toBaseStatus('NEW'), injections: input.opening_injections, maxInjections: input.max_injections ?? defaultsForPhase(cfg, input.phase).maxInjections,
      createdById: userId, events: { create: { event: 'Registered', byId: userId, byName: await actorName(userId) } },
    },
  });
  await prisma.labColumnProfile.create({
    data: { columnId: c.id, ...data, lifecycle: 'NEW', openingInjections: input.opening_injections, statusChangedAt: new Date(), createdById: userId, updatedById: userId },
  });
  return getById(c.id, userId);
};

/** Edit the register record. A retired column is closed; a change to a life limit needs a reason. */
export const update = async (id: string, input: UpdateInput, userId: string) => {
  const c = await loadColumn(id);
  const p = await ensureProfile(c, userId);
  if (effectiveLifecycle(c.status, p.lifecycle) === 'RETIRED') throw refuse('COLUMN_RETIRED', 'A retired column cannot be changed.', 409);
  if (input.received_at && input.received_at.getTime() > Date.now()) throw refuse('RECEIVED_IN_FUTURE', 'The received date cannot be in the future.');
  const cfg = await getConfig();
  const data = profileData(input, await resolveLinks(input), cfg);
  const maxInjections = input.max_injections ?? c.maxInjections;
  const limitChanged = maxInjections !== c.maxInjections || data.maxAgeMonths !== (p.maxAgeMonths ?? defaultsForPhase(cfg, p.phase).maxAgeMonths);
  const reason = (input.reason ?? '').trim();
  if (limitChanged && reason.length < 10) throw refuse('REASON_REQUIRED', 'Changing the injection or age limit needs a reason of at least 10 characters.');
  await prisma.labColumn.update({ where: { id }, data: { chemistry: input.chemistry, dimensions: dimensionsText(input) ?? c.dimensions, manufacturer: input.manufacturer, maxInjections } });
  await prisma.labColumnProfile.update({ where: { id: p.id }, data: { ...data, updatedById: userId, ...(limitChanged ? { lifeWarningSentAt: null } : {}) } });
  if (limitChanged) {
    await recordAudit(
      {
        entityType: ENTITY, entityId: id, entityLabel: c.code, action: 'UPDATE', module: 'LIMS', field: 'life limit',
        oldValue: `${c.maxInjections} injections, ${p.maxAgeMonths ?? 'default'} months`, newValue: `${maxInjections} injections, ${data.maxAgeMonths} months`, reason,
      },
      { userId },
    );
  }
  return getById(id, userId);
};

// ─────────────────────────── Status ───────────────────────────

/** People who are told about a column that needs a decision: those who may place it under observation or retire it. */
const supervisors = async (): Promise<string[]> => {
  const users = await prisma.user.findMany({
    where: { isActive: true, role: { permissions: { some: { key: PERMISSIONS.update } } } }, select: { id: true }, take: 50,
  });
  return users.map((u) => u.id);
};
const tellSupervisors = async (c: LabColumn, type: 'EXPIRING' | 'SYSTEM', title: string, body: string) => {
  try {
    for (const userId of await supervisors()) await notify({ userId, type, title, body, entityType: ENTITY, entityId: c.id });
  } catch { /* A notice that cannot be delivered never undoes the record it is about. */ }
};

/**
 * The one place a column changes status. Writes the status on the extended
 * record, keeps the original status column in step, adds the line to the
 * column's history and the TRANSITION entry to the audit trail, together.
 */
const applyMove = async (c: LabColumn, p: LabColumnProfile, from: Lifecycle, to: Lifecycle, opts: { label: string; reason: string | null; userId: string; byName: string | null }) => {
  await prismaBase.$transaction(async (tx) => {
    await tx.labColumnProfile.update({ where: { id: p.id }, data: { lifecycle: to, statusReason: opts.reason, statusChangedAt: new Date(), updatedById: opts.userId } });
    await tx.labColumn.update({ where: { id: c.id }, data: { status: toBaseStatus(to) } });
    await tx.labColumnEvent.create({ data: { columnId: c.id, event: opts.label, byId: opts.userId, byName: opts.byName } });
    await recordAudit(
      { entityType: ENTITY, entityId: c.id, entityLabel: c.code, action: 'TRANSITION', module: 'LIMS', field: 'status', oldValue: LIFECYCLE_NAMES[from], newValue: LIFECYCLE_NAMES[to], reason: opts.reason },
      { tx, userId: opts.userId },
    );
  });
};

export const transition = async (id: string, input: TransitionInput, userId: string) => {
  const c = await loadColumn(id);
  const p = await ensureProfile(c, userId);
  const cfg = await getConfig();
  const from = effectiveLifecycle(c.status, p.lifecycle);
  const life = lifeOf(c, p, cfg, new Date());
  const reason = (input.reason ?? '').trim();
  const check = checkTransition(TRANSITIONS, from, input.to, { endOfLifeExceeded: life.exceeded, endOfLifeReasons: life.reasons }, {
    permissions: await getEffectivePermissionKeys(userId), reason, hasCredential: !!input.credential,
  }, LIFECYCLE_NAMES);
  if (!check.ok) throw refuse(check.code, check.message, REFUSAL_STATUS[check.code]);
  const { rule } = check;
  const signer = rule.signed ? await verifySigner({ credential: input.credential, reason, entityType: ENTITY, entityId: id, meaning: rule.meaning }, userId) : null;
  await applyMove(c, p, from, rule.to, { label: rule.meaning ?? rule.label, reason: reason || null, userId, byName: signer?.userName ?? (await actorName(userId)) });
  if (signer && rule.meaning) await commitSignature({ entityType: ENTITY, entityId: id, meaning: rule.meaning, reason }, signer);
  return getById(id, userId);
};

// ─────────────────────────── Eligibility ───────────────────────────

/** A sample test, as far as this module reads it. Read-only: nothing in sample testing is written here. */
const loadTest = async (sampleTestId: string) => {
  const t = await prisma.sampleTest.findUnique({
    where: { id: sampleTestId },
    select: {
      id: true, status: true, testName: true, testDefinitionId: true, instrumentId: true, analystId: true,
      instrument: { select: { code: true } },
      sample: { select: { sampleNumber: true, productId: true, productName: true, batchNo: true } },
      testDefinition: { select: { code: true, name: true, technique: true, methodId: true, method: { select: { code: true, name: true, technique: true } } } },
    },
  });
  if (!t) throw NotFound('Sample test not found');
  return t;
};
type TestRow = Awaited<ReturnType<typeof loadTest>>;

const OPEN_TEST = ['IN_PROGRESS', 'COMPLETED'];
/** Usage is recorded while the test is being worked on: after it is started and before its review is approved. */
const assertTestOpen = (t: TestRow) => {
  if (!OPEN_TEST.includes(t.status)) {
    throw refuse('TEST_NOT_OPEN', t.status === 'PENDING' ? 'Start the test before recording what it used.' : 'This test is closed: what it used can no longer be changed.', 409);
  }
};

const contextOfTest = (t: TestRow): UseContext => ({
  product: { id: t.sample.productId, name: t.sample.productName },
  method: { id: t.testDefinition.methodId, name: t.testDefinition.method ? `${t.testDefinition.method.code} ${t.testDefinition.method.name}` : null },
  test: { id: t.testDefinitionId, name: `${t.testDefinition.code} ${t.testDefinition.name}` },
});

const judge = (c: ColRow, p: LabColumnProfile | null, cfg: ColumnConfig, ctx: UseContext, now: Date): Eligibility =>
  columnEligibility(
    {
      lifecycle: effectiveLifecycle(c.status, p?.lifecycle), life: lifeOf(c, p, cfg, now), dedication: dedicationCheck(dedicationOf(p), ctx),
      methodIds: c.methods.map((m) => m.methodId), performanceReasons: reasonsOf(p),
    },
    ctx, cfg.dedicationPolicy,
  );

/**
 * May this column be used for this work? Returns every reason it may not, and
 * the warnings that do not stop it (near end of life, performance flagged).
 *
 * Nothing calls this from test start today, by design: sample testing is left
 * as it is. To enforce it there later, `assertTestCanStart` (or `startTest`)
 * in modules/sample-testing would accept an optional column id and do:
 *
 *   const e = await columnEligible(columnId, { product: { id: sample.productId, name: sample.productName },
 *                                              method: { id: method.id }, test: { id: testDefinitionId } });
 *   if (!e.eligible) throw refuse(e.blockers[0].code, e.blockers.map((b) => b.message).join(' '), 409);
 *
 * Until then the same check runs when the run is recorded (`logUsage`), which
 * refuses an ineligible column.
 */
export const columnEligible = async (columnId: string, context: UseContext): Promise<Eligibility> => {
  const c = await loadColumn(columnId);
  const [p, cfg] = await Promise.all([prisma.labColumnProfile.findUnique({ where: { columnId } }), getConfig()]);
  return judge(c, p, cfg, context, new Date());
};

// ─────────────────────────── Usage log ───────────────────────────

/** Fill the run's context: from the test when there is one, otherwise from the records the ids point at. */
const resolveRun = async (input: UsageInput) => {
  if (input.sample_test_id) {
    const t = await loadTest(input.sample_test_id);
    assertTestOpen(t);
    const instrument = input.instrument_id && input.instrument_id !== t.instrumentId
      ? await prisma.equipment.findFirst({ where: { id: input.instrument_id, isDeleted: false }, select: { id: true, code: true } })
      : t.instrumentId ? { id: t.instrumentId, code: t.instrument?.code ?? null } : null;
    if (input.instrument_id && !instrument) throw BadRequest('The selected instrument was not found');
    return {
      ctx: contextOfTest(t), instrumentId: instrument?.id ?? null, instrumentCode: instrument?.code ?? null,
      methodId: t.testDefinition.methodId, methodCode: t.testDefinition.method?.code ?? null, testDefinitionId: t.testDefinitionId, testName: t.testName,
      productId: t.sample.productId, productName: t.sample.productName, batchNo: t.sample.batchNo, sampleRef: t.sample.sampleNumber, sampleTestId: t.id,
    };
  }
  const [product, test, instrument] = await Promise.all([
    input.product_id ? prisma.product.findFirst({ where: { id: input.product_id, isDeleted: false }, select: { name: true, strength: true } }) : null,
    input.test_definition_id ? prisma.testDefinition.findFirst({ where: { id: input.test_definition_id, isDeleted: false }, select: { code: true, name: true, methodId: true } }) : null,
    input.instrument_id ? prisma.equipment.findFirst({ where: { id: input.instrument_id, isDeleted: false }, select: { code: true } }) : null,
  ]);
  if (input.product_id && !product) throw BadRequest('The selected product was not found');
  if (input.test_definition_id && !test) throw BadRequest('The selected test was not found');
  if (input.instrument_id && !instrument) throw BadRequest('The selected instrument was not found');
  const methodId = input.method_id ?? test?.methodId ?? null;
  const method = methodId ? await prisma.testMethod.findFirst({ where: { id: methodId, isDeleted: false }, select: { code: true, name: true } }) : null;
  if (input.method_id && !method) throw BadRequest('The selected method was not found');
  const productName = product ? [product.name, product.strength].filter(Boolean).join(' ') : input.product_name;
  return {
    ctx: {
      product: { id: input.product_id, name: productName }, method: { id: methodId, name: method ? `${method.code} ${method.name}` : null },
      test: { id: input.test_definition_id, name: test ? `${test.code} ${test.name}` : null },
    } satisfies UseContext,
    instrumentId: input.instrument_id, instrumentCode: instrument?.code ?? null,
    methodId, methodCode: method?.code ?? null, testDefinitionId: input.test_definition_id, testName: test?.name ?? null,
    productId: input.product_id, productName, batchNo: input.batch_no, sampleRef: input.sample_ref, sampleTestId: null as string | null,
  };
};

/**
 * After an entry is written: recount the injections from the log, refresh the
 * performance flag, and apply the end-of-life rule.
 */
const afterEntry = async (c: ColRow, p: LabColumnProfile, cfg: ColumnConfig, methodId: string | null, userId: string, byName: string | null) => {
  const all = await prisma.labColumnUsage.findMany({ where: { columnId: c.id } });
  const standing = effectiveEntries(all);
  const injections = cumulativeInjections(all, p.openingInjections);
  // The counter is derived from the log, which is the record: written without a second audit entry.
  await prismaBase.labColumn.update({ where: { id: c.id }, data: { injections } });

  const limits = resolveLimits(ownLimits(p), methodId ? cfg.methodLimits[methodId] : null);
  const perf = performanceStatus(limits, all, cfg, p.pressureUnit);
  const was = reasonsOf(p);
  const changed = perf.flagged !== p.performanceFlagged || perf.reasons.join('|') !== was.join('|');
  const latest = standing[standing.length - 1];
  await prisma.labColumnProfile.update({
    where: { id: p.id },
    data: {
      firstUsedAt: standing[0]?.usedAt ?? null, lastUsedAt: latest?.usedAt ?? null,
      ...(latest?.storageSolventAfter ? { storageSolvent: latest.storageSolventAfter } : {}),
      ...(changed ? { performanceFlagged: perf.flagged, performanceReasons: perf.reasons, performanceFlaggedAt: perf.flagged ? new Date() : null } : {}),
    },
  });
  if (changed && perf.flagged) await tellSupervisors(c, 'SYSTEM', `Column ${c.code}: performance flagged`, perf.reasons.join('; '));

  let lifecycle = effectiveLifecycle(c.status, p.lifecycle);
  const fresh = { ...c, injections };
  if (lifecycle === 'QUALIFIED' && standing.length) {
    await applyMove(fresh, p, 'QUALIFIED', 'IN_USE', { label: 'Put into use (first run recorded)', reason: 'First run recorded in the usage log', userId, byName });
    lifecycle = 'IN_USE';
  }
  const life = lifeOf(fresh, p, cfg, new Date());
  if (life.exceeded && lifecycle === 'IN_USE') {
    const why = `End of life reached: ${life.reasons.join('; ')}`;
    await applyMove(fresh, p, 'IN_USE', 'UNDER_OBSERVATION', { label: 'Placed under observation (end of life reached)', reason: why, userId, byName });
    await tellSupervisors(c, 'EXPIRING', `Column ${c.code} is under observation: end of life reached`, life.reasons.join('; '));
  } else if (life.warning && !p.lifeWarningSentAt) {
    await prismaBase.labColumnProfile.update({ where: { id: p.id }, data: { lifeWarningSentAt: new Date() } });
    await tellSupervisors(c, 'EXPIRING', `Column ${c.code} is near its end of life`, life.reasons.join('; '));
  }
};

const usageData = (input: UsageInput, run: Awaited<ReturnType<typeof resolveRun>>, breaches: string[]) => ({
  usedAt: input.used_at, instrumentId: run.instrumentId, instrumentCode: run.instrumentCode, methodId: run.methodId, methodCode: run.methodCode,
  testDefinitionId: run.testDefinitionId, testName: run.testName, productId: run.productId, productName: run.productName, batchNo: run.batchNo,
  sampleRef: run.sampleRef, sampleTestId: run.sampleTestId, mobilePhase: input.mobile_phase, injections: input.injections,
  pressureStart: input.pressure_start ?? null, pressureEnd: input.pressure_end ?? null, plates: input.plates ?? null, tailing: input.tailing ?? null,
  resolution: input.resolution ?? null, rsdPct: input.rsd_pct ?? null, washPerformed: input.wash_performed, washDetails: input.wash_details,
  storageSolventAfter: input.storage_solvent_after, remarks: input.remarks, breaches,
});

const assertUsedAt = (usedAt: Date) => {
  if (usedAt.getTime() > Date.now() + 5 * 60_000) throw refuse('USED_AT_IN_FUTURE', 'The date and time of the run cannot be in the future.');
};

/**
 * Record a run on a column. The column has to be eligible for this work at
 * this moment (status, end of life, method, dedication); a use outside the
 * dedication is refused, or needs a justification and the override permission,
 * as the settings say.
 */
export const logUsage = async (id: string, input: UsageInput, userId: string) => {
  assertUsedAt(input.used_at);
  const c = await loadColumn(id);
  const p = await ensureProfile(c, userId);
  const [cfg, permissions, run] = [await getConfig(), await getEffectivePermissionKeys(userId), await resolveRun(input)];
  const e = judge(c, p, cfg, run.ctx, new Date());
  const hard = e.blockers.filter((b) => b.code !== 'COLUMN_DEDICATED');
  if (hard.length) throw refuse(hard[0].code, hard.map((b) => b.message).join(' '), 409);
  const decision = dedicationDecision(dedicationCheck(dedicationOf(p), run.ctx), cfg.dedicationPolicy, { justification: input.override_justification, permitted: permissions.has(PERMISSIONS.override) });
  if (!decision.ok) throw refuse(decision.code, decision.message, decision.code === 'OVERRIDE_NOT_PERMITTED' ? 403 : 409);

  const limits = resolveLimits(ownLimits(p), run.methodId ? cfg.methodLimits[run.methodId] : null);
  const byName = await actorName(userId);
  const row = await prisma.labColumnUsage.create({
    data: {
      profileId: p.id, columnId: c.id, ...usageData(input, run, limitBreaches(limits, { plates: input.plates, tailing: input.tailing, resolution: input.resolution, pressureStart: input.pressure_start, pressureEnd: input.pressure_end }, p.pressureUnit)),
      analystId: userId, analystName: byName, dedicationOverride: decision.overridden, overrideJustification: decision.overridden ? input.override_justification : null,
      siteId: p.siteId, createdById: userId,
    },
  });
  if (decision.overridden) {
    await recordAudit(
      { entityType: ENTITY, entityId: c.id, entityLabel: c.code, action: 'APPROVE', module: 'LIMS', field: 'use outside dedication', newValue: [run.productName, run.methodCode, run.testName].filter(Boolean).join(' / ') || 'Use recorded', reason: input.override_justification },
      { userId },
    );
  }
  await afterEntry(c, p, cfg, run.methodId, userId, byName);
  return { id: row.id, column: await getById(id, userId) };
};

/**
 * Correct an entry of the log. The entry is not changed: a new entry is
 * written that names it and gives the reason, and the old one stops counting.
 * An entry can be corrected once; the correction can itself be corrected.
 */
export const correctUsage = async (id: string, usageId: string, input: CorrectionInput, userId: string) => {
  assertUsedAt(input.used_at);
  const c = await loadColumn(id);
  const p = await ensureProfile(c, userId);
  const target = await prisma.labColumnUsage.findFirst({ where: { id: usageId, columnId: id } });
  if (!target) throw NotFound('Usage entry not found');
  if (await prisma.labColumnUsage.findUnique({ where: { correctsId: usageId } })) throw refuse('ALREADY_CORRECTED', 'This entry has already been corrected. Correct the latest entry instead.', 409);
  const [cfg, permissions] = [await getConfig(), await getEffectivePermissionKeys(userId)];
  // A correction stays on the test the run belonged to.
  const run = await resolveRun({ ...input, sample_test_id: target.sampleTestId });
  const decision = dedicationDecision(dedicationCheck(dedicationOf(p), run.ctx), cfg.dedicationPolicy, {
    justification: input.override_justification ?? target.overrideJustification, permitted: permissions.has(PERMISSIONS.override) || target.dedicationOverride,
  });
  if (!decision.ok) throw refuse(decision.code, decision.message, decision.code === 'OVERRIDE_NOT_PERMITTED' ? 403 : 409);
  const limits = resolveLimits(ownLimits(p), run.methodId ? cfg.methodLimits[run.methodId] : null);
  const byName = await actorName(userId);
  const row = await prisma.labColumnUsage.create({
    data: {
      profileId: p.id, columnId: c.id, correctsId: usageId, correctionReason: input.correction_reason,
      ...usageData(input, run, limitBreaches(limits, { plates: input.plates, tailing: input.tailing, resolution: input.resolution, pressureStart: input.pressure_start, pressureEnd: input.pressure_end }, p.pressureUnit)),
      // The analyst of the run stays the analyst; the person correcting is the creator of this entry.
      analystId: target.analystId, analystName: target.analystName,
      dedicationOverride: decision.overridden, overrideJustification: decision.overridden ? (input.override_justification ?? target.overrideJustification) : null,
      siteId: p.siteId, createdById: userId,
    },
  });
  await afterEntry(c, p, cfg, run.methodId, userId, byName);
  return { id: row.id, column: await getById(id, userId) };
};

// ─────────────────────────── History and signatures ───────────────────────────

export const history = async (id: string) => {
  await loadColumn(id);
  const p = await prisma.labColumnProfile.findUnique({ where: { columnId: id }, select: { id: true } });
  const rows = await prisma.auditTrailEntry.findMany({
    where: { OR: [{ entityType: ENTITY, entityId: id }, ...(p ? [{ entityType: 'LabColumnProfile', entityId: p.id }] : [])] },
    orderBy: { createdAt: 'desc' }, take: 500,
    select: { id: true, action: true, field: true, oldValue: true, newValue: true, reason: true, userName: true, userRole: true, createdAt: true },
  });
  return { data: rows.map((r) => ({ id: r.id, action: r.action, field: r.field, old_value: r.oldValue, new_value: r.newValue, reason: r.reason, user_name: r.userName, user_role: r.userRole, created_at: r.createdAt })) };
};

export const signatures = async (id: string) => {
  await loadColumn(id);
  const rows = await prisma.eSignature.findMany({
    where: { entityType: ENTITY, entityId: id }, orderBy: { signedAt: 'asc' },
    select: { id: true, meaning: true, userName: true, signedAt: true, invalidatedAt: true, auditEntryId: true },
  });
  const entries = await prisma.auditTrailEntry.findMany({ where: { id: { in: rows.map((r) => r.auditEntryId).filter((x): x is string => !!x) } }, select: { id: true, reason: true } });
  const reasons = new Map(entries.map((e) => [e.id, e.reason]));
  return { data: rows.map((r) => ({ id: r.id, meaning: r.meaning, user_name: r.userName, signed_at: r.signedAt, invalidated_at: r.invalidatedAt, reason: r.auditEntryId ? reasons.get(r.auditEntryId) ?? null : null })) };
};

// ─────────────────────────── Used in a test run ───────────────────────────

const serLine = (l: LabRunConsumable, withdrawn: Map<string, LabRunConsumable>) => {
  const w = withdrawn.get(l.id);
  return {
    id: l.id, item_type: l.itemType, item_type_name: CONSUMABLE_NAMES[l.itemType as ConsumableType] ?? l.itemType, item_id: l.itemId, item_code: l.itemCode,
    item_name: l.itemName, lot_no: l.lotNo, quantity: l.quantity, unit: l.unit, expiry_at: l.expiryAt, stock_after: l.stockAfter, purpose: l.purpose,
    used_at: l.usedAt, used_by_name: l.usedByName,
    withdrawn: !!w, withdrawn_reason: w?.reason ?? null, withdrawn_by_name: w?.usedByName ?? null, withdrawn_at: w?.usedAt ?? null,
  };
};

/** Everything a test run used, and the columns it may use with the reason for each one it may not. */
export const getRunUsage = async (sampleTestId: string, userId: string) => {
  const t = await loadTest(sampleTestId);
  const ctx = contextOfTest(t);
  const [cols, profiles, cfg, usage, lines, permissions] = await Promise.all([
    prisma.labColumn.findMany({ where: { isDeleted: false, status: { not: 'RETIRED' } }, include: COL_INCLUDE, orderBy: { code: 'asc' } }),
    prisma.labColumnProfile.findMany(),
    getConfig(),
    prisma.labColumnUsage.findMany({ where: { sampleTestId }, orderBy: { createdAt: 'asc' } }),
    prisma.labRunConsumable.findMany({ where: { sampleTestId }, orderBy: { createdAt: 'asc' } }),
    getEffectivePermissionKeys(userId),
  ]);
  const byColumn = new Map(profiles.map((p) => [p.columnId, p]));
  const now = new Date();
  const technique = t.testDefinition.technique ?? t.testDefinition.method?.technique ?? null;
  const codes = new Map(cols.map((c) => [c.id, c.code]));
  const missing = [...new Set(usage.map((u) => u.columnId).filter((id) => !codes.has(id)))];
  if (missing.length) (await prisma.labColumn.findMany({ where: { id: { in: missing } }, select: { id: true, code: true } })).forEach((c) => codes.set(c.id, c.code));
  const superseded = supersededIds(usage);
  const withdrawn = new Map(lines.filter((l) => l.withdrawsId).map((l) => [l.withdrawsId!, l]));
  return {
    test: {
      id: t.id, status: t.status, open: OPEN_TEST.includes(t.status), test_name: t.testName, technique, chromatographic: isChromatographic(technique),
      product_name: t.sample.productName, batch_no: t.sample.batchNo, sample_ref: t.sample.sampleNumber,
      method: ctx.method?.name ?? null, instrument_id: t.instrumentId, instrument_code: t.instrument?.code ?? null,
    },
    dedication_policy: cfg.dedicationPolicy,
    can_override: permissions.has(PERMISSIONS.override),
    columns: cols
      .map((c) => {
        const p = byColumn.get(c.id) ?? null;
        const e = judge(c, p, cfg, ctx, now);
        const v = serColumn(c, p, cfg, now);
        return {
          id: c.id, code: c.code, chemistry: c.chemistry, dimensions: c.dimensions, serial_no: c.serialNo, status_name: v.status_name, dedicated_to: v.dedicated_to,
          injections: c.injections, max_injections: c.maxInjections, life_pct: v.life.life_pct, pressure_unit: v.pressure_unit,
          eligible: e.eligible, overridable: e.overridable, reasons: e.blockers.map((b) => b.message), warnings: e.warnings,
        };
      })
      .sort((a, b) => Number(b.eligible) - Number(a.eligible) || Number(b.overridable) - Number(a.overridable) || a.code.localeCompare(b.code)),
    column_usage: usage.map((u) => ({ ...serUsage(u, superseded), column_code: codes.get(u.columnId) ?? '' })),
    consumables: lines.filter((l) => !l.withdrawsId).map((l) => serLine(l, withdrawn)),
    standing_consumables: standingLines(lines).length,
  };
};

/** An inventory item as the rules read it, whatever kind it is. */
const loadItem = async (type: ConsumableType, id: string): Promise<(ConsumableItem & { id: string; name: string; lotNo: string | null }) | null> => {
  if (type === 'REAGENT') {
    const r = await prisma.reagent.findFirst({ where: { id, isDeleted: false } });
    return r && { id: r.id, type, code: r.code, name: r.name, lotNo: r.lotNo, status: r.status, expiryAt: r.expiryAt, quantity: r.quantity, unit: r.unit };
  }
  if (type === 'REFERENCE_STANDARD') {
    const r = await prisma.referenceStandard.findFirst({ where: { id, isDeleted: false } });
    return r && { id: r.id, type, code: r.code, name: r.name, lotNo: r.lotNo, status: r.status, expiryAt: r.expiryAt, quantity: r.quantity, unit: r.unit };
  }
  if (type === 'WORKING_STANDARD') {
    const r = await prisma.workingStandard.findFirst({ where: { id, isDeleted: false }, include: { referenceStandard: { select: { lotNo: true } } } });
    return r && { id: r.id, type, code: r.code, name: r.name, lotNo: r.referenceStandard.lotNo, status: r.status, expiryAt: r.expiryAt };
  }
  const s = await prisma.solution.findFirst({ where: { id, isDeleted: false }, include: { recipe: { select: { name: true } } } });
  return s && { id: s.id, type, code: s.code, name: s.recipe.name, lotNo: null, status: s.status, expiryAt: s.expiryAt };
};

/** Items of one kind for the picker, each with whether it can be used now and, if not, why. */
export const lookupConsumables = async (type: ConsumableType, q?: string) => {
  const now = new Date();
  const take = 40;
  let items: (ConsumableItem & { id: string; name: string; lotNo: string | null })[];
  if (type === 'REAGENT') {
    const rows = await prisma.reagent.findMany({ where: { isDeleted: false, status: { in: ['IN_USE', 'QUARANTINE'] }, ...(q ? { OR: [{ name: like(q) }, { code: like(q) }, { lotNo: like(q) }] } : {}) }, orderBy: { expiryAt: 'asc' }, take });
    items = rows.map((r) => ({ id: r.id, type, code: r.code, name: r.name, lotNo: r.lotNo, status: r.status, expiryAt: r.expiryAt, quantity: r.quantity, unit: r.unit }));
  } else if (type === 'REFERENCE_STANDARD') {
    const rows = await prisma.referenceStandard.findMany({ where: { isDeleted: false, status: { in: ['RELEASED', 'QUARANTINE'] }, ...(q ? { OR: [{ name: like(q) }, { code: like(q) }, { lotNo: like(q) }] } : {}) }, orderBy: { expiryAt: 'asc' }, take });
    items = rows.map((r) => ({ id: r.id, type, code: r.code, name: r.name, lotNo: r.lotNo, status: r.status, expiryAt: r.expiryAt, quantity: r.quantity, unit: r.unit }));
  } else if (type === 'WORKING_STANDARD') {
    const rows = await prisma.workingStandard.findMany({ where: { isDeleted: false, status: { in: ['RELEASED', 'PENDING_VERIFICATION'] }, ...(q ? { OR: [{ name: like(q) }, { code: like(q) }] } : {}) }, orderBy: { expiryAt: 'asc' }, take, include: { referenceStandard: { select: { lotNo: true } } } });
    items = rows.map((r) => ({ id: r.id, type, code: r.code, name: r.name, lotNo: r.referenceStandard.lotNo, status: r.status, expiryAt: r.expiryAt }));
  } else {
    const rows = await prisma.solution.findMany({ where: { isDeleted: false, status: 'IN_USE', ...(q ? { OR: [{ code: like(q) }, { recipe: { name: like(q) } }] } : {}) }, orderBy: { expiryAt: 'asc' }, take, include: { recipe: { select: { name: true } } } });
    items = rows.map((s) => ({ id: s.id, type, code: s.code, name: s.recipe.name, lotNo: null, status: s.status, expiryAt: s.expiryAt }));
  }
  return {
    available: true,
    data: items.map((i) => {
      const state = consumableState(i, now);
      return { id: i.id, code: i.code, name: i.name, lot_no: i.lotNo, quantity: i.quantity ?? null, unit: i.unit ?? null, expiry_at: i.expiryAt, has_stock: HAS_STOCK[type], usable: state.ok, reason: state.ok ? null : state.message };
    }),
  };
};

/**
 * Record a reagent, standard or solution used in a test run. The item must be
 * released and in date at this moment: an expired item is refused. For a
 * reagent or a reference standard the quantity is taken from its stock through
 * the lab-resources service, so the stock on hand always reconciles with what
 * was recorded as used.
 */
export const addConsumable = async (sampleTestId: string, input: ConsumableInput, userId: string) => {
  const t = await loadTest(sampleTestId);
  assertTestOpen(t);
  const item = await loadItem(input.item_type, input.item_id);
  if (!item) throw NotFound(`${CONSUMABLE_NAMES[input.item_type]} not found`);
  const now = new Date();
  const decision = consumableUsable(item, input.quantity, now);
  if (!decision.ok) throw refuse(decision.code, decision.message, decision.code === 'QUANTITY_REQUIRED' ? 400 : 409);
  // Checked before stock is taken, so a missing table never leaves stock taken without its line.
  await prisma.labRunConsumable.count({ where: { sampleTestId } });
  const byName = await actorName(userId);
  const purpose = input.purpose ?? `${t.testName} on sample ${t.sample.sampleNumber}`;
  let stockAfter: number | null = null;
  if (input.item_type === 'REAGENT') stockAfter = (await consumeReagent(item.id, { quantity: input.quantity! })).quantity;
  if (input.item_type === 'REFERENCE_STANDARD') stockAfter = (await issueRefStd(item.id, { quantity: input.quantity!, issued_to: byName ?? 'Analyst', purpose }, userId)).quantity;
  await prisma.labRunConsumable.create({
    data: {
      sampleTestId, itemType: input.item_type, itemId: item.id, itemCode: item.code, itemName: item.name, lotNo: item.lotNo,
      quantity: input.quantity ?? null, unit: item.unit ?? null, expiryAt: item.expiryAt, stockAfter, purpose, usedAt: now, usedById: userId, usedByName: byName, createdById: userId,
    },
  });
  return getRunUsage(sampleTestId, userId);
};

/**
 * Withdraw a line entered in error. The line stays, marked withdrawn, with the
 * reason. Stock already taken is not put back by this step: stock only ever
 * goes down in the lab-resources register.
 */
export const withdrawConsumable = async (sampleTestId: string, lineId: string, reason: string, userId: string) => {
  const t = await loadTest(sampleTestId);
  assertTestOpen(t);
  const line = await prisma.labRunConsumable.findFirst({ where: { id: lineId, sampleTestId, withdrawsId: null } });
  if (!line) throw NotFound('Line not found');
  if (await prisma.labRunConsumable.findUnique({ where: { withdrawsId: lineId } })) throw refuse('ALREADY_WITHDRAWN', 'This line is already withdrawn.', 409);
  await prisma.labRunConsumable.create({
    data: {
      sampleTestId, itemType: line.itemType, itemId: line.itemId, itemCode: line.itemCode, itemName: line.itemName, lotNo: line.lotNo, unit: line.unit,
      expiryAt: line.expiryAt, withdrawsId: lineId, reason, usedById: userId, usedByName: await actorName(userId), createdById: userId,
    },
  });
  return getRunUsage(sampleTestId, userId);
};
