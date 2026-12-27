import type { Request, Response } from 'express';
import * as svc from './module-admin.service';

export const overview = async (_req: Request, res: Response) => { res.json(await svc.overview()); };
export const adminOverview = async (_req: Request, res: Response) => { res.json(await svc.adminOverview()); };
export const toggle = async (req: Request, res: Response) => { res.json(await svc.setEnabled(req.params.key as string, req.body, req.user!.userId)); };
export const preview = async (req: Request, res: Response) => { res.json(await svc.previewLicense(req.body.license)); };
export const install = async (req: Request, res: Response) => { res.json(await svc.installLicense(req.body, req.user!.userId)); };
export const history = async (_req: Request, res: Response) => { res.json(await svc.licenseHistory()); };
