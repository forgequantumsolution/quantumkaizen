import type { NextFunction, Request, Response } from 'express';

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
