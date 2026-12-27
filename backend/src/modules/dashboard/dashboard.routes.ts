/** Quality Command Center — role-aware, org-scoped dashboard. Mounted at /api/dashboard. */
import { Router } from 'express';
import * as ctrl from './dashboard.controller';
import { RecordsQuerySchema } from './dashboard.schema';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);

// Quality records across workflow modules. Any signed-in user may call it: the
// service returns only the workflow types and sites the caller may read.
router.get('/records', validate(RecordsQuerySchema, 'query'), asyncHandler(ctrl.records));

export default router;
