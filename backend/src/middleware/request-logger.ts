import type { NextFunction, Request, RequestHandler, Response } from 'express';
import pinoHttp from 'pino-http';
import morgan from 'morgan';
import { env } from '../config/env';
import { jsonLogs, logger } from '../lib/logger';
import { newRequestId, pathOnly, sanitizeRequestId } from '../lib/request-meta';

/**
 * Gives every request an id before anything else runs. The id is written back
 * onto the incoming header, so the audit context (middleware/audit-context.ts)
 * picks up the same value: one id ties the log line, the audit entries and the
 * X-Request-Id response header together.
 */
export const requestId = (req: Request, res: Response, next: NextFunction) => {
  const id = sanitizeRequestId(req.headers['x-request-id']) ?? newRequestId();
  req.headers['x-request-id'] = id;
  res.setHeader('X-Request-Id', id);
  next();
};

const quiet = (url: string | undefined) => {
  const p = pathOnly(url);
  return p.startsWith('/health') || p === '/metrics';
};

type SerializedReq = { id?: unknown; method?: string; url?: string; headers?: Record<string, unknown>; remoteAddress?: string };

/**
 * One line per finished request.
 *   json   — pino: request id, method, path, status, duration, user id. No
 *            headers, no query string, no body.
 *   pretty — the coloured morgan line used in development.
 * Nothing in the test environment.
 */
export const requestLogger = (): RequestHandler => {
  if (env.NODE_ENV === 'test') return (_req, _res, next) => next();
  if (!jsonLogs) return morgan('dev');
  return pinoHttp({
    logger,
    genReqId: (req) => String(req.headers['x-request-id'] ?? newRequestId()),
    autoLogging: { ignore: (req) => quiet(req.url) },
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    customProps: (req) => {
      const user = (req as Request).user;
      return user ? { userId: user.userId, sessionId: user.sessionId } : {};
    },
    serializers: {
      req: (r: SerializedReq) => ({
        id: r.id,
        method: r.method,
        path: pathOnly(r.url),
        remoteAddress: r.remoteAddress,
        userAgent: r.headers?.['user-agent'],
      }),
      res: (r: { statusCode?: number }) => ({ statusCode: r.statusCode }),
    },
  }) as unknown as RequestHandler;
};
