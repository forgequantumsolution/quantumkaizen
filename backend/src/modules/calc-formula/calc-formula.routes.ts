/** LIMS 3.0 — calculation formulas, mounted at /api/calc-formulas. */
import { Router, type Request, type Response } from 'express';
import * as svc from './calc-formula.service';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);
const uid = (req: Request) => req.user?.userId;
const id = (req: Request) => req.params.id as string;

router.get('/kinds', requirePermission('result.read'), asyncHandler(async (_req: Request, res: Response) => { res.json(svc.kinds()); }));
router.get('/', requirePermission('result.read'), validate(svc.ListSchema, 'query'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.list(req.query)); }));
router.get('/:id', requirePermission('result.read'), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.get(id(req))); }));
router.post('/', requirePermission('calc_formula.manage'), validate(svc.CreateSchema), asyncHandler(async (req: Request, res: Response) => { res.status(201).json(await svc.create(req.body, uid(req))); }));
router.post('/:id/approve', requirePermission('calc_formula.approve'), validate(svc.SignSchema), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.approve(id(req), req.body, uid(req))); }));
router.post('/:id/retire', requirePermission('calc_formula.approve'), validate(svc.SignSchema), asyncHandler(async (req: Request, res: Response) => { res.json(await svc.retire(id(req), req.body, uid(req))); }));

export default router;
