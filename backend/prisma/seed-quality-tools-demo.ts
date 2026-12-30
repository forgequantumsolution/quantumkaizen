/**
 * Practice data for the quality tools on CAPA, change control and deviation
 * records: investigations (5-why and fishbone), deviation classification,
 * batch impact, immediate actions and recurrence decisions, change impact
 * assessments, implementation plans and post-implementation reviews, CAPA
 * action plans and effectiveness checks.
 *
 *   npm run db:seed:quality-tools             add the practice rows
 *   npm run db:seed:quality-tools -- --remove take them out again
 *
 * It only attaches tool data to tickets that already exist and whose number
 * starts with DEMO-DEV-, DEMO-CAP- or DEMO-CHA- (npm run db:seed:qms-dashboard
 * creates them). No ticket is created or changed. Running it twice adds nothing
 * the second time. It needs migration 20261228130000_quality_tools to be
 * applied.
 *
 * The rows are written without audit-trail entries and without electronic
 * signatures: a "signed" practice investigation carries who and when, but no
 * signature row, because signatures are never fabricated.
 */
import { prismaBase as prisma } from '../src/lib/prisma';
import {
  FISHBONE_DEFAULT, IMPACT_AREA_KEYS, classifyChange, classifyDeviation, type DeviationAnswers, type ImpactAreaKey,
} from '../src/modules/quality-tools/quality-tools.rules';

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY);
const pick = <T>(xs: readonly T[], i: number) => xs[i % xs.length]!;

const demoTickets = (tag: string) =>
  prisma.ticket.findMany({
    where: { isDeleted: false, uniqueId: { startsWith: `DEMO-${tag}-` } },
    orderBy: { uniqueId: 'asc' },
    select: { id: true, uniqueId: true, title: true, siteId: true, createdAt: true, flows: { take: 1, orderBy: { createdAt: 'asc' }, select: { isCompleted: true, isRejected: true } } },
  });
type DemoTicket = Awaited<ReturnType<typeof demoTickets>>[number];

const allDemoIds = async () => (await prisma.ticket.findMany({ where: { uniqueId: { startsWith: 'DEMO-' } }, select: { id: true } })).map((t) => t.id);

async function remove() {
  const ids = await allDemoIds();
  const where = { ticketId: { in: ids } };
  await prisma.qtWhyStep.deleteMany({ where });
  await prisma.qtFishboneCause.deleteMany({ where });
  await prisma.qtInvestigation.deleteMany({ where });
  await prisma.qtBatchImpact.deleteMany({ where });
  await prisma.qtDeviationAssessment.deleteMany({ where });
  await prisma.qtAction.deleteMany({ where });
  await prisma.qtImpactArea.deleteMany({ where });
  await prisma.qtChangeAssessment.deleteMany({ where });
  await prisma.qtEffectivenessCheck.deleteMany({ where });
  console.log('Practice quality-tool rows removed from the DEMO- tickets.');
}

const ROOT_CAUSES = ['EQUIPMENT', 'PROCEDURE', 'HUMAN_ERROR', 'EQUIPMENT', 'TRAINING', 'MATERIAL', 'METHOD', 'EQUIPMENT', 'PROCEDURE', 'SUPPLIER', 'ENVIRONMENT', 'HUMAN_ERROR'] as const;
const EQUIPMENT = ['Compression machine 4', 'Coating pan 2', 'Blister line 3', 'Purified water loop', 'Granulator 1', 'Cold room 2'];
const PRODUCTS = ['Paracetamol Tablets 500 mg', 'Amoxicillin Capsules 250 mg', 'Metformin Tablets 850 mg', 'Omeprazole Capsules 20 mg'];
const AREAS = ['Block A granulation', 'Block B compression', 'Packing hall', 'Warehouse', 'QC laboratory'];
const WHYS = [
  ['Why did the event happen?', 'The in-process check was outside its limit.'],
  ['Why was it outside the limit?', 'The machine setting had drifted during the run.'],
  ['Why did the setting drift?', 'A worn part was not holding its adjustment.'],
  ['Why was the worn part still in use?', 'It was not on the preventive maintenance list.'],
  ['Why was it not on the list?', 'The maintenance plan was not updated when the part was introduced.'],
];
const CAUSES: [number, string, 'CONTRIBUTING' | 'ROOT' | 'RULED_OUT'][] = [
  [0, 'Operator new to the line', 'CONTRIBUTING'],
  [0, 'Shift handover not documented', 'RULED_OUT'],
  [1, 'Worn part not holding its adjustment', 'ROOT'],
  [1, 'No alarm on setting drift', 'CONTRIBUTING'],
  [2, 'Maintenance plan not updated', 'ROOT'],
  [3, 'Granule moisture at upper limit', 'RULED_OUT'],
  [4, 'In-process check interval too long', 'CONTRIBUTING'],
  [5, 'Room humidity within limits', 'RULED_OUT'],
];

async function investigation(t: DemoTicket, i: number, user: (n: number) => string | null) {
  const closed = !!t.flows[0]?.isCompleted && !t.flows[0]?.isRejected;
  // Closed records carry a finished investigation; of the open ones two in three have one under way.
  const stage = closed ? 2 : i % 3;
  if (stage === 0) return;
  const done = stage === 2;
  const category = pick(ROOT_CAUSES, i);
  const inv = await prisma.qtInvestigation.create({ data: {
    ticketId: t.id, siteId: t.siteId, status: done ? 'COMPLETED' : 'IN_PROGRESS', fishboneCategories: [...FISHBONE_DEFAULT],
    rootCauseStatement: done || i % 2 === 0 ? 'A worn part did not hold its adjustment and was not covered by the preventive maintenance plan.' : null,
    rootCauseCategory: done || i % 2 === 0 ? category : null,
    conclusion: done ? 'Root cause confirmed by inspection of the part and review of the maintenance plan. Other lines checked: no similar gap found.' : null,
    completedAt: done ? new Date(t.createdAt.getTime() + 12 * DAY) : null, completedById: done ? user(i + 1) : null,
    createdById: user(i), updatedById: user(i),
  } });
  const steps = done ? WHYS.length : 2 + (i % 3);
  await prisma.qtWhyStep.createMany({ data: WHYS.slice(0, steps).map(([why, because], n) => ({
    investigationId: inv.id, ticketId: t.id, siteId: t.siteId, position: n + 1, why: why!, because: because!,
    evidence: n === 2 ? 'Maintenance inspection report' : null, createdById: user(i), updatedById: user(i),
  })) });
  await prisma.qtFishboneCause.createMany({ data: CAUSES.filter((_, n) => done || n % 2 === i % 2).map(([branch, cause, mark]) => ({
    investigationId: inv.id, ticketId: t.id, siteId: t.siteId, category: FISHBONE_DEFAULT[branch]!, cause,
    mark: done ? mark : mark === 'ROOT' ? 'CONTRIBUTING' : mark, evidence: mark === 'RULED_OUT' ? 'Records reviewed: no deviation found.' : null,
    createdById: user(i), updatedById: user(i),
  })) });
}

const DEVIATION_ANSWERS: Partial<DeviationAnswers>[] = [
  {}, { validated_state: true }, {}, { product_quality: true }, { data_integrity: true }, {}, { product_quality: true, batch_released: true },
  { regulatory_filing: true }, {}, { patient_safety: true, product_quality: true }, { batch_released: true }, {},
];
const NO: DeviationAnswers = { patient_safety: false, product_quality: false, data_integrity: false, regulatory_filing: false, validated_state: false, batch_released: false };

async function deviations(user: (n: number) => string | null) {
  const tickets = await demoTickets('DEV');
  for (const [i, t] of tickets.entries()) {
    const closed = !!t.flows[0]?.isCompleted;
    await investigation(t, i, user);
    // One open deviation in six has not been classified yet.
    const answered = closed || i % 6 !== 5;
    const answers = answered ? { ...NO, ...pick(DEVIATION_ANSWERS, i) } : { patient_safety: false };
    const result = classifyDeviation(answers);
    const override = result.class === 'MINOR' && i % 9 === 2;
    const decided = closed || i % 4 === 0;
    await prisma.qtDeviationAssessment.create({ data: {
      ticketId: t.id, siteId: t.siteId, answers, computedClass: result.class, computedReasons: result.reasons,
      classifiedAt: result.class ? new Date(t.createdAt.getTime() + DAY) : null, classifiedById: result.class ? user(i) : null,
      overrideClass: override ? 'MAJOR' : null, overrideReason: override ? 'Third occurrence on the same line within the year.' : null,
      overriddenAt: override ? new Date(t.createdAt.getTime() + 2 * DAY) : null, overriddenById: override ? user(i + 1) : null,
      equipment: i % 5 === 4 ? null : pick(EQUIPMENT, i), productName: i % 4 === 3 ? null : pick(PRODUCTS, i), area: pick(AREAS, i),
      recurrence: decided ? i % 5 === 0 : null,
      recurrenceJustification: decided ? (i % 5 === 0 ? 'Same equipment and root cause category as an earlier deviation this year.' : 'No similar record in the last twelve months.') : null,
      recurrenceDecidedAt: decided ? new Date(t.createdAt.getTime() + 10 * DAY) : null, recurrenceDecidedById: decided ? user(i + 1) : null,
      createdById: user(i), updatedById: user(i),
    } });
    if (i % 3 !== 2) {
      const dispositions = closed ? ['NO_IMPACT', 'NO_IMPACT', 'HOLD', 'REWORK', 'REJECT'] : ['PENDING', 'HOLD', 'NO_IMPACT'];
      await prisma.qtBatchImpact.createMany({ data: Array.from({ length: 1 + (i % 2) }, (_, n) => {
        const disposition = pick(dispositions, i + n);
        return {
          ticketId: t.id, siteId: t.siteId, batchNo: `DEMO-B${String(2600 + i * 2 + n)}`, productName: pick(PRODUCTS, i),
          disposition, rationale: disposition === 'PENDING' ? null : 'Decided on review of the batch record and in-process results.',
          decidedAt: disposition === 'PENDING' ? null : new Date(t.createdAt.getTime() + 5 * DAY), decidedById: disposition === 'PENDING' ? null : user(i + 1),
          createdById: user(i), updatedById: user(i),
        };
      }) });
    }
    const done = closed || i % 2 === 0;
    await prisma.qtAction.create({ data: {
      ticketId: t.id, siteId: t.siteId, kind: 'CONTAINMENT', description: pick(['Line stopped and affected material segregated', 'Affected batch placed on hold', 'Equipment tagged out of use', 'Area cleared and re-cleaned'], i),
      ownerId: user(i), dueDate: new Date(t.createdAt.getTime() + 2 * DAY), status: done ? 'DONE' : 'OPEN',
      doneAt: done ? new Date(t.createdAt.getTime() + DAY) : null, doneById: done ? user(i) : null, createdById: user(i), updatedById: user(i),
    } });
  }
  return tickets.length;
}

const CAPA_ACTIONS: [string, string][] = [
  ['CORRECTIVE', 'Replace the worn part and inspect the full set'],
  ['CORRECTIVE', 'Re-inspect the batches made since the last good check'],
  ['PREVENTIVE', 'Add the part to the preventive maintenance plan'],
  ['PREVENTIVE', 'Revise the SOP to shorten the in-process check interval'],
  ['PREVENTIVE', 'Train the operators on the revised SOP'],
];

async function capas(user: (n: number) => string | null) {
  const tickets = await demoTickets('CAP');
  for (const [i, t] of tickets.entries()) {
    const closed = !!t.flows[0]?.isCompleted && !t.flows[0]?.isRejected;
    await investigation(t, i, user);
    const count = 2 + (i % 3);
    for (let n = 0; n < count; n++) {
      const [kind, description] = pick(CAPA_ACTIONS, i + n);
      // Open CAPAs: the first actions are done, some of the rest are late.
      const done = closed || n < i % 3;
      const verified = done && (closed || (i + n) % 2 === 0);
      const due = closed ? new Date(t.createdAt.getTime() + (20 + n * 10) * DAY) : at((i + n) % 3 === 0 ? -(3 + ((i * 7 + n) % 25)) : 5 + ((i * 5 + n * 9) % 40));
      await prisma.qtAction.create({ data: {
        ticketId: t.id, siteId: t.siteId, kind, description, ownerId: user(i + n), dueDate: due,
        status: done ? 'DONE' : n === i % 3 ? 'IN_PROGRESS' : 'OPEN',
        evidence: done ? 'Work order and updated record attached to the CAPA.' : null,
        doneAt: done ? new Date(Math.min(due.getTime(), Date.now() - DAY)) : null, doneById: done ? user(i + n) : null,
        // Verified by a different person than the owner.
        verifiedAt: verified ? new Date(Math.min(due.getTime() + 2 * DAY, Date.now())) : null, verifiedById: verified ? user(i + n + 1) : null,
        verificationNote: verified ? 'Evidence reviewed against the action.' : null,
        createdById: user(i), updatedById: user(i),
      } });
    }
    if (closed || i % 2 === 0) {
      const byBatches = i % 4 === 1;
      const concluded = closed && i % 5 !== 4;
      const notEffective = concluded && i % 7 === 3;
      await prisma.qtEffectivenessCheck.create({ data: {
        ticketId: t.id, siteId: t.siteId, round: 1,
        measure: 'Number of repeat events of the same kind on the affected line.', successCriteria: 'No repeat event in the review period.',
        dueType: byBatches ? 'BATCHES' : 'DATE', dueDate: byBatches ? null : concluded ? new Date(t.createdAt.getTime() + 90 * DAY) : at(-12 + ((i * 11) % 50)),
        afterBatches: byBatches ? 5 : null,
        result: concluded ? (notEffective ? 'One repeat event was recorded in the review period.' : 'No repeat event was recorded in the review period.') : null,
        conclusion: concluded ? (notEffective ? 'NOT_EFFECTIVE' : 'EFFECTIVE') : null,
        followUpType: notEffective ? 'NEW_CAPA' : null, followUpReference: notEffective ? 'New CAPA to be raised for the repeat event (practice data).' : null,
        concludedAt: concluded ? new Date(t.createdAt.getTime() + 95 * DAY) : null, concludedById: concluded ? user(i + 1) : null,
        createdById: user(i), updatedById: user(i),
      } });
    }
  }
  return tickets.length;
}

const IMPACTED: ImpactAreaKey[][] = [
  ['documents', 'training'], ['documents', 'validation'], ['documents', 'training', 'cleaning', 'validation'], ['regulatory', 'documents', 'stability'],
  ['documents'], ['suppliers', 'documents'], ['computer_systems', 'validation', 'documents'], ['documents', 'training', 'ehs'],
  ['validation', 'stability', 'cleaning', 'documents'], [],
];

async function changes(user: (n: number) => string | null) {
  const tickets = await demoTickets('CHA');
  for (const [i, t] of tickets.entries()) {
    const closed = !!t.flows[0]?.isCompleted && !t.flows[0]?.isRejected;
    const yes = pick(IMPACTED, i);
    // Open changes: one in three is still being assessed, with some areas unanswered.
    const complete = closed || i % 3 !== 1;
    const keys = complete ? IMPACT_AREA_KEYS : IMPACT_AREA_KEYS.filter((_, n) => n % 2 === 0);
    const areas = keys.map((area) => ({ area, impacted: yes.includes(area) ? 'YES' : area === 'ehs' && i % 2 ? 'NA' : 'NO' }));
    await prisma.qtImpactArea.createMany({ data: areas.map((a, n) => ({
      ticketId: t.id, siteId: t.siteId, area: a.area, impacted: a.impacted, assessorId: user(i + n),
      assessment: a.impacted === 'YES' ? 'Impact confirmed; the work is listed in the implementation plan.' : null,
      detail: a.area === 'regulatory' && a.impacted === 'YES' ? 'Type IB variation' : null,
      documents: a.area === 'documents' && a.impacted === 'YES' ? [{ id: null, number: `SOP-PRD-${String(100 + i).padStart(3, '0')}`, title: 'Practice document reference' }] : [],
      assessedAt: new Date(t.createdAt.getTime() + 3 * DAY), createdById: user(i), updatedById: user(i),
    })) });
    const result = classifyChange(areas);
    const signed = complete && (closed || i % 2 === 0);
    const reviewed = closed && i % 4 !== 3;
    await prisma.qtChangeAssessment.create({ data: {
      ticketId: t.id, siteId: t.siteId, computedClass: result.class, computedReasons: result.reasons,
      impactSignedAt: signed ? new Date(t.createdAt.getTime() + 6 * DAY) : null, impactSignedById: signed ? user(i + 1) : null,
      reviewEffective: reviewed ? i % 6 !== 2 : null, reviewUnintendedEffects: reviewed ? i % 6 === 2 : null,
      reviewUnintendedDetails: reviewed && i % 6 === 2 ? 'Cycle time rose slightly on the first two batches.' : null,
      reviewSummary: reviewed ? 'Reviewed after the first three batches made under the change.' : null,
      reviewSignedAt: reviewed ? new Date(t.createdAt.getTime() + 60 * DAY) : null, reviewSignedById: reviewed ? user(i + 2) : null,
      createdById: user(i), updatedById: user(i),
    } });
    const plan: [string, string][] = [
      ['CHANGE_PRE', 'Revise and approve the affected documents'], ['CHANGE_PRE', 'Train the affected staff'],
      ['CHANGE_POST', 'Monitor the first three batches'], ['CHANGE_POST', 'Confirm the old version is withdrawn from use'],
    ];
    for (const [n, [kind, description]] of plan.slice(0, 2 + (i % 3)).entries()) {
      const done = closed || (signed && n === 0);
      const due = closed ? new Date(t.createdAt.getTime() + (15 + n * 12) * DAY) : at((i + n) % 4 === 0 ? -(2 + ((i * 3 + n) % 20)) : 7 + ((i * 4 + n * 6) % 35));
      await prisma.qtAction.create({ data: {
        ticketId: t.id, siteId: t.siteId, kind, description, ownerId: user(i + n), dueDate: due, status: done ? 'DONE' : 'OPEN',
        evidence: done ? 'Completed; reference recorded on the change.' : null,
        doneAt: done ? new Date(Math.min(due.getTime(), Date.now() - DAY)) : null, doneById: done ? user(i + n) : null,
        createdById: user(i), updatedById: user(i),
      } });
    }
  }
  return tickets.length;
}

async function add() {
  const ids = await allDemoIds();
  if (!ids.length) {
    console.log('No DEMO- ticket found. Run npm run db:seed:qms-dashboard first: this seed only attaches data to existing practice tickets.');
    return;
  }
  const where = { ticketId: { in: ids } };
  const existing = (await Promise.all([
    prisma.qtInvestigation.count({ where }), prisma.qtDeviationAssessment.count({ where }), prisma.qtAction.count({ where }),
    prisma.qtChangeAssessment.count({ where }), prisma.qtEffectivenessCheck.count({ where }),
  ])).reduce((a, b) => a + b, 0);
  if (existing) {
    console.log('Practice quality-tool rows are already there. Use --remove first to rebuild them.');
    return;
  }
  const users = await prisma.user.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, take: 4, select: { id: true } });
  const user = (n: number) => (users.length ? pick(users, n).id : null);
  const d = await deviations(user);
  const c = await capas(user);
  const ch = await changes(user);
  console.log(`Quality-tool practice data attached to ${d} deviations, ${c} CAPAs and ${ch} changes.`);
}

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
