/**
 * Market complaints, mounted at /api/complaints.
 *
 * Every route needs a `complaint.*` permission. Records are limited to the
 * user's sites in the service. Until migration
 * 20261227170000_complaints_and_recall is applied, every route answers 503.
 */
import { Router } from 'express';
import * as ctrl from './complaint.controller';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { featureHandler } from '../../lib/feature-setup';
import { RecordFileUploadSchema, RecordFileWithdrawSchema } from '../../lib/record-files';
import {
  AcknowledgeSchema, AnalyticsQuery, AssignSchema, ClassifySchema, CreateSchema, FileParam, IdParam, InvestigationSchema, LinkParam, LinkSchema,
  ListQuery, LookupQuery, ReportabilitySchema, ResponseSchema, TransitionSchema, UpdateIntakeSchema,
} from './complaint.schema';

export const MIGRATION = '20261227170000_complaints_and_recall';
const h = featureHandler(MIGRATION);

const router = Router();
router.use(requireAuth);

const P = {
  read: requirePermission('complaint.read'),
  create: requirePermission('complaint.create'),
  update: requirePermission('complaint.update'),
  investigate: requirePermission('complaint.investigate'),
  export: requirePermission('complaint.export'),
  analytics: requirePermission('complaint_analytics.read'),
};
const idParam = validate(IdParam, 'params');

// Board
router.get('/analytics/overview', P.analytics, validate(AnalyticsQuery, 'query'), h(ctrl.overview));

// Pickers for records owned by other modules
router.get('/lookups/products', P.read, validate(LookupQuery, 'query'), h(ctrl.products));
router.get('/lookups/batches', P.read, validate(LookupQuery, 'query'), h(ctrl.batches));
router.get('/lookups/retained-samples', P.read, validate(LookupQuery, 'query'), h(ctrl.retainedSamples));
router.get('/lookups/tickets', P.read, validate(LookupQuery, 'query'), h(ctrl.tickets));
router.get('/lookups/users', P.read, validate(LookupQuery, 'query'), h(ctrl.users));

// Records
router.get('/', P.read, validate(ListQuery, 'query'), h(ctrl.list));
router.get('/export', P.export, validate(ListQuery, 'query'), h(ctrl.exportRows));
router.post('/', P.create, validate(CreateSchema), h(ctrl.create));
router.get('/:id', P.read, idParam, h(ctrl.get));
router.put('/:id', P.update, idParam, validate(UpdateIntakeSchema), h(ctrl.updateIntake));
router.put('/:id/classification', P.update, idParam, validate(ClassifySchema), h(ctrl.classify));
router.put('/:id/owner', P.update, idParam, validate(AssignSchema), h(ctrl.assign));
router.post('/:id/acknowledge', P.update, idParam, validate(AcknowledgeSchema), h(ctrl.acknowledge));
router.put('/:id/investigation', P.investigate, idParam, validate(InvestigationSchema), h(ctrl.saveInvestigation));
router.put('/:id/reportability', P.investigate, idParam, validate(ReportabilitySchema), h(ctrl.saveReportability));
router.put('/:id/response', P.update, idParam, validate(ResponseSchema), h(ctrl.saveResponse));
// The permission for each move (update, investigate, close, reopen) is checked in the service, by the move.
router.post('/:id/transition', P.read, idParam, validate(TransitionSchema), h(ctrl.transition));

// Linked records
router.post('/:id/links', P.update, idParam, validate(LinkSchema), h(ctrl.addLink));
router.delete('/:id/links/:linkId', P.update, validate(LinkParam, 'params'), h(ctrl.removeLink));

// Attachments, signatures, history
router.get('/:id/files', P.read, idParam, h(ctrl.listFiles));
router.post('/:id/files', P.update, idParam, validate(RecordFileUploadSchema), h(ctrl.uploadFile));
router.get('/:id/files/:fileId/download', P.read, validate(FileParam, 'params'), h(ctrl.downloadFile));
router.post('/:id/files/:fileId/withdraw', P.update, validate(FileParam, 'params'), validate(RecordFileWithdrawSchema), h(ctrl.withdrawFile));
router.get('/:id/signatures', P.read, idParam, h(ctrl.signatures));
router.get('/:id/history', P.read, idParam, h(ctrl.history));

export default router;
