/** LIMS 3.0 — instrument logbook, mounted at /api/equipment-logs. */
import { Router, type Request, type Response } from 'express';
import * as svc from './equipment-log.service';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);
router.get('/', requirePermission('equipment.read'), validate(svc.ListSchema, 'query'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.list(req.query as never)); }));
router.post('/', requirePermission('equipment.update'), validate(svc.CreateSchema), asyncHandler(async (req: Request, res: Response) => { res.status(201).json(await svc.create(req.body, req.user?.userId)); }));
export default router;
