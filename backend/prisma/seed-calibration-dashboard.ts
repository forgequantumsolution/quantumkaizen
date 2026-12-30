/**
 * Practice data for the Calibration dashboard, so every widget has something
 * to show: about forty instruments across categories, locations and
 * departments, twelve months of completed calibrations (in-house and external,
 * a few found out of tolerance), open work, out-of-tolerance assessments,
 * in-use checks and providers with accreditations near expiry.
 *
 *   npm run db:seed:calibration-dashboard             add the practice rows
 *   npm run db:seed:calibration-dashboard -- --remove take them out again
 *
 * Every instrument, calibration and provider carries the code prefix DEMO-;
 * plans, assessments and checks hang off those rows, so removal touches nothing
 * else. Running it twice adds nothing the second time. It needs instrument
 * categories to exist already (npm run db:seed:calibration, or apply an
 * industry pack in Calibration Configuration).
 */
import { prisma } from '../src/lib/prisma';

const DAY = 86_400_000;
const at = (days: number, hour = 10) => new Date(Date.now() + days * DAY + (hour - 12) * 3_600_000);
const P = 'DEMO-';
const pad = (n: number, w = 3) => String(n).padStart(w, '0');
const demo = { startsWith: P };

const LOCATIONS = ['QC Lab / Bench 2', 'QC Lab / Instrument Room', 'Micro Lab', 'Production / Line 1', 'Production / Line 2', 'Warehouse', 'Stability Room', 'Engineering Workshop'];
const MAKERS = ['Mettler Toledo', 'Agilent', 'Testo', 'Fluke', 'Sartorius', 'Mitutoyo'];

async function remove() {
  const instrument = { instrument: { code: demo } };
  await prisma.inUseVerification.deleteMany({ where: instrument });
  await prisma.outOfToleranceAssessment.deleteMany({ where: { event: { eventNo: demo } } });
  await prisma.calibrationEvent.deleteMany({ where: { eventNo: demo } });
  await prisma.calibrationPlan.deleteMany({ where: instrument });
  await prisma.calibrationInstrument.deleteMany({ where: { code: demo } });
  await prisma.calibrationProvider.deleteMany({ where: { code: demo } });
  console.log('Practice calibration rows removed.');
}

async function add() {
  if (await prisma.calibrationInstrument.findFirst({ where: { code: demo } })) {
    console.log('Practice calibration rows are already there. Use --remove first to rebuild them.');
    return;
  }
  const categories = await prisma.equipmentCategory.findMany({ where: { isDeleted: false, isActive: true }, orderBy: { name: 'asc' }, take: 10 });
  if (!categories.length) throw new Error('No instrument categories found. Run npm run db:seed:calibration or apply an industry pack first.');
  const departments = await prisma.department.findMany({ orderBy: { name: 'asc' }, take: 5, select: { id: true } });
  const siteId = (await prisma.site.findFirst({ where: { code: 'HQ' }, select: { id: true } }))?.id ?? null;
  const users = await prisma.user.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, take: 3, select: { id: true } });

  // Providers: one accreditation about to expire, one lapsed, one in good standing.
  const providerSpec = [
    ['Metrocal Calibration Services', 'EXTERNAL', 45], ['Precision Instrument Labs', 'EXTERNAL', -10], ['OEM Service Centre', 'MANUFACTURER', 300],
  ] as const;
  const providers = [];
  for (const [i, [name, type, expIn]] of providerSpec.entries()) {
    providers.push(await prisma.calibrationProvider.create({ data: {
      code: `${P}CP-${pad(i + 1, 2)}`, name, type, country: 'India', accreditationBody: 'NABL', accreditationNo: `CC-DEMO-${i + 1}`,
      accreditationScope: 'Mechanical, thermal and electro-technical calibration', accreditationExpiry: at(expIn),
    } }));
  }

  // Instruments. `dueIn` is days until the calibration due date (negative = overdue).
  // Most are in date and spread over the next twelve months; the rest cover every
  // other state the status chart draws.
  type State = 'OK' | 'OUT' | 'LIMITED' | 'EXEMPT' | 'UNDER';
  const spec: { dueIn: number; state: State }[] = [
    ...[-140, -75, -45, -22, -9, -3].map((dueIn) => ({ dueIn, state: 'OK' as const })),
    ...[2, 5, 11, 18, 26].map((dueIn) => ({ dueIn, state: 'OK' as const })),
    ...[40, 48, 62, 70, 85, 96, 110, 118, 131, 140, 155, 170, 176, 190, 205, 220, 236, 250, 262, 280, 300, 318, 335, 350].map((dueIn) => ({ dueIn, state: 'OK' as const })),
    { dueIn: 90, state: 'OUT' }, { dueIn: 200, state: 'OUT' }, { dueIn: 150, state: 'LIMITED' }, { dueIn: 0, state: 'EXEMPT' }, { dueIn: 12, state: 'UNDER' },
  ];
  const instruments: { id: string; code: string; planId: string | null; interval: number }[] = [];
  for (const [i, s] of spec.entries()) {
    const cat = categories[i % categories.length];
    const interval = cat.defaultIntervalDays ?? 180;
    // Two reference standards: one past due, one due inside 60 days.
    const standard = i === 3 || i === 11;
    const dueIn = i === 11 ? 40 : s.dueIn;
    const inst = await prisma.calibrationInstrument.create({ data: {
      code: `${P}INS-${pad(i + 1)}`, name: `${cat.name} ${pad(i + 1, 2)}`, categoryId: cat.id, kind: standard ? 'REFERENCE_STANDARD' : cat.kind,
      criticality: (['CRITICAL', 'MAJOR', 'MAJOR', 'MINOR'] as const)[i % 4], siteId, departmentId: departments.length ? departments[i % departments.length].id : null,
      location: LOCATIONS[(i * 3) % LOCATIONS.length], manufacturer: MAKERS[i % MAKERS.length], serialNo: `SN-DEMO-${pad(i + 1, 4)}`,
      status: s.state === 'OUT' ? 'OUT_OF_SERVICE' : 'ACTIVE',
      calibrationStatus: s.state === 'OUT' ? 'OUT_OF_SERVICE' : s.state === 'LIMITED' ? 'LIMITED_USE' : s.state === 'EXEMPT' ? 'NOT_REQUIRED' : s.state === 'UNDER' ? 'UNDER_CALIBRATION' : dueIn < 0 ? 'OVERDUE' : dueIn <= 30 ? 'DUE_SOON' : 'CALIBRATED',
      isCalibrationRequired: s.state !== 'EXEMPT', exemptionReason: s.state === 'EXEMPT' ? 'Indication only; no quality decision is taken from this device.' : null,
      lastCalibratedAt: s.state === 'EXEMPT' ? null : at(dueIn - interval), calibrationDueAt: s.state === 'EXEMPT' ? null : at(dueIn),
    } });
    // Two instruments are left without a plan, so the "no calibration plan" figure has something to count.
    const plan = s.state === 'EXEMPT' || i === 20 || i === 27 ? null : await prisma.calibrationPlan.create({ data: {
      instrumentId: inst.id, version: 1, intervalType: 'DAYS', intervalValue: interval, intervalJustification: 'Category default interval.',
      providerType: i % 3 === 0 ? 'INTERNAL' : 'EXTERNAL', providerId: i % 3 === 0 ? null : providers[i % 2 === 0 ? 0 : 2].id, nextDueAt: at(dueIn),
    } });
    instruments.push({ id: inst.id, code: inst.code, planId: plan?.id ?? null, interval });
  }

  // Completed calibrations: four to six a month for twelve months. Most are done
  // on or before the scheduled date; roughly one in eight is found out of tolerance.
  let n = 0;
  const failed: { eventId: string; performedAt: Date }[] = [];
  for (let month = 11; month >= 0; month--) {
    const perMonth = 4 + ((month * 5) % 3);
    for (let k = 0; k < perMonth; k++) {
      n += 1;
      const inst = instruments[n % instruments.length];
      const scheduledIn = -(month * 30 + 3 + k * 5);
      const lateBy = n % 6 === 0 ? 4 : -1; // days after (or before) the scheduled date
      const performedAt = at(scheduledIn + lateBy);
      const fail = n % 8 === 0;
      const providerType = (['INTERNAL', 'EXTERNAL', 'EXTERNAL', 'INTERNAL', 'MANUFACTURER'] as const)[n % 5];
      const ev = await prisma.calibrationEvent.create({ data: {
        eventNo: `${P}CAL-${pad(n, 4)}`, instrumentId: inst.id, planId: inst.planId, planVersion: inst.planId ? 1 : null, type: 'PERIODIC', status: 'APPROVED', siteId,
        scheduledFor: at(scheduledIn), startedAt: performedAt, performedAt, providerType,
        providerId: providerType === 'EXTERNAL' ? providers[0].id : providerType === 'MANUFACTURER' ? providers[2].id : null,
        performedById: providerType === 'INTERNAL' ? users[n % Math.max(1, users.length)]?.id ?? null : null,
        performedByExternal: providerType === 'INTERNAL' ? null : 'Agency technician',
        assignedToId: users[n % Math.max(1, users.length)]?.id ?? null,
        asFoundOutcome: fail ? 'FAIL' : 'PASS', asLeftOutcome: 'PASS', overallOutcome: 'PASS', adjustmentMade: fail,
        certificateNo: `${P}CC-${pad(n, 4)}`, nextDueAt: new Date(performedAt.getTime() + inst.interval * DAY),
        reviewedAt: new Date(performedAt.getTime() + DAY), approvedAt: new Date(performedAt.getTime() + 2 * DAY), createdAt: at(scheduledIn - 14),
      } });
      if (fail) failed.push({ eventId: ev.id, performedAt });
    }
  }
  const completed = n;

  // Open work: every stage of the pipeline, with one scheduled calibration already past its date.
  const openSpec = [
    ['SCHEDULED', -6, false], ['SCHEDULED', 4, true], ['SCHEDULED', 9, false], ['IN_PROGRESS', -1, true], ['IN_PROGRESS', 2, true],
    ['PENDING_REVIEW', -3, true], ['PENDING_REVIEW', -2, true], ['PENDING_APPROVAL', -5, true], ['REJECTED', -8, true],
  ] as const;
  for (const [i, [status, scheduledIn, assigned]] of openSpec.entries()) {
    n += 1;
    const inst = instruments[(i * 4 + 1) % instruments.length];
    const done = status === 'PENDING_REVIEW' || status === 'PENDING_APPROVAL' || status === 'REJECTED';
    await prisma.calibrationEvent.create({ data: {
      eventNo: `${P}CAL-${pad(n, 4)}`, instrumentId: inst.id, planId: inst.planId, planVersion: inst.planId ? 1 : null, type: 'PERIODIC', status, siteId,
      scheduledFor: at(scheduledIn), startedAt: status === 'SCHEDULED' ? null : at(scheduledIn), performedAt: done ? at(scheduledIn) : null,
      providerType: 'INTERNAL', assignedToId: assigned ? users[i % Math.max(1, users.length)]?.id ?? null : null,
      asFoundOutcome: done ? 'PASS' : null, asLeftOutcome: done ? 'PASS' : null, overallOutcome: done ? 'PASS' : null,
      rejectionReason: status === 'REJECTED' ? 'Reference standard certificate not attached.' : null, createdAt: at(scheduledIn - 14),
    } });
  }

  // Out-of-tolerance assessments: one per failed calibration. The three newest
  // are still open, one at each stage; the older ones were closed in about twelve days.
  const openStages = ['OPEN', 'IMPACT_IN_PROGRESS', 'PENDING_QA_APPROVAL'] as const;
  for (const [i, f] of [...failed].reverse().entries()) {
    const open = i < openStages.length;
    await prisma.outOfToleranceAssessment.create({ data: {
      eventId: f.eventId, status: open ? openStages[i] : 'CLOSED', createdAt: f.performedAt,
      impactWindowFrom: new Date(f.performedAt.getTime() - 180 * DAY), impactWindowTo: f.performedAt, maxObservedError: 0.02 + i * 0.004,
      affectedBatchRefs: i % 2 === 0 ? [`${P}BATCH-${pad(i + 1)}`] : [], lastScannedAt: open && i === 0 ? null : new Date(f.performedAt.getTime() + DAY),
      disposition: open ? null : i % 3 === 0 ? 'IMPACT_CONFIRMED' : 'NO_IMPACT', justification: open ? null : 'Impact assessed against results produced since the last passing calibration.',
      assessedAt: open && i === 0 ? null : new Date(f.performedAt.getTime() + 3 * DAY), approvedAt: open ? null : new Date(f.performedAt.getTime() + 12 * DAY),
    } });
  }

  // In-use checks: a daily check on three instruments for sixty days, a few failed,
  // the latest failure with a hold raised but no hold reference yet.
  let checks = 0;
  for (const [i, inst] of instruments.slice(12, 15).entries()) {
    for (let day = 60; day >= 1; day--) {
      const fail = (day + i * 7) % 19 === 0;
      await prisma.inUseVerification.create({ data: {
        instrumentId: inst.id, performedAt: at(-day, 8), performedById: users[i % Math.max(1, users.length)]?.id ?? null, shift: 'A', outcome: fail ? 'FAIL' : 'PASS',
        readings: [{ label: 'Check point', nominal: 100, observed: fail ? 100.9 : 100.1, inTolerance: !fail }],
        holdTriggered: fail, holdRef: fail && day > 19 ? `${P}HOLD-${pad(day)}` : null, holdWindowFrom: fail ? at(-day - 1, 8) : null, createdAt: at(-day, 8),
      } });
      checks += 1;
    }
  }

  console.log(`Added ${instruments.length} instruments, ${providers.length} providers, ${completed} completed and ${openSpec.length} open calibrations, ${failed.length} out-of-tolerance assessments and ${checks} in-use checks.`);
}

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
