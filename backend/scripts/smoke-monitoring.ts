/** Checks of monitoring, media fill, stability control, logbook and audit-trail review:
 *  npx tsx scripts/smoke-monitoring.ts
 *  Creates "SMOKE" rows and removes them at the end (audit-trail and signature rows stay).
 *  An audit-trail review is never created here: that table is append-only. */
import { prisma, prismaBase } from '../src/lib/prisma';
import { SMOKE_PASSWORD, SMOKE_USER_A, SMOKE_USER_B } from './smoke-env';
import { regress, shelfLife, t95 } from '../src/lib/lims-stats';
import * as mon from '../src/modules/monitoring/monitoring.service';
import * as stab from '../src/modules/stability/stability.service';
import * as logs from '../src/modules/equipment-log/equipment-log.service';
import * as rev from '../src/modules/audit-review/audit-review.service';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' -> ' + extra}`); };
const code = async (fn: () => Promise<unknown>): Promise<string> => {
  try { await fn(); return 'NO_ERROR'; } catch (e) { return ((e as { details?: { code?: string } }).details?.code) ?? (e as Error).message; }
};
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) < tol;
const ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString();

const pure = () => {
  const fit = regress([{ x: 0, y: 100 }, { x: 3, y: 99.5 }, { x: 6, y: 98.6 }, { x: 9, y: 98.3 }, { x: 12, y: 97.4 }])!;
  ok('regression slope −0.21333 and intercept 100.04', near(fit.slope, -19.2 / 90) && near(fit.intercept, 100.04), `${fit.slope} ${fit.intercept}`);
  ok('t(0.95, 3 df) = 2.353', t95(3) === 2.353);
  ok('lower confidence limit is below the line', fit.lower(24) < fit.predict(24) && fit.upper(24) > fit.predict(24));
  ok('fewer than 3 points gives no regression', regress([{ x: 0, y: 1 }, { x: 3, y: 2 }]) === null);
  const exact = regress([{ x: 0, y: 100 }, { x: 3, y: 99.4 }, { x: 6, y: 98.8 }])!;
  const sl = shelfLife(exact, { lower: 95 }, 6);
  ok('exact line 100 − 0.2x meets the lower limit 95 at 25 months', sl.crossing_months === 25 && sl.limiting === 'lower', JSON.stringify(sl));
  ok('extrapolation is capped at twice the 6 months covered = 12', sl.supported_months === 12);
  ok('24 months covered supports the full 25 → 25', shelfLife(exact, { lower: 95 }, 24).supported_months === 25);
  const rising = regress([{ x: 0, y: 0.1 }, { x: 3, y: 0.16 }, { x: 6, y: 0.22 }])!;
  ok('rising impurity meets the upper limit 0.5 at 20 months', shelfLife(rising, { upper: 0.5 }, 12).crossing_months === 20, JSON.stringify(shelfLife(rising, { upper: 0.5 }, 12)));

  ok('Grade A: any growth is action level', mon.emStatus(1, mon.emLimits('A', 'settle_plate', 'IN_OPERATION')) === 'ACTION' && mon.emStatus(0, mon.emLimits('A', 'settle_plate', 'IN_OPERATION')) === 'WITHIN');
  const b = mon.emLimits('B', 'active_air', 'IN_OPERATION');
  ok('Grade B active air: alert 5, action 10', b.alert === 5 && b.action === 10 && mon.emStatus(4, b) === 'WITHIN' && mon.emStatus(5, b) === 'ALERT' && mon.emStatus(10, b) === 'ACTION');
  ok('Grade C particles ≥0.5 µm in operation: 3 520 000', mon.emLimits('C', 'nvp_0_5', 'IN_OPERATION').action === 3520000);
  ok('Grade D has no particle limit in operation', mon.emLimits('D', 'nvp_0_5', 'IN_OPERATION').action == null);
  ok('glove prints are not defined for Grade C', mon.emLimits('C', 'glove_print', 'IN_OPERATION').action == null);
  const wfi = mon.waterLimits('WFI', 'endotoxin');
  ok('WFI endotoxin: 0.25 EU/mL is within the limit, 0.26 is not', mon.waterStatus(0.25, wfi) === 'ALERT' && mon.waterStatus(0.26, wfi) === 'ACTION' && mon.waterStatus(0.1, wfi) === 'WITHIN');
  ok('PW conductivity limit 5.1, WFI 1.3 µS/cm', mon.waterLimits('PW', 'conductivity').action === 5.1 && mon.waterLimits('WFI', 'conductivity').action === 1.3);
  ok('PW pH below 5.0 or above 7.0 is action level', mon.waterStatus(4.9, mon.waterLimits('PW', 'ph')) === 'ACTION' && mon.waterStatus(7.1, mon.waterLimits('PW', 'ph')) === 'ACTION' && mon.waterStatus(6, mon.waterLimits('PW', 'ph')) === 'WITHIN');
};

const service = async () => {
  const A = await prisma.user.findUniqueOrThrow({ where: { email: SMOKE_USER_A }, select: { id: true } });
  const B = await prisma.user.findUniqueOrThrow({ where: { email: SMOKE_USER_B }, select: { id: true } });
  const sig = { credential: SMOKE_PASSWORD, reason: 'Smoke test of the signed step' };
  const tag = `SMOKE-${Date.now()}`;
  const cleanup: (() => Promise<unknown>)[] = [];
  try {
    // ── monitoring points and results ──
    ok('EM point needs a grade', (await code(() => mon.createPoint({ code: `${tag}-X`, kind: 'EM', location: 'Filling zone', parameters: ['settle_plate'], frequency: 'DAILY' }, A.id))) === 'GRADE_REQUIRED');
    ok('glove print refused for a Grade C point', (await code(() => mon.createPoint({ code: `${tag}-X`, kind: 'EM', grade: 'C', location: 'Corridor', parameters: ['glove_print'], frequency: 'DAILY' }, A.id))) === 'METHOD_NOT_APPLICABLE');
    ok('endotoxin refused for a purified-water point', (await code(() => mon.createPoint({ code: `${tag}-X`, kind: 'WATER', water_system: 'PW', location: 'Loop return', parameters: ['endotoxin'], frequency: 'WEEKLY' }, A.id))) === 'PARAMETER_NOT_APPLICABLE');
    const em = await mon.createPoint({ code: `${tag}-EM`, kind: 'EM', grade: 'B', room: 'Filling room', location: 'Left of the filling needle', parameters: ['settle_plate', 'active_air'], frequency: 'DAILY' }, A.id);
    const wp = await mon.createPoint({ code: `${tag}-W`, kind: 'WATER', water_system: 'WFI', location: 'User point 3', parameters: ['endotoxin', 'toc'], frequency: 'WEEKLY' }, A.id);
    cleanup.push(() => prismaBase.monitoringResult.deleteMany({ where: { pointId: { in: [em.id, wp.id] } } }), () => prismaBase.monitoringPoint.deleteMany({ where: { id: { in: [em.id, wp.id] } } }));
    ok('a new point is overdue until it is sampled', em.overdue === true);
    ok('duplicate point code refused', (await code(() => mon.createPoint({ code: `${tag}-EM`, kind: 'EM', grade: 'B', location: 'Elsewhere', parameters: ['settle_plate'], frequency: 'DAILY' }, A.id))) === 'POINT_EXISTS');

    const base = { point_id: em.id, parameter: 'settle_plate', session: 'IN_OPERATION' as const };
    ok('result needs a signature', (await code(() => mon.recordResult({ ...base, value: 0 }, A.id))) === 'SIGNATURE_REQUIRED');
    ok('EM result needs the session', (await code(() => mon.recordResult({ point_id: em.id, parameter: 'settle_plate', value: 0, ...sig }, A.id))) === 'SESSION_REQUIRED');
    ok('a parameter not defined at the point is refused', (await code(() => mon.recordResult({ ...base, parameter: 'contact_plate', value: 0, ...sig }, A.id))) === 'PARAMETER_NOT_DEFINED');
    ok('a count must be whole', (await code(() => mon.recordResult({ ...base, value: 1.5, ...sig }, A.id))) === 'COUNT_NOT_WHOLE');
    ok('a future sample date is refused', (await code(() => mon.recordResult({ ...base, value: 0, sampled_at: new Date(Date.now() + 864e5).toISOString(), ...sig }, A.id))) === 'DATE_IN_FUTURE');
    ok('a late entry needs a reason', (await code(() => mon.recordResult({ ...base, value: 0, sampled_at: ago(3), ...sig }, A.id))) === 'LATE_REASON_REQUIRED');
    const r0 = await mon.recordResult({ ...base, value: 1, ...sig }, A.id);
    ok('1 cfu on a Grade B settle plate is within limits (alert 3, action 5)', r0.status === 'WITHIN' && r0.alert_limit === 3 && r0.action_limit === 5 && /^EM-\d{4}-\d{5}$/.test(r0.code), JSON.stringify(r0));
    ok('an alert-level count needs the organism', (await code(() => mon.recordResult({ ...base, value: 3, ...sig }, A.id))) === 'ORGANISM_REQUIRED');
    const r1 = await mon.recordResult({ ...base, value: 6, organism: 'Staphylococcus epidermidis', ...sig }, A.id);
    ok('6 cfu is action level and opens an excursion', r1.status === 'ACTION' && r1.excursion_status === 'OPEN');
    ok('closing an excursion needs a signature', (await code(() => mon.closeExcursion(r1.id, { deviation_ref: 'DEV-2026-0001', note: 'Operator retrained, area re-sanitised' }, B.id))) === 'SIGNATURE_REQUIRED');
    const closed = await mon.closeExcursion(r1.id, { deviation_ref: 'DEV-2026-0001', note: 'Operator retrained, area re-sanitised', ...sig }, B.id);
    ok('excursion closed with its deviation', closed.excursion_status === 'CLOSED' && closed.deviation_ref === 'DEV-2026-0001' && !!closed.closed_at);
    ok('an excursion cannot be closed twice', (await code(() => mon.closeExcursion(r1.id, { deviation_ref: 'DEV-2026-0001', note: 'Operator retrained, area re-sanitised', ...sig }, B.id))) === 'EXCURSION_NOT_OPEN');
    const w1 = await mon.recordResult({ point_id: wp.id, parameter: 'endotoxin', value: 0.3, ...sig }, A.id);
    ok('WFI endotoxin 0.3 EU/mL is action level', w1.status === 'ACTION' && w1.action_limit === 0.25 && /^WTR-/.test(w1.code));
    const pts = (await mon.listPoints({ kind: 'EM' })).data.find((p) => p.id === em.id)!;
    ok('a sampled daily point is no longer overdue', pts.overdue === false && !!pts.next_due_at);
    const sum = await mon.summary();
    ok('summary counts the open excursion', sum.open_excursions >= 1 && sum.last_30_days.em.action >= 1);
    await mon.updatePoint(wp.id, { is_active: false });
    ok('a point not in use takes no results', (await code(() => mon.recordResult({ point_id: wp.id, parameter: 'toc', value: 100, ...sig }, A.id))) === 'POINT_INACTIVE');

    // ── media fill ──
    const line = `${tag}-LINE`;
    cleanup.push(() => prismaBase.mediaFill.deleteMany({ where: { line } }));
    const mf = { line, medium: 'Soybean casein digest medium', container: '10 mL vial', operators: ['Operator One'], units_filled: 5200, units_rejected: 20, units_incubated: 5180 };
    ok('all integral units must be incubated', (await code(() => mon.planMediaFill({ ...mf, units_incubated: 5000 }, A.id))) === 'MF_ALL_INTEGRAL_UNITS_INCUBATED');
    ok('fewer than 5000 units needs a justification', (await code(() => mon.planMediaFill({ ...mf, units_filled: 3000, units_rejected: 0, units_incubated: 3000 }, A.id))) === 'MF_UNITS_TOO_LOW');
    const fresh = await mon.planMediaFill(mf, A.id);
    ok('media fill planned as incubating', fresh.status === 'INCUBATING' && /^APS-\d{4}-\d{3}$/.test(fresh.code));
    ok('a media fill cannot be read before 14 days', (await code(() => mon.readMediaFill(fresh.id, { contaminated: 0, ...sig }, B.id))) === 'MF_INCUBATION_INCOMPLETE');
    ok('line is not qualified without a passed run', (await mon.lineStatus()).data.find((l) => l.line === line)?.qualified === false);
    const old = await mon.planMediaFill({ ...mf, started_on: ago(15), late_reason: 'Entered after the run for the smoke test' }, A.id);
    ok('a failed read needs the deviation number', (await code(() => mon.readMediaFill(old.id, { contaminated: 1, ...sig }, B.id))) === 'DEVIATION_REQUIRED');
    const passed = await mon.readMediaFill(old.id, { contaminated: 0, ...sig }, B.id);
    ok('0 contaminated units passes and sets the next run due', passed.status === 'PASSED' && !!passed.next_due);
    ok('the line is now qualified', (await mon.lineStatus()).data.find((l) => l.line === line)?.qualified === true);
    const old2 = await mon.planMediaFill({ ...mf, started_on: ago(14.5), late_reason: 'Entered after the run for the smoke test' }, A.id);
    const failed = await mon.readMediaFill(old2.id, { contaminated: 2, deviation_ref: 'DEV-2026-0002', ...sig }, B.id);
    ok('a later failed run disqualifies the line', failed.status === 'FAILED' && (await mon.lineStatus()).data.find((l) => l.line === line)?.qualified === false);

    // ── stability ──
    const study = await stab.createStudy({ product_name: `${tag} Tablets`, batch_no: `${tag}-B`, title: `${tag} long-term study`, climatic_zone: 'IVb', study_type: 'LONG_TERM', pull_window_days: 7, proposed_shelf_life_months: 24, timepoints_months: '0,3,6',
      conditions: [{ name: 'Long-term 30 °C / 75 % RH', temp_c: 30, rh_pct: 75, kind: 'LONG_TERM' }] }, A.id);
    cleanup.push(async () => {
      const sIds = (await prismaBase.stabilityPull.findMany({ where: { studyId: study.id, sampleId: { not: null } }, select: { sampleId: true } })).map((p) => p.sampleId as string);
      await prismaBase.stabilityStudy.delete({ where: { id: study.id } });
      await prismaBase.sample.deleteMany({ where: { id: { in: sIds } } });
    });
    ok('Zone IVb preset is 30 °C / 75 % RH', stab.presets().zones[0].zone === 'IVb' && stab.presets().zones[0].conditions[0].temp_c === 30 && stab.presets().zones[0].conditions[0].rh_pct === 75);
    ok('a study cannot start before its protocol is approved', (await code(() => stab.activateStudy(study.id, ago(183), A.id))) === 'PROTOCOL_NOT_APPROVED');
    ok('the author cannot approve the protocol', (await code(() => stab.approveProtocol(study.id, sig, A.id))) === 'APPROVER_IS_AUTHOR');
    ok('protocol approval needs a signature', (await code(() => stab.approveProtocol(study.id, {}, B.id))) === 'SIGNATURE_REQUIRED');
    const appr = await stab.approveProtocol(study.id, sig, B.id);
    ok('protocol approved by a second person', !!appr.protocol_approved_at);
    await stab.updateStudy(study.id, { product_name: `${tag} Tablets`, title: `${tag} long-term study (edited)` }, A.id);
    ok('editing the protocol removes the approval', (await stab.getStudy(study.id)).protocol_approved_at == null);
    await stab.approveProtocol(study.id, sig, B.id);
    const start = new Date(); start.setMonth(start.getMonth() - 6);
    const active = await stab.activateStudy(study.id, start.toISOString(), A.id);
    ok('activation creates one pull per time point', active.status === 'ACTIVE' && active.pulls.length === 3);
    const [p0, , p6] = active.pulls;
    ok('a pull six months late needs a reason', (await code(() => stab.pullTimepoint(p0.id, {}, A.id))) === 'PULL_OUTSIDE_WINDOW');
    const pulled = await stab.pullTimepoint(p6.id, {}, A.id);
    ok('a pull inside its window creates a sample', !!pulled.sample_id);
    const late = await stab.pullTimepoint(p0.id, { late_reason: 'Chamber access was blocked for the smoke test' }, A.id);
    ok('a late pull is accepted with its reason', !!late.sample_id && (await stab.getStudy(study.id)).pulls.find((p) => p.id === p0.id)?.late_reason != null);

    ok('an excursion needs a reading', (await code(() => stab.reportExcursion(study.id, { started_at: ago(2), description: 'Chamber door left open overnight' }, A.id))) === 'READING_REQUIRED');
    const exc = await stab.reportExcursion(study.id, { condition_id: active.conditions[0].id, started_at: ago(2), max_temp_c: 34.5, max_rh_pct: 82, description: 'Chamber door left open overnight' }, A.id);
    ok('excursion reported and open', exc.status === 'OPEN' && /^EXC-/.test(exc.code));
    ok('a study with an open excursion cannot be completed', (await code(() => stab.completeStudy(study.id, A.id))) === 'EXCURSION_OPEN');
    ok('closing needs the end time', (await code(() => stab.closeExcursion(exc.id, { impact: 'No impact: 9 hours at 34.5 °C is within the accelerated data', ...sig }, B.id))) === 'END_REQUIRED');
    const done = await stab.closeExcursion(exc.id, { impact: 'No impact: 9 hours at 34.5 °C is within the accelerated data', ended_at: ago(1.6), ...sig }, B.id);
    ok('excursion closed with its impact assessment', done.status === 'CLOSED' && !!done.closed_by);

    // results for the report: three reviewed assay results on the exact line 100 − 0.2x
    const td = await prismaBase.testDefinition.create({ data: { code: `${tag}-TD`, name: `${tag} Assay`, status: 'APPROVED' } });
    cleanup.unshift(() => prismaBase.testDefinition.delete({ where: { id: td.id } }));
    const p3s = await stab.pullTimepoint(active.pulls[1].id, { late_reason: 'Chamber access was blocked for the smoke test' }, A.id);
    for (const [sampleId, value] of [[late.sample_id, 100], [p3s.sample_id, 99.4], [pulled.sample_id, 98.8]] as [string, number][]) {
      await prismaBase.sampleTest.create({ data: { sampleId, testDefinitionId: td.id, testName: 'Assay', status: 'REVIEWED', reviewStatus: 'APPROVED', results: { create: [{ analyteName: 'Assay', unit: '%', numericValue: value, evaluation: 'PASS', minValue: 95, maxValue: 105, decimals: 1 }] } } });
    }
    cleanup.unshift(() => prismaBase.sampleTest.deleteMany({ where: { testDefinitionId: td.id } }));
    const rep = await stab.studyReport(study.id);
    const attr = rep.conditions[0].attributes[0];
    ok('report lists the three time points of the attribute', attr?.points.length === 3 && attr.analyte === 'Assay', JSON.stringify(attr?.points));
    ok('report fits slope −0.2 and supports 12 months from 6 months of data', !!attr?.regression && near(attr.regression.slope, -0.2, 1e-4) && attr.shelf_life?.crossing_months === 25 && rep.supported_shelf_life_months === 12, JSON.stringify({ r: attr?.regression, l: attr?.shelf_life, s: rep.supported_shelf_life_months }));

    // ── instrument logbook ──
    const eq = await prismaBase.equipment.create({ data: { code: `${tag}-EQ`, name: `${tag} HPLC` } });
    cleanup.push(() => prismaBase.equipment.delete({ where: { id: eq.id } }));
    await logs.logTestUse(eq.id, { id: 'smoke-test-1', testName: 'Assay', sampleNumber: 'SMP-X' }, A.id);
    await logs.logTestUse(eq.id, { id: 'smoke-test-1', testName: 'Assay', sampleNumber: 'SMP-X' }, A.id);
    ok('use by a test is logged once', (await logs.list({ equipment_id: eq.id })).data.length === 1);
    ok('a logbook entry cannot be dated in the future', (await code(() => logs.create({ equipment_id: eq.id, kind: 'CLEANING', description: 'Column flushed', started_at: new Date(Date.now() + 864e5).toISOString() }, A.id))) === 'DATE_IN_FUTURE');
    const entry = await logs.create({ equipment_id: eq.id, kind: 'MAINTENANCE', description: 'Pump seal replaced', reference: 'WO-118' }, A.id);
    ok('manual logbook entry recorded with the person', entry.kind === 'MAINTENANCE' && !!entry.by);

    // ── audit-trail review (nothing is created: the table is append-only) ──
    const pv = await rev.preview({ scope: 'LIMS', period_start: ago(7), period_end: ago(0.01) });
    ok('review preview counts the LIMS entries of the period', pv.event_count > 0 && pv.by_action.length > 0, JSON.stringify(pv));
    ok('a review cannot cover the future', (await code(() => rev.create({ scope: 'LIMS', period_start: ago(1), period_end: new Date(Date.now() + 864e5).toISOString(), outcome: 'NO_ISSUES', ...sig }, B.id))) === 'PERIOD_IN_FUTURE');
    ok('a review with issues needs the findings', (await code(() => rev.create({ scope: 'LIMS', period_start: ago(2), period_end: ago(1), outcome: 'ISSUES_RAISED', ...sig }, B.id))) === 'FINDINGS_REQUIRED');
    const sigCode = await code(() => rev.create({ scope: 'LIMS', period_start: ago(2), period_end: ago(1), outcome: 'NO_ISSUES' }, B.id));
    ok('a review needs a signature (or the period is already reviewed)', sigCode === 'SIGNATURE_REQUIRED' || sigCode === 'PERIOD_ALREADY_REVIEWED', sigCode);
    ok('review status lists every module', (await rev.status()).data.length === rev.SCOPES.length);
  } finally {
    for (const fn of cleanup) await fn().catch((e) => console.error('cleanup failed:', (e as Error).message));
  }
};

const main = async () => {
  pure();
  await service();
  console.log(`\n${pass} passed, ${fail} failed`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
};
main().catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
