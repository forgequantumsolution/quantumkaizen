import { z } from 'zod';

export const AuditReviewQuerySchema = z.object({
  entity_type: z.string().optional(),
  action: z.string().optional(),
  user: z.string().optional(),
  search: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().positive().optional(),
  page_size: z.coerce.number().int().positive().max(500).optional(),
});

export type AuditReviewQuery = z.infer<typeof AuditReviewQuerySchema>;

export const OverviewQuerySchema = z.object({
  days: z.coerce.number().int().refine((n) => [30, 90, 180, 365].includes(n), 'days must be 30, 90, 180 or 365').optional(),
  year: z.coerce.number().int().min(2000).refine((y) => y <= new Date().getUTCFullYear(), 'year cannot be in the future').optional(),
  product_id: z.string().uuid().optional(),
});
export type OverviewQuery = z.infer<typeof OverviewQuerySchema>;
