/**
 * Figures for the "Quality tools" widgets on the CAPA, change control and
 * deviation boards: overdue actions, effectiveness checks due, deviations by
 * classification and the root cause Pareto.
 *
 * Counted over the tickets this user may read (workflow type and site), and
 * only for sub-modules that are available.
 */
import { prisma } from '../../lib/prisma';
import { userNames } from '../../lib/record-lookups';
import { moduleSnapshot } from '../../lib/modules/state';
import { getEffectivePermissionKeys, resolveSiteScope, ticketReadScope } from '../../middleware/permissions';
import {
  ACTION_KIND_NAMES, CLASSES, ROOT_CAUSE_NAMES, effectiveClass, effectivenessState, isActionOverdue, kindForModule,
  type ActionKind, type Kind, type RootCauseCategory,
} from './quality-tools.rules';
import type { OverviewInput } from './quality-tools.schema';

const LIMIT = 5000;

export const overview = async (q: OverviewInput, userId: string) => {
  const now = new Date();
  const keys = await getEffectivePermissionKeys(userId);
  const snap = await moduleSnapshot();
  // Readable workflow types → the kind of record, for sub-modules that are not switched off.
  const kindOfType = new Map<string, Kind>();
  for (const typeId of ticketReadScope(keys).typeIds) {
    const mod = snap.typeModule.get(typeId);
    const kind = kindForModule(mod);
    if (kind && (snap.byKey.get(mod!)?.state ?? 'on') !== 'off' && (!q.kind || q.kind === kind)) kindOfType.set(typeId, kind);
  }
  const empty = { overdue_actions: { count: 0, rows: [] }, effectiveness_due: { count: 0, rows: [] }, deviation_classes: [], root_causes: [], investigations: 0 };
  if (!kindOfType.size) return empty;

  const [actions, checks, devs, invs] = await Promise.all([
    prisma.qtAction.findMany({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] }, dueDate: { lt: now } }, orderBy: { dueDate: 'asc' }, take: LIMIT }),
    prisma.qtEffectivenessCheck.findMany({ where: { conclusion: null }, orderBy: { dueDate: 'asc' }, take: LIMIT }),
    prisma.qtDeviationAssessment.findMany({ select: { ticketId: true, computedClass: true, overrideClass: true }, orderBy: { createdAt: 'desc' }, take: LIMIT }),
    prisma.qtInvestigation.findMany({ where: { rootCauseCategory: { not: null } }, select: { ticketId: true, rootCauseCategory: true }, orderBy: { createdAt: 'desc' }, take: LIMIT }),
  ]);
  const ids = [...new Set([...actions, ...checks, ...devs, ...invs].map((r) => r.ticketId))];
  if (!ids.length) return empty;

  const site = await resolveSiteScope(userId);
  const tickets = await prisma.ticket.findMany({
    where: {
      id: { in: ids }, isDeleted: false,
      flows: { some: { workflow: { typeId: { in: [...kindOfType.keys()] } } } },
      ...(site.all ? {} : { OR: [{ siteId: null }, { siteId: { in: site.siteIds } }] }),
    },
    select: { id: true, uniqueId: true, title: true, flows: { orderBy: { createdAt: 'asc' }, take: 1, select: { workflow: { select: { typeId: true } } } } },
  });
  const ticket = new Map(tickets.map((t) => [t.id, { number: t.uniqueId, title: t.title, kind: kindOfType.get(t.flows[0]?.workflow.typeId ?? '') ?? null }]));
  const visible = <T extends { ticketId: string }>(rows: T[]) => rows.filter((r) => ticket.get(r.ticketId)?.kind);

  const lateActions = visible(actions).filter((a) => isActionOverdue(a, now));
  const dueChecks = visible(checks).map((c) => ({ c, state: effectivenessState(c, now) })).filter((x) => x.state === 'OVERDUE' || x.state === 'DUE_SOON');
  const names = await userNames(lateActions.slice(0, 10).map((a) => a.ownerId));

  const classCount = new Map<string, number>();
  for (const d of visible(devs)) {
    const k = effectiveClass(d.computedClass, d.overrideClass) ?? 'NOT_CLASSIFIED';
    classCount.set(k, (classCount.get(k) ?? 0) + 1);
  }
  const causeCount = new Map<string, number>();
  const withCause = visible(invs);
  for (const i of withCause) causeCount.set(i.rootCauseCategory!, (causeCount.get(i.rootCauseCategory!) ?? 0) + 1);

  return {
    overdue_actions: {
      count: lateActions.length,
      rows: lateActions.slice(0, 10).map((a) => ({
        id: a.id, ticket_id: a.ticketId, number: ticket.get(a.ticketId)!.number, description: a.description,
        kind_name: ACTION_KIND_NAMES[a.kind as ActionKind] ?? a.kind, owner_name: a.ownerId ? names.get(a.ownerId) ?? null : null, due_date: a.dueDate,
      })),
    },
    effectiveness_due: {
      count: dueChecks.length,
      rows: dueChecks.slice(0, 10).map(({ c, state }) => ({ id: c.id, ticket_id: c.ticketId, number: ticket.get(c.ticketId)!.number, measure: c.measure, due_date: c.dueDate, overdue: state === 'OVERDUE' })),
    },
    deviation_classes: [...CLASSES, 'NOT_CLASSIFIED'].map((k) => ({ key: k, value: classCount.get(k) ?? 0 })),
    /** Most frequent first: the Pareto order. */
    root_causes: [...causeCount.entries()].sort((x, y) => y[1] - x[1]).map(([key, value]) => ({ key, label: ROOT_CAUSE_NAMES[key as RootCauseCategory] ?? key, value })),
    investigations: withCause.length,
  };
};
