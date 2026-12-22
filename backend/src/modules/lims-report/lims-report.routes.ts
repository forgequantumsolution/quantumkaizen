/** LIMS 3.0 — reports, mounted at /api/lims-reports. */
import { Router, type Request, type Response } from 'express';
import * as svc from './lims-report.service';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);
router.get('/pqr', requirePermission('lims_dashboard.read'), validate(svc.PqrSchema, 'query'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.productQualityReview(req.query as never)); }));
router.get('/analytical-record/:id', requirePermission('result.read'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.analyticalRecord(req.params.id as string)); }));
export default router;
