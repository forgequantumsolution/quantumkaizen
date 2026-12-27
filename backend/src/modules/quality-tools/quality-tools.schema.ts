import { z } from 'zod';
import {
  ACTION_KINDS, ACTION_STATUSES, CAUSE_MARKS, CLASSES, CONCLUSIONS, DEVIATION_QUESTIONS, DISPOSITIONS, DUE_TYPES, FISHBONE_MAX_CATEGORIES,
  FOLLOW_UPS, IMPACT_ANSWERS, IMPACT_AREA_KEYS, ROOT_CAUSE_CATEGORIES,
} from './quality-tools.rules';

const text = (max: number) => z.string().trim().max(max);
const opt = (max: number) => text(max).optional().nullable().transform((v) => (v ? v : null));
const optDate = z.coerce.date().optional().nullable();
const optBool = z.boolean().optional().nullable();
const id = z.string().min(1).max(64);

export const TicketParam = z.object({ id });
export const RowParam = z.object({ id, rowId: id });
export const AreaParam = z.object({ id, area: z.enum(IMPACT_AREA_KEYS as [string, ...string[]]) });
export const LookupQuery = z.object({ q: z.string().trim().max(100).optional() });
export const OverviewQuery = z.object({ kind: z.enum(['deviation', 'capa', 'change']).optional() });
export type OverviewInput = z.infer<typeof OverviewQuery>;

/** A signed step: the user's password or signature PIN, and why. */
export const SignSchema = z.object({ credential: z.string().min(1).max(200), reason: text(1000).min(10, 'Give a reason of at least 10 characters') });
export type SignInput = z.infer<typeof SignSchema>;
export const ReasonSchema = z.object({ reason: text(1000).min(10, 'Give a reason of at least 10 characters') });

// ── Investigation ──
export const InvestigationSchema = z.object({
  root_cause_statement: opt(4000),
  root_cause_category: z.enum(ROOT_CAUSE_CATEGORIES).optional().nullable(),
  conclusion: opt(4000),
  fault_tree_notes: opt(8000),
  fishbone_categories: z.array(text(40).min(1)).min(2, 'A fishbone needs at least two branches').max(FISHBONE_MAX_CATEGORIES).optional(),
});
export type InvestigationInput = z.infer<typeof InvestigationSchema>;

export const WhySchema = z.object({
  why: text(1000).min(3, 'Write the question'),
  because: text(2000).min(3, 'Write the answer'),
  evidence: opt(2000),
});
export type WhyInput = z.infer<typeof WhySchema>;

export const CauseSchema = z.object({
  category: text(40).min(1),
  cause: text(500).min(3, 'Describe the cause'),
  mark: z.enum(CAUSE_MARKS).default('CONTRIBUTING'),
  evidence: opt(2000),
});
export type CauseInput = z.infer<typeof CauseSchema>;

// ── Deviation ──
const answerShape = Object.fromEntries(DEVIATION_QUESTIONS.map((q) => [q.key, optBool])) as Record<(typeof DEVIATION_QUESTIONS)[number]['key'], typeof optBool>;
export const ClassificationSchema = z.object({ answers: z.object(answerShape).strict() });
export type ClassificationInput = z.infer<typeof ClassificationSchema>;

export const OverrideSchema = z.object({ class: z.enum(CLASSES), reason: text(1000).min(10, 'Give a reason of at least 10 characters') });
export type OverrideInput = z.infer<typeof OverrideSchema>;

export const RecurrenceSchema = z.object({
  equipment: opt(200),
  product_name: opt(200),
  area: opt(200),
  recurrence: optBool,
  recurrence_justification: opt(2000),
});
export type RecurrenceInput = z.infer<typeof RecurrenceSchema>;

export const BatchSchema = z.object({
  batch_id: opt(64),
  batch_no: text(100).min(1, 'Give the batch number'),
  product_id: opt(64),
  product_name: opt(200),
  disposition: z.enum(DISPOSITIONS).default('PENDING'),
  rationale: opt(2000),
});
export type BatchInput = z.infer<typeof BatchSchema>;

// ── Actions ──
export const ActionSchema = z.object({
  kind: z.enum(ACTION_KINDS),
  description: text(2000).min(5, 'Describe the action'),
  owner_id: opt(64),
  due_date: optDate,
  evidence: opt(4000),
});
export type ActionInput = z.infer<typeof ActionSchema>;

export const ActionStatusSchema = z.object({
  status: z.enum(ACTION_STATUSES),
  evidence: opt(4000),
  reason: opt(1000),
  /** When the action was actually done; now when left out. */
  done_at: optDate,
});
export type ActionStatusInput = z.infer<typeof ActionStatusSchema>;

export const VerifySchema = z.object({ note: text(2000).min(5, 'Note what was checked') });

// ── Change control ──
export const AreaSchema = z.object({
  impacted: z.enum(IMPACT_ANSWERS).optional().nullable(),
  assessor_id: opt(64),
  assessment: opt(4000),
  detail: opt(500),
  documents: z.array(z.object({ id: opt(64), number: text(100).min(1), title: opt(300) })).max(50).optional(),
});
export type AreaInput = z.infer<typeof AreaSchema>;

export const ReviewSchema = z.object({
  effective: optBool,
  unintended_effects: optBool,
  unintended_details: opt(4000),
  summary: opt(4000),
});
export type ReviewInput = z.infer<typeof ReviewSchema>;

// ── CAPA effectiveness ──
export const EffectivenessSchema = z.object({
  measure: opt(2000),
  success_criteria: opt(2000),
  due_type: z.enum(DUE_TYPES).optional().nullable(),
  due_date: optDate,
  after_batches: z.number().int().min(1).max(1000).optional().nullable(),
  result: opt(4000),
});
export type EffectivenessInput = z.infer<typeof EffectivenessSchema>;

export const ConcludeSchema = SignSchema.extend({
  conclusion: z.enum(CONCLUSIONS),
  follow_up_type: z.enum(FOLLOW_UPS).optional().nullable(),
  follow_up_reference: opt(500),
});
export type ConcludeInput = z.infer<typeof ConcludeSchema>;
