/**
 * Instrument result import, mounted at /api/integrations/instrument-import.
 * Part of the `integration` module (lib/modules/registry.ts).
 *
 * The import keys open the screen; reading sample tests and entering results
 * still need the LIMS keys a person entering results by hand needs.
 */
import { Router } from 'express';
import * as ctrl from './instrument-import.controller';
import { CommitSchema, IdParamSchema, InspectSchema, ListImportsQuerySchema, PreviewSchema } from './instrument-import.schema';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();
router.use(requireAuth);

router.get('/templates', requirePermission('instrument_import.read'), asyncHandler(ctrl.templates));
router.post('/inspect', requirePermission('instrument_import.read'), validate(InspectSchema), asyncHandler(ctrl.inspect));
// Dry run: matches every row and writes nothing.
router.post('/preview', requirePermission('instrument_import.read'), requirePermission('result.read'), validate(PreviewSchema), asyncHandler(ctrl.preview));
router.post('/commit', requirePermission('instrument_import.commit'), requirePermission('result.enter'), validate(CommitSchema), asyncHandler(ctrl.commit));

router.get('/imports', requirePermission('instrument_import.read'), validate(ListImportsQuerySchema, 'query'), asyncHandler(ctrl.list));
router.get('/imports/:id', requirePermission('instrument_import.read'), validate(IdParamSchema, 'params'), asyncHandler(ctrl.get));
router.get('/imports/:id/file', requirePermission('instrument_import.read'), validate(IdParamSchema, 'params'), asyncHandler(ctrl.file));

export default router;
