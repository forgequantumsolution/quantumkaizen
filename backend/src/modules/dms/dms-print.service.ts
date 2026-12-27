/**
 * DMS — print and download control.
 *
 * Every copy of a document that leaves the system goes through here: it is
 * stamped with what it is (controlled copy no. N, uncontrolled, draft,
 * superseded, obsolete), and the print is recorded before the file is handed
 * over. What can be stamped depends on how the version is stored:
 *
 *   PDF file        stamped on every page (the stored pages, not a re-rendering)
 *   PNG / JPEG      placed on one stamped PDF page
 *   editor content  returned with the stamp for the browser to print: the
 *                   server does not convert HTML to PDF
 *   anything else   (Word, Excel, …) cannot be stamped. Printing is refused; a
 *                   download hands over the original file and records it as
 *                   "not stamped".
 */
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { actorName, refuse } from '../../lib/lims-kit';
import { recordAudit } from '../../lib/audit';
import {
  buildStamp, canPrintAsControlled, printFormatFor, stampDate, VERSION_STATUS_WORDS,
  type PrintFormat, type Stamp,
} from './dms-control.rules';
import { guarded, loadDoc, siteOf, statusOfVersion } from './dms-control.shared';
import { stampImage, stampPdf } from './dms-stamp';
import type { PrintInput } from './dms-control.schema';

/** Split a "data:<mime>;base64,<data>" URL into its bytes and mime type. */
const fromDataUrl = (dataUrl: string): { bytes: Uint8Array; mime: string } => {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m) throw refuse('PRINT_FILE_UNREADABLE', 'The stored file cannot be read.', 422);
  return { bytes: m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf8'), mime: m[1] || 'application/octet-stream' };
};

const safeFileName = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120);

export type PrintResult =
  | { kind: 'file'; bytes: Uint8Array; mime: string; fileName: string; stamped: boolean }
  | {
      kind: 'html';
      body: {
        format: 'HTML'; stamped: true; log_id: string; stamp: Stamp; html: string;
        document: { doc_number: string; title: string; version_label: string; status: string; effective_date: string | null };
      };
    };

export const printDocument = (documentId: string, input: PrintInput, userId?: string): Promise<PrintResult> =>
  guarded(async () => {
    const d = await loadDoc(documentId);
    const versionId = input.version_id ?? d.currentVersionId ?? d.versions[0]?.id;
    const light = d.versions.find((v) => v.id === versionId);
    if (!light) throw NotFound('This document has no version to print');
    const status = statusOfVersion(d, light.id);
    const format: PrintFormat = printFormatFor(light);

    // A controlled copy is printed against its own register entry.
    let copy: { id: string; number: number; holder: string; location: string } | null = null;
    if (input.copy_id) {
      const c = await prisma.documentControlledCopy.findUnique({ where: { id: input.copy_id } });
      if (!c || c.documentId !== documentId) throw NotFound('Controlled copy not found');
      if (c.status !== 'ISSUED' || !c.copyNumber) {
        throw refuse('PRINT_COPY_NOT_ISSUED', 'Only a copy that is issued and not recalled can be printed as a controlled copy.', 409);
      }
      if (c.versionId !== light.id || !canPrintAsControlled(status)) {
        throw refuse('PRINT_COPY_VERSION', `Copy no. ${c.copyNumber} is a copy of version ${c.versionLabel}, which is not the version in force.`, 409);
      }
      copy = { id: c.id, number: c.copyNumber, holder: c.holderName, location: c.location };
    }

    if (format === 'ORIGINAL' && (input.action === 'PRINT' || copy)) {
      throw refuse(
        'PRINT_FORMAT_NOT_STAMPABLE',
        `${light.fileName ?? 'This file'} is not a PDF, so it cannot be stamped or printed as a controlled document. Upload a PDF of this version, or download the original file (recorded as not stamped).`,
        422,
      );
    }

    // The document stores the effective date of the version in force only.
    const scheduled = status === 'APPROVED'
      ? await prisma.documentEffectivity.findFirst({ where: { documentId, versionId: light.id, status: 'SCHEDULED' }, select: { effectiveAt: true } })
      : null;
    const effectiveDate = light.id === d.currentVersionId ? d.effectiveDate : scheduled?.effectiveAt ?? null;
    const printedAt = new Date();
    const printedBy = (await actorName(userId)) ?? 'unknown user';
    const stamp = buildStamp({
      docNumber: d.docNumber, title: d.title, versionLabel: light.versionLabel, status,
      effectiveDate,
      copy, printedBy, printedAt,
    });

    const full = await prisma.documentVersion.findUnique({ where: { id: light.id }, select: { content: true, fileData: true } });
    const baseName = safeFileName(`${d.docNumber}_v${light.versionLabel}${copy ? `_copy-${copy.number}` : ''}`);

    // Build what is handed over first: if it cannot be stamped nothing is logged and nothing leaves.
    let result: PrintResult | null = null;
    let html = '';
    if (format === 'HTML') {
      html = full?.content ?? '';
      if (!html.replace(/<[^>]*>/g, '').trim()) throw refuse('PRINT_NO_CONTENT', 'This version has no content to print.', 422);
    } else {
      if (!full?.fileData) throw refuse('PRINT_NO_CONTENT', 'This version has no file to print.', 422);
      const file = fromDataUrl(full.fileData);
      if (format === 'PDF') {
        result = { kind: 'file', bytes: await stampPdf(file.bytes, stamp, { title: `${d.docNumber} ${d.title}` }), mime: 'application/pdf', fileName: `${baseName}.pdf`, stamped: true };
      } else if (format === 'IMAGE') {
        const isPng = (light.fileMime ?? file.mime).toLowerCase() === 'image/png' || (light.fileName ?? '').toLowerCase().endsWith('.png');
        result = { kind: 'file', bytes: await stampImage(file.bytes, isPng ? 'png' : 'jpg', stamp, { title: `${d.docNumber} ${d.title}` }), mime: 'application/pdf', fileName: `${baseName}.pdf`, stamped: true };
      } else {
        result = { kind: 'file', bytes: file.bytes, mime: light.fileMime ?? file.mime, fileName: safeFileName(light.fileName ?? baseName), stamped: false };
      }
    }
    const stamped = format !== 'ORIGINAL';
    const stampText = stamped ? `${stamp.diagonal} | ${stamp.footer}` : `Original file handed out without a stamp: ${light.fileName ?? 'file'} cannot be stamped`;

    // Record first, hand over second.
    const log = await prisma.$transaction(async (tx) => {
      const row = await tx.documentPrintLog.create({
        data: {
          documentId, versionId: light.id, versionLabel: light.versionLabel, action: input.action, format, stamped,
          versionStatus: status, copyId: copy?.id ?? null, copyNumber: copy?.number ?? null, stampText,
          userId: userId ?? null, userName: printedBy, siteId: await siteOf(userId), createdAt: printedAt,
        },
      });
      await recordAudit(
        { entityType: 'Document', entityId: documentId, entityLabel: d.docNumber, action: input.action, module: 'DMS', field: 'version', newValue: `v${light.versionLabel} - ${stampText}` },
        { tx, userId },
      );
      return row;
    });

    if (result) return result;
    return {
      kind: 'html',
      body: {
        format: 'HTML', stamped: true, log_id: log.id, stamp, html,
        document: {
          doc_number: d.docNumber, title: d.title, version_label: light.versionLabel, status: VERSION_STATUS_WORDS[status],
          effective_date: effectiveDate ? stampDate(effectiveDate) : null,
        },
      },
    };
  });

export const listPrintLog = (documentId: string) =>
  guarded(async () => {
    await loadDoc(documentId);
    const rows = await prisma.documentPrintLog.findMany({ where: { documentId }, orderBy: { createdAt: 'desc' }, take: 500 });
    return {
      items: rows.map((r) => ({
        id: r.id, action: r.action, format: r.format, stamped: r.stamped, version_id: r.versionId, version_label: r.versionLabel,
        version_status: r.versionStatus, copy_id: r.copyId, copy_number: r.copyNumber, stamp_text: r.stampText,
        user_name: r.userName, created_at: r.createdAt,
      })),
    };
  });
