/**
 * The integration tables come from migration 20261227150000_instrument_import.
 * Until it is applied the rest of the application must keep working, so a
 * missing table is answered with a clear 503 instead of a 500.
 */
import { HttpError } from '../../lib/httpError';

export const MIGRATION = '20261227150000_instrument_import';

/** Prisma's "table does not exist" (P2021) and "column does not exist" (P2022). */
export const isMissingTable = (e: unknown): boolean => {
  const code = (e as { code?: string } | null)?.code;
  return code === 'P2021' || code === 'P2022';
};

export const notSetUp = (what: string) =>
  new HttpError(503, `${what} is not set up yet: database migration ${MIGRATION} has not been applied. Ask your administrator.`, { code: 'INTEGRATION_NOT_SET_UP', migration: MIGRATION });

/** Run a query on the integration tables; a missing table becomes the 503 above. */
export const whenSetUp = async <T>(what: string, run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (e) {
    if (isMissingTable(e)) throw notSetUp(what);
    throw e;
  }
};
