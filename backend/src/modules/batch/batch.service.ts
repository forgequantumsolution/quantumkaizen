/**
 * LIMS 3.0 — Batches (docs/LIMS-kairoz-port-plan.md, phase 1).
 *
 * A batch is created in QUARANTINE with its stock in QUALITY_INSPECTION. Its
 * status is moved by the work done on it, never typed in:
 *   QUARANTINE → UNDER_TEST   first sample registered against it
 *   → QC_APPROVED / RELEASED / REJECTED   the release steps (phase 6)
 * Once RELEASED or REJECTED the record is closed to edits.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { commitSignature, refuse, verifySigner } from '../../lib/lims-kit';
import type { BatchCreateInput, BatchUpdateInput, ListBatchQuery } from './batch.schema';

const DAY = 86_400_000;
const INCLUDE = {
  product: true,
  supplier: true,
  components: { include: { component: { include: { product: true } } } },
  _count: { select: { samples: true } },
} as const;
type Row = Prisma.BatchGetPayload<{ include: typeof INCLUDE }>;

const serialize = (b: Row) => ({
  id: b.id, batch_no: b.batchNo, product_id: b.productId, product_code: b.product.code, product_name: b.product.name,
  material_type: b.product.materialType, mfg_date: b.mfgDate, exp_date: b.expDate, retest_date: b.retestDate,
  size: b.size, unit: b.unit, source: b.source, status: b.status, stock_status: b.stockStatus, markets: b.markets,
  supplier_id: b.supplierId, supplier_name: b.supplier?.name ?? null, mfr_batch_no: b.mfrBatchNo, mfg_site: b.mfgSite,
  grn_no: b.grnNo, received_at: b.receivedAt, containers: b.containers, remarks: b.remarks,
  expired: b.expDate.getTime() < Date.now(),
  days_to_expiry: Math.ceil((b.expDate.getTime() - Date.now()) / DAY),
  sample_count: b._count.samples,
  components: b.components.map((c) => ({ id: c.componentId, batch_no: c.component.batchNo, product_name: c.component.product.name, material_type: c.component.product.materialType, status: c.component.status })),
  created_at: b.createdAt, updated_at: b.updatedAt,
});

const getRow = async (id: string) => {
  const b = await prisma.batch.findFirst({ where: { id, isDeleted: false }, include: INCLUDE });
  if (!b) throw NotFound('Batch not found');
  return b;
};

export const listBatches = async (q: ListBatchQuery) => {
  const where: Prisma.BatchWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.product_id) where.productId = q.product_id;
  if (q.search) where.OR = [
    { batchNo: { contains: q.search, mode: 'insensitive' } },
    { product: { name: { contains: q.search, mode: 'insensitive' } } },
    { grnNo: { contains: q.search, mode: 'insensitive' } },
  ];
  const rows = await prisma.batch.findMany({ where, include: INCLUDE, orderBy: { createdAt: 'desc' }, take: 500 });
  return { data: rows.map(serialize) };
};

export const getBatch = async (id: string) => serialize(await getRow(id));

type ProductRow = Prisma.ProductGetPayload<object>;
type Fields = Omit<BatchCreateInput, 'product_id'>;

/** Every rule that applies to both create and edit. Returns the parsed values. */
const check = async (product: ProductRow, input: Fields, selfId?: string) => {
  const mfg = new Date(input.mfg_date);
  const exp = new Date(input.exp_date);
  const retest = input.retest_date ? new Date(input.retest_date) : null;
  const received = input.received_at ? new Date(input.received_at) : null;
  const now = Date.now();

  for (const [d, label] of [[mfg, 'Manufacturing date'], [exp, 'Expiry date']] as const) {
    const y = d.getFullYear();
    if (y < 1990 || y > 2100) throw refuse('DATE_OUT_OF_RANGE', `${label} is not a plausible date.`);
  }
  if (mfg.getTime() > now + DAY) throw refuse('MFG_DATE_IN_FUTURE', 'Manufacturing date cannot be in the future.');
  if (exp.getTime() <= mfg.getTime()) throw refuse('EXPIRY_BEFORE_MFG', 'Expiry date must be after the manufacturing date.');
  if (retest && (retest < mfg || retest > exp)) throw refuse('RETEST_OUT_OF_RANGE', 'Retest date must lie between manufacturing and expiry.');
  if (received && received.getTime() > now + DAY) throw refuse('RECEIVED_IN_FUTURE', 'Received date cannot be in the future.');
  if (product.shelfLifeMonths) {
    // A month is taken as 30.44 days, with 31 days of tolerance for end-of-month dating.
    const latest = mfg.getTime() + (product.shelfLifeMonths * 30.44 + 31) * DAY;
    if (exp.getTime() > latest) throw refuse('EXPIRY_EXCEEDS_SHELF_LIFE', `Expiry is beyond the product's shelf life of ${product.shelfLifeMonths} months.`);
  }

  const dup = await prisma.batch.findFirst({
    where: { productId: product.id, isDeleted: false, batchNo: { equals: input.batch_no, mode: 'insensitive' }, ...(selfId ? { id: { not: selfId } } : {}) },
    select: { id: true },
  });
  if (dup) throw refuse('DUPLICATE_BATCH', `Batch ${input.batch_no} already exists for ${product.name}.`, 409);

  // The unit must come from the units master. A site that has not set up any
  // units yet is not blocked: the check starts applying with the first unit.
  const unitWhere = { isDeleted: false, isActive: true };
  if (await prisma.unitOfMeasure.count({ where: unitWhere })) {
    const unit = await prisma.unitOfMeasure.findFirst({
      where: { ...unitWhere, OR: [{ code: { equals: input.unit, mode: 'insensitive' } }, { symbol: { equals: input.unit, mode: 'insensitive' } }] },
      select: { id: true },
    });
    if (!unit) throw refuse('UNIT_NOT_CONFIGURED', `"${input.unit}" is not in the units list.`);
  }

  const productMarkets = (product.markets ?? '').split(',').map((m) => m.trim().toLowerCase()).filter(Boolean);
  const markets = (input.markets ?? '').split(',').map((m) => m.trim()).filter(Boolean);
  if (productMarkets.length) {
    const bad = markets.find((m) => !productMarkets.includes(m.toLowerCase()));
    if (bad) throw refuse('MARKET_NOT_ON_PRODUCT', `${bad} is not one of the product's markets.`);
  }

  const received_material = product.materialType === 'RM' || product.materialType === 'PM';
  if (received_material) {
    if (!input.supplier_id) throw refuse('VENDOR_REQUIRED', 'A supplier is required for raw and packaging materials.');
    if (!input.mfr_batch_no) throw refuse('MFR_BATCH_REQUIRED', "The manufacturer's batch number is required for raw and packaging materials.");
  }
  if (input.supplier_id) {
    const s = await prisma.supplier.findFirst({ where: { id: input.supplier_id, isDeleted: false }, select: { isActive: true, name: true } });
    if (!s) throw NotFound('Supplier not found');
    if (!s.isActive) throw refuse('VENDOR_NOT_APPROVED', `${s.name} is not an active supplier.`);
  }

  // Genealogy is kept for finished products only, and a finished batch cannot be a component.
  let componentIds: string[] = [];
  if (product.materialType === 'FP' && input.component_batch_ids?.length) {
    componentIds = [...new Set(input.component_batch_ids)].filter((c) => c !== selfId);
    const comps = await prisma.batch.findMany({ where: { id: { in: componentIds }, isDeleted: false }, include: { product: { select: { materialType: true } } } });
    if (comps.length !== componentIds.length) throw refuse('COMPONENT_NOT_FOUND', 'One of the component batches does not exist.');
    const fp = comps.find((c) => c.product.materialType === 'FP');
    if (fp) throw refuse('COMPONENT_IS_FINISHED_PRODUCT', `${fp.batchNo} is a finished-product batch and cannot be a component.`);
  }

  return { mfg, exp, retest, received, markets: markets.join(', ') || null, componentIds };
};

export const createBatch = async (input: BatchCreateInput, userId?: string) => {
  const product = await prisma.product.findFirst({ where: { id: input.product_id, isDeleted: false } });
  if (!product) throw NotFound('Product not found');
  if (!product.isActive) throw refuse('PRODUCT_INACTIVE', `${product.name} is inactive.`);
  const v = await check(product, input);
  const b = await prisma.batch.create({
    data: {
      batchNo: input.batch_no, productId: product.id, mfgDate: v.mfg, expDate: v.exp, retestDate: v.retest,
      size: input.size, unit: input.unit, source: input.source ?? 'MANUAL', markets: v.markets,
      supplierId: input.supplier_id ?? null, mfrBatchNo: input.mfr_batch_no ?? null, mfgSite: input.mfg_site ?? null,
      grnNo: input.grn_no ?? null, receivedAt: v.received, containers: input.containers ?? null, remarks: input.remarks ?? null,
      createdById: userId ?? null,
      components: { create: v.componentIds.map((componentId) => ({ componentId })) },
    },
    include: INCLUDE,
  });
  return serialize(b);
};

export const updateBatch = async (id: string, input: BatchUpdateInput, userId?: string) => {
  const existing = await getRow(id);
  if (existing.status === 'RELEASED' || existing.status === 'REJECTED') {
    throw refuse('BATCH_DISPOSITIONED', `Batch ${existing.batchNo} is ${existing.status.toLowerCase()} and can no longer be edited.`);
  }
  const v = await check(existing.product, input, id);
  const signer = await verifySigner(input, userId);
  const b = await prisma.batch.update({
    where: { id },
    data: {
      batchNo: input.batch_no, mfgDate: v.mfg, expDate: v.exp, retestDate: v.retest, size: input.size, unit: input.unit,
      ...(input.source ? { source: input.source } : {}), markets: v.markets,
      supplierId: input.supplier_id ?? null, mfrBatchNo: input.mfr_batch_no ?? null, mfgSite: input.mfg_site ?? null,
      grnNo: input.grn_no ?? null, receivedAt: v.received, containers: input.containers ?? null, remarks: input.remarks ?? null,
      components: { deleteMany: {}, create: v.componentIds.map((componentId) => ({ componentId })) },
    },
    include: INCLUDE,
  });
  await commitSignature({ entityType: 'Batch', entityId: id, meaning: 'Batch record changed', reason: input.reason }, signer);
  return serialize(b);
};

/**
 * Resolve the batch a sample is being registered against and return what the
 * sample should copy from it. Refuses a batch of another product, and a batch
 * that is already released or rejected unless the sample is a follow-up one.
 */
const FOLLOW_UP_TYPES = ['retest', 'investigation', 'complaint', 'stability', 'reference'];
export const resolveBatchForSample = async (batchId: string, productId: string | null | undefined, sampleType: string | null | undefined) => {
  const b = await prisma.batch.findFirst({ where: { id: batchId, isDeleted: false } });
  if (!b) throw refuse('BATCH_NOT_FOUND', 'The selected batch does not exist.');
  if (productId && b.productId !== productId) throw refuse('BATCH_PRODUCT_MISMATCH', `Batch ${b.batchNo} belongs to a different product.`);
  const followUp = FOLLOW_UP_TYPES.includes((sampleType ?? '').trim().toLowerCase());
  if ((b.status === 'RELEASED' || b.status === 'REJECTED') && !followUp) {
    throw refuse('BATCH_DISPOSITIONED', `Batch ${b.batchNo} is ${b.status.toLowerCase()}. Only a retest, investigation, complaint, stability or reference sample can be registered against it.`);
  }
  return b;
};

/** First sample registered against a quarantined batch puts it under test. */
export const markBatchUnderTest = async (batchId: string): Promise<void> => {
  await prisma.batch.updateMany({ where: { id: batchId, status: 'QUARANTINE' }, data: { status: 'UNDER_TEST' } });
};
