import type { Request, Response } from 'express';
import * as svc from './webhook.service';
import type { CreateEndpointInput, ListDeliveriesQuery, UpdateEndpointInput } from './webhook.schema';

const uid = (req: Request) => req.user?.userId;

export const events = async (_req: Request, res: Response) => res.json(svc.eventCatalogue());
export const list = async (_req: Request, res: Response) => res.json(await svc.listEndpoints());
export const create = async (req: Request, res: Response) => res.status(201).json(await svc.createEndpoint(req.body as CreateEndpointInput, uid(req)));
export const update = async (req: Request, res: Response) => res.json(await svc.updateEndpoint(req.params.id as string, req.body as UpdateEndpointInput));
export const remove = async (req: Request, res: Response) => { await svc.removeEndpoint(req.params.id as string); res.status(204).send(); };
export const test = async (req: Request, res: Response) => res.json(await svc.sendTestEvent(req.params.id as string, uid(req)));
export const deliveries = async (req: Request, res: Response) => res.json(await svc.listDeliveries(req.query as unknown as ListDeliveriesQuery));
export const delivery = async (req: Request, res: Response) => res.json(await svc.getDelivery(req.params.id as string));
