/**
 * Risk Management analytics routes — mounted under /api/risk, so the paths here
 * are relative (`/analytics/...`). All three are read-only views over the risk
 * register and carry the single `risk.read` key.
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../lib/asyncHandler';
import * as ctrl from './risk-analytics.controller';
import { ByCategoryQuerySchema, OverdueQuerySchema, OverviewQuerySchema, TrendQuerySchema } from './risk-analytics.schema';

const router = Router();

router.use(requireAuth);

router.get('/analytics/trend', requirePermission('risk.read'), validate(TrendQuerySchema, 'query'), asyncHandler(ctrl.getTrend));
router.get('/analytics/overdue', requirePermission('risk.read'), validate(OverdueQuerySchema, 'query'), asyncHandler(ctrl.getOverdue));
router.get('/analytics/by-category', requirePermission('risk.read'), validate(ByCategoryQuerySchema, 'query'), asyncHandler(ctrl.getByCategory));
// One payload for the dashboard board. `risk.read` opens it; the controls, reviews,
// assessments and registers blocks inside are each left out unless the caller
// also holds that module's read key.
router.get('/analytics/overview', requirePermission('risk.read'), validate(OverviewQuerySchema, 'query'), asyncHandler(ctrl.getOverview));

export default router;
