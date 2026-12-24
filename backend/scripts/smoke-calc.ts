/** Checks of the calculation engine and formula control:  npx tsx scripts/smoke-calc.ts
 *  The engine checks are pure. The service checks create "SMOKE" rows and remove
 *  them at the end (audit-trail and signature rows stay, as they must). They are
 *  skipped if the database already holds a CALC-ASSAY or CALC-KF formula, so a real
 *  approved formula is never retired by this script. */
import { prisma, prismaBase } from '../src/lib/prisma';
import { SMOKE_PASSWORD, SMOKE_USER_A, SMOKE_USER_B } from './smoke-env';
import { CalcError, calculate, cleanInputs, reportingDecimals, roundHalfUp, runFormula } from '../src/lib/lims-calc';
import { registerSample } from '../src/modules/sample/sample.service';
import * as st from '../src/modules/sample-testing/sample-testing.service';
import * as cf from '../src/modules/calc-formula/calc-formula.service';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' -> ' + extra}`); };
const code = async (fn: () => Promise<unknown>): Promise<string> => {
  try { await fn(); return 'NO_ERROR'; } catch (e) { return ((e as { details?: { code?: string } }).details?.code) ?? (e as Error).message; }
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const calcErr = (fn: () => unknown) => { try { fn(); return false; } catch (e) { return e instanceof CalcError; } };

const ASSAY = { stdAreas: [1000, 1000], stdWeight: 50, stdVolume: 100, potency: 99.5, sampleAreas: [980, 990], sampleWeight: 50, sampleVolume: 100 };
const DISS = { q: 80, stdAreas: [1000], stdWeight: 10, stdVolume: 100, potency: 100, medium: 900, factor: 1, labelClaim: 100 };

const engine = () => {
  ok('1.005 rounds half up to 1.01', roundHalfUp(1.005, 2) === 1.01, String(roundHalfUp(1.005, 2)));
  ok('2.5 → 3, −2.5 → −3, 0.125 → 0.13', roundHalfUp(2.5, 0) === 3 && roundHalfUp(-2.5, 0) === -3 && roundHalfUp(0.125, 2) === 0.13);
  ok('reporting decimals read from "NLT 95.0 %"', reportingDecimals({ criterion: 'NLT 95.0 %', lower: 95 }) === 1);
  ok('reporting decimals: the stated decimals win', reportingDecimals({ decimals: 2, criterion: 'NLT 95.0 %', lower: 95 }) === 2);
  const a = calculate('assay', cleanInputs('assay', ASSAY));
  ok('assay by external standard = 98.0075 %', near(a.value, 98.0075), String(a.value));
  const dried = calculate('assay', cleanInputs('assay', { ...ASSAY, moisture: 2 }));
  ok('assay on the dried basis divides by (100 − M)', near(dried.value, 98.0075 * 100 / 98), String(dried.value));
  const dil = calculate('assay', cleanInputs('assay', { ...ASSAY, stdAliquot: 5, stdVolume2: 50, sampleAliquot: 5, sampleVolume2: 50 }));
  ok('equal second dilutions on both sides cancel', near(dil.value, 98.0075), String(dil.value));
  ok('half a second dilution is refused', calcErr(() => calculate('assay', cleanInputs('assay', { ...ASSAY, stdAliquot: 5 }))));
  ok('a missing required input is refused', calcErr(() => cleanInputs('assay', { ...ASSAY, stdWeight: undefined })));
  ok('a negative weight is refused', calcErr(() => cleanInputs('assay', { ...ASSAY, sampleWeight: -1 })));
  ok('unknown inputs are dropped', !('hack' in cleanInputs('assay', { ...ASSAY, hack: 1 })));
  const kf = calculate('water_kf', cleanInputs('water_kf', { factor: 5, blank: 0, titrations: [{ volume: 2, weight: 500 }, { volume: 2.2, weight: 500 }] }));
  ok('Karl Fischer mean of 2.0 % and 2.2 % = 2.1 %', near(kf.value, 2.1), String(kf.value));
  ok('Karl Fischer: reagent below the blank is refused', calcErr(() => calculate('water_kf', cleanInputs('water_kf', { factor: 5, blank: 3, titrations: [{ volume: 2, weight: 500 }] }))));
  const lod = calculate('loss_on_drying', cleanInputs('loss_on_drying', { weighings: [{ w1: 10, w2: 11, w3: 10.95 }] }));
  ok('loss on drying = 5 %', near(lod.value, 5), String(lod.value));
  ok('loss on drying: W3 above W2 is refused', calcErr(() => calculate('loss_on_drying', cleanInputs('loss_on_drying', { weighings: [{ w1: 10, w2: 11, w3: 11.5 }] }))));
  const rs = calculate('related_substances', cleanInputs('related_substances', { report: 'total', stdAreas: [1000], stdConc: 0.001, potency: 100, testConc: 1, impurities: [{ name: 'A', area: 2000, rrf: 1 }, { name: 'B', area: 400, rrf: 1 }, { name: 'C', area: 1000, rrf: 2 }] }));
  // A = 0.2 %, B = 0.04 % (below the 0.05 % threshold, not counted), C = 0.05 %
  ok('related substances: total leaves out peaks below the reporting threshold', near(rs.value, 0.25), String(rs.value));
  const single = calculate('related_substances', cleanInputs('related_substances', { report: 'single', stdAreas: [1000], stdConc: 0.001, potency: 100, testConc: 1, impurities: [{ name: 'A', area: 2000, rrf: 1 }, { name: 'B', area: 400, rrf: 1 }] }));
  ok('related substances: largest single impurity', near(single.value, 0.2), String(single.value));
  const d1 = calculate('dissolution', cleanInputs('dissolution', { ...DISS, unitAreas: [1000, 1000, 1000, 1000, 1000, 1000] }));
  ok('dissolution stage 1: six units at 90 % meet Q + 5', near(d1.value, 90) && d1.complies === true && !d1.nextStage, JSON.stringify(d1));
  const d1f = calculate('dissolution', cleanInputs('dissolution', { ...DISS, unitAreas: [1000, 1000, 1000, 1000, 1000, 900] }));
  ok('dissolution stage 1: one unit at 81 % asks for stage 2', d1f.complies === false && !!d1f.nextStage);
  const d2 = calculate('dissolution', cleanInputs('dissolution', { ...DISS, unitAreas: [...Array(11).fill(1000), 900] }));
  ok('dissolution stage 2: mean ≥ Q and none below Q − 15 complies', d2.complies === true, JSON.stringify(d2.stage));
  const d3 = calculate('dissolution', cleanInputs('dissolution', { ...DISS, unitAreas: [...Array(23).fill(1000), 600] }));
  ok('dissolution stage 3: a unit below Q − 25 fails, with no further stage', d3.complies === false && !d3.nextStage);
  ok('dissolution: 7 units is refused', calcErr(() => cleanInputs('dissolution', { ...DISS, unitAreas: Array(7).fill(1000) })));
  const cu = calculate('content_uniformity', cleanInputs('content_uniformity', { target: 100, contents: Array(10).fill(100) }));
  ok('content uniformity: ten identical units give AV 0', near(cu.value, 0) && cu.complies === true);
  const cu2 = calculate('content_uniformity', cleanInputs('content_uniformity', { target: 100, contents: [85, 115, 85, 115, 85, 115, 85, 115, 85, 115] }));
  // X = 100, s = 15.811…, AV = 2.4 × s = 37.9 > L1
  ok('content uniformity: wide spread exceeds L1 and asks for 30 units', near(cu2.value, 2.4 * Math.sqrt(2250 / 9)) && cu2.complies === false && !!cu2.nextStage, String(cu2.value));
  const r = runFormula({ id: 'x', code: 'CALC-ASSAY', name: 'Assay', version: 1, kind: 'assay', constants: {} }, ASSAY, { decimals: 1, lower: 90, upper: 110 });
  ok('runFormula keeps the unrounded value and rounds once at the end', near(r.unrounded, 98.0075) && r.rounded === 98 && r.decimals === 1);
  ok('dissolution Q must be the specification limit', calcErr(() => runFormula({ id: 'x', code: 'CALC-DISS', name: 'd', version: 1, kind: 'dissolution', constants: {} }, { ...DISS, q: 70, unitAreas: Array(6).fill(1000) }, { lower: 80 })));
};

const service = async () => {
  if (await prisma.calcFormula.count({ where: { code: { in: ['CALC-ASSAY', 'CALC-KF'] } } })) { console.log('SKIP service checks: CALC-ASSAY / CALC-KF formulas already exist'); return; }
  const A = await prisma.user.findUniqueOrThrow({ where: { email: SMOKE_USER_A }, select: { id: true } });
  const B = await prisma.user.findUniqueOrThrow({ where: { email: SMOKE_USER_B }, select: { id: true } });
  const sig = { credential: SMOKE_PASSWORD, reason: 'Smoke test of the signed step' };
  const tag = `SMOKE-${Date.now()}`;
  const method = await prismaBase.testMethod.create({ data: { code: `${tag}-M`, name: `${tag} assay`, technique: 'HPLC' } });
  const td = await prismaBase.testDefinition.create({ data: { code: `${tag}-TD`, name: `${tag} Assay`, methodId: method.id, status: 'APPROVED', analytes: { create: [{ name: 'Assay', unit: '%', decimals: 1 }] } } });
  const product = await prismaBase.product.create({ data: { code: `${tag}-P`, name: `${tag} Tablets`, materialType: 'FP' } });
  const spec = await prismaBase.specVersion.create({ data: { code: `${tag}-SV`, productId: product.id, name: `${tag} release`, status: 'APPROVED', lines: { create: [{ name: 'Assay', unit: '%', minValue: 98.5, maxValue: 101.5, decimals: 1, testDefinitionId: td.id }] } } });
  let sampleId = '';
  try {
    ok('a constant outside its range is refused', (await code(() => cf.create({ kind: 'related_substances', constants: { threshold: 5 }, change_note: 'Threshold far too high' }, A.id))) === 'CONSTANT_OUT_OF_RANGE');
    const f1 = await cf.create({ kind: 'assay', method_ids: [method.id], change_note: 'First version for the smoke test' }, A.id);
    ok('new formula is a draft, version 1', f1.status === 'DRAFT' && f1.version === 1 && f1.code === 'CALC-ASSAY');
    ok('a second draft of the same formula is refused', (await code(() => cf.create({ kind: 'assay', change_note: 'Another draft while one is open' }, A.id))) === 'DRAFT_EXISTS');
    ok('the author cannot approve the formula', (await code(() => cf.approve(f1.id, sig, A.id))) === 'APPROVER_IS_AUTHOR');
    ok('approval needs a signature', (await code(() => cf.approve(f1.id, {}, B.id))) === 'SIGNATURE_REQUIRED');

    const s = await registerSample({ product_name: product.name, product_id: product.id, sample_type: 'Finished Product' }, A.id);
    sampleId = s.id;
    await st.assignTests(s.id, { test_definition_ids: [td.id] }, A.id);
    const test = (await st.getTestsForSample(s.id)).data[0];
    const rid = test.results[0].id;
    ok('test carries the spec limits', test.results[0].min_value === 98.5, JSON.stringify(test.results[0]));
    ok('a draft formula cannot be used', (await code(() => st.calculateResult(rid, { formula_id: f1.id, inputs: ASSAY }, A.id))) === 'FORMULA_NOT_APPROVED');

    const ap = await cf.approve(f1.id, sig, B.id);
    ok('second person approves the formula', ap.status === 'APPROVED' && !!ap.approved_at);
    ok('a result cannot be typed when the method has a formula', (await code(() => st.enterResults(test.id, { results: [{ result_id: rid, numeric_value: 99.9 }] }, A.id))) === 'FORMULA_REQUIRED');
    ok('invalid raw data is refused', (await code(() => st.calculateResult(rid, { formula_id: f1.id, inputs: { ...ASSAY, stdWeight: 0 } }, A.id))) === 'CALC_INPUT_INVALID');

    const pv = await st.calculateResult(rid, { formula_id: f1.id, inputs: ASSAY, preview: true }, A.id);
    const untouched = await prisma.result.findUniqueOrThrow({ where: { id: rid } });
    ok('preview shows 98.0 (OOS against 98.5–101.5) and saves nothing', pv.saved === false && pv.record.rounded === 98 && pv.evaluation === 'OOS' && untouched.numericValue == null, JSON.stringify(pv));

    const good = { ...ASSAY, sampleAreas: [1000, 1010] }; // 1005/1000 × 99.5 = 99.9975 → 100.0
    const sv = await st.calculateResult(rid, { formula_id: f1.id, inputs: good }, A.id);
    const row = await prisma.result.findUniqueOrThrow({ where: { id: rid } });
    const rec = row.calcRecord as { unrounded: number; rounded: number; inputs: { sampleAreas: number[] }; version: number } | null;
    ok('calculated result saved: 100.0, PASS', sv.saved === true && row.numericValue === 100 && row.evaluation === 'PASS', JSON.stringify({ n: row.numericValue, e: row.evaluation }));
    ok('result keeps formula version, raw inputs and the unrounded value', !!rec && rec.version === 1 && near(rec.unrounded, 99.9975) && rec.inputs.sampleAreas[1] === 1010 && row.calculation === 'CALC-ASSAY v1');

    ok('recalculating a saved result needs a reason', (await code(() => st.calculateResult(rid, { formula_id: f1.id, inputs: { ...good, sampleAreas: [1000, 1012] } }, A.id))) === 'CHANGE_REASON_REQUIRED');
    await st.calculateResult(rid, { formula_id: f1.id, inputs: { ...good, sampleAreas: [990, 990] }, change_reason: 'Second injection re-integrated per SOP' }, A.id);
    const hist = (await st.getResultHistory(test.id)).data;
    ok('the replaced calculation is kept in the history', hist.length === 1 && hist[0].numeric_value === 100 && !!hist[0].calc_record, JSON.stringify(hist[0] ?? null));
    const after = await prisma.result.findUniqueOrThrow({ where: { id: rid } });
    ok('98.5 exactly passes after rounding (98.505 → 98.5)', after.numericValue === 98.5 && after.evaluation === 'PASS', JSON.stringify({ n: after.numericValue, e: after.evaluation }));

    const kf = await cf.create({ kind: 'water_kf', method_ids: [method.id], change_note: 'Bound to the same method on purpose' }, A.id);
    ok('two formulas cannot both be required for one method', (await code(() => cf.approve(kf.id, sig, B.id))) === 'METHOD_HAS_FORMULA');

    const f2 = await cf.create({ kind: 'assay', method_ids: [method.id], change_note: 'Second version for the smoke test' }, A.id);
    await cf.approve(f2.id, sig, B.id);
    const old = await cf.get(f1.id);
    ok('approving version 2 retires version 1', f2.version === 2 && old.status === 'RETIRED');
    ok('the retired version can no longer be used', (await code(() => st.calculateResult(rid, { formula_id: f1.id, inputs: good, change_reason: 'Trying the retired version' }, A.id))) === 'FORMULA_NOT_APPROVED');
    ok('retiring needs a signature', (await code(() => cf.retire(f2.id, {}, B.id))) === 'SIGNATURE_REQUIRED');
  } finally {
    if (sampleId) {
      await prismaBase.oosInvestigation.deleteMany({ where: { sampleId } });
      await prismaBase.sample.deleteMany({ where: { id: sampleId } });
    }
    await prismaBase.calcFormula.deleteMany({ where: { OR: [{ methodIds: { has: method.id } }, { changeNote: { contains: 'smoke test' } }] } });
    await prismaBase.specVersion.delete({ where: { id: spec.id } });
    await prismaBase.product.delete({ where: { id: product.id } });
    await prismaBase.testDefinition.delete({ where: { id: td.id } });
    await prismaBase.testMethod.delete({ where: { id: method.id } });
  }
};

const main = async () => {
  engine();
  await service();
  console.log(`\n${pass} passed, ${fail} failed`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
};
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
