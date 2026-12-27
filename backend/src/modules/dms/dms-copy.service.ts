/**
 * DMS — controlled copies.
 *
 * A controlled copy is one numbered paper copy of the version in force, held by
 * a named person or place: requested → approved → issued → retrieved or
 * destroyed. When the version stops being in force every copy still out is
 * flagged for retrieval. Nothing is ever deleted: the register is the record.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { refuse } from '../../lib/lims-kit';
import { writeTrail } from '../audit/compliance.service';
import {
  canMoveCopy, isCopyOverdue, nextCopyNumber, reconcileCopies, retrievalDueDate,
  OUTSTANDING_COPY_STATUSES, type CopyStatus,
} from './dms-control.rules';
import { docLabels, guarded, loadDoc, siteOf, siteWhere, statusOfVersion, userNames } from './dms-control.shared';
import type { DestroyCopyInput, FlagCopyInput, IssueCopyInput, ListCopiesQuery, RequestCopyInput } from './dms-control.schema';

type CopyRow = Prisma.DocumentControlledCopyGetPayload<object>;

const serialize = (c: CopyRow, names: Map<string, string>, docs: Awaited<ReturnType<typeof docLabels>>, now: Date) => ({
  id: c.id,
  document_id: c.documentId,
  doc_number: docs.get(c.documentId)?.doc_number ?? null,
  doc_title: docs.get(c.documentId)?.title ?? null,
  version_id: c.versionId,
  version_label: c.versionLabel,
  copy_number: c.copyNumber,
  status: c.status as CopyStatus,
  overdue: isCopyOverdue(c, now),
  holder_user_id: c.holderUserId,
  holder_name: c.holderName,
  location: c.location,
  purpose: c.purpose,
  requested_by: c.requestedById ? names.get(c.requestedById) ?? null : null,
  requested_at: c.requestedAt,
  approved_by: c.approvedById ? names.get(c.approvedById) ?? null : null,
  approved_at: c.approvedAt,
  rejected_reason: c.rejectedReason,
  issued_by: c.issuedById ? names.get(c.issuedById) ?? null : null,
  issued_at: c.issuedAt,
  retrieval_due_at: c.retrievalDueAt,
  retrieval_flagged_at: c.retrievalFlaggedAt,
  retrieval_reason: c.retrievalReason,
  closed_by: c.closedById ? names.get(c.closedById) ?? null : null,
  closed_at: c.closedAt,
  destruction_method: c.destructionMethod,
  destruction_witness: c.destructionWitness,
  closure_note: c.closureNote,
});

const serializeMany = async (rows: CopyRow[]) => {
  const [names, docs] = await Promise.all([
    userNames(rows.flatMap((c) => [c.requestedById, c.approvedById, c.issuedById, c.closedById])),
    docLabels(rows.map((c) => c.documentId)),
  ]);
  const now = new Date();
  return rows.map((c) => serialize(c, names, docs, now));
};

// ─────────────────────────── Queries ───────────────────────────

export const listCopies = (q: ListCopiesQuery, userId?: string) =>
  guarded(async () => {
    const now = new Date();
    const and: Prisma.DocumentControlledCopyWhereInput[] = [await siteWhere(userId)];
    if (q.document_id) and.push({ documentId: q.document_id });
    if (q.status) and.push({ status: q.status });
    if (q.view === 'outstanding') and.push({ status: { in: OUTSTANDING_COPY_STATUSES } });
    if (q.view === 'overdue') and.push({ status: { in: OUTSTANDING_COPY_STATUSES }, retrievalDueAt: { lt: now } });
    if (q.view === 'pending') and.push({ status: { in: ['REQUESTED', 'APPROVED'] } });
    if (q.view === 'closed') and.push({ status: { in: ['RETRIEVED', 'DESTROYED', 'REJECTED', 'CANCELLED'] } });
    if (q.search) {
      const docs = await prisma.document.findMany({
        where: { OR: [{ docNumber: { contains: q.search, mode: 'insensitive' } }, { title: { contains: q.search, mode: 'insensitive' } }] },
        select: { id: true },
        take: 200,
      });
      and.push({
        OR: [
          { holderName: { contains: q.search, mode: 'insensitive' } },
          { location: { contains: q.search, mode: 'insensitive' } },
          { documentId: { in: docs.map((d) => d.id) } },
        ],
      });
    }
    const rows = await prisma.documentControlledCopy.findMany({ where: { AND: and }, orderBy: [{ requestedAt: 'desc' }], take: 500 });
    return { items: await serializeMany(rows) };
  });

/** Reconciliation: for each document with copies, how many were issued and where each one is now. */
export const reconciliation = (userId?: string) =>
  guarded(async () => {
    const rows = await prisma.documentControlledCopy.findMany({
      where: { AND: [await siteWhere(userId)] },
      select: { documentId: true, status: true, retrievalDueAt: true },
    });
    const byDoc = new Map<string, typeof rows>();
    for (const r of rows) byDoc.set(r.documentId, [...(byDoc.get(r.documentId) ?? []), r]);
    const docs = await docLabels([...byDoc.keys()]);
    const now = new Date();
    const items = [...byDoc.entries()]
      .map(([id, copies]) => ({ document_id: id, doc_number: docs.get(id)?.doc_number ?? null, title: docs.get(id)?.title ?? null, document_status: docs.get(id)?.status ?? null, ...reconcileCopies(copies, now) }))
      .sort((a, b) => b.overdue - a.overdue || b.retrieval_due - a.retrieval_due || b.outstanding - a.outstanding);
    return { items, totals: reconcileCopies(rows, now) };
  });

const copyRow = async (id: string): Promise<CopyRow> => {
  const c = await prisma.documentControlledCopy.findUnique({ where: { id } });
  if (!c) throw NotFound('Controlled copy not found');
  return c;
};

const one = async (id: string) => (await serializeMany([await copyRow(id)]))[0];

// ─────────────────────────── Request ───────────────────────────

export const requestCopy = (documentId: string, input: RequestCopyInput, userId?: string) =>
  guarded(async () => {
    const d = await loadDoc(documentId);
    const current = d.versions.find((v) => v.id === d.currentVersionId);
    if (!current || statusOfVersion(d, current.id) !== 'EFFECTIVE') {
      throw refuse('COPY_NO_EFFECTIVE_VERSION', 'Controlled copies can only be requested for a document that has an effective version.');
    }
    const created = await prisma.documentControlledCopy.create({
      data: {
        documentId,
        versionId: current.id,
        versionLabel: current.versionLabel,
        holderUserId: input.holder_user_id ?? null,
        holderName: input.holder_name,
        location: input.location,
        purpose: input.purpose ?? null,
        requestedById: userId ?? null,
        siteId: await siteOf(userId),
      },
    });
    await writeTrail({ entityType: 'Document', entityId: documentId, action: 'CREATE', field: 'controlled_copy', newValue: `Requested for ${input.holder_name}, ${input.location} (v${current.versionLabel})` }, userId);
    return one(created.id);
  });

// ─────────────────────────── Transitions ───────────────────────────

interface Move {
  to: CopyStatus;
  /** Fields set by this move. */
  data?: Prisma.DocumentControlledCopyUpdateInput;
  /** What the document's history says. */
  trail: (c: CopyRow) => string;
  reason?: string | null;
}

/**
 * The one place a copy changes status: checks the move is allowed, makes it
 * only if the copy is still in the status it was read in (so two people acting
 * at once cannot both succeed), and writes the document's audit trail.
 */
const transition = async (id: string, move: Move, userId?: string) => {
  const c = await copyRow(id);
  const from = c.status as CopyStatus;
  if (!canMoveCopy(from, move.to)) {
    throw refuse('COPY_MOVE_NOT_ALLOWED', `A copy that is ${from.toLowerCase().replace(/_/g, ' ')} cannot be moved to ${move.to.toLowerCase().replace(/_/g, ' ')}.`, 409);
  }
  const done = await prisma.documentControlledCopy.updateMany({ where: { id, status: from }, data: { ...(move.data as Prisma.DocumentControlledCopyUpdateManyMutationInput), status: move.to } });
  if (done.count !== 1) throw refuse('COPY_CHANGED', 'This copy was changed by someone else. Reload and try again.', 409);
  await writeTrail(
    { entityType: 'Document', entityId: c.documentId, action: 'TRANSITION', field: 'controlled_copy', oldValue: from, newValue: move.trail(c), reason: move.reason ?? null },
    userId,
  );
  return one(id);
};

const label = (c: CopyRow) => (c.copyNumber ? `Copy no. ${c.copyNumber}` : `Copy request for ${c.holderName}`);

export const approveCopy = (id: string, userId?: string) =>
  guarded(() => transition(id, { to: 'APPROVED', data: { approvedById: userId ?? null, approvedAt: new Date() }, trail: (c) => `${label(c)} approved` }, userId));

export const rejectCopy = (id: string, reason: string, userId?: string) =>
  guarded(() => transition(id, { to: 'REJECTED', data: { rejectedReason: reason, closedById: userId ?? null, closedAt: new Date() }, trail: (c) => `${label(c)} rejected`, reason }, userId));

export const cancelCopy = (id: string, userId?: string) =>
  guarded(() => transition(id, { to: 'CANCELLED', data: { closedById: userId ?? null, closedAt: new Date() }, trail: (c) => `${label(c)} cancelled` }, userId));

/**
 * Issue: the copy gets its number here, the next one in the document's series.
 * The (document, number) pair is unique in the database, so if two copies are
 * issued at the same moment one of them is retried with the following number.
 */
export const issueCopy = (id: string, input: IssueCopyInput, userId?: string) =>
  guarded(async () => {
    const c = await copyRow(id);
    const d = await loadDoc(c.documentId);
    if (c.versionId !== d.currentVersionId || statusOfVersion(d, c.versionId) !== 'EFFECTIVE') {
      throw refuse('COPY_VERSION_NOT_IN_FORCE', `Version ${c.versionLabel} is no longer the version in force. Cancel this request and raise a new one.`, 409);
    }
    if (input.return_by && input.return_by.getTime() <= Date.now()) throw refuse('COPY_RETURN_DATE_PAST', 'The return date must be in the future.');
    for (let attempt = 0; attempt < 5; attempt++) {
      const issued = await prisma.documentControlledCopy.findMany({ where: { documentId: c.documentId, copyNumber: { not: null } }, select: { copyNumber: true } });
      const number = nextCopyNumber(issued.map((x) => x.copyNumber));
      try {
        return await transition(
          id,
          { to: 'ISSUED', data: { copyNumber: number, issuedById: userId ?? null, issuedAt: new Date(), retrievalDueAt: input.return_by ?? null }, trail: () => `Copy no. ${number} issued to ${c.holderName}, ${c.location} (v${c.versionLabel})` },
          userId,
        );
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
        throw e;
      }
    }
    throw refuse('COPY_NUMBER_BUSY', 'A copy number could not be reserved. Try again.', 409);
  });

export const flagCopyForRetrieval = (id: string, input: FlagCopyInput, userId?: string) =>
  guarded(() => {
    const now = new Date();
    return transition(
      id,
      { to: 'RETRIEVAL_DUE', data: { retrievalFlaggedAt: now, retrievalDueAt: input.return_by ?? retrievalDueDate(now), retrievalReason: input.reason }, trail: (c) => `${label(c)} recalled from ${c.holderName}`, reason: input.reason },
      userId,
    );
  });

export const retrieveCopy = (id: string, note: string | null | undefined, userId?: string) =>
  guarded(() => transition(id, { to: 'RETRIEVED', data: { closedById: userId ?? null, closedAt: new Date(), closureNote: note ?? null }, trail: (c) => `${label(c)} retrieved from ${c.holderName}` }, userId));

export const destroyCopy = (id: string, input: DestroyCopyInput, userId?: string) =>
  guarded(() =>
    transition(
      id,
      { to: 'DESTROYED', data: { closedById: userId ?? null, closedAt: new Date(), destructionMethod: input.method, destructionWitness: input.witness, closureNote: input.note ?? null }, trail: (c) => `${label(c)} destroyed (${input.method}; witness ${input.witness})` },
      userId,
    ));

// ─────────────────────────── Called when a version stops being in force ───────────────────────────

/**
 * Flag every copy still out for retrieval. `exceptVersionId` is the version now
 * in force (its copies stay valid); leave it out when the document is retired.
 * Copies that were requested or approved but not yet issued are cancelled: they
 * would be copies of a version nobody may use.
 */
export const flagCopiesForRetrieval = async (documentId: string, why: string, exceptVersionId?: string | null, userId?: string) => {
  const now = new Date();
  const notCurrent = exceptVersionId ? { versionId: { not: exceptVersionId } } : {};
  const flagged = await prisma.documentControlledCopy.updateMany({
    where: { documentId, status: 'ISSUED', ...notCurrent },
    data: { status: 'RETRIEVAL_DUE', retrievalFlaggedAt: now, retrievalDueAt: retrievalDueDate(now), retrievalReason: why },
  });
  const cancelled = await prisma.documentControlledCopy.updateMany({
    where: { documentId, status: { in: ['REQUESTED', 'APPROVED'] }, ...notCurrent },
    data: { status: 'CANCELLED', closedAt: now, closureNote: why },
  });
  if (flagged.count || cancelled.count) {
    await writeTrail(
      { entityType: 'Document', entityId: documentId, action: 'UPDATE', field: 'controlled_copy', newValue: `${flagged.count} issued ${flagged.count === 1 ? 'copy' : 'copies'} flagged for retrieval, ${cancelled.count} open ${cancelled.count === 1 ? 'request' : 'requests'} cancelled`, reason: why },
      userId,
    );
  }
  return { flagged: flagged.count, cancelled: cancelled.count };
};
