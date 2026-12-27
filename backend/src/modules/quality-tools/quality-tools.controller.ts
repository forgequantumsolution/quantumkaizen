/** Quality tools on tickets: thin HTTP adapters. All logic lives in the services. */
import type { Request, Response } from 'express';
import { Unauthorized } from '../../lib/httpError';
import { lookupBatches, lookupProducts, lookupUsers } from '../../lib/record-lookups';
import { getEffectivePermissionKeys } from '../../middleware/permissions';
import * as svc from './quality-tools.service';
import * as analytics from './quality-tools-analytics.service';
import type { OverviewInput } from './quality-tools.schema';

const uid = (req: Request): string => {
  if (!req.user?.userId) throw Unauthorized();
  return req.user.userId;
};
const id = (req: Request) => req.params.id as string;
const row = (req: Request) => req.params.rowId as string;

export const context = async (req: Request, res: Response) => res.json(await svc.context(id(req), uid(req)));
export const bundle = async (req: Request, res: Response) => res.json(await svc.bundle(id(req), uid(req)));
export const readiness = async (req: Request, res: Response) => res.json(await svc.readiness(id(req), uid(req)));
export const history = async (req: Request, res: Response) => res.json(await svc.history(id(req), uid(req)));
export const overview = async (req: Request, res: Response) => res.json(await analytics.overview(req.query as unknown as OverviewInput, uid(req)));

// Investigation
export const saveInvestigation = async (req: Request, res: Response) => res.json(await svc.saveInvestigation(id(req), req.body, uid(req)));
export const addWhy = async (req: Request, res: Response) => res.status(201).json(await svc.addWhy(id(req), req.body, uid(req)));
export const updateWhy = async (req: Request, res: Response) => res.json(await svc.updateWhy(id(req), row(req), req.body, uid(req)));
export const removeWhy = async (req: Request, res: Response) => res.json(await svc.removeWhy(id(req), row(req), uid(req)));
export const addCause = async (req: Request, res: Response) => res.status(201).json(await svc.addCause(id(req), req.body, uid(req)));
export const updateCause = async (req: Request, res: Response) => res.json(await svc.updateCause(id(req), row(req), req.body, uid(req)));
export const removeCause = async (req: Request, res: Response) => res.json(await svc.removeCause(id(req), row(req), uid(req)));
export const completeInvestigation = async (req: Request, res: Response) => res.json(await svc.completeInvestigation(id(req), req.body, uid(req)));
export const reopenInvestigation = async (req: Request, res: Response) => res.json(await svc.reopenInvestigation(id(req), req.body.reason, uid(req)));

// Deviation
export const saveClassification = async (req: Request, res: Response) => res.json(await svc.saveClassification(id(req), req.body, uid(req)));
export const overrideDeviationClass = async (req: Request, res: Response) => res.json(await svc.overrideDeviationClass(id(req), req.body, uid(req)));
export const withdrawDeviationOverride = async (req: Request, res: Response) => res.json(await svc.withdrawDeviationOverride(id(req), req.body.reason, uid(req)));
export const saveRecurrence = async (req: Request, res: Response) => res.json(await svc.saveRecurrence(id(req), req.body, uid(req)));
export const addBatch = async (req: Request, res: Response) => res.status(201).json(await svc.addBatch(id(req), req.body, uid(req)));
export const updateBatch = async (req: Request, res: Response) => res.json(await svc.updateBatch(id(req), row(req), req.body, uid(req)));
export const removeBatch = async (req: Request, res: Response) => res.json(await svc.removeBatch(id(req), row(req), uid(req)));

// Actions
export const addAction = async (req: Request, res: Response) => res.status(201).json(await svc.addAction(id(req), req.body, uid(req)));
export const updateAction = async (req: Request, res: Response) => res.json(await svc.updateAction(id(req), row(req), req.body, uid(req)));
export const setActionStatus = async (req: Request, res: Response) => res.json(await svc.setActionStatus(id(req), row(req), req.body, uid(req)));
export const verifyAction = async (req: Request, res: Response) => res.json(await svc.verifyAction(id(req), row(req), req.body.note, uid(req)));

// Change control
export const saveArea = async (req: Request, res: Response) => res.json(await svc.saveArea(id(req), req.params.area as string, req.body, uid(req)));
export const signImpact = async (req: Request, res: Response) => res.json(await svc.signImpact(id(req), req.body, uid(req)));
export const reopenImpact = async (req: Request, res: Response) => res.json(await svc.reopenImpact(id(req), req.body.reason, uid(req)));
export const overrideChangeClass = async (req: Request, res: Response) => res.json(await svc.overrideChangeClass(id(req), req.body, uid(req)));
export const withdrawChangeOverride = async (req: Request, res: Response) => res.json(await svc.withdrawChangeOverride(id(req), req.body.reason, uid(req)));
export const saveReview = async (req: Request, res: Response) => res.json(await svc.saveReview(id(req), req.body, uid(req)));
export const signReview = async (req: Request, res: Response) => res.json(await svc.signReview(id(req), req.body, uid(req)));

// CAPA effectiveness
export const planCheck = async (req: Request, res: Response) => res.status(201).json(await svc.planCheck(id(req), req.body, uid(req)));
export const updateCheck = async (req: Request, res: Response) => res.json(await svc.updateCheck(id(req), row(req), req.body, uid(req)));
export const concludeCheck = async (req: Request, res: Response) => res.json(await svc.concludeCheck(id(req), row(req), req.body, uid(req)));

// Pickers
const term = (req: Request) => (typeof req.query.q === 'string' && req.query.q ? req.query.q : undefined);
export const users = async (req: Request, res: Response) => res.json(await lookupUsers(term(req)));
export const products = async (req: Request, res: Response) => res.json(await lookupProducts(term(req)));
export const batches = async (req: Request, res: Response) => res.json(await lookupBatches({ q: term(req) }));
export const documents = async (req: Request, res: Response) => res.json(await svc.lookupDocuments(uid(req), await getEffectivePermissionKeys(uid(req)), term(req)));
