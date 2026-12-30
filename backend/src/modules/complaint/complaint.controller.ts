/** Market complaints: thin HTTP adapters. All logic lives in the services. */
import type { Request, Response } from 'express';
import { Unauthorized } from '../../lib/httpError';
import * as svc from './complaint.service';
import * as analytics from './complaint-analytics.service';
import { lookupBatches, lookupProducts, lookupRetainedSamples, lookupTickets, lookupUsers } from '../../lib/record-lookups';
import { downloadRecordFile, listRecordFiles, uploadRecordFile, withdrawRecordFile, downloadType } from '../../lib/record-files';
import type { AnalyticsInput, ListInput } from './complaint.schema';

const uid = (req: Request): string => {
  if (!req.user?.userId) throw Unauthorized();
  return req.user.userId;
};
const id = (req: Request) => req.params.id as string;
const q = <T>(req: Request) => req.query as unknown as T;

export const list = async (req: Request, res: Response) => res.json(await svc.list(q<ListInput>(req), uid(req)));
export const exportRows = async (req: Request, res: Response) => res.json(await svc.exportRows(q<ListInput>(req), uid(req)));
export const get = async (req: Request, res: Response) => res.json(await svc.getById(id(req), uid(req)));
export const create = async (req: Request, res: Response) => res.status(201).json(await svc.create(req.body, uid(req)));
export const updateIntake = async (req: Request, res: Response) => res.json(await svc.updateIntake(id(req), req.body, uid(req)));
export const classify = async (req: Request, res: Response) => res.json(await svc.classify(id(req), req.body, uid(req)));
export const assign = async (req: Request, res: Response) => res.json(await svc.assign(id(req), req.body.owner_id, uid(req)));
export const acknowledge = async (req: Request, res: Response) => res.json(await svc.acknowledge(id(req), req.body, uid(req)));
export const saveInvestigation = async (req: Request, res: Response) => res.json(await svc.saveInvestigation(id(req), req.body, uid(req)));
export const saveReportability = async (req: Request, res: Response) => res.json(await svc.saveReportability(id(req), req.body, uid(req)));
export const saveResponse = async (req: Request, res: Response) => res.json(await svc.saveResponse(id(req), req.body, uid(req)));
export const transition = async (req: Request, res: Response) => res.json(await svc.transition(id(req), req.body, uid(req)));
export const addLink = async (req: Request, res: Response) => res.status(201).json(await svc.addLink(id(req), req.body, uid(req)));
export const removeLink = async (req: Request, res: Response) => res.json(await svc.removeLink(id(req), req.params.linkId as string, uid(req)));
export const history = async (req: Request, res: Response) => res.json(await svc.history(id(req), uid(req)));
export const signatures = async (req: Request, res: Response) => res.json(await svc.signatures(id(req), uid(req)));
export const overview = async (req: Request, res: Response) => res.json(await analytics.overview(q<AnalyticsInput>(req), uid(req)));

// ── Files ──
export const listFiles = async (req: Request, res: Response) => {
  await svc.assertReadable(id(req), uid(req));
  res.json(await listRecordFiles(svc.ENTITY, id(req)));
};
export const uploadFile = async (req: Request, res: Response) => {
  await svc.assertFilesEditable(id(req), uid(req));
  res.status(201).json(await uploadRecordFile(svc.ENTITY, id(req), req.body, uid(req)));
};
export const downloadFile = async (req: Request, res: Response) => {
  await svc.assertReadable(id(req), uid(req));
  const f = await downloadRecordFile(svc.ENTITY, id(req), req.params.fileId as string);
  res.setHeader('Content-Type', downloadType(f.mimeType));
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(f.fileName)}"`);
  res.setHeader('X-Content-SHA256', f.sha256);
  res.send(Buffer.from(f.content));
};
export const withdrawFile = async (req: Request, res: Response) => {
  await svc.assertFilesEditable(id(req), uid(req));
  res.json(await withdrawRecordFile(svc.ENTITY, id(req), req.params.fileId as string, req.body.reason, uid(req)));
};

// ── Pickers ──
const term = (req: Request) => (typeof req.query.q === 'string' && req.query.q ? req.query.q : undefined);
export const products = async (req: Request, res: Response) => res.json(await lookupProducts(term(req)));
export const batches = async (req: Request, res: Response) =>
  res.json(await lookupBatches({ productId: typeof req.query.product_id === 'string' ? req.query.product_id : undefined, q: term(req) }));
export const retainedSamples = async (req: Request, res: Response) =>
  res.json(typeof req.query.batch_id === 'string' && req.query.batch_id ? await lookupRetainedSamples(req.query.batch_id) : { available: true, data: [] });
export const tickets = async (req: Request, res: Response) => res.json(await lookupTickets(uid(req), term(req)));
export const users = async (req: Request, res: Response) => res.json(await lookupUsers(term(req)));
