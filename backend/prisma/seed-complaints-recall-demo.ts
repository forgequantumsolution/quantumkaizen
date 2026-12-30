/**
 * Practice data for the Market complaints and Product recall boards, so every
 * widget has something to show: about sixty complaints over twelve months in
 * every status (some late, some repeats, some reportable), three real recalls
 * at different stages and two mock recalls, with batches, distribution lists,
 * notifications, returns, authority notifications and effectiveness checks.
 *
 *   npm run db:seed:complaints-recall             add the practice rows
 *   npm run db:seed:complaints-recall -- --remove take them out again
 *
 * Every complaint and recall number starts with DEMO-; everything else hangs
 * off those rows, so removal touches nothing else. Running it twice adds
 * nothing the second time. It needs migration
 * 20261227170000_complaints_and_recall to be applied. Products and batches
 * are typed text here: no LIMS record is read or changed.
 */
import { prisma } from '../src/lib/prisma';
import { complaintDueDates, detectRepeats, type Severity } from '../src/modules/complaint/complaint.rules';

const DAY = 86_400_000;
const at = (days: number, hour = 10) => new Date(Date.now() + days * DAY + (hour - 12) * 3_600_000);
const P = 'DEMO-';
const pad = (n: number, w = 3) => String(n).padStart(w, '0');
const demo = { startsWith: P };
const pick = <T>(xs: readonly T[], i: number) => xs[i % xs.length]!;

const PRODUCTS = [
  ['Paracetamol Tablets', '500 mg', '10 x 10 blister'],
  ['Amoxicillin Capsules', '250 mg', '10 x 10 blister'],
  ['Metformin Tablets', '850 mg', '3 x 10 blister'],
  ['Omeprazole Capsules', '20 mg', 'Bottle of 30'],
  ['Cetirizine Syrup', '5 mg/5 ml', '60 ml bottle'],
  ['Atorvastatin Tablets', '10 mg', '3 x 10 blister'],
] as const;
const COUNTRIES = ['India', 'India', 'India', 'Kenya', 'Nigeria', 'United Kingdom', 'Germany', 'South Africa'];
const SOURCES = ['CUSTOMER', 'PATIENT', 'HEALTHCARE_PROFESSIONAL', 'DISTRIBUTOR', 'DISTRIBUTOR', 'AUTHORITY'];
const CHANNELS = ['EMAIL', 'PHONE', 'EMAIL', 'WEB', 'LETTER'];
const DEFECTS: Record<string, string[]> = {
  QUALITY_DEFECT: ['Broken tablets', 'Discolouration', 'Foreign particle', 'Low fill volume'],
  PACKAGING: ['Missing leaflet', 'Blister not sealed', 'Wrong batch print', 'Damaged carton'],
  ADVERSE_EVENT: ['Rash after use', 'Nausea'],
  COUNTERFEIT_SUSPECT: ['Unfamiliar pack design'],
  SERVICE: ['Short delivery', 'Late delivery'],
};
const CATEGORIES = ['QUALITY_DEFECT', 'QUALITY_DEFECT', 'PACKAGING', 'PACKAGING', 'QUALITY_DEFECT', 'ADVERSE_EVENT', 'SERVICE', 'COUNTERFEIT_SUSPECT'];
const SEVERITIES: Severity[] = ['MINOR', 'MAJOR', 'MINOR', 'MAJOR', 'CRITICAL', 'MINOR', 'MAJOR'];

async function remove() {
  const recall = { recall: { recallNo: demo } };
  await prisma.complaintLink.deleteMany({ where: { complaint: { complaintNo: demo } } });
  await prisma.recallReturn.deleteMany({ where: recall });
  await prisma.recallDistribution.deleteMany({ where: recall });
  await prisma.recallBatch.deleteMany({ where: recall });
  await prisma.recallAuthorityNotification.deleteMany({ where: recall });
  await prisma.recallEffectivenessCheck.deleteMany({ where: recall });
  await prisma.recallLink.deleteMany({ where: recall });
  await prisma.recall.deleteMany({ where: { recallNo: demo } });
  await prisma.complaint.deleteMany({ where: { complaintNo: demo } });
  console.log('Practice complaint and recall rows removed.');
}

async function add() {
  if (await prisma.complaint.findFirst({ where: { complaintNo: demo } })) {
    console.log('Practice complaint and recall rows are already there. Use --remove first to rebuild them.');
    return;
  }
  const siteId = (await prisma.site.findFirst({ where: { code: 'HQ' }, select: { id: true } }))?.id
    ?? (await prisma.site.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } }))?.id ?? null;
  const users = await prisma.user.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, take: 4, select: { id: true } });
  const user = (i: number) => (users.length ? pick(users, i).id : null);

  // ── Complaints: five a month for a year, older ones further along ──
  const made: { id: string; no: string; productName: string; batchNo: string; category: string | null; defectType: string | null; receivedAt: Date; status: string }[] = [];
  let n = 0;
  for (let age = 350; age >= 2; age -= 6) {
    n += 1;
    const [productName, strength, packSize] = pick(PRODUCTS, n * 5 + Math.floor(n / 4));
    // A few batches attract several complaints, so repeats show up.
    const batchNo = `${productName.slice(0, 3).toUpperCase()}${pad(2400 + (n % 9 === 0 ? 7 : (n * 3) % 14), 4)}`;
    const category = pick(CATEGORIES, n);
    const severity = category === 'ADVERSE_EVENT' || category === 'COUNTERFEIT_SUSPECT' ? 'CRITICAL' : pick(SEVERITIES, n);
    const defectType = pick(DEFECTS[category]!, n);
    const receivedAt = at(-age, 9 + (n % 6));
    const due = complaintDueDates(receivedAt, severity);

    // Status by age: recent ones are early in the flow; a few old ones are left open, hence late.
    const stuck = n % 11 === 0;
    const status = age < 4 ? 'RECEIVED' : age < 10 ? 'CLASSIFIED' : age < 40 || stuck ? 'UNDER_INVESTIGATION' : age < 55 ? (n % 2 ? 'INVESTIGATED' : 'RESPONDED') : n % 17 === 0 ? 'CANCELLED' : 'CLOSED';
    const classified = status !== 'RECEIVED';
    const investigated = ['INVESTIGATED', 'RESPONDED', 'CLOSED'].includes(status);
    const responded = ['RESPONDED', 'CLOSED'].includes(status);
    const ackLate = n % 7 === 0;
    const acknowledgedAt = age < 3 || (status === 'CLASSIFIED' && ackLate) ? null : new Date(receivedAt.getTime() + (ackLate ? 5 : 1) * DAY);
    const reportable = category === 'ADVERSE_EVENT' || category === 'COUNTERFEIT_SUSPECT' || (severity === 'CRITICAL' && n % 2 === 0);
    const daysToClose = { CRITICAL: 24, MAJOR: 38, MINOR: 52 }[severity] + (n % 5) * 3 - 4;
    const closedAt = status === 'CLOSED' ? new Date(Math.min(Date.now() - DAY, receivedAt.getTime() + daysToClose * DAY)) : null;
    const justified = pick(['JUSTIFIED', 'JUSTIFIED', 'NOT_JUSTIFIED', 'INCONCLUSIVE', 'JUSTIFIED'], n);

    const row = await prisma.complaint.create({
      data: {
        complaintNo: `${P}CMP-${pad(n)}`, siteId, status, receivedAt, source: pick(SOURCES, n), channel: pick(CHANNELS, n),
        reporterName: `Practice reporter ${n}`, reporterOrganisation: n % 3 ? `Practice Pharmacy ${n % 12}` : null, reporterEmail: `reporter${n}@example.com`,
        country: pick(COUNTRIES, n * 3), productName, strength, packSize, batchNo, expiryDate: at(400 - age),
        description: `Practice complaint: ${defectType.toLowerCase()} reported for ${productName} ${strength}, batch ${batchNo}.`,
        sampleAvailable: n % 3 !== 0, sampleReceivedAt: n % 3 !== 0 && classified ? new Date(receivedAt.getTime() + 4 * DAY) : null,
        severity: classified ? severity : null, category: classified ? category : null, defectType: classified ? defectType : null,
        classifiedAt: classified ? new Date(receivedAt.getTime() + DAY) : null, classifiedById: classified ? user(n) : null,
        ackDueAt: due.ackDueAt, acknowledgedAt, acknowledgedById: acknowledgedAt ? user(n) : null, ackMethod: acknowledgedAt ? 'Email' : null,
        investigationDueAt: classified ? due.investigationDueAt : null, ownerId: classified && status !== 'CLASSIFIED' ? user(n + 1) : null,
        batchRecordReview: investigated ? (n % 6 === 0 ? 'ANOMALY_FOUND' : 'NO_ANOMALY') : null,
        retainedSampleResult: investigated ? (n % 6 === 0 ? 'DOES_NOT_CONFORM' : n % 5 === 0 ? 'NOT_AVAILABLE' : 'CONFORMS') : null,
        labReference: investigated && n % 2 ? `${P}LAB-${pad(n)}` : null,
        rootCause: investigated ? pick(['Transport and handling damage after dispatch.', 'Blister sealing temperature drifted during the run.', 'No defect confirmed; storage at the pharmacy outside label conditions.', 'Leaflet feeder mis-feed not detected by the camera.'], n) : null,
        rootCauseCategory: investigated ? pick(['Distribution', 'Equipment', 'Storage by customer', 'Packaging line'], n) : null,
        justified: investigated ? justified : null,
        investigationSummary: investigated ? 'Batch record, retained sample and complaint sample reviewed.' : null,
        investigationCompletedAt: investigated ? new Date(receivedAt.getTime() + (daysToClose - 8) * DAY) : null, investigationCompletedBy: investigated ? user(n + 1) : null,
        otherBatchesAffected: investigated ? n % 6 === 0 : null, otherMarketsAffected: investigated ? false : null,
        impactAssessment: investigated ? (n % 6 === 0 ? 'Two neighbouring batches packed on the same line reviewed.' : 'Limited to the batch complained about.') : null,
        reportable: investigated || (status === 'UNDER_INVESTIGATION' && reportable) ? reportable : null,
        reportAuthority: reportable ? pick(['CDSCO', 'MHRA', 'PPB Kenya', 'NAFDAC'], n) : null,
        // A couple of open reportable complaints are past their deadline.
        reportDeadline: reportable ? new Date(receivedAt.getTime() + 15 * DAY) : null,
        reportSubmittedAt: reportable && (responded || n % 2 === 0) && status !== 'UNDER_INVESTIGATION' ? new Date(receivedAt.getTime() + 12 * DAY) : null,
        reportReference: reportable && responded ? `${P}REG-${pad(n)}` : null,
        respondedAt: responded ? new Date(receivedAt.getTime() + (daysToClose - 3) * DAY) : null,
        responseSummary: responded ? 'Findings and the action taken were explained to the complainant; replacement stock offered where justified.' : null,
        respondedById: responded ? user(n) : null,
        closedAt, closedById: closedAt ? user(0) : null, closureSummary: closedAt ? 'Investigation complete and response sent.' : null,
        cancelReason: status === 'CANCELLED' ? 'Duplicate of an earlier complaint from the same reporter.' : null,
        createdById: user(n), updatedById: user(n), createdAt: receivedAt,
      },
      select: { id: true },
    });
    made.push({ id: row.id, no: `${P}CMP-${pad(n)}`, productName, batchNo, category: classified ? category : null, defectType: classified ? defectType : null, receivedAt, status });
  }

  // Repeat flags, worked out by the same rule the application uses.
  let repeats = 0;
  for (const c of made) {
    const r = detectRepeats(c, made);
    if (!r.isRepeat) continue;
    repeats += 1;
    await prisma.complaint.update({ where: { id: c.id }, data: { isRepeat: true, repeatSameBatch: r.sameBatch, repeatSameDefect: r.sameDefect } });
  }

  // ── Recalls: three real ones at different stages, two mock recalls ──
  const RECALLS = [
    { no: 'RCL-001', mock: false, status: 'CLOSED', age: 210, cls: 'II', depth: 'RETAIL', type: 'VOLUNTARY', trigger: 'COMPLAINT', product: 0, title: 'Broken tablets in two batches', returnedShare: 0.93 },
    { no: 'RCL-002', mock: false, status: 'RETRIEVING', age: 24, cls: 'I', depth: 'PATIENT', type: 'MANDATED', trigger: 'AUTHORITY', product: 4, title: 'Microbial limit failure reported by the authority', returnedShare: 0.55 },
    { no: 'RCL-003', mock: false, status: 'NOTIFYING', age: 5, cls: 'III', depth: 'WHOLESALE', type: 'VOLUNTARY', trigger: 'STABILITY', product: 5, title: 'Out-of-specification assay at the 18-month stability point', returnedShare: 0 },
    { no: 'MRC-001', mock: true, status: 'CLOSED', age: 160, cls: 'II', depth: 'WHOLESALE', type: 'VOLUNTARY', trigger: 'OTHER', product: 1, title: 'Annual mock recall', returnedShare: 1 },
    { no: 'MRC-002', mock: true, status: 'EFFECTIVENESS_CHECK', age: 12, cls: 'II', depth: 'RETAIL', type: 'VOLUNTARY', trigger: 'OTHER', product: 2, title: 'Mock recall: night-shift traceability', returnedShare: 1 },
  ] as const;
  const CONSIGNEES = [['Practice Wholesale North', 'WHOLESALER', 'India'], ['Practice Distributors West', 'DISTRIBUTOR', 'India'], ['Practice Hospital Stores', 'HOSPITAL', 'India'], ['Practice Pharma Kenya', 'DISTRIBUTOR', 'Kenya'], ['Practice Retail Chain', 'RETAILER', 'India'], ['Practice Export UK', 'WHOLESALER', 'United Kingdom']] as const;

  for (const [ri, spec] of RECALLS.entries()) {
    const [productName] = PRODUCTS[spec.product];
    const initiatedAt = at(-spec.age, 9);
    const stage = ['INITIATED', 'NOTIFYING', 'RETRIEVING', 'EFFECTIVENESS_CHECK', 'CLOSED'].indexOf(spec.status);
    const closedAt = spec.status === 'CLOSED' ? new Date(initiatedAt.getTime() + (spec.mock ? 2 : 45) * DAY) : null;
    const recall = await prisma.recall.create({
      data: {
        recallNo: `${P}${spec.no}`, siteId, isMock: spec.mock, status: spec.status, title: spec.title, triggerType: spec.trigger,
        triggerReference: spec.trigger === 'COMPLAINT' ? made[3]?.no ?? null : null,
        recallClass: spec.cls, depth: spec.depth, recallType: spec.type, productName,
        reason: spec.mock ? 'Exercise to test that every consignee of a batch can be traced and reached.' : `Practice recall: ${spec.title.toLowerCase()}.`,
        healthHazardSummary: spec.cls === 'I' ? 'Reasonable probability of serious harm in infants; use must stop.' : 'Temporary or reversible effects are possible; the probability of serious harm is remote.',
        markets: 'India, Kenya, United Kingdom', coordinatorId: user(ri), initiatedAt,
        targetCompletionAt: new Date(initiatedAt.getTime() + (spec.cls === 'I' ? 20 : 60) * DAY),
        traceCompletedAt: stage >= 1 ? new Date(initiatedAt.getTime() + (spec.mock ? 3 + ri : 20) * 3_600_000) : null, traceCompletedBy: stage >= 1 ? user(ri) : null,
        decisionRationale: 'Decision of the recall committee.', decidedAt: new Date(initiatedAt.getTime() + 6 * 3_600_000), decidedById: user(0),
        closureSummary: closedAt ? 'Stock retrieved and reconciled; effectiveness confirmed.' : null,
        unaccountedJustification: closedAt && spec.returnedShare < 1 ? 'The balance was dispensed to patients before the recall started.' : null,
        closedAt, closedById: closedAt ? user(0) : null, createdById: user(ri), updatedById: user(ri), createdAt: initiatedAt,
      },
      select: { id: true },
    });

    for (let b = 0; b < (ri === 0 ? 2 : 1); b += 1) {
      const made10k = 10_000 + ri * 2_000;
      const distributed = spec.mock ? made10k : made10k - 1_500;
      const batch = await prisma.recallBatch.create({
        data: {
          recallId: recall.id, siteId, batchNo: `${productName.slice(0, 3).toUpperCase()}${pad(2500 + ri * 10 + b, 4)}`, expiryDate: at(300 - spec.age),
          qtyManufactured: made10k, qtyDistributed: distributed, qtyInStock: made10k - distributed, unit: 'packs', createdById: user(ri), updatedById: user(ri), createdAt: initiatedAt,
        },
        select: { id: true },
      });
      const count = 4 + (ri % 3);
      for (let c = 0; c < count; c += 1) {
        const [consigneeName, consigneeType, country] = pick(CONSIGNEES, c + ri);
        const qtyShipped = Math.floor(distributed / count);
        // In the "notifying" recall the last two consignees are still to be told.
        const notified = stage >= 2 || (stage === 1 && c < count - 2);
        const notifiedAt = notified ? new Date(initiatedAt.getTime() + (1 + (c % 2)) * DAY) : null;
        const line = await prisma.recallDistribution.create({
          data: {
            recallId: recall.id, recallBatchId: batch.id, siteId, consigneeName, consigneeType, country, contact: `recall.contact${c}@example.com`,
            qtyShipped, shippedAt: new Date(initiatedAt.getTime() - 60 * DAY), notifiedAt, notifyChannel: notified ? pick(['EMAIL', 'PHONE', 'LETTER'], c) : null,
            acknowledgedAt: notifiedAt && (stage >= 3 || c % 3 !== 0) ? new Date(notifiedAt.getTime() + 2 * DAY) : null,
            createdById: user(ri), updatedById: user(ri), createdAt: initiatedAt,
          },
          select: { id: true },
        });
        if (stage >= 2 && spec.returnedShare > 0) {
          const back = Math.floor(qtyShipped * spec.returnedShare * (c === 0 && stage === 2 ? 0.4 : 1));
          const destroyed = c % 3 === 2 ? Math.floor(back * 0.2) : 0;
          await prisma.recallReturn.createMany({
            data: [
              { recallId: recall.id, distributionId: line.id, siteId, kind: 'RETURNED', quantity: back - destroyed, recordedOn: new Date(initiatedAt.getTime() + (spec.mock ? 1 : 9 + c) * DAY), reference: `${P}RET-${ri}${b}${c}`, createdById: user(ri), updatedById: user(ri) },
              ...(destroyed ? [{ recallId: recall.id, distributionId: line.id, siteId, kind: 'DESTROYED', quantity: destroyed, recordedOn: new Date(initiatedAt.getTime() + (spec.mock ? 1 : 12 + c) * DAY), reference: `${P}DES-${ri}${b}${c}`, createdById: user(ri), updatedById: user(ri) }] : []),
            ],
          });
        }
      }
    }

    if (!spec.mock) {
      await prisma.recallAuthorityNotification.createMany({
        data: [
          { recallId: recall.id, siteId, authority: 'CDSCO', country: 'India', deadlineAt: new Date(initiatedAt.getTime() + 3 * DAY), submittedAt: stage >= 2 ? new Date(initiatedAt.getTime() + 2 * DAY) : null, reference: stage >= 2 ? `${P}AUTH-${ri}1` : null, createdById: user(ri), updatedById: user(ri) },
          // The recall still being notified has one authority notification past its deadline.
          { recallId: recall.id, siteId, authority: 'PPB Kenya', country: 'Kenya', deadlineAt: new Date(initiatedAt.getTime() + 4 * DAY), submittedAt: stage >= 3 ? new Date(initiatedAt.getTime() + 3 * DAY) : null, createdById: user(ri), updatedById: user(ri) },
        ],
      });
    }
    if (stage >= 3) {
      await prisma.recallEffectivenessCheck.create({
        data: {
          recallId: recall.id, siteId, level: spec.mock ? 'A' : 'B', checkedAt: new Date(initiatedAt.getTime() + (spec.mock ? 1 : 30) * DAY), consigneesTotal: 5, consigneesContacted: spec.mock ? 5 : 4,
          consigneesConfirmed: spec.mock ? 5 : 4, result: 'EFFECTIVE', method: 'Telephone', createdById: user(ri), updatedById: user(ri),
        },
      });
    }
    // The first real recall is linked from the complaint that triggered it.
    if (spec.trigger === 'COMPLAINT' && made[3]) {
      await prisma.complaintLink.create({ data: { complaintId: made[3].id, siteId, entityType: 'RECALL', entityId: recall.id, relation: 'RECALL', label: `${P}${spec.no}`, createdById: user(ri), updatedById: user(ri) } });
    }
  }

  console.log(`Added ${made.length} complaints (${repeats} flagged as repeats), ${RECALLS.filter((r) => !r.mock).length} recalls and ${RECALLS.filter((r) => r.mock).length} mock recalls.`);
}

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
