/**
 * Supplier qualification: the supplier record and what hangs off it (profile,
 * sites, contacts, materials, certificates, quality agreements, linked audits,
 * history) and the module settings.
 *
 * Built on the existing `Supplier` master (LIMS master data). That table is
 * not changed: the base fields are still created and edited through the LIMS
 * supplier service, and everything else lives in tables keyed by supplierId.
 * Plain creates and edits are written to the audit trail by the automatic
 * interceptor; signed steps write their own entries.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Conflict, NotFound } from '../../lib/httpError';
import { recordAudit } from '../../lib/audit';
import { commitSignature, verifySigner } from '../../lib/lims-kit';
import { notify } from '../escalation/notify';
import { createSupplier as createBaseSupplier, updateSupplier as updateBaseSupplier } from '../lims-master/supplier.service';
import {
  certificateNoticeDue, certificateState, daysUntil, dueState, isScarOpen, isScarOverdue, isUsableStatus, overallStatus, DEFAULT_CONFIG,
} from './supplier-quality.rules';
import { loadConfig, mustSupplier, siteNames, siteWhere, userNameOf, type Ctx } from './supplier-quality.shared';
import { listForSupplier } from './asl.service';
import type {
  AgreementUpsertInput, CertificateUpsertInput, ContactUpsertInput, CreateSupplierInput, LinkAuditInput, ListSuppliersQuery,
  MaterialUpsertInput, SiteUpsertInput, UpdateConfigInput, UpdateProfileInput,
} from './supplier-quality.schema';

// ─────────────────────────── Serialisers ───────────────────────────

const profileOut = (p: Prisma.SupplierProfileGetPayload<object> | null) => ({
  supplier_type: p?.supplierType ?? null,
  risk_class: p?.riskClass ?? null,
  risk_reasoning: p?.riskReasoning ?? null,
  regulatory_notes: p?.regulatoryNotes ?? null,
  website: p?.website ?? null,
  phone: p?.phone ?? null,
  owner_id: p?.ownerId ?? null,
  owner_name: p?.ownerName ?? null,
  site_id: p?.siteId ?? null,
  last_qualified_at: p?.lastQualifiedAt ?? null,
});

const siteOut = (s: Prisma.SupplierSiteGetPayload<object>) => ({
  id: s.id, name: s.name, site_type: s.siteType, address_line: s.addressLine, city: s.city, state: s.state, country: s.country,
  postal_code: s.postalCode, licence_no: s.licenceNo, is_active: s.isActive,
});
const contactOut = (c: Prisma.SupplierContactGetPayload<object>) => ({ id: c.id, name: c.name, role: c.role, email: c.email, phone: c.phone, is_primary: c.isPrimary, is_active: c.isActive });
const materialOut = (m: Prisma.SupplierMaterialGetPayload<object>) => ({
  id: m.id, material_code: m.materialCode, material_name: m.materialName, category: m.category, product_id: m.productId,
  supplier_site_id: m.supplierSiteId, specification: m.specification, is_active: m.isActive,
});
const certificateOut = (c: Prisma.SupplierCertificateGetPayload<object>, noticeDays: number[], today = new Date()) => ({
  id: c.id, cert_type: c.certType, title: c.title, certificate_no: c.certificateNo, issued_by: c.issuedBy, issue_date: c.issueDate, expiry_date: c.expiryDate,
  supplier_site_id: c.supplierSiteId, document_ref: c.documentRef, notes: c.notes, is_active: c.isActive, withdrawn_reason: c.withdrawnReason,
  state: c.isActive ? certificateState(c.expiryDate, today, noticeDays) : 'WITHDRAWN',
  days_left: c.expiryDate ? daysUntil(c.expiryDate, today) : null,
  last_notice_days: c.lastNoticeDays, last_notice_at: c.lastNoticeAt,
});
const agreementOut = (a: Prisma.SupplierAgreementGetPayload<object>, today = new Date()) => ({
  id: a.id, agreement_no: a.agreementNo, title: a.title, version: a.version, status: a.status, effective_date: a.effectiveDate, review_due_date: a.reviewDueDate,
  document_ref: a.documentRef, notes: a.notes,
  review_state: a.status === 'EFFECTIVE' ? dueState(a.reviewDueDate, today, 60) : 'NOT_DUE',
});

// ─────────────────────────── Supplier list ───────────────────────────

const listInclude = {
  sqProfile: true,
  sqApprovals: { select: { status: true, nextRequalificationAt: true, siteId: true } },
  sqCertificates: { where: { isActive: true, expiryDate: { not: null } }, select: { expiryDate: true } },
  sqCorrectiveActions: { where: { status: { notIn: ['CLOSED', 'CANCELLED'] } }, select: { status: true, dueDate: true, siteId: true } },
  sqScorecards: { orderBy: { periodEnd: 'desc' }, take: 1, select: { score: true, grade: true, periodLabel: true } },
} satisfies Prisma.SupplierInclude;

export const listSuppliers = async (q: ListSuppliersQuery, ctx: Ctx) => {
  const config = await loadConfig();
  const and: Prisma.SupplierWhereInput[] = [{ isDeleted: false }];
  if (q.search) and.push({ OR: [
    { name: { contains: q.search, mode: 'insensitive' } }, { code: { contains: q.search, mode: 'insensitive' } }, { country: { contains: q.search, mode: 'insensitive' } },
  ] });
  if (q.supplier_type) and.push({ sqProfile: { is: { supplierType: q.supplier_type } } });
  if (q.risk_class === 'NONE') and.push({ OR: [{ sqProfile: { is: null } }, { sqProfile: { is: { riskClass: null } } }] });
  else if (q.risk_class) and.push({ sqProfile: { is: { riskClass: q.risk_class } } });

  const rows = await prisma.supplier.findMany({ where: { AND: and }, include: listInclude, orderBy: { name: 'asc' }, take: 5000 });
  const today = new Date();
  const inScope = (siteId: string | null) => ctx.scope.all || siteId === null || ctx.scope.siteIds.includes(siteId);
  const all = rows.map((s) => {
    const approvals = s.sqApprovals.filter((a) => inScope(a.siteId));
    const scars = s.sqCorrectiveActions.filter((a) => inScope(a.siteId));
    const usable = approvals.filter((a) => isUsableStatus(a.status) && a.nextRequalificationAt);
    const nextRequal = usable.length ? new Date(Math.min(...usable.map((a) => a.nextRequalificationAt!.getTime()))) : null;
    const certStates = s.sqCertificates.map((c) => certificateState(c.expiryDate, today, config.certNoticeDays));
    const certificate_flag = certStates.includes('EXPIRED') ? 'EXPIRED' : certStates.includes('EXPIRING') ? 'EXPIRING' : null;
    const requalification_state = dueState(nextRequal, today);
    const scars_overdue = scars.filter((x) => isScarOverdue(x, today)).length;
    return {
      id: s.id, code: s.code, name: s.name, country: s.country, is_active: s.isActive,
      supplier_type: s.sqProfile?.supplierType ?? null, risk_class: s.sqProfile?.riskClass ?? null, owner_name: s.sqProfile?.ownerName ?? null,
      status: overallStatus(approvals.map((a) => a.status)),
      listings: approvals.length,
      listings_suspended: approvals.filter((a) => a.status === 'SUSPENDED').length,
      next_requalification_at: nextRequal, requalification_state,
      certificate_flag,
      scars_open: scars.length, scars_overdue,
      score: s.sqScorecards[0]?.score ?? null, grade: s.sqScorecards[0]?.grade ?? null, score_period: s.sqScorecards[0]?.periodLabel ?? null,
      needs_attention: !!certificate_flag || requalification_state !== 'NOT_DUE' || scars_overdue > 0 || !s.sqProfile?.riskClass,
    };
  });
  const filtered = all.filter((r) => (!q.status || r.status === q.status) && (q.attention === undefined || r.needs_attention === q.attention));
  const count = (key: string) => all.filter((r) => r.status === key).length;
  return {
    data: filtered.slice((q.page - 1) * q.page_size, q.page * q.page_size),
    total: filtered.length, page: q.page, page_size: q.page_size,
    by_status: ['APPROVED', 'CONDITIONAL', 'PENDING', 'SUSPENDED', 'DISQUALIFIED', 'NOT_LISTED'].map((key) => ({ key, count: count(key) })),
    needs_attention: all.filter((r) => r.needs_attention).length,
  };
};

// ─────────────────────────── Supplier detail ───────────────────────────

export const getSupplier = async (id: string, ctx: Ctx) => {
  const base = await mustSupplier(id);
  const config = await loadConfig();
  const [profile, sites, contacts, materials, certificates, agreements, approvals, qualifications, scars] = await Promise.all([
    prisma.supplierProfile.findUnique({ where: { supplierId: id } }),
    prisma.supplierSite.findMany({ where: { supplierId: id }, orderBy: [{ isActive: 'desc' }, { name: 'asc' }] }),
    prisma.supplierContact.findMany({ where: { supplierId: id }, orderBy: [{ isActive: 'desc' }, { isPrimary: 'desc' }, { name: 'asc' }] }),
    prisma.supplierMaterial.findMany({ where: { supplierId: id }, orderBy: [{ isActive: 'desc' }, { materialName: 'asc' }] }),
    prisma.supplierCertificate.findMany({ where: { supplierId: id }, orderBy: [{ isActive: 'desc' }, { expiryDate: 'asc' }] }),
    prisma.supplierAgreement.findMany({ where: { supplierId: id }, orderBy: { createdAt: 'desc' } }),
    listForSupplier(id, ctx),
    prisma.supplierQualification.findMany({ where: { supplierId: id }, orderBy: { createdAt: 'desc' }, select: { id: true, qualNo: true, type: true, status: true, riskClass: true, createdAt: true, decidedAt: true, decidedByName: true } }),
    prisma.supplierCorrectiveAction.findMany({ where: { AND: [{ supplierId: id }, siteWhere(ctx.scope)] }, select: { status: true, dueDate: true } }),
  ]);
  const today = new Date();
  const certs = certificates.map((c) => certificateOut(c, config.certNoticeDays, today));
  const active = certs.filter((c) => c.is_active);
  return {
    id: base.id, code: base.code, name: base.name, contact_name: base.contactName, email: base.email, country: base.country, is_active: base.isActive,
    risk_tier: base.riskTier,
    profile: profileOut(profile),
    status: overallStatus(approvals.map((a) => a.status)),
    sites: sites.map(siteOut),
    contacts: contacts.map(contactOut),
    materials: materials.map(materialOut),
    approvals,
    certificates: certs,
    agreements: agreements.map((a) => agreementOut(a, today)),
    qualifications: qualifications.map((x) => ({ id: x.id, qual_no: x.qualNo, type: x.type, status: x.status, risk_class: x.riskClass, created_at: x.createdAt, decided_at: x.decidedAt, decided_by: x.decidedByName })),
    summary: {
      certificate_flag: active.some((c) => c.state === 'EXPIRED') ? 'EXPIRED' : active.some((c) => c.state === 'EXPIRING') ? 'EXPIRING' : null,
      scars_open: scars.filter((s) => isScarOpen(s.status)).length,
      scars_overdue: scars.filter((s) => isScarOverdue(s, today)).length,
      requalification_overdue: approvals.filter((a) => a.requalification_state === 'OVERDUE').length,
      requalification_due: approvals.filter((a) => a.requalification_state === 'DUE_SOON').length,
    },
  };
};

// ─────────────────────────── Create / profile ───────────────────────────

const profileData = async (input: UpdateProfileInput | CreateSupplierInput) => {
  const data: Prisma.SupplierProfileUncheckedUpdateInput = {};
  if (input.supplier_type !== undefined) data.supplierType = input.supplier_type;
  if (input.risk_class !== undefined) data.riskClass = input.risk_class;
  if (input.risk_reasoning !== undefined) data.riskReasoning = input.risk_reasoning || null;
  if (input.regulatory_notes !== undefined) data.regulatoryNotes = input.regulatory_notes || null;
  if (input.website !== undefined) data.website = input.website || null;
  if (input.phone !== undefined) data.phone = input.phone || null;
  if (input.site_id !== undefined) {
    if (input.site_id && !(await prisma.site.findUnique({ where: { id: input.site_id }, select: { id: true } }))) throw NotFound('Site not found');
    data.siteId = input.site_id || null;
  }
  if (input.owner_id !== undefined) {
    data.ownerId = input.owner_id || null;
    data.ownerName = await userNameOf(input.owner_id);
  }
  return data;
};

const saveProfile = async (supplierId: string, input: UpdateProfileInput | CreateSupplierInput, userId: string) => {
  const data = await profileData(input);
  if (!Object.keys(data).length) return;
  const existing = await prisma.supplierProfile.findUnique({ where: { supplierId }, select: { id: true } });
  if (existing) await prisma.supplierProfile.update({ where: { supplierId }, data: { ...data, updatedById: userId } });
  else await prisma.supplierProfile.create({ data: { ...(data as Prisma.SupplierProfileUncheckedCreateInput), supplierId, createdById: userId, updatedById: userId } });
};

/** A new supplier: the base record through the LIMS supplier service (same numbering and trail), then its profile. */
export const createSupplier = async (input: CreateSupplierInput, ctx: Ctx) => {
  const base = await createBaseSupplier({ name: input.name, contact_name: input.contact_name ?? null, email: input.email ?? null, country: input.country ?? null }, ctx.userId);
  await saveProfile(base.id, input, ctx.userId);
  return getSupplier(base.id, ctx);
};

export const updateProfile = async (id: string, input: UpdateProfileInput, ctx: Ctx) => {
  const base = await mustSupplier(id);
  const baseChanged = (['name', 'contact_name', 'email', 'country'] as const).some((k) => input[k] !== undefined);
  if (baseChanged) {
    await updateBaseSupplier(id, {
      name: input.name ?? base.name,
      contact_name: input.contact_name !== undefined ? input.contact_name : base.contactName,
      email: input.email !== undefined ? input.email : base.email,
      country: input.country !== undefined ? input.country : base.country,
      is_active: base.isActive,
    }, ctx.userId);
  }
  await saveProfile(id, input, ctx.userId);
  return getSupplier(id, ctx);
};

// ─────────────────────────── Child records ───────────────────────────
// Nothing here is deleted: a row that no longer applies is marked inactive and stays in the history.

const stamp = (userId: string, creating: boolean) => (creating ? { createdById: userId, updatedById: userId } : { updatedById: userId });
const owned = async <T extends { supplierId: string } | null>(row: T, supplierId: string, what: string): Promise<NonNullable<T>> => {
  if (!row || row.supplierId !== supplierId) throw NotFound(`${what} not found`);
  return row as NonNullable<T>;
};

export const saveSite = async (supplierId: string, childId: string | null, input: SiteUpsertInput, ctx: Ctx) => {
  await mustSupplier(supplierId);
  if (childId) await owned(await prisma.supplierSite.findUnique({ where: { id: childId } }), supplierId, 'Site');
  const data = {
    name: input.name, siteType: input.site_type, addressLine: input.address_line || null, city: input.city || null, state: input.state || null,
    country: input.country || null, postalCode: input.postal_code || null, licenceNo: input.licence_no || null, isActive: input.is_active ?? true,
  };
  const row = childId
    ? await prisma.supplierSite.update({ where: { id: childId }, data: { ...data, ...stamp(ctx.userId, false) } })
    : await prisma.supplierSite.create({ data: { ...data, supplierId, ...stamp(ctx.userId, true) } });
  return siteOut(row);
};

export const saveContact = async (supplierId: string, childId: string | null, input: ContactUpsertInput, ctx: Ctx) => {
  await mustSupplier(supplierId);
  if (childId) await owned(await prisma.supplierContact.findUnique({ where: { id: childId } }), supplierId, 'Contact');
  const data = { name: input.name, role: input.role || null, email: input.email || null, phone: input.phone || null, isPrimary: input.is_primary ?? false, isActive: input.is_active ?? true };
  const row = childId
    ? await prisma.supplierContact.update({ where: { id: childId }, data: { ...data, ...stamp(ctx.userId, false) } })
    : await prisma.supplierContact.create({ data: { ...data, supplierId, ...stamp(ctx.userId, true) } });
  // One primary contact per supplier.
  if (row.isPrimary) await prisma.supplierContact.updateMany({ where: { supplierId, isPrimary: true, id: { not: row.id } }, data: { isPrimary: false } });
  return contactOut(row);
};

export const saveMaterial = async (supplierId: string, childId: string | null, input: MaterialUpsertInput, ctx: Ctx) => {
  await mustSupplier(supplierId);
  if (childId) await owned(await prisma.supplierMaterial.findUnique({ where: { id: childId } }), supplierId, 'Material');
  const clash = await prisma.supplierMaterial.findFirst({ where: { supplierId, materialCode: input.material_code, ...(childId ? { id: { not: childId } } : {}) }, select: { id: true } });
  if (clash) throw Conflict(`This supplier already has a material with the code ${input.material_code}.`);
  if (input.product_id && !(await prisma.product.findFirst({ where: { id: input.product_id, isDeleted: false }, select: { id: true } }))) throw NotFound('Product not found');
  if (input.supplier_site_id) await owned(await prisma.supplierSite.findUnique({ where: { id: input.supplier_site_id } }), supplierId, 'Supplier site');
  const data = {
    materialCode: input.material_code, materialName: input.material_name, category: input.category, productId: input.product_id || null,
    supplierSiteId: input.supplier_site_id || null, specification: input.specification || null, isActive: input.is_active ?? true,
  };
  const row = childId
    ? await prisma.supplierMaterial.update({ where: { id: childId }, data: { ...data, ...stamp(ctx.userId, false) } })
    : await prisma.supplierMaterial.create({ data: { ...data, supplierId, ...stamp(ctx.userId, true) } });
  return materialOut(row);
};

export const saveCertificate = async (supplierId: string, childId: string | null, input: CertificateUpsertInput, ctx: Ctx) => {
  await mustSupplier(supplierId);
  const existing = childId ? await owned(await prisma.supplierCertificate.findUnique({ where: { id: childId } }), supplierId, 'Certificate') : null;
  if (input.supplier_site_id) await owned(await prisma.supplierSite.findUnique({ where: { id: input.supplier_site_id } }), supplierId, 'Supplier site');
  const expiry = input.expiry_date ?? null;
  // A new expiry date is a renewal: the notices start again.
  const renewed = !existing || (existing.expiryDate?.getTime() ?? null) !== (expiry?.getTime() ?? null);
  const data = {
    certType: input.cert_type, title: input.title || null, certificateNo: input.certificate_no || null, issuedBy: input.issued_by || null,
    issueDate: input.issue_date ?? null, expiryDate: expiry, supplierSiteId: input.supplier_site_id || null, documentRef: input.document_ref || null,
    notes: input.notes || null, isActive: input.is_active ?? true, withdrawnReason: input.is_active === false ? input.withdrawn_reason!.trim() : null,
    ...(renewed ? { lastNoticeDays: null, lastNoticeAt: null } : {}),
  };
  const row = childId
    ? await prisma.supplierCertificate.update({ where: { id: childId }, data: { ...data, ...stamp(ctx.userId, false) } })
    : await prisma.supplierCertificate.create({ data: { ...data, supplierId, ...stamp(ctx.userId, true) } });
  return certificateOut(row, (await loadConfig()).certNoticeDays);
};

export const saveAgreement = async (supplierId: string, childId: string | null, input: AgreementUpsertInput, ctx: Ctx) => {
  await mustSupplier(supplierId);
  if (childId) await owned(await prisma.supplierAgreement.findUnique({ where: { id: childId } }), supplierId, 'Agreement');
  const data = {
    agreementNo: input.agreement_no || null, title: input.title, version: input.version, status: input.status, effectiveDate: input.effective_date ?? null,
    reviewDueDate: input.review_due_date ?? null, documentRef: input.document_ref || null, notes: input.notes || null,
  };
  const row = childId
    ? await prisma.supplierAgreement.update({ where: { id: childId }, data: { ...data, ...stamp(ctx.userId, false) } })
    : await prisma.supplierAgreement.create({ data: { ...data, supplierId, ...stamp(ctx.userId, true) } });
  // One effective version at a time: making a version effective supersedes the others.
  if (row.status === 'EFFECTIVE') await prisma.supplierAgreement.updateMany({ where: { supplierId, status: 'EFFECTIVE', id: { not: row.id } }, data: { status: 'SUPERSEDED', updatedById: ctx.userId } });
  return agreementOut(row);
};

// ─────────────────────────── Linked audits ───────────────────────────
// Audits are run in the Audit module. A supplier only points at them (AuditRegister.id).

const SEVERITIES = ['CRITICAL', 'MAJOR', 'MINOR', 'OBSERVATION'] as const;
type Tally = Record<'critical' | 'major' | 'minor' | 'observation' | 'open' | 'total', number>;
const tally = (rows: { severity: string; status: string }[]): Tally => ({
  critical: rows.filter((r) => r.severity === 'CRITICAL').length,
  major: rows.filter((r) => r.severity === 'MAJOR').length,
  minor: rows.filter((r) => r.severity === 'MINOR').length,
  observation: rows.filter((r) => r.severity === 'OBSERVATION').length,
  open: rows.filter((r) => r.status !== 'CLOSED' && r.status !== 'REJECTED').length,
  total: rows.length,
});

/** Findings of the given audits: those recorded on the audit programme and those on the audit's workflow ticket. */
export const findingsByAudit = async (registerIds: string[]) => {
  const out = new Map<string, { severity: string; status: string }[]>();
  if (!registerIds.length) return { registers: [], findings: out };
  const registers = await prisma.auditRegister.findMany({
    where: { id: { in: registerIds } },
    select: {
      id: true, registerNumber: true, title: true, status: true, auditType: true, plannedDate: true, workflowTicketId: true,
      auditor: { select: { name: true } },
      program: { select: { id: true, status: true, completedAt: true, score: true, findings: { select: { severity: true, status: true } } } },
    },
  });
  const ticketIds = registers.map((r) => r.workflowTicketId).filter((x): x is string => !!x);
  const ticketFindings = ticketIds.length ? await prisma.finding.findMany({ where: { sourceTicketId: { in: ticketIds } }, select: { sourceTicketId: true, severity: true, status: true } }) : [];
  for (const r of registers) {
    out.set(r.id, [
      ...(r.program?.findings ?? []),
      ...ticketFindings.filter((f) => f.sourceTicketId === r.workflowTicketId).map((f) => ({ severity: f.severity, status: f.status })),
    ]);
  }
  return { registers, findings: out };
};

export const listAudits = async (supplierId: string) => {
  await mustSupplier(supplierId);
  const links = await prisma.supplierAuditLink.findMany({ where: { supplierId, removedAt: null }, orderBy: { createdAt: 'desc' } });
  const { registers, findings } = await findingsByAudit(links.map((l) => l.auditRegisterId));
  const byId = new Map(registers.map((r) => [r.id, r]));
  const data = links.map((l) => {
    const r = byId.get(l.auditRegisterId);
    return {
      link_id: l.id, audit_register_id: l.auditRegisterId, note: l.note, linked_at: l.createdAt,
      found: !!r,
      register_number: r?.registerNumber ?? null, title: r?.title ?? null, status: r?.status ?? null, audit_type: r?.auditType ?? null,
      planned_date: r?.plannedDate ?? null, auditor: r?.auditor?.name ?? null,
      program_status: r?.program?.status ?? null, completed_at: r?.program?.completedAt ?? null, score: r?.program?.score ?? null,
      findings: tally(findings.get(l.auditRegisterId) ?? []),
    };
  });
  const all = data.flatMap((d) => [d.findings]);
  const sum = (k: keyof Tally) => all.reduce((a, t) => a + t[k], 0);
  return { data, totals: { audits: data.length, critical: sum('critical'), major: sum('major'), minor: sum('minor'), observation: sum('observation'), open: sum('open'), total: sum('total') }, severities: SEVERITIES };
};

/** Resolve an audit by its id or its register number. */
export const resolveAudit = async (ref: string) => {
  const r = await prisma.auditRegister.findFirst({ where: { OR: [{ id: ref }, { registerNumber: ref }] }, select: { id: true, registerNumber: true, title: true } });
  if (!r) throw NotFound(`No audit found with the number or id "${ref}".`);
  return r;
};

export const linkAudit = async (supplierId: string, input: LinkAuditInput, ctx: Ctx) => {
  await mustSupplier(supplierId);
  const audit = await resolveAudit(input.audit_register_id);
  const existing = await prisma.supplierAuditLink.findUnique({ where: { supplierId_auditRegisterId: { supplierId, auditRegisterId: audit.id } } });
  if (existing && !existing.removedAt) throw Conflict(`${audit.registerNumber} is already linked to this supplier.`);
  if (existing) await prisma.supplierAuditLink.update({ where: { id: existing.id }, data: { removedAt: null, removedById: null, note: input.note || existing.note } });
  else await prisma.supplierAuditLink.create({ data: { supplierId, auditRegisterId: audit.id, note: input.note || null, createdById: ctx.userId } });
  return listAudits(supplierId);
};

/** Take a link away. The row stays, marked removed, so the history shows it was once linked. */
export const unlinkAudit = async (supplierId: string, linkId: string, ctx: Ctx) => {
  const link = await prisma.supplierAuditLink.findUnique({ where: { id: linkId } });
  if (!link || link.supplierId !== supplierId || link.removedAt) throw NotFound('Linked audit not found');
  await prisma.supplierAuditLink.update({ where: { id: linkId }, data: { removedAt: new Date(), removedById: ctx.userId } });
  return listAudits(supplierId);
};

/** Audits to pick from when linking: supplier audits first, most recent first. */
export const auditOptions = async (search?: string) => {
  const rows = await prisma.auditRegister.findMany({
    where: search ? { OR: [{ registerNumber: { contains: search, mode: 'insensitive' } }, { title: { contains: search, mode: 'insensitive' } }] } : {},
    select: { id: true, registerNumber: true, title: true, auditType: true, status: true, plannedDate: true },
    orderBy: { plannedDate: 'desc' }, take: 100,
  });
  const supplierFirst = (t: string) => (/supplier|vendor|external/i.test(t) ? 0 : 1);
  return rows
    .sort((a, b) => supplierFirst(a.auditType) - supplierFirst(b.auditType))
    .map((r) => ({ id: r.id, register_number: r.registerNumber, title: r.title, audit_type: r.auditType, status: r.status, planned_date: r.plannedDate }));
};

// ─────────────────────────── History ───────────────────────────

/** The audit trail of the supplier and of every record that belongs to it, newest first. */
export const history = async (supplierId: string) => {
  await mustSupplier(supplierId);
  const ids = async (rows: Promise<{ id: string }[]>) => (await rows).map((r) => r.id);
  const pick = { select: { id: true } } as const;
  const where = { where: { supplierId }, ...pick };
  const [profile, sites, contacts, materials, approvals, quals, certs, agreements, audits, scars, cards] = await Promise.all([
    ids(prisma.supplierProfile.findMany(where)), ids(prisma.supplierSite.findMany(where)), ids(prisma.supplierContact.findMany(where)),
    ids(prisma.supplierMaterial.findMany(where)), ids(prisma.supplierApproval.findMany(where)), ids(prisma.supplierQualification.findMany(where)),
    ids(prisma.supplierCertificate.findMany(where)), ids(prisma.supplierAgreement.findMany(where)), ids(prisma.supplierAuditLink.findMany(where)),
    ids(prisma.supplierCorrectiveAction.findMany(where)), ids(prisma.supplierScorecard.findMany(where)),
  ]);
  const steps = quals.length ? await ids(prisma.supplierQualificationStep.findMany({ where: { qualificationId: { in: quals } }, ...pick })) : [];
  const groups: [string, string[]][] = [
    ['Supplier', [supplierId]], ['SupplierProfile', profile], ['SupplierSite', sites], ['SupplierContact', contacts], ['SupplierMaterial', materials],
    ['SupplierApproval', approvals], ['SupplierQualification', quals], ['SupplierQualificationStep', steps], ['SupplierCertificate', certs],
    ['SupplierAgreement', agreements], ['SupplierAuditLink', audits], ['SupplierCorrectiveAction', scars], ['SupplierScorecard', cards],
  ];
  const rows = await prisma.auditTrailEntry.findMany({
    where: { OR: groups.filter(([, list]) => list.length).map(([entityType, list]) => ({ entityType, entityId: { in: list } })) },
    orderBy: { seq: 'desc' }, take: 300,
    select: { id: true, entityType: true, entityLabel: true, action: true, field: true, oldValue: true, newValue: true, reason: true, signatureId: true, userName: true, createdAt: true },
  });
  return {
    data: rows.map((r) => ({
      id: r.id, record: r.entityType, label: r.entityLabel, action: r.action, field: r.field, old_value: r.oldValue, new_value: r.newValue,
      reason: r.reason, signed: !!r.signatureId || r.action === 'SIGN', user_name: r.userName, at: r.createdAt,
    })),
    limit: 300,
  };
};

// ─────────────────────────── Settings ───────────────────────────

export const getConfig = async () => {
  const c = await loadConfig();
  return { requal_years: c.requalYears, score_weights: c.scoreWeights, cert_notice_days: c.certNoticeDays, defaults: { requal_years: DEFAULT_CONFIG.requalYears, score_weights: DEFAULT_CONFIG.scoreWeights, cert_notice_days: DEFAULT_CONFIG.certNoticeDays } };
};

/** Settings change how every later due date and score is worked out, so the change is signed. */
export const updateConfig = async (input: UpdateConfigInput, ctx: Ctx) => {
  const signer = await verifySigner(input, ctx.userId);
  const before = await loadConfig();
  const data = { requalYears: input.requal_years, scoreWeights: input.score_weights, certNoticeDays: [...new Set(input.cert_notice_days)].sort((a, b) => b - a), updatedById: ctx.userId };
  const signatureId = await commitSignature({ entityType: 'SupplierQualityConfig', entityId: 'default', meaning: 'Supplier settings changed', reason: input.reason }, signer);
  await prisma.supplierQualityConfig.upsert({ where: { id: 'default' }, create: { id: 'default', ...data }, update: data });
  await recordAudit({
    entityType: 'SupplierQualityConfig', entityId: 'default', entityLabel: 'Supplier qualification settings', action: 'CONFIG_CHANGE', module: 'QMS', criticality: 'CRITICAL',
    oldValue: JSON.stringify(before), newValue: JSON.stringify({ requalYears: data.requalYears, scoreWeights: data.scoreWeights, certNoticeDays: data.certNoticeDays }),
    valueType: 'json', reason: input.reason.trim(), signatureId,
  }, { userId: signer.userId });
  return getConfig();
};

// ─────────────────────────── Daily sweep ───────────────────────────

/**
 * Certificate expiry notices. For each active certificate with an expiry date,
 * rules.certificateNoticeDue decides whether a 60 / 30 / 7 day or an "expired"
 * notice is due; the supplier's owner (else whoever recorded the certificate,
 * else whoever created the supplier) is notified once per band. The supplier is
 * flagged on its list and page from the certificate dates themselves, so the
 * flag is right even on a day the sweep did not run.
 */
export const sweepCertificateExpiry = async (today = new Date()) => {
  const config = await loadConfig();
  const certs = await prisma.supplierCertificate.findMany({
    where: { isActive: true, expiryDate: { not: null }, supplier: { isDeleted: false } },
    include: { supplier: { select: { id: true, code: true, name: true, createdById: true, sqProfile: { select: { ownerId: true } } } } },
  });
  let notices = 0;
  let unaddressed = 0;
  for (const c of certs) {
    const band = certificateNoticeDue(c.expiryDate, today, c.lastNoticeDays, config.certNoticeDays);
    if (band === null) continue;
    const to = c.supplier.sqProfile?.ownerId ?? c.createdById ?? c.supplier.createdById;
    const name = `${c.certType.replace(/_/g, ' ')}${c.certificateNo ? ` ${c.certificateNo}` : ''}`;
    const left = daysUntil(c.expiryDate!, today);
    if (to && (await prisma.user.findFirst({ where: { id: to, isActive: true }, select: { id: true } }))) {
      await notify({
        userId: to, type: 'EXPIRING',
        title: band === 0 ? `Supplier certificate expired: ${c.supplier.name}` : `Supplier certificate expires in ${left} day${left === 1 ? '' : 's'}: ${c.supplier.name}`,
        body: `${name} of ${c.supplier.name} (${c.supplier.code}) ${band === 0 ? 'expired' : 'expires'} on ${c.expiryDate!.toISOString().slice(0, 10)}. Ask the supplier for the renewed certificate.`,
        entityType: 'Supplier', entityId: c.supplier.id,
      });
      notices += 1;
    } else unaddressed += 1;
    // Marked even when nobody could be told, so the band is not retried daily; the supplier is still flagged on screen.
    await prisma.supplierCertificate.update({ where: { id: c.id }, data: { lastNoticeDays: band, lastNoticeAt: today } });
  }
  return { checked: certs.length, notices, unaddressed };
};
