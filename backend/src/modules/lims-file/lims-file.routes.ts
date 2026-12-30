/** LIMS 3.0 — record files (raw data), mounted at /api/lims-files. */
import { Router, type Request, type Response } from 'express';
import * as svc from './lims-file.service';
import { validate } from '../../middleware/validate';
import { requireAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/permissions';
import { asyncHandler } from '../../lib/asyncHandler';
import { downloadType } from '../../lib/record-files';

const router = Router();
router.use(requireAuth);
const uid = (req: Request) => req.user?.userId;

router.get('/', requirePermission('result.read'), validate(svc.ListSchema, 'query'), asyncHandler(async (req: Request, res: Response) => {
  res.json(await svc.listFiles(String(req.query.entity_type), String(req.query.entity_id)));
}));
router.post('/', requirePermission('result.enter'), validate(svc.UploadSchema), asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(await svc.uploadFile(req.body, uid(req)));
}));
router.get('/:id/download', requirePermission('result.read'), asyncHandler(async (req: Request, res: Response) => {
  const f = await svc.downloadFile(req.params.id as string);
  res.setHeader('Content-Type', downloadType(f.mimeType));
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(f.fileName)}"`);
  res.setHeader('X-Content-SHA256', f.sha256);
  res.send(Buffer.from(f.content));
}));
router.post('/:id/withdraw', requirePermission('result.enter'), validate(svc.WithdrawSchema), asyncHandler(async (req: Request, res: Response) => {
  res.json(await svc.withdrawFile(req.params.id as string, req.body.reason, uid(req)));
}));

export default router;
