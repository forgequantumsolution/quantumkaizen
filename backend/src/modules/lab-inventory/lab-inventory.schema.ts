import { z } from 'zod';

export const IdParamSchema = z.object({ id: z.string().min(1) });

const isoDate = z.string().min(4).refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');
const text = (min = 1) => z.string().trim().min(min);

/** Every signed step carries the signer's credential and a reason. Both are
 *  checked in the service (lib/lims-kit `verifySigner`) so the refusal has a code. */
export const SignSchema = z.object({
  credential: z.string().optional().nullable(),
  reason: z.string().optional().nullable(),
});

export const ListQuerySchema = z.object({
  search: z.string().optional(),
  status: z.string().optional(),
});

// ── Reagents ──
export const ReagentCreateSchema = z.object({
  name: text(), grade: z.string().optional().nullable(), lot_no: text(),
  supplier_name: z.string().optional().nullable(),
  quantity: z.number().positive(), unit: text(), expiry_at: isoDate,
  is_gxp: z.boolean().optional(), remarks: z.string().optional().nullable(),
});
export const ReagentConsumeSchema = z.object({ quantity: z.number().min(0), remarks: z.string().optional().nullable() });

// ── Reference standards ──
export const RefStdCreateSchema = z.object({
  name: text(), source: z.string().optional().nullable(), lot_no: text(),
  potency: z.number().gt(0).lte(110), quantity: z.number().positive(), unit: text(),
  received_at: isoDate.optional().nullable(), expiry_at: isoDate, storage: z.string().optional().nullable(),
});
export const RefStdIssueSchema = z.object({ quantity: z.number().positive(), issued_to: text(), purpose: text() });

// ── Working standards ──
export const WorkingStdPrepareSchema = z.object({
  reference_standard_id: text(), name: text(),
  potency: z.number().gt(0).lte(110),
  shelf_life_days: z.number().int().min(1).max(1825),
  amount: z.number().positive(),
});

// ── Solution recipes / solutions ──
export const RecipeUpsertSchema = z.object({
  name: text(), instructions: text(), shelf_life_days: z.number().int().positive(),
});
export const SolutionPrepareSchema = z.object({
  recipe_id: text(), volume: text(), preparation_record: text(),
  reagents: z.array(z.object({ reagent_id: text(), quantity_used: z.number().positive().optional().nullable() })).min(1),
});

// ── Columns ──
export const ColumnCreateSchema = z.object({
  chemistry: text(), dimensions: z.string().optional().nullable(), serial_no: text(),
  manufacturer: z.string().optional().nullable(), max_injections: z.number().int().positive(),
  method_ids: z.array(z.string()).optional(),
});
export const ColumnStatusSchema = SignSchema.extend({ status: z.enum(['AVAILABLE', 'QUARANTINED', 'RETIRED']) });

// ── Analyst authorisation ──
export const AuthorisationGrantSchema = SignSchema.extend({
  user_id: text(), method_id: text(), months: z.number().int().min(1).max(60),
});
export const AuthorisationListQuerySchema = z.object({ user_id: z.string().optional(), method_id: z.string().optional() });

export type SignInput = z.infer<typeof SignSchema>;
export type ListQuery = z.infer<typeof ListQuerySchema>;
export type ReagentCreateInput = z.infer<typeof ReagentCreateSchema>;
export type ReagentConsumeInput = z.infer<typeof ReagentConsumeSchema>;
export type RefStdCreateInput = z.infer<typeof RefStdCreateSchema>;
export type RefStdIssueInput = z.infer<typeof RefStdIssueSchema>;
export type WorkingStdPrepareInput = z.infer<typeof WorkingStdPrepareSchema>;
export type RecipeUpsertInput = z.infer<typeof RecipeUpsertSchema>;
export type SolutionPrepareInput = z.infer<typeof SolutionPrepareSchema>;
export type ColumnCreateInput = z.infer<typeof ColumnCreateSchema>;
export type ColumnStatusInput = z.infer<typeof ColumnStatusSchema>;
export type AuthorisationGrantInput = z.infer<typeof AuthorisationGrantSchema>;
export type AuthorisationListQuery = z.infer<typeof AuthorisationListQuerySchema>;
