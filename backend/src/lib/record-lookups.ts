/**
 * Pickers and name look-ups that quality records (complaints, recalls) use to
 * point at records owned by other modules: products, batches and retained
 * samples (LIMS), tickets (the workflow engine), users and sites.
 *
 * Nothing here copies data: a picker returns ids, and `describe*` turns stored
 * ids back into something a person can read. When the owning module is
 * switched off, or its data cannot be read, a picker answers
 * `available: false` and the screen falls back to free text.
 */
import { prisma } from './prisma';
import { moduleActive } from './modules/state';
import { getEffectivePermissionKeys, ticketReadScope } from '../middleware/permissions';

const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });

const guarded = async <T>(module: string, read: () => Promise<T[]>): Promise<{ available: boolean; data: T[] }> => {
  try {
    if (!(await moduleActive(module))) return { available: false, data: [] };
    return { available: true, data: await read() };
  } catch {
    return { available: false, data: [] };
  }
};

export const lookupProducts = (q?: string) =>
  guarded('lims', async () => {
    const rows = await prisma.product.findMany({
      where: { isDeleted: false, isActive: true, ...(q ? { OR: [{ name: contains(q) }, { code: contains(q) }] } : {}) },
      orderBy: { name: 'asc' },
      take: 30,
      select: { id: true, code: true, name: true, strength: true, dosageForm: true, markets: true },
    });
    return rows.map((p) => ({ id: p.id, code: p.code, name: p.name, strength: p.strength, dosage_form: p.dosageForm, markets: p.markets }));
  });

export const lookupBatches = (opts: { productId?: string; q?: string }) =>
  guarded('lims', async () => {
    const rows = await prisma.batch.findMany({
      where: { isDeleted: false, ...(opts.productId ? { productId: opts.productId } : {}), ...(opts.q ? { batchNo: contains(opts.q) } : {}) },
      orderBy: { mfgDate: 'desc' },
      take: 30,
      select: { id: true, batchNo: true, productId: true, mfgDate: true, expDate: true, size: true, unit: true, status: true, markets: true, product: { select: { name: true, strength: true } } },
    });
    return rows.map((b) => ({
      id: b.id, batch_no: b.batchNo, product_id: b.productId, product_name: b.product.name, strength: b.product.strength,
      mfg_date: b.mfgDate, exp_date: b.expDate, size: b.size, unit: b.unit, status: b.status, markets: b.markets,
    }));
  });

export const lookupRetainedSamples = (batchId: string) =>
  guarded('lims', async () => {
    const rows = await prisma.retainedSample.findMany({
      where: { batchId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, code: true, qtyRemaining: true, unit: true, status: true, retainUntil: true },
    });
    return rows.map((r) => ({ id: r.id, code: r.code, qty_remaining: r.qtyRemaining, unit: r.unit, status: r.status, retain_until: r.retainUntil }));
  });

const TICKET_SELECT = {
  id: true, uniqueId: true, title: true,
  flows: { orderBy: { createdAt: 'asc' as const }, take: 1, select: { isCompleted: true, isRejected: true, workflow: { select: { type: { select: { name: true } } } } } },
};
type TicketRow = { id: string; uniqueId: string; title: string; flows: { isCompleted: boolean; isRejected: boolean; workflow: { type: { name: string } | null } }[] };
const ticketOut = (t: TicketRow) => ({
  id: t.id,
  number: t.uniqueId,
  title: t.title,
  type: t.flows[0]?.workflow.type?.name ?? null,
  state: t.flows[0]?.isRejected ? 'Rejected' : t.flows[0]?.isCompleted ? 'Completed' : 'Open',
});

/** Tickets the user may read (by workflow type), matched on number or title. */
export const lookupTickets = async (userId: string, q?: string) => {
  try {
    const { typeIds } = ticketReadScope(await getEffectivePermissionKeys(userId));
    if (!typeIds.length) return { available: false, data: [] };
    const rows = await prisma.ticket.findMany({
      where: {
        isDeleted: false,
        flows: { some: { workflow: { typeId: { in: typeIds } } } },
        ...(q ? { OR: [{ uniqueId: contains(q) }, { title: contains(q) }] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: TICKET_SELECT,
    });
    return { available: true, data: rows.map(ticketOut) };
  } catch {
    return { available: false, data: [] };
  }
};

/** Number, title, type and state of linked tickets. A ticket that cannot be read is simply absent. */
export const describeTickets = async (ids: string[]) => {
  if (!ids.length) return new Map<string, ReturnType<typeof ticketOut>>();
  const rows = await prisma.ticket.findMany({ where: { id: { in: ids } }, select: TICKET_SELECT }).catch(() => [] as TicketRow[]);
  return new Map(rows.map((t) => [t.id, ticketOut(t)]));
};

export const lookupUsers = async (q?: string) => {
  const rows = await prisma.user.findMany({
    where: { isActive: true, ...(q ? { OR: [{ name: contains(q) }, { email: contains(q) }] } : {}) },
    orderBy: { name: 'asc' },
    take: 50,
    select: { id: true, name: true, department: { select: { name: true } } },
  });
  return { available: true, data: rows.map((u) => ({ id: u.id, name: u.name, department: u.department?.name ?? null })) };
};

const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];

export const userNames = async (ids: (string | null | undefined)[]) => {
  const list = uniq(ids);
  if (!list.length) return new Map<string, string>();
  const rows = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
  return new Map(rows.map((u) => [u.id, u.name]));
};

export const siteNames = async (ids: (string | null | undefined)[]) => {
  const list = uniq(ids);
  if (!list.length) return new Map<string, string>();
  const rows = await prisma.site.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
  return new Map(rows.map((s) => [s.id, s.name]));
};

/** The product behind an id, or null when it is not in the system (or LIMS cannot be read). */
export const findProduct = async (id: string) =>
  prisma.product.findFirst({ where: { id, isDeleted: false }, select: { id: true, name: true, strength: true } }).catch(() => null);

export const findBatch = async (id: string) =>
  prisma.batch
    .findFirst({ where: { id, isDeleted: false }, select: { id: true, batchNo: true, productId: true, expDate: true, mfgDate: true, size: true, unit: true, status: true, product: { select: { name: true, strength: true } } } })
    .catch(() => null);
