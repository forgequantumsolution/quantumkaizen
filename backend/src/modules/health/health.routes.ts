import { Router } from 'express';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { asyncHandler } from '../../lib/asyncHandler';
import { registry } from '../../lib/metrics';
import { bearerOf } from '../../lib/request-meta';
import { safeEqual } from '../../lib/mfa-crypto';

/**
 * Operational endpoints, outside /api and outside the rate limiter.
 *
 *   GET /health/live   the process is up. No dependencies: a database outage
 *                      must not make an orchestrator restart a healthy process.
 *   GET /health/ready  the process can serve traffic: the database answers.
 *                      503 when it does not, so a load balancer stops routing.
 *   GET /metrics       Prometheus text format. Needs `Authorization: Bearer
 *                      <METRICS_TOKEN>`; with no token configured it is off (404).
 */
const router = Router();

const READY_TIMEOUT_MS = 3000;

router.get('/health/live', (_req, res) => {
  res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()), timestamp: new Date().toISOString() });
});

router.get(
  '/health/ready',
  asyncHandler(async (_req, res) => {
    const started = Date.now();
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), READY_TIMEOUT_MS); }),
      ]);
      res.json({ status: 'ok', checks: { database: 'ok' }, databaseMs: Date.now() - started, timestamp: new Date().toISOString() });
    } catch {
      // The cause is not given to an unauthenticated caller.
      res.status(503).json({ status: 'unavailable', checks: { database: 'failed' }, timestamp: new Date().toISOString() });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }),
);

router.get(
  '/metrics',
  asyncHandler(async (req, res) => {
    if (!env.METRICS_TOKEN) return void res.status(404).json({ error: { message: 'Route not found' } });
    const token = bearerOf(req.headers.authorization);
    if (!token || !safeEqual(token, env.METRICS_TOKEN)) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      return void res.status(401).json({ error: { message: 'Unauthorized' } });
    }
    res.setHeader('Content-Type', registry.contentType);
    res.send(await registry.metrics());
  }),
);

export default router;
