/**
 * LIMS 3.0 — retained (control) samples.
 *
 * A retained sample is kept until `retainUntil` (by default one year after the
 * batch expiry). Withdrawals are recorded against it and can never exceed what
 * is left. Destruction needs the retention period to be over, no hold, and two
 * signatures: the person destroying and a witness.
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { actorName, assertOtherPerson, commitSignature, nextNumber, refuse, SIGN_REASON_MIN, verifySigner } from '../../lib/lims-kit';
import { writeTrail } from '../audit/compliance.service';

const DAY = 86_400_000;
export const CreateSchema = z.object({
  batch_id: z.string().min(1),
  sample_id: z.string().optional().nullable(),
  qty: z.coerce.number().positive(),
  unit: z.string().min(1).max(40),
  storage_location_id: z.string().optional().nullable(),
  position: z.string().max(80).optional().nullable(),
  retain_until: z.string().optional().nullable(),
  remarks: z.string().max(1000).optional().nullable(),
});
export const WithdrawSchema = z.object({ qty: z.coerce.number().positive(), purpose: z.string().min(SIGN_REASON_MIN, `Give a purpose of at least ${SIGN_REASON_MIN} characters`).max(500), reference: z.string().max(120).optional().nullable() });
export const HoldSchema = z.object({ hold: z.boolean(), reason: z.string().optional().nullable() });
export const DestroySchema = z.object({
  method: z.string().min(3).max(200),
  credential: z.string().optional().nullable(), reason: z.string().optional().nullable(),
  witness_id: z.string().min(1), witness_credential: z.string().optional().nullable(),
});
export const ListSchema = z.object({ status: z.string().optional(), batch_id: z.string().optional(), search: z.string().optional() });

const INCLUDE = { batch: { include: { product: true } }, storageLocation: true, withdrawals: { orderBy: { at: 'desc' as const } } } as const;
type Row = Prisma.RetainedSampleGetPayload<{ include: typeof INCLUDE }>;
const serialize = (r: Row) => ({
  id: r.id, code: r.code, batch_id: r.batchId, batch_no: r.batch.batchNo, product_name: r.batch.product.name, sample_id: r.sampleId,
  qty: r.qty, qty_remaining: r.qtyRemaining, unit: r.unit, storage_location_id: r.storageLocationId,
  storage_location_name: r.storageLocation ? `${r.storageLocation.code} — ${r.storageLocation.name}` : null, position: r.position,
  retain_until: r.retainUntil, retention_over: r.retainUntil < new Date(), days_left: Math.ceil((r.retainUntil.getTime() - Date.now()) / DAY),
  status: r.status, hold_reason: r.holdReason, destroyed_at: r.destroyedAt, destroy_method: r.destroyMethod, remarks: r.remarks,
  withdrawals: r.withdrawals.map((w) => ({ id: w.id, qty: w.qty, purpose: w.purpose, reference: w.reference, by: w.byName, at: w.at })),
  created_at: r.createdAt,
});
const getRow = async (id: string) => {
  const r = await prisma.retainedSample.findUnique({ where: { id }, include: INCLUDE });
  if (!r) throw NotFound('Retained sample not found');
  return r;
};

export const list = async (q: z.infer<typeof ListSchema>) => {
  const where: Prisma.RetainedSampleWhereInput = {};
  if (q.status) where.status = q.status;
  if (q.batch_id) where.batchId = q.batch_id;
  if (q.search) where.OR = [{ code: { contains: q.search, mode: 'insensitive' } }, { batch: { batchNo: { contains: q.search, mode: 'insensitive' } } }, { batch: { product: { name: { contains: q.search, mode: 'insensitive' } } } }];
  const rows = await prisma.retainedSample.findMany({ where, include: INCLUDE, orderBy: { createdAt: 'desc' }, take: 500 });
  return { data: rows.map(serialize) };
};
export const get = async (id: string) => serialize(await getRow(id));

export const create = async (input: z.infer<typeof CreateSchema>, userId?: string) => {
  const batch = await prisma.batch.findFirst({ where: { id: input.batch_id, isDeleted: false } });
  if (!batch) throw refuse('BATCH_NOT_FOUND', 'Batch not found.', 404);
  if (batch.status === 'REJECTED') throw refuse('BATCH_REJECTED', 'A rejected batch has no retained sample.');
  if (input.storage_location_id && !(await prisma.storageLocation.findFirst({ where: { id: input.storage_location_id, isDeleted: false, isActive: true } }))) throw refuse('LOCATION_NOT_FOUND', 'Storage location not found or not active.');
  // One year past expiry unless a later date is given; never earlier than the expiry itself.
  const retainUntil = input.retain_until ? new Date(input.retain_until) : new Date(batch.expDate.getTime() + 365 * DAY);
  if (Number.isNaN(retainUntil.getTime())) throw refuse('DATE_INVALID', 'Retain-until date is not a valid date.');
  if (retainUntil < batch.expDate) throw refuse('RETENTION_TOO_SHORT', 'The retained sample must be kept at least until the batch expires.');
  const code = await nextNumber('RET', { perYear: true });
  const r = await prisma.retainedSample.create({
    data: { code, batchId: batch.id, sampleId: input.sample_id ?? null, qty: input.qty, qtyRemaining: input.qty, unit: input.unit, storageLocationId: input.storage_location_id ?? null, position: input.position ?? null, retainUntil, remarks: input.remarks ?? null, createdById: userId ?? null },
    include: INCLUDE,
  });
  return serialize(r);
};

export const withdraw = async (id: string, input: z.infer<typeof WithdrawSchema>, userId?: string) => {
  const r = await getRow(id);
  if (r.status === 'DESTROYED') throw refuse('RETAINED_DESTROYED', 'This retained sample was destroyed.');
  if (input.qty > r.qtyRemaining) throw refuse('QTY_EXCEEDS_REMAINING', `Only ${r.qtyRemaining} ${r.unit} is left.`);
  // Conditional decrement: two withdrawals at once cannot both take the last of it.
  const done = await prisma.retainedSample.updateMany({ where: { id, qtyRemaining: { gte: input.qty } }, data: { qtyRemaining: { decrement: input.qty } } });
  if (!done.count) throw refuse('QTY_EXCEEDS_REMAINING', 'Not enough is left.');
  await prisma.retainedWithdrawal.create({ data: { retainedSampleId: id, qty: input.qty, purpose: input.purpose, reference: input.reference ?? null, byId: userId ?? null, byName: await actorName(userId) } });
  return get(id);
};

export const setHold = async (id: string, input: z.infer<typeof HoldSchema>, userId?: string) => {
  const r = await getRow(id);
  if (r.status === 'DESTROYED') throw refuse('RETAINED_DESTROYED', 'This retained sample was destroyed.');
  const reason = (input.reason ?? '').trim();
  if (reason.length < SIGN_REASON_MIN) throw refuse('REASON_REQUIRED', `Give a reason of at least ${SIGN_REASON_MIN} characters.`);
  await prisma.retainedSample.update({ where: { id }, data: { status: input.hold ? 'ON_HOLD' : 'RETAINED', holdReason: input.hold ? reason : null } });
  await writeTrail({ entityType: 'RetainedSample', entityId: id, action: 'TRANSITION', field: 'status', oldValue: r.status, newValue: input.hold ? 'ON_HOLD' : 'RETAINED', reason }, userId);
  return get(id);
};

/** Witnessed destruction: two people, two signatures. */
export const destroy = async (id: string, input: z.infer<typeof DestroySchema>, userId?: string) => {
  const r = await getRow(id);
  if (r.status === 'DESTROYED') throw refuse('RETAINED_DESTROYED', 'This retained sample was already destroyed.');
  if (r.status === 'ON_HOLD') throw refuse('RETAINED_ON_HOLD', `This retained sample is on hold: ${r.holdReason ?? 'no reason recorded'}.`);
  if (r.retainUntil > new Date()) throw refuse('RETENTION_NOT_OVER', `The retention period runs until ${r.retainUntil.toISOString().slice(0, 10)}.`);
  assertOtherPerson(userId, [input.witness_id], 'WITNESS_IS_SAME_PERSON', 'The witness must be a different person.');
  const signer = await verifySigner(input, userId);
  const witness = await verifySigner({ credential: input.witness_credential, reason: input.reason }, input.witness_id).catch((e: { details?: { code?: string } }) => {
    if (e?.details?.code === 'SIGNATURE_INVALID_CREDENTIALS') throw refuse('WITNESS_INVALID_CREDENTIALS', 'The witness signature credential is incorrect.', 401);
    if (e?.details?.code === 'SIGNATURE_REQUIRED') throw refuse('WITNESS_SIGNATURE_REQUIRED', 'The witness must sign too.');
    throw e;
  });
  await prisma.retainedSample.update({ where: { id }, data: { status: 'DESTROYED', qtyRemaining: 0, destroyedById: signer.userId, destroyWitnessId: witness.userId, destroyedAt: new Date(), destroyMethod: input.method } });
  await commitSignature({ entityType: 'RetainedSample', entityId: id, meaning: 'Retained sample destroyed', reason: input.reason }, signer);
  await commitSignature({ entityType: 'RetainedSample', entityId: id, meaning: 'Destruction witnessed', reason: input.reason }, witness);
  return get(id);
};
