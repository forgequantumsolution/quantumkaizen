/**
 * LIMS 3.0 — Lab resources: reagents, reference standards, working standards,
 * solution recipes, prepared solutions, chromatography columns and per-method
 * analyst authorisation (docs/LIMS-kairoz-port-plan.md, phase 3).
 *
 * Conventions used throughout:
 *  - Business rules run first, the signature is verified next, the change is
 *    written last. A refused step never leaves a signature behind.
 *  - "Expired" is never stored. It is derived from the expiry date, and every
 *    serialiser returns it as `expired`.
 *  - Stock only ever goes down, and each movement out is a logged row.
 *  - Create/update audit entries come from the Prisma audit interceptor; this
 *    file adds only the signed entries.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import {
  actorName, assertOtherPerson, commitSignature, isExpired, nextNumber, refuse, verifySigner,
} from '../../lib/lims-kit';
import type {
  AuthorisationGrantInput, AuthorisationListQuery, ColumnCreateInput, ColumnStatusInput, ListQuery,
  ReagentConsumeInput, ReagentCreateInput, RecipeUpsertInput, RefStdCreateInput, RefStdIssueInput,
  SignInput, SolutionPrepareInput, WorkingStdPrepareInput,
} from './lab-inventory.schema';

const DAY = 86_400_000;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const future = (iso: string, code: string, what: string): Date => {
  const d = new Date(iso);
  if (d.getTime() <= Date.now()) throw refuse(code, `${what} must be in the future.`);
  return d;
};
const like = (q?: string) => (q ? { contains: q, mode: 'insensitive' as const } : undefined);

/** Take `qty` out of a stock row, refusing if another request got there first. */
const takeStock = async (
  model: 'reagent' | 'referenceStandard',
  row: { id: string; quantity: number },
  qty: number,
): Promise<number> => {
  const left = round3(row.quantity - qty);
  if (left < 0) throw refuse('INSUFFICIENT_STOCK', `Only ${row.quantity} in stock.`);
  const where = { id: row.id, quantity: row.quantity };
  const res = model === 'reagent'
    ? await prisma.reagent.updateMany({ where, data: { quantity: left } })
    : await prisma.referenceStandard.updateMany({ where, data: { quantity: left } });
  if (res.count !== 1) throw refuse('STOCK_CHANGED', 'The stock changed while you were working. Reload and try again.', 409);
  return left;
};

// ═══════════════════════════ Reagents ═══════════════════════════

const serReagent = (r: Prisma.ReagentGetPayload<object>) => ({
  id: r.id, code: r.code, name: r.name, grade: r.grade, lot_no: r.lotNo, supplier_name: r.supplierName,
  quantity: r.quantity, unit: r.unit, expiry_at: r.expiryAt, status: r.status, is_gxp: r.isGxp,
  expired: isExpired(r.expiryAt), released_by_id: r.releasedById, released_at: r.releasedAt,
  remarks: r.remarks, created_by_id: r.createdById, created_at: r.createdAt, updated_at: r.updatedAt,
});

const getReagent = async (id: string) => {
  const r = await prisma.reagent.findFirst({ where: { id, isDeleted: false } });
  if (!r) throw NotFound('Reagent not found');
  return r;
};

export const listReagents = async (q: ListQuery) => {
  const where: Prisma.ReagentWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.search) where.OR = [{ name: like(q.search) }, { code: like(q.search) }, { lotNo: like(q.search) }];
  const rows = await prisma.reagent.findMany({ where, orderBy: { code: 'asc' } });
  return { data: rows.map(serReagent) };
};

/** A GxP reagent starts in quarantine and needs a second person to release it. */
export const createReagent = async (input: ReagentCreateInput, userId?: string) => {
  const expiryAt = future(input.expiry_at, 'EXPIRY_NOT_IN_FUTURE', 'Expiry date');
  const isGxp = input.is_gxp ?? true;
  const r = await prisma.reagent.create({
    data: {
      code: await nextNumber('RG'), name: input.name, grade: input.grade ?? null, lotNo: input.lot_no,
      supplierName: input.supplier_name ?? null, quantity: input.quantity, unit: input.unit, expiryAt,
      isGxp, status: isGxp ? 'QUARANTINE' : 'IN_USE', remarks: input.remarks ?? null, createdById: userId ?? null,
    },
  });
  return serReagent(r);
};

export const releaseReagent = async (id: string, sign: SignInput, userId?: string) => {
  const r = await getReagent(id);
  if (r.status !== 'QUARANTINE') throw refuse('NOT_IN_QUARANTINE', 'Only a reagent in quarantine can be released.');
  if (isExpired(r.expiryAt)) throw refuse('REAGENT_EXPIRED', 'This reagent lot has expired and cannot be released.');
  assertOtherPerson(userId, [r.createdById], 'SOD_FOUR_EYES', 'The person who entered the reagent cannot release it.');
  const signer = await verifySigner(sign, userId);
  const u = await prisma.reagent.update({ where: { id }, data: { status: 'IN_USE', releasedById: signer.userId, releasedAt: new Date() } });
  await commitSignature({ entityType: 'Reagent', entityId: id, meaning: 'Released for use', reason: sign.reason }, signer);
  return serReagent(u);
};

export const quarantineReagent = async (id: string, sign: SignInput, userId?: string) => {
  const r = await getReagent(id);
  if (r.status !== 'IN_USE') throw refuse('NOT_IN_USE', 'Only a reagent in use can be moved to quarantine.');
  const signer = await verifySigner(sign, userId);
  const u = await prisma.reagent.update({ where: { id }, data: { status: 'QUARANTINE' } });
  await commitSignature({ entityType: 'Reagent', entityId: id, meaning: 'Quarantined', reason: sign.reason }, signer);
  return serReagent(u);
};

/** Record consumption. The quantity can only go down; at zero the lot is consumed. */
export const consumeReagent = async (id: string, input: ReagentConsumeInput) => {
  const r = await getReagent(id);
  if (r.status !== 'IN_USE') throw refuse('NOT_IN_USE', 'Only a reagent in use can be consumed.');
  if (input.quantity <= 0) throw refuse('QUANTITY_INVALID', 'Enter the quantity used.');
  const left = await takeStock('reagent', r, input.quantity);
  const u = await prisma.reagent.update({
    where: { id },
    data: { status: left === 0 ? 'CONSUMED' : 'IN_USE', ...(input.remarks ? { remarks: input.remarks } : {}) },
  });
  return serReagent(u);
};

// ═══════════════════════════ Reference standards ═══════════════════════════

type RefStdRow = Prisma.ReferenceStandardGetPayload<{ include: { issuances: true } }>;
const serRefStd = (r: RefStdRow | Prisma.ReferenceStandardGetPayload<object>) => ({
  id: r.id, code: r.code, name: r.name, source: r.source, lot_no: r.lotNo, potency: r.potency,
  quantity: r.quantity, unit: r.unit, received_at: r.receivedAt, expiry_at: r.expiryAt, status: r.status,
  storage: r.storage, expired: isExpired(r.expiryAt), released_by_id: r.releasedById, released_at: r.releasedAt,
  created_by_id: r.createdById, created_at: r.createdAt, updated_at: r.updatedAt,
  issuances: 'issuances' in r
    ? r.issuances.map((i) => ({ id: i.id, quantity: i.quantity, issued_to: i.issuedTo, purpose: i.purpose, issued_by_name: i.issuedByName, issued_at: i.issuedAt }))
    : undefined,
});

const getRefStd = async (id: string) => {
  const r = await prisma.referenceStandard.findFirst({ where: { id, isDeleted: false } });
  if (!r) throw NotFound('Reference standard not found');
  return r;
};

export const listRefStds = async (q: ListQuery) => {
  const where: Prisma.ReferenceStandardWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.search) where.OR = [{ name: like(q.search) }, { code: like(q.search) }, { lotNo: like(q.search) }];
  const rows = await prisma.referenceStandard.findMany({ where, orderBy: { code: 'asc' }, include: { issuances: { orderBy: { issuedAt: 'desc' } } } });
  return { data: rows.map(serRefStd) };
};

export const createRefStd = async (input: RefStdCreateInput, userId?: string) => {
  const expiryAt = future(input.expiry_at, 'EXPIRY_NOT_IN_FUTURE', 'Expiry date');
  const r = await prisma.referenceStandard.create({
    data: {
      code: await nextNumber('RS'), name: input.name, source: input.source ?? null, lotNo: input.lot_no,
      potency: input.potency, quantity: input.quantity, unit: input.unit,
      receivedAt: input.received_at ? new Date(input.received_at) : new Date(), expiryAt,
      storage: input.storage ?? null, createdById: userId ?? null,
    },
  });
  return serRefStd(r);
};

const REFSTD_MOVES: Record<string, { from: string[]; meaning: string }> = {
  RELEASED: { from: ['QUARANTINE'], meaning: 'Released for use' },
  RECALLED: { from: ['QUARANTINE', 'RELEASED'], meaning: 'Recalled' },
  DISPOSED: { from: ['QUARANTINE', 'RELEASED', 'RECALLED'], meaning: 'Disposed' },
};

export const moveRefStd = async (id: string, to: 'RELEASED' | 'RECALLED' | 'DISPOSED', sign: SignInput, userId?: string) => {
  const r = await getRefStd(id);
  const move = REFSTD_MOVES[to];
  if (!move.from.includes(r.status)) throw refuse('TRANSITION_NOT_ALLOWED', `A standard that is ${r.status.toLowerCase()} cannot be ${to.toLowerCase()}.`);
  if (to === 'RELEASED') {
    if (isExpired(r.expiryAt)) throw refuse('STANDARD_EXPIRED', 'This standard has expired and cannot be released.');
    assertOtherPerson(userId, [r.createdById], 'SOD_FOUR_EYES', 'The person who entered the standard cannot release it.');
  }
  const signer = await verifySigner(sign, userId);
  const u = await prisma.referenceStandard.update({
    where: { id },
    data: { status: to, ...(to === 'RELEASED' ? { releasedById: signer.userId, releasedAt: new Date() } : {}) },
  });
  await commitSignature({ entityType: 'ReferenceStandard', entityId: id, meaning: move.meaning, reason: sign.reason }, signer);
  return serRefStd(u);
};

/** A standard is usable when it is released and in date. */
const assertRefStdUsable = (r: { status: string; expiryAt: Date; code: string }) => {
  if (r.status !== 'RELEASED') throw refuse('STANDARD_NOT_RELEASED', `${r.code} is not released.`);
  if (isExpired(r.expiryAt)) throw refuse('STANDARD_EXPIRED', `${r.code} has expired.`);
};

export const issueRefStd = async (id: string, input: RefStdIssueInput, userId?: string) => {
  const r = await getRefStd(id);
  assertRefStdUsable(r);
  if (input.quantity > r.quantity) throw refuse('INSUFFICIENT_STOCK', `Only ${r.quantity} ${r.unit} in stock.`);
  await takeStock('referenceStandard', r, input.quantity);
  await prisma.standardIssuance.create({
    data: { referenceStandardId: id, quantity: input.quantity, issuedTo: input.issued_to, purpose: input.purpose, issuedById: userId ?? null, issuedByName: await actorName(userId) },
  });
  const u = await prisma.referenceStandard.findUniqueOrThrow({ where: { id }, include: { issuances: { orderBy: { issuedAt: 'desc' } } } });
  return serRefStd(u);
};

// ═══════════════════════════ Working standards ═══════════════════════════

type WsRow = Prisma.WorkingStandardGetPayload<{ include: { referenceStandard: true } }>;
const serWs = (w: WsRow) => ({
  id: w.id, code: w.code, name: w.name, reference_standard_id: w.referenceStandardId,
  reference_standard_code: w.referenceStandard.code, reference_standard_name: w.referenceStandard.name,
  potency: w.potency, amount_used: w.amountUsed, unit: w.referenceStandard.unit,
  prepared_by_id: w.preparedById, prepared_by_name: w.preparedByName, prepared_at: w.preparedAt,
  expiry_at: w.expiryAt, expired: isExpired(w.expiryAt), status: w.status,
  verified_by_name: w.verifiedByName, verified_at: w.verifiedAt,
});

export const listWorkingStds = async (q: ListQuery) => {
  const where: Prisma.WorkingStandardWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.search) where.OR = [{ name: like(q.search) }, { code: like(q.search) }];
  const rows = await prisma.workingStandard.findMany({ where, orderBy: { code: 'asc' }, include: { referenceStandard: true } });
  return { data: rows.map(serWs) };
};

/**
 * Prepare a working standard from a released, in-date reference standard. It
 * can never outlive its parent, and the amount used is taken from the parent's
 * stock with an issuance row.
 */
export const prepareWorkingStd = async (input: WorkingStdPrepareInput, userId?: string) => {
  const rs = await getRefStd(input.reference_standard_id);
  assertRefStdUsable(rs);
  if (input.amount > rs.quantity) throw refuse('INSUFFICIENT_STOCK', `Only ${rs.quantity} ${rs.unit} of ${rs.code} in stock.`);
  const byShelf = new Date(Date.now() + input.shelf_life_days * DAY);
  const expiryAt = byShelf.getTime() < rs.expiryAt.getTime() ? byShelf : rs.expiryAt;
  const name = await actorName(userId);
  const code = await nextNumber('WS');
  await takeStock('referenceStandard', rs, input.amount);
  await prisma.standardIssuance.create({
    data: { referenceStandardId: rs.id, quantity: input.amount, issuedTo: code, purpose: `Working standard ${code}`, issuedById: userId ?? null, issuedByName: name },
  });
  const w = await prisma.workingStandard.create({
    data: { code, name: input.name, referenceStandardId: rs.id, potency: input.potency, amountUsed: input.amount, preparedById: userId ?? null, preparedByName: name, expiryAt },
    include: { referenceStandard: true },
  });
  return serWs(w);
};

export const decideWorkingStd = async (id: string, decision: 'RELEASED' | 'REJECTED', sign: SignInput, userId?: string) => {
  const w = await prisma.workingStandard.findFirst({ where: { id, isDeleted: false } });
  if (!w) throw NotFound('Working standard not found');
  if (w.status !== 'PENDING_VERIFICATION') throw refuse('NOT_PENDING_VERIFICATION', 'This working standard has already been decided.');
  if (decision === 'RELEASED' && isExpired(w.expiryAt)) throw refuse('STANDARD_EXPIRED', 'This working standard has expired.');
  assertOtherPerson(userId, [w.preparedById], 'SOD_FOUR_EYES', 'The person who prepared the standard cannot verify or reject it.');
  const signer = await verifySigner(sign, userId);
  const u = await prisma.workingStandard.update({
    where: { id },
    data: { status: decision, verifiedById: signer.userId, verifiedByName: signer.userName, verifiedAt: new Date() },
    include: { referenceStandard: true },
  });
  await commitSignature({ entityType: 'WorkingStandard', entityId: id, meaning: decision === 'RELEASED' ? 'Verified' : 'Rejected', reason: sign.reason }, signer);
  return serWs(u);
};

// ═══════════════════════════ Solution recipes ═══════════════════════════

const serRecipe = (r: Prisma.SolutionRecipeGetPayload<object>) => ({
  id: r.id, code: r.code, name: r.name, instructions: r.instructions, shelf_life_days: r.shelfLifeDays,
  status: r.status, approved_by_id: r.approvedById, approved_at: r.approvedAt,
  created_by_id: r.createdById, updated_by_id: r.updatedById, created_at: r.createdAt, updated_at: r.updatedAt,
});

const getRecipe = async (id: string) => {
  const r = await prisma.solutionRecipe.findFirst({ where: { id, isDeleted: false } });
  if (!r) throw NotFound('Solution recipe not found');
  return r;
};

export const listRecipes = async (q: ListQuery) => {
  const where: Prisma.SolutionRecipeWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.search) where.OR = [{ name: like(q.search) }, { code: like(q.search) }];
  const rows = await prisma.solutionRecipe.findMany({ where, orderBy: { code: 'asc' } });
  return { data: rows.map(serRecipe) };
};

export const createRecipe = async (input: RecipeUpsertInput, userId?: string) => {
  const r = await prisma.solutionRecipe.create({
    data: { code: await nextNumber('SRC', { pad: 3 }), name: input.name, instructions: input.instructions, shelfLifeDays: input.shelf_life_days, createdById: userId ?? null, updatedById: userId ?? null },
  });
  return serRecipe(r);
};

export const updateRecipe = async (id: string, input: RecipeUpsertInput, userId?: string) => {
  const r = await getRecipe(id);
  if (r.status !== 'DRAFT') throw refuse('RECIPE_NOT_DRAFT', 'Only a draft recipe can be edited.');
  const u = await prisma.solutionRecipe.update({
    where: { id },
    data: { name: input.name, instructions: input.instructions, shelfLifeDays: input.shelf_life_days, updatedById: userId ?? null },
  });
  return serRecipe(u);
};

export const moveRecipe = async (id: string, to: 'APPROVED' | 'RETIRED', sign: SignInput, userId?: string) => {
  const r = await getRecipe(id);
  if (to === 'APPROVED') {
    if (r.status !== 'DRAFT') throw refuse('RECIPE_NOT_DRAFT', 'Only a draft recipe can be approved.');
    assertOtherPerson(userId, [r.createdById, r.updatedById], 'AUTHOR_CANNOT_APPROVE', 'The person who wrote or last edited the recipe cannot approve it.');
  } else if (r.status !== 'APPROVED') {
    throw refuse('RECIPE_NOT_APPROVED', 'Only an approved recipe can be retired.');
  }
  const signer = await verifySigner(sign, userId);
  const u = await prisma.solutionRecipe.update({
    where: { id },
    data: { status: to, ...(to === 'APPROVED' ? { approvedById: signer.userId, approvedAt: new Date() } : {}) },
  });
  await commitSignature({ entityType: 'SolutionRecipe', entityId: id, meaning: to === 'APPROVED' ? 'Approved' : 'Retired', reason: sign.reason }, signer);
  return serRecipe(u);
};

// ═══════════════════════════ Solutions ═══════════════════════════

type SolRow = Prisma.SolutionGetPayload<{ include: { recipe: true; reagents: { include: { reagent: true } } } }>;
const SOL_INCLUDE = { recipe: true, reagents: { include: { reagent: true } } } as const;

const serSolution = (s: SolRow) => ({
  id: s.id, code: s.code, recipe_id: s.recipeId, recipe_code: s.recipe.code, recipe_name: s.recipe.name,
  volume: s.volume, preparation_record: s.preparationRecord, prepared_by_name: s.preparedByName,
  prepared_at: s.preparedAt, expiry_at: s.expiryAt, expired: isExpired(s.expiryAt), status: s.status,
  discarded_at: s.discardedAt,
  reagents: s.reagents.map((x) => ({
    reagent_id: x.reagentId, code: x.reagent.code, name: x.reagent.name, lot_no: x.reagent.lotNo,
    quantity_used: x.quantityUsed, unit: x.reagent.unit, reagent_status: x.reagent.status,
    reagent_expired_at_preparation: isExpired(x.reagent.expiryAt, s.preparedAt),
  })),
});

export const listSolutions = async (q: ListQuery) => {
  const where: Prisma.SolutionWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.search) where.OR = [{ code: like(q.search) }, { recipe: { name: like(q.search) } }];
  const rows = await prisma.solution.findMany({ where, orderBy: { code: 'desc' }, include: SOL_INCLUDE });
  return { data: rows.map(serSolution) };
};

/**
 * Prepare a solution from an approved recipe. Every reagent lot must be in use
 * and in date; where a quantity is given it is taken from that lot's stock.
 */
export const prepareSolution = async (input: SolutionPrepareInput, userId?: string) => {
  const recipe = await getRecipe(input.recipe_id);
  if (recipe.status !== 'APPROVED') throw refuse('RECIPE_NOT_APPROVED', 'The recipe must be approved before a solution is prepared from it.');

  const ids = input.reagents.map((r) => r.reagent_id);
  if (new Set(ids).size !== ids.length) throw refuse('DUPLICATE_REAGENT', 'Each reagent lot can be listed once.');
  const lots = await prisma.reagent.findMany({ where: { id: { in: ids }, isDeleted: false } });
  for (const item of input.reagents) {
    const lot = lots.find((l) => l.id === item.reagent_id);
    if (!lot) throw NotFound('Reagent not found');
    if (lot.status !== 'IN_USE') throw refuse('REAGENT_NOT_IN_USE', `${lot.code} is not released for use.`);
    if (isExpired(lot.expiryAt)) throw refuse('REAGENT_EXPIRED', `${lot.code} has expired.`);
    if (item.quantity_used && item.quantity_used > lot.quantity) throw refuse('INSUFFICIENT_STOCK', `Only ${lot.quantity} ${lot.unit} of ${lot.code} in stock.`);
  }

  for (const item of input.reagents) {
    if (!item.quantity_used) continue;
    const lot = lots.find((l) => l.id === item.reagent_id)!;
    const left = await takeStock('reagent', lot, item.quantity_used);
    if (left === 0) await prisma.reagent.update({ where: { id: lot.id }, data: { status: 'CONSUMED' } });
  }

  const s = await prisma.solution.create({
    data: {
      code: await nextNumber('SOL'), recipeId: recipe.id, volume: input.volume, preparationRecord: input.preparation_record,
      preparedById: userId ?? null, preparedByName: await actorName(userId),
      expiryAt: new Date(Date.now() + recipe.shelfLifeDays * DAY),
      reagents: { create: input.reagents.map((r) => ({ reagentId: r.reagent_id, quantityUsed: r.quantity_used ?? null })) },
    },
    include: SOL_INCLUDE,
  });
  return serSolution(s);
};

export const discardSolution = async (id: string, userId?: string) => {
  const s = await prisma.solution.findFirst({ where: { id, isDeleted: false } });
  if (!s) throw NotFound('Solution not found');
  if (s.status !== 'IN_USE') throw refuse('ALREADY_DISCARDED', 'This solution has already been discarded.');
  const u = await prisma.solution.update({ where: { id }, data: { status: 'DISCARDED', discardedById: userId ?? null, discardedAt: new Date() }, include: SOL_INCLUDE });
  return serSolution(u);
};

// ═══════════════════════════ Columns ═══════════════════════════

type ColRow = Prisma.LabColumnGetPayload<{ include: { methods: { include: { method: true } }; events: true } }>;
const COL_INCLUDE = { methods: { include: { method: true } }, events: { orderBy: { occurredAt: 'desc' as const } } };

const serColumn = (c: ColRow) => ({
  id: c.id, code: c.code, chemistry: c.chemistry, dimensions: c.dimensions, serial_no: c.serialNo,
  manufacturer: c.manufacturer, status: c.status, injections: c.injections, max_injections: c.maxInjections,
  life_used_pct: c.maxInjections ? Math.round((c.injections / c.maxInjections) * 1000) / 10 : 0,
  methods: c.methods.map((m) => ({ id: m.methodId, code: m.method.code, name: m.method.name })),
  events: c.events.map((e) => ({ id: e.id, event: e.event, by_name: e.byName, occurred_at: e.occurredAt })),
  created_at: c.createdAt, updated_at: c.updatedAt,
});

export const listColumns = async (q: ListQuery) => {
  const where: Prisma.LabColumnWhereInput = { isDeleted: false };
  if (q.status) where.status = q.status;
  if (q.search) where.OR = [{ code: like(q.search) }, { chemistry: like(q.search) }, { serialNo: like(q.search) }];
  const rows = await prisma.labColumn.findMany({ where, orderBy: { code: 'asc' }, include: COL_INCLUDE });
  return { data: rows.map(serColumn) };
};

export const createColumn = async (input: ColumnCreateInput, userId?: string) => {
  const methodIds = [...new Set(input.method_ids ?? [])];
  if (methodIds.length) {
    const found = await prisma.testMethod.count({ where: { id: { in: methodIds }, isDeleted: false } });
    if (found !== methodIds.length) throw refuse('METHOD_NOT_FOUND', 'One of the selected methods does not exist.');
  }
  const dup = await prisma.labColumn.findFirst({ where: { serialNo: input.serial_no, isDeleted: false } });
  if (dup) throw refuse('DUPLICATE_SERIAL', `Serial number ${input.serial_no} is already registered as ${dup.code}.`, 409);
  const c = await prisma.labColumn.create({
    data: {
      code: await nextNumber('COL'), chemistry: input.chemistry, dimensions: input.dimensions ?? null, serialNo: input.serial_no,
      manufacturer: input.manufacturer ?? null, maxInjections: input.max_injections, createdById: userId ?? null,
      methods: { create: methodIds.map((methodId) => ({ methodId })) },
      events: { create: { event: 'Received and qualified', byId: userId ?? null, byName: await actorName(userId) } },
    },
    include: COL_INCLUDE,
  });
  return serColumn(c);
};

/**
 * Manual status change. A retired column is final. A column in use is released
 * by the test that holds it, never by hand.
 */
export const setColumnStatus = async (id: string, input: ColumnStatusInput, userId?: string) => {
  const c = await prisma.labColumn.findFirst({ where: { id, isDeleted: false } });
  if (!c) throw NotFound('Column not found');
  if (c.status === 'RETIRED') throw refuse('COLUMN_RETIRED', 'A retired column cannot be brought back.');
  if (c.status === input.status) throw refuse('NO_CHANGES', `The column is already ${input.status.toLowerCase()}.`);
  if (c.status === 'IN_USE' && input.status !== 'RETIRED') throw refuse('COLUMN_IN_USE', 'The column is in use on a test. It becomes available when the result is submitted.');
  const signer = await verifySigner(input, userId);
  const label = { AVAILABLE: 'Made available', QUARANTINED: 'Quarantined', RETIRED: 'Retired' }[input.status];
  const u = await prisma.labColumn.update({
    where: { id },
    data: { status: input.status, events: { create: { event: label, byId: signer.userId, byName: signer.userName } } },
    include: COL_INCLUDE,
  });
  await commitSignature({ entityType: 'LabColumn', entityId: id, meaning: label, reason: input.reason }, signer);
  return serColumn(u);
};

// ═══════════════════════════ Analyst authorisation ═══════════════════════════

type AuthRow = Prisma.AnalystAuthorisationGetPayload<{ include: { method: true } }>;
/** AUTHORISED past its valid-until date reads as EXPIRED. */
export const effectiveAuthStatus = (a: { status: string; validUntil: Date }) =>
  a.status === 'AUTHORISED' && isExpired(a.validUntil) ? 'EXPIRED' : a.status;

const serAuth = (a: AuthRow) => ({
  id: a.id, user_id: a.userId, user_name: a.userName, method_id: a.methodId, method_code: a.method.code,
  method_name: a.method.name, status: effectiveAuthStatus(a), authorised_at: a.authorisedAt,
  valid_until: a.validUntil, granted_by_name: a.grantedByName, revoked_at: a.revokedAt,
  days_left: Math.ceil((a.validUntil.getTime() - Date.now()) / DAY),
});

export const listAuthorisations = async (q: AuthorisationListQuery) => {
  const where: Prisma.AnalystAuthorisationWhereInput = {};
  if (q.user_id) where.userId = q.user_id;
  if (q.method_id) where.methodId = q.method_id;
  const rows = await prisma.analystAuthorisation.findMany({ where, include: { method: true }, orderBy: [{ userName: 'asc' }, { validUntil: 'asc' }] });
  return { data: rows.map(serAuth) };
};

/** Grant or renew: one record per analyst and method. */
export const grantAuthorisation = async (input: AuthorisationGrantInput, userId?: string) => {
  const [user, method] = await Promise.all([
    prisma.user.findUnique({ where: { id: input.user_id }, select: { id: true, name: true, isActive: true } }),
    prisma.testMethod.findFirst({ where: { id: input.method_id, isDeleted: false } }),
  ]);
  if (!user || !user.isActive) throw refuse('USER_NOT_ACTIVE', 'Choose an active user.');
  if (!method) throw NotFound('Method not found');
  if (!method.isActive) throw refuse('METHOD_NOT_ACTIVE', `${method.code} is not active.`);
  assertOtherPerson(userId, [user.id], 'SOD_SELF_AUTHORISATION', 'You cannot authorise yourself.');
  const signer = await verifySigner(input, userId);
  const now = new Date();
  const validUntil = new Date(now);
  validUntil.setMonth(validUntil.getMonth() + input.months);
  const data = { status: 'AUTHORISED', userName: user.name, authorisedAt: now, validUntil, grantedById: signer.userId, grantedByName: signer.userName, revokedById: null, revokedAt: null };
  const a = await prisma.analystAuthorisation.upsert({
    where: { userId_methodId: { userId: user.id, methodId: method.id } },
    create: { userId: user.id, methodId: method.id, ...data },
    update: data,
    include: { method: true },
  });
  await commitSignature({ entityType: 'AnalystAuthorisation', entityId: a.id, meaning: 'Authorised', reason: input.reason }, signer);
  return serAuth(a);
};

export const revokeAuthorisation = async (id: string, sign: SignInput, userId?: string) => {
  const a = await prisma.analystAuthorisation.findUnique({ where: { id } });
  if (!a) throw NotFound('Authorisation not found');
  if (a.status === 'REVOKED') throw refuse('ALREADY_REVOKED', 'This authorisation is already revoked.');
  const signer = await verifySigner(sign, userId);
  const u = await prisma.analystAuthorisation.update({ where: { id }, data: { status: 'REVOKED', revokedById: signer.userId, revokedAt: new Date() }, include: { method: true } });
  await commitSignature({ entityType: 'AnalystAuthorisation', entityId: id, meaning: 'Revoked', reason: sign.reason }, signer);
  return serAuth(u);
};

/**
 * Gate used by test assignment and test start: is this analyst authorised for
 * this method today?
 */
export const assertAnalystAuthorised = async (userId: string, methodId: string): Promise<void> => {
  const a = await prisma.analystAuthorisation.findUnique({ where: { userId_methodId: { userId, methodId } } });
  if (!a || effectiveAuthStatus(a) !== 'AUTHORISED') {
    throw refuse('ANALYST_NOT_AUTHORISED', 'The analyst is not currently authorised for this method.', 403);
  }
};

// ═══════════════════════════ Readiness overview ═══════════════════════════

/** Counts behind the lab-resources overview: what is expired, expiring or waiting. */
export const getOverview = async () => {
  const now = new Date();
  const soon = new Date(now.getTime() + 30 * DAY);
  const [reagents, refStds, workingStds, solutions, columns, auths] = await Promise.all([
    prisma.reagent.findMany({ where: { isDeleted: false, status: { in: ['QUARANTINE', 'IN_USE'] } }, select: { status: true, expiryAt: true } }),
    prisma.referenceStandard.findMany({ where: { isDeleted: false, status: { in: ['QUARANTINE', 'RELEASED'] } }, select: { status: true, expiryAt: true } }),
    prisma.workingStandard.findMany({ where: { isDeleted: false, status: { in: ['PENDING_VERIFICATION', 'RELEASED'] } }, select: { status: true, expiryAt: true } }),
    prisma.solution.findMany({ where: { isDeleted: false, status: 'IN_USE' }, select: { expiryAt: true } }),
    prisma.labColumn.findMany({ where: { isDeleted: false, status: { not: 'RETIRED' } }, select: { status: true, injections: true, maxInjections: true } }),
    prisma.analystAuthorisation.findMany({ where: { status: 'AUTHORISED' }, select: { validUntil: true } }),
  ]);
  const tally = (rows: Array<{ expiryAt: Date }>) => ({
    total: rows.length,
    expired: rows.filter((r) => r.expiryAt < now).length,
    expiring_30d: rows.filter((r) => r.expiryAt >= now && r.expiryAt <= soon).length,
  });
  return {
    reagents: { ...tally(reagents), in_quarantine: reagents.filter((r) => r.status === 'QUARANTINE').length },
    reference_standards: { ...tally(refStds), in_quarantine: refStds.filter((r) => r.status === 'QUARANTINE').length },
    working_standards: { ...tally(workingStds), pending_verification: workingStds.filter((r) => r.status === 'PENDING_VERIFICATION').length },
    solutions: tally(solutions),
    columns: {
      total: columns.length,
      in_use: columns.filter((c) => c.status === 'IN_USE').length,
      quarantined: columns.filter((c) => c.status === 'QUARANTINED').length,
      near_end_of_life: columns.filter((c) => c.injections >= c.maxInjections * 0.8).length,
    },
    authorisations: {
      total: auths.length,
      expired: auths.filter((a) => a.validUntil < now).length,
      expiring_30d: auths.filter((a) => a.validUntil >= now && a.validUntil <= soon).length,
    },
  };
};
