/** LIMS 3.0 — Lab resources, mounted at /api/lab-inventory. */
import { Router } from 'express';
import * as ctrl from './lab-inventory.controller';
import * as S from './lab-inventory.schema';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';
import columnRoutes from './column.routes';

const router = Router();
router.use(requireAuth);

// Column register, usage log and run consumables (/column-register, /run-usage): column.routes.ts.
router.use(columnRoutes);

const can = requirePermission;
const idp = validate(S.IdParamSchema, 'params');
const list = validate(S.ListQuerySchema, 'query');
const sign = validate(S.SignSchema);

router.get('/overview', can('reagent.read'), asyncHandler(ctrl.overview));

router.get('/reagents', can('reagent.read'), list, asyncHandler(ctrl.listReagents));
router.post('/reagents', can('reagent.create'), validate(S.ReagentCreateSchema), asyncHandler(ctrl.createReagent));
router.post('/reagents/:id/release', can('reagent.release'), idp, sign, asyncHandler(ctrl.releaseReagent));
router.post('/reagents/:id/quarantine', can('reagent.update'), idp, sign, asyncHandler(ctrl.quarantineReagent));
router.post('/reagents/:id/consume', can('reagent.update'), idp, validate(S.ReagentConsumeSchema), asyncHandler(ctrl.consumeReagent));

router.get('/reference-standards', can('ref_standard.read'), list, asyncHandler(ctrl.listRefStds));
router.post('/reference-standards', can('ref_standard.create'), validate(S.RefStdCreateSchema), asyncHandler(ctrl.createRefStd));
router.post('/reference-standards/:id/release', can('ref_standard.release'), idp, sign, asyncHandler(ctrl.releaseRefStd));
router.post('/reference-standards/:id/recall', can('ref_standard.release'), idp, sign, asyncHandler(ctrl.recallRefStd));
router.post('/reference-standards/:id/dispose', can('ref_standard.release'), idp, sign, asyncHandler(ctrl.disposeRefStd));
router.post('/reference-standards/:id/issue', can('ref_standard.issue'), idp, validate(S.RefStdIssueSchema), asyncHandler(ctrl.issueRefStd));

router.get('/working-standards', can('working_standard.read'), list, asyncHandler(ctrl.listWorkingStds));
router.post('/working-standards', can('working_standard.create'), validate(S.WorkingStdPrepareSchema), asyncHandler(ctrl.prepareWorkingStd));
router.post('/working-standards/:id/verify', can('working_standard.verify'), idp, sign, asyncHandler(ctrl.verifyWorkingStd));
router.post('/working-standards/:id/reject', can('working_standard.verify'), idp, sign, asyncHandler(ctrl.rejectWorkingStd));

router.get('/solution-recipes', can('solution_recipe.read'), list, asyncHandler(ctrl.listRecipes));
router.post('/solution-recipes', can('solution_recipe.create'), validate(S.RecipeUpsertSchema), asyncHandler(ctrl.createRecipe));
router.put('/solution-recipes/:id', can('solution_recipe.create'), idp, validate(S.RecipeUpsertSchema), asyncHandler(ctrl.updateRecipe));
router.post('/solution-recipes/:id/approve', can('solution_recipe.approve'), idp, sign, asyncHandler(ctrl.approveRecipe));
router.post('/solution-recipes/:id/retire', can('solution_recipe.approve'), idp, sign, asyncHandler(ctrl.retireRecipe));

router.get('/solutions', can('solution.read'), list, asyncHandler(ctrl.listSolutions));
router.post('/solutions', can('solution.create'), validate(S.SolutionPrepareSchema), asyncHandler(ctrl.prepareSolution));
router.post('/solutions/:id/discard', can('solution.create'), idp, asyncHandler(ctrl.discardSolution));

router.get('/columns', can('lab_column.read'), list, asyncHandler(ctrl.listColumns));
router.post('/columns', can('lab_column.create'), validate(S.ColumnCreateSchema), asyncHandler(ctrl.createColumn));
router.post('/columns/:id/status', can('lab_column.update'), idp, validate(S.ColumnStatusSchema), asyncHandler(ctrl.setColumnStatus));

router.get('/authorisations', can('analyst_auth.read'), validate(S.AuthorisationListQuerySchema, 'query'), asyncHandler(ctrl.listAuthorisations));
router.post('/authorisations', can('analyst_auth.manage'), validate(S.AuthorisationGrantSchema), asyncHandler(ctrl.grantAuthorisation));
router.post('/authorisations/:id/revoke', can('analyst_auth.manage'), idp, sign, asyncHandler(ctrl.revokeAuthorisation));

export default router;
