import { createServer, type Server } from 'node:http';
import { env } from '../config/env';
import { registry } from '../lib/metrics';
import { bearerOf } from '../lib/request-meta';
import { safeEqual } from '../lib/mfa-crypto';

/**
 * Metrics listener for the job worker, which serves no HTTP otherwise. Without
 * it job_failures_total counted in the worker process is never scraped.
 *
 *   GET /metrics       Prometheus text format, `Authorization: Bearer <METRICS_TOKEN>`
 *   GET /health/live   200 while the process is up
 *
 * Off unless WORKER_METRICS_PORT and METRICS_TOKEN are both set.
 */
export const startWorkerMetricsServer = (log: (msg: string) => void): Server | null => {
  const port = env.WORKER_METRICS_PORT;
  const expected = env.METRICS_TOKEN;
  if (!port) return null;
  if (!expected) {
    log('WORKER_METRICS_PORT is set but METRICS_TOKEN is not: worker metrics are off.');
    return null;
  }
  const server = createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0];
    if (req.method === 'GET' && path === '/health/live') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return void res.end(JSON.stringify({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) }));
    }
    if (req.method !== 'GET' || path !== '/metrics') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return void res.end(JSON.stringify({ error: { message: 'Route not found' } }));
    }
    const token = bearerOf(req.headers.authorization);
    if (!token || !safeEqual(token, expected)) {
      res.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' });
      return void res.end(JSON.stringify({ error: { message: 'Unauthorized' } }));
    }
    registry
      .metrics()
      .then((body) => { res.writeHead(200, { 'Content-Type': registry.contentType }); res.end(body); })
      .catch(() => { res.writeHead(500); res.end(); });
  });
  server.on('error', (e) => log(`worker metrics listener failed: ${e.message}`));
  server.listen(port, () => log(`worker metrics on :${port}/metrics`));
  server.unref();
  return server;
};
