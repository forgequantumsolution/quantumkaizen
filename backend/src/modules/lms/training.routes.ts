/**
 * Training management, mounted at /api/lms/manage from lms.routes.ts (licensed
 * and switched with the Training module; `requireAuth` is already applied).
 * Uses the existing `lms_*` permissions. Until migration
 * 20261230100000_lms_training_management is applied, every route answers 503.
 */
import { Router, type Request } from 'express';
import type { z } from 'zod';
import { Unauthorized } from '../../lib/httpError';
import { lookupTickets } from '../../lib/record-lookups';
import { prisma } from '../../lib/prisma';
import { validate } from '../../middleware/validate';
import { requireAnyPermission, requirePermission } from '../../middleware/permissions';
import { featureHandler } from '../../lib/feature-setup';
import { TRAINING_MIGRATION } from './training-control';
import { PERM } from './training.rules';
import * as s from './training.schema';
import * as assign from './training-assign.service';
import * as room from './training-classroom.service';
import * as people from './training-people.service';
import * as bank from './training-bank.service';
import * as plan from './training-plan.service';
import { visiblePeople } from './training-assign.service';

const router = Router();
const feature = featureHandler(TRAINING_MIGRATION);
const uid = (req: Request): string => { if (!req.user?.userId) throw Unauthorized(); return req.user.userId; };
const id = (req: Request) => req.params.id as string;
const q = <T extends z.ZodTypeAny>(_: T, req: Request) => req.query as unknown as z.infer<T>;
const ok = (fn: (req: Request) => Promise<unknown>, status = 200) => feature(async (req, res) => res.status(status).json(await fn(req)));
const P = (...keys: (keyof typeof PERM)[]) => (keys.length === 1 ? requirePermission(PERM[keys[0]]) : requireAnyPermission(...keys.map((k) => PERM[k])));
const idP = validate(s.IdParam, 'params');
const itemP = validate(s.ItemParam, 'params');
const body = (schema: z.ZodTypeAny) => validate(schema);
const query = (schema: z.ZodTypeAny) => validate(schema, 'query');

// ── Mine (anyone who takes training) ──
router.get('/my/todo', P('my'), ok((r) => people.myTodo(uid(r))));
router.post('/jobs/assignments/:id/accept', P('my'), idP, body(s.Signed), ok((r) => people.acceptJob(id(r), r.body, uid(r))));

// ── Assignment register ──
router.get('/assignments', P('assignments'), query(s.RegisterQuery), ok((r) => assign.register(q(s.RegisterQuery, r), uid(r))));
router.post('/assignments/extend', P('assign'), body(s.BulkExtend), ok((r) => assign.extendMany(r.body, uid(r))));
router.get('/assignments/:id', P('assignments'), idP, ok((r) => assign.assignmentHistory(id(r), uid(r))));
router.post('/assignments/:id/waive', P('assign'), idP, body(s.Signed), ok((r) => assign.waive(id(r), r.body, uid(r))));
router.post('/assignments/:id/extend', P('assign'), idP, body(s.Extend), ok((r) => assign.extend(id(r), r.body, uid(r))));
router.post('/assignments/:id/attempt', P('assign'), idP, body(s.Reason), ok((r) => assign.extraAttempt(id(r), r.body.reason, uid(r))));
router.post('/assignments/:id/retrain', P('assign'), idP, body(s.Retrain), ok((r) => assign.retrain(id(r), r.body, uid(r))));

// ── Classroom ──
router.get('/trainers', P('sessions'), ok(() => room.listTrainers()));
router.post('/trainers', P('runSessions'), body(s.TrainerBody), ok((r) => room.createTrainer(r.body, uid(r)), 201));
router.put('/trainers/:id', P('runSessions'), idP, body(s.TrainerBody), ok((r) => room.updateTrainer(id(r), r.body, uid(r))));
router.post('/trainers/:id/approve', P('setUp'), idP, body(s.Signed), ok((r) => room.approveTrainer(id(r), r.body, uid(r))));
router.post('/trainers/:id/suspend', P('setUp'), idP, body(s.Reason), ok((r) => room.suspendTrainer(id(r), r.body.reason)));
router.get('/sessions', P('sessions'), query(s.SessionQuery), ok((r) => room.listSessions(q(s.SessionQuery, r))));
router.post('/sessions', P('runSessions'), body(s.SessionCreate), ok((r) => room.createSession(r.body, uid(r)), 201));
router.get('/sessions/:id', P('my', 'sessions'), idP, ok((r) => room.getSession(id(r), uid(r))));
router.put('/sessions/:id', P('runSessions'), idP, body(s.SessionUpdate), ok((r) => room.updateSession(id(r), r.body, uid(r))));
router.post('/sessions/:id/cancel', P('runSessions'), idP, body(s.Reason), ok((r) => room.cancelSession(id(r), r.body.reason)));
router.post('/sessions/:id/people', P('runSessions'), idP, body(s.AddPeople), ok((r) => room.addPeople(id(r), r.body, uid(r))));
router.delete('/sessions/:id/people/:itemId', P('runSessions'), itemP, ok((r) => room.removePerson(id(r), r.params.itemId as string)));
router.put('/sessions/:id/attendance', P('runSessions'), idP, body(s.Attendance), ok((r) => room.markAttendance(id(r), r.body, uid(r))));
router.post('/sessions/:id/close', P('runSessions'), idP, body(s.Signed), ok((r) => room.closeSession(id(r), r.body, uid(r))));
router.post('/sessions/:id/feedback', P('my'), idP, body(s.Feedback), ok((r) => room.giveFeedback(id(r), r.body, uid(r))));

// ── Training done elsewhere ──
router.get('/external', P('assignments'), ok((r) => room.listExternal(uid(r))));
router.post('/external', P('my', 'assign'), body(s.ExternalRecord), ok((r) => room.addExternal(r.body, uid(r)), 201));
router.post('/external/:id/decide', P('assign'), idP, body(s.Decision), ok((r) => room.decideExternal(id(r), r.body, uid(r))));

// ── People: the service checks whose file it is ──
router.get('/people', P('my', 'report'), query(s.PeopleQuery), ok((r) => people.listPeople(q(s.PeopleQuery, r), uid(r))));
router.get('/people/:id/file', P('my', 'report'), idP, ok((r) => people.trainingFile(id(r), uid(r))));
router.get('/jobs', P('assignments'), ok(() => people.listJobs()));
router.post('/jobs', P('setUp'), body(s.JobBody), ok((r) => people.createJob(r.body, uid(r)), 201));
router.get('/jobs/:id', P('my', 'assignments'), idP, ok((r) => people.getJob(id(r), uid(r))));
router.put('/jobs/:id', P('setUp'), idP, body(s.JobBody), ok((r) => people.updateJob(id(r), r.body, uid(r))));
router.post('/jobs/:id/versions', P('setUp'), idP, ok((r) => people.newJobVersion(id(r), uid(r)), 201));
router.post('/jobs/:id/approve', P('setUp'), idP, body(s.Signed), ok((r) => people.approveJob(id(r), r.body, uid(r))));
router.post('/jobs/:id/retire', P('setUp'), idP, body(s.Reason), ok((r) => people.retireJob(id(r), r.body.reason, uid(r))));
router.post('/jobs/:id/assign', P('assign'), idP, body(s.AddPeople), ok((r) => people.assignJob(id(r), r.body.user_ids, uid(r))));
router.post('/jobs/assignments/:id/end', P('assign'), idP, body(s.Reason), ok((r) => people.endJob(id(r), r.body.reason, uid(r))));
router.get('/induction-templates', P('assignments'), ok(() => people.listTemplates()));
router.post('/induction-templates', P('setUp'), body(s.TemplateBody), ok((r) => people.saveTemplate(null, r.body, uid(r)), 201));
router.put('/induction-templates/:id', P('setUp'), idP, body(s.TemplateBody), ok((r) => people.saveTemplate(id(r), r.body, uid(r))));
router.get('/inductions', P('assignments'), ok((r) => people.listInductions(uid(r))));
router.post('/inductions', P('assign'), body(s.InductionStart), ok((r) => people.startInduction(r.body, uid(r)), 201));
router.get('/inductions/:id', P('my', 'assignments'), idP, ok((r) => people.getInduction(id(r), uid(r))));
router.post('/inductions/:id/items/:itemId/done', P('assign'), itemP, body(s.ItemDone), ok((r) => people.conductItem(id(r), r.params.itemId as string, r.body.remarks, uid(r))));
router.post('/inductions/:id/acknowledge', P('my'), idP, ok((r) => people.acknowledgeItems(id(r), uid(r))));
router.post('/inductions/:id/complete', P('assign'), idP, body(s.Signed), ok((r) => people.completeInduction(id(r), r.body, uid(r))));

// ── Question bank ──
router.get('/bank', P('bank'), query(s.BankQuery), ok((r) => bank.listBank(q(s.BankQuery, r))));
router.post('/bank', P('writeBank'), body(s.BankBody), ok((r) => bank.createQuestion(r.body, uid(r)), 201));
router.post('/bank/import', P('writeBank'), body(s.BankImport), ok((r) => bank.importToExam(r.body)));
router.put('/bank/:id', P('writeBank'), idP, body(s.BankBody), ok((r) => bank.updateQuestion(id(r), r.body, uid(r))));
router.post('/bank/:id/approve', P('writeBank'), idP, ok((r) => bank.approveQuestion(id(r), uid(r))));
router.post('/bank/:id/retire', P('writeBank'), idP, ok((r) => bank.retireQuestion(id(r))));

// ── Requests, annual plan, effectiveness, course rules ──
router.get('/needs', P('my', 'assignments'), query(s.NeedQuery), ok((r) => plan.listNeeds(q(s.NeedQuery, r), uid(r))));
router.post('/needs', P('my', 'assign'), body(s.NeedBody), ok((r) => plan.createNeed(r.body, uid(r)), 201));
router.post('/needs/:id/decide', P('assign'), idP, body(s.NeedDecision), ok((r) => plan.decideNeed(id(r), r.body, uid(r))));
router.post('/needs/:id/close', P('assign'), idP, ok((r) => plan.closeNeed(id(r))));
router.get('/plans', P('assignments'), ok(() => plan.listPlans()));
router.post('/plans', P('setUp'), body(s.PlanBody), ok((r) => plan.createPlan(r.body, uid(r)), 201));
router.get('/plans/:id', P('assignments'), idP, ok((r) => plan.getPlan(id(r))));
router.post('/plans/:id/items', P('setUp'), idP, body(s.PlanItemBody), ok((r) => plan.addPlanItem(id(r), r.body), 201));
router.patch('/plans/:id/items/:itemId', P('setUp'), itemP, body(s.PlanItemPatch), ok((r) => plan.updatePlanItem(id(r), r.params.itemId as string, r.body)));
router.delete('/plans/:id/items/:itemId', P('setUp'), itemP, ok((r) => plan.removePlanItem(id(r), r.params.itemId as string)));
router.post('/plans/:id/approve', P('setUp'), idP, body(s.Signed), ok((r) => plan.approvePlan(id(r), r.body, uid(r))));
router.post('/plans/:id/close', P('setUp'), idP, ok((r) => plan.closePlan(id(r))));
router.get('/checks', P('my', 'report', 'assign'), query(s.CheckQuery), ok((r) => plan.listChecks(q(s.CheckQuery, r), uid(r))));
router.post('/checks/:id/result', P('my', 'assign'), idP, body(s.CheckResult), ok((r) => plan.recordCheck(id(r), r.body, uid(r))));
router.get('/course-rules', P('assignments'), ok(() => plan.listRules()));
router.put('/course-rules/:id', P('setUp'), idP, body(s.RuleBody), ok((r) => plan.saveRule(id(r), r.body, uid(r))));

// ── Pickers ──
const term = (r: Request) => (typeof r.query.q === 'string' && r.query.q ? r.query.q : undefined);
router.get('/lookups/users', P('my', 'assignments'), query(s.LookupQuery), ok(async (r) => {
  const allowed = await visiblePeople(uid(r));
  const has = term(r) ? { contains: term(r)!, mode: 'insensitive' as const } : null;
  const rows = await prisma.user.findMany({
    where: { isActive: true, ...(allowed ? { id: { in: allowed } } : {}), ...(has ? { OR: [{ name: has }, { employeeId: has }] } : {}) },
    orderBy: { name: 'asc' }, take: 5000, select: { id: true, name: true, employeeId: true, designation: true, departmentId: true, department: { select: { name: true } } },
  });
  return { available: true, data: rows.map((u) => ({ id: u.id, name: u.name, employee_id: u.employeeId, designation: u.designation, department_id: u.departmentId, department: u.department?.name ?? null })) };
}));
router.get('/lookups/departments', P('my', 'assignments'), ok(async () => ({ available: true, data: await prisma.department.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } }) })));
router.get('/lookups/curricula', P('assignments'), ok(async () => ({ available: true, data: await prisma.lmsCurriculum.findMany({ where: { isDeleted: false, isActive: true }, orderBy: { title: 'asc' }, select: { id: true, code: true, title: true } }) })));
router.get('/lookups/tickets', P('my', 'assignments'), query(s.LookupQuery), ok((r) => lookupTickets(uid(r), term(r))));
router.get('/lookups/courses', P('my', 'assignments'), query(s.LookupQuery), ok(async (r) => {
  const has = term(r) ? { contains: term(r)!, mode: 'insensitive' as const } : null;
  const rows = await prisma.lmsCourse.findMany({ where: { status: 'PUBLISHED', isLatestVersion: true, isDeleted: false, ...(has ? { OR: [{ title: has }, { code: has }] } : {}) }, orderBy: { title: 'asc' }, take: 2000, select: { id: true, code: true, title: true, type: true } });
  return { available: true, data: rows };
}));

export default router;
