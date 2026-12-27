/**
 * Supplier qualification routes, mounted at /api/supplier-quality.
 *
 * Every route carries a `supplier_quality.*` permission. These keys are
 * separate from the `supplier.*` keys of the LIMS supplier master screen, which
 * keeps working as before. Signed steps (ASL status, qualification decision,
 * SCAR closure, settings) take `reason` and `credential` in the body.
 *
 * Until the module's migration is applied, every route answers 503 with a
 * plain explanation instead of a 500 (see the handler at the end).
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../lib/asyncHandler';
import * as ctrl from './supplier-quality.controller';
import * as S from './supplier-quality.schema';
import { asNotSetUp } from './supplier-quality.shared';

const router = Router();
router.use(requireAuth);

const read = requirePermission('supplier_quality.read');
const create = requirePermission('supplier_quality.create');
const update = requirePermission('supplier_quality.update');
const approve = requirePermission('supplier_quality.approve');
const scar = requirePermission('supplier_quality.scar');
const config = requirePermission('supplier_quality.config');
const params = validate(S.IdParamSchema, 'params');
const child = validate(S.ChildParamSchema, 'params');
const h = asyncHandler;

// Board, settings, pickers
router.get('/dashboard', read, validate(S.DashboardQuerySchema, 'query'), h(ctrl.dashboard));
router.get('/config', read, h(ctrl.getConfig));
router.put('/config', config, validate(S.UpdateConfigSchema), h(ctrl.updateConfig));
router.get('/options', read, h(ctrl.options));
// Picking an audit to link shows the audit register, so it also needs the Audit module's read key.
router.get('/audit-options', update, requirePermission('audit_register.read'), validate(S.AuditOptionsQuerySchema, 'query'), h(ctrl.auditOptions));
router.get('/requalifications', read, validate(S.RequalificationQuerySchema, 'query'), h(ctrl.requalifications));

// Approved supplier list
router.get('/asl', read, validate(S.ListAslQuerySchema, 'query'), h(ctrl.listAsl));
router.post('/asl', create, validate(S.CreateAslEntrySchema), h(ctrl.createAslEntry));
router.post('/asl/:id/transition', approve, params, validate(S.AslTransitionSchema), h(ctrl.transitionAsl));

// Qualifications
router.get('/qualifications/:id', read, params, h(ctrl.getQualification));
router.put('/qualifications/:id/steps/:childId', update, child, validate(S.StepUpdateSchema), h(ctrl.updateStep));
router.post('/qualifications/:id/decide', approve, params, validate(S.DecideQualificationSchema), h(ctrl.decideQualification));
router.post('/qualifications/:id/cancel', update, params, validate(S.CancelQualificationSchema), h(ctrl.cancelQualification));

// SCARs
router.get('/scars', read, validate(S.ListScarQuerySchema, 'query'), h(ctrl.listScars));
router.post('/scars', scar, validate(S.CreateScarSchema), h(ctrl.createScar));
router.get('/scars/:id', read, params, h(ctrl.getScar));
router.put('/scars/:id', scar, params, validate(S.UpdateScarSchema), h(ctrl.updateScar));
// Closing also needs supplier_quality.scar_close and a signature; the service checks both.
router.post('/scars/:id/transition', scar, params, validate(S.ScarTransitionSchema), h(ctrl.transitionScar));

// Suppliers
router.get('/suppliers', read, validate(S.ListSuppliersQuerySchema, 'query'), h(ctrl.listSuppliers));
router.post('/suppliers', create, validate(S.CreateSupplierSchema), h(ctrl.createSupplier));
router.get('/suppliers/:id', read, params, h(ctrl.getSupplier));
router.put('/suppliers/:id/profile', update, params, validate(S.UpdateProfileSchema), h(ctrl.updateProfile));
router.post('/suppliers/:id/sites', update, params, validate(S.SiteUpsertSchema), h(ctrl.createSite));
router.put('/suppliers/:id/sites/:childId', update, child, validate(S.SiteUpsertSchema), h(ctrl.updateSite));
router.post('/suppliers/:id/contacts', update, params, validate(S.ContactUpsertSchema), h(ctrl.createContact));
router.put('/suppliers/:id/contacts/:childId', update, child, validate(S.ContactUpsertSchema), h(ctrl.updateContact));
router.post('/suppliers/:id/materials', update, params, validate(S.MaterialUpsertSchema), h(ctrl.createMaterial));
router.put('/suppliers/:id/materials/:childId', update, child, validate(S.MaterialUpsertSchema), h(ctrl.updateMaterial));
router.post('/suppliers/:id/certificates', update, params, validate(S.CertificateUpsertSchema), h(ctrl.createCertificate));
router.put('/suppliers/:id/certificates/:childId', update, child, validate(S.CertificateUpsertSchema), h(ctrl.updateCertificate));
router.post('/suppliers/:id/agreements', update, params, validate(S.AgreementUpsertSchema), h(ctrl.createAgreement));
router.put('/suppliers/:id/agreements/:childId', update, child, validate(S.AgreementUpsertSchema), h(ctrl.updateAgreement));
router.get('/suppliers/:id/audits', read, params, h(ctrl.listAudits));
router.post('/suppliers/:id/audits', update, params, validate(S.LinkAuditSchema), h(ctrl.linkAudit));
router.delete('/suppliers/:id/audits/:childId', update, child, h(ctrl.unlinkAudit));
router.post('/suppliers/:id/qualifications', create, params, validate(S.StartQualificationSchema), h(ctrl.startQualification));
router.get('/suppliers/:id/scorecards', read, params, h(ctrl.listScorecards));
router.get('/suppliers/:id/scorecards/suggest', read, params, validate(S.SuggestScorecardQuerySchema, 'query'), h(ctrl.suggestScorecard));
router.post('/suppliers/:id/scorecards', update, params, validate(S.SaveScorecardSchema), h(ctrl.saveScorecard));
router.get('/suppliers/:id/history', read, params, h(ctrl.history));

// The module's tables do not exist until its migration is applied: say so (503) instead of failing with a 500.
router.use((err: unknown, _req: Request, _res: Response, next: NextFunction) => next(asNotSetUp(err)));

export default router;
