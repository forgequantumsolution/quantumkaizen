/**
 * Qualification record: the steps a supplier goes through (by risk class) and
 * the signed decision. A decision can carry ASL lines with it; those still
 * change through asl.service.transition(), one line at a time.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Forbidden, NotFound } from '../../lib/httpError';
import { recordAudit } from '../../lib/audit';
import { commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';
import {
  checkStepUpdate, daysUntil, decisionBlockers, qualificationSteps, STEP_LABELS,
  type RiskClass, type StepKey,
} from './supplier-quality.rules';
import { assertSite, mustSupplier, userNameOf, type Ctx } from './supplier-quality.shared';
import { APPROVE_PERMISSION, transition } from './asl.service';
import { resolveAudit } from './supplier-quality.service';
import type { DecideQualificationInput, StartQualificationInput, StepUpdateInput } from './supplier-quality.schema';

const include = { steps: { orderBy: { sequence: 'asc' } }, supplier: { select: { id: true, code: true, name: true } } } satisfies Prisma.SupplierQualificationInclude;
type Row = Prisma.SupplierQualificationGetPayload<{ include: typeof include }>;

const serialize = async (q: Row) => {
  const today = new Date();
  const auditIds = q.steps.map((s) => s.auditRegisterId).filter((x): x is string => !!x);
  const audits = auditIds.length ? await prisma.auditRegister.findMany({ where: { id: { in: auditIds } }, select: { id: true, registerNumber: true, title: true, status: true } }) : [];
  const auditById = new Map(audits.map((a) => [a.id, a]));
  const steps = q.steps.map((s) => {
    const audit = s.auditRegisterId ? auditById.get(s.auditRegisterId) : undefined;
    return {
      id: s.id, step_key: s.stepKey, label: STEP_LABELS[s.stepKey as StepKey] ?? s.stepKey, sequence: s.sequence, required: s.required,
      status: s.status, result: s.result, owner_id: s.ownerId, owner_name: s.ownerName, due_date: s.dueDate,
      overdue: !!s.dueDate && s.status !== 'DONE' && s.status !== 'NOT_APPLICABLE' && q.status === 'IN_PROGRESS' && daysUntil(s.dueDate, today) < 0,
      completed_at: s.completedAt, completed_by: s.completedByName, evidence_note: s.evidenceNote,
      audit_register_id: s.auditRegisterId, audit_number: audit?.registerNumber ?? null, audit_title: audit?.title ?? null, audit_status: audit?.status ?? null,
      trial_batches: (s.details as { batch_no: string; result: string; note?: string | null }[] | null) ?? [],
    };
  });
  const states = q.steps.map((s) => ({ stepKey: s.stepKey, required: s.required, status: s.status, result: s.result }));
  return {
    id: q.id, qual_no: q.qualNo, supplier_id: q.supplierId, supplier_code: q.supplier.code, supplier_name: q.supplier.name,
    type: q.type, risk_class: q.riskClass, scope: q.scope, status: q.status, conditions: q.conditions, decision_reason: q.decisionReason,
    decided_at: q.decidedAt, decided_by: q.decidedByName, site_id: q.siteId, created_at: q.createdAt,
    steps,
    /** What stands in the way of each decision right now; an empty list means it can be made. */
    blockers: q.status === 'IN_PROGRESS' ? { APPROVED: decisionBlockers(states, 'APPROVED'), CONDITIONAL: decisionBlockers(states, 'CONDITIONAL', 'x') } : { APPROVED: [], CONDITIONAL: [] },
  };
};

const load = async (id: string) => {
  const q = await prisma.supplierQualification.findUnique({ where: { id }, include });
  if (!q) throw NotFound('Qualification not found');
  return q;
};

export const getQualification = async (id: string) => serialize(await load(id));

/** Start a qualification: the steps are laid out from the supplier's risk class as it is today. */
export const startQualification = async (supplierId: string, input: StartQualificationInput, ctx: Ctx) => {
  const supplier = await mustSupplier(supplierId);
  const profile = await prisma.supplierProfile.findUnique({ where: { supplierId }, select: { riskClass: true } });
  if (!profile?.riskClass) throw refuse('RISK_CLASS_REQUIRED', 'Give the supplier a risk class first: it decides which steps are required.', 409);
  const open = await prisma.supplierQualification.findFirst({ where: { supplierId, status: 'IN_PROGRESS' }, select: { qualNo: true } });
  if (open) throw refuse('QUALIFICATION_IN_PROGRESS', `${open.qualNo} is still in progress for ${supplier.name}. Decide or cancel it before starting another.`, 409);
  assertSite(ctx, input.site_id ?? null, 'a qualification');
  const qualNo = await nextNumber('SQ', { perYear: true });
  const row = await prisma.supplierQualification.create({
    data: {
      qualNo, supplierId, type: input.type, riskClass: profile.riskClass, scope: input.scope || null, siteId: input.site_id || null,
      createdById: ctx.userId, updatedById: ctx.userId,
      steps: { create: qualificationSteps(profile.riskClass as RiskClass).map((s) => ({ stepKey: s.key, sequence: s.sequence, required: s.required, createdById: ctx.userId, updatedById: ctx.userId })) },
    },
    include,
  });
  return serialize(row);
};

export const updateStep = async (qualificationId: string, stepId: string, input: StepUpdateInput, ctx: Ctx) => {
  const q = await load(qualificationId);
  const step = q.steps.find((s) => s.id === stepId);
  if (!step) throw NotFound('Step not found');
  if (q.status !== 'IN_PROGRESS') throw refuse('QUALIFICATION_DECIDED', 'This qualification has been decided: its steps can no longer be changed.', 409);
  assertSite(ctx, q.siteId, 'this qualification');
  const result = input.status === 'DONE' ? input.result ?? null : null;
  const check = checkStepUpdate(step, input.status, result);
  if (!check.ok) throw refuse(check.code, check.message);
  if (input.status === 'DONE' && !input.evidence_note?.trim()) throw refuse('STEP_EVIDENCE_REQUIRED', 'Add a note of the evidence before completing the step.');

  let auditRegisterId = step.auditRegisterId;
  if (step.stepKey === 'AUDIT' && input.audit_register_id !== undefined) {
    auditRegisterId = input.audit_register_id ? (await resolveAudit(input.audit_register_id)).id : null;
  }
  if (step.stepKey === 'AUDIT' && input.status === 'DONE' && !auditRegisterId) throw refuse('STEP_AUDIT_REQUIRED', 'Link the audit from the Audit module before completing this step.');
  if (step.stepKey === 'TRIAL_BATCHES' && input.status === 'DONE') {
    const batches = input.trial_batches ?? (step.details as unknown[] | null) ?? [];
    if (!batches.length) throw refuse('STEP_TRIAL_REQUIRED', 'Record at least one trial or sample batch and its result.');
  }
  const done = input.status === 'DONE';
  const becameDone = done && step.status !== 'DONE';
  const actor = becameDone ? await userNameOf(ctx.userId) : null;
  await prisma.supplierQualificationStep.update({
    where: { id: stepId },
    data: {
      status: input.status, result,
      ...(input.owner_id !== undefined ? { ownerId: input.owner_id || null, ownerName: await userNameOf(input.owner_id) } : {}),
      ...(input.due_date !== undefined ? { dueDate: input.due_date } : {}),
      ...(input.evidence_note !== undefined ? { evidenceNote: input.evidence_note || null } : {}),
      ...(step.stepKey === 'AUDIT' ? { auditRegisterId } : {}),
      ...(step.stepKey === 'TRIAL_BATCHES' && input.trial_batches !== undefined ? { details: (input.trial_batches ?? []) as Prisma.InputJsonValue } : {}),
      ...(becameDone ? { completedAt: new Date(), completedById: ctx.userId, completedByName: actor } : done ? {} : { completedAt: null, completedById: null, completedByName: null }),
      updatedById: ctx.userId,
    },
  });
  // The audit the step rests on is also shown on the supplier's Audits tab.
  if (auditRegisterId) {
    const link = await prisma.supplierAuditLink.findUnique({ where: { supplierId_auditRegisterId: { supplierId: q.supplierId, auditRegisterId } } });
    if (!link) await prisma.supplierAuditLink.create({ data: { supplierId: q.supplierId, auditRegisterId, note: `Linked from ${q.qualNo}`, createdById: ctx.userId } });
    else if (link.removedAt) await prisma.supplierAuditLink.update({ where: { id: link.id }, data: { removedAt: null, removedById: null } });
  }
  return getQualification(qualificationId);
};

const MEANING = { APPROVED: 'Supplier qualification approved', CONDITIONAL: 'Supplier qualification conditionally approved', REJECTED: 'Supplier qualification rejected' } as const;

/**
 * Decide a qualification, with an e-signature. Every rule is checked before the
 * signature is taken (the steps, and the move of every ASL line named), so a
 * refused decision changes nothing and leaves no signature behind.
 */
export const decide = async (id: string, input: DecideQualificationInput, ctx: Ctx) => {
  const q = await load(id);
  if (q.status !== 'IN_PROGRESS') throw refuse('QUALIFICATION_DECIDED', 'This qualification has already been decided.', 409);
  assertSite(ctx, q.siteId, 'this qualification');
  if (!ctx.keys.has(APPROVE_PERMISSION)) throw Forbidden(`Missing required permission: ${APPROVE_PERMISSION}`);
  const blockers = decisionBlockers(q.steps.map((s) => ({ stepKey: s.stepKey, required: s.required, status: s.status, result: s.result })), input.decision, input.conditions);
  if (blockers.length) throw refuse('QUALIFICATION_NOT_READY', `This decision cannot be made yet. ${blockers.join(' ')}`, 409);

  const entryIds = input.decision === 'REJECTED' ? [] : [...new Set(input.entry_ids ?? [])];
  if (entryIds.length) {
    const found = await prisma.supplierApproval.findMany({ where: { id: { in: entryIds }, supplierId: q.supplierId }, select: { id: true } });
    if (found.length !== entryIds.length) throw NotFound('One of the listings does not belong to this supplier.');
  }
  const move = { to: input.decision as 'APPROVED' | 'CONDITIONAL', conditions: input.conditions ?? null, reason: input.reason, credential: input.credential };
  for (const entryId of entryIds) await transition(entryId, move, ctx, { qualificationDecision: input.decision, dryRun: true });

  const signer = await verifySigner(input, ctx.userId);
  const now = new Date();
  const signatureId = await commitSignature({ entityType: 'SupplierQualification', entityId: id, meaning: MEANING[input.decision], reason: input.reason }, signer);
  await prisma.supplierQualification.update({
    where: { id },
    data: {
      status: input.decision, conditions: input.decision === 'CONDITIONAL' ? input.conditions!.trim() : null, decisionReason: input.reason.trim(),
      decidedAt: now, decidedById: signer.userId, decidedByName: signer.userName, signatureId, updatedById: ctx.userId,
    },
  });
  await recordAudit({
    entityType: 'SupplierQualification', entityId: id, entityLabel: q.qualNo, action: input.decision === 'REJECTED' ? 'REJECT' : 'APPROVE', module: 'QMS', criticality: 'CRITICAL',
    field: 'status', oldValue: 'IN_PROGRESS', newValue: input.decision, reason: input.reason.trim(), signatureId,
  }, { userId: signer.userId });
  if (input.decision !== 'REJECTED') {
    const profile = await prisma.supplierProfile.findUnique({ where: { supplierId: q.supplierId }, select: { id: true } });
    if (profile) await prisma.supplierProfile.update({ where: { supplierId: q.supplierId }, data: { lastQualifiedAt: now, updatedById: ctx.userId } });
  }
  for (const entryId of entryIds) await transition(entryId, move, ctx, { signer, qualificationDecision: input.decision, qualificationId: id });
  return getQualification(id);
};

/** Stop a qualification that will not be completed. The record and its steps stay. */
export const cancel = async (id: string, reason: string, ctx: Ctx) => {
  const q = await load(id);
  if (q.status !== 'IN_PROGRESS') throw refuse('QUALIFICATION_DECIDED', 'Only a qualification in progress can be cancelled.', 409);
  assertSite(ctx, q.siteId, 'this qualification');
  await prisma.supplierQualification.update({ where: { id }, data: { status: 'CANCELLED', decisionReason: reason.trim(), updatedById: ctx.userId } });
  await recordAudit({ entityType: 'SupplierQualification', entityId: id, entityLabel: q.qualNo, action: 'TRANSITION', module: 'QMS', field: 'status', oldValue: 'IN_PROGRESS', newValue: 'CANCELLED', reason: reason.trim() }, { userId: ctx.userId });
  return getQualification(id);
};
