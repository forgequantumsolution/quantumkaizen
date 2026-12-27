/**
 * Product recall, mounted at /api/recalls.
 *
 * Every route needs a `recall.*` permission. Records are limited to the user's
 * sites in the service. Until migration 20261227170000_complaints_and_recall
 * is applied, every route answers 503.
 */
import { Router } from 'express';
import * as ctrl from './recall.controller';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { featureHandler } from '../../lib/feature-setup';
import { RecordFileUploadSchema, RecordFileWithdrawSchema } from '../../lib/record-files';
import {
  AnalyticsQuery, AuthoritySchema, BatchSchema, ChildParam, ClosureSchema, CoordinationSchema, CreateSchema, DistributionBulkSchema,
  DistributionSchema, EffectivenessSchema, FileParam, IdParam, LinkSchema, ListQuery, LookupQuery, NotificationSchema, ReturnSchema,
  TransitionSchema, UpdateDetailsSchema, WithdrawSchema,
} from './recall.schema';

export const MIGRATION = '20261227170000_complaints_and_recall';
const h = featureHandler(MIGRATION);

const router = Router();
router.use(requireAuth);

const P = {
  read: requirePermission('recall.read'),
  create: requirePermission('recall.create'),
  update: requirePermission('recall.update'),
  export: requirePermission('recall.export'),
  analytics: requirePermission('recall_analytics.read'),
};
const idParam = validate(IdParam, 'params');
const childParam = validate(ChildParam, 'params');

// Board
router.get('/analytics/overview', P.analytics, validate(AnalyticsQuery, 'query'), h(ctrl.overview));

// Pickers for records owned by other modules
router.get('/lookups/products', P.read, validate(LookupQuery, 'query'), h(ctrl.products));
router.get('/lookups/batches', P.read, validate(LookupQuery, 'query'), h(ctrl.batches));
router.get('/lookups/tickets', P.read, validate(LookupQuery, 'query'), h(ctrl.tickets));
router.get('/lookups/users', P.read, validate(LookupQuery, 'query'), h(ctrl.users));
router.get('/lookups/complaints', P.read, validate(LookupQuery, 'query'), h(ctrl.complaints));
router.get('/lookups/recalls', P.read, validate(LookupQuery, 'query'), h(ctrl.recalls));

// Records
router.get('/', P.read, validate(ListQuery, 'query'), h(ctrl.list));
router.get('/export', P.export, validate(ListQuery, 'query'), h(ctrl.exportRows));
router.post('/', P.create, validate(CreateSchema), h(ctrl.create));
router.get('/:id', P.read, idParam, h(ctrl.get));
router.put('/:id', P.update, idParam, validate(UpdateDetailsSchema), h(ctrl.updateDetails));
router.put('/:id/coordination', P.update, idParam, validate(CoordinationSchema), h(ctrl.updateCoordination));
router.put('/:id/closure', P.update, idParam, validate(ClosureSchema), h(ctrl.updateClosure));
// The permission for each move (update, decide, close) is checked in the service, by the move.
router.post('/:id/transition', P.read, idParam, validate(TransitionSchema), h(ctrl.transition));

// Affected batches
router.post('/:id/batches', P.update, idParam, validate(BatchSchema), h(ctrl.addBatch));
router.put('/:id/batches/:childId', P.update, childParam, validate(BatchSchema), h(ctrl.updateBatch));
router.delete('/:id/batches/:childId', P.update, childParam, h(ctrl.removeBatch));

// Distribution list and consignee notifications
router.post('/:id/distributions', P.update, idParam, validate(DistributionSchema), h(ctrl.addDistribution));
router.post('/:id/distributions/bulk', P.update, idParam, validate(DistributionBulkSchema), h(ctrl.addDistributions));
router.post('/:id/distributions/trace-complete', P.update, idParam, h(ctrl.completeTrace));
router.post('/:id/distributions/notifications', P.update, idParam, validate(NotificationSchema), h(ctrl.recordNotifications));
router.put('/:id/distributions/:childId', P.update, childParam, validate(DistributionSchema), h(ctrl.updateDistribution));
router.post('/:id/distributions/:childId/withdraw', P.update, childParam, validate(WithdrawSchema), h(ctrl.withdrawDistribution));

// Returns
router.post('/:id/returns', P.update, idParam, validate(ReturnSchema), h(ctrl.addReturn));
router.post('/:id/returns/:childId/withdraw', P.update, childParam, validate(WithdrawSchema), h(ctrl.withdrawReturn));

// Authority notifications and effectiveness checks
router.post('/:id/authorities', P.update, idParam, validate(AuthoritySchema), h(ctrl.addAuthority));
router.put('/:id/authorities/:childId', P.update, childParam, validate(AuthoritySchema), h(ctrl.updateAuthority));
router.post('/:id/effectiveness', P.update, idParam, validate(EffectivenessSchema), h(ctrl.addEffectiveness));

// Linked records
router.post('/:id/links', P.update, idParam, validate(LinkSchema), h(ctrl.addLink));
router.delete('/:id/links/:childId', P.update, childParam, h(ctrl.removeLink));

// Attachments, signatures, history
router.get('/:id/files', P.read, idParam, h(ctrl.listFiles));
router.post('/:id/files', P.update, idParam, validate(RecordFileUploadSchema), h(ctrl.uploadFile));
router.get('/:id/files/:fileId/download', P.read, validate(FileParam, 'params'), h(ctrl.downloadFile));
router.post('/:id/files/:fileId/withdraw', P.update, validate(FileParam, 'params'), validate(RecordFileWithdrawSchema), h(ctrl.withdrawFile));
router.get('/:id/signatures', P.read, idParam, h(ctrl.signatures));
router.get('/:id/history', P.read, idParam, h(ctrl.history));

export default router;
