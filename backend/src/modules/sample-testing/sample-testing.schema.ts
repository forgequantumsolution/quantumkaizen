import { z } from 'zod';

export const IdParamSchema = z.object({ id: z.string().min(1) });

export const AssignTestsSchema = z.object({
  test_definition_ids: z.array(z.string()).optional(),
  panel_id: z.string().optional().nullable(),
  from_product: z.boolean().optional(), // pull the product's default panel
});

export const ListSampleTestQuerySchema = z.object({
  sample_id: z.string().optional(),
  worklist_id: z.string().optional(),
  unassigned: z.coerce.boolean().optional(), // W-3 — tests not on any worklist
  status: z.string().optional(),
  review_status: z.string().optional(),
  page_size: z.coerce.number().int().positive().max(500).optional(),
});

export const EnterResultsSchema = z.object({
  analyst_name: z.string().optional().nullable(),
  instrument_id: z.string().optional().nullable(),
  results: z.array(z.object({
    result_id: z.string().min(1),
    numeric_value: z.number().optional().nullable(),
    text_value: z.string().optional().nullable(),
    complies: z.boolean().optional().nullable(), // text result judged against the specification's wording
  })).min(1),
  // Required when a value that was already entered is being changed.
  change_reason: z.string().optional().nullable(),
});

export const CalculateSchema = z.object({
  formula_id: z.string().min(1),
  inputs: z.record(z.unknown()),
  preview: z.boolean().optional(),
  instrument_id: z.string().optional().nullable(),
  change_reason: z.string().optional().nullable(),
});

export const StartTestSchema = z.object({
  analyst_name: z.string().optional().nullable(),
  instrument_id: z.string().optional().nullable(),
});

export const ReviewTestSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  // The reviewer's comment doubles as the signature reason (at least 10 characters).
  remarks: z.string().optional().nullable(),
  reason: z.string().optional().nullable(),
  credential: z.string().optional().nullable(), // e-signature credential — required
});

export const DisposeSampleSchema = z.object({
  disposition: z.enum(['RELEASED', 'REJECTED']),
  reason: z.string().optional().nullable(),
  credential: z.string().optional().nullable(), // required
});

export const ListWorklistQuerySchema = z.object({
  status: z.string().optional(),
  search: z.string().optional(),
});

export const WorklistUpsertSchema = z.object({
  name: z.string().min(1),
  analyst_name: z.string().optional().nullable(),
  instrument_id: z.string().optional().nullable(),
  system_suitability: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  status: z.string().optional(),
  sample_test_ids: z.array(z.string()).optional(),
});

export type AssignTestsInput = z.infer<typeof AssignTestsSchema>;
export type ListSampleTestQuery = z.infer<typeof ListSampleTestQuerySchema>;
export type StartTestInput = z.infer<typeof StartTestSchema>;
export type CalculateInput = z.infer<typeof CalculateSchema>;
export type EnterResultsInput = z.infer<typeof EnterResultsSchema>;
export type ReviewTestInput = z.infer<typeof ReviewTestSchema>;
export type DisposeSampleInput = z.infer<typeof DisposeSampleSchema>;
export type ListWorklistQuery = z.infer<typeof ListWorklistQuerySchema>;
export type WorklistUpsertInput = z.infer<typeof WorklistUpsertSchema>;
