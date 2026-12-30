/**
 * LIMS 2.0 — M-LIMS-B core testing (L2–L5).
 *  L2  assign tests to a sample (from a panel / the product's default panel),
 *      binding the spec version effective at login.
 *  L3  worklists/batches, dynamic result entry with automatic PASS/OOS
 *      evaluation against the bound spec line, second-person e-signed review.
 *  L5  e-signed sample disposition (release / reject), status derived from tests.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, NotFound } from '../../lib/httpError';
import { writeTrail } from '../audit/compliance.service';
import { actorName, assertOtherPerson, commitSignature, nextNumber, refuse, SIGN_REASON_MIN, signedChange, verifySigner } from '../../lib/lims-kit';
import { assertSecondPerson } from '../../lib/second-person';
import { assertAnalystAuthorised } from '../lab-inventory/lab-inventory.service';
import { hasRawData } from '../lims-file/lims-file.service';
import { openInvestigation } from '../oos/oos.service';
import { logTestUse } from '../equipment-log/equipment-log.service';
import { asVersion, requiredFormula } from '../calc-formula/calc-formula.service';
import { CalcError, roundHalfUp, runFormula, type CalcRecord } from '../../lib/lims-calc';
import type {
  AssignTestsInput, CalculateInput, EnterResultsInput, ReviewTestInput, DisposeSampleInput, StartTestInput,
  WorklistUpsertInput, ListSampleTestQuery, ListWorklistQuery,
} from './sample-testing.schema';

// ── evaluation ──────────────────────────────────────────────────────────────
const round = (v: number, decimals?: number | null) =>
  decimals == null ? v : roundHalfUp(v, decimals);

/**
 * Auto-evaluate a numeric value against snapshotted limits.
 * Outside the specification = OOS. Inside it but outside the tighter alert
 * (trend) limits = OOT: the result passes, and a trend investigation is raised.
 */
export const evaluateValue = (
  numeric: number | null, text: string | null, min: number | null, max: number | null, decimals?: number | null,
  alertMin?: number | null, alertMax?: number | null,
) => {
  if (numeric == null && (text == null || text === '')) return { evaluation: 'PENDING' as const, isOutOfSpec: false };
  if (numeric == null) return { evaluation: 'NA' as const, isOutOfSpec: false }; // text-only result
  const v = round(numeric, decimals);
  if ((min != null && v < min) || (max != null && v > max)) return { evaluation: 'OOS' as const, isOutOfSpec: true };
  if ((alertMin != null && v < alertMin) || (alertMax != null && v > alertMax)) return { evaluation: 'OOT' as const, isOutOfSpec: false };
  return { evaluation: 'PASS' as const, isOutOfSpec: false };
};

/**
 * Whether a written result meets the specification's wording. The analyst says so;
 * a result that repeats the wording, or just says "complies", speaks for itself.
 * Null means nobody has judged it.
 */
const textComplies = (text: string, criterion: string, stated?: boolean | null): boolean | null => {
  if (stated != null) return stated;
  const plain = (v: string) => v.trim().replace(/\s+/g, ' ').replace(/\.$/, '').toLowerCase();
  if (plain(text) === plain(criterion) || /^(complies|conforms|passes)$/.test(plain(text))) return true;
  return /^(does not comply|does not conform|fails)$/.test(plain(text)) ? false : null;
};

/** The instrument a test runs on: the one given now, its own, else the one its worklist is set up on. */
const instrumentFor = async (t: { instrumentId: string | null; worklistId: string | null; status: string }, given?: string | null) => {
  if (given || t.instrumentId) return given || t.instrumentId;
  if (!t.worklistId || !['PENDING', 'IN_PROGRESS'].includes(t.status)) return null;
  const w = await prisma.worklist.findUnique({ where: { id: t.worklistId }, select: { instrumentId: true } });
  // Older worklists hold the instrument as typed text; only a registered instrument counts.
  return w?.instrumentId ? ((await prisma.equipment.findUnique({ where: { id: w.instrumentId }, select: { id: true } }))?.id ?? null) : null;
};

// ── sample status follows the work ───────────────────────────────────────────
/**
 * Moves the sample to match its tests: any test started → IN_TESTING, every
 * test completed → IN_REVIEW. Never touches a sample that has a disposition,
 * was cancelled, or was moved on by hand.
 */
export const syncSampleStatus = async (sampleId: string, userId?: string) => {
  const s = await prisma.sample.findUnique({ where: { id: sampleId }, select: { status: true, disposition: true, sampleTests: { select: { status: true } } } });
  if (!s || s.disposition || !['REGISTERED', 'IN_TESTING', 'IN_REVIEW'].includes(s.status)) return;
  const live = s.sampleTests.filter((t) => t.status !== 'CANCELLED');
  if (!live.length) return;
  const allDone = live.every((t) => t.status === 'COMPLETED' || t.status === 'REVIEWED');
  const anyStarted = live.some((t) => t.status !== 'PENDING');
  const next = allDone ? 'IN_REVIEW' : anyStarted ? 'IN_TESTING' : 'REGISTERED';
  if (next === s.status) return;
  await prisma.sample.update({ where: { id: sampleId }, data: { status: next } });
  await writeTrail({ entityType: 'Sample', entityId: sampleId, action: 'TRANSITION', field: 'status', oldValue: s.status, newValue: next, reason: 'Follows test progress' }, userId);
};

// ── start-test gate ──────────────────────────────────────────────────────────
/**
 * What must be true before work on a test begins: the sample was accepted in
 * QC, the method is approved and its validation has not lapsed, the analyst is
 * authorised for the method, and the instrument is in service and in calibration.
 *
 * Analyst authorisation is enforced from the moment the lab has recorded its
 * first authorisation; until then the register is not in use and nothing is blocked.
 */
export const assertTestCanStart = async (sampleTestId: string, userId?: string, instrumentId?: string | null) => {
  const t = await prisma.sampleTest.findUnique({
    where: { id: sampleTestId },
    select: { instrumentId: true, sample: { select: { receiptStatus: true, disposition: true } }, testDefinition: { select: { method: true } } },
  });
  if (!t) throw NotFound('Sample test not found');
  if (t.sample.disposition) throw refuse('SAMPLE_DISPOSITIONED', `The sample is already ${t.sample.disposition.toLowerCase()}; no more testing can be recorded on it.`);
  if (t.sample.receiptStatus === 'REJECTED') throw refuse('SAMPLE_REJECTED_AT_RECEIPT', 'This sample was rejected at receipt in QC and cannot be tested.');
  const m = t.testDefinition?.method;
  if (m) {
    if (!m.isActive || m.isDeleted || m.status !== 'APPROVED') throw refuse('METHOD_NOT_APPROVED', `Method ${m.code} is not approved for use.`);
    if (m.validationStatus === 'PENDING') throw refuse('METHOD_NOT_VALIDATED', `Method ${m.code} has not been validated yet.`);
    if (m.validUntil && m.validUntil < new Date()) throw refuse('METHOD_VALIDATION_EXPIRED', `The validation of method ${m.code} has expired.`);
    if (userId && (await prisma.analystAuthorisation.count()) > 0) await assertAnalystAuthorised(userId, m.id);
  }
  const instId = instrumentId ?? t.instrumentId;
  if (instId) {
    const e = await prisma.equipment.findUnique({ where: { id: instId }, select: { code: true, status: true, isDeleted: true, calibrationDueAt: true, calibrationFrequencyDays: true } });
    if (!e || e.isDeleted) throw refuse('INSTRUMENT_NOT_FOUND', 'The instrument was not found.');
    if (e.status !== 'ACTIVE') throw refuse('INSTRUMENT_NOT_IN_SERVICE', `Instrument ${e.code} is not in service (${e.status}).`);
    if (!e.calibrationDueAt && e.calibrationFrequencyDays) throw refuse('INSTRUMENT_NOT_CALIBRATED', `Instrument ${e.code} has no calibration on record. Record its calibration before using it.`);
    if (e.calibrationDueAt && e.calibrationDueAt < new Date()) throw refuse('INSTRUMENT_CALIBRATION_OVERDUE', `Calibration of instrument ${e.code} is overdue.`);
  }
};

// ── L2: resolve the effective spec version for a sample ──────────────────────
const effectiveSpecVersion = async (productId: string | null, stage = 'RELEASE') => {
  if (!productId) return null;
  const candidates = await prisma.specVersion.findMany({
    where: { productId, status: 'APPROVED', isDeleted: false },
    include: { lines: { orderBy: { sequence: 'asc' } } },
    orderBy: { version: 'desc' },
  });
  return candidates.find((c) => c.stage === stage) ?? candidates[0] ?? null;
};

type SpecLine = { id: string; name: string; unit: string | null; minValue: number | null; maxValue: number | null; decimals: number | null; alertMin: number | null; alertMax: number | null };
const matchLine = (lines: SpecLine[], analyteName: string) =>
  lines.find((l) => l.name.trim().toLowerCase() === analyteName.trim().toLowerCase()) ?? null;

/** L2 — assign tests to a sample and pre-create their analyte result rows. */
export const assignTests = async (sampleId: string, input: AssignTestsInput, userId?: string) => {
  const sample = await prisma.sample.findFirst({ where: { id: sampleId, isDeleted: false } });
  if (!sample) throw NotFound('Sample not found');

  // Resolve the test-definition ids to assign.
  let testDefIds = input.test_definition_ids ?? [];
  const panelId = input.panel_id ?? (input.from_product ? await productDefaultPanel(sample.productId) : null);
  if (panelId) {
    const items = await prisma.testPanelItem.findMany({ where: { panelId }, orderBy: { sequence: 'asc' } });
    testDefIds = [...new Set([...testDefIds, ...items.map((i) => i.testDefinitionId)])];
  }
  if (!testDefIds.length) throw BadRequest('No tests to assign (provide test_definition_ids, panel_id, or a product with a default panel)');

  const defs = await prisma.testDefinition.findMany({ where: { id: { in: testDefIds }, isDeleted: false }, include: { analytes: { orderBy: { sequence: 'asc' } } } });
  const spec = await effectiveSpecVersion(sample.productId);
  const lines = (spec?.lines ?? []) as unknown as SpecLine[];

  // A whole panel can be many tests × analytes; against a remote DB the per-row
  // round-trips can exceed Prisma's default 5s interactive-transaction window, so
  // give it more headroom (the work is bounded by the panel size).
  const created = await prisma.$transaction(async (tx) => {
    const out: string[] = [];
    for (const def of defs) {
      const st = await tx.sampleTest.create({
        data: {
          sampleId, testDefinitionId: def.id, testName: def.name,
          specVersionId: spec?.id ?? null, status: 'PENDING', createdById: userId ?? null,
          results: {
            create: def.analytes.map((a) => {
              const line = matchLine(lines, a.name);
              return {
                analyteName: a.name, unit: a.unit ?? line?.unit ?? null, specLineId: line?.id ?? null,
                minValue: line?.minValue ?? null, maxValue: line?.maxValue ?? null,
                alertMin: line?.alertMin ?? null, alertMax: line?.alertMax ?? null,
                decimals: a.decimals ?? line?.decimals ?? null, calculation: a.calculation ?? null,
                evaluation: 'PENDING', enteredById: null,
              };
            }),
          },
        },
      });
      out.push(st.id);
    }
    return out;
  }, { timeout: 30_000, maxWait: 10_000 });

  if (spec && sample.specVersionId !== spec.id) await prisma.sample.update({ where: { id: sampleId }, data: { specVersionId: spec.id } });
  await writeTrail({ entityType: 'Sample', entityId: sampleId, action: 'UPDATE', field: 'tests', newValue: `Assigned ${created.length} test(s)` }, userId);
  return { assigned: created.length, spec_version: spec ? { id: spec.id, code: spec.code, name: spec.name } : null };
};

const productDefaultPanel = async (productId: string | null) => {
  if (!productId) return null;
  const p = await prisma.product.findUnique({ where: { id: productId }, select: { defaultPanelId: true } });
  return p?.defaultPanelId ?? null;
};

/** At sample login: attach the product's default panel, when the product has one with tests in it. */
export const assignProductPanel = async (sampleId: string, userId?: string) => {
  const s = await prisma.sample.findUnique({ where: { id: sampleId }, select: { productId: true } });
  const panelId = await productDefaultPanel(s?.productId ?? null);
  if (panelId && (await prisma.testPanelItem.count({ where: { panelId } })) > 0) await assignTests(sampleId, { panel_id: panelId }, userId);
};

// ── serialization ────────────────────────────────────────────────────────────
// Pull the test definition's method/technique + the assigned instrument so the
// analyst worksheet can show what the test is and how to run it (not just a grid).
const testInclude = {
  results: { include: { specLine: { select: { textCriteria: true } } } },
  testDefinition: { select: { technique: true, description: true, methodId: true, method: { select: { name: true, sopRef: true } } } },
  instrument: { select: { code: true, name: true } },
} satisfies Prisma.SampleTestInclude;
type STRow = Prisma.SampleTestGetPayload<{ include: typeof testInclude }>;

const serializeResult = (r: STRow['results'][number]) => ({
  id: r.id, analyte_name: r.analyteName, unit: r.unit, numeric_value: r.numericValue, text_value: r.textValue,
  evaluation: r.evaluation, is_out_of_spec: r.isOutOfSpec, min_value: r.minValue, max_value: r.maxValue, text_criteria: r.specLine?.textCriteria ?? null,
  alert_min: r.alertMin, alert_max: r.alertMax, decimals: r.decimals, calculation: r.calculation, calc_record: r.calcRecord ?? null, entered_at: r.enteredAt,
});
const serializeTest = (t: STRow, extra: Record<string, unknown> = {}) => ({
  id: t.id, sample_id: t.sampleId, test_definition_id: t.testDefinitionId, test_name: t.testName,
  spec_version_id: t.specVersionId, worklist_id: t.worklistId, status: t.status, overall_result: t.overallResult,
  analyst_name: t.analystName, instrument_id: t.instrumentId, started_at: t.startedAt, completed_at: t.completedAt,
  review_status: t.reviewStatus, reviewed_by_id: t.reviewedById, reviewed_at: t.reviewedAt,
  // method / execution context
  technique: t.testDefinition?.technique ?? null,
  method_id: t.testDefinition?.methodId ?? null,
  method_name: t.testDefinition?.method?.name ?? null,
  sop_ref: t.testDefinition?.method?.sopRef ?? null,
  guidance: t.testDefinition?.description ?? null,
  instrument_name: t.instrument ? `${t.instrument.code} — ${t.instrument.name}` : null,
  results: t.results.map(serializeResult), created_at: t.createdAt, ...extra,
});

export const getSampleTest = async (id: string) => {
  const t = await prisma.sampleTest.findUnique({ where: { id }, include: testInclude });
  if (!t) throw NotFound('Sample test not found');
  return serializeTest(t);
};

export const listSampleTests = async (q: ListSampleTestQuery) => {
  const where: Prisma.SampleTestWhereInput = {};
  if (q.sample_id) where.sampleId = q.sample_id;
  if (q.worklist_id) where.worklistId = q.worklist_id;
  if (q.unassigned) where.worklistId = null;
  if (q.status) where.status = q.status;
  if (q.review_status) where.reviewStatus = q.review_status;
  const rows = await prisma.sampleTest.findMany({ where, include: testInclude, orderBy: { createdAt: 'desc' }, take: q.page_size ?? 200 });
  return { data: rows.map((t) => serializeTest(t)) };
};

export const getTestsForSample = async (sampleId: string) => {
  const rows = await prisma.sampleTest.findMany({ where: { sampleId }, include: testInclude, orderBy: { createdAt: 'asc' } });
  return { data: rows.map((t) => serializeTest(t)) };
};

// ── L3: start a test (PENDING → IN_PROGRESS) — explicit "run" step ───────────
export const startTest = async (sampleTestId: string, input: StartTestInput, userId?: string) => {
  const test = await prisma.sampleTest.findUnique({ where: { id: sampleTestId } });
  if (!test) throw NotFound('Sample test not found');
  if (test.status !== 'PENDING') throw BadRequest('Test has already been started');
  const instrumentId = await instrumentFor(test, input.instrument_id);
  await assertTestCanStart(sampleTestId, userId, instrumentId);
  await prisma.sampleTest.update({
    where: { id: sampleTestId },
    data: {
      status: 'IN_PROGRESS',
      startedAt: new Date(),
      analystId: userId ?? test.analystId,
      analystName: input.analyst_name ?? test.analystName ?? (userId ? await actorName(userId) : null),
      instrumentId,
    },
  });
  await writeTrail({ entityType: 'SampleTest', entityId: sampleTestId, action: 'TRANSITION', field: 'status', oldValue: 'PENDING', newValue: 'IN_PROGRESS' }, userId);
  await syncSampleStatus(test.sampleId, userId);
  if (instrumentId) await logTestUse(instrumentId, { id: sampleTestId, testName: test.testName }, userId);
  return getSampleTest(sampleTestId);
};

// ── L3: result entry + auto evaluation ───────────────────────────────────────
const sameValue = (aN: number | null, aT: string | null, bN: number | null, bT: string | null) => aN === bN && (aT ?? '') === (bT ?? '');

export const enterResults = async (sampleTestId: string, input: EnterResultsInput, userId?: string, calc?: Map<string, CalcRecord>) => {
  const test = await prisma.sampleTest.findUnique({ where: { id: sampleTestId }, include: { results: { include: { specLine: { select: { textCriteria: true } } } }, testDefinition: { select: { methodId: true } } } });
  if (!test) throw NotFound('Sample test not found');
  if (test.reviewStatus === 'APPROVED') throw BadRequest('Reviewed tests are locked');
  if (test.status === 'CANCELLED') throw BadRequest('This test was cancelled');
  // Entering a first result starts the test, so the same gate applies.
  const instrumentId = await instrumentFor(test, input.instrument_id);
  await assertTestCanStart(sampleTestId, userId, instrumentId);
  const byId = new Map(test.results.map((r) => [r.id, r]));
  // Where the method has an approved formula, the number comes from the calculation, never from the keyboard.
  if (!calc && input.results.some((r) => r.numeric_value != null)) {
    const must = await requiredFormula(test.testDefinition?.methodId);
    if (must) throw refuse('FORMULA_REQUIRED', `This method must be calculated with ${must.code} v${must.version}. Enter the raw data in the calculation, not the result.`);
  }

  // A written result with a written limit is judged against it: it can fail like a number can.
  const verdicts = new Map<string, boolean>();
  for (const r of input.results) {
    const e = byId.get(r.result_id);
    const criterion = e?.specLine?.textCriteria?.trim();
    if (!e || !criterion || e.minValue != null || e.maxValue != null || r.numeric_value != null || !r.text_value?.trim()) continue;
    const verdict = textComplies(r.text_value, criterion, r.complies);
    if (verdict == null) throw refuse('COMPLIES_REQUIRED', `Say whether the result for ${e.analyteName} complies with "${criterion}".`);
    verdicts.set(r.result_id, verdict);
  }

  // A value that was already entered may only be replaced with a stated reason,
  // and the value it replaces is kept.
  const changes = input.results.filter((r) => {
    const e = byId.get(r.result_id);
    if (!e) return false;
    const had = e.numericValue != null || (e.textValue != null && e.textValue !== '');
    const verdict = verdicts.get(r.result_id);
    const judgedAnew = verdict === false ? !e.isOutOfSpec : verdict === true ? e.isOutOfSpec : false;
    return had && (judgedAnew || !sameValue(e.numericValue, e.textValue, r.numeric_value ?? null, r.text_value ?? null));
  });
  const changeReason = (input.change_reason ?? '').trim();
  if (changes.length && changeReason.length < SIGN_REASON_MIN) {
    throw refuse('CHANGE_REASON_REQUIRED', `You are changing ${changes.length} result${changes.length === 1 ? '' : 's'} that ${changes.length === 1 ? 'was' : 'were'} already entered. Give a reason of at least ${SIGN_REASON_MIN} characters.`);
  }
  const who = await actorName(userId);

  const oosResultIds: string[] = [];
  const ootResultIds: string[] = [];
  await prisma.$transaction(async (tx) => {
    for (const r of input.results) {
      const existing = byId.get(r.result_id);
      if (!existing) continue;
      const numeric = r.numeric_value ?? null;
      const text = r.text_value ?? null;
      if (changes.some((c) => c.result_id === r.result_id)) {
        await tx.resultRevision.create({ data: { resultId: existing.id, numericValue: existing.numericValue, textValue: existing.textValue, evaluation: existing.evaluation, calcRecord: existing.calcRecord ?? Prisma.DbNull, reason: changeReason, changedById: userId ?? null, changedByName: who } });
      }
      const rec = calc?.get(r.result_id);
      let { evaluation, isOutOfSpec } = evaluateValue(numeric, text, existing.minValue, existing.maxValue, rec ? rec.decimals : existing.decimals, existing.alertMin, existing.alertMax);
      const verdict = verdicts.get(r.result_id);
      if (verdict !== undefined) { evaluation = verdict ? 'PASS' : 'OOS'; isOutOfSpec = !verdict; }
      // staged acceptance rules (dissolution, content uniformity) decide on more than the limit
      if (rec?.complies === false) { evaluation = 'OOS'; isOutOfSpec = true; }
      await tx.result.update({ where: { id: r.result_id }, data: { numericValue: numeric, textValue: text, evaluation, isOutOfSpec,
        calcRecord: rec ? (rec as unknown as Prisma.InputJsonValue) : Prisma.DbNull, calculation: rec ? `${rec.code} v${rec.version}` : existing.calculation, instrumentId: instrumentId ?? existing.instrumentId, enteredById: userId ?? null, enteredAt: new Date() } });
      if (isOutOfSpec) oosResultIds.push(r.result_id);
      else if (evaluation === 'OOT') ootResultIds.push(r.result_id);
    }
    // Recompute test rollup.
    const after = await tx.result.findMany({ where: { sampleTestId } });
    const entered = after.filter((r) => r.numericValue != null || (r.textValue && r.textValue !== ''));
    const anyOos = after.some((r) => r.isOutOfSpec);
    const allEntered = entered.length === after.length && after.length > 0;
    await tx.sampleTest.update({
      where: { id: sampleTestId },
      data: {
        analystName: input.analyst_name ?? test.analystName ?? who, analystId: userId ?? test.analystId,
        instrumentId,
        startedAt: test.startedAt ?? new Date(),
        status: allEntered ? 'COMPLETED' : 'IN_PROGRESS',
        completedAt: allEntered ? new Date() : null,
        overallResult: allEntered ? (anyOos ? 'OOS' : 'PASS') : null,
        // a reworked test goes back to the reviewer
        reviewStatus: 'PENDING', reviewedById: null, reviewedAt: null,
      },
    });
  }, { timeout: 30_000, maxWait: 10_000 });

  await writeTrail({ entityType: 'SampleTest', entityId: sampleTestId, action: 'UPDATE', field: 'results', newValue: oosResultIds.length ? `OOS x${oosResultIds.length}` : changes.length ? `changed x${changes.length}` : 'entered', reason: changes.length ? changeReason : undefined }, userId);
  if (input.instrument_id) await logTestUse(input.instrument_id, { id: sampleTestId, testName: test.testName }, userId);
  await syncSampleStatus(test.sampleId, userId);

  // L4 — auto-raise an investigation for the first breach: OOS first, else a trend (OOT) alert.
  if (oosResultIds.length) {
    await openInvestigation({ sample_id: test.sampleId, sample_test_id: sampleTestId, result_id: oosResultIds[0], title: `OOS — ${test.testName}` }, userId).catch(() => undefined);
  } else if (ootResultIds.length) {
    await openInvestigation({ sample_id: test.sampleId, sample_test_id: sampleTestId, result_id: ootResultIds[0], title: `OOT — ${test.testName}`, kind: 'OOT' }, userId).catch(() => undefined);
  }
  return getSampleTest(sampleTestId);
};

/**
 * Calculate a result from raw data with an approved formula. With `preview`
 * nothing is saved: the analyst sees the steps and the rounded value first.
 */
export const calculateResult = async (resultId: string, input: CalculateInput, userId?: string) => {
  const result = await prisma.result.findUnique({ where: { id: resultId }, include: { specLine: true, sampleTest: { include: { testDefinition: { select: { methodId: true } } } } } });
  if (!result) throw NotFound('Result not found');
  const formula = await prisma.calcFormula.findUnique({ where: { id: input.formula_id } });
  if (!formula) throw NotFound('Formula not found');
  if (formula.status !== 'APPROVED') throw refuse('FORMULA_NOT_APPROVED', `${formula.code} v${formula.version} is ${formula.status.toLowerCase()}. Only an approved formula can be used.`);
  const must = await requiredFormula(result.sampleTest.testDefinition?.methodId);
  if (must && must.id !== formula.id) throw refuse('FORMULA_REQUIRED', `This method must be calculated with ${must.code} v${must.version}.`);
  if (!must && formula.methodIds.length) throw refuse('FORMULA_OTHER_METHOD', `${formula.code} v${formula.version} is approved for other methods only.`);

  let rec: ReturnType<typeof runFormula>;
  try {
    rec = runFormula(asVersion(formula), input.inputs, { decimals: result.decimals, criterion: result.specLine?.textCriteria ?? null, lower: result.minValue, upper: result.maxValue });
  } catch (e) {
    if (e instanceof CalcError) throw refuse('CALC_INPUT_INVALID', e.message);
    throw e;
  }
  const { nextStage, ...record } = rec;
  const preview = evaluateValue(record.rounded, null, result.minValue, result.maxValue, record.decimals, result.alertMin, result.alertMax);
  const outcome = { record, next_stage: nextStage ?? null, evaluation: record.complies === false ? 'OOS' : preview.evaluation };
  if (input.preview) return { saved: false, ...outcome };
  if (nextStage) throw refuse('NEXT_STAGE_REQUIRED', nextStage);
  const test = await enterResults(result.sampleTestId, { results: [{ result_id: resultId, numeric_value: record.rounded }], instrument_id: input.instrument_id, change_reason: input.change_reason }, userId, new Map([[resultId, record]]));
  return { saved: true, ...outcome, test };
};

/** Earlier values of a test's results, newest first. */
export const getResultHistory = async (sampleTestId: string) => {
  const rows = await prisma.resultRevision.findMany({ where: { result: { sampleTestId } }, include: { result: { select: { analyteName: true, unit: true } } }, orderBy: { changedAt: 'desc' } });
  return { data: rows.map((r) => ({ id: r.id, result_id: r.resultId, analyte_name: r.result.analyteName, unit: r.result.unit, numeric_value: r.numericValue, text_value: r.textValue, evaluation: r.evaluation, calc_record: r.calcRecord ?? null, reason: r.reason, changed_by: r.changedByName, changed_at: r.changedAt })) };
};

// ── L3: second-person e-signed review ────────────────────────────────────────
export const reviewTest = async (sampleTestId: string, input: ReviewTestInput, userId?: string) => {
  const test = await prisma.sampleTest.findUnique({ where: { id: sampleTestId } });
  if (!test) throw NotFound('Sample test not found');
  if (test.status !== 'COMPLETED') throw refuse('TEST_NOT_COMPLETE', test.status === 'REVIEWED' ? 'This test is already reviewed.' : 'Only a completed test can be reviewed.');
  assertOtherPerson(userId, [test.analystId], 'REVIEWER_IS_ANALYST', 'Second-person review: the analyst cannot review their own test.');
  const reason = input.reason ?? input.remarks;
  const approved = input.decision === 'APPROVED';
  // A test run on an instrument is approved against its raw data, so the data must be on the record.
  if (approved && test.instrumentId && !(await hasRawData('SampleTest', sampleTestId))) {
    throw refuse('RAW_DATA_REQUIRED', 'Attach the raw data of this instrument run before the test is approved.');
  }
  const signer = await verifySigner({ credential: input.credential, reason }, userId);
  // A rejected test goes back to the analyst for rework; the entered values stay
  // and any change to them then needs a reason.
  await prisma.sampleTest.update({
    where: { id: sampleTestId },
    data: approved
      ? { reviewStatus: 'APPROVED', reviewedById: signer.userId, reviewedAt: new Date(), status: 'REVIEWED' }
      : { reviewStatus: 'REJECTED', reviewedById: signer.userId, reviewedAt: new Date(), status: 'IN_PROGRESS', completedAt: null },
  });
  await commitSignature({ entityType: 'SampleTest', entityId: sampleTestId, meaning: `Test review: ${input.decision}`, reason }, signer);
  await writeTrail({ entityType: 'SampleTest', entityId: sampleTestId, action: 'TRANSITION', field: 'reviewStatus', newValue: input.decision, reason: reason ?? undefined }, userId);
  await syncSampleStatus(test.sampleId, userId);
  return getSampleTest(sampleTestId);
};

// ── L5: e-signed sample disposition ──────────────────────────────────────────
export const disposeSample = async (sampleId: string, input: DisposeSampleInput, userId?: string) => {
  const sample = await prisma.sample.findFirst({ where: { id: sampleId, isDeleted: false }, include: { sampleTests: true, oosInvestigations: { where: { status: { not: 'CLOSED' } }, select: { code: true } } } });
  if (!sample) throw NotFound('Sample not found');
  if (sample.disposition) throw BadRequest(`Sample already ${sample.disposition}`);
  const live = sample.sampleTests.filter((t) => t.status !== 'CANCELLED');
  if (input.disposition === 'RELEASED') {
    if (!live.length) throw refuse('NO_TESTS', 'No tests to release against.');
    const unreviewed = live.filter((t) => t.reviewStatus !== 'APPROVED');
    if (unreviewed.length) throw refuse('TESTS_NOT_REVIEWED', `${unreviewed.length} test(s) not yet review-approved.`);
    const failed = live.filter((t) => t.overallResult === 'OOS' || t.overallResult === 'FAIL');
    if (failed.length) throw refuse('OOS_RESULTS_PRESENT', 'Cannot release: out-of-specification results present.');
    if (sample.oosInvestigations.length) throw refuse('INVESTIGATION_OPEN', `Cannot release: investigation ${sample.oosInvestigations.map((o) => o.code).join(', ')} is still open.`);
  }
  // Second person: the sample is not dispositioned by an analyst who tested it.
  assertSecondPerson(userId, live.map((t) => t.analystId), `${input.disposition === 'RELEASED' ? 'release' : 'reject'} this sample`, 'tested it');
  const signer = await verifySigner({ credential: input.credential, reason: input.reason, entityType: 'Sample', entityId: sampleId, meaning: `Sample disposition: ${input.disposition}` }, userId);
  // The disposition and its signature are saved together.
  await signedChange(
    { entityType: 'Sample', entityId: sampleId, meaning: `Sample disposition: ${input.disposition}`, reason: input.reason },
    signer,
    (tx) => tx.sample.update({
      where: { id: sampleId },
      data: {
        disposition: input.disposition, status: input.disposition === 'RELEASED' ? 'RELEASED' : 'REJECTED',
        releasedById: signer.userId, releasedAt: new Date(), reviewedById: signer.userId, reviewedAt: new Date(), remarks: input.reason ?? sample.remarks,
      },
    }),
  );
  await writeTrail({ entityType: 'Sample', entityId: sampleId, action: 'TRANSITION', field: 'disposition', newValue: input.disposition, reason: input.reason ?? undefined }, userId);
  return prisma.sample.findUnique({ where: { id: sampleId } }).then((s) => ({ id: s!.id, sample_number: s!.sampleNumber, status: s!.status, disposition: s!.disposition }));
};

// ── L3: worklists / batches ──────────────────────────────────────────────────
const nextWorklistCode = () => nextNumber('WL', { perYear: true, existing: async (p) => (await prisma.worklist.findMany({ where: { code: { startsWith: p } }, select: { code: true } })).map((c) => c.code) });
const serializeWorklist = (w: Prisma.WorklistGetPayload<object>, tests = 0) => ({
  id: w.id, code: w.code, name: w.name, status: w.status, analyst_name: w.analystName, instrument_id: w.instrumentId,
  system_suitability: w.systemSuitability, notes: w.notes, test_count: tests, created_at: w.createdAt, updated_at: w.updatedAt,
});

export const listWorklists = async (q: ListWorklistQuery) => {
  const where: Prisma.WorklistWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.search) where.OR = [{ code: { contains: q.search, mode: 'insensitive' } }, { name: { contains: q.search, mode: 'insensitive' } }];
  const rows = await prisma.worklist.findMany({ where, orderBy: { createdAt: 'desc' }, include: { _count: { select: { tests: true } } } });
  const ids = [...new Set(rows.flatMap((w) => (w.instrumentId ? [w.instrumentId] : [])))];
  const instruments = new Map((ids.length ? await prisma.equipment.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } }) : []).map((e) => [e.id, `${e.code} — ${e.name}`]));
  return { data: rows.map((w) => ({ ...serializeWorklist(w, w._count.tests), instrument_name: w.instrumentId ? instruments.get(w.instrumentId) ?? w.instrumentId : null })) };
};

/** What people read for a worklist's instrument: code and name, or the text typed on older worklists. */
const instrumentLabel = async (id: string | null) => {
  if (!id) return null;
  const e = await prisma.equipment.findUnique({ where: { id }, select: { code: true, name: true } });
  return e ? `${e.code} — ${e.name}` : id;
};

export const getWorklist = async (id: string) => {
  const w = await prisma.worklist.findFirst({ where: { id, isDeleted: false } });
  if (!w) throw NotFound('Worklist not found');
  const tests = await prisma.sampleTest.findMany({ where: { worklistId: id }, include: testInclude });
  const sampleIds = [...new Set(tests.map((t) => t.sampleId))];
  const samples = sampleIds.length ? await prisma.sample.findMany({ where: { id: { in: sampleIds } }, select: { id: true, sampleNumber: true, productName: true } }) : [];
  const sm = new Map(samples.map((s) => [s.id, s]));
  return { ...serializeWorklist(w, tests.length), instrument_name: await instrumentLabel(w.instrumentId), tests: tests.map((t) => serializeTest(t, { sample_number: sm.get(t.sampleId)?.sampleNumber ?? null, product_name: sm.get(t.sampleId)?.productName ?? null })) };
};

export const createWorklist = async (input: WorklistUpsertInput, userId?: string) => {
  const code = await nextWorklistCode();
  const w = await prisma.worklist.create({ data: { code, name: input.name, analystName: input.analyst_name ?? null, instrumentId: input.instrument_id ?? null, notes: input.notes ?? null, createdById: userId ?? null } });
  if (input.sample_test_ids?.length) await prisma.sampleTest.updateMany({ where: { id: { in: input.sample_test_ids } }, data: { worklistId: w.id } });
  await writeTrail({ entityType: 'Worklist', entityId: w.id, action: 'CREATE', newValue: code }, userId);
  return getWorklist(w.id);
};

export const updateWorklist = async (id: string, input: WorklistUpsertInput, userId?: string) => {
  const w = await prisma.worklist.findFirst({ where: { id, isDeleted: false } });
  if (!w) throw NotFound('Worklist not found');
  await prisma.worklist.update({ where: { id }, data: { name: input.name ?? w.name, analystName: input.analyst_name ?? w.analystName, instrumentId: input.instrument_id ?? w.instrumentId, systemSuitability: input.system_suitability ?? w.systemSuitability, notes: input.notes ?? w.notes, status: input.status ?? w.status } });
  if (input.sample_test_ids) await prisma.sampleTest.updateMany({ where: { id: { in: input.sample_test_ids } }, data: { worklistId: id } });
  await writeTrail({ entityType: 'Worklist', entityId: id, action: 'UPDATE' }, userId);
  return getWorklist(id);
};

export const removeTestFromWorklist = async (sampleTestId: string, userId?: string) => {
  await prisma.sampleTest.update({ where: { id: sampleTestId }, data: { worklistId: null } });
  await writeTrail({ entityType: 'SampleTest', entityId: sampleTestId, action: 'UPDATE', field: 'worklist', newValue: 'removed' }, userId);
};

export const closeWorklist = async (id: string, userId?: string) => {
  const w = await prisma.worklist.findFirst({ where: { id, isDeleted: false } });
  if (!w) throw NotFound('Worklist not found');
  await prisma.worklist.update({ where: { id }, data: { status: 'CLOSED' } });
  await writeTrail({ entityType: 'Worklist', entityId: id, action: 'UPDATE', field: 'status', newValue: 'CLOSED' }, userId);
  return getWorklist(id);
};
