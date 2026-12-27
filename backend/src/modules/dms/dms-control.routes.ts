/**
 * DMS document control routes — mounted by dms.routes.ts, so everything here is
 * under /api/dms (module "dms") and behind requireAuth.
 *
 *   Document types      GET/POST /document-types, GET/PUT /document-types/:id
 *   Controlled copies   GET /controlled-copies, GET /controlled-copies/reconciliation,
 *                       POST /documents/:id/controlled-copies,
 *                       POST /controlled-copies/:id/{approve|reject|cancel|issue|recall|retrieve|destroy}
 *   Print control       POST /documents/:id/print, GET /documents/:id/print-log
 *   Change requests     GET/POST /change-requests, GET/PUT /change-requests/:id,
 *                       POST /change-requests/:id/{submit|approve|reject|cancel}
 *   Distribution        GET /documents/:id/control, PUT /documents/:id/distribution,
 *                       POST /documents/:id/distribute, PUT /documents/:id/control-settings,
 *                       POST /documents/:id/effectivity/cancel
 *   Dashboard           GET /control-overview
 */
import { Router } from 'express';
import * as ctrl from './dms-control.controller';
import { validate } from '../../middleware/validate';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';
import {
  ControlProfileSchema, CreateDcrSchema, DestroyCopySchema, DistributionSchema, DocIdParamSchema, DocumentTypeSchema, DocumentTypeUpdateSchema,
  FlagCopySchema, IssueCopySchema, ListCopiesQuerySchema, ListDcrQuerySchema, ListTypesQuerySchema, PrintSchema, ReasonSchema, RejectCopySchema,
  RequestCopySchema, RetrieveCopySchema, SignSchema, UpdateDcrSchema,
} from './dms-control.schema';

const router = Router();
const idParam = validate(DocIdParamSchema, 'params');
const can = requirePermission;

// Document types
router.get('/document-types', can('document.read'), validate(ListTypesQuerySchema, 'query'), asyncHandler(ctrl.listTypes));
router.get('/document-types/:id', can('document.read'), idParam, asyncHandler(ctrl.getType));
router.post('/document-types', can('document.type.manage'), validate(DocumentTypeSchema), asyncHandler(ctrl.createType));
router.put('/document-types/:id', can('document.type.manage'), idParam, validate(DocumentTypeUpdateSchema), asyncHandler(ctrl.updateType));

// Controlled copies
router.get('/controlled-copies', can('document.read'), validate(ListCopiesQuerySchema, 'query'), asyncHandler(ctrl.listCopies));
router.get('/controlled-copies/reconciliation', can('document.read'), asyncHandler(ctrl.reconciliation));
router.post('/documents/:id/controlled-copies', can('document.copy.request'), idParam, validate(RequestCopySchema), asyncHandler(ctrl.requestCopy));
router.post('/controlled-copies/:id/approve', can('document.copy.approve'), idParam, asyncHandler(ctrl.approveCopy));
router.post('/controlled-copies/:id/reject', can('document.copy.approve'), idParam, validate(RejectCopySchema), asyncHandler(ctrl.rejectCopy));
router.post('/controlled-copies/:id/cancel', can('document.copy.request'), idParam, asyncHandler(ctrl.cancelCopy));
router.post('/controlled-copies/:id/issue', can('document.copy.issue'), idParam, validate(IssueCopySchema), asyncHandler(ctrl.issueCopy));
router.post('/controlled-copies/:id/recall', can('document.copy.issue'), idParam, validate(FlagCopySchema), asyncHandler(ctrl.flagCopy));
router.post('/controlled-copies/:id/retrieve', can('document.copy.issue'), idParam, validate(RetrieveCopySchema), asyncHandler(ctrl.retrieveCopy));
router.post('/controlled-copies/:id/destroy', can('document.copy.issue'), idParam, validate(DestroyCopySchema), asyncHandler(ctrl.destroyCopy));

// Print and download
router.post('/documents/:id/print', can('document.print'), idParam, validate(PrintSchema), asyncHandler(ctrl.print));
router.get('/documents/:id/print-log', can('document.read'), idParam, asyncHandler(ctrl.printLog));

// Change requests
router.get('/change-requests', can('document.read'), validate(ListDcrQuerySchema, 'query'), asyncHandler(ctrl.listDcrs));
router.get('/change-requests/:id', can('document.read'), idParam, asyncHandler(ctrl.getDcr));
router.post('/change-requests', can('document.dcr.create'), validate(CreateDcrSchema), asyncHandler(ctrl.createDcr));
router.put('/change-requests/:id', can('document.dcr.create'), idParam, validate(UpdateDcrSchema), asyncHandler(ctrl.updateDcr));
router.post('/change-requests/:id/submit', can('document.dcr.create'), idParam, asyncHandler(ctrl.submitDcr));
router.post('/change-requests/:id/cancel', can('document.dcr.create'), idParam, validate(ReasonSchema), asyncHandler(ctrl.cancelDcr));
router.post('/change-requests/:id/approve', can('document.dcr.approve'), idParam, validate(SignSchema), asyncHandler(ctrl.approveDcr));
router.post('/change-requests/:id/reject', can('document.dcr.approve'), idParam, validate(ReasonSchema), asyncHandler(ctrl.rejectDcr));

// Distribution and effectivity
router.get('/documents/:id/control', can('document.read'), idParam, asyncHandler(ctrl.getControl));
router.put('/documents/:id/distribution', can('document.distribute'), idParam, validate(DistributionSchema), asyncHandler(ctrl.setDistribution));
router.post('/documents/:id/distribute', can('document.distribute'), idParam, asyncHandler(ctrl.distribute));
router.put('/documents/:id/control-settings', can('document.distribute'), idParam, validate(ControlProfileSchema), asyncHandler(ctrl.updateProfile));
router.post('/documents/:id/effectivity/cancel', can('document.approve'), idParam, validate(ReasonSchema), asyncHandler(ctrl.cancelScheduled));

// Dashboard
router.get('/control-overview', can('document.read'), asyncHandler(ctrl.controlOverview));

export default router;
