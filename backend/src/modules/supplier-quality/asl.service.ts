/**
 * Approved supplier list (ASL): one line per supplier × material × receiving site.
 *
 * `transition()` is the only place a line's status changes. It checks the move
 * (rules.checkAslTransition), the permission, the site and the e-signature, and
 * writes the audit trail. `isSupplierApproved()` is the question other modules
 * may ask before receiving or using a supplier's material.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Conflict, Forbidden, NotFound } from '../../lib/httpError';
import { recordAudit } from '../../lib/audit';
import { commitSignature, refuse, verifySigner } from '../../lib/lims-kit';
import {
  checkAslTransition, dueState, isUsableStatus, requalificationDue, daysUntil,
  type AslStatus, type RiskClass,
} from './supplier-quality.rules';
import { assertSite, loadConfig, mustSupplier, siteNames, siteWhere, type Ctx } from './supplier-quality.shared';
import type { AslTransitionInput, CreateAslEntryInput, ListAslQuery, RequalificationQuery } from './supplier-quality.schema';

export const APPROVE_PERMISSION = 'supplier_quality.approve';
/** How far ahead a requalification counts as "due soon" (matches rules.dueState). */
const REQUALIFICATION_SOON_DAYS = 90;

const include = {
  supplier: { select: { id: true, code: true, name: true, country: true, isActive: true, sqProfile: { select: { riskClass: true, supplierType: true } } } },
  material: { select: { id: true, materialCode: true, materialName: true, category: true } },
} satisfies Prisma.SupplierApprovalInclude;
type Row = Prisma.SupplierApprovalGetPayload<{ include: typeof include }>;

const serialize = (r: Row, sites: Map<string, string>, today = new Date()) => ({
  id: r.id,
  supplier_id: r.supplierId, supplier_code: r.supplier.code, supplier_name: r.supplier.name, supplier_country: r.supplier.country,
  supplier_type: r.supplier.sqProfile?.supplierType ?? null, risk_class: r.supplier.sqProfile?.riskClass ?? null,
  material_id: r.materialId, material_code: r.material.materialCode, material_name: r.material.materialName, material_category: r.material.category,
  site_id: r.siteId, site_name: r.siteId ? sites.get(r.siteId) ?? null : null,
  status: r.status, effective_date: r.effectiveDate, conditions: r.conditions,
  next_requalification_at: r.nextRequalificationAt,
  requalification_state: isUsableStatus(r.status) ? dueState(r.nextRequalificationAt, today) : 'NOT_DUE',
  qualification_id: r.qualificationId,
  last_decision_at: r.lastDecisionAt, last_decision_by: r.lastDecisionByName, last_decision_reason: r.lastDecisionReason,
  updated_at: r.updatedAt,
});

const withSites = async (rows: Row[]) => {
  const sites = await siteNames(rows.map((r) => r.siteId));
  return rows.map((r) => serialize(r, sites));
};

export const listAsl = async (q: ListAslQuery, ctx: Ctx) => {
  const and: Prisma.SupplierApprovalWhereInput[] = [siteWhere(ctx.scope, q.site_id), { supplier: { isDeleted: false } }];
  if (q.supplier_id) and.push({ supplierId: q.supplier_id });
  if (q.status) and.push({ status: q.status });
  if (q.requalification_due) and.push({ status: { in: ['APPROVED', 'CONDITIONAL'] }, nextRequalificationAt: { lte: new Date(Date.now() + REQUALIFICATION_SOON_DAYS * 86_400_000) } });
  if (q.material) and.push({ OR: [{ materialId: q.material }, { material: { materialCode: { contains: q.material, mode: 'insensitive' } } }, { material: { materialName: { contains: q.material, mode: 'insensitive' } } }] });
  if (q.search) and.push({ OR: [
    { supplier: { name: { contains: q.search, mode: 'insensitive' } } }, { supplier: { code: { contains: q.search, mode: 'insensitive' } } },
    { material: { materialName: { contains: q.search, mode: 'insensitive' } } }, { material: { materialCode: { contains: q.search, mode: 'insensitive' } } },
  ] });
  const where: Prisma.SupplierApprovalWhereInput = { AND: and };
  const [total, rows, byStatus] = await Promise.all([
    prisma.supplierApproval.count({ where }),
    prisma.supplierApproval.findMany({ where, include, orderBy: q.requalification_due ? [{ nextRequalificationAt: 'asc' }] : [{ material: { materialName: 'asc' } }, { supplier: { name: 'asc' } }], skip: (q.page - 1) * q.page_size, take: q.page_size }),
    // Tab counts: the same filters without the status and requalification ones.
    prisma.supplierApproval.groupBy({ by: ['status'], where: { AND: and.filter((c) => !('status' in c)) }, _count: { _all: true } }),
  ]);
  return { data: await withSites(rows), total, page: q.page, page_size: q.page_size, by_status: byStatus.map((s) => ({ key: s.status, count: s._count._all })) };
};

export const listForSupplier = async (supplierId: string, ctx: Ctx) =>
  withSites(await prisma.supplierApproval.findMany({ where: { AND: [{ supplierId }, siteWhere(ctx.scope)] }, include, orderBy: [{ material: { materialName: 'asc' } }, { createdAt: 'asc' }] }));

/** Add a line to the list. It starts as pending; approval is a signed transition. */
export const createEntry = async (input: CreateAslEntryInput, ctx: Ctx) => {
  await mustSupplier(input.supplier_id);
  const siteId = input.site_id ?? null;
  if (!siteId && !ctx.scope.all) throw Forbidden('Choose a receiving site: only users who see every site can list a supplier for all sites.');
  assertSite(ctx, siteId, 'this listing');
  if (siteId && !(await prisma.site.findUnique({ where: { id: siteId }, select: { id: true } }))) throw NotFound('Site not found');
  const material = await prisma.supplierMaterial.findFirst({ where: { id: input.material_id, supplierId: input.supplier_id } });
  if (!material) throw NotFound('Material not found for this supplier');
  if (!material.isActive) throw refuse('MATERIAL_INACTIVE', 'This material is no longer supplied. Reactivate it before listing it.');
  if (await prisma.supplierApproval.findFirst({ where: { supplierId: input.supplier_id, materialId: input.material_id, siteId }, select: { id: true } })) {
    throw Conflict('This supplier, material and site are already on the list.');
  }
  const row = await prisma.supplierApproval.create({ data: { supplierId: input.supplier_id, materialId: input.material_id, siteId, createdById: ctx.userId, updatedById: ctx.userId }, include });
  return (await withSites([row]))[0]!;
};

const MEANING: Record<AslStatus, string> = {
  PENDING: 'Returned to pending', APPROVED: 'Approved supplier', CONDITIONAL: 'Conditionally approved supplier', SUSPENDED: 'Suspended supplier', DISQUALIFIED: 'Disqualified supplier',
};

export interface TransitionOptions {
  /** A signer already verified by the caller (a qualification decision moving several lines with one signature check). */
  signer?: { userId: string; userName: string };
  /** The decision being made right now, when the qualification row is not yet updated. */
  qualificationDecision?: string;
  qualificationId?: string;
  /** Run every check and stop before anything is written. */
  dryRun?: boolean;
}

/**
 * Move an ASL line to another status. Order: the line exists and is in the
 * user's sites → the user may approve → the move is allowed → the signature is
 * good → write. Nothing is written when any check fails.
 */
export const transition = async (id: string, input: AslTransitionInput, ctx: Ctx, opts: TransitionOptions = {}) => {
  const entry = await prisma.supplierApproval.findUnique({ where: { id }, include });
  if (!entry) throw NotFound('Listing not found');
  if (!ctx.scope.all && entry.siteId === null) throw Forbidden('This listing covers every site: only users who see every site can change it.');
  assertSite(ctx, entry.siteId, 'this listing');
  if (!ctx.keys.has(APPROVE_PERMISSION)) throw Forbidden(`Missing required permission: ${APPROVE_PERMISSION}`);

  const riskClass = entry.supplier.sqProfile?.riskClass ?? null;
  const from = entry.status as AslStatus;
  const usable = isUsableStatus(input.to);
  const latest = opts.qualificationDecision !== undefined ? null : await prisma.supplierQualification.findFirst({
    where: { supplierId: entry.supplierId, status: { in: ['APPROVED', 'CONDITIONAL', 'REJECTED'] } }, orderBy: { decidedAt: 'desc' }, select: { id: true, status: true },
  });
  const qualificationDecision = opts.qualificationDecision ?? latest?.status ?? null;
  const check = checkAslTransition({ from, to: input.to, riskClass, qualificationDecision, conditions: input.conditions });
  if (!check.ok) throw refuse(check.code, check.message, 409);
  if (usable && !entry.supplier.isActive) throw refuse('SUPPLIER_INACTIVE', `${entry.supplier.name} is marked inactive in the supplier master. Reactivate it before approving.`, 409);
  if (opts.dryRun) return null;

  const signer = opts.signer ?? (await verifySigner(input, ctx.userId));
  const config = await loadConfig();
  const now = new Date();
  const effectiveDate = usable ? input.effective_date ?? now : entry.effectiveDate;
  const data: Prisma.SupplierApprovalUpdateInput = {
    status: input.to,
    effectiveDate,
    conditions: input.to === 'CONDITIONAL' ? input.conditions!.trim() : input.to === 'APPROVED' || input.to === 'PENDING' ? null : entry.conditions,
    nextRequalificationAt: usable
      ? input.next_requalification_at ?? requalificationDue(riskClass as RiskClass, effectiveDate ?? now, config.requalYears)
      : input.to === 'SUSPENDED' ? entry.nextRequalificationAt : null,
    qualificationId: usable ? opts.qualificationId ?? latest?.id ?? entry.qualificationId : entry.qualificationId,
    lastDecisionAt: now, lastDecisionById: signer.userId, lastDecisionByName: signer.userName, lastDecisionReason: input.reason.trim(),
    updatedById: ctx.userId,
  };
  const label = `${entry.supplier.code} · ${entry.material.materialCode}`;
  const signatureId = await commitSignature({ entityType: 'SupplierApproval', entityId: id, meaning: from === input.to ? `Requalified: ${MEANING[input.to]}` : MEANING[input.to], reason: input.reason }, signer);
  const updated = await prisma.supplierApproval.update({ where: { id }, data: { ...data, lastSignatureId: signatureId }, include });
  await recordAudit({
    entityType: 'SupplierApproval', entityId: id, entityLabel: label, action: 'TRANSITION', module: 'QMS', criticality: 'CRITICAL',
    field: 'status', oldValue: from, newValue: input.to, reason: input.reason.trim(), signatureId,
  }, { userId: signer.userId });
  return (await withSites([updated]))[0]!;
};

/** Listings due for requalification within `days`, or already overdue, soonest first. */
export const requalificationWorklist = async (q: RequalificationQuery, ctx: Ctx) => {
  const today = new Date();
  const horizon = new Date(today.getTime() + q.days * 86_400_000);
  const rows = await prisma.supplierApproval.findMany({
    where: { AND: [siteWhere(ctx.scope, q.site_id), { supplier: { isDeleted: false } }, { status: { in: ['APPROVED', 'CONDITIONAL'] } }, { nextRequalificationAt: { lte: horizon } }] },
    include, orderBy: { nextRequalificationAt: 'asc' }, take: 500,
  });
  const open = await prisma.supplierQualification.findMany({ where: { supplierId: { in: [...new Set(rows.map((r) => r.supplierId))] }, status: 'IN_PROGRESS' }, select: { id: true, supplierId: true, qualNo: true } });
  const inProgress = new Map(open.map((o) => [o.supplierId, o]));
  const data = (await withSites(rows)).map((r) => ({
    ...r,
    days_left: daysUntil(new Date(r.next_requalification_at!), today),
    qualification_in_progress: inProgress.get(r.supplier_id)?.qualNo ?? null,
  }));
  return { data, overdue: data.filter((d) => d.days_left < 0).length, due: data.filter((d) => d.days_left >= 0).length, horizon_days: q.days };
};

export interface SupplierApprovalAnswer {
  approved: boolean;
  /** The status the answer rests on, or NOT_LISTED / SUPPLIER_INACTIVE. */
  status: string;
  conditional: boolean;
  conditions: string | null;
  reason: string;
}

/**
 * Guard for other modules: may material be received from this supplier?
 *
 *   const a = await isSupplierApproved(supplierId, materialId, siteId);
 *   if (!a.approved) throw refuse('SUPPLIER_NOT_APPROVED', a.reason);
 *
 *  - `materialId` may be a SupplierMaterial id, a material code or a LIMS
 *    Product id (matched through SupplierMaterial.productId). Left out, any
 *    approved listing of the supplier counts.
 *  - `siteId` is the receiving site. A listing for every site (no site) always
 *    counts; left out, any site counts.
 *  - Approved and conditional both answer true; `conditional` and `conditions`
 *    say when the approval carries conditions the caller may want to show.
 *
 * Nothing calls this yet: wiring it into batch receipt is a decision for the
 * module owner. It throws if the supplier tables are not migrated, so a caller
 * that must keep working without the supplier module should check
 * `moduleActive('supplier')` first.
 */
export const isSupplierApproved = async (supplierId: string, materialId?: string | null, siteId?: string | null): Promise<SupplierApprovalAnswer> => {
  const none = (status: string, reason: string): SupplierApprovalAnswer => ({ approved: false, status, conditional: false, conditions: null, reason });
  const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, isDeleted: false }, select: { name: true, isActive: true } });
  if (!supplier) return none('NOT_LISTED', 'Supplier not found.');
  if (!supplier.isActive) return none('SUPPLIER_INACTIVE', `${supplier.name} is not an active supplier.`);
  const rows = await prisma.supplierApproval.findMany({
    where: {
      supplierId,
      ...(siteId ? { OR: [{ siteId: null }, { siteId }] } : {}),
      ...(materialId ? { material: { OR: [{ id: materialId }, { materialCode: materialId }, { productId: materialId }] } } : {}),
    },
    select: { status: true, conditions: true },
  });
  if (!rows.length) return none('NOT_LISTED', `${supplier.name} is not on the approved supplier list for this material and site.`);
  const best = rows.find((r) => r.status === 'APPROVED') ?? rows.find((r) => r.status === 'CONDITIONAL');
  if (best) {
    const conditional = best.status === 'CONDITIONAL';
    return { approved: true, status: best.status, conditional, conditions: conditional ? best.conditions : null, reason: conditional ? `${supplier.name} is conditionally approved.` : `${supplier.name} is approved.` };
  }
  const status = rows[0]!.status;
  return none(status, `${supplier.name} is ${status.toLowerCase()} for this material and site.`);
};
