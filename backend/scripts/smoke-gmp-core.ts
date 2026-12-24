/** Service-level check of the GMP core rules:  npx tsx scripts/smoke-gmp-core.ts
 *  Creates "SMOKE" master data, a batch and samples, walks them through testing,
 *  review, CoA, batch release and retention, and removes its rows at the end
 *  (audit-trail and signature rows stay, as they must). */
import { prisma, prismaBase } from '../src/lib/prisma';
import { SMOKE_PASSWORD, SMOKE_USER_A, SMOKE_USER_B } from './smoke-env';
import { registerSample, receiveSample, containersToSample } from '../src/modules/sample/sample.service';
import * as st from '../src/modules/sample-testing/sample-testing.service';
import * as oos from '../src/modules/oos/oos.service';
import * as coa from '../src/modules/coa/coa.service';
import * as files from '../src/modules/lims-file/lims-file.service';
import * as rel from '../src/modules/batch-release/batch-release.service';
import * as ret from '../src/modules/retained-sample/retained-sample.service';
import { nextNumber } from '../src/lib/lims-kit';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' -> ' + extra}`); };
const code = async (fn: () => Promise<unknown>): Promise<string> => {
  try { await fn(); return 'NO_ERROR'; } catch (e) { return ((e as { details?: { code?: string } }).details?.code) ?? (e as Error).message; }
};
const d = (days: number) => new Date(Date.now() + days * 864e5);

const main = async () => {
  const A = await prisma.user.findUniqueOrThrow({ where: { email: SMOKE_USER_A }, select: { id: true } });
  const B = await prisma.user.findUniqueOrThrow({ where: { email: SMOKE_USER_B }, select: { id: true } });
  const pw = SMOKE_PASSWORD;
  const sig = { credential: pw, reason: 'Smoke test of the signed step' };
  const tag = `SMOKE-${Date.now()}`;

  // ── setup ──
  const method = await prismaBase.testMethod.create({ data: { code: `${tag}-M`, name: `${tag} assay`, technique: 'HPLC' } });
  const td = await prismaBase.testDefinition.create({ data: { code: `${tag}-TD`, name: `${tag} Assay`, methodId: method.id, status: 'APPROVED', analytes: { create: [{ name: 'Assay', unit: '%', decimals: 1 }] } } });
  const td2 = await prismaBase.testDefinition.create({ data: { code: `${tag}-TD2`, name: `${tag} Description`, status: 'APPROVED', analytes: { create: [{ name: 'Description', dataType: 'TEXT' }] } } });
  const product = await prismaBase.product.create({ data: { code: `${tag}-P`, name: `${tag} Tablets`, materialType: 'FP', markets: 'India', shelfLifeMonths: 24 } });
  const spec = await prismaBase.specVersion.create({ data: { code: `${tag}-SV`, productId: product.id, name: `${tag} release`, status: 'APPROVED', lines: { create: [{ name: 'Assay', unit: '%', minValue: 90, maxValue: 110, alertMin: 95, alertMax: 105, decimals: 1, testDefinitionId: td.id }, { name: 'Description', textCriteria: 'White tablets', testDefinitionId: td2.id }] } } });
  const batch = await prismaBase.batch.create({ data: { batchNo: `${tag}-B1`, productId: product.id, mfgDate: d(-30), expDate: d(600), size: 1000, unit: 'tablets', markets: 'India' } });
  const inst = await prismaBase.equipment.create({ data: { code: `${tag}-EQ`, name: `${tag} HPLC`, calibrationDueAt: d(-1) } });

  // ── numbering ──
  const nums = await Promise.all(Array.from({ length: 6 }, () => nextNumber(`${tag}N`, { perYear: true, existing: async () => ['X-2026-0041', 'X-2026-0007'] })));
  ok('numbering continues from the highest existing number and never repeats', new Set(nums).size === 6 && nums.every((n) => Number(n.slice(-4)) >= 42), nums.join(','));
  ok('sampling plan √n+1 of 25 containers = 6', containersToSample('ROOT_N_PLUS_1', 25) === 6);
  ok('sampling plan caps at containers received', containersToSample('ROOT_N_PLUS_1', 2) === 2);

  // ── sample: A.R. number, receipt ──
  const s1 = await registerSample({ product_name: product.name, product_id: product.id, batch_id: batch.id, sample_type: 'Finished Product', quantity: 60, unit: 'tablets', sampling_plan: 'ROOT_N_PLUS_1', containers_total: 16 }, A.id);
  ok('sample gets an A.R. number AR/FP/<year>/NNNN', /^AR\/FP\/\d{4}\/\d{4}$/.test(s1.ar_number ?? ''), String(s1.ar_number));
  ok('sample stores containers to sample (5 of 16) and a due date', s1.containers_sampled === 5 && !!s1.due_at);
  ok('sampling plan without container count refused', (await code(() => registerSample({ product_name: 'x', sampling_plan: 'ALL' }, A.id))) === 'CONTAINERS_REQUIRED');
  const allYes = ['container', 'seal', 'label', 'quantity', 'storage', 'documents'].map((key) => ({ key, ok: true }));
  ok('receipt with a failed check cannot be plain "accepted"', (await code(() => receiveSample(s1.id, { decision: 'ACCEPTED', checklist: allYes.map((c, i) => ({ ...c, ok: i !== 1 })) }, A.id))) === 'CHECKS_FAILED');
  ok('receipt with a missing check refused', (await code(() => receiveSample(s1.id, { decision: 'ACCEPTED', checklist: allYes.slice(0, 5) }, A.id))) === 'CHECKLIST_INCOMPLETE');
  ok('reject at receipt needs remarks', (await code(() => receiveSample(s1.id, { decision: 'REJECTED', checklist: allYes }, A.id))) === 'REMARKS_REQUIRED');
  const rec = await receiveSample(s1.id, { decision: 'ACCEPTED', checklist: allYes, temperature_c: 22 }, A.id);
  ok('receipt recorded', rec.receipt_status === 'ACCEPTED' && !!rec.receipt_at);
  ok('receipt cannot be recorded twice', (await code(() => receiveSample(s1.id, { decision: 'ACCEPTED', checklist: allYes }, A.id))) === 'ALREADY_RECEIVED');

  const sRej = await registerSample({ product_name: product.name, product_id: product.id, sample_type: 'Finished Product' }, A.id);
  await receiveSample(sRej.id, { decision: 'REJECTED', checklist: allYes.map((c) => ({ ...c, ok: false })), remarks: 'Seal broken on arrival at QC' }, A.id);
  await st.assignTests(sRej.id, { test_definition_ids: [td.id] }, A.id);
  const rejTest = (await st.getTestsForSample(sRej.id)).data[0];
  ok('a sample rejected at receipt cannot be tested', (await code(() => st.startTest(rejTest.id, {}, A.id))) === 'SAMPLE_REJECTED_AT_RECEIPT');

  // ── tests: start gate ──
  await st.assignTests(s1.id, { test_definition_ids: [td.id, td2.id] }, A.id);
  const tests = (await st.getTestsForSample(s1.id)).data;
  const assay = tests.find((t) => t.test_name.endsWith('Assay'))!;
  const desc = tests.find((t) => t.test_name.endsWith('Description'))!;
  ok('alert limits snapshotted onto the result', assay.results[0].alert_min === 95 && assay.results[0].alert_max === 105);
  await prismaBase.testMethod.update({ where: { id: method.id }, data: { status: 'RETIRED' } });
  ok('test on a retired method cannot start', (await code(() => st.startTest(assay.id, {}, A.id))) === 'METHOD_NOT_APPROVED');
  await prismaBase.testMethod.update({ where: { id: method.id }, data: { status: 'APPROVED', validUntil: d(-2) } });
  ok('test on a method with lapsed validation cannot start', (await code(() => st.startTest(assay.id, {}, A.id))) === 'METHOD_VALIDATION_EXPIRED');
  await prismaBase.testMethod.update({ where: { id: method.id }, data: { validUntil: d(300), validationStatus: 'VALIDATED' } });
  ok('instrument with overdue calibration blocks the start', (await code(() => st.startTest(assay.id, { instrument_id: inst.id }, A.id))) === 'INSTRUMENT_CALIBRATION_OVERDUE');
  await prismaBase.equipment.update({ where: { id: inst.id }, data: { calibrationDueAt: d(90) } });
  const authCount = await prisma.analystAuthorisation.count();
  const startCode = await code(() => st.startTest(assay.id, { instrument_id: inst.id }, A.id));
  if (authCount > 0) {
    ok('unauthorised analyst cannot start (register in use)', startCode === 'ANALYST_NOT_AUTHORISED', startCode);
    const a = await prismaBase.analystAuthorisation.create({ data: { userId: A.id, methodId: method.id, status: 'AUTHORISED', validUntil: d(300) } as never });
    ok('authorised analyst starts the test', (await code(() => st.startTest(assay.id, { instrument_id: inst.id }, A.id))) === 'NO_ERROR');
    await prismaBase.analystAuthorisation.delete({ where: { id: a.id } });
    // keep A authorised for the rest of the run
    await prismaBase.analystAuthorisation.create({ data: { userId: A.id, methodId: method.id, status: 'AUTHORISED', validUntil: d(300) } as never });
  } else ok('test starts when everything is in order', startCode === 'NO_ERROR', startCode);
  ok('sample moved to IN_TESTING by the work', (await prisma.sample.findUniqueOrThrow({ where: { id: s1.id } })).status === 'IN_TESTING');

  // ── results: OOT, change reason, history ──
  const rid = assay.results[0].id;
  let t = await st.enterResults(assay.id, { results: [{ result_id: rid, numeric_value: 93.2 }], instrument_id: inst.id }, A.id);
  ok('value inside spec but outside alert limits is OOT, test still passes', t.results[0].evaluation === 'OOT' && t.overall_result === 'PASS');
  const ootInv = await prisma.oosInvestigation.findFirst({ where: { resultId: rid } });
  ok('OOT raises a trend investigation', ootInv?.kind === 'OOT');
  ok('changing an entered value without a reason refused', (await code(() => st.enterResults(assay.id, { results: [{ result_id: rid, numeric_value: 99.1 }] }, A.id))) === 'CHANGE_REASON_REQUIRED');
  t = await st.enterResults(assay.id, { results: [{ result_id: rid, numeric_value: 99.1 }], change_reason: 'Transcription error corrected from printout' }, A.id);
  const hist = await st.getResultHistory(assay.id);
  ok('changed value keeps the earlier one with the reason', t.results[0].numeric_value === 99.1 && hist.data.length === 1 && hist.data[0].numeric_value === 93.2 && /Transcription/.test(hist.data[0].reason));
  ok('re-saving the same value needs no reason', (await code(() => st.enterResults(assay.id, { results: [{ result_id: rid, numeric_value: 99.1 }] }, A.id))) === 'NO_ERROR');
  await st.enterResults(desc.id, { results: [{ result_id: desc.results[0].id, text_value: 'White tablets' }] }, A.id);
  ok('sample moved to IN_REVIEW when all tests are complete', (await prisma.sample.findUniqueOrThrow({ where: { id: s1.id } })).status === 'IN_REVIEW');

  // ── review ──
  ok('review without a signature refused', (await code(() => st.reviewTest(assay.id, { decision: 'APPROVED' }, B.id))) !== 'NO_ERROR');
  ok('instrument test without raw data cannot be approved', (await code(() => st.reviewTest(assay.id, { decision: 'APPROVED', ...sig }, B.id))) === 'RAW_DATA_REQUIRED');
  const content = Buffer.from(`chromatogram ${tag}`).toString('base64');
  const f = await files.uploadFile({ entity_type: 'SampleTest', entity_id: assay.id, kind: 'RAW_DATA', file_name: 'run1.cdf', mime_type: 'application/octet-stream', content_base64: content }, A.id);
  ok('raw data stored with a SHA-256', f.sha256.length === 64 && f.size > 0);
  ok('the same file twice refused', (await code(() => files.uploadFile({ entity_type: 'SampleTest', entity_id: assay.id, kind: 'RAW_DATA', file_name: 'again.cdf', mime_type: 'application/octet-stream', content_base64: content }, A.id))) === 'FILE_DUPLICATE');
  ok('withdrawing a file needs a reason', (await code(() => files.withdrawFile(f.id, 'short', A.id))) === 'REASON_REQUIRED');
  ok('analyst cannot review own test', (await code(() => st.reviewTest(assay.id, { decision: 'APPROVED', ...sig }, A.id))) === 'REVIEWER_IS_ANALYST');
  ok('review with a wrong password refused', (await code(() => st.reviewTest(assay.id, { decision: 'APPROVED', credential: 'wrong', reason: sig.reason }, B.id))) === 'SIGNATURE_INVALID_CREDENTIALS');
  ok('review with a short reason refused', (await code(() => st.reviewTest(assay.id, { decision: 'APPROVED', credential: pw, reason: 'ok' }, B.id))) === 'SIGNATURE_REASON_TOO_SHORT');
  const sigBefore = await prisma.eSignature.count({ where: { entityType: 'SampleTest', entityId: assay.id } });
  ok('refused reviews left no signature', sigBefore === 0, String(sigBefore));
  // reject → rework → approve
  await st.reviewTest(assay.id, { decision: 'REJECTED', ...sig }, B.id);
  ok('rejected test returns to the analyst', (await st.getSampleTest(assay.id)).status === 'IN_PROGRESS');
  await st.enterResults(assay.id, { results: [{ result_id: rid, numeric_value: 99.4 }], change_reason: 'Reworked after review rejection' }, A.id);
  t = await st.reviewTest(assay.id, { decision: 'APPROVED', ...sig }, B.id);
  ok('signed approval locks the test', t.review_status === 'APPROVED' && (await code(() => st.enterResults(assay.id, { results: [{ result_id: rid, numeric_value: 1 }], change_reason: 'should be locked now' }, A.id))) !== 'NO_ERROR');
  ok('files on a reviewed test are locked', (await code(() => files.withdrawFile(f.id, 'trying to withdraw after review', A.id))) === 'RECORD_LOCKED');
  ok('approval wrote a signature', (await prisma.eSignature.count({ where: { entityType: 'SampleTest', entityId: assay.id } })) === 2);

  // ── CoA gates ──
  const draft = await coa.generateCoa({ sample_id: s1.id }, A.id);
  ok('second certificate for the same sample refused', (await code(() => coa.generateCoa({ sample_id: s1.id }, A.id))) === 'COA_EXISTS');
  ok('CoA cannot be issued while a test is unreviewed', (await code(() => coa.issueCoa(draft.id, sig, B.id))) === 'COA_TESTS_NOT_REVIEWED');
  await st.reviewTest(desc.id, { decision: 'APPROVED', ...sig }, B.id);
  ok('CoA cannot be issued while an investigation is open', (await code(() => coa.issueCoa(draft.id, sig, B.id))) === 'COA_INVESTIGATION_OPEN');

  // ── OOS / OOT investigation ──
  ok('investigation cannot close before the Phase Ia checks', (await code(() => oos.closeInvestigation(ootInv!.id, { classification: 'NON_LAB_ERROR', conclusion: 'Value confirmed, within specification', ...sig }, B.id))) === 'PHASE1_CHECKLIST_INCOMPLETE');
  const inv = await oos.getInvestigation(ootInv!.id);
  await oos.updateInvestigation(ootInv!.id, { phase1_checklist: (inv.phase1_checklist as Array<{ key: string; label: string }>).map((c) => ({ key: c.key, label: c.label, ok: true, note: null })) }, B.id);
  ok('investigation cannot close without a signature', (await code(() => oos.closeInvestigation(ootInv!.id, { classification: 'NON_LAB_ERROR', conclusion: 'Value confirmed, within specification' }, B.id))) === 'SIGNATURE_REQUIRED');
  const closed = await oos.closeInvestigation(ootInv!.id, { classification: 'NON_LAB_ERROR', conclusion: 'Value confirmed, within specification', credential: pw }, B.id);
  ok('signed closure closes the investigation', closed.status === 'CLOSED');

  ok('CoA cannot be issued by the person who prepared it', (await code(() => coa.issueCoa(draft.id, sig, A.id))) === 'COA_SAME_PERSON');
  ok('CoA cannot be issued without a signature', (await code(() => coa.issueCoa(draft.id, {}, B.id))) === 'SIGNATURE_REQUIRED');
  const issued = await coa.issueCoa(draft.id, sig, B.id);
  const frozen = (issued.results as Array<{ results: Array<{ value: unknown }> }>).flatMap((x) => x.results.map((r) => r.value));
  ok('issued CoA carries the approved values (99.4), not the draft-time ones', issued.status === 'ISSUED' && frozen.includes(99.4), JSON.stringify(frozen));

  // ── batch release ──
  let ready = await rel.batchReadiness(batch.id);
  ok('finished product is not ready without a retained sample', !ready.ready && ready.lines.some((l) => /Retained/.test(l.item) && !l.ok));
  ok('QC approval of a batch that is not ready refused', (await code(() => rel.qcDecision(batch.id, { decision: 'APPROVE', ...sig }, B.id))) === 'BATCH_NOT_READY');
  ok('retained sample shorter than expiry refused', (await code(() => ret.create({ batch_id: batch.id, qty: 30, unit: 'tablets', retain_until: d(100).toISOString() }, A.id))) === 'RETENTION_TOO_SHORT');
  const r1 = await ret.create({ batch_id: batch.id, sample_id: s1.id, qty: 30, unit: 'tablets' }, A.id);
  ok('retained sample kept until one year after expiry', Math.abs(new Date(r1.retain_until).getTime() - d(965).getTime()) < 864e5 && /^RET-\d{4}-\d{4}$/.test(r1.code));
  ready = await rel.batchReadiness(batch.id);
  ok('batch is ready once tests, CoA and retained sample are in place', ready.ready, JSON.stringify(ready.lines.filter((l) => !l.ok)));
  const decided = await rel.qcDecision(batch.id, { decision: 'APPROVE', ...sig }, B.id);
  ok('QC decision recorded, batch QC approved, stock still under inspection', decided.status === 'QC_APPROVED' && (await prisma.batch.findUniqueOrThrow({ where: { id: batch.id } })).stockStatus === 'QUALITY_INSPECTION');
  ok('second QC decision refused', (await code(() => rel.qcDecision(batch.id, { decision: 'APPROVE', ...sig }, B.id))) === 'BATCH_ALREADY_DECIDED');
  ok('QA release by the QC decision maker refused', (await code(() => rel.releaseBatch(decided.id, { market: 'India', qty_released: 900, ...sig }, B.id))) === 'RELEASE_SAME_PERSON');
  ok('release to a market the batch does not have refused', (await code(() => rel.releaseBatch(decided.id, { market: 'Brazil', qty_released: 900, ...sig }, A.id))) === 'MARKET_NOT_ON_BATCH');
  ok('release of more than the batch size refused', (await code(() => rel.releaseBatch(decided.id, { market: 'India', qty_released: 5000, ...sig }, A.id))) === 'QTY_EXCEEDS_BATCH');
  const released = await rel.releaseBatch(decided.id, { market: 'India', qty_released: 900, ...sig }, A.id);
  const bAfter = await prisma.batch.findUniqueOrThrow({ where: { id: batch.id } });
  ok('QA release sets the batch released and stock unrestricted', released.status === 'RELEASED' && bAfter.status === 'RELEASED' && bAfter.stockStatus === 'UNRESTRICTED');

  // ── retained sample ──
  ok('withdrawal above what is left refused', (await code(() => ret.withdraw(r1.id, { qty: 31, purpose: 'Complaint investigation sample' }, A.id))) === 'QTY_EXCEEDS_REMAINING');
  const w = await ret.withdraw(r1.id, { qty: 10, purpose: 'Complaint investigation sample', reference: 'MC-0001' }, A.id);
  ok('withdrawal reduces the remaining quantity', w.qty_remaining === 20 && w.withdrawals.length === 1);
  const destroyInput = { method: 'Incineration', ...sig, witness_id: B.id, witness_credential: pw };
  ok('destruction before the retention period ends refused', (await code(() => ret.destroy(r1.id, destroyInput, A.id))) === 'RETENTION_NOT_OVER');
  await prismaBase.retainedSample.update({ where: { id: r1.id }, data: { retainUntil: d(-1) } });
  await ret.setHold(r1.id, { hold: true, reason: 'Regulatory query on the batch' }, A.id);
  ok('destruction of a sample on hold refused', (await code(() => ret.destroy(r1.id, destroyInput, A.id))) === 'RETAINED_ON_HOLD');
  await ret.setHold(r1.id, { hold: false, reason: 'Regulatory query closed out' }, A.id);
  ok('witness must be another person', (await code(() => ret.destroy(r1.id, { ...destroyInput, witness_id: A.id }, A.id))) === 'WITNESS_IS_SAME_PERSON');
  ok('witness must sign with the right password', (await code(() => ret.destroy(r1.id, { ...destroyInput, witness_credential: 'wrong' }, A.id))) === 'WITNESS_INVALID_CREDENTIALS');
  const gone = await ret.destroy(r1.id, destroyInput, A.id);
  ok('witnessed destruction recorded with two signatures', gone.status === 'DESTROYED' && (await prisma.eSignature.count({ where: { entityType: 'RetainedSample', entityId: r1.id } })) === 2);

  // ── OOS with lab error hands the test back ──
  const s2 = await registerSample({ product_name: product.name, product_id: product.id, sample_type: 'Finished Product' }, A.id);
  await st.assignTests(s2.id, { test_definition_ids: [td.id] }, A.id);
  const t2 = (await st.getTestsForSample(s2.id)).data[0];
  await st.enterResults(t2.id, { results: [{ result_id: t2.results[0].id, numeric_value: 80 }] }, A.id);
  const inv2 = await prisma.oosInvestigation.findFirstOrThrow({ where: { resultId: t2.results[0].id } });
  ok('value outside the specification raises an OOS', inv2.kind === 'OOS' && (await st.getSampleTest(t2.id)).overall_result === 'OOS');
  ok('sample with OOS results cannot be released', (await code(() => st.disposeSample(s2.id, { disposition: 'RELEASED', ...sig }, B.id))) !== 'NO_ERROR');
  const inv2full = await oos.getInvestigation(inv2.id);
  await oos.updateInvestigation(inv2.id, { phase1_checklist: (inv2full.phase1_checklist as Array<{ key: string; label: string }>).map((c) => ({ key: c.key, label: c.label, ok: c.key !== 'calculation', note: null })) }, B.id);
  await oos.closeInvestigation(inv2.id, { classification: 'LAB_ERROR', conclusion: 'Dilution error confirmed, original result invalid', credential: pw }, B.id);
  ok('lab-error closure hands the test back for a retest', (await st.getSampleTest(t2.id)).status === 'IN_PROGRESS');
  ok('sample disposition needs a signature', (await code(() => st.disposeSample(s2.id, { disposition: 'REJECTED', reason: 'Sample withdrawn from testing' }, B.id))) === 'SIGNATURE_REQUIRED');

  // ── cleanup ──
  await prismaBase.batchRelease.deleteMany({ where: { batchId: batch.id } });
  await prismaBase.retainedSample.deleteMany({ where: { batchId: batch.id } });
  const sampleIds = [s1.id, s2.id, sRej.id];
  const testIds = (await prismaBase.sampleTest.findMany({ where: { sampleId: { in: sampleIds } }, select: { id: true } })).map((x) => x.id);
  await prismaBase.limsFile.deleteMany({ where: { entityId: { in: testIds } } });
  await prismaBase.coa.deleteMany({ where: { sampleId: { in: sampleIds } } });
  await prismaBase.oosInvestigation.deleteMany({ where: { sampleId: { in: sampleIds } } });
  await prismaBase.sample.deleteMany({ where: { id: { in: sampleIds } } });
  await prismaBase.analystAuthorisation.deleteMany({ where: { methodId: method.id } });
  await prismaBase.batch.delete({ where: { id: batch.id } });
  await prismaBase.specVersion.delete({ where: { id: spec.id } });
  await prismaBase.product.delete({ where: { id: product.id } });
  await prismaBase.testDefinition.deleteMany({ where: { id: { in: [td.id, td2.id] } } });
  await prismaBase.testMethod.delete({ where: { id: method.id } });
  await prismaBase.equipment.delete({ where: { id: inst.id } });
  await prismaBase.limsCounter.deleteMany({ where: { key: { startsWith: `${tag}N` } } });

  console.log(`\n${pass} passed, ${fail} failed`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
};
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
