/**
 * LIMS 3.0 — instrument logbook. One line for every use, cleaning, maintenance,
 * calibration and breakdown, in time order. Use by a test is written
 * automatically when the instrument is bound to the test; lines are never
 * edited or deleted.
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { actorName, refuse } from '../../lib/lims-kit';

export const LOG_KINDS = ['USE', 'CLEANING', 'MAINTENANCE', 'CALIBRATION', 'BREAKDOWN', 'OTHER'] as const;
export const ListSchema = z.object({ equipment_id: z.string().min(1), kind: z.enum(LOG_KINDS).optional(), limit: z.coerce.number().int().min(1).max(1000).optional() });
export const CreateSchema = z.object({
  equipment_id: z.string().min(1),
  kind: z.enum(LOG_KINDS),
  description: z.string().trim().min(5).max(1000),
  reference: z.string().trim().max(80).optional().nullable(),
  started_at: z.string().optional().nullable(),
  ended_at: z.string().optional().nullable(),
});

type Row = Awaited<ReturnType<typeof prisma.equipmentLog.findFirstOrThrow>>;
const serialize = (l: Row) => ({ id: l.id, equipment_id: l.equipmentId, kind: l.kind, description: l.description, reference: l.reference, sample_test_id: l.sampleTestId, started_at: l.startedAt, ended_at: l.endedAt, by: l.byName, created_at: l.createdAt });

export const list = async (q: z.infer<typeof ListSchema>) => {
  const rows = await prisma.equipmentLog.findMany({ where: { equipmentId: q.equipment_id, kind: q.kind }, orderBy: { startedAt: 'desc' }, take: q.limit ?? 300 });
  return { data: rows.map(serialize) };
};

export const create = async (input: z.infer<typeof CreateSchema>, userId?: string) => {
  if (!(await prisma.equipment.findUnique({ where: { id: input.equipment_id }, select: { id: true } }))) throw NotFound('Instrument not found');
  const startedAt = input.started_at ? new Date(input.started_at) : new Date();
  const endedAt = input.ended_at ? new Date(input.ended_at) : null;
  if (Number.isNaN(startedAt.getTime()) || (endedAt && Number.isNaN(endedAt.getTime()))) throw refuse('DATE_INVALID', 'The date is not valid.');
  if (startedAt.getTime() > Date.now() + 5 * 60_000) throw refuse('DATE_IN_FUTURE', 'A logbook entry cannot be dated in the future.');
  if (endedAt && endedAt < startedAt) throw refuse('END_BEFORE_START', 'The end time is before the start time.');
  const l = await prisma.equipmentLog.create({ data: { equipmentId: input.equipment_id, kind: input.kind, description: input.description, reference: input.reference ?? null, startedAt, endedAt, byId: userId ?? null, byName: await actorName(userId) } });
  return serialize(l);
};

/** Written when an instrument is first bound to a test. One line per test and instrument. */
export const logTestUse = async (equipmentId: string, test: { id: string; testName: string; sampleNumber?: string | null }, userId?: string) => {
  if (await prisma.equipmentLog.findFirst({ where: { equipmentId, sampleTestId: test.id, kind: 'USE' }, select: { id: true } })) return;
  await prisma.equipmentLog.create({ data: { equipmentId, kind: 'USE', description: `Used for ${test.testName}`, reference: test.sampleNumber ?? null, sampleTestId: test.id, byId: userId ?? null, byName: await actorName(userId) } });
};
