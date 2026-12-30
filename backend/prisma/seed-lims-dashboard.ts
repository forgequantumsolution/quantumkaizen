/**
 * Practice data for the LIMS dashboard, so every card has something to show:
 * twelve weeks of samples and tests, investigations, batches, certificates,
 * retained samples, stability pulls, monitoring results, QC runs and lab stock.
 *
 *   npm run db:seed:lims-dashboard             add the practice rows
 *   npm run db:seed:lims-dashboard -- --remove take them out again
 *
 * Every row carries the code prefix DEMO- (analyst authorisations carry the
 * grantor name "DEMO seed"), so removal touches nothing else. Running it twice
 * adds nothing the second time. It needs products and test definitions to
 * exist already (npm run db:seed:lims or db:seed:coa).
 */
import { prisma } from '../src/lib/prisma';

const DAY = 86_400_000;
const at = (days: number, hour = 10) => new Date(Date.now() + days * DAY + (hour - 12) * 3_600_000);
const P = 'DEMO-';
const pad = (n: number, w = 3) => String(n).padStart(w, '0');
const ANALYSTS = ['R. Kulkarni', 'S. Iyer', 'P. Deshmukh', 'A. Sharma'];
const demo = { startsWith: P };

async function remove() {
  const samples = { sample: { sampleNumber: demo } };
  await prisma.oosInvestigation.deleteMany({ where: { code: demo } });
  await prisma.coa.deleteMany({ where: { coaNumber: demo } });
  await prisma.retainedSample.deleteMany({ where: { code: demo } });
  await prisma.stabilityExcursion.deleteMany({ where: { code: demo } });
  await prisma.stabilityPull.deleteMany({ where: { study: { code: demo } } });
  await prisma.stabilityCondition.deleteMany({ where: { study: { code: demo } } });
  await prisma.stabilityStudy.deleteMany({ where: { code: demo } });
  await prisma.sampleTest.deleteMany({ where: samples });
  await prisma.worklist.deleteMany({ where: { code: demo } });
  await prisma.sample.deleteMany({ where: { sampleNumber: demo } });
  await prisma.batch.deleteMany({ where: { batchNo: demo } });
  await prisma.qcResult.deleteMany({ where: { qcMaterial: { code: demo } } });
  await prisma.qcMaterial.deleteMany({ where: { code: demo } });
  await prisma.monitoringResult.deleteMany({ where: { code: demo } });
  await prisma.monitoringPoint.deleteMany({ where: { code: demo } });
  await prisma.mediaFill.deleteMany({ where: { code: demo } });
  await prisma.solution.deleteMany({ where: { code: demo } });
  await prisma.solutionRecipe.deleteMany({ where: { code: demo } });
  await prisma.workingStandard.deleteMany({ where: { code: demo } });
  await prisma.referenceStandard.deleteMany({ where: { code: demo } });
  await prisma.reagent.deleteMany({ where: { code: demo } });
  await prisma.labColumn.deleteMany({ where: { code: demo } });
  await prisma.analystAuthorisation.deleteMany({ where: { grantedByName: 'DEMO seed' } });
  console.log('Practice dashboard rows removed.');
}

async function add() {
  if (await prisma.sample.findFirst({ where: { sampleNumber: demo } })) {
    console.log('Practice dashboard rows are already there. Use --remove first to rebuild them.');
    return;
  }
  const products = await prisma.product.findMany({ orderBy: { createdAt: 'asc' }, take: 4 });
  const defs = await prisma.testDefinition.findMany({ orderBy: { createdAt: 'asc' }, take: 3 });
  if (!products.length || !defs.length) throw new Error('No products or test definitions found. Run npm run db:seed:lims first.');
  const product = (i: number) => products[i % products.length];

  // Batches: one in each state the release card counts.
  const batchSpec = [
    ['QUARANTINE', 700, null], ['UNDER_TEST', 650, null], ['UNDER_TEST', 600, 20],
    ['QC_APPROVED', 540, null], ['QC_APPROVED', 60, null], ['RELEASED', 480, null], ['RELEASED', 420, null], ['REJECTED', 400, null],
  ] as const;
  const batches = [];
  for (const [i, [status, expIn, retestIn]] of batchSpec.entries()) {
    batches.push(await prisma.batch.create({ data: {
      batchNo: `${P}B-${pad(i + 1)}`, productId: product(i).id, mfgDate: at(-40 - i * 6), expDate: at(expIn), retestDate: retestIn ? at(retestIn) : null,
      size: 50 + i * 10, unit: 'kg', source: 'MANUFACTURED', status, stockStatus: status === 'RELEASED' ? 'UNRESTRICTED' : status === 'REJECTED' ? 'BLOCKED' : 'QUALITY_INSPECTION',
    } }));
  }

  const worklists = [];
  for (const [i, status] of ['OPEN', 'OPEN', 'IN_PROGRESS'].entries()) {
    worklists.push(await prisma.worklist.create({ data: { code: `${P}WL-${pad(i + 1)}`, name: `HPLC run ${i + 1}`, status, analystName: ANALYSTS[i] } }));
  }

  // Samples: about four a week for twelve weeks. Older ones are released; the
  // newest are still moving through the lab, a few of them late.
  let n = 0;
  const released: { id: string; productName: string; batchNo: string | null }[] = [];
  let openIndex = 0;
  for (let week = 11; week >= 0; week--) {
    const perWeek = 3 + ((week * 7) % 3);
    for (let k = 0; k < perWeek; k++) {
      n += 1;
      const age = week * 7 + k + 1; // days since registration
      const prod = product(n);
      const batch = batches[n % batches.length];
      const isOpen = age <= 12;
      const status = !isOpen ? (n % 17 === 0 ? 'REJECTED' : 'RELEASED') : (['REGISTERED', 'IN_TESTING', 'IN_TESTING', 'IN_REVIEW'] as const)[openIndex % 4];
      const tat = 2 + (n % 6); // days from receipt to release
      const due = isOpen ? [-2, 2, 6, -1, 9, 1, 12][openIndex % 7] : null;
      if (isOpen) openIndex += 1;
      const sample = await prisma.sample.create({ data: {
        sampleNumber: `${P}S-${pad(n)}`, barcode: `${P}BC-${pad(n, 5)}`, productName: prod.name, productId: prod.id, batchNo: batch.batchNo, batchId: batch.productId === prod.id ? batch.id : null,
        sampleType: ['Finished product', 'Raw material', 'In-process'][n % 3], status: status as any, priority: n % 5 === 0 ? 'HIGH' : 'NORMAL',
        createdAt: at(-age), receivedAt: at(-age, 14), dueAt: due == null ? at(-age + 7) : at(due),
        releasedAt: status === 'RELEASED' ? at(-age + tat) : null, reviewedAt: status === 'RELEASED' ? at(-age + tat, 9) : null,
      } });
      if (status === 'RELEASED') released.push({ id: sample.id, productName: prod.name, batchNo: batch.batchNo });
      for (const [t, def] of defs.entries()) {
        const done = status === 'RELEASED' || status === 'REJECTED';
        const review = status === 'IN_REVIEW';
        const running = status === 'IN_TESTING' && t === 0;
        const oos = (done && n % 13 === 0 && t === 0) || (review && t === 1 && n % 2 === 0);
        await prisma.sampleTest.create({ data: {
          sampleId: sample.id, testDefinitionId: def.id, testName: def.name,
          status: done ? 'REVIEWED' : review ? 'COMPLETED' : running ? 'IN_PROGRESS' : 'PENDING',
          reviewStatus: done ? 'APPROVED' : 'PENDING',
          overallResult: done || review ? (oos ? 'OOS' : 'PASS') : null,
          analystName: status === 'REGISTERED' ? null : ANALYSTS[(n + t) % ANALYSTS.length],
          worklistId: status === 'IN_TESTING' ? worklists[n % worklists.length].id : null,
          startedAt: status === 'REGISTERED' ? null : at(-age + 1), completedAt: done ? at(-age + Math.max(1, tat - 1)) : review ? at(-1) : null,
          createdAt: at(-age),
        } });
      }
    }
  }

  // Investigations: open ones of different ages and phases, and two closed.
  const oosSpec = [
    ['OOS', 'PHASE_1A', 'OPEN', 4, null], ['OOS', 'PHASE_1B', 'IN_PROGRESS', 14, null], ['OOT', 'PHASE_2', 'IN_PROGRESS', 46, null],
    ['OOS', 'PHASE_2', 'IN_PROGRESS', 21, null], ['OOS', 'CLOSED', 'CLOSED', 30, 9], ['OOT', 'CLOSED', 'CLOSED', 60, 25],
  ] as const;
  for (const [i, [kind, phase, status, openedAgo, closedAgo]] of oosSpec.entries()) {
    await prisma.oosInvestigation.create({ data: {
      code: `${P}OOS-${pad(i + 1)}`, title: `${kind} — ${['Assay', 'Related substances', 'Water content', 'Dissolution', 'pH', 'Assay trend'][i]}`,
      kind, phase, status, sampleId: released[i]?.id ?? null, openedAt: at(-openedAgo), closedAt: closedAgo ? at(-closedAgo) : null,
    } });
  }

  // Certificates: issued ones spread over the period, two still in draft.
  for (let i = 0; i < 8; i++) {
    const s = released[released.length - 1 - i];
    if (!s) break;
    const draft = i < 2;
    await prisma.coa.create({ data: { coaNumber: `${P}COA-${pad(i + 1)}`, sampleId: s.id, productName: s.productName, batchNo: s.batchNo, status: draft ? 'DRAFT' : 'ISSUED', issuedAt: draft ? null : at(-3 - i * 9) } });
  }

  // Retained samples: one past its retention date, one ending soon, one on hold.
  for (const [i, [status, untilIn]] of ([['RETAINED', -10], ['RETAINED', 45], ['RETAINED', 400], ['RETAINED', 700], ['ON_HOLD', 300], ['DESTROYED', -200]] as const).entries()) {
    await prisma.retainedSample.create({ data: { code: `${P}RET-${pad(i + 1)}`, batchId: batches[i % batches.length].id, qty: 20, qtyRemaining: 20 - i, unit: 'g', retainUntil: at(untilIn), status, holdReason: status === 'ON_HOLD' ? 'Linked to an open complaint' : null } });
  }

  // Stability: two active studies with pulls behind, due and ahead, one draft.
  for (const [i, status] of ['ACTIVE', 'ACTIVE', 'DRAFT'].entries()) {
    const prod = product(i);
    const study = await prisma.stabilityStudy.create({ data: { code: `${P}STB-${pad(i + 1)}`, productId: prod.id, productName: prod.name, batchNo: batches[i].batchNo, title: `${prod.name} — long-term and accelerated`, status, startDate: at(-200 + i * 20), timepointsMonths: '0,3,6,9,12', climaticZone: 'IVb', studyType: 'LONG_TERM' } });
    if (status !== 'ACTIVE') continue;
    for (const [c, name] of ['Long-term 30°C/75%RH', 'Accelerated 40°C/75%RH'].entries()) {
      const cond = await prisma.stabilityCondition.create({ data: { studyId: study.id, name } });
      const pulls = [['0M', 0, -190, 'TESTED'], ['3M', 3, -100, 'TESTED'], ['6M', 6, c === 0 ? -6 + i * 2 : 8 + i * 5, c === 0 && i === 0 ? 'DUE' : c === 0 ? 'PULLED' : 'SCHEDULED'], ['9M', 9, 80 + c * 3, 'SCHEDULED'], ['12M', 12, 170, 'SCHEDULED']] as const;
      for (const [label, months, when, st] of pulls) {
        await prisma.stabilityPull.create({ data: { studyId: study.id, conditionId: cond.id, conditionName: name, timepointLabel: label, timepointMonths: months, scheduledDate: at(when + i * 4), status: st, pulledAt: st === 'TESTED' || st === 'PULLED' ? at(when + i * 4) : null, testedAt: st === 'TESTED' ? at(when + i * 4 + 5) : null } });
      }
    }
    if (i === 0) await prisma.stabilityExcursion.create({ data: { code: `${P}EXC-001`, studyId: study.id, conditionName: 'Accelerated 40°C/75%RH', startedAt: at(-3), endedAt: at(-3, 16), maxTempC: 43.1, maxRhPct: 81, description: 'Chamber door left ajar during loading; temperature above limit for 4 hours.', status: 'OPEN', reportedByName: ANALYSTS[0] } });
  }

  // Monitoring: daily results over five weeks, a few alerts and two action-limit results.
  const points = [];
  for (const [i, [kind, location, grade]] of ([['EM', 'Filling line 1 — point of fill', 'A'], ['EM', 'Filling room background', 'B'], ['EM', 'Component preparation', 'C'], ['WATER', 'WFI loop — return', null]] as const).entries()) {
    points.push(await prisma.monitoringPoint.create({ data: { code: `${P}MP-${pad(i + 1)}`, kind, location, room: `Room ${101 + i}`, grade, waterSystem: kind === 'WATER' ? 'WFI' : null, parameters: kind === 'EM' ? ['settle_plate'] : ['tvc'], frequency: 'DAILY' } }));
  }
  let m = 0;
  for (let day = 34; day >= 0; day -= 1) {
    for (const [i, pt] of points.entries()) {
      if ((day + i) % 2) continue;
      m += 1;
      const status = m % 23 === 0 ? 'ACTION' : m % 9 === 0 ? 'ALERT' : 'WITHIN';
      const action = pt.kind === 'EM' ? [1, 5, 50][i] ?? 5 : 10;
      await prisma.monitoringResult.create({ data: {
        code: `${P}MR-${pad(m, 4)}`, pointId: pt.id, kind: pt.kind, parameter: pt.kind === 'EM' ? 'settle_plate' : 'tvc', value: status === 'ACTION' ? action + 2 : status === 'ALERT' ? action * 0.7 : 0,
        unit: pt.kind === 'EM' ? 'CFU/4h' : 'CFU/100 mL', alertLimit: action * 0.5, actionLimit: action, status, sampledAt: at(-day, 9), recordedByName: ANALYSTS[m % ANALYSTS.length],
        excursionStatus: status === 'ACTION' ? (day < 12 ? 'OPEN' : 'CLOSED') : null, closedAt: status === 'ACTION' && day >= 12 ? at(-day + 4) : null, closedByName: status === 'ACTION' && day >= 12 ? ANALYSTS[1] : null,
      } });
    }
  }
  await prisma.mediaFill.create({ data: { code: `${P}MF-001`, line: 'Filling line 1', medium: 'SCDM', container: '20 mL vial', startedOn: at(-170), unitsFilled: 5200, unitsRejected: 40, unitsIncubated: 5160, status: 'PASSED', contaminated: 0, readAt: at(-155), nextDue: at(14) } });
  await prisma.mediaFill.create({ data: { code: `${P}MF-002`, line: 'Filling line 2', medium: 'SCDM', container: '10 mL vial', startedOn: at(-6), unitsFilled: 5100, unitsRejected: 25, unitsIncubated: 5075, status: 'INCUBATING', nextDue: at(175) } });

  // QC control runs.
  const qcm = await prisma.qcMaterial.create({ data: { code: `${P}QCM-001`, name: 'Assay control — system suitability standard' } });
  for (let i = 0; i < 36; i++) {
    const status = i % 18 === 5 ? 'REJECT' : i % 7 === 3 ? 'WARN' : 'ACCEPT';
    const z = status === 'REJECT' ? 3.4 : status === 'WARN' ? 2.3 : ((i % 5) - 2) * 0.5;
    await prisma.qcResult.create({ data: { qcMaterialId: qcm.id, value: 100 + z * 0.4, zScore: z, status, measuredAt: at(-i * 2.4), analystName: ANALYSTS[i % ANALYSTS.length], violatedRules: status === 'REJECT' ? '1-3s' : status === 'WARN' ? '1-2s' : null } });
  }

  // Lab stock: some expired, some about to expire.
  for (const [i, [name, expIn, status]] of ([['Acetonitrile HPLC grade', -5, 'IN_USE'], ['Methanol HPLC grade', 12, 'IN_USE'], ['Potassium dihydrogen phosphate', 25, 'IN_USE'], ['Karl Fischer reagent', 200, 'IN_USE'], ['Hydrochloric acid 37%', 300, 'QUARANTINE']] as const).entries()) {
    await prisma.reagent.create({ data: { code: `${P}RG-${pad(i + 1)}`, name, lotNo: `LOT${2600 + i}`, quantity: 2.5, unit: 'L', expiryAt: at(expIn), status } });
  }
  const refs = [];
  for (const [i, [name, expIn]] of ([['Cefepime hydrochloride RS', 20], ['Tazobactam RS', 240], ['Paracetamol RS', -15]] as const).entries()) {
    refs.push(await prisma.referenceStandard.create({ data: { code: `${P}RS-${pad(i + 1)}`, name, lotNo: `RS${810 + i}`, potency: 99.2 - i * 0.3, quantity: 150, unit: 'mg', expiryAt: at(expIn), status: 'RELEASED' } }));
  }
  for (const [i, [status, expIn]] of ([['RELEASED', 18], ['PENDING_VERIFICATION', 80], ['PENDING_VERIFICATION', 85]] as const).entries()) {
    await prisma.workingStandard.create({ data: { code: `${P}WS-${pad(i + 1)}`, name: `${refs[i % 2].name.replace(' RS', '')} working standard`, referenceStandardId: refs[i % 2].id, potency: 98.9, amountUsed: 20, expiryAt: at(expIn), status, preparedByName: ANALYSTS[i] } });
  }
  const recipe = await prisma.solutionRecipe.create({ data: { code: `${P}SRC-001`, name: 'Phosphate buffer pH 3.0', instructions: 'Dissolve 6.8 g of potassium dihydrogen phosphate in 1000 mL of water; adjust to pH 3.0.', shelfLifeDays: 7 } });
  for (const [i, expIn] of [-1, 3, 6].entries()) {
    await prisma.solution.create({ data: { code: `${P}SOL-${pad(i + 1)}`, recipeId: recipe.id, volume: '1000 mL', preparationRecord: 'Prepared as per recipe.', expiryAt: at(expIn), preparedByName: ANALYSTS[i], status: 'IN_USE' } });
  }
  for (const [i, [inj, max, status]] of ([[1850, 2000, 'IN_USE'], [640, 2000, 'IN_USE'], [120, 1500, 'AVAILABLE']] as const).entries()) {
    await prisma.labColumn.create({ data: { code: `${P}COL-${pad(i + 1)}`, chemistry: 'C18', dimensions: '250 x 4.6 mm, 5 µm', serialNo: `SN-DEMO-${i + 1}`, injections: inj, maxInjections: max, status } });
  }

  // Analyst authorisations: only where a user/method pair has none yet.
  const users = await prisma.user.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, take: 3, select: { id: true, name: true } });
  const methods = await prisma.testMethod.findMany({ orderBy: { createdAt: 'asc' }, take: 2, select: { id: true } });
  let auth = 0;
  for (const [u, user] of users.entries()) {
    for (const [k, method] of methods.entries()) {
      if (await prisma.analystAuthorisation.findUnique({ where: { userId_methodId: { userId: user.id, methodId: method.id } } })) continue;
      await prisma.analystAuthorisation.create({ data: { userId: user.id, userName: user.name, methodId: method.id, status: 'AUTHORISED', authorisedAt: at(-340), validUntil: at([20, 180, -4, 300, 25, 200][(u * 2 + k) % 6]), grantedByName: 'DEMO seed' } });
      auth += 1;
    }
  }
  console.log(`Added ${n} samples, ${batches.length} batches, ${m} monitoring results, ${auth} analyst authorisations and the rest of the practice rows.`);
}

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
