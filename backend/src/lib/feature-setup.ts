/**
 * A feature whose tables come from a migration that may not be applied yet.
 * Until it is, the rest of the application must keep working, so a missing
 * table or column is answered with a clear 503 instead of a 500.
 */
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { HttpError } from './httpError';

/** Prisma's "table does not exist" (P2021) and "column does not exist" (P2022). */
export const isMissingTable = (e: unknown): boolean => {
  const code = (e as { code?: string } | null)?.code;
  return code === 'P2021' || code === 'P2022';
};

export const notSetUp = (migration: string) =>
  new HttpError(503, 'This feature is not set up yet: apply the database migration', { code: 'FEATURE_NOT_SET_UP', migration });

/** Turn a missing-table error into the 503 above; anything else passes through. */
export const asSetUpError = (e: unknown, migration: string): unknown => (isMissingTable(e) ? notSetUp(migration) : e);

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

/** `asyncHandler` for the routes of such a feature. */
export const featureHandler = (migration: string) => (fn: Handler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve()
      .then(() => fn(req, res, next))
      .catch((e) => next(asSetUpError(e, migration)));
  };
