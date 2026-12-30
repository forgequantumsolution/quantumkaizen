/**
 * DMS records library: every file kept anywhere in the system (evidence on
 * tickets, raw data, complaint and recall attachments) and every saved report,
 * in one searchable list. Files are read where they are stored, not copied, so
 * there is one original with one checksum.
 */
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { BadRequest, NotFound } from '../../lib/httpError';
import { actorName, refuse } from '../../lib/lims-kit';
import { recordAudit } from '../../lib/audit';
import { ticketReadScope } from '../../middleware/permissions';
import { canReadRecord, recordType, recordTypes, viewerOf, type Viewer } from '../../lib/record-registry';

const MAX_BYTES = 10 * 1024 * 1024;
const REPORT_TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'text/html': 'html' };
/** Files of these are read with the test result permission, as on their own pages. */
const LAB_FILES = ['Sample', 'SampleTest', 'OosInvestigation', 'Batch', 'StabilityStudy'];
/** File holders that are part of another record. */
const PART_OF: Record<string, string> = { SampleTest: 'Sample', LabColumnProfile: 'LabColumn' };
/** Site-limited holders and their tables. */
const SITE_TABLES = { Complaint: 'Complaint', Recall: 'Recall', Inspection: 'Inspection', SupplierCorrectiveAction: 'SupplierCorrectiveAction' } as const;

export const ListRecordsQuery = z.object({
  kind: z.enum(['REPORT', 'ATTACHMENT', 'RAW_DATA']).optional(),
  group: z.string().max(60).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(25),
});
export const SaveReportBody = z.object({
  entity_type: z.string().min(1).max(60),
  entity_id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  mime_type: z.enum(['application/pdf', 'text/html']),
  content_base64: z.string().min(1),
});

/** SQL that is true for the files this person may open. */
const visible = (v: Viewer, group?: string): Prisma.Sql => {
  const parts: Prisma.Sql[] = [];
  const types = recordTypes().filter((t) => !group || t.group === group);
  const open = types.filter((t) => t.type !== 'Ticket' && !(t.type in SITE_TABLES) && v.keys.has(t.permission)).map((t) => t.type);
  const names = [...open, ...Object.entries(PART_OF).filter(([, whole]) => open.includes(whole)).map(([part]) => part)];
  const plain = names.filter((n) => !LAB_FILES.includes(n));
  const lab = names.filter((n) => LAB_FILES.includes(n));
  if (plain.length) parts.push(Prisma.sql`f."entityType" IN (${Prisma.join(plain)})`);
  if (lab.length) {
    parts.push(v.keys.has('result.read')
      ? Prisma.sql`f."entityType" IN (${Prisma.join(lab)})`
      : Prisma.sql`(f."entityType" IN (${Prisma.join(lab)}) AND f."kind" = 'REPORT')`);
  }
  for (const [type, table] of Object.entries(SITE_TABLES)) {
    const t = types.find((x) => x.type === type);
    if (!t || !v.keys.has(t.permission)) continue;
    if (v.sites.all) { parts.push(Prisma.sql`f."entityType" = ${type}`); continue; }
    const site = v.sites.siteIds.length ? Prisma.sql`r."siteId" IN (${Prisma.join(v.sites.siteIds)})` : Prisma.sql`FALSE`;
    const shared = t.site?.nullIsShared ? Prisma.sql` OR r."siteId" IS NULL` : Prisma.empty;
    parts.push(Prisma.sql`(f."entityType" = ${type} AND EXISTS (SELECT 1 FROM ${Prisma.raw(`"${table}"`)} r WHERE r."id" = f."entityId" AND (${site}${shared})))`);
  }
  const { typeIds } = ticketReadScope(v.keys);
  if (types.some((t) => t.type === 'Ticket') && typeIds.length && (v.sites.all || v.sites.siteIds.length)) {
    const site = v.sites.all ? Prisma.empty : Prisma.sql` AND t."siteId" IN (${Prisma.join(v.sites.siteIds)})`;
    // The first flow decides a ticket's type, as everywhere else.
    parts.push(Prisma.sql`(f."entityType" = 'Ticket' AND EXISTS (
      SELECT 1 FROM "Ticket" t WHERE t."id" = f."entityId" AND NOT t."isDeleted"${site} AND (
        SELECT w."typeId" FROM "TicketFlow" fl JOIN "Workflow" w ON w."id" = fl."workflowId" WHERE fl."ticketId" = t."id" ORDER BY fl."createdAt" ASC LIMIT 1
      ) IN (${Prisma.join(typeIds)})))`);
  }
  return parts.length ? Prisma.sql`(${Prisma.join(parts, ' OR ')})` : Prisma.sql`FALSE`;
};

interface Row {
  id: string; store: 'FILE' | 'TICKET_DOC'; entityType: string; entityId: string; kind: string; fileName: string; mimeType: string | null;
  size: number | null; sha256: string | null; status: string; uploadedByName: string | null; uploadedAt: Date; total: bigint;
}

export const listRecords = async (q: z.infer<typeof ListRecordsQuery>, userId: string) => {
  const v = await viewerOf(userId);
  const where = [visible(v, q.group)];
  if (q.kind) where.push(Prisma.sql`f."kind" = ${q.kind}`);
  if (q.search) {
    const like = `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(Prisma.sql`(f."fileName" ILIKE ${like} OR f."uploadedByName" ILIKE ${like} OR EXISTS (SELECT 1 FROM "Ticket" tk WHERE f."entityType" = 'Ticket' AND tk."id" = f."entityId" AND tk."uniqueId" ILIKE ${like}))`);
  }
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    SELECT f.*, COUNT(*) OVER() AS total FROM (
      SELECT "id", 'FILE' AS store, "entityType", "entityId", "kind", "fileName", "mimeType", "size", "sha256", "status", "uploadedByName", "uploadedAt" FROM "LimsFile"
      UNION ALL
      SELECT x."id", 'TICKET_DOC', 'Ticket', x."ticketId", 'ATTACHMENT', x."fileName", x."mimeType", x."fileSizeBytes", NULL, 'ACTIVE', u."name", x."createdAt"
        FROM "TicketDoc" x LEFT JOIN "User" u ON u."id" = x."uploadedById" WHERE NOT x."isDeleted"
    ) f
    WHERE ${Prisma.join(where, ' AND ')}
    ORDER BY f."uploadedAt" DESC, f."id"
    LIMIT ${q.page_size} OFFSET ${(q.page - 1) * q.page_size}`);

  const holders = await holdersOf(rows);
  return {
    total: Number(rows[0]?.total ?? 0), page: q.page, page_size: q.page_size,
    groups: [...new Set(recordTypes().map((t) => t.group))],
    data: rows.map((r) => {
      const holder = holders.get(`${r.entityType}:${r.entityId}`);
      return {
        id: r.id, store: r.store, kind: r.kind, file_name: r.fileName, mime_type: r.mimeType, size: r.size, sha256: r.sha256, status: r.status,
        uploaded_by: r.uploadedByName, uploaded_at: r.uploadedAt, record: holder ?? null,
      };
    }),
  };
};

/** The record a file belongs to: a file on a test belongs to its sample. */
const wholeOf = async (type: string, id: string): Promise<[string, string] | null> => {
  if (type === 'SampleTest') { const t = await prisma.sampleTest.findUnique({ where: { id }, select: { sampleId: true } }); return t ? ['Sample', t.sampleId] : null; }
  if (type === 'LabColumnProfile') { const c = await prisma.labColumnProfile.findUnique({ where: { id }, select: { columnId: true } }); return c ? ['LabColumn', c.columnId] : null; }
  return [type, id];
};

const holdersOf = async (rows: { entityType: string; entityId: string }[]) => {
  const keys = [...new Set(rows.map((r) => `${r.entityType}:${r.entityId}`))];
  const found = await Promise.all(keys.map(async (key) => {
    const at = key.indexOf(':');
    const whole = await wholeOf(key.slice(0, at), key.slice(at + 1));
    const t = whole && recordType(whole[0]);
    const ref = t ? await t.find(whole[1]) : null;
    return [key, t && ref ? { type: t.type, type_label: t.label, group: t.group, number: ref.number, title: ref.title === ref.number ? null : ref.title, route: t.route ? t.route(whole[1]) : null } : null] as const;
  }));
  return new Map(found);
};

/** One stored file, when the person may open the record that holds it. */
export const openRecordFile = async (id: string, userId: string) => {
  const meta = await prisma.limsFile.findUnique({ where: { id }, select: { entityType: true, entityId: true, kind: true } });
  const v = await viewerOf(userId);
  const whole = meta && (await wholeOf(meta.entityType, meta.entityId));
  const t = whole && recordType(whole[0]);
  const labOnly = meta && LAB_FILES.includes(meta.entityType) && meta.kind !== 'REPORT' && !v.keys.has('result.read');
  if (!meta || !t || labOnly || !(await canReadRecord(t, whole[1], v))) throw NotFound('File not found');
  const f = await prisma.limsFile.findUniqueOrThrow({ where: { id } });
  await recordAudit({ entityType: meta.entityType, entityId: meta.entityId, action: 'DOWNLOAD', module: 'DMS', field: meta.kind === 'REPORT' ? 'report' : 'attachment', newValue: f.fileName }, { userId });
  return f;
};

/** Keep a copy of a report that was just produced, on the record it is about. */
export const saveReport = async (body: z.infer<typeof SaveReportBody>, userId: string) => {
  const t = recordType(body.entity_type);
  if (!t) throw BadRequest(`Reports cannot be kept for "${body.entity_type}".`);
  const ref = await t.find(body.entity_id);
  if (!ref || !(await canReadRecord(t, body.entity_id, await viewerOf(userId)))) throw NotFound(`${t.label} not found`);
  const content = Buffer.from(body.content_base64.replace(/^data:[^,]*,/, ''), 'base64');
  if (!content.length) throw refuse('FILE_EMPTY', 'The report is empty.');
  if (content.length > MAX_BYTES) throw refuse('FILE_TOO_LARGE', 'The report is larger than 10 MB.');
  const pdf = body.mime_type === 'application/pdf';
  if (pdf ? content.subarray(0, 5).toString('latin1') !== '%PDF-' : /<script|\son\w+\s*=|javascript:/i.test(content.toString('utf8'))) throw refuse('FILE_NOT_A_REPORT', 'This file is not a report.');
  const sha256 = createHash('sha256').update(content).digest('hex');
  const same = await prisma.limsFile.findFirst({ where: { entityType: t.type, entityId: body.entity_id, sha256, status: 'ACTIVE' }, select: { id: true, fileName: true } });
  if (same) return { id: same.id, file_name: same.fileName, already_saved: true };
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '');
  const fileName = `${body.name.replace(/[\\/:*?"<>|]+/g, '-')} ${stamp}Z.${REPORT_TYPES[body.mime_type]}`;
  const f = await prisma.limsFile.create({
    data: { entityType: t.type, entityId: body.entity_id, kind: 'REPORT', fileName, mimeType: body.mime_type, size: content.length, sha256, content, uploadedById: userId, uploadedByName: await actorName(userId) },
    select: { id: true, fileName: true },
  });
  await recordAudit({ entityType: t.type, entityId: body.entity_id, action: 'UPDATE', module: 'DMS', field: 'report', newValue: `${fileName} saved to DMS (sha256 ${sha256.slice(0, 12)}…)` }, { userId });
  return { id: f.id, file_name: f.fileName, already_saved: false };
};
