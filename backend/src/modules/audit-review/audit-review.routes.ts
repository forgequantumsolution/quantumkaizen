/** LIMS 3.0 — periodic audit-trail review, mounted at /api/audit-reviews. */
import { Router, type Request, type Response } from 'express';
import * as svc from './audit-review.service';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);
const read = requirePermission('data_review.read');
router.get('/', read, validate(svc.ListSchema, 'query'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.list(req.query as never)); }));
router.get('/status', read, asyncHandler(async (_req: Request, res: Response) => { res.json(await svc.status()); }));
router.get('/preview', read, validate(svc.PreviewSchema, 'query'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.preview(req.query as never)); }));
router.post('/', requirePermission('audit_review.sign'), validate(svc.CreateSchema), asyncHandler(async (req: Request, res: Response) => { res.status(201).json(await svc.create(req.body, req.user?.userId)); }));
export default router;
