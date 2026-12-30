/**
 * Practice data for the CAPA, Change Control and Deviation dashboards, so every
 * widget has something to show: about eleven months of tickets per module, open
 * at each workflow stage, closed on time and late, rejected, on hold, overdue,
 * escalated, with and without a due date or an owner.
 *
 *   npm run db:seed:qms-dashboard             add the practice tickets
 *   npm run db:seed:qms-dashboard -- --remove take them out again
 *
 * Every ticket carries a unique id starting DEMO-CAP-, DEMO-CHA- or DEMO-DEV-,
 * so removal touches nothing else (flows and stage tracking go with the ticket).
 * The real id sequence (CAP-FQS-001 …) is not affected. Running it twice adds
 * nothing the second time.
 *
 * Tickets are written straight to the tables, on the module's existing ACTIVE
 * workflow and its real stages. The workflow engine is not involved, so no SLA
 * timers, notifications, approvals or audit-trail events are created for them:
 * they are for looking at dashboards, not for working through the workflow.
 */
import { prisma } from '../src/lib/prisma';

const DAY = 86_400_000;
const NOW = Date.now();
const pad = (n: number) => String(n).padStart(3, '0');
const CLASSES = ['PRODUCT', 'PROCESS', 'SYSTEM', 'EQUIPMENT', 'DOCUMENTATION', 'TRAINING', 'PROCESS', 'PRODUCT', 'EQUIPMENT', 'PROCESS'] as const;

const MODULES = [
  {
    type: 'Deviation', prefer: 'Deviation', tag: 'DEV', count: 34,
    titles: [
      'Temperature excursion in cold room CR-02', 'Line clearance not recorded before batch start', 'Tablet weight out of limit during compression',
      'Missing second-person check on dispensing record', 'Differential pressure alarm in granulation area', 'Wrong label roll issued to packing line 3',
      'Sampling done outside the approved plan', 'Balance used past its calibration due date', 'Hold time exceeded for granulated blend',
      'Environmental monitoring plate missed in Grade C', 'Foreign particle found during visual inspection', 'Blender speed deviated from batch record',
    ],
  },
  {
    type: 'Change Control', prefer: 'Change Control', tag: 'CHA', count: 30,
    titles: [
      'Change of primary packaging supplier for blister foil', 'Revision of cleaning procedure for coating pan', 'New HPLC column for assay method',
      'Increase of batch size for granulation', 'Replacement of purified water loop pump', 'Update of artwork for carton and leaflet',
      'Addition of an alternate API manufacturer', 'Change of in-process control limits for hardness', 'Software upgrade of the building management system',
      'Relocation of the dispensing booth', 'Revision of stability protocol time points', 'New compression tooling for 500 mg tablets',
    ],
  },
  {
    type: 'CAPA', prefer: 'CAPA Flow', tag: 'CAP', count: 38,
    titles: [
      'Recurring weight variation on compression machine 4', 'Gaps in line clearance records', 'Repeated temperature excursions in cold storage',
      'Audit finding: overdue training records', 'OOS assay result for paracetamol 500 mg', 'Customer complaint: broken tablets in blister',
      'Label mix-up risk on packing line 3', 'Calibration overdue on production balances', 'Incomplete batch record entries',
      'Supplier audit finding: missing change notifications', 'Microbial count trend in purified water', 'Inadequate cleaning verification of shared equipment',
    ],
  },
];
const demoIds = { OR: MODULES.map((m) => ({ uniqueId: { startsWith: `DEMO-${m.tag}-` } })) };

async function remove() {
  // Flows and stage tracking are removed with the ticket (onDelete: Cascade).
  const { count } = await prisma.ticket.deleteMany({ where: demoIds });
  console.log(`Removed ${count} practice tickets.`);
}

/** The workflow's ordinary stages in the order a ticket passes through them. */
async function stagesInOrder(workflowId: string) {
  const stages = await prisma.workflowStage.findMany({ where: { workflowId, isDeleted: false }, select: { id: true, name: true, isInitialStage: true, stageType: true, createdAt: true }, orderBy: { createdAt: 'asc' } });
  const transitions = await prisma.workflowTransition.findMany({ where: { workflowId, isDeleted: false }, select: { fromStageId: true, toStageId: true }, orderBy: { branchOrder: 'asc' } });
  const initial = stages.find((s) => s.isInitialStage);
  if (!initial) return [];
  const order = [initial];
  const seen = new Set([initial.id]);
  for (let i = 0; i < order.length; i++) {
    for (const t of transitions.filter((x) => x.fromStageId === order[i].id)) {
      const next = stages.find((s) => s.id === t.toStageId);
      if (next && !seen.has(next.id)) { seen.add(next.id); order.push(next); }
    }
  }
  return order.filter((s) => s.stageType === 'STAGE');
}

async function add() {
  if (await prisma.ticket.findFirst({ where: demoIds })) {
    console.log('Practice tickets are already there. Use --remove first to rebuild them.');
    return;
  }
  const users = await prisma.user.findMany({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, take: 5, select: { id: true, siteId: true } });
  if (!users.length) throw new Error('No active user found. Run npm run db:seed first.');
  const siteId = users.find((u) => u.siteId)?.siteId ?? (await prisma.site.findFirst({ where: { isActive: true }, select: { id: true } }))?.id ?? null;
  if (!siteId) throw new Error('No site found: a ticket without a site is invisible to site-scoped users.');
  const rank = ['urgent', 'high', 'medium', 'low'];
  const priorities = (await prisma.priority.findMany({ select: { id: true, name: true } })).sort((a, b) => rank.indexOf(a.name.toLowerCase()) - rank.indexOf(b.name.toLowerCase()));
  const severities = await prisma.severity.findMany({ where: { isDeleted: false }, orderBy: { level: 'desc' }, select: { id: true } });
  const departments = await prisma.department.findMany({ orderBy: { name: 'asc' }, take: 6, select: { id: true } });
  const pick = <T,>(rows: T[], i: number): T | undefined => (rows.length ? rows[i % rows.length] : undefined);
  // Urgent and critical are the rare ones: weight the picks towards the middle.
  const WEIGHTED = [1, 2, 1, 3, 2, 0, 2, 1, 3, 2];

  const deviations: string[] = [];
  for (const m of MODULES) {
    const type = await prisma.workflowType.findUnique({ where: { name: m.type }, select: { id: true } });
    const workflows = type ? await prisma.workflow.findMany({ where: { typeId: type.id, isDeleted: false, workflowStatus: 'ACTIVE', isLatestVersion: true, draftOfId: null }, select: { id: true, name: true, version: true } }) : [];
    // The module's main workflow by name; failing that, the one with the most stages.
    let workflow: (typeof workflows)[number] | undefined;
    let stages: Awaited<ReturnType<typeof stagesInOrder>> = [];
    for (const w of workflows) {
      const s = await stagesInOrder(w.id);
      if (w.name === m.prefer ? s.length > 0 : s.length > stages.length && workflow?.name !== m.prefer) { workflow = w; stages = s; }
    }
    if (!workflow || !stages.length) { console.log(`${m.type}: no ACTIVE workflow with an initial stage, skipped.`); continue; }

    for (let i = 0; i < m.count; i++) {
      // Spread over ~11 months, denser towards today.
      const ageDays = Math.round(4 + ((m.count - 1 - i) / (m.count - 1)) ** 1.4 * 320) + (i % 3);
      const created = NOW - ageDays * DAY;
      // Older tickets are mostly closed; one in eleven of those ended in rejection.
      const closed = ageDays > 45 ? i % 4 !== 1 : ageDays > 20 && i % 3 === 0;
      const rejected = closed && i % 11 === 5;
      const dueDays = [30, 45, 60, 30, 90][i % 5];
      const due = i % 9 === 4 ? null : new Date(created + dueDays * DAY);
      // Closed: three in four inside the due date. Open: last touched a few days after opening.
      const cycle = closed ? (i % 4 === 3 ? dueDays + 6 + (i % 13) : Math.round(dueDays * (0.35 + (i % 5) * 0.12))) : Math.min(ageDays, 2 + (i % 4) * 6);
      const ended = Math.min(created + cycle * DAY, NOW - 3_600_000);
      const stageIndex = closed ? stages.length - 1 : Math.min(stages.length - 1, Math.floor((ageDays / 70) * stages.length + (i % 2)));
      const overdue = !closed && !!due && due.getTime() < NOW;
      const onHold = !closed && i % 10 === 7;

      const ticket = await prisma.ticket.create({ data: {
        uniqueId: `DEMO-${m.tag}-${pad(i + 1)}`,
        title: `${m.titles[i % m.titles.length]}${i >= m.titles.length ? ` (${['line 2', 'block B', 'second occurrence'][Math.floor(i / m.titles.length) - 1] ?? 'follow-up'})` : ''}`,
        description: 'Practice record for the dashboards (DEMO seed).',
        priorityId: pick(priorities, WEIGHTED[i % 10])?.id ?? null,
        severityId: pick(severities, WEIGHTED[(i + 3) % 10])?.id ?? null,
        departmentId: pick(departments, i * 2 + (i % 3))?.id ?? null,
        classification: CLASSES[i % CLASSES.length],
        siteId, dueDate: due,
        createdById: users[0].id,
        assigneeId: i % 7 === 6 ? null : users[i % users.length].id,
        escalationLevel: overdue && i % 3 === 0 ? 1 : 0,
        isOnHold: onHold, holdReason: onHold ? 'Waiting for supplier response (practice record).' : null, heldAt: onHold ? new Date(ended) : null, heldById: onHold ? users[0].id : null,
        // A third of the CAPAs were raised from one of the practice deviations.
        parentTicketId: m.tag === 'CAP' && i % 3 === 0 ? deviations[i % deviations.length] ?? null : null,
        createdAt: new Date(created), updatedAt: new Date(ended),
      }, select: { id: true } });
      if (m.tag === 'DEV') deviations.push(ticket.id);

      await prisma.ticketFlow.create({ data: {
        ticketId: ticket.id, workflowId: workflow.id, workflowName: workflow.name, workflowVersion: workflow.version,
        isCompleted: closed, completedAt: closed ? new Date(ended) : null, isRejected: rejected, rejectedAt: rejected ? new Date(ended) : null,
        statusUpdatedAt: new Date(ended), createdAt: new Date(created), updatedAt: new Date(ended),
        currentStages: closed ? undefined : { connect: [{ id: stages[stageIndex].id }] },
      } });

      // Stage history: the stages passed share the elapsed time; an open ticket's current stage is still active.
      // A rejected ticket stopped half way.
      const passed = rejected ? Math.max(1, Math.ceil(stages.length / 2)) : stageIndex + 1;
      const step = (ended - created) / passed;
      await prisma.ticketStageTracking.createMany({ data: stages.slice(0, passed).map((s, k) => {
        const active = !closed && k === passed - 1;
        const enteredAt = new Date(created + k * step);
        const exitedAt = active ? null : new Date(created + (k + 1) * step);
        return {
          ticketId: ticket.id, stageId: s.id, stageName: s.name, stageWorkflowId: workflow.id, enteredAt, exitedAt,
          durationSec: exitedAt ? Math.round((exitedAt.getTime() - enteredAt.getTime()) / 1000) : null,
          isActive: active, isOnHold: active && onHold, performedById: active ? null : users[0].id, createdAt: enteredAt, updatedAt: exitedAt ?? enteredAt,
        };
      }) });
    }
    console.log(`${m.type}: added ${m.count} practice tickets on "${workflow.name}" v${workflow.version} (${stages.length} stages).`);
  }
}

(process.argv.includes('--remove') ? remove() : add())
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
