/**
 * Connected records, mounted at /api/records. No permission of its own: every
 * call checks the permission and site of the records it touches.
 */
import { Router, type Request } from 'express';
import * as svc from './record-link.service';
import { requireAuth } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { featureHandler } from '../../lib/feature-setup';

const router = Router();
const h = featureHandler(svc.MIGRATION);
const uid = (req: Request) => req.user!.userId;
const p = (req: Request) => req.params as { type: string; id: string };

router.use(requireAuth);
router.get('/types', h(async (req, res) => { res.json(await svc.listTypes(uid(req))); }));
router.get('/search', validate(svc.SearchQuery, 'query'), h(async (req, res) => {
  const q = req.query as unknown as { type: string; q: string };
  res.json(await svc.search(q.type, q.q ?? '', uid(req)));
}));
router.post('/links/:id/remove', validate(svc.RemoveBody), h(async (req, res) => {
  await svc.unlink(p(req).id, req.body.reason, uid(req));
  res.status(204).end();
}));
router.get('/:type/:id/connections', validate(svc.RecordParams, 'params'), h(async (req, res) => { res.json(await svc.connections(p(req).type, p(req).id, uid(req))); }));
router.post('/:type/:id/links', validate(svc.RecordParams, 'params'), validate(svc.LinkBody), h(async (req, res) => { res.status(201).json(await svc.link(p(req).type, p(req).id, req.body, uid(req))); }));
router.post('/:type/:id/raise', validate(svc.RecordParams, 'params'), validate(svc.RaiseBody), h(async (req, res) => { res.status(201).json(await svc.raise(p(req).type, p(req).id, req.body, uid(req))); }));

export default router;
