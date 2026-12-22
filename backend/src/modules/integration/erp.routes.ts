/**
 * LIMS 3.0 — inbound interface for an ERP (SAP and similar), mounted at /api/integrations/erp.
 *
 *   POST /goods-receipt   a material was received: create the batch in quarantine
 *   GET  /batch-status    read the usage decision back (QC approved / rejected, stock status)
 *
 * Machine-to-machine: authenticated by the X-Api-Key header against ERP_API_KEY.
 * The interface does not exist (404) until that key is configured. It can only
 * create a batch in quarantine and read a status; it can never approve, release
 * or change anything.
 */
import { timingSafeEqual } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { HttpError, NotFound } from '../../lib/httpError';
import { refuse } from '../../lib/lims-kit';
import { validate } from '../../middleware/validate';
import { rateLimit } from '../../middleware/rate-limit';
import { asyncHandler } from '../../lib/asyncHandler';
import { createBatch } from '../batch/batch.service';

const isoDate = z.string().min(4).refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');
export const GoodsReceiptSchema = z.object({
  product_code: z.string().trim().min(1).max(60),
  batch_no: z.string().trim().min(1).max(60).regex(/^[A-Za-z0-9/_.-]+$/, 'Use letters, digits and / _ . - only'),
  mfg_date: isoDate,
  exp_date: isoDate,
  retest_date: isoDate.optional().nullable(),
  quantity: z.number().positive(),
  unit: z.string().trim().min(1).max(40),
  grn_no: z.string().trim().min(1).max(120),
  supplier_code: z.string().trim().max(60).optional().nullable(),
  mfr_batch_no: z.string().trim().max(120).optional().nullable(),
  mfg_site: z.string().trim().max(200).optional().nullable(),
  received_at: isoDate.optional().nullable(),
  containers: z.number().int().positive().optional().nullable(),
});
export const StatusQuerySchema = z.object({ product_code: z.string().trim().min(1), batch_no: z.string().trim().min(1) });

const requireApiKey = (req: Request, _res: Response, next: NextFunction) => {
  const expected = env.ERP_API_KEY;
  if (!expected) return next(NotFound('Not found'));
  const given = Buffer.from(String(req.header('x-api-key') ?? ''));
  const want = Buffer.from(expected);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return next(new HttpError(401, 'Invalid API key', { code: 'API_KEY_INVALID' }));
  next();
};

const statusOf = (b: { id: string; batchNo: string; status: string; stockStatus: string; grnNo: string | null; updatedAt: Date }) =>
  ({ batch_id: b.id, batch_no: b.batchNo, status: b.status, stock_status: b.stockStatus, grn_no: b.grnNo, updated_at: b.updatedAt });

const router = Router();
router.use(rateLimit({ windowMs: 60_000, max: 120 }));
router.use(requireApiKey);

router.post('/goods-receipt', validate(GoodsReceiptSchema), asyncHandler(async (req: Request, res: Response) => {
  const input = req.body as z.infer<typeof GoodsReceiptSchema>;
  const product = await prisma.product.findFirst({ where: { code: input.product_code, isDeleted: false }, select: { id: true } });
  if (!product) throw refuse('PRODUCT_NOT_FOUND', `No product with code ${input.product_code}. Create the material in the LIMS first.`, 404);
  // The same receipt sent twice must not make two batches.
  const existing = await prisma.batch.findFirst({ where: { productId: product.id, batchNo: input.batch_no, isDeleted: false } });
  if (existing) {
    if (existing.grnNo && existing.grnNo !== input.grn_no) throw refuse('BATCH_EXISTS_OTHER_GRN', `Batch ${input.batch_no} already exists under goods receipt ${existing.grnNo}.`, 409);
    res.json({ created: false, ...statusOf(existing) });
    return;
  }
  let supplierId: string | null = null;
  if (input.supplier_code) {
    const supplier = await prisma.supplier.findFirst({ where: { code: input.supplier_code }, select: { id: true } });
    if (!supplier) throw refuse('SUPPLIER_NOT_FOUND', `No supplier with code ${input.supplier_code}.`, 404);
    supplierId = supplier.id;
  }
  const made = await createBatch({
    product_id: product.id, batch_no: input.batch_no, mfg_date: input.mfg_date, exp_date: input.exp_date, retest_date: input.retest_date ?? null,
    size: input.quantity, unit: input.unit, source: 'ERP', supplier_id: supplierId, mfr_batch_no: input.mfr_batch_no ?? null, mfg_site: input.mfg_site ?? null,
    grn_no: input.grn_no, received_at: input.received_at ?? new Date().toISOString(), containers: input.containers ?? null, remarks: 'Created from an ERP goods receipt',
  });
  const row = await prisma.batch.findUniqueOrThrow({ where: { id: made.id } });
  res.status(201).json({ created: true, ...statusOf(row) });
}));

router.get('/batch-status', validate(StatusQuerySchema, 'query'), asyncHandler(async (req: Request, res: Response) => {
  const q = req.query as unknown as z.infer<typeof StatusQuerySchema>;
  const b = await prisma.batch.findFirst({ where: { batchNo: q.batch_no, isDeleted: false, product: { code: q.product_code } } });
  if (!b) throw NotFound('Batch not found');
  res.json(statusOf(b));
}));

export default router;
