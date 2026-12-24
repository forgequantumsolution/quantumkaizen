/** LIMS 3.0 — usage decision and batch release, mounted at /api/batch-releases. */
import { Router, type Request, type Response } from 'express';
import * as svc from './batch-release.service';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);
const uid = (req: Request) => req.user?.userId;

router.get('/', requirePermission('batch.read'), validate(svc.ListSchema, 'query'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.listReleases(req.query)); }));
router.get('/readiness/:batchId', requirePermission('batch.read'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.batchReadiness(req.params.batchId as string)); }));
router.post('/decide/:batchId', requirePermission('batch.qc_decide'), validate(svc.QcDecisionSchema), asyncHandler(async (req: Request, res: Response) => { res.status(201).json(await svc.qcDecision(req.params.batchId as string, req.body, uid(req))); }));
router.get('/:id', requirePermission('batch.read'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.getRelease(req.params.id as string)); }));
router.post('/:id/release', requirePermission('batch.release'), validate(svc.ReleaseSchema), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.releaseBatch(req.params.id as string, req.body, uid(req))); }));

export default router;
