/**
 * Practice data for on-the-job training (task qualification), so every screen
 * has something to show: six tasks with step checklists, requirements by
 * department, and qualification records in every status with their
 * observations — some expiring soon, some overdue, some waiting for the
 * trainee's acknowledgement or for assessment.
 *
 *   npm run db:seed:ojt             add the practice rows
 *   npm run db:seed:ojt -- --remove take them out again
 *
 * Every task code and qualification number starts with DEMO-; everything else
 * hangs off those rows, so removal touches nothing else. Running it twice adds
 * nothing the second time. It needs migration
 * 20261228140000_lms_on_the_job_training to be applied, and uses the active
 * users already in the database (it creates none). The practice sign-offs
 * carry no electronic signature: they were not signed by anyone.
 */
import { prisma } from '../src/lib/prisma';
import { expiryDate, judgeObservation, type OjtStatus } from '../src/modules/lms/ojt.rules';

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY);
const P = 'DEMO-';
const demo = { startsWith: P };
const pad = (n: number, w = 4) => String(n).padStart(w, '0');

const TASKS: { code: string; title: string; area: string; gxp: boolean; validity: number; requal: 'FULL' | 'REDUCED'; steps: [string, boolean][] }[] = [
  { code: `${P}OJT-T-01`, title: 'Line clearance before packing', area: 'Packing', gxp: true, validity: 24, requal: 'REDUCED', steps: [
    ['Remove all materials and documents of the previous batch', true], ['Check the line, hoppers and conveyors are empty', true], ['Verify the status label and the batch record', true], ['Record the clearance and sign the checklist', false]] },
  { code: `${P}OJT-T-02`, title: 'HPLC system suitability and sample injection', area: 'QC laboratory', gxp: true, validity: 24, requal: 'REDUCED', steps: [
    ['Check the column, mobile phase and method against the test procedure', true], ['Equilibrate and run system suitability', true], ['Confirm suitability criteria are met before samples', true], ['Label vials and enter the sequence', false], ['Record usage in the instrument log', false]] },
  { code: `${P}OJT-T-03`, title: 'Analytical balance: daily check and weighing', area: 'QC laboratory', gxp: true, validity: 12, requal: 'FULL', steps: [
    ['Check level and cleanliness', false], ['Perform the daily check with certified weights', true], ['Weigh within the qualified range and record the printout', true]] },
  { code: `${P}OJT-T-04`, title: 'Gowning for Grade B areas', area: 'Sterile manufacturing', gxp: true, validity: 12, requal: 'FULL', steps: [
    ['Wash and sanitise hands', true], ['Put on garments in the stated order without touching outer surfaces', true], ['Check in the mirror for exposed skin', true], ['Sanitise gloves before entry', true]] },
  { code: `${P}OJT-T-05`, title: 'Tablet compression machine set-up', area: 'Manufacturing', gxp: true, validity: 24, requal: 'REDUCED', steps: [
    ['Verify tooling against the batch record', true], ['Fit punches and dies and check tightness', true], ['Set weight, thickness and hardness and run start-up checks', true], ['Record set-up parameters', false]] },
  { code: `${P}OJT-T-06`, title: 'Warehouse receipt and quarantine labelling', area: 'Warehouse', gxp: false, validity: 0, requal: 'FULL', steps: [
    ['Check the delivery against the purchase order', false], ['Inspect containers for damage and tampering', true], ['Apply quarantine labels and book into the quarantine location', true]] },
];

/** What each practice record looks like: status, supervised passed, independent passed, and its dates in days from today. */
const SHAPES: { status: OjtStatus; sup: number; ind: number; pendingAck?: boolean; failed?: boolean; qualifiedDaysAgo?: number; dueIn?: number }[] = [
  { status: 'QUALIFIED', sup: 3, ind: 1, qualifiedDaysAgo: 200 },
  { status: 'QUALIFIED', sup: 3, ind: 1, qualifiedDaysAgo: 320 },
  { status: 'IN_TRAINING', sup: 1, ind: 0, dueIn: 30 },
  { status: 'IN_TRAINING', sup: 2, ind: 0, pendingAck: true, dueIn: 14 },
  { status: 'AWAITING_ASSESSMENT', sup: 3, ind: 1, dueIn: 10 },
  { status: 'NOT_STARTED', sup: 0, ind: 0, dueIn: 45 },
  { status: 'QUALIFIED', sup: 3, ind: 1, qualifiedDaysAgo: 700 },
  { status: 'IN_TRAINING', sup: 1, ind: 0, failed: true, dueIn: -12 },
  { status: 'PREREQUISITES_PENDING', sup: 0, ind: 0, dueIn: 20 },
  { status: 'EXPIRED', sup: 3, ind: 1, qualifiedDaysAgo: 400 },
  { status: 'QUALIFIED', sup: 3, ind: 1, qualifiedDaysAgo: 345 },
  { status: 'DISQUALIFIED', sup: 3, ind: 1, qualifiedDaysAgo: 150 },
];

async function remove() {
  await prisma.lmsOjtObservation.deleteMany({ where: { qualification: { qualificationNo: demo } } });
  await prisma.lmsOjtQualification.deleteMany({ where: { qualificationNo: demo } });
  await prisma.lmsOjtRequirement.deleteMany({ where: { taskCode: demo } });
  await prisma.lmsOjtTaskStep.deleteMany({ where: { task: { code: demo } } });
  await prisma.lmsOjtTask.deleteMany({ where: { code: demo } });
  console.log('Practice on-the-job training rows removed.');
}

async function add() {
  if (await prisma.lmsOjtTask.count({ where: { code: demo } })) {
    console.log('Practice on-the-job training rows are already there. Nothing added.');
    return;
  }
  const users = await prisma.user.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, take: 14, select: { id: true, name: true, siteId: true, managerId: true, departmentId: true } });
  if (users.length < 3) throw new Error('At least three active users are needed for the practice data.');
  const trainer = users[0]!;
  const assessor = users[1]!;
  const trainees = users.slice(2);

  const tasks = [];
  for (const [i, t] of TASKS.entries()) {
    tasks.push(await prisma.lmsOjtTask.create({
      data: {
        code: t.code, version: 1, status: 'ACTIVE', isLatestVersion: true, title: t.title, area: t.area, gxpCritical: t.gxp,
        description: `Practice task: ${t.title.toLowerCase()}.`, departmentId: trainees[i % trainees.length]!.departmentId,
        requiredObservations: 3, requiredDemonstrations: 1, validityMonths: t.validity, requalRule: t.requal, requalObservations: 1, requalDemonstrations: 1,
        trainerUserIds: [trainer.id, assessor.id], publishedAt: at(-720), publishedById: assessor.id, createdById: assessor.id, updatedById: assessor.id,
        steps: { create: t.steps.map(([text, critical], n) => ({ seq: n + 1, text, critical, createdById: assessor.id, updatedById: assessor.id })) },
      },
      include: { steps: { orderBy: { seq: 'asc' } } },
    }));
  }

  // Requirements: the first two tasks are required for the departments of the first trainees.
  const departments = [...new Set(trainees.map((u) => u.departmentId).filter((x): x is string => !!x))].slice(0, 2);
  for (const [i, departmentId] of departments.entries()) {
    await prisma.lmsOjtRequirement.create({ data: { taskCode: tasks[i]!.code, targetType: 'DEPARTMENT', targetId: departmentId, dueWithinDays: 60, createdById: assessor.id, updatedById: assessor.id } });
  }

  let n = 0;
  let observations = 0;
  for (const [ti, task] of tasks.entries()) {
    // Each task gets a different slice of people and shapes, so the matrix is uneven like a real one.
    for (let k = 0; k < Math.min(trainees.length, 6); k += 1) {
      const user = trainees[(ti * 2 + k) % trainees.length]!;
      const shape = SHAPES[(ti * 5 + k * 3) % SHAPES.length]!;
      if (await prisma.lmsOjtQualification.findFirst({ where: { userId: user.id, taskCode: task.code }, select: { id: true } })) continue;
      n += 1;
      const granted = shape.qualifiedDaysAgo !== undefined ? at(-shape.qualifiedDaysAgo) : null;
      const expiresAt = granted ? expiryDate(granted, task.validityMonths) : null;
      // A record whose date has run out is shown as expired, whatever the shape said.
      const ranOut = shape.status === 'QUALIFIED' && expiresAt && expiresAt.getTime() < Date.now();
      const status: OjtStatus = ranOut ? 'EXPIRED' : shape.status === 'EXPIRED' && !(expiresAt && expiresAt.getTime() < Date.now()) ? 'QUALIFIED' : shape.status;
      const start = granted ? new Date(granted.getTime() - 40 * DAY) : at(-25);
      const q = await prisma.lmsOjtQualification.create({
        data: {
          qualificationNo: `${P}OJT-${pad(n)}`, taskId: task.id, taskCode: task.code, taskVersion: task.version, userId: user.id, siteId: user.siteId,
          status, cycle: 1, requiredObservations: 3, requiredDemonstrations: 1, supervisorId: user.managerId ?? trainer.id,
          dueDate: shape.dueIn !== undefined ? at(shape.dueIn) : null, source: 'DIRECT',
          startedAt: ['NOT_STARTED', 'PREREQUISITES_PENDING'].includes(status) ? null : start,
          sentForAssessmentAt: status === 'AWAITING_ASSESSMENT' ? at(-3) : granted ? new Date(granted.getTime() - 2 * DAY) : null,
          qualifiedAt: granted, qualifiedById: granted ? assessor.id : null, expiresAt,
          assessmentComments: granted ? 'Performed the task correctly and without prompting.' : null,
          expiredAt: status === 'EXPIRED' ? expiresAt : null,
          disqualifiedAt: status === 'DISQUALIFIED' ? at(-20) : null, disqualifiedById: status === 'DISQUALIFIED' ? assessor.id : null,
          disqualifyReason: status === 'DISQUALIFIED' ? 'Practice data: a deviation showed a critical step was skipped.' : null,
          createdById: assessor.id, updatedById: assessor.id,
        },
      });

      const plan: { kind: 'SUPERVISED' | 'INDEPENDENT'; pass: boolean; ack: boolean }[] = [];
      if (shape.failed) plan.push({ kind: 'SUPERVISED', pass: false, ack: true });
      for (let s = 0; s < shape.sup; s += 1) plan.push({ kind: 'SUPERVISED', pass: true, ack: true });
      for (let s = 0; s < shape.ind; s += 1) plan.push({ kind: 'INDEPENDENT', pass: true, ack: true });
      if (shape.pendingAck) plan.push({ kind: 'SUPERVISED', pass: true, ack: false });
      for (const [seq, o] of plan.entries()) {
        const when = new Date(start.getTime() + (seq + 1) * 5 * DAY);
        const firstCritical = task.steps.find((s) => s.critical)?.id;
        const verdict = judgeObservation(task.steps, task.steps.map((s) => ({ step_id: s.id, ok: o.pass || s.id !== firstCritical })));
        if (!verdict.ok) throw new Error(verdict.message);
        await prisma.lmsOjtObservation.create({
          data: {
            qualificationId: q.id, kind: o.kind, seq: seq + 1, performedAt: when, context: `Practice batch B${pad(1000 + n * 7 + seq, 5)}`,
            comments: o.pass ? 'Carried out as written.' : 'A critical step was missed; repeat after coaching.', result: verdict.result,
            steps: verdict.steps as unknown as object[], trainerId: trainer.id === user.id ? assessor.id : trainer.id, trainerName: trainer.id === user.id ? assessor.name : trainer.name,
            trainerBasis: 'NAMED_TRAINER', trainerSignedAt: when, acknowledgedAt: o.ack ? new Date(when.getTime() + DAY) : null, acknowledgedById: o.ack ? user.id : null,
            siteId: user.siteId, createdById: trainer.id, updatedById: trainer.id,
          },
        });
        observations += 1;
      }
    }
  }
  console.log(`Added ${tasks.length} practice tasks, ${departments.length} requirements, ${n} qualification records and ${observations} observations (codes start with ${P}).`);
}

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
