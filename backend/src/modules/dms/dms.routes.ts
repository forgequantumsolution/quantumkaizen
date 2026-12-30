/**
 * DMS routes — mounted at /api/dms.
 *   GET    /documents
 *   GET    /documents/:id
 *   POST   /documents
 *   PUT    /documents/:id
 *   PUT    /documents/:id/content      (save online-editor content)
 *   POST   /documents/:id/revise       (start a new draft revision)
 *   POST   /documents/:id/issue        (make effective)
 *   POST   /documents/:id/retire
 *   DELETE /documents/:id              (DRAFT only)
 */
import { Router } from 'express';
import * as ctrl from './dms.controller';
import { auditAccess } from '../../middleware/audit-access';
import {
  ApproveSchema,
  AssignReadersSchema,
  CreateDocumentSchema,
  IdParamSchema,
  IssueSchema,
  ListDocumentsQuerySchema,
  MarkReviewedSchema,
  OverviewQuerySchema,
  RejectSchema,
  ReviseSchema,
  SaveContentSchema,
  SubmitSchema,
  UpdateDocumentSchema,
} from './dms.schema';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';
import controlRoutes from './dms-control.routes';
import { ListRecordsQuery, SaveReportBody, listRecords, openRecordFile, saveReport } from './dms-records.service';
import { downloadType } from '../../lib/record-files';

const router = Router();
router.use(requireAuth);

// Records library: files and saved reports of every module. Saving a report needs
// only the right to open the record it is about, which the service checks.
router.get('/records', requirePermission('document.read'), validate(ListRecordsQuery, 'query'), asyncHandler(async (req, res) => {
  res.json(await listRecords(req.query as unknown as Parameters<typeof listRecords>[0], req.user!.userId));
}));
router.get('/records/:id/download', requirePermission('document.read'), asyncHandler(async (req, res) => {
  const f = await openRecordFile(req.params.id as string, req.user!.userId);
  res.setHeader('Content-Type', downloadType(f.mimeType));
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(f.fileName)}"`);
  res.setHeader('X-Content-SHA256', f.sha256);
  res.send(Buffer.from(f.content));
}));
router.post('/records/reports', validate(SaveReportBody), asyncHandler(async (req, res) => {
  res.status(201).json(await saveReport(req.body, req.user!.userId));
}));

router.get(
  '/documents',
  requirePermission('document.read'),
  validate(ListDocumentsQuerySchema, 'query'),
  asyncHandler(ctrl.list),
);
// Dashboard figures: aggregates over the same documents the list serves.
router.get(
  '/overview',
  requirePermission('document.read'),
  validate(OverviewQuerySchema, 'query'),
  asyncHandler(ctrl.overview),
);
router.get(
  '/documents/:id',
  requirePermission('document.read'),
  validate(IdParamSchema, 'params'),
  // Controlled-document content is served inline here, so opening the record is
  // the access event worth recording.
  auditAccess('Document', 'DMS'),
  asyncHandler(ctrl.get),
);
router.post(
  '/documents',
  requirePermission('document.create'),
  validate(CreateDocumentSchema),
  asyncHandler(ctrl.create),
);
router.put(
  '/documents/:id',
  requirePermission('document.update'),
  validate(IdParamSchema, 'params'),
  validate(UpdateDocumentSchema),
  asyncHandler(ctrl.update),
);
router.put(
  '/documents/:id/content',
  requirePermission('document.update'),
  validate(IdParamSchema, 'params'),
  validate(SaveContentSchema),
  asyncHandler(ctrl.saveContent),
);
router.post(
  '/documents/:id/revise',
  requirePermission('document.update'),
  validate(IdParamSchema, 'params'),
  validate(ReviseSchema),
  asyncHandler(ctrl.revise),
);
router.post(
  '/documents/:id/issue',
  requirePermission('document.issue'),
  validate(IdParamSchema, 'params'),
  validate(IssueSchema),
  asyncHandler(ctrl.issue),
);
router.post(
  '/documents/:id/submit',
  requirePermission('document.update'),
  validate(IdParamSchema, 'params'),
  validate(SubmitSchema),
  asyncHandler(ctrl.submit),
);
router.post(
  '/documents/:id/approve',
  requirePermission('document.approve'),
  validate(IdParamSchema, 'params'),
  validate(ApproveSchema),
  asyncHandler(ctrl.approve),
);
router.post(
  '/documents/:id/reject',
  requirePermission('document.approve'),
  validate(IdParamSchema, 'params'),
  validate(RejectSchema),
  asyncHandler(ctrl.reject),
);
router.post(
  '/documents/:id/retire',
  requirePermission('document.issue'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.retire),
);
router.delete(
  '/documents/:id',
  requirePermission('document.delete'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.remove),
);

// Periodic review + controlled distribution (read & understood)
router.post(
  '/documents/:id/review',
  requirePermission('document.issue'),
  validate(IdParamSchema, 'params'),
  validate(MarkReviewedSchema),
  asyncHandler(ctrl.markReviewed),
);
router.post(
  '/documents/:id/readers',
  requirePermission('document.issue'),
  validate(IdParamSchema, 'params'),
  validate(AssignReadersSchema),
  asyncHandler(ctrl.assignReaders),
);
router.get(
  '/documents/:id/receipts',
  requirePermission('document.read'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.receipts),
);
router.post(
  '/documents/:id/acknowledge',
  requirePermission('document.read'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.acknowledge),
);
// "My pending reads" across all documents.
router.get('/my-reads', requirePermission('document.read'), asyncHandler(ctrl.myReads));

// Document control: types, controlled copies, print control, change requests,
// distribution and effectivity (dms-control.routes.ts).
router.use(controlRoutes);

export default router;
