import { z } from 'zod';
import {
  AGREEMENT_STATUSES, ASL_STATUSES, CERT_TYPES, MATERIAL_CATEGORIES, QUALIFICATION_DECISIONS, QUALIFICATION_TYPES, RISK_CLASSES,
  SCAR_SEVERITIES, SCAR_SOURCES, SCAR_STATUSES, STEP_STATUSES, SUPPLIER_TYPES,
} from './supplier-quality.rules';

const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).optional().nullable();
const optDate = z.coerce.date().optional().nullable();
const optId = z.string().trim().min(1).max(60).optional().nullable();
const optCount = z.number().int().min(0).max(1_000_000).optional().nullable();
const page = { page: z.coerce.number().int().min(1).default(1), page_size: z.coerce.number().int().min(1).max(500).default(50) };
/** "true"/"false" from a query string; z.coerce.boolean would read "false" as true. */
const queryBool = z.enum(['true', 'false']).transform((v) => v === 'true').optional();

export const IdParamSchema = z.object({ id: z.string().min(1) });
export const ChildParamSchema = z.object({ id: z.string().min(1), childId: z.string().min(1) });

/** Reason and credential of an electronic signature. */
export const SignatureSchema = z.object({ reason: z.string().trim().min(1).max(500), credential: z.string().min(1).max(200) });

// ── Suppliers ──
export const ListSuppliersQuerySchema = z.object({
  ...page,
  search: z.string().trim().optional(),
  supplier_type: z.enum(SUPPLIER_TYPES).optional(),
  risk_class: z.enum([...RISK_CLASSES, 'NONE']).optional(),
  status: z.enum([...ASL_STATUSES, 'NOT_LISTED']).optional(),
  attention: queryBool,
});

const ProfileFields = {
  supplier_type: z.enum(SUPPLIER_TYPES).optional(),
  risk_class: z.enum(RISK_CLASSES).optional().nullable(),
  risk_reasoning: optText(2000),
  regulatory_notes: optText(4000),
  website: optText(300),
  phone: optText(60),
  owner_id: optId,
  site_id: optId,
};

export const CreateSupplierSchema = z.object({
  name: text(200).min(1),
  contact_name: optText(150),
  email: z.string().trim().email().max(200).optional().nullable(),
  country: optText(100),
  ...ProfileFields,
});

export const UpdateProfileSchema = z.object({
  name: text(200).min(1).optional(),
  contact_name: optText(150),
  email: z.string().trim().email().max(200).optional().nullable(),
  country: optText(100),
  ...ProfileFields,
}).refine((v) => !v.risk_class || !!v.risk_reasoning?.trim(), { message: 'Give the reasoning for the risk class.', path: ['risk_reasoning'] });

export const SiteUpsertSchema = z.object({
  name: text(200).min(1),
  site_type: z.enum(['MANUFACTURING', 'WAREHOUSE', 'OFFICE', 'LABORATORY', 'OTHER']).default('MANUFACTURING'),
  address_line: optText(500), city: optText(120), state: optText(120), country: optText(100), postal_code: optText(30), licence_no: optText(120),
  is_active: z.boolean().optional(),
});

export const ContactUpsertSchema = z.object({
  name: text(150).min(1),
  role: optText(150),
  email: z.string().trim().email().max(200).optional().nullable(),
  phone: optText(60),
  is_primary: z.boolean().optional(),
  is_active: z.boolean().optional(),
});

export const MaterialUpsertSchema = z.object({
  material_code: text(60).min(1),
  material_name: text(200).min(1),
  category: z.enum(MATERIAL_CATEGORIES).default('OTHER'),
  product_id: optId,
  supplier_site_id: optId,
  specification: optText(300),
  is_active: z.boolean().optional(),
});

export const CertificateUpsertSchema = z.object({
  cert_type: z.enum(CERT_TYPES),
  title: optText(200),
  certificate_no: optText(120),
  issued_by: optText(200),
  issue_date: optDate,
  expiry_date: optDate,
  supplier_site_id: optId,
  document_ref: optText(300),
  notes: optText(2000),
  is_active: z.boolean().optional(),
  withdrawn_reason: optText(500),
}).refine((v) => !v.issue_date || !v.expiry_date || v.expiry_date > v.issue_date, { message: 'The expiry date must be after the issue date.', path: ['expiry_date'] })
  .refine((v) => v.is_active !== false || !!v.withdrawn_reason?.trim(), { message: 'Say why the certificate is withdrawn.', path: ['withdrawn_reason'] });

export const AgreementUpsertSchema = z.object({
  agreement_no: optText(60),
  title: text(200).min(1),
  version: text(30).min(1),
  status: z.enum(AGREEMENT_STATUSES).default('DRAFT'),
  effective_date: optDate,
  review_due_date: optDate,
  document_ref: optText(300),
  notes: optText(2000),
}).refine((v) => v.status !== 'EFFECTIVE' || !!v.effective_date, { message: 'An effective agreement needs its effective date.', path: ['effective_date'] });

// ── Approved supplier list ──
export const ListAslQuerySchema = z.object({
  ...page,
  search: z.string().trim().optional(),
  supplier_id: z.string().optional(),
  material: z.string().trim().optional(),
  site_id: z.string().optional(),
  status: z.enum(ASL_STATUSES).optional(),
  /** Only approved and conditional lines due for requalification within 90 days, or overdue. */
  requalification_due: queryBool,
});

export const CreateAslEntrySchema = z.object({ supplier_id: z.string().min(1), material_id: z.string().min(1), site_id: optId });

export const AslTransitionSchema = SignatureSchema.extend({
  to: z.enum(ASL_STATUSES),
  effective_date: optDate,
  conditions: optText(2000),
  next_requalification_at: optDate,
});

// ── Qualification ──
export const StartQualificationSchema = z.object({ type: z.enum(QUALIFICATION_TYPES).default('INITIAL'), scope: optText(1000), site_id: optId });

export const StepUpdateSchema = z.object({
  status: z.enum(STEP_STATUSES),
  result: z.enum(['PASS', 'FAIL']).optional().nullable(),
  owner_id: optId,
  due_date: optDate,
  evidence_note: optText(4000),
  audit_register_id: optId,
  trial_batches: z.array(z.object({ batch_no: text(80).min(1), result: z.enum(['PASS', 'FAIL', 'PENDING']), note: optText(500) })).max(20).optional().nullable(),
});

export const DecideQualificationSchema = SignatureSchema.extend({
  decision: z.enum(QUALIFICATION_DECISIONS),
  conditions: optText(2000),
  /** ASL lines to move with this decision (approved → approved, conditional → conditional). */
  entry_ids: z.array(z.string().min(1)).max(200).optional(),
});

export const CancelQualificationSchema = z.object({ reason: text(500).min(10) });

// ── Audits ──
export const LinkAuditSchema = z.object({ audit_register_id: z.string().trim().min(1).max(60), note: optText(500) });
export const AuditOptionsQuerySchema = z.object({ search: z.string().trim().optional() });

// ── SCAR ──
export const ListScarQuerySchema = z.object({
  ...page,
  search: z.string().trim().optional(),
  supplier_id: z.string().optional(),
  site_id: z.string().optional(),
  status: z.enum([...SCAR_STATUSES, 'ALL_OPEN', 'OVERDUE']).optional(),
  source: z.enum(SCAR_SOURCES).optional(),
});

export const CreateScarSchema = z.object({
  supplier_id: z.string().min(1),
  material_id: optId,
  site_id: optId,
  source: z.enum(SCAR_SOURCES),
  source_ref: optText(120),
  title: text(200).min(3),
  description: text(4000).min(10),
  severity: z.enum(SCAR_SEVERITIES).default('MAJOR'),
  owner_id: optId,
  due_date: z.coerce.date(),
  capa_ticket: optText(60),
});

export const UpdateScarSchema = z.object({
  title: text(200).min(3).optional(),
  description: text(4000).min(10).optional(),
  severity: z.enum(SCAR_SEVERITIES).optional(),
  source_ref: optText(120),
  owner_id: optId,
  due_date: z.coerce.date().optional(),
  root_cause: optText(4000),
  corrective_action: optText(4000),
  preventive_action: optText(4000),
  /** Ticket number or id of a CAPA ticket; empty clears the link. */
  capa_ticket: optText(60),
});

export const ScarTransitionSchema = z.object({
  to: z.enum(SCAR_STATUSES),
  root_cause: optText(4000),
  corrective_action: optText(4000),
  preventive_action: optText(4000),
  response_received_at: optDate,
  note: optText(2000),
  verification_note: optText(4000),
  reason: optText(500),
  credential: z.string().max(200).optional().nullable(),
});

// ── Scorecard ──
export const SuggestScorecardQuerySchema = z.object({ from: z.coerce.date(), to: z.coerce.date() }).refine((v) => v.to > v.from, { message: 'The period must end after it starts.', path: ['to'] });

export const SaveScorecardSchema = z.object({
  period_label: text(30).min(1),
  period_start: z.coerce.date(),
  period_end: z.coerce.date(),
  lots_received: optCount, lots_rejected: optCount, complaints: optCount, scars_open: optCount, scars_overdue: optCount,
  audit_findings_critical: optCount, audit_findings_major: optCount, audit_findings_minor: optCount,
  deliveries_total: optCount, deliveries_on_time: optCount,
  sources: z.record(z.string(), z.string()).optional().nullable(),
  notes: optText(2000),
}).refine((v) => v.period_end > v.period_start, { message: 'The period must end after it starts.', path: ['period_end'] })
  .refine((v) => v.lots_rejected == null || v.lots_received == null || v.lots_rejected <= v.lots_received, { message: 'Rejected lots cannot exceed lots received.', path: ['lots_rejected'] })
  .refine((v) => v.deliveries_on_time == null || v.deliveries_total == null || v.deliveries_on_time <= v.deliveries_total, { message: 'On-time deliveries cannot exceed deliveries.', path: ['deliveries_on_time'] });

// ── Settings and board ──
const years = z.number().min(0.5).max(20);
const weight = z.number().min(0).max(100);
export const UpdateConfigSchema = z.object({
  requal_years: z.object({ CRITICAL: years, MAJOR: years, MINOR: years }),
  score_weights: z.object({ quality: weight, delivery: weight, complaints: weight, scar: weight, audit: weight })
    .refine((w) => w.quality + w.delivery + w.complaints + w.scar + w.audit > 0, { message: 'At least one weight must be above zero.' }),
  cert_notice_days: z.array(z.number().int().min(1).max(365)).min(1).max(6),
}).and(SignatureSchema);

export const DashboardQuerySchema = z.object({ months: z.coerce.number().int().min(3).max(36).default(12), site_id: z.string().optional() });
export const RequalificationQuerySchema = z.object({ days: z.coerce.number().int().min(0).max(730).default(90), site_id: z.string().optional() });

export type ListSuppliersQuery = z.infer<typeof ListSuppliersQuerySchema>;
export type CreateSupplierInput = z.infer<typeof CreateSupplierSchema>;
export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;
export type SiteUpsertInput = z.infer<typeof SiteUpsertSchema>;
export type ContactUpsertInput = z.infer<typeof ContactUpsertSchema>;
export type MaterialUpsertInput = z.infer<typeof MaterialUpsertSchema>;
export type CertificateUpsertInput = z.infer<typeof CertificateUpsertSchema>;
export type AgreementUpsertInput = z.infer<typeof AgreementUpsertSchema>;
export type ListAslQuery = z.infer<typeof ListAslQuerySchema>;
export type CreateAslEntryInput = z.infer<typeof CreateAslEntrySchema>;
export type AslTransitionInput = z.infer<typeof AslTransitionSchema>;
export type StartQualificationInput = z.infer<typeof StartQualificationSchema>;
export type StepUpdateInput = z.infer<typeof StepUpdateSchema>;
export type DecideQualificationInput = z.infer<typeof DecideQualificationSchema>;
export type LinkAuditInput = z.infer<typeof LinkAuditSchema>;
export type ListScarQuery = z.infer<typeof ListScarQuerySchema>;
export type CreateScarInput = z.infer<typeof CreateScarSchema>;
export type UpdateScarInput = z.infer<typeof UpdateScarSchema>;
export type ScarTransitionInput = z.infer<typeof ScarTransitionSchema>;
export type SaveScorecardInput = z.infer<typeof SaveScorecardSchema>;
export type UpdateConfigInput = z.infer<typeof UpdateConfigSchema>;
export type DashboardQuery = z.infer<typeof DashboardQuerySchema>;
export type RequalificationQuery = z.infer<typeof RequalificationQuerySchema>;
