import { z } from 'zod';

export const IdParamSchema = z.object({ id: z.string().min(1) });
const isoDate = z.string().min(4).refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');

export const BATCH_STATUSES = ['QUARANTINE', 'UNDER_TEST', 'QC_APPROVED', 'RELEASED', 'REJECTED'] as const;

export const ListBatchQuerySchema = z.object({
  search: z.string().optional(),
  status: z.enum(BATCH_STATUSES).optional(),
  product_id: z.string().optional(),
});

const fields = {
  batch_no: z.string().trim().min(1).max(60).regex(/^[A-Za-z0-9/_.-]+$/, 'Use letters, digits and / _ . - only'),
  mfg_date: isoDate,
  exp_date: isoDate,
  retest_date: isoDate.optional().nullable(),
  size: z.number().positive(),
  unit: z.string().trim().min(1).max(40),
  source: z.enum(['MANUAL', 'ERP', 'EBMR']).optional(),
  markets: z.string().max(500).optional().nullable(),
  supplier_id: z.string().optional().nullable(),
  mfr_batch_no: z.string().max(120).optional().nullable(),
  mfg_site: z.string().max(200).optional().nullable(),
  grn_no: z.string().max(120).optional().nullable(),
  received_at: isoDate.optional().nullable(),
  containers: z.number().int().positive().optional().nullable(),
  remarks: z.string().max(1000).optional().nullable(),
  component_batch_ids: z.array(z.string()).optional(),
};

export const BatchCreateSchema = z.object({ product_id: z.string().min(1), ...fields });
/** An edit to a batch is a signed change: credential + reason are checked in the service. */
export const BatchUpdateSchema = z.object({
  ...fields,
  credential: z.string().optional().nullable(),
  reason: z.string().optional().nullable(),
});

export type ListBatchQuery = z.infer<typeof ListBatchQuerySchema>;
export type BatchCreateInput = z.infer<typeof BatchCreateSchema>;
export type BatchUpdateInput = z.infer<typeof BatchUpdateSchema>;
