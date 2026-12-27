import type { Request, Response } from 'express';
import * as types from './dms-type.service';
import * as copies from './dms-copy.service';
import * as prints from './dms-print.service';
import * as dcr from './dms-dcr.service';
import * as control from './dms-effectivity.service';
import * as analytics from './dms-control-analytics.service';
import type {
  ControlProfileInput, CreateDcrInput, DestroyCopyInput, DistributionInput, DocumentTypeInput, DocumentTypeUpdateInput, FlagCopyInput,
  IssueCopyInput, ListCopiesQuery, ListDcrQuery, PrintInput, RequestCopyInput, SignInput, UpdateDcrInput,
} from './dms-control.schema';

const uid = (req: Request) => req.user?.userId;
const id = (req: Request) => req.params.id as string;

// ── Document types ──
export const listTypes = async (req: Request, res: Response) => { res.json(await types.listTypes({ includeInactive: req.query.include_inactive === 'true' })); };
export const getType = async (req: Request, res: Response) => { res.json(await types.getType(id(req))); };
export const createType = async (req: Request, res: Response) => { res.status(201).json(await types.createType(req.body as DocumentTypeInput, uid(req))); };
export const updateType = async (req: Request, res: Response) => { res.json(await types.updateType(id(req), req.body as DocumentTypeUpdateInput, uid(req))); };

// ── Controlled copies ──
export const listCopies = async (req: Request, res: Response) => { res.json(await copies.listCopies(req.query as unknown as ListCopiesQuery, uid(req))); };
export const reconciliation = async (req: Request, res: Response) => { res.json(await copies.reconciliation(uid(req))); };
export const requestCopy = async (req: Request, res: Response) => { res.status(201).json(await copies.requestCopy(id(req), req.body as RequestCopyInput, uid(req))); };
export const approveCopy = async (req: Request, res: Response) => { res.json(await copies.approveCopy(id(req), uid(req))); };
export const rejectCopy = async (req: Request, res: Response) => { res.json(await copies.rejectCopy(id(req), (req.body as { reason: string }).reason, uid(req))); };
export const cancelCopy = async (req: Request, res: Response) => { res.json(await copies.cancelCopy(id(req), uid(req))); };
export const issueCopy = async (req: Request, res: Response) => { res.json(await copies.issueCopy(id(req), req.body as IssueCopyInput, uid(req))); };
export const flagCopy = async (req: Request, res: Response) => { res.json(await copies.flagCopyForRetrieval(id(req), req.body as FlagCopyInput, uid(req))); };
export const retrieveCopy = async (req: Request, res: Response) => { res.json(await copies.retrieveCopy(id(req), (req.body as { note?: string | null }).note, uid(req))); };
export const destroyCopy = async (req: Request, res: Response) => { res.json(await copies.destroyCopy(id(req), req.body as DestroyCopyInput, uid(req))); };

// ── Print and download ──
export const print = async (req: Request, res: Response) => {
  const input = req.body as PrintInput;
  const out = await prints.printDocument(id(req), input, uid(req));
  // A printout names who printed it and when: it must never be served from a cache.
  res.setHeader('Cache-Control', 'no-store');
  if (out.kind === 'html') { res.json(out.body); return; }
  res.setHeader('Content-Type', out.mime);
  res.setHeader('Content-Disposition', `${input.action === 'DOWNLOAD' ? 'attachment' : 'inline'}; filename="${out.fileName}"`);
  res.setHeader('X-Document-Stamped', String(out.stamped));
  res.send(Buffer.from(out.bytes));
};
export const printLog = async (req: Request, res: Response) => { res.json(await prints.listPrintLog(id(req))); };

// ── Change requests ──
export const listDcrs = async (req: Request, res: Response) => { res.json(await dcr.listDcrs(req.query as unknown as ListDcrQuery, uid(req))); };
export const getDcr = async (req: Request, res: Response) => { res.json(await dcr.getDcr(id(req))); };
export const createDcr = async (req: Request, res: Response) => { res.status(201).json(await dcr.createDcr(req.body as CreateDcrInput, uid(req))); };
export const updateDcr = async (req: Request, res: Response) => { res.json(await dcr.updateDcr(id(req), req.body as UpdateDcrInput, uid(req))); };
export const submitDcr = async (req: Request, res: Response) => { res.json(await dcr.submitDcr(id(req), uid(req))); };
export const approveDcr = async (req: Request, res: Response) => { res.json(await dcr.approveDcr(id(req), req.body as SignInput, uid(req))); };
export const rejectDcr = async (req: Request, res: Response) => { res.json(await dcr.rejectDcr(id(req), (req.body as { reason: string }).reason, uid(req))); };
export const cancelDcr = async (req: Request, res: Response) => { res.json(await dcr.cancelDcr(id(req), (req.body as { reason: string }).reason, uid(req))); };

// ── Distribution and effectivity ──
export const getControl = async (req: Request, res: Response) => { res.json(await control.getControl(id(req))); };
export const setDistribution = async (req: Request, res: Response) => { res.json(await control.setDistribution(id(req), req.body as DistributionInput, uid(req))); };
export const distribute = async (req: Request, res: Response) => { res.json(await control.distributeCurrent(id(req), uid(req))); };
export const updateProfile = async (req: Request, res: Response) => { res.json(await control.updateProfile(id(req), req.body as ControlProfileInput, uid(req))); };
export const cancelScheduled = async (req: Request, res: Response) => { res.json(await control.cancelScheduled(id(req), (req.body as { reason: string }).reason, uid(req))); };

// ── Dashboard ──
export const controlOverview = async (req: Request, res: Response) => { res.json(await analytics.controlOverview(uid(req))); };
