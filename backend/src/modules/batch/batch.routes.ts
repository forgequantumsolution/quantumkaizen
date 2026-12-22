/** LIMS 3.0 — Batches, mounted at /api/batches. */
import { Router } from 'express';
import * as ctrl from './batch.controller';
import { BatchCreateSchema, BatchUpdateSchema, IdParamSchema, ListBatchQuerySchema } from './batch.schema';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);

router.get('/', requirePermission('batch.read'), validate(ListBatchQuerySchema, 'query'), asyncHandler(ctrl.list));
router.get('/:id', requirePermission('batch.read'), validate(IdParamSchema, 'params'), asyncHandler(ctrl.get));
router.post('/', requirePermission('batch.create'), validate(BatchCreateSchema), asyncHandler(ctrl.create));
router.put('/:id', requirePermission('batch.update'), validate(IdParamSchema, 'params'), validate(BatchUpdateSchema), asyncHandler(ctrl.update));

export default router;
