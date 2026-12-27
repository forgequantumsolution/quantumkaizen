import type { NextFunction, Request, Response } from 'express';
import { rateLimit as expressRateLimit, ipKeyGenerator } from 'express-rate-limit';
import { env } from '../config/env';
import { verifyToken } from '../lib/jwt';

/**
 * Small fixed-window limiter held in memory, per client address.
 * Good for one API process; behind several processes each keeps its own count,
 * which still caps a guessing attack at (limit × processes).
 */
export const rateLimit = (opts: { windowMs: number; max: number; message?: string }) => {
  const hits = new Map<string, { n: number; resetAt: number }>();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }, opts.windowMs);
  sweep.unref();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip ?? 'unknown';
    const now = Date.now();
    const e = hits.get(key);
    if (!e || e.resetAt <= now) { hits.set(key, { n: 1, resetAt: now + opts.windowMs }); return next(); }
    e.n++;
    if (e.n > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil((e.resetAt - now) / 1000)));
      return res.status(429).json({ error: { message: opts.message ?? 'Too many requests. Try again later.' } });
    }
    return next();
  };
};

// ── Configured limiters (express-rate-limit) ───────────────────────────────
// The hand-written limiter above is kept for the ERP interface, which sets its
// own numbers. The two below are driven by config/env.ts.

const passThrough = (_req: Request, _res: Response, next: NextFunction) => next();

export const rateLimitingOn = (nodeEnv: string, enabled: string): boolean => nodeEnv !== 'test' && enabled === 'true';

/**
 * Bucket a request is counted in. A signed-in user gets a bucket of their own,
 * so a whole site behind one office address does not share a single allowance.
 * The token is verified first: an invented token cannot open a fresh bucket.
 * Anonymous requests are counted per address (IPv6 by /56 network).
 */
export const rateLimitKey = (
  authorization: string | undefined,
  ip: string | undefined,
  verify: (token: string) => { userId: string } = verifyToken,
): string => {
  if (authorization?.startsWith('Bearer ')) {
    try {
      return `user:${verify(authorization.slice('Bearer '.length).trim()).userId}`;
    } catch {
      // fall through to the address
    }
  }
  return `ip:${ip ? ipKeyGenerator(ip) : 'unknown'}`;
};

const tooMany = (message: string) => (_req: Request, res: Response) => {
  res.status(429).json({ error: { message, details: { code: 'RATE_LIMITED' } } });
};

// `trust proxy` is validated by the library at first use and it objects to the
// permissive `true`; that setting is an operator decision (TRUST_PROXY) and is
// documented there instead. The IPv6 check reads the key function's source and
// does not see that rateLimitKey already applies ipKeyGenerator.
const validate = { trustProxy: false, keyGeneratorIpFallback: false } as const;

const on = rateLimitingOn(env.NODE_ENV, env.RATE_LIMIT_ENABLED);

/** Whole API. Mounted once on /api. */
export const apiLimiter = on
  ? expressRateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_SECONDS * 1000,
      limit: env.RATE_LIMIT_MAX,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req) => rateLimitKey(req.headers.authorization, req.ip),
      handler: tooMany('Too many requests. Wait a moment and try again.'),
      validate,
    })
  : passThrough;

/**
 * Sign-in, password reset and MFA. Always counted per address — the caller is
 * not yet proven to be anyone. The per-account lock handles the rest.
 */
export const authLimiter = on
  ? expressRateLimit({
      windowMs: env.AUTH_RATE_LIMIT_WINDOW_SECONDS * 1000,
      limit: env.AUTH_RATE_LIMIT_MAX,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: (req) => `ip:${req.ip ? ipKeyGenerator(req.ip) : 'unknown'}`,
      handler: tooMany('Too many sign-in attempts from this address. Try again in a few minutes.'),
      validate,
    })
  : passThrough;
