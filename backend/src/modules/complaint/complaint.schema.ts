import { z } from 'zod';
import {
  BATCH_RECORD_REVIEWS, CATEGORIES, CHANNELS, JUSTIFIED, LINK_RELATIONS, RETAINED_RESULTS, SEVERITIES, SOURCES, STATUSES,
} from './complaint.rules';

const text = (max: number) => z.string().trim().max(max);
const opt = (max: number) => text(max).optional().nullable().transform((v) => (v ? v : null));
const date = z.coerce.date();
const optDate = z.coerce.date().optional().nullable();
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

export const IdParam = z.object({ id: z.string().min(1) });
export const LinkParam = z.object({ id: z.string().min(1), linkId: z.string().min(1) });
export const FileParam = z.object({ id: z.string().min(1), fileId: z.string().min(1) });

const intake = {
  received_at: date,
  source: z.enum(SOURCES),
  channel: z.enum(CHANNELS).optional().nullable(),
  reporter_name: opt(200),
  reporter_organisation: opt(200),
  reporter_email: z.union([z.literal(''), z.string().trim().email('Enter a valid email address').max(200)]).optional().nullable().transform((v) => (v ? v : null)),
  reporter_phone: opt(60),
  country: opt(100),
  product_id: opt(64),
  product_name: opt(200),
  strength: opt(100),
  pack_size: opt(100),
  batch_id: opt(64),
  batch_no: opt(100),
  expiry_date: optDate,
  description: text(8000).min(10, 'Describe the complaint in at least 10 characters'),
  sample_available: z.boolean().default(false),
  sample_received_at: optDate,
  site_id: opt(64),
};

export const CreateSchema = z
  .object({
    ...intake,
    // An initial classification may be given at intake; it is confirmed later.
    severity: z.enum(SEVERITIES).optional().nullable(),
    category: z.enum(CATEGORIES).optional().nullable(),
    defect_type: opt(200),
  })
  .refine((v) => !!v.product_id || !!v.product_name, { message: 'Choose a product or type its name', path: ['product_name'] })
  .refine((v) => v.received_at.getTime() <= Date.now() + 86_400_000, { message: 'The received date cannot be in the future', path: ['received_at'] });
export type CreateInput = z.infer<typeof CreateSchema>;

export const UpdateIntakeSchema = z
  .object({ ...intake })
  .omit({ site_id: true })
  .refine((v) => !!v.product_id || !!v.product_name, { message: 'Choose a product or type its name', path: ['product_name'] });
export type UpdateIntakeInput = z.infer<typeof UpdateIntakeSchema>;

export const ClassifySchema = z.object({
  severity: z.enum(SEVERITIES),
  category: z.enum(CATEGORIES),
  defect_type: opt(200),
});
export type ClassifyInput = z.infer<typeof ClassifySchema>;

export const AssignSchema = z.object({ owner_id: z.string().min(1) });

export const AcknowledgeSchema = z.object({
  acknowledged_at: date,
  method: opt(100),
  notes: opt(2000),
});
export type AcknowledgeInput = z.infer<typeof AcknowledgeSchema>;

export const InvestigationSchema = z.object({
  batch_record_review: z.enum(BATCH_RECORD_REVIEWS).optional().nullable(),
  batch_record_notes: opt(4000),
  retained_sample_id: opt(64),
  retained_sample_result: z.enum(RETAINED_RESULTS).optional().nullable(),
  retained_sample_notes: opt(4000),
  lab_reference: opt(200),
  root_cause: opt(8000),
  root_cause_category: opt(100),
  justified: z.enum(JUSTIFIED).optional().nullable(),
  investigation_summary: opt(8000),
  other_batches_affected: z.boolean().optional().nullable(),
  other_markets_affected: z.boolean().optional().nullable(),
  impact_assessment: opt(8000),
});
export type InvestigationInput = z.infer<typeof InvestigationSchema>;

export const ReportabilitySchema = z
  .object({
    reportable: z.boolean(),
    report_authority: opt(200),
    report_deadline: optDate,
    report_submitted_at: optDate,
    report_reference: opt(200),
    reportability_notes: opt(4000),
  })
  .refine((v) => !v.reportable || !!v.report_authority, { message: 'Name the authority the complaint is reportable to', path: ['report_authority'] })
  .refine((v) => !v.reportable || !!v.report_deadline, { message: 'Give the reporting deadline', path: ['report_deadline'] });
export type ReportabilityInput = z.infer<typeof ReportabilitySchema>;

export const ResponseSchema = z.object({
  responded_at: date,
  response_summary: text(8000).min(10, 'Summarise the response in at least 10 characters'),
});
export type ResponseInput = z.infer<typeof ResponseSchema>;

export const TransitionSchema = z.object({
  to: z.enum(STATUSES),
  reason: opt(1000),
  credential: z.string().max(200).optional().nullable(),
  closure_summary: opt(8000),
});
export type TransitionInput = z.infer<typeof TransitionSchema>;

export const LinkSchema = z.object({
  entity_type: z.enum(['TICKET', 'RECALL']),
  entity_id: z.string().min(1),
  relation: z.enum(LINK_RELATIONS),
});
export type LinkInput = z.infer<typeof LinkSchema>;

export const ListQuery = z.object({
  /** A status, or OPEN (not closed or cancelled) or OVERDUE. */
  status: z.enum([...STATUSES, 'OPEN', 'OVERDUE']).optional(),
  severity: z.enum(SEVERITIES).optional(),
  category: z.enum(CATEGORIES).optional(),
  source: z.enum(SOURCES).optional(),
  q: z.string().trim().max(200).optional(),
  site_id: z.string().optional(),
  product_id: z.string().optional(),
  batch_no: z.string().trim().max(100).optional(),
  owner_id: z.string().optional(),
  repeat: flag.optional(),
  reportable: flag.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(25),
});
export type ListInput = z.infer<typeof ListQuery>;

export const AnalyticsQuery = z.object({
  months: z.coerce.number().int().min(1).max(36).default(12),
  site_id: z.string().optional(),
});
export type AnalyticsInput = z.infer<typeof AnalyticsQuery>;

export const LookupQuery = z.object({
  q: z.string().trim().max(100).optional(),
  product_id: z.string().optional(),
  batch_id: z.string().optional(),
});
