import type { Request, Response } from 'express';
import * as svc from './batch.service';
import type { ListBatchQuery } from './batch.schema';

const uid = (req: Request) => req.user?.userId;

export const list = async (req: Request, res: Response) => res.json(await svc.listBatches(req.query as unknown as ListBatchQuery));
export const get = async (req: Request, res: Response) => res.json(await svc.getBatch(req.params.id as string));
export const create = async (req: Request, res: Response) => res.status(201).json(await svc.createBatch(req.body, uid(req)));
export const update = async (req: Request, res: Response) => res.json(await svc.updateBatch(req.params.id as string, req.body, uid(req)));
