import { z } from 'zod';
import { COLUMN_TYPES, CONSUMABLE_TYPES, DEDICATION_POLICIES, LIFECYCLES, PHASES } from './column.rules';

const text = (max: number) => z.string().trim().max(max);
const opt = (max: number) => text(max).optional().nullable().transform((v) => (v ? v : null));
const optDate = z.coerce.date().optional().nullable();
const optNum = (max: number) => z.number().positive().max(max).optional().nullable();
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

export const IdParam = z.object({ id: z.string().min(1) });
export const UsageParam = z.object({ id: z.string().min(1), usageId: z.string().min(1) });
export const TestParam = z.object({ sampleTestId: z.string().min(1) });
export const LineParam = z.object({ sampleTestId: z.string().min(1), lineId: z.string().min(1) });
export const LookupQuery = z.object({ q: z.string().trim().max(100).optional() });

export const ListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(LIFECYCLES).optional(),
  phase: z.enum(PHASES).optional(),
  column_type: z.enum(COLUMN_TYPES).optional(),
  dedication: z.enum(['DEDICATED', 'GENERAL']).optional(),
  instrument_id: z.string().max(64).optional(),
  product_id: z.string().max(64).optional(),
  near_end_of_life: flag.optional(),
  flagged: flag.optional(),
});

/** Everything on the register record apart from its status and its counters. */
const register = {
  column_type: z.enum(COLUMN_TYPES),
  phase: z.enum(PHASES),
  chemistry: text(120).min(1, 'Enter the chemistry, for example "C18, end-capped"'),
  manufacturer: opt(120),
  part_no: opt(80),
  lot_no: opt(80),
  length_mm: optNum(100_000),
  inner_diameter_mm: optNum(100),
  particle_size_um: optNum(100),
  received_at: optDate,
  certificate_ref: opt(200),
  storage_solvent: opt(200),
  storage_location: opt(200),
  instrument_id: opt(64),
  dedicated_product_id: opt(64),
  dedicated_product_name: opt(200),
  dedicated_method_id: opt(64),
  dedicated_method_name: opt(200),
  dedicated_test_definition_id: opt(64),
  dedicated_test_name: opt(200),
  dedication_note: opt(500),
  /** Left empty, the life limits come from the settings for the stationary phase. */
  max_injections: z.number().int().positive().max(1_000_000).optional().nullable(),
  max_age_months: z.number().int().positive().max(240).optional().nullable(),
  /** Left empty, the limits come from the method the column is dedicated to, where the settings state them. */
  min_plates: optNum(10_000_000),
  max_tailing: optNum(100),
  max_pressure: optNum(1_000_000),
  pressure_unit: z.enum(['bar', 'psi', 'MPa', 'kPa']).default('bar'),
  min_resolution: optNum(1000),
  site_id: opt(64),
};

export const CreateSchema = z.object({
  ...register,
  serial_no: text(120).min(1, 'Enter the serial number'),
  /** Injections already on a column that was in use before it was registered here. */
  opening_injections: z.number().int().min(0).max(1_000_000).default(0),
});

/** A change to the life limits is a GxP decision: it carries a reason. */
export const UpdateSchema = z.object({ ...register, reason: opt(1000) });

export const TransitionSchema = z.object({
  to: z.enum(LIFECYCLES),
  reason: opt(1000),
  credential: z.string().max(200).optional().nullable(),
});

const run = {
  used_at: z.coerce.date(),
  instrument_id: opt(64),
  /** From a test, the method, test, product, batch and sample come from the test; anything sent here is ignored. */
  sample_test_id: opt(64),
  method_id: opt(64),
  test_definition_id: opt(64),
  product_id: opt(64),
  product_name: opt(200),
  batch_no: opt(100),
  sample_ref: opt(100),
  mobile_phase: opt(500),
  injections: z.number().int().min(0, 'Injections cannot be negative').max(100_000),
  pressure_start: optNum(1_000_000),
  pressure_end: optNum(1_000_000),
  plates: optNum(10_000_000),
  tailing: optNum(100),
  resolution: optNum(1000),
  rsd_pct: z.number().min(0).max(100).optional().nullable(),
  wash_performed: z.boolean().default(false),
  wash_details: opt(500),
  storage_solvent_after: opt(200),
  remarks: opt(2000),
  override_justification: opt(1000),
};
export const UsageSchema = z.object(run);
export const CorrectionSchema = z.object({ ...run, correction_reason: text(1000).min(10, 'Give a reason of at least 10 characters for the correction') });

const limits = z.object({
  minPlates: z.number().positive().nullable().optional(), maxTailing: z.number().positive().nullable().optional(),
  maxPressure: z.number().positive().nullable().optional(), minResolution: z.number().positive().nullable().optional(),
});
export const SettingsSchema = z.object({
  phase_defaults: z.record(z.string().max(40), z.object({ maxInjections: z.number().int().positive().max(1_000_000), maxAgeMonths: z.number().int().positive().max(240) })),
  dedication_policy: z.enum(DEDICATION_POLICIES),
  warn_pct: z.number().min(50).max(99),
  trend_runs: z.number().int().min(3).max(20),
  trend_change_pct: z.number().min(1).max(90),
  method_limits: z.record(z.string().max(64), limits),
  reason: text(1000).min(10, 'Give a reason of at least 10 characters for changing the settings'),
});

export const ConsumableLookupQuery = z.object({ type: z.enum(CONSUMABLE_TYPES), q: z.string().trim().max(100).optional() });
export const ConsumableSchema = z.object({
  item_type: z.enum(CONSUMABLE_TYPES),
  item_id: z.string().min(1).max(64),
  quantity: z.number().positive().max(1_000_000).optional().nullable(),
  purpose: opt(300),
});
export const WithdrawSchema = z.object({ reason: text(1000).min(10, 'Give a reason of at least 10 characters') });

export type ListInput = z.infer<typeof ListQuery>;
export type CreateInput = z.infer<typeof CreateSchema>;
export type UpdateInput = z.infer<typeof UpdateSchema>;
export type TransitionInput = z.infer<typeof TransitionSchema>;
export type UsageInput = z.infer<typeof UsageSchema>;
export type CorrectionInput = z.infer<typeof CorrectionSchema>;
export type SettingsInput = z.infer<typeof SettingsSchema>;
export type ConsumableInput = z.infer<typeof ConsumableSchema>;
