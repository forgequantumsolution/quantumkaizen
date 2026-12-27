/**
 * Zod query schemas for the Risk Management analytics endpoints. Kept separate
 * from risk.schema.ts so the Phase 1 request contracts stay untouched.
 */
import { z } from 'zod';

export const TrendQuerySchema = z.object({
  // Window length in whole months, ending with the current month.
  months: z.coerce.number().int().min(1).max(60).default(12),
  registerId: z.string().uuid().optional(),
  siteId: z.string().uuid().optional(),
});
export type TrendQuery = z.infer<typeof TrendQuerySchema>;

export const OverdueQuerySchema = z.object({
  registerId: z.string().uuid().optional(),
  siteId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export type OverdueQuery = z.infer<typeof OverdueQuerySchema>;

export const ByCategoryQuerySchema = z.object({
  registerId: z.string().uuid().optional(),
  siteId: z.string().uuid().optional(),
  // Closed risks are excluded by default — a Pareto of live exposure is the
  // useful chart; pass includeClosed=true for a lifetime view.
  includeClosed: z.coerce.boolean().default(false),
});
export type ByCategoryQuery = z.infer<typeof ByCategoryQuerySchema>;

/**
 * The dashboard board in one request. `months` is a rolling window; `year` is a
 * calendar year and replaces it. Query strings arrive as text, so the closed
 * flag is matched as text rather than coerced (Boolean("false") is true).
 */
export const OverviewQuerySchema = z.object({
  months: z.coerce.number().int().refine((n) => [6, 12, 24].includes(n), 'months must be 6, 12 or 24').default(12),
  year: z.coerce.number().int().min(2000).refine((y) => y <= new Date().getFullYear(), 'year cannot be in the future').optional(),
  registerId: z.string().uuid().optional(),
  siteId: z.string().uuid().optional(),
  frameworkId: z.string().uuid().optional(),
  includeClosed: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
});
export type OverviewQuery = z.infer<typeof OverviewQuerySchema>;
