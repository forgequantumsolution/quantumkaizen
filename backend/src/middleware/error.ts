import type { Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { HttpError } from '../lib/httpError';
import { reportError, requestContext } from '../lib/errorReporter';

export const notFoundHandler = (_req: Request, res: Response) => {
  res.status(404).json({ error: { message: 'Route not found' } });
};

export const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) => {
  if (err instanceof HttpError) {
    // A deliberate 5xx (a dependency is down, say) is still a server error to report.
    if (err.status >= 500) reportError(err, { kind: 'http', status: err.status, ...requestContext(_req) });
    return res.status(err.status).json({
      error: { message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        error: { message: 'Unique constraint violation', target: err.meta?.target },
      });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({ error: { message: 'Record not found' } });
    }
  }

  // A body the JSON parser refused (too large, not JSON) is the caller's
  // mistake: answer 4xx, and do not report it as a server error.
  const parser = err as { status?: unknown; expose?: unknown; type?: unknown } | null;
  if (parser && typeof parser === 'object' && parser.expose === true && typeof parser.status === 'number' && parser.status >= 400 && parser.status < 500) {
    const message = parser.type === 'entity.too.large' ? 'Request body too large' : parser.type === 'entity.parse.failed' ? 'Malformed request body' : 'Bad request';
    return res.status(parser.status).json({ error: { message } });
  }

  // Logged, counted and alerted in one place (lib/errorReporter.ts). It is
  // given the error and a short context: never the request body or headers.
  reportError(err, { kind: 'http', status: 500, ...requestContext(_req) });
  res.status(500).json({ error: { message: 'Internal server error' } });
};
