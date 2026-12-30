/**
 * DMS — distribution and effectivity.
 *
 *  - the distribution list of a document: departments, roles, sites, people
 *  - a version approved for a future date waits in DocumentEffectivity; on that
 *    date the daily sweep makes it effective and the previous version is
 *    superseded
 *  - whenever a version becomes effective (now or on its date): copies of the
 *    earlier version are flagged for retrieval, read-and-understood is assigned
 *    to the distribution list, linked training is assigned through the LMS, and
 *    the change request that opened the revision is marked implemented
 *
 * This file deliberately does not import dms.service, which calls into it.
 */
import { prisma } from '../../lib/prisma';
import { BadRequest } from '../../lib/httpError';
import { refuse } from '../../lib/lims-kit';
import { moduleActive } from '../../lib/modules/state';
import { writeTrail } from '../audit/compliance.service';
import { emitEvent } from '../integration/webhook.dispatch';
import { assignCourse } from '../lms/lms-assign.service';
import { retrainOnDocument } from '../lms/training-plan.service';
import { dueEffectivities, isDcrImplemented, isFutureEffective, reviewDueFrom, VERSION_STATUS_WORDS } from './dms-control.rules';
import { bestEffort, guarded, isNotSetUp, loadDoc, siteOf, statusOfVersion, userNames } from './dms-control.shared';
import { flagCopiesForRetrieval } from './dms-copy.service';
import type { ControlProfileInput, DistributionInput } from './dms-control.schema';

type TargetType = 'DEPARTMENT' | 'ROLE' | 'SITE' | 'USER';

// ─────────────────────────── Control profile ───────────────────────────

/**
 * Review period and approvers the document took from its type. Safe to call
 * from the existing approve / issue paths: with no profile, or before the
 * migration is applied, it answers "no rule" and those paths behave as before.
 */
export const controlDefaults = (documentId: string) =>
  bestEffort(
    'reading the control profile',
    async () => {
      const p = await prisma.documentControlProfile.findUnique({ where: { documentId } });
      return p ? { reviewPeriodDays: p.reviewPeriodDays, approverRoleIds: p.approverRoleIds, trainingRequired: p.trainingRequired } : null;
    },
    null,
  );

/** Refuse an approval by someone whose role the document type does not name as an approver. */
export const assertApproverAllowed = async (documentId: string, userId?: string): Promise<void> => {
  const profile = await controlDefaults(documentId);
  if (!profile?.approverRoleIds.length || !userId) return;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roleId: true } });
  if (user?.roleId && profile.approverRoleIds.includes(user.roleId)) return;
  const roles = await prisma.role.findMany({ where: { id: { in: profile.approverRoleIds } }, select: { name: true } });
  throw refuse(
    'DOC_APPROVER_ROLE_REQUIRED',
    `This document type must be approved by: ${roles.map((r) => r.name).join(', ') || 'a role that no longer exists'}. Your role is not one of them.`,
    403,
  );
};

export const updateProfile = (documentId: string, input: ControlProfileInput, userId?: string) =>
  guarded(async () => {
    await loadDoc(documentId);
    const before = await prisma.documentControlProfile.findUnique({ where: { documentId } });
    await prisma.documentControlProfile.upsert({
      where: { documentId },
      create: {
        documentId, reviewPeriodDays: input.review_period_days ?? 365, trainingRequired: input.training_required ?? false,
        siteId: await siteOf(userId), createdById: userId ?? null, updatedById: userId ?? null,
      },
      update: {
        reviewPeriodDays: input.review_period_days ?? undefined, trainingRequired: input.training_required ?? undefined, updatedById: userId ?? null,
      },
    });
    await writeTrail(
      {
        entityType: 'Document', entityId: documentId, action: 'UPDATE', field: 'control_settings',
        oldValue: before ? `review every ${before.reviewPeriodDays} days, training ${before.trainingRequired ? 'required' : 'not required'}` : null,
        newValue: `review every ${input.review_period_days ?? before?.reviewPeriodDays ?? 365} days, training ${(input.training_required ?? before?.trainingRequired ?? false) ? 'required' : 'not required'}`,
      },
      userId,
    );
    return getControl(documentId);
  });

// ─────────────────────────── Distribution list ───────────────────────────

const targetNames = async (targets: Array<{ targetType: string; targetId: string }>) => {
  const ids = (t: TargetType) => targets.filter((x) => x.targetType === t).map((x) => x.targetId);
  const [depts, roles, sites, users] = await Promise.all([
    ids('DEPARTMENT').length ? prisma.department.findMany({ where: { id: { in: ids('DEPARTMENT') } }, select: { id: true, name: true } }) : [],
    ids('ROLE').length ? prisma.role.findMany({ where: { id: { in: ids('ROLE') } }, select: { id: true, name: true } }) : [],
    ids('SITE').length ? prisma.site.findMany({ where: { id: { in: ids('SITE') } }, select: { id: true, name: true } }) : [],
    ids('USER').length ? prisma.user.findMany({ where: { id: { in: ids('USER') } }, select: { id: true, name: true } }) : [],
  ]);
  return new Map([...depts, ...roles, ...sites, ...users].map((x) => [x.id, x.name]));
};

/** Active users the distribution list resolves to today. */
export const recipientsOf = async (documentId: string): Promise<string[]> => {
  const targets = await prisma.documentDistribution.findMany({ where: { documentId, isActive: true }, select: { targetType: true, targetId: true } });
  if (!targets.length) return [];
  const ids = (t: TargetType) => targets.filter((x) => x.targetType === t).map((x) => x.targetId);
  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      OR: [{ id: { in: ids('USER') } }, { departmentId: { in: ids('DEPARTMENT') } }, { roleId: { in: ids('ROLE') } }, { siteId: { in: ids('SITE') } }],
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
};

/** Replace the distribution list. Entries taken off are kept, marked as removed. */
export const setDistribution = (documentId: string, input: DistributionInput, userId?: string) =>
  guarded(async () => {
    await loadDoc(documentId);
    const key = (t: { type: string; id: string }) => `${t.type}:${t.id}`;
    const wanted = new Map(input.targets.map((t) => [key(t), t]));
    const existing = await prisma.documentDistribution.findMany({ where: { documentId } });
    const siteId = await siteOf(userId);
    const now = new Date();
    let added = 0;
    let removed = 0;
    await prisma.$transaction(async (tx) => {
      for (const row of existing) {
        const want = wanted.has(key({ type: row.targetType, id: row.targetId }));
        if (row.isActive && !want) { await tx.documentDistribution.update({ where: { id: row.id }, data: { isActive: false, removedById: userId ?? null, removedAt: now } }); removed++; }
        if (!row.isActive && want) { await tx.documentDistribution.update({ where: { id: row.id }, data: { isActive: true, removedById: null, removedAt: null } }); added++; }
        wanted.delete(key({ type: row.targetType, id: row.targetId }));
      }
      for (const t of wanted.values()) {
        await tx.documentDistribution.create({ data: { documentId, targetType: t.type, targetId: t.id, siteId, createdById: userId ?? null } });
        added++;
      }
    });
    if (added || removed) {
      await writeTrail({ entityType: 'Document', entityId: documentId, action: 'UPDATE', field: 'distribution_list', newValue: `${added} added, ${removed} removed` }, userId);
    }
    return getControl(documentId);
  });

/**
 * Assign read-and-understood for one version to everyone on the distribution
 * list, and the linked training course when the document requires training.
 * Repeatable: people who already hold the assignment are skipped.
 */
export const distributeVersion = async (documentId: string, versionId: string, actorId?: string) => {
  const recipients = await recipientsOf(documentId);
  if (!recipients.length) return { recipients: 0, reads_assigned: 0, training_assigned: 0, training_note: null as string | null };

  const created = await prisma.documentReadReceipt.createMany({
    data: recipients.map((userId) => ({ documentId, versionId, userId, assignedById: actorId ?? null })),
    skipDuplicates: true,
  });

  // Training goes through the LMS's own assignment function, which always targets the latest published course version.
  let trainingAssigned = 0;
  let trainingNote: string | null = null;
  const profile = await prisma.documentControlProfile.findUnique({ where: { documentId }, select: { trainingRequired: true } });
  if (profile?.trainingRequired) {
    if (!(await moduleActive('lms'))) {
      trainingNote = 'Training is required but the Training module is not available';
    } else {
      const courses = await prisma.lmsCourse.findMany({
        where: { documentId, type: 'DOC_ACK', status: 'PUBLISHED', isLatestVersion: true, isDeleted: false },
        select: { id: true },
      });
      if (!courses.length) trainingNote = 'Training is required but no published read-and-understood course is linked to this document';
      for (const c of courses) {
        const r = await assignCourse(c.id, { user_ids: recipients }, actorId);
        trainingAssigned += r.assigned;
      }
    }
  }
  await writeTrail(
    {
      entityType: 'Document', entityId: documentId, action: 'UPDATE', field: 'distribution',
      newValue: `Read and understood assigned to ${created.count} of ${recipients.length} on the distribution list; ${trainingAssigned} training assignments${trainingNote ? `. ${trainingNote}` : ''}`,
    },
    actorId,
  );
  return { recipients: recipients.length, reads_assigned: created.count, training_assigned: trainingAssigned, training_note: trainingNote };
};

/** Run the distribution for the version in force now (the button on the document). */
export const distributeCurrent = (documentId: string, userId?: string) =>
  guarded(async () => {
    const d = await loadDoc(documentId);
    if (!d.currentVersionId || statusOfVersion(d, d.currentVersionId) !== 'EFFECTIVE') {
      throw refuse('DISTRIBUTE_NOT_EFFECTIVE', 'Only an effective document can be distributed.');
    }
    const recipients = await recipientsOf(documentId);
    if (!recipients.length) throw refuse('DISTRIBUTE_NO_RECIPIENTS', 'The distribution list has no active users. Add a department, role, site or person first.');
    return distributeVersion(documentId, d.currentVersionId, userId);
  });

// ─────────────────────────── The control summary of a document ───────────────────────────

export const getControl = (documentId: string) =>
  guarded(async () => {
    const d = await loadDoc(documentId);
    const [profile, targets, scheduled, courses] = await Promise.all([
      prisma.documentControlProfile.findUnique({ where: { documentId } }),
      prisma.documentDistribution.findMany({ where: { documentId, isActive: true }, orderBy: { createdAt: 'asc' } }),
      prisma.documentEffectivity.findFirst({ where: { documentId, status: 'SCHEDULED' }, orderBy: { effectiveAt: 'asc' } }),
      prisma.lmsCourse.count({ where: { documentId, type: 'DOC_ACK', status: 'PUBLISHED', isLatestVersion: true, isDeleted: false } }),
    ]);
    const [type, names, roles, people, recipients] = await Promise.all([
      profile?.typeConfigId ? prisma.documentTypeConfig.findUnique({ where: { id: profile.typeConfigId }, select: { id: true, code: true, name: true } }) : null,
      targetNames(targets),
      profile?.approverRoleIds.length ? prisma.role.findMany({ where: { id: { in: profile.approverRoleIds } }, select: { id: true, name: true } }) : [],
      userNames([scheduled?.scheduledById]),
      recipientsOf(documentId),
    ]);
    return {
      document_id: documentId,
      document_type: type,
      review_period_days: profile?.reviewPeriodDays ?? null,
      training_required: profile?.trainingRequired ?? false,
      training_courses_linked: courses,
      approver_roles: roles,
      versions: d.versions.map((v) => {
        const s = statusOfVersion(d, v.id);
        return { id: v.id, version_label: v.versionLabel, status: s, status_label: VERSION_STATUS_WORDS[s] };
      }),
      scheduled: scheduled
        ? { id: scheduled.id, version_id: scheduled.versionId, version_label: scheduled.versionLabel, effective_at: scheduled.effectiveAt, scheduled_by: scheduled.scheduledById ? people.get(scheduled.scheduledById) ?? null : null, scheduled_at: scheduled.createdAt }
        : null,
      distribution: targets.map((t) => ({ id: t.id, type: t.targetType as TargetType, target_id: t.targetId, name: names.get(t.targetId) ?? 'No longer exists', added_at: t.createdAt })),
      recipient_count: recipients.length,
    };
  });

// ─────────────────────────── Scheduling ───────────────────────────

/** The effective date sent with an approval: null for "now", a Date when the version has to wait. */
export const futureEffectiveDate = (raw: string | Date | null | undefined, now: Date = new Date()): Date | null => {
  if (!raw) return null;
  const at = new Date(raw);
  if (Number.isNaN(at.getTime())) throw BadRequest('The effective date is not a valid date');
  if (!isFutureEffective(at, now)) throw BadRequest('The effective date must be in the future. Leave it empty to make the document effective now.');
  return at;
};

/** Fails with "not set up yet" before anything is signed, when scheduling is not available. */
export const assertSchedulingReady = () => guarded(() => prisma.documentEffectivity.count({ where: { status: 'SCHEDULED' }, take: 1 }));

/**
 * Hold an approved version until its effective date: the version is locked, the
 * document is "approved", and the version in force stays in force until then.
 */
export const scheduleEffectivity = (
  i: { documentId: string; versionId: string; versionLabel: string; effectiveAt: Date; reviewPeriodDays: number; fromStatus: string },
  userId?: string,
) =>
  guarded(async () => {
    await prisma.$transaction([
      prisma.documentEffectivity.updateMany({ where: { documentId: i.documentId, status: 'SCHEDULED' }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: userId ?? null, cancelReason: 'Replaced by a later approval' } }),
      prisma.documentEffectivity.create({
        data: { documentId: i.documentId, versionId: i.versionId, versionLabel: i.versionLabel, effectiveAt: i.effectiveAt, reviewPeriodDays: i.reviewPeriodDays, scheduledById: userId ?? null, siteId: await siteOf(userId) },
      }),
      prisma.documentVersion.update({ where: { id: i.versionId }, data: { isLocked: true } }),
      prisma.document.update({ where: { id: i.documentId }, data: { status: 'APPROVED' } }),
    ]);
    await writeTrail(
      { entityType: 'Document', entityId: i.documentId, action: 'TRANSITION', field: 'status', oldValue: i.fromStatus, newValue: 'APPROVED', reason: `Version ${i.versionLabel} becomes effective on ${i.effectiveAt.toISOString().slice(0, 10)}` },
      userId,
    );
  });

/** Take an approved version off the schedule: it goes back to draft and can be approved again. */
export const cancelScheduled = (documentId: string, reason: string, userId?: string) =>
  guarded(async () => {
    const e = await prisma.documentEffectivity.findFirst({ where: { documentId, status: 'SCHEDULED' } });
    if (!e) throw refuse('EFFECTIVITY_NOT_SCHEDULED', 'This document has no version waiting for an effective date.', 409);
    await prisma.$transaction([
      prisma.documentEffectivity.update({ where: { id: e.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: userId ?? null, cancelReason: reason } }),
      prisma.documentVersion.update({ where: { id: e.versionId }, data: { isLocked: false } }),
      prisma.document.update({ where: { id: documentId }, data: { status: 'DRAFT' } }),
    ]);
    await writeTrail({ entityType: 'Document', entityId: documentId, action: 'TRANSITION', field: 'status', oldValue: 'APPROVED', newValue: 'DRAFT', reason: `Scheduled effective date cancelled: ${reason}` }, userId);
    return getControl(documentId);
  });

// ─────────────────────────── When a version becomes effective ───────────────────────────

/** Mark the change-request item that opened this revision as done, and the request once all its documents are. */
const markRevisionEffective = async (versionId: string, at: Date) => {
  const items = await prisma.documentChangeRequestItem.findMany({ where: { revisionVersionId: versionId, implementedAt: null } });
  for (const item of items) {
    await prisma.documentChangeRequestItem.update({ where: { id: item.id }, data: { implementedAt: at } });
    const all = await prisma.documentChangeRequestItem.findMany({ where: { changeRequestId: item.changeRequestId }, select: { implementedAt: true } });
    if (isDcrImplemented(all)) {
      const done = await prisma.documentChangeRequest.updateMany({ where: { id: item.changeRequestId, status: 'APPROVED' }, data: { status: 'IMPLEMENTED', implementedAt: at } });
      if (done.count) await writeTrail({ entityType: 'DocumentChangeRequest', entityId: item.changeRequestId, action: 'TRANSITION', field: 'status', oldValue: 'APPROVED', newValue: 'IMPLEMENTED', reason: 'Every affected document is effective on its new version' }, undefined);
    }
  }
};

/**
 * Follow-up for every version that becomes effective, whether at once (issue,
 * approve) or on its scheduled date. Each step stands alone and none of them
 * can fail the step that made the version effective.
 */
export const afterEffective = async (i: { documentId: string; versionId: string; versionLabel: string; userId?: string }): Promise<void> => {
  await bestEffort('flagging superseded copies', () => flagCopiesForRetrieval(i.documentId, `Version ${i.versionLabel} is now effective: copies of earlier versions are superseded`, i.versionId, i.userId), null);
  await bestEffort('distributing the effective version', () => distributeVersion(i.documentId, i.versionId, i.userId), null);
  await bestEffort('closing the change request', () => markRevisionEffective(i.versionId, new Date()), undefined);
  await bestEffort('retraining on the new version', () => retrainOnDocument(i.documentId, i.versionLabel, i.userId), 0);
};

/** A retired document has no version in force: every copy out has to come back. */
export const afterRetired = (documentId: string, userId?: string): Promise<unknown> =>
  bestEffort('flagging copies of a retired document', async () => {
    await prisma.documentEffectivity.updateMany({ where: { documentId, status: 'SCHEDULED' }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: userId ?? null, cancelReason: 'Document retired' } });
    return flagCopiesForRetrieval(documentId, 'Document retired: no version is in force', null, userId);
  }, null);

// ─────────────────────────── Daily sweep ───────────────────────────

/**
 * Make every scheduled version whose date has come effective, oldest first.
 * The previous version stops being the one in force in the same transaction.
 * Runs on the worker's daily tick; before the migration is applied it reports
 * that and does nothing.
 */
export const applyDueEffectivity = async (now: Date = new Date()) => {
  let scheduled;
  try {
    scheduled = await prisma.documentEffectivity.findMany({ where: { status: 'SCHEDULED', effectiveAt: { lte: now } } });
  } catch (e) {
    if (isNotSetUp(e)) return { applied_count: 0, applied: [] as string[], skipped: [] as string[], note: 'not set up: migration not applied' };
    throw e;
  }
  const applied: string[] = [];
  const skipped: string[] = [];
  for (const e of dueEffectivities(scheduled, now)) {
    const doc = await prisma.document.findUnique({ where: { id: e.documentId }, select: { docNumber: true, title: true, type: true, status: true, isDeleted: true } });
    const version = await prisma.documentVersion.findUnique({ where: { id: e.versionId }, select: { isLocked: true } });
    // Only a document still waiting on this approval takes effect. Anything else (retired, deleted, reopened) is closed without effect.
    if (!doc || doc.isDeleted || doc.status !== 'APPROVED' || !version?.isLocked) {
      await prisma.documentEffectivity.update({ where: { id: e.id }, data: { status: 'CANCELLED', cancelledAt: now, cancelReason: 'Document was no longer approved and waiting on its effective date' } });
      skipped.push(doc?.docNumber ?? e.documentId);
      continue;
    }
    const reviewDue = reviewDueFrom(e.effectiveAt, e.reviewPeriodDays);
    await prisma.$transaction([
      prisma.document.update({ where: { id: e.documentId }, data: { status: 'EFFECTIVE', currentVersionId: e.versionId, effectiveDate: e.effectiveAt, reviewDueDate: reviewDue, reviewOverdueAt: null } }),
      prisma.documentEffectivity.update({ where: { id: e.id }, data: { status: 'DONE', executedAt: now } }),
    ]);
    await writeTrail(
      { entityType: 'Document', entityId: e.documentId, action: 'TRANSITION', field: 'status', oldValue: 'APPROVED', newValue: 'EFFECTIVE', reason: `Scheduled effective date reached: version ${e.versionLabel}` },
      undefined,
    );
    void emitEvent('document.effective', async () => ({
      document_id: e.documentId, doc_number: doc.docNumber, title: doc.title, type: doc.type, version: e.versionLabel, effective_date: e.effectiveAt, review_due_date: reviewDue,
    }));
    await afterEffective({ documentId: e.documentId, versionId: e.versionId, versionLabel: e.versionLabel, });
    applied.push(doc.docNumber);
  }
  return { applied_count: applied.length, applied, skipped };
};
