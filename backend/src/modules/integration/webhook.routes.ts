/**
 * Outbound webhooks — administration, mounted at /api/integrations/webhooks.
 * Part of the `integration` module (lib/modules/registry.ts).
 */
import { Router } from 'express';
import * as ctrl from './webhook.controller';
import { CreateEndpointSchema, IdParamSchema, ListDeliveriesQuerySchema, UpdateEndpointSchema } from './webhook.schema';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);

router.get('/events', requirePermission('webhook.read'), asyncHandler(ctrl.events));
// Declared before /:id so "deliveries" is never read as an endpoint id.
router.get('/deliveries', requirePermission('webhook.read'), validate(ListDeliveriesQuerySchema, 'query'), asyncHandler(ctrl.deliveries));
router.get('/deliveries/:id', requirePermission('webhook.read'), validate(IdParamSchema, 'params'), asyncHandler(ctrl.delivery));

router.get('/', requirePermission('webhook.read'), asyncHandler(ctrl.list));
router.post('/', requirePermission('webhook.manage'), validate(CreateEndpointSchema), asyncHandler(ctrl.create));
router.patch('/:id', requirePermission('webhook.manage'), validate(IdParamSchema, 'params'), validate(UpdateEndpointSchema), asyncHandler(ctrl.update));
router.delete('/:id', requirePermission('webhook.manage'), validate(IdParamSchema, 'params'), asyncHandler(ctrl.remove));
router.post('/:id/test', requirePermission('webhook.manage'), validate(IdParamSchema, 'params'), asyncHandler(ctrl.test));

export default router;
