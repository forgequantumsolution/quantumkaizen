/**
 * DMS — document change requests (DCR).
 *
 * A request names the documents to change and why, optionally links the
 * change-control record that drives it, and is approved with an e-signature by
 * someone other than the requester. Approval opens a draft revision on every
 * affected document; the request is marked implemented by the system once each
 * of those revisions is effective.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { assertOtherPerson, commitSignature, nextNumber, refuse, verifySigner } from '../../lib/lims-kit';
import { writeTrail } from '../audit/compliance.service';
import { canMoveDcr, isDcrEditable, revisionBlocker, type DcrStatus } from './dms-control.rules';
import { guarded, siteOf, siteWhere, userNames } from './dms-control.shared';
import { reviseDocument } from './dms.service';
import type { CreateDcrInput, ListDcrQuery, SignInput, UpdateDcrInput } from './dms-control.schema';

const ENTITY = 'DocumentChangeRequest';
type DcrRow = Prisma.DocumentChangeRequestGetPayload<object>;
type ItemRow = Prisma.DocumentChangeRequestItemGetPayload<object>;

const ticketLabels = async (ids: Array<string | null>) => {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map<string, { id: string; number: string; title: string }>();
  const rows = await prisma.ticket.findMany({ where: { id: { in: unique } }, select: { id: true, uniqueId: true, title: true } });
  return new Map(rows.map((t) => [t.id, { id: t.id, number: t.uniqueId, title: t.title }]));
};

const serializeMany = async (rows: DcrRow[]) => {
  const items = rows.length ? await prisma.documentChangeRequestItem.findMany({ where: { changeRequestId: { in: rows.map((r) => r.id) } }, orderBy: { createdAt: 'asc' } }) : [];
  const docs = items.length
    ? await prisma.document.findMany({
        where: { id: { in: [...new Set(items.map((i) => i.documentId))] } },
        select: { id: true, docNumber: true, title: true, status: true, versions: { select: { id: true, versionLabel: true } } },
      })
    : [];
  const docById = new Map(docs.map((d) => [d.id, d]));
  const [names, tickets] = await Promise.all([
    userNames(rows.flatMap((r) => [r.requestedById, r.decidedById])),
    ticketLabels(rows.map((r) => r.ticketId)),
  ]);
  const item = (i: ItemRow) => {
    const d = docById.get(i.documentId);
    return {
      id: i.id,
      document_id: i.documentId,
      doc_number: d?.docNumber ?? null,
      title: d?.title ?? null,
      document_status: d?.status ?? null,
      change_description: i.changeDescription,
      revision_version_id: i.revisionVersionId,
      revision_version_label: d?.versions.find((v) => v.id === i.revisionVersionId)?.versionLabel ?? null,
      revision_opened_at: i.revisionOpenedAt,
      implemented_at: i.implementedAt,
    };
  };
  return rows.map((r) => ({
    id: r.id,
    dcr_number: r.dcrNumber,
    title: r.title,
    reason: r.reason,
    change_type: r.changeType,
    description: r.description,
    status: r.status as DcrStatus,
    ticket: r.ticketId ? tickets.get(r.ticketId) ?? { id: r.ticketId, number: 'Not found', title: '' } : null,
    requested_by_id: r.requestedById,
    requested_by: r.requestedById ? names.get(r.requestedById) ?? null : null,
    submitted_at: r.submittedAt,
    decided_by: r.decidedById ? names.get(r.decidedById) ?? null : null,
    decided_at: r.decidedAt,
    decision_reason: r.decisionReason,
    implemented_at: r.implementedAt,
    created_at: r.createdAt,
    updated_at: r.updatedAt,
    items: items.filter((i) => i.changeRequestId === r.id).map(item),
  }));
};

// ─────────────────────────── Queries ───────────────────────────

export const listDcrs = (q: ListDcrQuery, userId?: string) =>
  guarded(async () => {
    const and: Prisma.DocumentChangeRequestWhereInput[] = [await siteWhere(userId)];
    if (q.status) and.push({ status: q.status });
    if (q.open === 'true') and.push({ status: { in: ['DRAFT', 'SUBMITTED', 'REJECTED', 'APPROVED'] } });
    if (q.open === 'false') and.push({ status: { in: ['CANCELLED', 'IMPLEMENTED'] } });
    if (q.document_id) {
      const ids = await prisma.documentChangeRequestItem.findMany({ where: { documentId: q.document_id }, select: { changeRequestId: true } });
      and.push({ id: { in: ids.map((i) => i.changeRequestId) } });
    }
    if (q.search) and.push({ OR: [{ dcrNumber: { contains: q.search, mode: 'insensitive' } }, { title: { contains: q.search, mode: 'insensitive' } }] });
    const rows = await prisma.documentChangeRequest.findMany({ where: { AND: and }, orderBy: { createdAt: 'desc' }, take: 500 });
    return { items: await serializeMany(rows) };
  });

const dcrRow = async (id: string): Promise<DcrRow> => {
  const r = await prisma.documentChangeRequest.findUnique({ where: { id } });
  if (!r) throw NotFound('Change request not found');
  return r;
};

export const getDcr = (id: string) => guarded(async () => (await serializeMany([await dcrRow(id)]))[0]);

// ─────────────────────────── Create and edit ───────────────────────────

const assertDocumentsExist = async (ids: string[]) => {
  const unique = [...new Set(ids)];
  if (unique.length !== ids.length) throw refuse('DCR_DUPLICATE_DOCUMENT', 'A document is listed twice.');
  const found = await prisma.document.count({ where: { id: { in: unique }, isDeleted: false } });
  if (found !== unique.length) throw refuse('DCR_DOCUMENT_NOT_FOUND', 'One of the affected documents no longer exists.');
};

const assertTicketExists = async (ticketId?: string | null) => {
  if (!ticketId) return;
  const t = await prisma.ticket.findFirst({ where: { id: ticketId, isDeleted: false }, select: { id: true } });
  if (!t) throw refuse('DCR_TICKET_NOT_FOUND', 'The linked change-control record was not found.');
};

export const createDcr = (input: CreateDcrInput, userId?: string) =>
  guarded(async () => {
    await assertDocumentsExist(input.items.map((i) => i.document_id));
    await assertTicketExists(input.ticket_id);
    const siteId = await siteOf(userId);
    const dcrNumber = await nextNumber('DCR', {
      perYear: true,
      existing: async (startsWith) => (await prisma.documentChangeRequest.findMany({ where: { dcrNumber: { startsWith } }, select: { dcrNumber: true } })).map((r) => r.dcrNumber),
    });
    const created = await prisma.$transaction(async (tx) => {
      const r = await tx.documentChangeRequest.create({
        data: {
          dcrNumber, title: input.title, reason: input.reason, changeType: input.change_type, description: input.description ?? null,
          ticketId: input.ticket_id ?? null, requestedById: userId ?? null, siteId, createdById: userId ?? null, updatedById: userId ?? null,
        },
      });
      await tx.documentChangeRequestItem.createMany({
        data: input.items.map((i) => ({ changeRequestId: r.id, documentId: i.document_id, changeDescription: i.change_description ?? null, siteId, createdById: userId ?? null })),
      });
      return r;
    });
    await writeTrail({ entityType: ENTITY, entityId: created.id, action: 'CREATE', newValue: dcrNumber }, userId);
    for (const i of input.items) {
      await writeTrail({ entityType: 'Document', entityId: i.document_id, action: 'UPDATE', field: 'change_request', newValue: `${dcrNumber} raised: ${input.title}` }, userId);
    }
    return getDcr(created.id);
  });

export const updateDcr = (id: string, input: UpdateDcrInput, userId?: string) =>
  guarded(async () => {
    const r = await dcrRow(id);
    if (!isDcrEditable(r.status)) throw refuse('DCR_NOT_EDITABLE', 'Only a draft or rejected change request can be edited.', 409);
    if (input.items) await assertDocumentsExist(input.items.map((i) => i.document_id));
    if (input.ticket_id) await assertTicketExists(input.ticket_id);
    await prisma.$transaction(async (tx) => {
      await tx.documentChangeRequest.update({
        where: { id },
        data: {
          title: input.title ?? r.title, reason: input.reason ?? r.reason, changeType: input.change_type ?? r.changeType,
          description: input.description === undefined ? r.description : input.description,
          ticketId: input.ticket_id === undefined ? r.ticketId : input.ticket_id,
          updatedById: userId ?? null,
        },
      });
      if (input.items) {
        // Nothing has been opened on these documents yet (the request is not approved), so the list is simply replaced.
        await tx.documentChangeRequestItem.deleteMany({ where: { changeRequestId: id } });
        await tx.documentChangeRequestItem.createMany({
          data: input.items.map((i) => ({ changeRequestId: id, documentId: i.document_id, changeDescription: i.change_description ?? null, siteId: r.siteId, createdById: userId ?? null })),
        });
      }
    });
    return getDcr(id);
  });

// ─────────────────────────── Transitions ───────────────────────────

/** The one place a change request changes status: allowed move, still in the status it was read in, audit trail. */
const transition = async (r: DcrRow, to: DcrStatus, data: Prisma.DocumentChangeRequestUpdateManyMutationInput, reason: string | null, userId?: string) => {
  const from = r.status as DcrStatus;
  if (!canMoveDcr(from, to)) {
    throw refuse('DCR_MOVE_NOT_ALLOWED', `A change request that is ${from.toLowerCase()} cannot be moved to ${to.toLowerCase()}.`, 409);
  }
  const done = await prisma.documentChangeRequest.updateMany({ where: { id: r.id, status: from }, data: { ...data, status: to, updatedById: userId ?? null } });
  if (done.count !== 1) throw refuse('DCR_CHANGED', 'This change request was changed by someone else. Reload and try again.', 409);
  await writeTrail({ entityType: ENTITY, entityId: r.id, action: 'TRANSITION', field: 'status', oldValue: from, newValue: to, reason }, userId);
};

export const submitDcr = (id: string, userId?: string) =>
  guarded(async () => {
    const r = await dcrRow(id);
    await transition(r, 'SUBMITTED', { submittedAt: new Date(), decidedById: null, decidedAt: null, decisionReason: null }, null, userId);
    return getDcr(id);
  });

export const cancelDcr = (id: string, reason: string, userId?: string) =>
  guarded(async () => {
    const r = await dcrRow(id);
    await transition(r, 'CANCELLED', { decidedById: userId ?? null, decidedAt: new Date(), decisionReason: reason }, reason, userId);
    return getDcr(id);
  });

export const rejectDcr = (id: string, reason: string, userId?: string) =>
  guarded(async () => {
    const r = await dcrRow(id);
    await transition(r, 'REJECTED', { decidedById: userId ?? null, decidedAt: new Date(), decisionReason: reason }, reason, userId);
    return getDcr(id);
  });

/**
 * Approve with an e-signature and open the revision on every affected document.
 * Everything that could refuse the approval is checked before the signature is
 * verified, and the signature is verified before anything is changed.
 */
export const approveDcr = (id: string, input: SignInput, userId?: string) =>
  guarded(async () => {
    const r = await dcrRow(id);
    if (!canMoveDcr(r.status as DcrStatus, 'APPROVED')) throw refuse('DCR_MOVE_NOT_ALLOWED', 'Only a submitted change request can be approved.', 409);
    assertOtherPerson(userId, [r.requestedById], 'DCR_SELF_APPROVAL', 'A change request cannot be approved by the person who raised it.');

    const items = await prisma.documentChangeRequestItem.findMany({ where: { changeRequestId: id } });
    const docs = await prisma.document.findMany({
      where: { id: { in: items.map((i) => i.documentId) }, isDeleted: false },
      select: { id: true, docNumber: true, status: true, versions: { select: { isLocked: true } } },
    });
    const blocked = items
      .map((i) => {
        const d = docs.find((x) => x.id === i.documentId);
        if (!d) return 'A document that no longer exists';
        const why = revisionBlocker({ status: d.status, hasOpenDraft: d.versions.some((v) => !v.isLocked) });
        return why ? `${d.docNumber} ${why}` : null;
      })
      .filter((x): x is string => !!x);
    if (blocked.length) {
      throw refuse('DCR_DOCUMENTS_NOT_READY', `A revision cannot be opened on every affected document: ${blocked.join('; ')}. Remove them from the request or finish their revision first.`, 409);
    }

    const signer = await verifySigner(input, userId);
    await transition(r, 'APPROVED', { decidedById: userId ?? null, decidedAt: new Date(), decisionReason: input.reason }, input.reason, userId);
    const signatureId = await commitSignature({ entityType: ENTITY, entityId: id, meaning: `Change request ${r.dcrNumber} approved`, reason: input.reason }, signer);
    await prisma.documentChangeRequest.update({ where: { id }, data: { signatureId } });

    // Open the revisions. Each document is its own step; one that fails is reported, not hidden.
    const failed: string[] = [];
    for (const item of items) {
      const d = docs.find((x) => x.id === item.documentId)!;
      try {
        const revised = await reviseDocument(item.documentId, { change_summary: `${r.dcrNumber}: ${item.changeDescription ?? r.title}`.slice(0, 1000) }, userId);
        await prisma.documentChangeRequestItem.update({ where: { id: item.id }, data: { revisionVersionId: revised.working_version?.id ?? null, revisionOpenedAt: new Date() } });
        await writeTrail({ entityType: 'Document', entityId: item.documentId, action: 'UPDATE', field: 'change_request', newValue: `${r.dcrNumber} approved: revision ${revised.working_version?.version_label ?? ''} opened` }, userId);
      } catch (e) {
        failed.push(`${d.docNumber}: ${e instanceof Error ? e.message : 'could not be revised'}`);
      }
    }
    return { ...(await getDcr(id)), revision_failures: failed };
  });
