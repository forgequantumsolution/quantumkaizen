/** Column register, usage log and run consumables: thin HTTP adapters. All logic lives in column.service.ts. */
import type { Request, Response } from 'express';
import { Unauthorized } from '../../lib/httpError';
import * as svc from './column.service';
import type { ConsumableType } from './column.rules';
import type { ListInput } from './column.schema';

const uid = (req: Request): string => {
  if (!req.user?.userId) throw Unauthorized();
  return req.user.userId;
};
const id = (req: Request) => req.params.id as string;
const testId = (req: Request) => req.params.sampleTestId as string;
const term = (req: Request) => (typeof req.query.q === 'string' && req.query.q ? req.query.q : undefined);

export const overview = async (_req: Request, res: Response) => res.json(await svc.overview());
export const getSettings = async (_req: Request, res: Response) => res.json(await svc.getSettings());
export const updateSettings = async (req: Request, res: Response) => res.json(await svc.updateSettings(req.body, uid(req)));

export const products = async (req: Request, res: Response) => res.json(await svc.lookupProducts(term(req)));
export const methods = async (req: Request, res: Response) => res.json(await svc.lookupMethods(term(req)));
export const tests = async (req: Request, res: Response) => res.json(await svc.lookupTests(term(req)));
export const instruments = async (req: Request, res: Response) => res.json(await svc.lookupInstruments(term(req)));

export const list = async (req: Request, res: Response) => res.json(await svc.list(req.query as unknown as ListInput));
export const create = async (req: Request, res: Response) => res.status(201).json(await svc.create(req.body, uid(req)));
export const get = async (req: Request, res: Response) => res.json(await svc.getById(id(req), uid(req)));
export const update = async (req: Request, res: Response) => res.json(await svc.update(id(req), req.body, uid(req)));
export const transition = async (req: Request, res: Response) => res.json(await svc.transition(id(req), req.body, uid(req)));
export const logUsage = async (req: Request, res: Response) => res.status(201).json(await svc.logUsage(id(req), req.body, uid(req)));
export const correctUsage = async (req: Request, res: Response) => res.status(201).json(await svc.correctUsage(id(req), req.params.usageId as string, req.body, uid(req)));
export const history = async (req: Request, res: Response) => res.json(await svc.history(id(req)));
export const signatures = async (req: Request, res: Response) => res.json(await svc.signatures(id(req)));

export const consumables = async (req: Request, res: Response) => res.json(await svc.lookupConsumables(req.query.type as ConsumableType, term(req)));
export const runUsage = async (req: Request, res: Response) => res.json(await svc.getRunUsage(testId(req), uid(req)));
export const addConsumable = async (req: Request, res: Response) => res.status(201).json(await svc.addConsumable(testId(req), req.body, uid(req)));
export const withdrawConsumable = async (req: Request, res: Response) => res.json(await svc.withdrawConsumable(testId(req), req.params.lineId as string, req.body.reason, uid(req)));
