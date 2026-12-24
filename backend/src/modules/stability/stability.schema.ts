import { z } from 'zod';

export const IdParamSchema = z.object({ id: z.string().min(1) });

export const ConditionSchema = z.object({
  name: z.string().min(1),
  temp_zone: z.string().optional().nullable(),
  storage_location_id: z.string().optional().nullable(),
  orientation: z.string().optional().nullable(),
  temp_c: z.number().min(-90).max(80).optional().nullable(),
  rh_pct: z.number().min(0).max(100).optional().nullable(),
  kind: z.enum(['LONG_TERM', 'INTERMEDIATE', 'ACCELERATED', 'REFRIGERATED', 'FREEZER']).optional().nullable(),
});

export const ListStudyQuerySchema = z.object({
  status: z.string().optional(),
  search: z.string().optional(),
});

export const StudyUpsertSchema = z.object({
  product_name: z.string().min(1),
  product_id: z.string().optional().nullable(),
  batch_no: z.string().optional().nullable(),
  title: z.string().min(1),
  spec_version_id: z.string().optional().nullable(),
  packaging: z.string().optional().nullable(),
  timepoints_months: z.string().optional().nullable(),
  protocol_no: z.string().trim().max(60).optional().nullable(),
  study_type: z.enum(['LONG_TERM', 'ACCELERATED', 'INTERMEDIATE', 'ON_GOING', 'PHOTOSTABILITY', 'IN_USE']).optional().nullable(),
  climatic_zone: z.enum(['I', 'II', 'III', 'IVa', 'IVb']).optional().nullable(),
  pull_window_days: z.number().int().min(0).max(60).optional().nullable(),
  proposed_shelf_life_months: z.number().int().min(1).max(120).optional().nullable(),
  conditions: z.array(ConditionSchema).optional(),
});

export const ActivateSchema = z.object({ start_date: z.string().optional().nullable() });

const Signature = { credential: z.string().optional().nullable(), reason: z.string().optional().nullable() };
export const SignSchema = z.object(Signature);
export const PullSchema = z.object({ late_reason: z.string().trim().optional().nullable() });
export const ExcursionSchema = z.object({
  condition_id: z.string().optional().nullable(),
  started_at: z.string().min(1),
  ended_at: z.string().optional().nullable(),
  min_temp_c: z.number().optional().nullable(),
  max_temp_c: z.number().optional().nullable(),
  max_rh_pct: z.number().min(0).max(100).optional().nullable(),
  description: z.string().trim().min(10).max(2000),
});
export const CloseExcursionSchema = z.object({ impact: z.string().trim().min(10).max(4000), ended_at: z.string().optional().nullable(), deviation_ref: z.string().trim().max(60).optional().nullable(), ...Signature });

export type ExcursionInput = z.infer<typeof ExcursionSchema>;
export type ConditionInput = z.infer<typeof ConditionSchema>;
export type ListStudyQuery = z.infer<typeof ListStudyQuerySchema>;
export type StudyUpsertInput = z.infer<typeof StudyUpsertSchema>;
