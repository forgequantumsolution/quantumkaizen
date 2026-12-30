/** Inspection management: thin HTTP adapters. All logic lives in the services. */
import type { Request, Response } from 'express';
import { Unauthorized } from '../../lib/httpError';
import * as svc from './inspection.service';
import * as analytics from './inspection-analytics.service';
import { readinessSnapshot } from './inspection-readiness.service';
import { lookupTickets, lookupUsers } from '../../lib/record-lookups';
import { downloadRecordFile, listRecordFiles, uploadRecordFile, withdrawRecordFile, downloadType } from '../../lib/record-files';
import type { AnalyticsInput, CommitmentListInput, DetailInput, ListInput } from './inspection.schema';

const uid = (req: Request): string => {
  if (!req.user?.userId) throw Unauthorized();
  return req.user.userId;
};
const id = (req: Request) => req.params.id as string;
const child = (req: Request) => req.params.childId as string;
const q = <T>(req: Request) => req.query as unknown as T;

export const options = async (_req: Request, res: Response) => res.json(svc.options());
export const overview = async (req: Request, res: Response) => res.json(await analytics.overview(q<AnalyticsInput>(req), uid(req)));
export const list = async (req: Request, res: Response) => res.json(await svc.list(q<ListInput>(req), uid(req)));
export const exportRows = async (req: Request, res: Response) => res.json(await svc.exportRows(q<ListInput>(req), uid(req)));
export const get = async (req: Request, res: Response) => res.json(await svc.getById(id(req), uid(req), q<DetailInput>(req).tz_offset));
export const create = async (req: Request, res: Response) => res.status(201).json(await svc.create(req.body, uid(req)));
export const update = async (req: Request, res: Response) => res.json(await svc.updateDetails(id(req), req.body, uid(req)));
export const saveOutcome = async (req: Request, res: Response) => res.json(await svc.saveOutcome(id(req), req.body, uid(req)));
export const approveResponse = async (req: Request, res: Response) => res.json(await svc.approveResponse(id(req), req.body, uid(req)));
export const saveSubmission = async (req: Request, res: Response) => res.json(await svc.saveSubmission(id(req), req.body, uid(req)));
export const transition = async (req: Request, res: Response) => res.json(await svc.transition(id(req), req.body, uid(req)));

// ── Request log ──
export const addRequest = async (req: Request, res: Response) => res.status(201).json(await svc.addRequest(id(req), req.body, uid(req)));
export const updateRequest = async (req: Request, res: Response) => res.json(await svc.updateRequest(id(req), child(req), req.body, uid(req)));

// ── Observations and commitments ──
export const addObservation = async (req: Request, res: Response) => res.status(201).json(await svc.addObservation(id(req), req.body, uid(req)));
export const updateObservation = async (req: Request, res: Response) => res.json(await svc.updateObservation(id(req), child(req), req.body, uid(req)));
export const saveObservationResponse = async (req: Request, res: Response) => res.json(await svc.saveObservationResponse(id(req), child(req), req.body, uid(req)));
export const withdrawObservation = async (req: Request, res: Response) => res.json(await svc.withdrawObservation(id(req), child(req), req.body.reason, uid(req)));
export const addCommitment = async (req: Request, res: Response) => res.status(201).json(await svc.addCommitment(id(req), child(req), req.body, uid(req)));
export const updateCommitment = async (req: Request, res: Response) => res.json(await svc.updateCommitment(id(req), child(req), req.body, uid(req)));
export const completeCommitment = async (req: Request, res: Response) => res.json(await svc.completeCommitment(id(req), child(req), req.body, uid(req)));
export const cancelCommitment = async (req: Request, res: Response) => res.json(await svc.cancelCommitment(id(req), child(req), req.body.reason, uid(req)));
export const listCommitments = async (req: Request, res: Response) => res.json(await svc.listCommitments(q<CommitmentListInput>(req), uid(req)));
export const exportCommitments = async (req: Request, res: Response) => res.json(await svc.exportCommitments(q<CommitmentListInput>(req), uid(req)));

// ── Readiness ──
export const startReadiness = async (req: Request, res: Response) => res.status(201).json(await svc.startReadiness(id(req), uid(req)));
export const addReadinessItem = async (req: Request, res: Response) => res.status(201).json(await svc.addReadinessItem(id(req), req.body, uid(req)));
export const updateReadinessItem = async (req: Request, res: Response) => res.json(await svc.updateReadinessItem(id(req), child(req), req.body, uid(req)));
export const snapshot = async (req: Request, res: Response) => res.json(await readinessSnapshot(id(req), uid(req)));

export const history = async (req: Request, res: Response) => res.json(await svc.history(id(req), uid(req)));
export const signatures = async (req: Request, res: Response) => res.json(await svc.signatures(id(req), uid(req)));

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
export const tickets = async (req: Request, res: Response) => res.json(await lookupTickets(uid(req), term(req)));
export const users = async (req: Request, res: Response) => res.json(await lookupUsers(term(req)));
export const documents = async (req: Request, res: Response) => res.json(await svc.lookupDocuments(uid(req), term(req)));
