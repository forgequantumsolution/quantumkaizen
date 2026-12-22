/** LIMS 3.0 — environmental, water and media-fill monitoring, mounted at /api/monitoring. */
import { Router, type Request, type Response } from 'express';
import * as svc from './monitoring.service';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);
const uid = (req: Request) => req.user?.userId;
const id = (req: Request) => req.params.id as string;
const read = requirePermission('monitoring.read');
const record = requirePermission('monitoring.record');
const manage = requirePermission('monitoring.manage');

router.get('/catalog', read, asyncHandler(async (_req: Request, res: Response) => { res.json(svc.catalog()); }));
router.get('/summary', read, asyncHandler(async (_req: Request, res: Response) => { res.json(await svc.summary()); }));

router.get('/points', read, validate(svc.ListPointsSchema, 'query'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.listPoints(req.query)); }));
router.post('/points', manage, validate(svc.PointSchema), asyncHandler(async (req: Request, res: Response) => { res.status(201).json(await svc.createPoint(req.body, uid(req))); }));
router.put('/points/:id', manage, validate(svc.PointUpdateSchema), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.updatePoint(id(req), req.body)); }));

router.get('/results', read, validate(svc.ListResultsSchema, 'query'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.listResults(req.query)); }));
router.post('/results', record, validate(svc.ResultSchema), asyncHandler(async (req: Request, res: Response) => { res.status(201).json(await svc.recordResult(req.body, uid(req))); }));
router.post('/results/:id/close-excursion', manage, validate(svc.CloseExcursionSchema), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.closeExcursion(id(req), req.body, uid(req))); }));

router.get('/media-fills', read, asyncHandler(async (_req: Request, res: Response) => { res.json(await svc.listMediaFills()); }));
router.get('/lines', read, asyncHandler(async (_req: Request, res: Response) => { res.json(await svc.lineStatus()); }));
router.post('/media-fills', record, validate(svc.MediaFillSchema), asyncHandler(async (req: Request, res: Response) => { res.status(201).json(await svc.planMediaFill(req.body, uid(req))); }));
router.post('/media-fills/:id/read', manage, validate(svc.ReadMediaFillSchema), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.readMediaFill(id(req), req.body, uid(req))); }));

export default router;
