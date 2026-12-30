/** Product recall: thin HTTP adapters. All logic lives in the services. */
import type { Request, Response } from 'express';
import { Unauthorized } from '../../lib/httpError';
import { prisma } from '../../lib/prisma';
import { resolveSiteScope, siteFilterFor } from '../../middleware/permissions';
import * as svc from './recall.service';
import * as analytics from './recall-analytics.service';
import { lookupBatches, lookupProducts, lookupTickets, lookupUsers } from '../../lib/record-lookups';
import { downloadRecordFile, listRecordFiles, uploadRecordFile, withdrawRecordFile, downloadType } from '../../lib/record-files';
import type { AnalyticsInput, ListInput } from './recall.schema';

const uid = (req: Request): string => {
  if (!req.user?.userId) throw Unauthorized();
  return req.user.userId;
};
const id = (req: Request) => req.params.id as string;
const child = (req: Request) => req.params.childId as string;
const q = <T>(req: Request) => req.query as unknown as T;

export const list = async (req: Request, res: Response) => res.json(await svc.list(q<ListInput>(req), uid(req)));
export const exportRows = async (req: Request, res: Response) => res.json(await svc.exportRows(q<ListInput>(req), uid(req)));
export const get = async (req: Request, res: Response) => res.json(await svc.getById(id(req), uid(req)));
export const create = async (req: Request, res: Response) => res.status(201).json(await svc.create(req.body, uid(req)));
export const updateDetails = async (req: Request, res: Response) => res.json(await svc.updateDetails(id(req), req.body, uid(req)));
export const updateCoordination = async (req: Request, res: Response) => res.json(await svc.updateCoordination(id(req), req.body, uid(req)));
export const updateClosure = async (req: Request, res: Response) => res.json(await svc.updateClosure(id(req), req.body, uid(req)));
export const transition = async (req: Request, res: Response) => res.json(await svc.transition(id(req), req.body, uid(req)));

export const addBatch = async (req: Request, res: Response) => res.status(201).json(await svc.addBatch(id(req), req.body, uid(req)));
export const updateBatch = async (req: Request, res: Response) => res.json(await svc.updateBatch(id(req), child(req), req.body, uid(req)));
export const removeBatch = async (req: Request, res: Response) => res.json(await svc.removeBatch(id(req), child(req), uid(req)));

export const addDistribution = async (req: Request, res: Response) => res.status(201).json(await svc.addDistribution(id(req), req.body, uid(req)));
export const addDistributions = async (req: Request, res: Response) => res.status(201).json(await svc.addDistributions(id(req), req.body, uid(req)));
export const updateDistribution = async (req: Request, res: Response) => res.json(await svc.updateDistribution(id(req), child(req), req.body, uid(req)));
export const withdrawDistribution = async (req: Request, res: Response) => res.json(await svc.withdrawDistribution(id(req), child(req), req.body.reason, uid(req)));
export const completeTrace = async (req: Request, res: Response) => res.json(await svc.completeTrace(id(req), uid(req)));
export const recordNotifications = async (req: Request, res: Response) => res.json(await svc.recordNotifications(id(req), req.body, uid(req)));

export const addReturn = async (req: Request, res: Response) => res.status(201).json(await svc.addReturn(id(req), req.body, uid(req)));
export const withdrawReturn = async (req: Request, res: Response) => res.json(await svc.withdrawReturn(id(req), child(req), req.body.reason, uid(req)));

export const addAuthority = async (req: Request, res: Response) => res.status(201).json(await svc.addAuthority(id(req), req.body, uid(req)));
export const updateAuthority = async (req: Request, res: Response) => res.json(await svc.updateAuthority(id(req), child(req), req.body, uid(req)));
export const addEffectiveness = async (req: Request, res: Response) => res.status(201).json(await svc.addEffectiveness(id(req), req.body, uid(req)));

export const addLink = async (req: Request, res: Response) => res.status(201).json(await svc.addLink(id(req), req.body, uid(req)));
export const removeLink = async (req: Request, res: Response) => res.json(await svc.removeLink(id(req), child(req), uid(req)));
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
export const tickets = async (req: Request, res: Response) => res.json(await lookupTickets(uid(req), term(req)));
export const users = async (req: Request, res: Response) => res.json(await lookupUsers(term(req)));
/** Complaints in the user's sites, to link to a recall. */
export const complaints = async (req: Request, res: Response) => {
  const site = siteFilterFor(await resolveSiteScope(uid(req)), null);
  const t = term(req);
  const c = t ? { contains: t, mode: 'insensitive' as const } : undefined;
  const rows = await prisma.complaint.findMany({
    where: { ...(site ? { siteId: site } : {}), status: { not: 'CANCELLED' }, ...(c ? { OR: [{ complaintNo: c }, { productName: c }, { batchNo: c }] } : {}) },
    orderBy: { receivedAt: 'desc' },
    take: 25,
    select: { id: true, complaintNo: true, productName: true, batchNo: true, status: true },
  });
  res.json({ available: true, data: rows.map((r) => ({ id: r.id, number: r.complaintNo, title: [r.productName, r.batchNo].filter(Boolean).join(' · '), state: r.status })) });
};
/** Recalls in the user's sites, to link from a complaint. */
export const recalls = async (req: Request, res: Response) => {
  const site = siteFilterFor(await resolveSiteScope(uid(req)), null);
  const t = term(req);
  const c = t ? { contains: t, mode: 'insensitive' as const } : undefined;
  const rows = await prisma.recall.findMany({
    where: { ...(site ? { siteId: site } : {}), status: { not: 'CANCELLED' }, ...(c ? { OR: [{ recallNo: c }, { title: c }, { productName: c }] } : {}) },
    orderBy: { initiatedAt: 'desc' },
    take: 25,
    select: { id: true, recallNo: true, title: true, status: true, isMock: true },
  });
  res.json({ available: true, data: rows.map((r) => ({ id: r.id, number: r.recallNo, title: r.title, state: r.status, type: r.isMock ? 'Mock recall' : 'Recall' })) });
};
