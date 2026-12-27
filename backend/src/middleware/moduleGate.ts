import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '../lib/httpError';
import { moduleForPath, moduleDef } from '../lib/modules/registry';
import { moduleSnapshot } from '../lib/modules/state';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Blocks the API of a module that is not available. Mounted once, ahead of
 * every module's routes: the registry says which paths belong to which module.
 *   off        → every request is refused
 *   read-only  → only reading is allowed, so records stay accessible after a
 *                licence expires
 */
export const moduleGate = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const key = moduleForPath(req.originalUrl.split('?')[0]!);
    if (!key) return next();
    const status = (await moduleSnapshot()).byKey.get(key);
    if (!status || status.state === 'on') return next();
    const name = moduleDef(key)?.name ?? key;
    if (status.state === 'off') {
      const unlicensed = status.reason === 'not_licensed';
      return next(new HttpError(403, unlicensed ? `${name} is not included in your licence.` : `${name} is switched off.`, { code: unlicensed ? 'MODULE_NOT_LICENSED' : 'MODULE_DISABLED', module: key }));
    }
    if (READ_METHODS.has(req.method)) return next();
    return next(new HttpError(403, `${name} is read-only because its licence has expired. Records can be viewed and exported, not changed.`, { code: 'MODULE_READ_ONLY', module: key }));
  } catch (err) {
    next(err);
  }
};
