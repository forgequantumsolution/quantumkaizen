import { z } from 'zod';
import { OBSERVATION_KINDS, REQUAL_RULES, REQUIREMENT_TARGETS, STATUSES, TASK_STATUSES } from './ojt.rules';

const text = (max: number) => z.string().trim().max(max);
const opt = (max: number) => text(max).optional().nullable().transform((v) => (v ? v : null));
const optDate = z.coerce.date().optional().nullable();
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');
const ids = (max = 50) => z.array(z.string().min(1).max(64)).max(max).default([]).transform((v) => [...new Set(v)]);
const count = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

export const IdParam = z.object({ id: z.string().min(1) });
export const ObservationParam = z.object({ id: z.string().min(1), obsId: z.string().min(1) });

// ── Tasks ──

const step = z.object({
  text: text(500).min(3, 'Describe each step in at least 3 characters'),
  critical: z.boolean().default(false),
});

const taskBody = {
  title: text(200).min(3, 'Give the task a title of at least 3 characters'),
  description: opt(4000),
  department_id: opt(64),
  area: opt(120),
  gxp_critical: z.boolean().default(false),
  prerequisite_course_ids: ids(),
  prerequisite_document_ids: ids(),
  required_observations: count(1, 50).default(3),
  required_demonstrations: count(0, 20).default(1),
  trainer_role_ids: ids(),
  trainer_user_ids: ids(200),
  validity_months: count(0, 120).default(24),
  requal_rule: z.enum(REQUAL_RULES).default('FULL'),
  requal_observations: count(0, 50).default(1),
  requal_demonstrations: count(0, 20).default(1),
  change_summary: opt(1000),
  steps: z.array(step).min(1, 'Add at least one step to the checklist').max(100),
};

const reducedWithinFull = (v: { requal_rule: string; requal_observations: number; requal_demonstrations: number; required_observations: number; required_demonstrations: number }) =>
  v.requal_rule !== 'REDUCED' || (v.requal_observations <= v.required_observations && v.requal_demonstrations <= v.required_demonstrations && v.requal_observations + v.requal_demonstrations > 0);
const REDUCED_MSG = { message: 'The reduced programme must ask for at least one performance and no more than the full programme', path: ['requal_observations'] };

export const CreateTaskSchema = z
  .object({ code: z.union([z.literal(''), text(40).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'Use letters, digits, dot, dash or underscore')]).optional().nullable().transform((v) => (v ? v.toUpperCase() : null)), ...taskBody })
  .refine(reducedWithinFull, REDUCED_MSG);
export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;

export const UpdateTaskSchema = z.object(taskBody).refine(reducedWithinFull, REDUCED_MSG);
export type UpdateTaskInput = z.infer<typeof UpdateTaskSchema>;

export const SignedSchema = z.object({ reason: text(1000), credential: z.string().min(1).max(200) });
export type SignedInput = z.infer<typeof SignedSchema>;
export const ReasonSchema = z.object({ reason: text(1000).min(10, 'Give a reason of at least 10 characters') });

export const TaskListQuery = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  department_id: z.string().max(64).optional(),
  q: z.string().trim().max(100).optional(),
  /** Every version, not only the latest of each task. */
  all_versions: flag.optional(),
});
export type TaskListInput = z.infer<typeof TaskListQuery>;

// ── Requirements ──

export const CreateRequirementSchema = z.object({
  task_code: text(40).min(1),
  target_type: z.enum(REQUIREMENT_TARGETS),
  target_id: z.string().min(1).max(64),
  due_within_days: count(1, 730).optional().nullable(),
});
export type CreateRequirementInput = z.infer<typeof CreateRequirementSchema>;
export const UpdateRequirementSchema = z.object({ is_active: z.boolean().optional(), due_within_days: count(1, 730).optional().nullable() });
export type UpdateRequirementInput = z.infer<typeof UpdateRequirementSchema>;

// ── Qualification records ──

export const AssignSchema = z.object({
  task_id: z.string().min(1).max(64),
  user_ids: z.array(z.string().min(1).max(64)).min(1, 'Choose at least one person').max(200),
  due_date: optDate,
  supervisor_id: opt(64),
});
export type AssignInput = z.infer<typeof AssignSchema>;

export const ListQuery = z.object({
  status: z.enum(STATUSES).optional(),
  task_code: z.string().max(40).optional(),
  user_id: z.string().max(64).optional(),
  department_id: z.string().max(64).optional(),
  site_id: z.string().max(64).optional(),
  expiring_days: z.coerce.number().int().min(1).max(365).optional(),
  overdue: flag.optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(25),
});
export type ListInput = z.infer<typeof ListQuery>;

export const TransitionSchema = z.object({
  to: z.enum(STATUSES),
  reason: opt(1000),
  credential: z.string().max(200).optional().nullable(),
  /** With "Grant qualification": the assessor's assessment of the trainee. */
  assessment_comments: opt(4000),
  /** With "Return to training": extra supervised observations to ask for. */
  extra_observations: count(0, 20).optional(),
});
export type TransitionInput = z.infer<typeof TransitionSchema>;

export const ObservationSchema = z.object({
  kind: z.enum(OBSERVATION_KINDS),
  performed_at: z.coerce.date().refine((d) => d.getTime() <= Date.now() + 86_400_000, 'The date of the performance cannot be in the future'),
  context: text(500).min(3, 'Say what was performed: batch, equipment or other reference'),
  comments: opt(4000),
  steps: z.array(z.object({ step_id: z.string().min(1).max(64), ok: z.boolean(), note: opt(500) })).min(1).max(100),
  reason: text(1000),
  credential: z.string().min(1).max(200),
});
export type ObservationInput = z.infer<typeof ObservationSchema>;

export const AcknowledgeSchema = z.object({ comment: opt(2000), reason: text(1000), credential: z.string().min(1).max(200) });
export type AcknowledgeInput = z.infer<typeof AcknowledgeSchema>;

export const RequalifySchema = z.object({ due_date: optDate, supervisor_id: opt(64) });
export type RequalifyInput = z.infer<typeof RequalifySchema>;

export const MatrixQuery = z.object({
  department_id: z.string().max(64).optional(),
  site_id: z.string().max(64).optional(),
  /** Only people with at least one requirement or record. */
  only_involved: flag.optional(),
});
export type MatrixInput = z.infer<typeof MatrixQuery>;

export const BoardQuery = z.object({ site_id: z.string().max(64).optional(), months: z.coerce.number().int().min(3).max(24).default(12) });
export type BoardInput = z.infer<typeof BoardQuery>;

export const LookupQuery = z.object({ q: z.string().trim().max(100).optional() });
