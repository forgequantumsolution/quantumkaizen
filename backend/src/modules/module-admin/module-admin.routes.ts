/** Modules and licence. Mounted at /api/modules and /api/license. */
import { Router } from 'express';
import * as ctrl from './module-admin.controller';
import { ToggleSchema, LicenseTextSchema, InstallLicenseSchema } from './module-admin.schema';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requireAnyPermission, requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

export const moduleRouter = Router();
moduleRouter.use(requireAuth);
// Every signed-in user: the client needs to know what is available.
moduleRouter.get('/', asyncHandler(ctrl.overview));
moduleRouter.get('/admin', requireAnyPermission('module.manage', 'license.manage'), asyncHandler(ctrl.adminOverview));
moduleRouter.put('/:key', requirePermission('module.manage'), validate(ToggleSchema), asyncHandler(ctrl.toggle));

export const licenseRouter = Router();
licenseRouter.use(requireAuth, requirePermission('license.manage'));
licenseRouter.get('/history', asyncHandler(ctrl.history));
licenseRouter.post('/preview', validate(LicenseTextSchema), asyncHandler(ctrl.preview));
licenseRouter.post('/', validate(InstallLicenseSchema), asyncHandler(ctrl.install));
