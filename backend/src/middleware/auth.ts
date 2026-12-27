import type { Request, Response, NextFunction } from 'express';
import { verifyToken, type JwtPayload } from '../lib/jwt';
import { HttpError, Unauthorized } from '../lib/httpError';
import { sessionRefusal, type SessionRefusal } from '../lib/session-state';
import { applyIdentityToAuditContext } from './audit-context';

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

const REFUSAL_MESSAGE: Record<SessionRefusal, string> = {
  ACCOUNT_DEACTIVATED: 'This account is deactivated.',
  ACCOUNT_LOCKED: 'This account is locked. Sign in again when the lock has run out, or ask an administrator.',
  SESSION_REVOKED: 'You have signed out of this session. Sign in again.',
  SESSION_SUPERSEDED: 'Your password was reset. Sign in again.',
};

/**
 * A valid token is not enough: the account must still be active and unlocked,
 * and the session must not have been ended (sign-out, administrator reset).
 * The account state is cached for a short time — see lib/session-state.ts.
 */
export const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(Unauthorized('Missing bearer token'));

  const token = header.slice('Bearer '.length).trim();
  let payload: JwtPayload;
  try {
    payload = verifyToken(token);
  } catch {
    return next(Unauthorized('Invalid or expired token'));
  }

  sessionRefusal(payload)
    .then((refusal) => {
      if (refusal) return next(new HttpError(401, REFUSAL_MESSAGE[refusal], { code: refusal }));
      req.user = payload;
      applyIdentityToAuditContext(payload);
      next();
    })
    .catch(next);
};
