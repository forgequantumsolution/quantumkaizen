/**
 * Column register, usage log and the consumables used in a test run. Mounted by
 * lab-inventory.routes.ts, so every address is under /api/lab-inventory (a LIMS
 * route for licensing) and authentication is already checked:
 *
 *   /api/lab-inventory/column-register/…   the register, its status moves and the usage log
 *   /api/lab-inventory/run-usage/…         what a sample test used: column runs and consumables
 *
 * Every route needs a `lab_column.*` permission. Until migration
 * 20261228150000_lims_column_usage is applied, every route answers 503 and the
 * rest of lab resources (including the older /columns routes) works as before.
 */
import { Router } from 'express';
import * as ctrl from './column.controller';
import { validate } from '../../middleware/validate';
import { requirePermission } from '../../middleware/permissions';
import { featureHandler } from '../../lib/feature-setup';
import { PERMISSIONS } from './column.rules';
import {
  ConsumableLookupQuery, ConsumableSchema, CorrectionSchema, CreateSchema, IdParam, LineParam, ListQuery, LookupQuery, SettingsSchema, TestParam,
  TransitionSchema, UpdateSchema, UsageParam, UsageSchema, WithdrawSchema,
} from './column.schema';

export const MIGRATION = '20261228150000_lims_column_usage';
const h = featureHandler(MIGRATION);

const router = Router();

const P = {
  read: requirePermission(PERMISSIONS.read),
  create: requirePermission(PERMISSIONS.create),
  update: requirePermission(PERMISSIONS.update),
  use: requirePermission(PERMISSIONS.use),
  configure: requirePermission(PERMISSIONS.configure),
};
const idParam = validate(IdParam, 'params');
const lookup = validate(LookupQuery, 'query');
const R = '/column-register';
const U = '/run-usage';

// Board and settings
router.get(`${R}/overview`, P.read, h(ctrl.overview));
router.get(`${R}/settings`, P.read, h(ctrl.getSettings));
router.put(`${R}/settings`, P.configure, validate(SettingsSchema), h(ctrl.updateSettings));

// Pickers for records owned by other parts of LIMS
router.get(`${R}/lookups/products`, P.read, lookup, h(ctrl.products));
router.get(`${R}/lookups/methods`, P.read, lookup, h(ctrl.methods));
router.get(`${R}/lookups/tests`, P.read, lookup, h(ctrl.tests));
router.get(`${R}/lookups/instruments`, P.read, lookup, h(ctrl.instruments));

// Register
router.get(R, P.read, validate(ListQuery, 'query'), h(ctrl.list));
router.post(R, P.create, validate(CreateSchema), h(ctrl.create));
router.get(`${R}/:id`, P.read, idParam, h(ctrl.get));
router.put(`${R}/:id`, P.update, idParam, validate(UpdateSchema), h(ctrl.update));
// The permission for each move (update, or use for "Put into use") is checked in the service, by the move.
router.post(`${R}/:id/transition`, P.read, idParam, validate(TransitionSchema), h(ctrl.transition));
router.get(`${R}/:id/history`, P.read, idParam, h(ctrl.history));
router.get(`${R}/:id/signatures`, P.read, idParam, h(ctrl.signatures));

// Usage log: insert-only. There is no PUT or DELETE: a correction is a new entry.
router.post(`${R}/:id/usage`, P.use, idParam, validate(UsageSchema), h(ctrl.logUsage));
router.post(`${R}/:id/usage/:usageId/correct`, P.use, validate(UsageParam, 'params'), validate(CorrectionSchema), h(ctrl.correctUsage));

// What a sample test used
router.get(`${U}/lookups/consumables`, P.read, validate(ConsumableLookupQuery, 'query'), h(ctrl.consumables));
router.get(`${U}/:sampleTestId`, P.read, validate(TestParam, 'params'), h(ctrl.runUsage));
router.post(`${U}/:sampleTestId/consumables`, P.use, validate(TestParam, 'params'), validate(ConsumableSchema), h(ctrl.addConsumable));
router.post(`${U}/:sampleTestId/consumables/:lineId/withdraw`, P.use, validate(LineParam, 'params'), validate(WithdrawSchema), h(ctrl.withdrawConsumable));

export default router;
