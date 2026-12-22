/**
 * LIMS 3.0 — calculation formulas.
 *
 * A formula version is written as a draft, approved with an e-signature by a
 * second person, and never edited afterwards: a change is a new version, and
 * approving it retires the version before it. Results keep the version used.
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { actorName, assertOtherPerson, commitSignature, refuse, verifySigner } from '../../lib/lims-kit';
import { CALC_KINDS, CALC_KIND_LIST, CalcError, ROUNDING_RULE, cleanConstants, type CalcKind, type FormulaVersion } from '../../lib/lims-calc';

const KINDS = Object.keys(CALC_KINDS) as [CalcKind, ...CalcKind[]];
const Signature = { credential: z.string().optional().nullable(), reason: z.string().optional().nullable() };

export const ListSchema = z.object({ status: z.enum(['DRAFT', 'APPROVED', 'RETIRED']).optional(), method_id: z.string().optional() });
export const CreateSchema = z.object({
  kind: z.enum(KINDS),
  name: z.string().trim().min(3).max(120).optional(),
  constants: z.record(z.number()).optional(),
  method_ids: z.array(z.string().min(1)).max(200).optional(),
  change_note: z.string().trim().min(10, 'Describe the change in at least 10 characters').max(500),
});
export const SignSchema = z.object(Signature);

type Row = Awaited<ReturnType<typeof prisma.calcFormula.findFirstOrThrow>>;
const serialize = (f: Row) => ({
  id: f.id, code: f.code, version: f.version, kind: f.kind, name: f.name, status: f.status,
  constants: f.constants as Record<string, number>, method_ids: f.methodIds, change_note: f.changeNote,
  authored_by: f.authoredByName, authored_by_id: f.authoredById, approved_by: f.approvedByName, approved_at: f.approvedAt,
  retired_at: f.retiredAt, created_at: f.createdAt,
  equation: CALC_KINDS[f.kind as CalcKind]?.equation ?? null, reference: CALC_KINDS[f.kind as CalcKind]?.reference ?? null,
});

/** What the entry form for each kind of calculation looks like. */
export const kinds = () => ({ rounding_rule: ROUNDING_RULE, data: CALC_KIND_LIST });

export const list = async (q: z.infer<typeof ListSchema>) => {
  const rows = await prisma.calcFormula.findMany({
    where: { status: q.status, ...(q.method_id ? { methodIds: { has: q.method_id } } : {}) },
    orderBy: [{ code: 'asc' }, { version: 'desc' }],
  });
  return { data: rows.map(serialize) };
};

export const get = async (id: string) => {
  const f = await prisma.calcFormula.findUnique({ where: { id } });
  if (!f) throw NotFound('Formula not found');
  return serialize(f);
};

/** A new draft version. The first version of a kind takes the supplied code (CALC-ASSAY …). */
export const create = async (input: z.infer<typeof CreateSchema>, userId?: string) => {
  const def = CALC_KINDS[input.kind];
  let constants: Record<string, number>;
  try { constants = cleanConstants(input.kind, input.constants); } catch (e) {
    if (e instanceof CalcError) throw refuse('CONSTANT_OUT_OF_RANGE', e.message);
    throw e;
  }
  const methodIds = [...new Set(input.method_ids ?? [])];
  if (methodIds.length) {
    const found = await prisma.testMethod.count({ where: { id: { in: methodIds }, isDeleted: false } });
    if (found !== methodIds.length) throw refuse('METHOD_NOT_FOUND', 'One of the selected methods does not exist.');
  }
  if (await prisma.calcFormula.findFirst({ where: { code: def.code, status: 'DRAFT' } })) {
    throw refuse('DRAFT_EXISTS', `${def.code} already has a draft version. Approve or retire it before writing another.`);
  }
  const last = await prisma.calcFormula.findFirst({ where: { code: def.code }, orderBy: { version: 'desc' } });
  const f = await prisma.calcFormula.create({
    data: {
      code: def.code, version: (last?.version ?? 0) + 1, kind: input.kind, name: input.name ?? def.name, constants, methodIds,
      changeNote: input.change_note, authoredById: userId ?? null, authoredByName: await actorName(userId),
    },
  });
  return serialize(f);
};

/** Approve a draft (second person, e-signature). The approved version before it is retired. */
export const approve = async (id: string, input: z.infer<typeof SignSchema>, userId?: string) => {
  const f = await prisma.calcFormula.findUnique({ where: { id } });
  if (!f) throw NotFound('Formula not found');
  if (f.status !== 'DRAFT') throw refuse('FORMULA_NOT_DRAFT', `Only a draft can be approved. This version is ${f.status.toLowerCase()}.`);
  assertOtherPerson(userId, [f.authoredById], 'APPROVER_IS_AUTHOR', 'A formula must be approved by a person other than its author.');
  // Two approved formulas must never both be required for the same method.
  if (f.methodIds.length) {
    const clash = await prisma.calcFormula.findFirst({ where: { status: 'APPROVED', code: { not: f.code }, methodIds: { hasSome: f.methodIds } } });
    if (clash) throw refuse('METHOD_HAS_FORMULA', `${clash.code} v${clash.version} is already the required formula for one of these methods.`);
  }
  const signer = await verifySigner(input, userId);
  await prisma.$transaction([
    prisma.calcFormula.updateMany({ where: { code: f.code, status: 'APPROVED' }, data: { status: 'RETIRED', retiredAt: new Date() } }),
    prisma.calcFormula.update({ where: { id }, data: { status: 'APPROVED', approvedById: signer.userId, approvedByName: signer.userName, approvedAt: new Date() } }),
  ]);
  await commitSignature({ entityType: 'CalcFormula', entityId: id, meaning: 'Formula approved', reason: input.reason ?? '' }, signer);
  return get(id);
};

export const retire = async (id: string, input: z.infer<typeof SignSchema>, userId?: string) => {
  const f = await prisma.calcFormula.findUnique({ where: { id } });
  if (!f) throw NotFound('Formula not found');
  if (f.status === 'RETIRED') throw refuse('FORMULA_RETIRED', 'This version is already retired.');
  const signer = await verifySigner(input, userId);
  await prisma.calcFormula.update({ where: { id }, data: { status: 'RETIRED', retiredAt: new Date() } });
  await commitSignature({ entityType: 'CalcFormula', entityId: id, meaning: 'Formula retired', reason: input.reason ?? '' }, signer);
  return get(id);
};

/** The approved formula that MUST be used for a method, if there is one. */
export const requiredFormula = async (methodId?: string | null) =>
  methodId ? prisma.calcFormula.findFirst({ where: { status: 'APPROVED', methodIds: { has: methodId } } }) : null;

export const asVersion = (f: Row): FormulaVersion =>
  ({ id: f.id, code: f.code, name: f.name, version: f.version, kind: f.kind as CalcKind, constants: f.constants as Record<string, number> });
