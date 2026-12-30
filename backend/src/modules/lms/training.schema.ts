import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max);
const opt = (max: number) => text(max).optional().nullable().transform((v) => (v ? v : null));
const optDate = z.coerce.date().optional().nullable().transform((v) => v ?? null);
const optId = z.string().min(1).max(64).optional().nullable().transform((v) => v ?? null);
const ids = (max = 500) => z.array(z.string().min(1).max(64)).max(max).default([]).transform((v) => [...new Set(v)]);
const lines = z.array(text(1000).min(1)).max(60).default([]);
const reason = text(1000).min(10, 'Give a reason of at least 10 characters');
const month = z.coerce.number().int().min(1).max(12);

export const IdParam = z.object({ id: z.string().min(1) });
export const ItemParam = z.object({ id: z.string().min(1), itemId: z.string().min(1) });
export const Signed = z.object({ credential: z.string().min(1, 'Enter your password or signature PIN'), reason });
export const Reason = z.object({ reason });
const page = { page: z.coerce.number().int().min(1).default(1), page_size: z.coerce.number().int().min(1).max(100).default(25) };

// ── Assignment register ──
export const RegisterQuery = z.object({
  q: text(200).optional(), status: z.enum(['ASSIGNED', 'IN_PROGRESS', 'OVERDUE', 'COMPLETED', 'FAILED', 'WAIVED']).optional(),
  course: text(60).optional(), department_id: text(64).optional(), user_id: text(64).optional(), due_days: z.coerce.number().int().min(1).max(365).optional(), ...page,
});
export const Extend = z.object({ due_date: z.coerce.date(), reason });
export const Retrain = z.object({ due_date: optDate, reason });
export const BulkIds = z.object({ ids: ids(200).refine((v) => v.length > 0, 'Choose at least one assignment') });
export const BulkExtend = Extend.and(BulkIds);

// ── Classroom ──
export const TrainerBody = z.object({
  user_id: optId, name: opt(200), organisation: opt(200), qualification: opt(500), experience_years: z.coerce.number().int().min(0).max(60).optional().nullable().transform((v) => v ?? null),
  subjects: z.array(text(120).min(1)).max(30).default([]), course_codes: ids(200), valid_until: optDate, remarks: opt(1000),
}).refine((d) => d.user_id || d.name, { message: 'Choose an employee, or give the name of the external trainer', path: ['name'] });
export const SessionQuery = z.object({ when: z.enum(['upcoming', 'past', 'all']).default('upcoming'), q: text(200).optional(), course_id: text(64).optional() });
const sessionFields = {
  title: text(300).min(3, 'Give the session a title of at least 3 characters'), trainer_id: optId, mode: z.enum(['CLASSROOM', 'VIRTUAL']).default('CLASSROOM'), location: opt(300),
  meeting_url: z.string().trim().max(1000).regex(/^https?:\/\//i, 'Start the link with https://').optional().nullable().or(z.literal('')).transform((v) => v || null),
  starts_at: z.coerce.date(), ends_at: optDate, capacity: z.coerce.number().int().min(1).max(1000).optional().nullable().transform((v) => v ?? null),
  passing_score: z.coerce.number().int().min(1).max(100).optional().nullable().transform((v) => v ?? null), agenda: opt(4000),
};
const endsAfter = (d: { starts_at: Date; ends_at: Date | null }) => !d.ends_at || d.ends_at > d.starts_at;
const ends = { message: 'The end must be after the start', path: ['ends_at'] };
export const SessionCreate = z.object({ course_id: z.string().min(1), user_ids: ids(), plan_item_id: optId, ...sessionFields }).refine(endsAfter, ends);
export const SessionUpdate = z.object(sessionFields).refine(endsAfter, ends);
export const AddPeople = z.object({ user_ids: ids().refine((v) => v.length > 0, 'Choose at least one person') });
export const Attendance = z.object({
  marks: z.array(z.object({ user_id: z.string().min(1), status: z.enum(['REGISTERED', 'ATTENDED', 'ABSENT', 'EXCUSED']), score: z.coerce.number().min(0).max(100).optional().nullable().transform((v) => v ?? null), remarks: opt(500) })).min(1).max(1000),
});
export const Feedback = z.object({ rating: z.coerce.number().int().min(1).max(5), comment: opt(2000) });
export const ExternalRecord = z.object({
  user_id: z.string().min(1), title: text(300).min(3), provider: opt(200), completed_at: z.coerce.date().refine((d) => d.getTime() <= Date.now(), 'The date cannot be in the future'),
  expires_at: optDate, hours: z.coerce.number().min(0).max(10000).optional().nullable().transform((v) => v ?? null), score: z.coerce.number().min(0).max(100).optional().nullable().transform((v) => v ?? null), remarks: opt(2000),
});
export const Decision = Signed.extend({ approve: z.boolean() });

// ── People ──
export const PeopleQuery = z.object({ q: text(200).optional(), department_id: text(64).optional(), scope: z.enum(['team', 'all']).default('team'), ...page });
export const JobBody = z.object({
  title: text(200).min(3, 'Give the job a title of at least 3 characters'), department_id: optId, reports_to: opt(200), purpose: opt(2000), responsibilities: lines.refine((v) => v.length > 0, 'Add at least one responsibility'),
  qualification: opt(500), experience: opt(500), course_ids: ids(100), curriculum_ids: ids(50), due_within_days: z.coerce.number().int().min(1).max(365).default(30),
});
export const TemplateBody = z.object({
  name: text(200).min(3), department_id: optId, is_active: z.boolean().default(true),
  items: z.array(z.object({ title: text(300).min(3), area: opt(120), course_id: optId })).min(1, 'Add at least one item').max(60),
});
export const InductionStart = z.object({ user_id: z.string().min(1), template_id: z.string().min(1), due_date: optDate });
export const ItemDone = z.object({ remarks: opt(1000) });

// ── Question bank ──
export const BankQuery = z.object({ q: text(200).optional(), topic: text(120).optional(), status: z.enum(['DRAFT', 'APPROVED', 'RETIRED']).optional(), difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).optional() });
export const BankBody = z.object({
  topic: text(120).min(2, 'Give a topic'), difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).default('MEDIUM'), type: z.enum(['SINGLE', 'MULTI', 'TRUE_FALSE', 'SHORT_TEXT', 'LONG_TEXT']),
  prompt: text(4000).min(5, 'Write the question'), points: z.coerce.number().int().min(1).max(100).default(1), explanation: opt(2000),
  options: z.array(z.object({ text: text(1000).min(1, 'An option is empty'), is_correct: z.boolean().default(false) })).max(10).default([]),
});
export const BankImport = z.object({ assessment_id: z.string().min(1), question_ids: ids(200).refine((v) => v.length > 0, 'Choose at least one question') });

// ── Needs, plan, effectiveness ──
export const NeedQuery = z.object({ status: z.enum(['REQUESTED', 'APPROVED', 'REJECTED', 'CLOSED']).optional(), mine: z.enum(['true', 'false']).default('false').transform((v) => v === 'true') });
export const NeedBody = z.object({
  title: text(300).min(3, 'Give a title of at least 3 characters'), reason, source: z.enum(['REQUEST', 'SKILL_GAP', 'QUALITY_RECORD', 'REGULATORY', 'NEW_EQUIPMENT']).default('REQUEST'),
  source_id: optId, course_id: optId, user_ids: ids(200), priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'), needed_by: optDate,
});
export const NeedDecision = z.object({ approve: z.boolean(), reason });
export const PlanBody = z.object({ year: z.coerce.number().int().min(2020).max(2100), title: text(300).min(3), department_id: optId });
export const PlanItemBody = z.object({ topic: text(300).min(3), course_id: optId, need_id: optId, audience: opt(300), month, remarks: opt(1000) });
export const PlanItemPatch = z.object({ topic: text(300).min(3).optional(), audience: opt(300).optional(), month: month.optional(), status: z.enum(['PLANNED', 'DONE', 'DROPPED']).optional(), remarks: opt(1000).optional() });
export const CheckQuery = z.object({ status: z.enum(['PENDING', 'EFFECTIVE', 'NOT_EFFECTIVE']).optional(), mine: z.enum(['true', 'false']).default('false').transform((v) => v === 'true') });
export const CheckResult = Signed.extend({ effective: z.boolean(), method: text(200).min(3, 'Say how you checked'), findings: text(4000).min(10, 'Describe what you found in at least 10 characters'), retrain: z.boolean().default(true) });
export const RuleBody = z.object({ effectiveness_days: z.coerce.number().int().min(1).max(365).nullable(), retrain_on_revision: z.boolean(), retrain_days: z.coerce.number().int().min(1).max(180) });
export const LookupQuery = z.object({ q: text(200).optional() });

export type In<T extends z.ZodTypeAny> = z.infer<T>;
