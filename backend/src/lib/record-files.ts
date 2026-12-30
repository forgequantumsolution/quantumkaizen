/**
 * Files attached to a quality record (complaint, recall). Stored in the same
 * table as laboratory record files (`LimsFile`), keyed by entity type and id:
 * hashed on upload, never deleted, withdrawn with a reason.
 */
import { createHash } from 'crypto';
import { z } from 'zod';
import { prisma } from './prisma';
import { NotFound } from './httpError';
import { actorName, refuse, SIGN_REASON_MIN } from './lims-kit';
import { recordAudit } from './audit';

const MAX_BYTES = 10 * 1024 * 1024;

export const RecordFileUploadSchema = z.object({
  file_name: z.string().trim().min(1).max(200),
  mime_type: z.string().trim().min(1).max(120),
  content_base64: z.string().min(1),
});
export const RecordFileWithdrawSchema = z.object({ reason: z.string().trim().min(SIGN_REASON_MIN, `Give a reason of at least ${SIGN_REASON_MIN} characters.`).max(500) });
export type RecordFileUpload = z.infer<typeof RecordFileUploadSchema>;

const META = {
  id: true, fileName: true, mimeType: true, size: true, sha256: true, status: true,
  withdrawnReason: true, withdrawnAt: true, uploadedByName: true, uploadedAt: true,
} as const;
type Meta = { id: string; fileName: string; mimeType: string; size: number; sha256: string; status: string; withdrawnReason: string | null; withdrawnAt: Date | null; uploadedByName: string | null; uploadedAt: Date };
const serialize = (f: Meta) => ({
  id: f.id, file_name: f.fileName, mime_type: f.mimeType, size: f.size, sha256: f.sha256, status: f.status,
  withdrawn_reason: f.withdrawnReason, withdrawn_at: f.withdrawnAt, uploaded_by: f.uploadedByName, uploaded_at: f.uploadedAt,
});

export const listRecordFiles = async (entityType: string, entityId: string) => {
  const rows = await prisma.limsFile.findMany({ where: { entityType, entityId }, select: META, orderBy: { uploadedAt: 'asc' } });
  return { data: rows.map(serialize) };
};

export const uploadRecordFile = async (entityType: string, entityId: string, input: RecordFileUpload, userId?: string) => {
  const content = Buffer.from(input.content_base64.replace(/^data:[^;]+;base64,/, ''), 'base64');
  if (!content.length) throw refuse('FILE_EMPTY', 'The file is empty.');
  if (content.length > MAX_BYTES) throw refuse('FILE_TOO_LARGE', 'The file is larger than 10 MB.');
  const sha256 = createHash('sha256').update(content).digest('hex');
  const dup = await prisma.limsFile.findFirst({ where: { entityType, entityId, sha256, status: 'ACTIVE' }, select: { fileName: true } });
  if (dup) throw refuse('FILE_DUPLICATE', `The same file is already attached as "${dup.fileName}".`);
  const f = await prisma.limsFile.create({
    data: {
      entityType, entityId, kind: 'ATTACHMENT', fileName: input.file_name, mimeType: input.mime_type,
      size: content.length, sha256, content, uploadedById: userId ?? null, uploadedByName: await actorName(userId),
    },
    select: META,
  });
  await recordAudit({ entityType, entityId, action: 'UPDATE', module: 'QMS', field: 'attachment', newValue: `${input.file_name} (sha256 ${sha256.slice(0, 12)}…)` }, { userId });
  return serialize(f);
};

/** The file, only when it belongs to the given record. */
export const downloadRecordFile = async (entityType: string, entityId: string, fileId: string) => {
  const f = await prisma.limsFile.findFirst({ where: { id: fileId, entityType, entityId } });
  if (!f) throw NotFound('File not found');
  await recordAudit({ entityType, entityId, action: 'DOWNLOAD', module: 'QMS', field: 'attachment', newValue: f.fileName });
  return f;
};

export const withdrawRecordFile = async (entityType: string, entityId: string, fileId: string, reason: string, userId?: string) => {
  const f = await prisma.limsFile.findFirst({ where: { id: fileId, entityType, entityId }, select: META });
  if (!f) throw NotFound('File not found');
  if (f.status === 'WITHDRAWN') throw refuse('ALREADY_WITHDRAWN', 'This file is already withdrawn.');
  const u = await prisma.limsFile.update({ where: { id: fileId }, data: { status: 'WITHDRAWN', withdrawnReason: reason, withdrawnById: userId ?? null, withdrawnAt: new Date() }, select: META });
  await recordAudit({ entityType, entityId, action: 'UPDATE', module: 'QMS', field: 'attachment', oldValue: f.fileName, newValue: 'withdrawn', reason }, { userId });
  return serialize(u);
};

/**
 * The content type a stored file is sent with. A stored web page goes out as plain
 * bytes: it must never run from this address, and the client reads an HTML answer
 * as "the API is down".
 */
export const downloadType = (mime: string) => (/^text\/html/i.test(mime) ? 'application/octet-stream' : mime);
