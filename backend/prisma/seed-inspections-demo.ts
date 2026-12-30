/**
 * Practice data for the Inspection management board, so every widget has
 * something to show: nine inspections over eighteen months in every status
 * (planned, in progress with a live request log, response due and overdue,
 * commitments in progress, closed), with requests, observations, commitments
 * and readiness checklists.
 *
 *   npm run db:seed:inspections             add the practice rows
 *   npm run db:seed:inspections -- --remove take them out again
 *
 * Every inspection number starts with DEMO-; everything else hangs off those
 * rows, so removal touches nothing else. Running it twice adds nothing the
 * second time. It needs migration 20261228100000_inspection_management to be
 * applied. No signature and no audit trail entry is fabricated: the rows are
 * written past the audit interceptor and carry no e-signature.
 */
import { prismaBase as prisma } from '../src/lib/prisma';
import { DEFAULT_READINESS_TEMPLATE, responseDueDate } from '../src/modules/inspection/inspection.rules';

const DAY = 86_400_000;
const MIN = 60_000;
const at = (days: number, hour = 10) => new Date(Math.floor(Date.now() / DAY) * DAY + days * DAY + hour * 3_600_000);
const P = 'DEMO-';
const demo = { startsWith: P };
const pick = <T>(xs: readonly T[], i: number) => xs[i % xs.length]!;

const AREAS = ['Quality system', 'Production', 'Laboratory controls', 'Materials', 'Facilities and equipment', 'Packaging and labelling', 'Data integrity'];
const OBSERVATIONS = [
  'Deviations are not always investigated within the time set in the procedure; three of twelve reviewed were closed late without a documented extension.',
  'The audit trail of the chromatography data system is not reviewed before batch release for all analyses.',
  'Cleaning verification records for the granulation suite do not identify the person who performed the visual check.',
  'Temperature mapping of warehouse zone B has not been repeated after the racking layout was changed.',
  'Training records of two operators did not show training on the current version of the line clearance procedure.',
  'The supplier of a primary packaging material was approved without an on-site audit or a documented justification.',
  'Logbook entries for the balance in the dispensing area were corrected without a reason for the change.',
  'Consider trending environmental monitoring results per room rather than per grade.',
];
const REQUESTS = [
  'Site master file, current version', 'Organisation chart of the quality unit', 'List of deviations for the last 12 months', 'Batch record of the last released lot of the product in scope',
  'Validation master plan', 'Cleaning validation report for the granulation suite', 'Training matrix for production operators', 'Calibration schedule for the QC laboratory',
  'List of open CAPAs with due dates', 'Audit trail review procedure', 'Water system trend report', 'Approved supplier list', 'Stability summary for the product in scope',
  'Complaint log for the last 24 months', 'Change control log for the last 12 months', 'Self-inspection schedule and last report',
];
const CLASSES = ['MAJOR', 'MINOR', 'MAJOR', 'MINOR', 'MINOR', 'CRITICAL', 'MINOR', 'RECOMMENDATION'];

interface Plan {
  n: number; title: string; authority: string; authorityName?: string; type: string; announced: boolean; status: string;
  /** Days from today of the planned start; the inspection lasts `length` days. */
  start: number; length: number; outcome?: string; observations: number; requests: number;
  /** Days from close-out at which the response was submitted, when it was. */
  submittedAfter?: number;
}

const PLANS: Plan[] = [
  { n: 1, title: 'Routine GMP inspection, solid oral dosage', authority: 'CDSCO', type: 'ROUTINE_GMP', announced: true, status: 'CLOSED', start: -520, length: 3, outcome: 'COMPLIANT_WITH_OBSERVATIONS', observations: 3, requests: 12, submittedAfter: 12 },
  { n: 2, title: 'Pre-approval inspection, metformin 850 mg', authority: 'FDA', type: 'PRE_APPROVAL', announced: true, status: 'CLOSED', start: -400, length: 5, outcome: 'VAI', observations: 4, requests: 16, submittedAfter: 14 },
  { n: 3, title: 'Customer quality audit', authority: 'CUSTOMER_AUDIT', authorityName: 'Northbridge Pharma Ltd', type: 'ROUTINE_GMP', announced: true, status: 'CLOSED', start: -300, length: 2, outcome: 'ACCEPTABLE', observations: 0, requests: 8 },
  { n: 4, title: 'Routine GMP inspection', authority: 'EMA_MEMBER_STATE', authorityName: 'Germany (Regierungspräsidium)', type: 'ROUTINE_GMP', announced: true, status: 'COMMITMENTS_IN_PROGRESS', start: -150, length: 4, outcome: 'COMPLIANT_WITH_OBSERVATIONS', observations: 5, requests: 14, submittedAfter: 15 },
  { n: 5, title: 'For-cause inspection after market complaint', authority: 'STATE_FDA', authorityName: 'State drug control department', type: 'FOR_CAUSE', announced: false, status: 'RESPONSE_SUBMITTED', start: -60, length: 2, observations: 2, requests: 9, submittedAfter: 13 },
  { n: 6, title: 'WHO prequalification inspection', authority: 'WHO', type: 'ROUTINE_GMP', announced: true, status: 'RESPONSE_DUE', start: -32, length: 4, observations: 4, requests: 15 },
  { n: 7, title: 'Follow-up inspection', authority: 'MHRA', type: 'FOLLOW_UP', announced: true, status: 'RESPONSE_DUE', start: -12, length: 2, observations: 3, requests: 10 },
  { n: 8, title: 'Surveillance inspection, sterile unit', authority: 'FDA', type: 'ROUTINE_GMP', announced: false, status: 'IN_PROGRESS', start: -1, length: 5, observations: 1, requests: 14 },
  { n: 9, title: 'ISO 13485 surveillance audit', authority: 'NOTIFIED_BODY', authorityName: 'TÜV', type: 'ROUTINE_GMP', announced: true, status: 'PLANNED', start: 21, length: 2, observations: 0, requests: 0 },
  { n: 10, title: 'Remote desktop assessment', authority: 'TGA', type: 'REMOTE_DESKTOP', announced: true, status: 'PLANNED', start: 75, length: 3, observations: 0, requests: 0 },
];

async function remove() {
  const inspection = { inspection: { inspectionNo: demo } };
  await prisma.inspectionCommitment.deleteMany({ where: inspection });
  await prisma.inspectionObservation.deleteMany({ where: inspection });
  await prisma.inspectionRequest.deleteMany({ where: inspection });
  await prisma.inspectionReadinessItem.deleteMany({ where: inspection });
  await prisma.inspection.deleteMany({ where: { inspectionNo: demo } });
  console.log('Practice inspection rows removed.');
}

async function add() {
  if (await prisma.inspection.findFirst({ where: { inspectionNo: demo } })) {
    console.log('Practice inspection rows are already there. Use --remove first to rebuild them.');
    return;
  }
  const siteId = (await prisma.site.findFirst({ where: { code: 'HQ' }, select: { id: true } }))?.id
    ?? (await prisma.site.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } }))?.id ?? null;
  const users = await prisma.user.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, take: 5, select: { id: true } });
  const user = (i: number) => (users.length ? pick(users, i).id : null);
  const now = Date.now();

  for (const p of PLANS) {
    const started = !['PLANNED'].includes(p.status);
    const closedOut = started && p.status !== 'IN_PROGRESS';
    const plannedStart = at(p.start, 9);
    const plannedEnd = at(p.start + p.length - 1, 17);
    const actualEnd = closedOut ? plannedEnd : null;
    const responseDueAt = actualEnd ? responseDueDate(actualEnd, p.authority) : null;
    const submitted = actualEnd && p.submittedAfter ? new Date(actualEnd.getTime() + p.submittedAfter * DAY) : null;
    const stamp = { siteId, createdById: user(0), updatedById: user(0) };

    const ins = await prisma.inspection.create({
      data: {
        inspectionNo: `${P}INS-${String(p.n).padStart(3, '0')}`, status: p.status, title: p.title, authority: p.authority, authorityName: p.authorityName ?? null,
        inspectionType: p.type, announced: p.announced, scopeSites: ['Main manufacturing site'], scopeProducts: [pick(['Metformin Tablets 850 mg', 'Paracetamol Tablets 500 mg', 'Omeprazole Capsules 20 mg'], p.n)],
        scopeSystems: ['Quality system', 'Laboratory controls', pick(['Production', 'Materials', 'Packaging and labelling'], p.n)],
        plannedStart, plannedEnd, actualStart: started ? plannedStart : null, actualEnd,
        leadInspector: pick(['Dr A. Mehta', 'J. Carter', 'M. Schneider', 'P. Okafor'], p.n), inspectors: [pick(['R. Iyer', 'L. Nguyen', 'S. Becker'], p.n)],
        hostId: user(0), coordinatorId: user(1), scribeId: user(2), backRoomLeadId: user(3),
        outcome: p.outcome ?? null, authorityReference: closedOut && p.observations ? `REF-${2000 + p.n}` : null,
        responseDueAt, responseApprovedAt: submitted ? new Date(submitted.getTime() - DAY) : null, responseApprovedById: submitted ? user(0) : null,
        responseSubmittedAt: submitted, responseReference: submitted ? `RESP-${p.n}` : null,
        closedAt: p.status === 'CLOSED' ? new Date((submitted ?? actualEnd!).getTime() + 90 * DAY) : null, closedById: p.status === 'CLOSED' ? user(0) : null,
        closureSummary: p.status === 'CLOSED' ? 'All commitments completed and accepted by the authority.' : null,
        ...stamp,
      },
    });

    // Request log. For the inspection in progress the last requests are still open, two of them past the 30-minute target.
    const requestIds: string[] = [];
    for (let r = 0; r < p.requests; r += 1) {
      const live = p.status === 'IN_PROGRESS';
      const openLive = live && r >= p.requests - 5;
      const askedAt = openLive
        ? new Date(now - [8, 17, 26, 44, 71][p.requests - 1 - r]! * MIN)
        : live ? new Date(now - (26 * 60 - r * 40) * MIN) : new Date(plannedStart.getTime() + (Math.floor(r / 6) * 24 * 60 + (r % 6) * 55 + 30) * MIN);
      const declined = !openLive && r % 9 === 8;
      const took = [9, 14, 22, 12, 41, 18, 27][r % 7]!;
      const done = new Date(askedAt.getTime() + took * MIN);
      const status = openLive ? pick(['OPEN', 'RETRIEVING', 'UNDER_REVIEW'], r) : declined ? 'DECLINED' : 'PROVIDED';
      const row = await prisma.inspectionRequest.create({
        data: {
          inspectionId: ins.id, requestNo: r + 1, askedAt, inspectorName: ins.leadInspector, description: pick(REQUESTS, r + p.n), assignedToId: user(r + 1), status,
          providedAt: status === 'PROVIDED' ? done : null, declinedAt: declined ? done : null,
          providedDescription: status === 'PROVIDED' ? 'Controlled copy handed to the front room' : null,
          reviewedById: status === 'PROVIDED' || status === 'UNDER_REVIEW' ? user(3) : null, reviewedAt: status === 'PROVIDED' ? done : null,
          declineReason: declined ? 'Outside the scope of this inspection; agreed with the lead inspector.' : null, ...stamp,
        },
      });
      requestIds.push(row.id);
    }

    // Observations, their responses and commitments.
    let commitmentNo = 0;
    for (let o = 0; o < p.observations; o += 1) {
      const classification = pick(CLASSES, o + p.n);
      const responded = !!submitted || (p.status === 'RESPONSE_DUE' && o < p.observations - 1);
      const obs = await prisma.inspectionObservation.create({
        data: {
          inspectionId: ins.id, observationNo: o + 1, text: pick(OBSERVATIONS, o + p.n * 3), classification, authorityReference: p.authority === 'FDA' ? `483 item ${o + 1}` : `Finding ${o + 1}`,
          area: pick(AREAS, o + p.n), requestIds: requestIds.length ? [pick(requestIds, o * 3)] : [],
          rootCauseSummary: responded ? 'The procedure did not require a second check and workload was not tracked against the due dates.' : null,
          responseText: responded ? 'We accept the observation. The procedure is being revised, staff retrained and the backlog cleared; effectiveness will be checked after three months.' : null,
          responseUpdatedAt: responded ? new Date((actualEnd ?? plannedEnd).getTime() + 5 * DAY) : null, responseUpdatedById: responded ? user(1) : null, ...stamp,
        },
      });
      if (!responded || classification === 'RECOMMENDATION') continue;
      for (const kind of ['CORRECTIVE', 'PREVENTIVE'] as const) {
        commitmentNo += 1;
        const base = (submitted ?? new Date(now)).getTime();
        // Closed inspections: all done. Otherwise a mix of done, late, due soon and further out.
        const offset = p.status === 'CLOSED' ? 45 : [30, 75, 100, 125, 150, 185, 60, 140, 110, 200][(commitmentNo + p.n) % 10]!;
        const dueAt = new Date(Math.floor((base + offset * DAY) / DAY) * DAY + 17 * 3_600_000);
        const completed = p.status === 'CLOSED' || (!!submitted && dueAt.getTime() < now && commitmentNo % 3 !== 0);
        await prisma.inspectionCommitment.create({
          data: {
            inspectionId: ins.id, observationId: obs.id, commitmentNo, kind,
            description: kind === 'CORRECTIVE' ? `Correct the records and clear the backlog identified in observation ${o + 1}.` : `Revise the procedure and retrain staff so that observation ${o + 1} cannot recur.`,
            ownerId: user(commitmentNo), dueAt, status: completed ? 'COMPLETED' : 'OPEN',
            completedAt: completed ? new Date(Math.min(dueAt.getTime() - 3 * DAY, now - DAY)) : null, completedById: completed ? user(commitmentNo) : null,
            completionNote: completed ? 'Completed; evidence filed with the response package.' : null, ...stamp,
          },
        });
      }
    }

    // Readiness checklist: complete for past inspections, part-way for the planned ones.
    const planned = p.status === 'PLANNED';
    await prisma.inspectionReadinessItem.createMany({
      data: DEFAULT_READINESS_TEMPLATE.map((t, n) => ({
        inspectionId: ins.id, area: t.area, item: t.item, ownerId: user(n), sortOrder: n,
        status: !planned ? 'READY' : p.n === 9 ? pick(['READY', 'READY', 'IN_PROGRESS', 'READY', 'NOT_READY', 'IN_PROGRESS', 'NOT_STARTED'], n) : pick(['NOT_STARTED', 'IN_PROGRESS', 'NOT_STARTED'], n),
        evidenceNote: !planned ? 'Checked during the readiness review.' : null, ...stamp,
      })),
    });
  }
  console.log(`Added ${PLANS.length} practice inspections (${P}INS-001 to ${P}INS-${String(PLANS.length).padStart(3, '0')}).`);
}

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
