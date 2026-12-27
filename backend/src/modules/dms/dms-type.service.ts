/**
 * DMS — document types: the master a new document takes its number, review
 * period, approvers, training requirement and template from.
 */
import type { DocumentType } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { highestNumber, refuse } from '../../lib/lims-kit';
import { writeTrail } from '../audit/compliance.service';
import { cleanPrefix, formatDocNumber, type NumberRule } from './dms-control.rules';
import { guarded, siteOf } from './dms-control.shared';
import type { DocumentTypeInput, DocumentTypeUpdateInput } from './dms-control.schema';

type TypeRow = NonNullable<Awaited<ReturnType<typeof prisma.documentTypeConfig.findUnique>>>;

const roleNames = async (ids: string[]) => {
  if (!ids.length) return new Map<string, string>();
  const rows = await prisma.role.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
};

const serialize = (t: TypeRow, roles: Map<string, string>, full: boolean) => ({
  id: t.id,
  code: t.code,
  name: t.name,
  description: t.description,
  category: t.category,
  number_prefix: t.numberPrefix,
  number_per_year: t.numberPerYear,
  number_pad: t.numberPad,
  number_example: formatDocNumber(t, 1, new Date().getFullYear()),
  review_period_days: t.reviewPeriodDays,
  approver_role_ids: t.approverRoleIds,
  approver_roles: t.approverRoleIds.map((id) => ({ id, name: roles.get(id) ?? 'Removed role' })),
  training_required: t.trainingRequired,
  has_template: !!(t.templateContent || t.templateFileData),
  template_content_type: t.templateContentType,
  template_file_name: t.templateFileName,
  template_file_mime: t.templateFileMime,
  template_file_size: t.templateFileSize,
  is_active: t.isActive,
  created_at: t.createdAt,
  updated_at: t.updatedAt,
  // The template itself only on the single read: it can be a large file.
  ...(full ? { template_content: t.templateContent, template_file_data: t.templateFileData } : {}),
});

export const listTypes = (opts: { includeInactive?: boolean } = {}) =>
  guarded(async () => {
    const rows = await prisma.documentTypeConfig.findMany({
      where: opts.includeInactive ? {} : { isActive: true },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    const roles = await roleNames(rows.flatMap((r) => r.approverRoleIds));
    return { items: rows.map((r) => serialize(r, roles, false)) };
  });

const typeRow = async (id: string): Promise<TypeRow> => {
  const t = await prisma.documentTypeConfig.findUnique({ where: { id } });
  if (!t) throw NotFound('Document type not found');
  return t;
};

export const getType = (id: string) =>
  guarded(async () => {
    const t = await typeRow(id);
    return serialize(t, await roleNames(t.approverRoleIds), true);
  });

// "DOC" is the series of documents created without a type; sharing it would hand out the same number twice.
const assertPrefix = (prefix: string) => {
  const p = cleanPrefix(prefix);
  if (!p) throw refuse('DOC_TYPE_PREFIX_INVALID', 'The numbering prefix needs at least one letter or digit.');
  if (p === 'DOC') throw refuse('DOC_TYPE_PREFIX_RESERVED', 'The prefix DOC is used by documents without a type. Choose another prefix.');
  return p;
};

const templateFields = (i: DocumentTypeUpdateInput) => {
  if (i.template_content_type === undefined) return {};
  if (i.template_content_type === null) {
    return { templateContentType: null, templateContent: null, templateFileName: null, templateFileMime: null, templateFileSize: null, templateFileData: null };
  }
  return i.template_content_type === 'FILE'
    ? { templateContentType: 'FILE', templateContent: null, templateFileName: i.template_file_name ?? null, templateFileMime: i.template_file_mime ?? null, templateFileSize: i.template_file_size ?? null, templateFileData: i.template_file_data ?? null }
    : { templateContentType: 'EDITOR', templateContent: i.template_content ?? '', templateFileName: null, templateFileMime: null, templateFileSize: null, templateFileData: null };
};

export const createType = (input: DocumentTypeInput, userId?: string) =>
  guarded(async () => {
    const code = input.code.trim().toUpperCase();
    if (await prisma.documentTypeConfig.findUnique({ where: { code }, select: { id: true } })) {
      throw refuse('DOC_TYPE_CODE_TAKEN', `A document type with the code ${code} already exists.`, 409);
    }
    const created = await prisma.documentTypeConfig.create({
      data: {
        code,
        name: input.name.trim(),
        description: input.description ?? null,
        category: input.category,
        numberPrefix: assertPrefix(input.number_prefix),
        numberPerYear: input.number_per_year,
        numberPad: input.number_pad,
        reviewPeriodDays: input.review_period_days,
        approverRoleIds: input.approver_role_ids,
        trainingRequired: input.training_required,
        ...templateFields(input),
        siteId: await siteOf(userId),
        createdById: userId ?? null,
        updatedById: userId ?? null,
      },
    });
    await writeTrail({ entityType: 'DocumentTypeConfig', entityId: created.id, action: 'CREATE', newValue: code }, userId);
    return getType(created.id);
  });

export const updateType = (id: string, input: DocumentTypeUpdateInput, userId?: string) =>
  guarded(async () => {
    const t = await typeRow(id);
    await prisma.documentTypeConfig.update({
      where: { id },
      data: {
        name: input.name?.trim() ?? t.name,
        description: input.description === undefined ? t.description : input.description,
        category: input.category ?? t.category,
        numberPrefix: input.number_prefix === undefined ? t.numberPrefix : assertPrefix(input.number_prefix),
        numberPerYear: input.number_per_year ?? t.numberPerYear,
        numberPad: input.number_pad ?? t.numberPad,
        reviewPeriodDays: input.review_period_days ?? t.reviewPeriodDays,
        approverRoleIds: input.approver_role_ids ?? t.approverRoleIds,
        trainingRequired: input.training_required ?? t.trainingRequired,
        isActive: input.is_active ?? t.isActive,
        ...templateFields(input),
        updatedById: userId ?? null,
      },
    });
    if (input.is_active !== undefined && input.is_active !== t.isActive) {
      await writeTrail({ entityType: 'DocumentTypeConfig', entityId: id, action: 'UPDATE', field: 'isActive', oldValue: String(t.isActive), newValue: String(input.is_active) }, userId);
    }
    return getType(id);
  });

// ─────────────────────────── Used when a document is created ───────────────────────────

/** The active type a new document is being created from. */
export const typeForNewDocument = (id: string) =>
  guarded(async () => {
    const t = await typeRow(id);
    if (!t.isActive) throw refuse('DOC_TYPE_INACTIVE', `The document type ${t.name} is no longer in use.`);
    return t;
  });

/**
 * Next number of a type's series. One counter row per series, incremented in a
 * single statement, so two people creating at once never get the same number.
 * A series that already has documents carries on from its highest number.
 */
export const nextNumberForType = async (rule: NumberRule, year: number = new Date().getFullYear()): Promise<string> => {
  const prefix = cleanPrefix(rule.numberPrefix);
  const key = rule.numberPerYear ? `DOCTYPE:${prefix}:${year}` : `DOCTYPE:${prefix}`;
  if (!(await prisma.limsCounter.findUnique({ where: { key }, select: { key: true } }))) {
    const startsWith = rule.numberPerYear ? `${prefix}-${year}-` : `${prefix}-`;
    const existing = await prisma.document.findMany({ where: { docNumber: { startsWith } }, select: { docNumber: true } });
    await prisma.limsCounter.createMany({ data: [{ key, value: highestNumber(existing.map((d) => d.docNumber)) }], skipDuplicates: true });
  }
  const row = await prisma.limsCounter.upsert({ where: { key }, create: { key, value: 1 }, update: { value: { increment: 1 } } });
  return formatDocNumber(rule, row.value, year);
};

/** Copy the type's control settings onto the new document. */
export const createProfileFromType = (documentId: string, t: TypeRow, userId?: string) =>
  guarded(() =>
    prisma.documentControlProfile.create({
      data: {
        documentId,
        typeConfigId: t.id,
        reviewPeriodDays: t.reviewPeriodDays,
        approverRoleIds: t.approverRoleIds,
        trainingRequired: t.trainingRequired,
        siteId: t.siteId,
        createdById: userId ?? null,
        updatedById: userId ?? null,
      },
    }),
  );

export const categoryOf = (t: TypeRow): DocumentType => t.category as DocumentType;

/** Content a new document starts from when the author supplied none. */
export const templateOf = (t: TypeRow) =>
  t.templateContentType === 'FILE' && t.templateFileData
    ? { content_type: 'FILE' as const, content: null, file_name: t.templateFileName, file_mime: t.templateFileMime, file_size: t.templateFileSize, file_data: t.templateFileData }
    : t.templateContentType === 'EDITOR' && t.templateContent
      ? { content_type: 'EDITOR' as const, content: t.templateContent, file_name: null, file_mime: null, file_size: null, file_data: null }
      : null;
