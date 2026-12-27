/**
 * Quality records for the main dashboard: every workflow ticket (CAPA, change
 * control, deviation and any other workflow type) the caller may read, rolled
 * up per module. Scoped exactly like the ticket list: only the workflow types
 * the caller holds `wf_type.<id>.read` for, and only the sites they may see.
 */
import { prisma } from '../../lib/prisma';
import { getEffectivePermissionKeys, ticketReadScope, resolveSiteScope, siteFilterFor } from '../../middleware/permissions';
import type { RecordsQuery } from './dashboard.schema';

const DAY = 86_400_000;
const AGE_BUCKETS: [string, number][] = [['0–7 d', 7], ['8–15 d', 15], ['16–30 d', 30], ['31–60 d', 60], ['> 60 d', Infinity]];
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** The reporting window: a calendar year (up to today), or the last `days`. */
function windowOf(q: RecordsQuery) {
  const now = new Date();
  if (q.year) {
    const until = new Date(Math.min(+new Date(q.year + 1, 0, 1), +now));
    return { now, since: new Date(q.year, 0, 1), until };
  }
  return { now, since: new Date(+now - q.days * DAY), until: now };
}

export async function qualityRecords(userId: string, q: RecordsQuery) {
  const keys = await getEffectivePermissionKeys(userId);
  const scope = ticketReadScope(keys);
  const { now, since, until } = windowOf(q);
  const base = { generated_at: now.toISOString(), period_days: q.year ? null : q.days, year: q.year ?? null };

  // Months on the trend axis, oldest first.
  const months: string[] = [];
  for (let d = new Date(since.getFullYear(), since.getMonth(), 1); d < until; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(monthKey(d));

  if (!scope.typeIds.length) return { ...base, readable: false, modules: [], totals: null, monthly: [], ageing: [], overdue: [] };

  const siteScope = await resolveSiteScope(userId);
  const siteWhere = siteFilterFor(siteScope, q.siteId);
  const tickets = await prisma.ticket.findMany({
    where: {
      isDeleted: false,
      ...(siteWhere ? { siteId: siteWhere } : {}),
      flows: { some: { workflow: { typeId: { in: scope.typeIds } } } },
    },
    select: {
      id: true, uniqueId: true, title: true, createdAt: true, dueDate: true, isOnHold: true, escalationLevel: true,
      assignee: { select: { name: true } },
      flows: {
        orderBy: { createdAt: 'asc' },
        select: {
          isCompleted: true, completedAt: true, isRejected: true,
          workflow: { select: { type: { select: { id: true, name: true } } } },
          currentStages: { select: { name: true } },
        },
      },
    },
  });

  type Mod = {
    type_id: string; name: string; total: number; open: number; overdue: number; on_hold: number; escalated: number; no_due_date: number;
    opened_in_period: number; closed_in_period: number; rejected_in_period: number; closed_with_due: number; closed_on_time: number; days_to_close: number[];
  };
  const mods = new Map<string, Mod>();
  const monthly = new Map(months.map((m) => [m, { month: m, opened: 0, closed: 0 }]));
  const ageing = AGE_BUCKETS.map(([bucket]) => ({ bucket, count: 0 }));
  const overdue: { id: string; record: string; title: string; module: string; type_id: string; stage: string | null; owner: string | null; due_date: string; days_late: number; on_hold: boolean }[] = [];
  const inWindow = (d: Date) => d >= since && d < until;

  for (const t of tickets) {
    // A ticket belongs to the module of its first flow in a type the caller can read.
    const flow = t.flows.find((f) => f.workflow.type && scope.typeIds.includes(f.workflow.type.id));
    if (!flow?.workflow.type) continue;
    const type = flow.workflow.type;
    let m = mods.get(type.id);
    if (!m) {
      m = { type_id: type.id, name: type.name, total: 0, open: 0, overdue: 0, on_hold: 0, escalated: 0, no_due_date: 0, opened_in_period: 0, closed_in_period: 0, rejected_in_period: 0, closed_with_due: 0, closed_on_time: 0, days_to_close: [] };
      mods.set(type.id, m);
    }
    m.total++;
    if (inWindow(t.createdAt)) { m.opened_in_period++; const b = monthly.get(monthKey(t.createdAt)); if (b) b.opened++; }

    if (flow.isCompleted) {
      const ended = flow.completedAt;
      if (ended && inWindow(ended)) {
        const b = monthly.get(monthKey(ended)); if (b) b.closed++;
        if (flow.isRejected) m.rejected_in_period++;
        else {
          m.closed_in_period++;
          m.days_to_close.push((+ended - +t.createdAt) / DAY);
          if (t.dueDate) { m.closed_with_due++; if (ended <= t.dueDate) m.closed_on_time++; }
        }
      }
      continue;
    }

    m.open++;
    if (t.isOnHold) m.on_hold++;
    if (t.escalationLevel > 0) m.escalated++;
    if (!t.dueDate) m.no_due_date++;
    const age = (+now - +t.createdAt) / DAY;
    ageing[AGE_BUCKETS.findIndex(([, max]) => age <= max)].count++;
    if (t.dueDate && t.dueDate < now) {
      m.overdue++;
      overdue.push({
        id: t.id, record: t.uniqueId, title: t.title, module: type.name, type_id: type.id,
        stage: flow.currentStages[0]?.name ?? null, owner: t.assignee?.name ?? null,
        due_date: t.dueDate.toISOString(), days_late: Math.floor((+now - +t.dueDate) / DAY), on_hold: t.isOnHold,
      });
    }
  }

  const round = (n: number) => Math.round(n * 10) / 10;
  const modules = [...mods.values()].sort((a, b) => b.open - a.open || a.name.localeCompare(b.name)).map(({ days_to_close, ...m }) => ({
    ...m,
    avg_days_to_close: days_to_close.length ? round(days_to_close.reduce((a, x) => a + x, 0) / days_to_close.length) : null,
    on_time_pct: m.closed_with_due ? round((m.closed_on_time / m.closed_with_due) * 100) : null,
  }));
  const sum = (k: 'total' | 'open' | 'overdue' | 'on_hold' | 'escalated' | 'no_due_date' | 'opened_in_period' | 'closed_in_period' | 'rejected_in_period' | 'closed_with_due' | 'closed_on_time') => modules.reduce((a, m) => a + m[k], 0);
  const withDue = sum('closed_with_due');
  const allDays = [...mods.values()].flatMap((m) => m.days_to_close);

  return {
    ...base,
    readable: true,
    modules,
    totals: {
      total: sum('total'), open: sum('open'), overdue: sum('overdue'), on_hold: sum('on_hold'), escalated: sum('escalated'), no_due_date: sum('no_due_date'),
      opened_in_period: sum('opened_in_period'), closed_in_period: sum('closed_in_period'), rejected_in_period: sum('rejected_in_period'),
      on_time_pct: withDue ? round((sum('closed_on_time') / withDue) * 100) : null, closed_with_due: withDue, closed_on_time: sum('closed_on_time'),
      avg_days_to_close: allDays.length ? round(allDays.reduce((a, x) => a + x, 0) / allDays.length) : null,
    },
    monthly: [...monthly.values()],
    ageing,
    overdue_total: overdue.length,
    overdue: overdue.sort((a, b) => b.days_late - a.days_late).slice(0, 25),
  };
}
