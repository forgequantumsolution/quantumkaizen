import { z } from 'zod';
import {
  AUTHORITY_CODES, CLASSIFICATIONS, COMMITMENT_KINDS, INSPECTION_TYPES, READINESS_AREAS, READINESS_STATUSES, REQUEST_STATUSES, STATUSES,
} from './inspection.rules';

const text = (max: number) => z.string().trim().max(max);
const opt = (max: number) => text(max).optional().nullable().transform((v) => (v ? v : null));
const date = z.coerce.date();
const optDate = z.coerce.date().optional().nullable();
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');
/** A short list of names typed by the user: trimmed, empty entries and repeats dropped. */
const names = (maxItems: number) =>
  z.array(text(200)).max(maxItems).optional().default([]).transform((xs) => [...new Set(xs.filter((x) => x.length > 0))]);
const reason = text(1000).min(10, 'Give a reason of at least 10 characters');

export const IdParam = z.object({ id: z.string().min(1) });
export const ChildParam = z.object({ id: z.string().min(1), childId: z.string().min(1) });
export const FileParam = z.object({ id: z.string().min(1), fileId: z.string().min(1) });

const details = {
  title: text(200).min(3, 'Give the inspection a title of at least 3 characters'),
  authority: z.enum(AUTHORITY_CODES),
  authority_name: opt(200),
  inspection_type: z.enum(INSPECTION_TYPES),
  announced: z.boolean().default(true),
  scope_sites: names(30),
  scope_products: names(100),
  scope_systems: names(100),
  scope_notes: opt(4000),
  planned_start: date,
  planned_end: optDate,
  actual_start: optDate,
  actual_end: optDate,
  lead_inspector: opt(200),
  inspectors: names(30),
  host_id: opt(64),
  coordinator_id: opt(64),
  scribe_id: opt(64),
  back_room_lead_id: opt(64),
  request_target_minutes: z.coerce.number().int().min(5, 'The target is at least 5 minutes').max(1440).default(30),
  response_days: z.coerce.number().int().min(1).max(365).optional().nullable(),
  response_working_days: z.boolean().optional().nullable(),
};
const datesInOrder = <T extends { planned_start: Date; planned_end?: Date | null; actual_start?: Date | null; actual_end?: Date | null }>(v: T) =>
  (!v.planned_end || v.planned_end.getTime() >= v.planned_start.getTime()) && (!v.actual_start || !v.actual_end || v.actual_end.getTime() >= v.actual_start.getTime());

export const CreateSchema = z.object({ ...details, site_id: opt(64) }).refine(datesInOrder, { message: 'An end date cannot be before its start date', path: ['planned_end'] });
export type CreateInput = z.infer<typeof CreateSchema>;

export const UpdateSchema = z.object(details).refine(datesInOrder, { message: 'An end date cannot be before its start date', path: ['planned_end'] });
export type UpdateInput = z.infer<typeof UpdateSchema>;

export const OutcomeSchema = z.object({
  outcome: opt(60),
  outcome_notes: opt(4000),
  authority_reference: opt(200),
});
export type OutcomeInput = z.infer<typeof OutcomeSchema>;

export const SubmissionSchema = z.object({
  response_submitted_at: date,
  response_reference: opt(200),
});
export type SubmissionInput = z.infer<typeof SubmissionSchema>;

export const SignSchema = z.object({ reason, credential: z.string().min(1, 'Enter your password').max(200) });
export type SignInput = z.infer<typeof SignSchema>;

export const TransitionSchema = z.object({
  to: z.enum(STATUSES),
  reason: opt(1000),
  credential: z.string().max(200).optional().nullable(),
});
export type TransitionInput = z.infer<typeof TransitionSchema>;

// ── Request log ──
export const RequestCreateSchema = z.object({
  asked_at: optDate,
  inspector_name: opt(200),
  description: text(4000).min(3, 'Say what was asked for'),
  assigned_to_id: opt(64),
  notes: opt(4000),
});
export type RequestCreateInput = z.infer<typeof RequestCreateSchema>;

/** Any part of a request may be sent; what is left out is kept. */
export const RequestUpdateSchema = z.object({
  asked_at: z.coerce.date().optional(),
  inspector_name: text(200).nullable().optional(),
  description: text(4000).min(3, 'Say what was asked for').optional(),
  assigned_to_id: text(64).nullable().optional(),
  notes: text(4000).nullable().optional(),
  status: z.enum(REQUEST_STATUSES).optional(),
  provided_at: z.coerce.date().optional(),
  provided_description: text(4000).nullable().optional(),
  document_id: text(64).nullable().optional(),
  document_number: text(100).nullable().optional(),
  reviewed_by_id: text(64).nullable().optional(),
  decline_reason: text(1000).nullable().optional(),
});
export type RequestUpdateInput = z.infer<typeof RequestUpdateSchema>;

// ── Observations ──
export const ObservationSchema = z.object({
  text: text(8000).min(10, 'Write the observation in at least 10 characters'),
  classification: z.enum(CLASSIFICATIONS),
  authority_reference: opt(100),
  area: opt(200),
  request_ids: z.array(z.string().min(1).max(64)).max(50).optional().default([]),
});
export type ObservationInput = z.infer<typeof ObservationSchema>;

export const ObservationResponseSchema = z.object({
  root_cause_summary: opt(8000),
  response_text: opt(12000),
});
export type ObservationResponseInput = z.infer<typeof ObservationResponseSchema>;

export const ReasonSchema = z.object({ reason });

// ── Commitments ──
export const CommitmentCreateSchema = z.object({
  kind: z.enum(COMMITMENT_KINDS),
  description: text(4000).min(10, 'Describe the commitment in at least 10 characters'),
  owner_id: z.string().min(1, 'Choose the owner').max(64),
  due_at: date,
  ticket_id: opt(64),
});
export type CommitmentCreateInput = z.infer<typeof CommitmentCreateSchema>;

export const CommitmentUpdateSchema = CommitmentCreateSchema.extend({ reason: opt(1000) });
export type CommitmentUpdateInput = z.infer<typeof CommitmentUpdateSchema>;

export const CommitmentCompleteSchema = z.object({
  completed_at: optDate,
  completion_note: text(4000).min(10, 'Say what was done, in at least 10 characters'),
});
export type CommitmentCompleteInput = z.infer<typeof CommitmentCompleteSchema>;

// ── Readiness ──
export const ReadinessCreateSchema = z.object({
  area: z.enum(READINESS_AREAS),
  item: text(500).min(3, 'Describe the item'),
  owner_id: opt(64),
});
export type ReadinessCreateInput = z.infer<typeof ReadinessCreateSchema>;

export const ReadinessUpdateSchema = z.object({
  area: z.enum(READINESS_AREAS).optional(),
  item: text(500).min(3, 'Describe the item').optional(),
  owner_id: text(64).nullable().optional(),
  status: z.enum(READINESS_STATUSES).optional(),
  evidence_note: text(4000).nullable().optional(),
});
export type ReadinessUpdateInput = z.infer<typeof ReadinessUpdateSchema>;

// ── Lists ──
export const ListQuery = z.object({
  /** A status, or OPEN (not closed or cancelled), UPCOMING (planned, not started) or RESPONSE_OVERDUE. */
  status: z.enum([...STATUSES, 'OPEN', 'UPCOMING', 'RESPONSE_OVERDUE']).optional(),
  authority: z.enum(AUTHORITY_CODES).optional(),
  inspection_type: z.enum(INSPECTION_TYPES).optional(),
  outcome: z.string().trim().max(60).optional(),
  q: z.string().trim().max(200).optional(),
  site_id: z.string().optional(),
  mine: flag.optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(25),
});
export type ListInput = z.infer<typeof ListQuery>;

export const CommitmentListQuery = z.object({
  /** OPEN (default), OVERDUE, DUE_SOON, COMPLETED, CANCELLED or ALL. */
  status: z.enum(['OPEN', 'OVERDUE', 'DUE_SOON', 'COMPLETED', 'CANCELLED', 'ALL']).default('OPEN'),
  kind: z.enum(COMMITMENT_KINDS).optional(),
  authority: z.enum(AUTHORITY_CODES).optional(),
  q: z.string().trim().max(200).optional(),
  site_id: z.string().optional(),
  mine: flag.optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(5000).default(25),
});
export type CommitmentListInput = z.infer<typeof CommitmentListQuery>;

export const DetailQuery = z.object({
  /** The browser's offset from UTC in minutes, so the daily request summary follows the site's day. */
  tz_offset: z.coerce.number().int().min(-840).max(840).default(0),
});
export type DetailInput = z.infer<typeof DetailQuery>;

export const AnalyticsQuery = z.object({
  months: z.coerce.number().int().min(1).max(36).default(12),
  site_id: z.string().optional(),
});
export type AnalyticsInput = z.infer<typeof AnalyticsQuery>;

export const LookupQuery = z.object({ q: z.string().trim().max(100).optional() });
