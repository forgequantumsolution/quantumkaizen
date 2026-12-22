/**
 * LIMS 3.0 — files kept with a lab record (raw data, chromatograms, reports).
 *
 * The content is hashed (SHA-256) on upload so a later copy can be proved
 * identical. A file is never deleted: it can be withdrawn with a reason and
 * stays listed. Files on a reviewed test are locked.
 */
import { createHash } from 'crypto';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { actorName, refuse, SIGN_REASON_MIN } from '../../lib/lims-kit';
import { writeTrail } from '../audit/compliance.service';

export const ENTITY_TYPES = ['SampleTest', 'Sample', 'OosInvestigation', 'Batch', 'StabilityStudy'] as const;
const MAX_BYTES = 10 * 1024 * 1024;

export const UploadSchema = z.object({
  entity_type: z.enum(ENTITY_TYPES),
  entity_id: z.string().min(1),
  kind: z.enum(['RAW_DATA', 'ATTACHMENT']).default('RAW_DATA'),
  file_name: z.string().min(1).max(200),
  mime_type: z.string().min(1).max(120),
  content_base64: z.string().min(1),
});
export const ListSchema = z.object({ entity_type: z.enum(ENTITY_TYPES), entity_id: z.string().min(1) });
export const WithdrawSchema = z.object({ reason: z.string().optional().nullable() });
export type UploadInput = z.infer<typeof UploadSchema>;

const META = {
  id: true, entityType: true, entityId: true, kind: true, fileName: true, mimeType: true, size: true, sha256: true, status: true,
  withdrawnReason: true, withdrawnAt: true, uploadedByName: true, uploadedAt: true,
} as const;
type Meta = { id: string; entityType: string; entityId: string; kind: string; fileName: string; mimeType: string; size: number; sha256: string; status: string; withdrawnReason: string | null; withdrawnAt: Date | null; uploadedByName: string | null; uploadedAt: Date };
const serialize = (f: Meta) => ({
  id: f.id, entity_type: f.entityType, entity_id: f.entityId, kind: f.kind, file_name: f.fileName, mime_type: f.mimeType, size: f.size,
  sha256: f.sha256, status: f.status, withdrawn_reason: f.withdrawnReason, withdrawn_at: f.withdrawnAt, uploaded_by: f.uploadedByName, uploaded_at: f.uploadedAt,
});

/** A reviewed test is a closed record: nothing may be added to or taken from it. */
const assertOpen = async (entityType: string, entityId: string) => {
  if (entityType !== 'SampleTest') return;
  const t = await prisma.sampleTest.findUnique({ where: { id: entityId }, select: { reviewStatus: true } });
  if (!t) throw NotFound('Sample test not found');
  if (t.reviewStatus === 'APPROVED') throw refuse('RECORD_LOCKED', 'This test is reviewed and approved; its files are locked.');
};

export const listFiles = async (entityType: string, entityId: string) => {
  const rows = await prisma.limsFile.findMany({ where: { entityType, entityId }, select: META, orderBy: { uploadedAt: 'asc' } });
  return { data: rows.map(serialize) };
};

export const uploadFile = async (input: UploadInput, userId?: string) => {
  await assertOpen(input.entity_type, input.entity_id);
  const b64 = input.content_base64.replace(/^data:[^;]+;base64,/, '');
  const content = Buffer.from(b64, 'base64');
  if (!content.length) throw refuse('FILE_EMPTY', 'The file is empty.');
  if (content.length > MAX_BYTES) throw refuse('FILE_TOO_LARGE', 'The file is larger than 10 MB.');
  const sha256 = createHash('sha256').update(content).digest('hex');
  const dup = await prisma.limsFile.findFirst({ where: { entityType: input.entity_type, entityId: input.entity_id, sha256, status: 'ACTIVE' }, select: { fileName: true } });
  if (dup) throw refuse('FILE_DUPLICATE', `The same file is already attached as "${dup.fileName}".`);
  const f = await prisma.limsFile.create({
    data: {
      entityType: input.entity_type, entityId: input.entity_id, kind: input.kind, fileName: input.file_name, mimeType: input.mime_type,
      size: content.length, sha256, content, uploadedById: userId ?? null, uploadedByName: await actorName(userId),
    },
    select: META,
  });
  await writeTrail({ entityType: input.entity_type, entityId: input.entity_id, action: 'UPDATE', field: input.kind === 'RAW_DATA' ? 'rawData' : 'attachment', newValue: `${input.file_name} (sha256 ${sha256.slice(0, 12)}…)` }, userId);
  return serialize(f);
};

export const downloadFile = async (id: string) => {
  const f = await prisma.limsFile.findUnique({ where: { id } });
  if (!f) throw NotFound('File not found');
  return f;
};

export const withdrawFile = async (id: string, reason: string | null | undefined, userId?: string) => {
  const f = await prisma.limsFile.findUnique({ where: { id }, select: META });
  if (!f) throw NotFound('File not found');
  if (f.status === 'WITHDRAWN') throw refuse('ALREADY_WITHDRAWN', 'This file is already withdrawn.');
  await assertOpen(f.entityType, f.entityId);
  const why = (reason ?? '').trim();
  if (why.length < SIGN_REASON_MIN) throw refuse('REASON_REQUIRED', `Give a reason of at least ${SIGN_REASON_MIN} characters.`);
  const u = await prisma.limsFile.update({ where: { id }, data: { status: 'WITHDRAWN', withdrawnReason: why, withdrawnById: userId ?? null, withdrawnAt: new Date() }, select: META });
  await writeTrail({ entityType: f.entityType, entityId: f.entityId, action: 'UPDATE', field: 'rawData', oldValue: f.fileName, newValue: 'withdrawn', reason: why }, userId);
  return serialize(u);
};

/** True when the record has at least one raw-data file that has not been withdrawn. */
export const hasRawData = async (entityType: string, entityId: string) =>
  (await prisma.limsFile.count({ where: { entityType, entityId, kind: 'RAW_DATA', status: 'ACTIVE' } })) > 0;
