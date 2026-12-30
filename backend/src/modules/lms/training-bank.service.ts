/** Training management, part 4: the question bank. Questions are copied into an exam, so an exam never changes behind its back. */
import type { LmsBankQuestion } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequest, Conflict, NotFound } from '../../lib/httpError';
import { assertOtherPerson, nextNumber } from '../../lib/lims-kit';
import { userNames } from '../../lib/record-lookups';
import { questionFault } from './training.rules';
import type { BankBody, BankImport, BankQuery, In } from './training.schema';

type Option = { text: string; is_correct: boolean };
const out = (q: LmsBankQuestion, names: Map<string, string>) => ({
  id: q.id, question_no: q.questionNo, topic: q.topic, difficulty: q.difficulty, type: q.type, prompt: q.prompt, points: q.points, explanation: q.explanation, options: q.options as unknown as Option[], status: q.status, times_used: q.timesUsed,
  created_by_id: q.createdById, created_by_name: q.createdById ? names.get(q.createdById) ?? null : null, approved_by_name: q.approvedById ? names.get(q.approvedById) ?? null : null, approved_at: q.approvedAt,
});
const row = async (id: string) => {
  const q = await prisma.lmsBankQuestion.findUnique({ where: { id } });
  if (!q) throw NotFound('Question not found');
  return q;
};

export const listBank = async (f: In<typeof BankQuery>) => {
  const [rows, topics] = await Promise.all([
    prisma.lmsBankQuestion.findMany({
      where: { ...(f.status ? { status: f.status } : { status: { not: 'RETIRED' } }), ...(f.topic ? { topic: f.topic } : {}), ...(f.difficulty ? { difficulty: f.difficulty } : {}), ...(f.q ? { OR: [{ prompt: { contains: f.q, mode: 'insensitive' } }, { questionNo: { contains: f.q, mode: 'insensitive' } }] } : {}) },
      orderBy: { createdAt: 'desc' }, take: 1000,
    }),
    prisma.lmsBankQuestion.groupBy({ by: ['topic'], _count: true, orderBy: { topic: 'asc' } }),
  ]);
  const names = await userNames(rows.flatMap((r) => [r.createdById, r.approvedById]));
  return { data: rows.map((r) => out(r, names)), topics: topics.map((t) => ({ topic: t.topic, count: t._count })) };
};

const data = (b: In<typeof BankBody>) => {
  const options = b.type === 'SHORT_TEXT' || b.type === 'LONG_TEXT' ? [] : b.options;
  const fault = questionFault({ type: b.type, options });
  if (fault) throw BadRequest(fault);
  return { topic: b.topic, difficulty: b.difficulty, type: b.type, prompt: b.prompt, points: b.points, explanation: b.explanation, options };
};
export const createQuestion = async (b: In<typeof BankBody>, actorId: string) =>
  out(await prisma.lmsBankQuestion.create({ data: { ...data(b), questionNo: await nextNumber('QB', { pad: 5 }), createdById: actorId } }), new Map());
/** Editing sends a question back for approval; the editor becomes the one who may not approve it. */
export const updateQuestion = async (id: string, b: In<typeof BankBody>, actorId: string) => {
  await row(id);
  return out(await prisma.lmsBankQuestion.update({ where: { id }, data: { ...data(b), status: 'DRAFT', approvedById: null, approvedAt: null, createdById: actorId } }), new Map());
};
export const approveQuestion = async (id: string, actorId: string) => {
  const q = await row(id);
  if (q.status !== 'DRAFT') throw Conflict('Only a draft question can be approved');
  assertOtherPerson(actorId, [q.createdById], 'OWN_QUESTION', 'You cannot approve a question that you wrote or changed last.');
  await prisma.lmsBankQuestion.update({ where: { id }, data: { status: 'APPROVED', approvedById: actorId, approvedAt: new Date() } });
  return { ok: true };
};
export const retireQuestion = async (id: string) => {
  await row(id);
  await prisma.lmsBankQuestion.update({ where: { id }, data: { status: 'RETIRED' } });
  return { ok: true };
};

export const importToExam = async (b: In<typeof BankImport>) => {
  const exam = await prisma.lmsAssessment.findFirst({ where: { id: b.assessment_id, isDeleted: false }, include: { course: { select: { status: true } }, module: { select: { course: { select: { status: true } } } }, questions: { select: { prompt: true, order: true } } } });
  if (!exam) throw NotFound('Exam not found');
  if ((exam.course ?? exam.module?.course)?.status !== 'DRAFT') throw Conflict('Questions can be added only while the course is a draft');
  const rows = await prisma.lmsBankQuestion.findMany({ where: { id: { in: b.question_ids }, status: 'APPROVED' } });
  if (rows.length !== b.question_ids.length) throw BadRequest('Only approved questions can be used in an exam');
  const present = new Set(exam.questions.map((q) => q.prompt));
  const fresh = rows.filter((q) => !present.has(q.prompt));
  let order = Math.max(-1, ...exam.questions.map((q) => q.order)) + 1;
  await prisma.$transaction(async (tx) => {
    for (const q of fresh) {
      await tx.lmsQuestion.create({
        data: { assessmentId: exam.id, type: q.type, prompt: q.prompt, points: q.points, explanation: q.explanation, order: order++, options: { create: (q.options as unknown as Option[]).map((o, i) => ({ text: o.text, isCorrect: o.is_correct, order: i })) } },
      });
      await tx.lmsBankQuestion.update({ where: { id: q.id }, data: { timesUsed: { increment: 1 } } });
    }
  });
  return { added: fresh.length, skipped: rows.length - fresh.length };
};
