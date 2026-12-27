/**
 * Quality tools on CAPA, change control and deviation tickets, mounted at
 * /api/quality-tools. Companion data keyed by ticket id.
 *
 * Access is decided per request in quality-tools.access.ts, from the ticket
 * itself: the user must be able to read the ticket (its workflow type's read
 * key and its site) to read anything here, and hold the type's update key to
 * change it; signing needs `quality_tools.sign`, overriding a classification
 * `quality_tools.override`. The tools follow the ticket's own licensed
 * sub-module (qms.deviation / qms.capa / qms.change_control): off → refused,
 * read-only → reading only. The pickers and the board figures need read access
 * to at least one workflow type.
 *
 * Until migration 20261228130000_quality_tools is applied, every route answers 503.
 */
import { Router } from 'express';
import * as ctrl from './quality-tools.controller';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requireTicketListAccess } from '../../middleware/permissions';
import { featureHandler } from '../../lib/feature-setup';
import {
  ActionSchema, ActionStatusSchema, AreaParam, AreaSchema, BatchSchema, CauseSchema, ClassificationSchema, ConcludeSchema, EffectivenessSchema,
  InvestigationSchema, LookupQuery, OverrideSchema, OverviewQuery, ReasonSchema, RecurrenceSchema, ReviewSchema, RowParam, SignSchema, TicketParam,
  VerifySchema, WhySchema,
} from './quality-tools.schema';

export const MIGRATION = '20261228130000_quality_tools';
const h = featureHandler(MIGRATION);

const router = Router();
router.use(requireAuth);

const ticket = validate(TicketParam, 'params');
const rowOf = validate(RowParam, 'params');
const T = '/tickets/:id';

// Board figures and pickers
router.get('/analytics/overview', requireTicketListAccess, validate(OverviewQuery, 'query'), h(ctrl.overview));
router.get('/lookups/users', requireTicketListAccess, validate(LookupQuery, 'query'), h(ctrl.users));
router.get('/lookups/products', requireTicketListAccess, validate(LookupQuery, 'query'), h(ctrl.products));
router.get('/lookups/batches', requireTicketListAccess, validate(LookupQuery, 'query'), h(ctrl.batches));
router.get('/lookups/documents', requireTicketListAccess, validate(LookupQuery, 'query'), h(ctrl.documents));

// The ticket's tools
router.get(`${T}/context`, ticket, h(ctrl.context));
router.get(`${T}/readiness`, ticket, h(ctrl.readiness));
router.get(`${T}/history`, ticket, h(ctrl.history));
router.get(T, ticket, h(ctrl.bundle));

// Investigation (deviation, CAPA)
router.put(`${T}/investigation`, ticket, validate(InvestigationSchema), h(ctrl.saveInvestigation));
router.post(`${T}/investigation/whys`, ticket, validate(WhySchema), h(ctrl.addWhy));
router.put(`${T}/investigation/whys/:rowId`, rowOf, validate(WhySchema), h(ctrl.updateWhy));
router.delete(`${T}/investigation/whys/:rowId`, rowOf, h(ctrl.removeWhy));
router.post(`${T}/investigation/causes`, ticket, validate(CauseSchema), h(ctrl.addCause));
router.put(`${T}/investigation/causes/:rowId`, rowOf, validate(CauseSchema), h(ctrl.updateCause));
router.delete(`${T}/investigation/causes/:rowId`, rowOf, h(ctrl.removeCause));
router.post(`${T}/investigation/complete`, ticket, validate(SignSchema), h(ctrl.completeInvestigation));
router.post(`${T}/investigation/reopen`, ticket, validate(ReasonSchema), h(ctrl.reopenInvestigation));

// Deviation
router.put(`${T}/deviation/classification`, ticket, validate(ClassificationSchema), h(ctrl.saveClassification));
router.post(`${T}/deviation/classification/override`, ticket, validate(OverrideSchema), h(ctrl.overrideDeviationClass));
router.post(`${T}/deviation/classification/override/withdraw`, ticket, validate(ReasonSchema), h(ctrl.withdrawDeviationOverride));
router.put(`${T}/deviation/recurrence`, ticket, validate(RecurrenceSchema), h(ctrl.saveRecurrence));
router.post(`${T}/deviation/batches`, ticket, validate(BatchSchema), h(ctrl.addBatch));
router.put(`${T}/deviation/batches/:rowId`, rowOf, validate(BatchSchema), h(ctrl.updateBatch));
router.delete(`${T}/deviation/batches/:rowId`, rowOf, h(ctrl.removeBatch));

// Actions: immediate (deviation), implementation (change control), corrective and preventive (CAPA)
router.post(`${T}/actions`, ticket, validate(ActionSchema), h(ctrl.addAction));
router.put(`${T}/actions/:rowId`, rowOf, validate(ActionSchema), h(ctrl.updateAction));
router.post(`${T}/actions/:rowId/status`, rowOf, validate(ActionStatusSchema), h(ctrl.setActionStatus));
router.post(`${T}/actions/:rowId/verify`, rowOf, validate(VerifySchema), h(ctrl.verifyAction));

// Change control
router.put(`${T}/change/areas/:area`, validate(AreaParam, 'params'), validate(AreaSchema), h(ctrl.saveArea));
router.post(`${T}/change/impact/sign`, ticket, validate(SignSchema), h(ctrl.signImpact));
router.post(`${T}/change/impact/reopen`, ticket, validate(ReasonSchema), h(ctrl.reopenImpact));
router.post(`${T}/change/classification/override`, ticket, validate(OverrideSchema), h(ctrl.overrideChangeClass));
router.post(`${T}/change/classification/override/withdraw`, ticket, validate(ReasonSchema), h(ctrl.withdrawChangeOverride));
router.put(`${T}/change/review`, ticket, validate(ReviewSchema), h(ctrl.saveReview));
router.post(`${T}/change/review/sign`, ticket, validate(SignSchema), h(ctrl.signReview));

// CAPA effectiveness
router.post(`${T}/capa/effectiveness`, ticket, validate(EffectivenessSchema), h(ctrl.planCheck));
router.put(`${T}/capa/effectiveness/:rowId`, rowOf, validate(EffectivenessSchema), h(ctrl.updateCheck));
router.post(`${T}/capa/effectiveness/:rowId/conclude`, rowOf, validate(ConcludeSchema), h(ctrl.concludeCheck));

export default router;
