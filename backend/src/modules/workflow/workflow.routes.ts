import { Router } from 'express';
import * as ctrl from './workflow.controller';
import {
  CreateWorkflowShellSchema,
  DraftBodySchema,
  DuplicateWorkflowSchema,
  IdParamSchema,
  ListWorkflowsQuerySchema,
  SaveWorkflowBodySchema,
  SetWorkflowStatusSchema,
  SubmitDraftSchema,
  UpdateWorkflowSchema,
} from './workflow.schema';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  requirePermission('workflow.read'),
  validate(ListWorkflowsQuerySchema, 'query'),
  asyncHandler(ctrl.list)
);

// Lightweight picker list of ACTIVE workflows (id/name/version/type) for
// operational forms — raising a ticket, attaching a workflow to an audit.
// Any authenticated user: choosing a workflow to follow isn't a builder-admin
// capability, and gating it behind `workflow.read` empties the picker for
// operational roles. Full definitions stay behind `workflow.read` on GET /:id.
// MUST precede '/:id' so it isn't captured as an id.
router.get('/directory', asyncHandler(ctrl.directory));

// What this server can do: whether e-mail is set up, whether publishing needs a
// second person. Also before '/:id'.
router.get('/capabilities', requirePermission('workflow.read'), ctrl.capabilities);

router.post(
  '/',
  requirePermission('workflow.create'),
  validate(CreateWorkflowShellSchema),
  asyncHandler(ctrl.create)
);

router.get(
  '/:id',
  requirePermission('workflow.read'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.get)
);

router.put(
  '/:id',
  requirePermission('workflow.update'),
  validate(IdParamSchema, 'params'),
  validate(SaveWorkflowBodySchema),
  asyncHandler(ctrl.save)
);

router.delete(
  '/:id',
  requirePermission('workflow.delete'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.remove)
);

// Status-only update — Activate / Deactivate without re-running the builder.
// `save()` wipes and rebuilds all stages (cascading approvals/SLA/forms), so
// status changes must NOT go through that path.
router.patch(
  '/:id/status',
  requirePermission('workflow.update'),
  validate(IdParamSchema, 'params'),
  validate(SetWorkflowStatusSchema),
  asyncHandler(ctrl.setStatus)
);

router.post(
  '/:id/draft',
  requirePermission('workflow.update'),
  validate(IdParamSchema, 'params'),
  validate(DraftBodySchema),
  asyncHandler(ctrl.draftSave)
);

router.get(
  '/:id/draft',
  requirePermission('workflow.read'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.draftGet)
);

router.delete(
  '/:id/draft',
  requirePermission('workflow.update'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.draftDelete)
);

router.post(
  '/:id/draft/submit',
  requirePermission('workflow.update'),
  validate(IdParamSchema, 'params'),
  validate(SubmitDraftSchema),
  asyncHandler(ctrl.draftSubmit)
);

// Name and module. The stages are changed by publishing (PUT).
router.patch(
  '/:id',
  requirePermission('workflow.update'),
  validate(IdParamSchema, 'params'),
  validate(UpdateWorkflowSchema),
  asyncHandler(ctrl.updateDetails)
);

router.post(
  '/:id/duplicate',
  requirePermission('workflow.create'),
  validate(IdParamSchema, 'params'),
  validate(DuplicateWorkflowSchema),
  asyncHandler(ctrl.duplicate)
);

router.get(
  '/:id/versions',
  requirePermission('workflow.read'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.versions)
);

router.get(
  '/:id/insights',
  requirePermission('workflow.read'),
  validate(IdParamSchema, 'params'),
  asyncHandler(ctrl.insights)
);

export default router;
