import { z } from 'zod';

/** Query params for the quality-records roll-up on the main dashboard. */
export const RecordsQuerySchema = z.object({
  days: z.coerce.number().int().refine((n) => [90, 180, 365].includes(n), 'days must be 90, 180 or 365').default(180),
  /** A calendar year; replaces `days`. */
  year: z.coerce.number().int().min(2000).refine((y) => y <= new Date().getFullYear(), 'year cannot be in the future').optional(),
  siteId: z.string().uuid().optional(),
});
export type RecordsQuery = z.infer<typeof RecordsQuerySchema>;
