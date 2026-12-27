import type { Request, Response } from 'express';
import * as svc from './instrument-import.service';
import type { CommitInput, InspectInput, ListImportsQuery, PreviewInput } from './instrument-import.schema';

const uid = (req: Request) => req.user?.userId;

export const templates = async (_req: Request, res: Response) => res.json(await svc.listTemplates());
export const inspect = async (req: Request, res: Response) => res.json(await svc.inspectFile(req.body as InspectInput));
export const preview = async (req: Request, res: Response) => res.json(await svc.previewImport(req.body as PreviewInput, uid(req)));
export const commit = async (req: Request, res: Response) => res.status(201).json(await svc.commitImport(req.body as CommitInput, uid(req)));
export const list = async (req: Request, res: Response) => res.json(await svc.listImports(req.query as unknown as ListImportsQuery));
export const get = async (req: Request, res: Response) => res.json(await svc.getImport(req.params.id as string));
export const file = async (req: Request, res: Response) => {
  const f = await svc.getImportFile(req.params.id as string, uid(req));
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.fileName)}`);
  res.setHeader('X-Content-SHA256', f.fileSha256);
  res.send(Buffer.from(f.content));
};
