/** LIMS 3.0 — retained (control) samples, mounted at /api/retained-samples. */
import { Router, type Request, type Response } from 'express';
import * as svc from './retained-sample.service';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);
const uid = (req: Request) => req.user?.userId;
const id = (req: Request) => req.params.id as string;

router.get('/', requirePermission('retained.read'), validate(svc.ListSchema, 'query'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.list(req.query)); }));
router.get('/:id', requirePermission('retained.read'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.get(id(req))); }));
router.post('/', requirePermission('retained.manage'), validate(svc.CreateSchema), asyncHandler(async (req: Request, res: Response) => { res.status(201).json(await svc.create(req.body, uid(req))); }));
router.post('/:id/withdraw', requirePermission('retained.manage'), validate(svc.WithdrawSchema), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.withdraw(id(req), req.body, uid(req))); }));
router.post('/:id/hold', requirePermission('retained.manage'), validate(svc.HoldSchema), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.setHold(id(req), req.body, uid(req))); }));
router.post('/:id/destroy', requirePermission('retained.destroy'), validate(svc.DestroySchema), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.destroy(id(req), req.body, uid(req))); }));

export default router;
