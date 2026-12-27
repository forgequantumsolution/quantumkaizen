/**
 * Supplier qualification board: one payload for the dashboard. Every figure is
 * counted here from the records; the client draws and does not estimate.
 */
import { prisma } from '../../lib/prisma';
import {
  ASL_STATUSES, certificateState, daysUntil, dueState, isScarOpen, isScarOverdue, isUsableStatus, overallStatus, RISK_CLASSES,
} from './supplier-quality.rules';
import { loadConfig, siteWhere, type Ctx } from './supplier-quality.shared';
import type { DashboardQuery } from './supplier-quality.schema';

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const SCORE_BANDS = [['Below 60', 0, 60], ['60 to 74', 60, 75], ['75 to 89', 75, 90], ['90 and above', 90, 101]] as const;

export const getDashboard = async (q: DashboardQuery, ctx: Ctx) => {
  const today = new Date();
  const config = await loadConfig();
  const site = siteWhere(ctx.scope, q.site_id);
  const firstMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - (q.months - 1), 1));

  const [suppliers, approvals, certificates, scars, agreements, qualifications, cards] = await Promise.all([
    prisma.supplier.findMany({ where: { isDeleted: false }, select: { id: true, code: true, name: true, isActive: true, sqProfile: { select: { riskClass: true, supplierType: true } } } }),
    prisma.supplierApproval.findMany({
      where: { AND: [site, { supplier: { isDeleted: false } }] },
      select: { id: true, supplierId: true, status: true, nextRequalificationAt: true, material: { select: { materialCode: true, materialName: true } } },
    }),
    prisma.supplierCertificate.findMany({ where: { isActive: true, expiryDate: { not: null }, supplier: { isDeleted: false } }, select: { id: true, supplierId: true, certType: true, certificateNo: true, expiryDate: true } }),
    prisma.supplierCorrectiveAction.findMany({
      where: { AND: [site, { supplier: { isDeleted: false } }, { status: { not: 'CANCELLED' } }] },
      select: { id: true, scarNo: true, supplierId: true, title: true, status: true, severity: true, source: true, dueDate: true, issuedAt: true, closedAt: true, ownerName: true },
    }),
    prisma.supplierAgreement.findMany({ where: { status: 'EFFECTIVE', reviewDueDate: { not: null }, supplier: { isDeleted: false } }, select: { id: true, supplierId: true, title: true, version: true, reviewDueDate: true } }),
    prisma.supplierQualification.findMany({ where: { status: 'IN_PROGRESS', supplier: { isDeleted: false } }, select: { id: true, qualNo: true, supplierId: true, type: true, createdAt: true, steps: { select: { status: true, dueDate: true, required: true } } } }),
    prisma.supplierScorecard.findMany({ where: { supplier: { isDeleted: false } }, orderBy: { periodEnd: 'desc' }, select: { supplierId: true, score: true, grade: true, periodLabel: true, periodEnd: true } }),
  ]);
  const byId = new Map(suppliers.map((s) => [s.id, s]));
  const name = (id: string) => byId.get(id)?.name ?? 'Unknown supplier';

  // Suppliers by overall status and risk class.
  const statusesOf = new Map<string, string[]>();
  for (const a of approvals) statusesOf.set(a.supplierId, [...(statusesOf.get(a.supplierId) ?? []), a.status]);
  const statusKeys = [...ASL_STATUSES, 'NOT_LISTED'] as const;
  const riskKeys = [...RISK_CLASSES, 'NONE'] as const;
  const matrix = statusKeys.map((status) => ({ status, ...Object.fromEntries(riskKeys.map((k) => [k, 0])) })) as Array<{ status: string } & Record<(typeof riskKeys)[number], number>>;
  for (const s of suppliers) {
    const row = matrix.find((m) => m.status === overallStatus(statusesOf.get(s.id) ?? []))!;
    row[(s.sqProfile?.riskClass as (typeof RISK_CLASSES)[number] | undefined) ?? 'NONE'] += 1;
  }

  // Certificates.
  const certRows = certificates
    .map((c) => ({ id: c.id, supplier_id: c.supplierId, supplier_name: name(c.supplierId), cert_type: c.certType, certificate_no: c.certificateNo, expiry_date: c.expiryDate!, days_left: daysUntil(c.expiryDate!, today), state: certificateState(c.expiryDate, today, config.certNoticeDays) }))
    .filter((c) => c.state !== 'VALID')
    .sort((a, b) => a.days_left - b.days_left);

  // Requalification.
  const requal = approvals
    .filter((a) => isUsableStatus(a.status) && a.nextRequalificationAt)
    .map((a) => ({ id: a.id, supplier_id: a.supplierId, supplier_name: name(a.supplierId), material: `${a.material.materialCode} · ${a.material.materialName}`, status: a.status, due_at: a.nextRequalificationAt!, days_left: daysUntil(a.nextRequalificationAt!, today), state: dueState(a.nextRequalificationAt, today) }))
    .filter((r) => r.state !== 'NOT_DUE')
    .sort((a, b) => a.days_left - b.days_left);

  // SCARs.
  const openScars = scars.filter((s) => isScarOpen(s.status));
  const months: { month: string; raised: number; closed: number }[] = [];
  for (let i = 0; i < q.months; i += 1) months.push({ month: monthKey(new Date(Date.UTC(firstMonth.getUTCFullYear(), firstMonth.getUTCMonth() + i, 1))), raised: 0, closed: 0 });
  const monthRow = new Map(months.map((m) => [m.month, m]));
  for (const s of scars) {
    const raised = monthRow.get(monthKey(s.issuedAt));
    if (raised) raised.raised += 1;
    const closed = s.status === 'CLOSED' && s.closedAt ? monthRow.get(monthKey(s.closedAt)) : undefined;
    if (closed) closed.closed += 1;
  }

  // Latest score per supplier.
  const latest = new Map<string, (typeof cards)[number]>();
  for (const c of cards) if (c.score !== null && !latest.has(c.supplierId)) latest.set(c.supplierId, c);
  const scored = [...latest.values()];
  const count = (status: string) => approvals.filter((a) => a.status === status).length;

  return {
    generated_at: today,
    months: q.months,
    suppliers: {
      total: suppliers.length,
      active: suppliers.filter((s) => s.isActive).length,
      no_risk_class: suppliers.filter((s) => !s.sqProfile?.riskClass).length,
      by_status_and_risk: matrix,
    },
    listings: { total: approvals.length, approved: count('APPROVED'), conditional: count('CONDITIONAL'), suspended: count('SUSPENDED'), pending: count('PENDING'), disqualified: count('DISQUALIFIED') },
    certificates: { expiring: certRows.filter((c) => c.state === 'EXPIRING').length, expired: certRows.filter((c) => c.state === 'EXPIRED').length, notice_days: config.certNoticeDays, list: certRows.slice(0, 50) },
    requalification: { due: requal.filter((r) => r.state === 'DUE_SOON').length, overdue: requal.filter((r) => r.state === 'OVERDUE').length, list: requal.slice(0, 50) },
    scars: {
      open: openScars.length,
      overdue: openScars.filter((s) => isScarOverdue(s, today)).length,
      awaiting_response: openScars.filter((s) => s.status === 'OPEN').length,
      awaiting_review: openScars.filter((s) => s.status === 'RESPONSE_RECEIVED').length,
      awaiting_verification: openScars.filter((s) => s.status === 'VERIFICATION').length,
      by_month: months,
      open_list: openScars
        .map((s) => ({ id: s.id, scar_no: s.scarNo, supplier_id: s.supplierId, supplier_name: name(s.supplierId), title: s.title, status: s.status, severity: s.severity, due_date: s.dueDate, days_left: daysUntil(s.dueDate, today), owner_name: s.ownerName }))
        .sort((a, b) => a.days_left - b.days_left).slice(0, 50),
    },
    agreements: {
      review_overdue: agreements.filter((a) => daysUntil(a.reviewDueDate!, today) < 0).length,
      list: agreements
        .map((a) => ({ id: a.id, supplier_id: a.supplierId, supplier_name: name(a.supplierId), title: a.title, version: a.version, review_due_date: a.reviewDueDate!, days_left: daysUntil(a.reviewDueDate!, today) }))
        .filter((a) => a.days_left <= 60).sort((a, b) => a.days_left - b.days_left).slice(0, 50),
    },
    qualifications: {
      in_progress: qualifications.length,
      list: qualifications.map((x) => {
        const overdue = x.steps.filter((s) => s.dueDate && s.status !== 'DONE' && s.status !== 'NOT_APPLICABLE' && daysUntil(s.dueDate, today) < 0).length;
        const required = x.steps.filter((s) => s.required);
        return { id: x.id, qual_no: x.qualNo, supplier_id: x.supplierId, supplier_name: name(x.supplierId), type: x.type, started_at: x.createdAt, steps_done: required.filter((s) => s.status === 'DONE').length, steps_required: required.length, steps_overdue: overdue };
      }),
    },
    scores: {
      scored: scored.length,
      average: scored.length ? Math.round((10 * scored.reduce((a, c) => a + c.score!, 0)) / scored.length) / 10 : null,
      distribution: SCORE_BANDS.map(([band, lo, hi]) => ({ band, count: scored.filter((c) => c.score! >= lo && c.score! < hi).length })),
      lowest: scored.sort((a, b) => a.score! - b.score!).slice(0, 5).map((c) => ({ supplier_id: c.supplierId, supplier_name: name(c.supplierId), score: c.score!, grade: c.grade, period_label: c.periodLabel })),
    },
  };
};
