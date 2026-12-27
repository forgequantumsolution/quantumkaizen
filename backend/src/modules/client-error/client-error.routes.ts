import express, { Router } from 'express';
import { rateLimit } from '../../middleware/rate-limit';
import { verifyToken } from '../../lib/jwt';
import { bearerOf, sanitizeRequestId } from '../../lib/request-meta';
import { reportError } from '../../lib/errorReporter';
import { CLIENT_ERROR_BODY_LIMIT, ClientErrorSchema } from './client-error.schema';

/**
 * POST /api/client-errors — the web application reports an error it hit (the
 * error screen, window.onerror, an unhandled promise rejection).
 *
 * Open to anonymous callers, because the sign-in page can fail too. So it is
 * kept small and cheap: ten reports a minute per address, a body of 8 KB at
 * most, a fixed list of fields each cut to length, no database access. A
 * report is logged and counted (app_errors_total{kind="client"}); it never
 * raises an alert on its own.
 *
 * Mounted ahead of the general 15 MB JSON parser in app.ts so that the 8 KB
 * limit is the one that applies.
 */
const router = Router();

const limiter = rateLimit({ windowMs: 60_000, max: 10, message: 'Too many error reports.' });

router.post('/', limiter, express.json({ limit: CLIENT_ERROR_BODY_LIMIT }), (req, res) => {
  const parsed = ClientErrorSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: { message: 'Invalid error report' } });
  const report = parsed.data;

  // Signed in or not: a valid token adds the user id, anything else is ignored.
  let userId: string | undefined;
  const token = bearerOf(req.headers.authorization);
  if (token) {
    try { userId = verifyToken(token).userId; } catch { /* anonymous */ }
  }

  reportError(
    { name: 'ClientError', message: report.message, stack: report.stack },
    {
      kind: 'client',
      requestId: sanitizeRequestId(req.headers['x-request-id']),
      userId,
      clientPath: report.path,
      appVersion: report.appVersion,
      source: report.source,
    },
  );
  res.status(204).end();
});

export default router;
