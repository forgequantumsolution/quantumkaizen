/**
 * On-the-job training / task qualification, mounted at /api/lms/ojt from
 * lms.routes.ts (so it is licensed and switched with the Training module, and
 * `requireAuth` is already applied).
 *
 * Every route needs an `lms_ojt.*` permission. Until migration
 * 20261228140000_lms_on_the_job_training is applied, every route answers 503.
 */
import { Router } from 'express';
import * as ctrl from './ojt.controller';
import { validate } from '../../middleware/validate';
import { requireAnyPermission, requirePermission } from '../../middleware/permissions';
import { featureHandler } from '../../lib/feature-setup';
import { PERMISSIONS } from './ojt.rules';
import {
  AcknowledgeSchema, AssignSchema, BoardQuery, CreateRequirementSchema, CreateTaskSchema, IdParam, ListQuery, LookupQuery, MatrixQuery,
  ObservationParam, ObservationSchema, ReasonSchema, RequalifySchema, SignedSchema, TaskListQuery, TransitionSchema, UpdateRequirementSchema, UpdateTaskSchema,
} from './ojt.schema';

export const MIGRATION = '20261228140000_lms_on_the_job_training';
const h = featureHandler(MIGRATION);

const router = Router();

const P = {
  read: requirePermission(PERMISSIONS.read),
  write: requirePermission(PERMISSIONS.write),
  train: requirePermission(PERMISSIONS.train),
  report: requirePermission(PERMISSIONS.report),
  /** The queue serves trainers and assessors. */
  queue: requireAnyPermission(PERMISSIONS.train, PERMISSIONS.assess),
};
const idParam = validate(IdParam, 'params');
const lookup = validate(LookupQuery, 'query');

// Views
router.get('/my', P.read, h(ctrl.my));
router.get('/queue', P.queue, h(ctrl.queue));
router.get('/matrix', P.report, validate(MatrixQuery, 'query'), h(ctrl.matrix));
router.get('/board', P.report, validate(BoardQuery, 'query'), h(ctrl.board));

// Pickers
router.get('/lookups/users', P.read, lookup, h(ctrl.users));
router.get('/lookups/courses', P.read, lookup, h(ctrl.courses));
router.get('/lookups/documents', P.read, lookup, h(ctrl.documents));
router.get('/lookups/roles', P.read, lookup, h(ctrl.roles));
router.get('/lookups/departments', P.read, lookup, h(ctrl.departments));
router.get('/lookups/tasks', P.read, lookup, h(ctrl.tasks));

// Task catalogue
router.get('/tasks', P.read, validate(TaskListQuery, 'query'), h(ctrl.listTasks));
router.post('/tasks', P.write, validate(CreateTaskSchema), h(ctrl.createTask));
router.get('/tasks/:id', P.read, idParam, h(ctrl.getTask));
router.put('/tasks/:id', P.write, idParam, validate(UpdateTaskSchema), h(ctrl.updateTask));
router.post('/tasks/:id/publish', P.write, idParam, validate(SignedSchema), h(ctrl.publishTask));
router.post('/tasks/:id/versions', P.write, idParam, h(ctrl.newTaskVersion));
router.post('/tasks/:id/retire', P.write, idParam, validate(ReasonSchema), h(ctrl.retireTask));

// Who must qualify (training matrix)
router.get('/requirements', P.report, h(ctrl.listRequirements));
router.post('/requirements', P.write, validate(CreateRequirementSchema), h(ctrl.createRequirement));
router.put('/requirements/:id', P.write, idParam, validate(UpdateRequirementSchema), h(ctrl.updateRequirement));
router.post('/requirements/apply', P.write, h(ctrl.applyRequirements));

// Qualification records. A person always reaches their own record; another
// person's record needs a train, assess, write or report permission and the
// site (checked in the service). The permission for each move is checked in
// the service, by the move.
router.get('/qualifications', P.report, validate(ListQuery, 'query'), h(ctrl.list));
router.get('/qualifications/export', P.report, validate(ListQuery, 'query'), h(ctrl.exportRows));
router.post('/qualifications', P.write, validate(AssignSchema), h(ctrl.assign));
router.get('/qualifications/:id', P.read, idParam, h(ctrl.get));
router.post('/qualifications/:id/transition', P.read, idParam, validate(TransitionSchema), h(ctrl.transition));
router.post('/qualifications/:id/observations', P.train, idParam, validate(ObservationSchema), h(ctrl.recordObservation));
router.post('/qualifications/:id/observations/:obsId/acknowledge', P.read, validate(ObservationParam, 'params'), validate(AcknowledgeSchema), h(ctrl.acknowledgeObservation));
router.post('/qualifications/:id/requalify', P.read, idParam, validate(RequalifySchema), h(ctrl.requalify));
router.get('/qualifications/:id/signatures', P.read, idParam, h(ctrl.signatures));
router.get('/qualifications/:id/history', P.read, idParam, h(ctrl.history));

export default router;
