import { z } from 'zod';
import { DocumentTypeEnum } from './dms.schema';
import { COPY_STATUSES, DCR_CHANGE_TYPES, DCR_STATUSES } from './dms-control.rules';

const uuid = z.string().uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();

export const DocIdParamSchema = z.object({ id: uuid });

// ─────────────────────────── Document types ───────────────────────────

const typeFields = {
  name: text(120),
  description: optionalText(1000),
  category: DocumentTypeEnum,
  number_prefix: z.string().trim().min(1).max(12).regex(/^[A-Za-z0-9-]+$/, 'Use letters, digits and dashes only'),
  number_per_year: z.boolean(),
  number_pad: z.coerce.number().int().min(2).max(8),
  review_period_days: z.coerce.number().int().min(1).max(3650),
  approver_role_ids: z.array(uuid).max(20),
  training_required: z.boolean(),
  // Template: editor HTML or an uploaded file (base64 data URL, same limit as document files). null clears it.
  template_content_type: z.enum(['EDITOR', 'FILE']).nullable().optional(),
  template_content: z.string().max(2_000_000).optional().nullable(),
  template_file_name: z.string().max(300).optional().nullable(),
  template_file_mime: z.string().max(150).optional().nullable(),
  template_file_size: z.coerce.number().int().min(0).max(8 * 1024 * 1024).optional().nullable(),
  template_file_data: z.string().max(12_000_000).optional().nullable(),
};

export const DocumentTypeSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/, 'Use letters, digits, dashes and underscores only'),
  ...typeFields,
  number_per_year: typeFields.number_per_year.default(true),
  number_pad: typeFields.number_pad.default(4),
  review_period_days: typeFields.review_period_days.default(365),
  approver_role_ids: typeFields.approver_role_ids.default([]),
  training_required: typeFields.training_required.default(false),
});
export const DocumentTypeUpdateSchema = z.object(typeFields).partial().extend({ is_active: z.boolean().optional() });
export const ListTypesQuerySchema = z.object({ include_inactive: z.enum(['true', 'false']).optional() });

// ─────────────────────────── Controlled copies ───────────────────────────

export const RequestCopySchema = z.object({
  holder_user_id: uuid.optional().nullable(),
  // Named holder: a person, or a place such as "Granulation room 2 binder".
  holder_name: text(200),
  location: text(200),
  purpose: optionalText(500),
});
export const RejectCopySchema = z.object({ reason: text(500) });
export const IssueCopySchema = z.object({ return_by: z.coerce.date().optional().nullable() });
export const RetrieveCopySchema = z.object({ note: optionalText(500) });
export const DestroyCopySchema = z.object({
  method: text(200),
  witness: text(200),
  note: optionalText(500),
});
export const FlagCopySchema = z.object({ reason: text(500), return_by: z.coerce.date().optional().nullable() });
export const ListCopiesQuerySchema = z.object({
  document_id: uuid.optional(),
  status: z.enum(COPY_STATUSES).optional(),
  // outstanding = out with a holder; overdue = outstanding and past the return date; pending = waiting for approval or issue
  view: z.enum(['outstanding', 'overdue', 'pending', 'closed']).optional(),
  search: z.string().trim().max(100).optional(),
});

// ─────────────────────────── Print and download ───────────────────────────

export const PrintSchema = z.object({
  action: z.enum(['PRINT', 'DOWNLOAD']).default('PRINT'),
  version_id: uuid.optional(),
  copy_id: uuid.optional(),
});

// ─────────────────────────── Change requests ───────────────────────────

const dcrItem = z.object({ document_id: uuid, change_description: optionalText(1000) });
export const CreateDcrSchema = z.object({
  title: text(200),
  reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(2000),
  change_type: z.enum(DCR_CHANGE_TYPES),
  description: optionalText(4000),
  ticket_id: uuid.optional().nullable(),
  items: z.array(dcrItem).min(1, 'Choose at least one affected document').max(50),
});
export const UpdateDcrSchema = CreateDcrSchema.partial();
export const SignSchema = z.object({ credential: z.string().min(1), reason: z.string().trim().min(10).max(500) });
export const ReasonSchema = z.object({ reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(500) });
export const ListDcrQuerySchema = z.object({
  status: z.enum(DCR_STATUSES).optional(),
  open: z.enum(['true', 'false']).optional(),
  document_id: uuid.optional(),
  search: z.string().trim().max(100).optional(),
});

// ─────────────────────────── Distribution and effectivity ───────────────────────────

export const DistributionSchema = z.object({
  targets: z.array(z.object({ type: z.enum(['DEPARTMENT', 'ROLE', 'SITE', 'USER']), id: uuid })).max(200),
});
export const ControlProfileSchema = z.object({
  review_period_days: z.coerce.number().int().min(1).max(3650).optional(),
  training_required: z.boolean().optional(),
});

export type DocumentTypeInput = z.infer<typeof DocumentTypeSchema>;
export type DocumentTypeUpdateInput = z.infer<typeof DocumentTypeUpdateSchema>;
export type RequestCopyInput = z.infer<typeof RequestCopySchema>;
export type IssueCopyInput = z.infer<typeof IssueCopySchema>;
export type DestroyCopyInput = z.infer<typeof DestroyCopySchema>;
export type FlagCopyInput = z.infer<typeof FlagCopySchema>;
export type ListCopiesQuery = z.infer<typeof ListCopiesQuerySchema>;
export type PrintInput = z.infer<typeof PrintSchema>;
export type CreateDcrInput = z.infer<typeof CreateDcrSchema>;
export type UpdateDcrInput = z.infer<typeof UpdateDcrSchema>;
export type SignInput = z.infer<typeof SignSchema>;
export type ListDcrQuery = z.infer<typeof ListDcrQuerySchema>;
export type DistributionInput = z.infer<typeof DistributionSchema>;
export type ControlProfileInput = z.infer<typeof ControlProfileSchema>;
