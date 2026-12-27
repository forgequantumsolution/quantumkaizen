/**
 * Regulatory inspection management, mounted at /api/inspections.
 *
 * Every route needs a `reg_inspection.*` permission. Records are limited to the
 * user's sites in the service. Until migration
 * 20261228100000_inspection_management is applied, every route answers 503.
 */
import { Router } from 'express';
import * as ctrl from './inspection.controller';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { featureHandler } from '../../lib/feature-setup';
import { RecordFileUploadSchema, RecordFileWithdrawSchema } from '../../lib/record-files';
import {
  AnalyticsQuery, ChildParam, CommitmentCompleteSchema, CommitmentCreateSchema, CommitmentListQuery, CommitmentUpdateSchema, CreateSchema, DetailQuery, FileParam, IdParam,
  ListQuery, LookupQuery, ObservationResponseSchema, ObservationSchema, OutcomeSchema, ReadinessCreateSchema, ReadinessUpdateSchema, ReasonSchema, RequestCreateSchema,
  RequestUpdateSchema, SignSchema, SubmissionSchema, TransitionSchema, UpdateSchema,
} from './inspection.schema';

export const MIGRATION = '20261228100000_inspection_management';
const h = featureHandler(MIGRATION);

const router = Router();
router.use(requireAuth);

const P = {
  read: requirePermission('reg_inspection.read'),
  create: requirePermission('reg_inspection.create'),
  update: requirePermission('reg_inspection.update'),
  request: requirePermission('reg_inspection.request'),
  respond: requirePermission('reg_inspection.respond'),
  approve: requirePermission('reg_inspection.approve'),
  export: requirePermission('reg_inspection.export'),
  analytics: requirePermission('reg_inspection_analytics.read'),
};
const idParam = validate(IdParam, 'params');
const childParam = validate(ChildParam, 'params');

// Board, lists the forms choose from, and the commitment tracker
router.get('/analytics/overview', P.analytics, validate(AnalyticsQuery, 'query'), h(ctrl.overview));
router.get('/options', P.read, h(ctrl.options));
router.get('/commitments', P.read, validate(CommitmentListQuery, 'query'), h(ctrl.listCommitments));
router.get('/commitments/export', P.export, validate(CommitmentListQuery, 'query'), h(ctrl.exportCommitments));

// Pickers for records owned by other modules
router.get('/lookups/users', P.read, validate(LookupQuery, 'query'), h(ctrl.users));
router.get('/lookups/tickets', P.read, validate(LookupQuery, 'query'), h(ctrl.tickets));
router.get('/lookups/documents', P.read, validate(LookupQuery, 'query'), h(ctrl.documents));

// Records
router.get('/', P.read, validate(ListQuery, 'query'), h(ctrl.list));
router.get('/export', P.export, validate(ListQuery, 'query'), h(ctrl.exportRows));
router.post('/', P.create, validate(CreateSchema), h(ctrl.create));
router.get('/:id', P.read, idParam, validate(DetailQuery, 'query'), h(ctrl.get));
router.put('/:id', P.update, idParam, validate(UpdateSchema), h(ctrl.update));
router.put('/:id/outcome', P.update, idParam, validate(OutcomeSchema), h(ctrl.saveOutcome));
// The permission for each move (update, respond, close) is checked in the service, by the move.
router.post('/:id/transition', P.read, idParam, validate(TransitionSchema), h(ctrl.transition));

// Request log (front room / back room)
router.post('/:id/requests', P.request, idParam, validate(RequestCreateSchema), h(ctrl.addRequest));
router.put('/:id/requests/:childId', P.request, childParam, validate(RequestUpdateSchema), h(ctrl.updateRequest));

// Observations
router.post('/:id/observations', P.update, idParam, validate(ObservationSchema), h(ctrl.addObservation));
router.put('/:id/observations/:childId', P.update, childParam, validate(ObservationSchema), h(ctrl.updateObservation));
router.post('/:id/observations/:childId/withdraw', P.update, childParam, validate(ReasonSchema), h(ctrl.withdrawObservation));

// Response and commitments
router.put('/:id/observations/:childId/response', P.respond, childParam, validate(ObservationResponseSchema), h(ctrl.saveObservationResponse));
router.post('/:id/observations/:childId/commitments', P.respond, childParam, validate(CommitmentCreateSchema), h(ctrl.addCommitment));
router.put('/:id/commitments/:childId', P.respond, childParam, validate(CommitmentUpdateSchema), h(ctrl.updateCommitment));
// The owner of a commitment may complete it without the respond permission: checked in the service.
router.post('/:id/commitments/:childId/complete', P.read, childParam, validate(CommitmentCompleteSchema), h(ctrl.completeCommitment));
router.post('/:id/commitments/:childId/cancel', P.respond, childParam, validate(ReasonSchema), h(ctrl.cancelCommitment));
router.post('/:id/response/approve', P.approve, idParam, validate(SignSchema), h(ctrl.approveResponse));
router.put('/:id/response/submission', P.respond, idParam, validate(SubmissionSchema), h(ctrl.saveSubmission));

// Readiness
router.get('/:id/readiness/snapshot', P.read, idParam, h(ctrl.snapshot));
router.post('/:id/readiness/start', P.update, idParam, h(ctrl.startReadiness));
router.post('/:id/readiness', P.update, idParam, validate(ReadinessCreateSchema), h(ctrl.addReadinessItem));
router.put('/:id/readiness/:childId', P.update, childParam, validate(ReadinessUpdateSchema), h(ctrl.updateReadinessItem));

// Attachments, signatures, history
router.get('/:id/files', P.read, idParam, h(ctrl.listFiles));
router.post('/:id/files', P.update, idParam, validate(RecordFileUploadSchema), h(ctrl.uploadFile));
router.get('/:id/files/:fileId/download', P.read, validate(FileParam, 'params'), h(ctrl.downloadFile));
router.post('/:id/files/:fileId/withdraw', P.update, validate(FileParam, 'params'), validate(RecordFileWithdrawSchema), h(ctrl.withdrawFile));
router.get('/:id/signatures', P.read, idParam, h(ctrl.signatures));
router.get('/:id/history', P.read, idParam, h(ctrl.history));

export default router;
