import { randomUUID } from 'node:crypto';

/**
 * Small pure helpers shared by request logging and metrics. No imports from
 * the application, so they can be unit-tested directly.
 */

/**
 * A caller-supplied X-Request-Id is kept only when it is short and plain;
 * anything else is replaced, so the id is safe to write into logs and headers.
 */
export const sanitizeRequestId = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const v = value.trim();
  return /^[A-Za-z0-9._:-]{1,128}$/.test(v) ? v : undefined;
};

export const newRequestId = (): string => randomUUID();

/** The path without its query string: query strings can carry tokens. */
export const pathOnly = (url: string | undefined): string => (url ?? '').split('?')[0] || '/';

/**
 * Route label for metrics: the route *pattern* (/api/tickets/:id), never the
 * concrete path, so the number of label values stays bounded. Requests that
 * matched no route share one label.
 */
export const routeLabel = (req: { baseUrl?: string; originalUrl?: string; route?: { path?: unknown } }): string => {
  const p = req.route?.path;
  if (p === undefined || p === null) return 'unmatched';
  const pattern = typeof p === 'string' ? p : Array.isArray(p) ? p.map(String).join('|') : String(p);
  let base = req.baseUrl ?? '';
  // When a request ends in the error handler (a 401 from requireAuth, say)
  // Express has already reset baseUrl. The mount path is then recovered from
  // the request path: everything in front of the segments the pattern accounts for.
  if (!base && typeof p === 'string' && req.originalUrl) {
    const segments = pathOnly(req.originalUrl).split('/').filter(Boolean);
    const own = p.split('/').filter(Boolean).length;
    if (segments.length > own) base = `/${segments.slice(0, segments.length - own).join('/')}`;
  }
  const full = `${base}${pattern === '/' ? '' : pattern}`;
  return full || '/';
};

/** The token of an `Authorization: Bearer <token>` header. */
export const bearerOf = (header: unknown): string | undefined =>
  typeof header === 'string' && header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() || undefined : undefined;
