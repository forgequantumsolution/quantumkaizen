import type { Request, Response } from 'express';
import { qualityRecords } from './dashboard-records.service';
import type { RecordsQuery } from './dashboard.schema';

export const records = async (req: Request, res: Response) => {
  res.json(await qualityRecords(req.user!.userId, req.query as unknown as RecordsQuery));
};
