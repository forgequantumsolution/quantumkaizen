/**
 * Supplier corrective action requests (SCAR): raised from a rejection, a
 * complaint or an audit finding; the supplier responds; the response is
 * accepted or sent back; the action is verified and the request closed with an
 * e-signature. A SCAR may point at a CAPA ticket; it never copies it.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Forbidden, NotFound } from '../../lib/httpError';
import { recordAudit } from '../../lib/audit';
import { commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';
import { checkScarTransition, daysUntil, isScarOpen, isScarOverdue, SCAR_MOVES, type ScarStatus } from './supplier-quality.rules';
import { assertSite, mustSupplier, siteNames, siteWhere, userNameOf, type Ctx } from './supplier-quality.shared';
import type { CreateScarInput, ListScarQuery, ScarTransitionInput, UpdateScarInput } from './supplier-quality.schema';

export const CLOSE_PERMISSION = 'supplier_quality.scar_close';

const include = { supplier: { select: { id: true, code: true, name: true } } } satisfies Prisma.SupplierCorrectiveActionInclude;
type Row = Prisma.SupplierCorrectiveActionGetPayload<{ include: typeof include }>;

const serialize = (s: Row, sites: Map<string, string>, material?: { materialCode: string; materialName: string } | null, today = new Date()) => ({
  id: s.id, scar_no: s.scarNo, supplier_id: s.supplierId, supplier_code: s.supplier.code, supplier_name: s.supplier.name,
  material_id: s.materialId, material_code: material?.materialCode ?? null, material_name: material?.materialName ?? null,
  site_id: s.siteId, site_name: s.siteId ? sites.get(s.siteId) ?? null : null,
  source: s.source, source_ref: s.sourceRef, title: s.title, description: s.description, severity: s.severity, status: s.status,
  owner_id: s.ownerId, owner_name: s.ownerName, issued_at: s.issuedAt, due_date: s.dueDate,
  overdue: isScarOverdue(s, today), days_left: isScarOpen(s.status) ? daysUntil(s.dueDate, today) : null,
  response_received_at: s.responseReceivedAt, root_cause: s.rootCause, corrective_action: s.correctiveAction, preventive_action: s.preventiveAction,
  response_review: s.responseReview, verification_note: s.verificationNote, verified_at: s.verifiedAt, verified_by: s.verifiedByName,
  closed_at: s.closedAt, closed_by: s.closedByName, cancel_reason: s.cancelReason,
  capa_ticket_id: s.capaTicketId, capa_ticket_number: s.capaTicketUniqueId,
  next_statuses: SCAR_MOVES[s.status as ScarStatus] ?? [],
  created_at: s.createdAt, updated_at: s.updatedAt,
});

const out = async (rows: Row[]) => {
  const sites = await siteNames(rows.map((r) => r.siteId));
  const materialIds = [...new Set(rows.map((r) => r.materialId).filter((x): x is string => !!x))];
  const materials = materialIds.length ? await prisma.supplierMaterial.findMany({ where: { id: { in: materialIds } }, select: { id: true, materialCode: true, materialName: true } }) : [];
  const byId = new Map(materials.map((m) => [m.id, m]));
  return rows.map((r) => serialize(r, sites, r.materialId ? byId.get(r.materialId) : null));
};

export const listScars = async (q: ListScarQuery, ctx: Ctx) => {
  const today = new Date();
  const and: Prisma.SupplierCorrectiveActionWhereInput[] = [siteWhere(ctx.scope, q.site_id), { supplier: { isDeleted: false } }];
  if (q.supplier_id) and.push({ supplierId: q.supplier_id });
  if (q.source) and.push({ source: q.source });
  if (q.search) and.push({ OR: [
    { scarNo: { contains: q.search, mode: 'insensitive' } }, { title: { contains: q.search, mode: 'insensitive' } }, { sourceRef: { contains: q.search, mode: 'insensitive' } },
    { supplier: { name: { contains: q.search, mode: 'insensitive' } } },
  ] });
  const open: Prisma.SupplierCorrectiveActionWhereInput = { status: { notIn: ['CLOSED', 'CANCELLED'] } };
  const startOfToday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const overdue: Prisma.SupplierCorrectiveActionWhereInput = { AND: [open, { dueDate: { lt: startOfToday } }] };
  const base = { AND: and };
  const where: Prisma.SupplierCorrectiveActionWhereInput = { AND: [...and, ...(q.status === 'ALL_OPEN' ? [open] : q.status === 'OVERDUE' ? [overdue] : q.status ? [{ status: q.status }] : [])] };
  const [total, rows, byStatus, openCount, overdueCount, all] = await Promise.all([
    prisma.supplierCorrectiveAction.count({ where }),
    prisma.supplierCorrectiveAction.findMany({ where, include, orderBy: [{ dueDate: 'asc' }], skip: (q.page - 1) * q.page_size, take: q.page_size }),
    prisma.supplierCorrectiveAction.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    prisma.supplierCorrectiveAction.count({ where: { AND: [...and, open] } }),
    prisma.supplierCorrectiveAction.count({ where: { AND: [...and, overdue] } }),
    prisma.supplierCorrectiveAction.count({ where: base }),
  ]);
  return {
    data: await out(rows), total, page: q.page, page_size: q.page_size,
    counts: { all, open: openCount, overdue: overdueCount, by_status: byStatus.map((s) => ({ key: s.status, count: s._count._all })) },
  };
};

const load = async (id: string, ctx: Ctx) => {
  const s = await prisma.supplierCorrectiveAction.findFirst({ where: { AND: [{ id }, siteWhere(ctx.scope)] }, include });
  if (!s) throw NotFound('Corrective action request not found');
  return s;
};

export const getScar = async (id: string, ctx: Ctx) => (await out([await load(id, ctx)]))[0]!;

/** A ticket by its number or id, for the optional CAPA link. */
const resolveTicket = async (ref: string) => {
  const t = await prisma.ticket.findFirst({ where: { OR: [{ id: ref }, { uniqueId: ref }] }, select: { id: true, uniqueId: true } });
  if (!t) throw NotFound(`No ticket found with the number "${ref}".`);
  return { capaTicketId: t.id, capaTicketUniqueId: t.uniqueId };
};

export const createScar = async (input: CreateScarInput, ctx: Ctx) => {
  await mustSupplier(input.supplier_id);
  if (!input.site_id && !ctx.scope.all) throw Forbidden('Choose a site: only users who see every site can raise a request for all sites.');
  assertSite(ctx, input.site_id ?? null, 'a request for that site');
  if (input.site_id && !(await prisma.site.findUnique({ where: { id: input.site_id }, select: { id: true } }))) throw NotFound('Site not found');
  if (input.material_id && !(await prisma.supplierMaterial.findFirst({ where: { id: input.material_id, supplierId: input.supplier_id }, select: { id: true } }))) throw NotFound('Material not found for this supplier');
  const ticket = input.capa_ticket ? await resolveTicket(input.capa_ticket) : {};
  const ownerId = input.owner_id || ctx.userId;
  const scarNo = await nextNumber('SCAR', { perYear: true });
  const row = await prisma.supplierCorrectiveAction.create({
    data: {
      scarNo, supplierId: input.supplier_id, materialId: input.material_id || null, siteId: input.site_id || null, source: input.source, sourceRef: input.source_ref || null,
      title: input.title, description: input.description, severity: input.severity, ownerId, ownerName: await userNameOf(ownerId), dueDate: input.due_date,
      ...ticket, createdById: ctx.userId, updatedById: ctx.userId,
    },
    include,
  });
  return (await out([row]))[0]!;
};

export const updateScar = async (id: string, input: UpdateScarInput, ctx: Ctx) => {
  const s = await load(id, ctx);
  if (!isScarOpen(s.status)) throw refuse('SCAR_CLOSED', 'A closed or cancelled request can no longer be changed.', 409);
  assertSite(ctx, s.siteId, 'this request');
  const ticket = input.capa_ticket === undefined ? {} : input.capa_ticket ? await resolveTicket(input.capa_ticket) : { capaTicketId: null, capaTicketUniqueId: null };
  await prisma.supplierCorrectiveAction.update({
    where: { id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.severity !== undefined ? { severity: input.severity } : {}),
      ...(input.source_ref !== undefined ? { sourceRef: input.source_ref || null } : {}),
      ...(input.due_date !== undefined ? { dueDate: input.due_date } : {}),
      ...(input.owner_id !== undefined ? { ownerId: input.owner_id || null, ownerName: await userNameOf(input.owner_id) } : {}),
      ...(input.root_cause !== undefined ? { rootCause: input.root_cause || null } : {}),
      ...(input.corrective_action !== undefined ? { correctiveAction: input.corrective_action || null } : {}),
      ...(input.preventive_action !== undefined ? { preventiveAction: input.preventive_action || null } : {}),
      ...ticket, updatedById: ctx.userId,
    },
  });
  return getScar(id, ctx);
};

/**
 * Move a SCAR to its next status: the move is checked (rules.checkScarTransition),
 * closing needs the close permission and an e-signature, and the change is
 * written to the audit trail with its reason.
 */
export const transitionScar = async (id: string, input: ScarTransitionInput, ctx: Ctx) => {
  const s = await load(id, ctx);
  assertSite(ctx, s.siteId, 'this request');
  const from = s.status as ScarStatus;
  const rootCause = input.root_cause ?? s.rootCause;
  const correctiveAction = input.corrective_action ?? s.correctiveAction;
  const verificationNote = input.verification_note ?? s.verificationNote;
  const check = checkScarTransition({ from, to: input.to, rootCause, correctiveAction, verificationNote, note: input.note });
  if (!check.ok) throw refuse(check.code, check.message, 409);

  const closing = input.to === 'CLOSED';
  if (closing && !ctx.keys.has(CLOSE_PERMISSION)) throw Forbidden(`Missing required permission: ${CLOSE_PERMISSION}`);
  const signer = closing ? await verifySigner({ reason: input.reason, credential: input.credential }, ctx.userId) : null;
  const now = new Date();
  const actor = signer?.userName ?? (await userNameOf(ctx.userId));
  const data: Prisma.SupplierCorrectiveActionUpdateInput = { status: input.to, updatedById: ctx.userId };
  if (input.to === 'RESPONSE_RECEIVED') Object.assign(data, { rootCause, correctiveAction, preventiveAction: input.preventive_action ?? s.preventiveAction, responseReceivedAt: input.response_received_at ?? now });
  if (input.to === 'VERIFICATION') Object.assign(data, { responseReview: input.note?.trim() || 'Response accepted' });
  if (input.to === 'OPEN') Object.assign(data, { responseReview: input.note!.trim(), responseReceivedAt: null });
  if (input.to === 'CANCELLED') Object.assign(data, { cancelReason: input.note!.trim(), closedAt: now, closedById: ctx.userId, closedByName: actor });
  let signatureId: string | null = null;
  if (closing && signer) {
    signatureId = await commitSignature({ entityType: 'SupplierCorrectiveAction', entityId: id, meaning: 'Corrective action verified and closed', reason: input.reason }, signer);
    Object.assign(data, { verificationNote, verifiedAt: now, verifiedById: signer.userId, verifiedByName: signer.userName, closedAt: now, closedById: signer.userId, closedByName: signer.userName, closureSignatureId: signatureId });
  }
  await prisma.supplierCorrectiveAction.update({ where: { id }, data });
  await recordAudit({
    entityType: 'SupplierCorrectiveAction', entityId: id, entityLabel: s.scarNo, action: 'TRANSITION', module: 'QMS', criticality: closing ? 'CRITICAL' : 'NORMAL',
    field: 'status', oldValue: from, newValue: input.to, reason: (closing ? input.reason : input.note)?.trim() || null, signatureId,
  }, { userId: ctx.userId });
  return getScar(id, ctx);
};
