import type { NextFunction, Request, Response } from 'express';
import client from 'prom-client';
import { env } from '../config/env';
import { routeLabel } from './request-meta';

/**
 * Prometheus metrics: the standard Node.js process metrics, the duration of
 * every HTTP request by method, route pattern and status, and the counters and
 * gauges further down (errors, job failures, refused sign-ins, database
 * reachability, licence expiry).
 */
export const registry = new client.Registry();
registry.setDefaultLabels({ service: 'quantum-kaizen-api' });
if (env.NODE_ENV !== 'test') client.collectDefaultMetrics({ register: registry });

export const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

/** Times each request. The route label is read when the response finishes, once the router has matched. */
export const metricsMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const route = routeLabel(req);
    if (route === '/metrics') return;
    httpRequestDuration.observe(
      { method: req.method, route, status_code: String(res.statusCode) },
      Number(process.hrtime.bigint() - start) / 1e9,
    );
    if (isSigninFailure(route, res.statusCode)) signinFailures.inc({ route, status_code: String(res.statusCode) });
  });
  next();
};

// ── Errors, jobs, sign-in ──────────────────────────────────────────────────

/**
 * Every error that reaches lib/errorReporter.ts. `kind` is http, client, job,
 * unhandledRejection or uncaughtException; `route` is a route pattern, the
 * literal `client`, or `job:<name>`; `status` is the HTTP status or `none`.
 */
export const appErrors = new client.Counter({
  name: 'app_errors_total',
  help: 'Errors reported by the application, by kind, route pattern and status',
  labelNames: ['kind', 'route', 'status'] as const,
  registers: [registry],
});

/** Database errors seen by the error reporter, by Prisma error code (P1001, P2024, ...) or class. */
export const dbErrors = new client.Counter({
  name: 'db_errors_total',
  help: 'Database (Prisma) errors that surfaced as an application error, by code',
  labelNames: ['code'] as const,
  registers: [registry],
});

/** Failed background jobs. Counted in the process that ran the job (see WORKER_METRICS_PORT). */
export const jobFailures = new client.Counter({
  name: 'job_failures_total',
  help: 'Background jobs that failed, by job name',
  // `job_name`, not `job`: Prometheus sets a `job` label of its own on every target.
  labelNames: ['job_name'] as const,
  registers: [registry],
});

/** What happened to an error alert: sent, suppressed (cooldown or per-minute ceiling) or failed. */
export const errorAlerts = new client.Counter({
  name: 'error_alerts_total',
  help: 'Error alerts by outcome: sent, suppressed or failed',
  labelNames: ['outcome'] as const,
  registers: [registry],
});

// Series that matter most start at 0 instead of appearing with their first
// event: Prometheus cannot compute an increase for a series it has never seen.
for (const kind of ['unhandledRejection', 'uncaughtException']) appErrors.inc({ kind, route: 'none', status: 'none' }, 0);
for (const outcome of ['sent', 'suppressed', 'failed']) errorAlerts.inc({ outcome }, 0);
jobFailures.inc({ job_name: 'audit-seal' }, 0);

const SIGNIN_ROUTES = new Set(['/api/auth/login', '/api/auth/mfa/verify', '/api/auth/sso/exchange']);
const SIGNIN_FAILURE_STATUSES = new Set([401, 403, 423, 429]);

/** A refused sign-in: read from the response, so the sign-in code itself is not touched. */
export const isSigninFailure = (route: string, status: number): boolean =>
  SIGNIN_ROUTES.has(route) && SIGNIN_FAILURE_STATUSES.has(status);

export const signinFailures = new client.Counter({
  name: 'auth_signin_failures_total',
  help: 'Refused sign-in requests (wrong password or code, locked account, rate limited), by route and status',
  labelNames: ['route', 'status_code'] as const,
  registers: [registry],
});

// ── Read at scrape time ────────────────────────────────────────────────────
// Both probes are skipped under test, and neither can fail a scrape.

const DB_PROBE_TIMEOUT_MS = 2000;
const probesOn = env.NODE_ENV !== 'test';

/** One SELECT 1 per scrape, shared by the two gauges below (they are collected at the same moment). */
let dbProbeRun: { at: number; result: Promise<{ up: boolean; seconds: number }> } | undefined;
const dbProbe = (): Promise<{ up: boolean; seconds: number }> => {
  if (dbProbeRun && Date.now() - dbProbeRun.at < 1000) return dbProbeRun.result;
  const result = (async () => {
    const started = process.hrtime.bigint();
    let timer: NodeJS.Timeout | undefined;
    let up = false;
    try {
      const { prisma } = await import('./prisma');
      await Promise.race([
        prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), DB_PROBE_TIMEOUT_MS); }),
      ]);
      up = true;
    } catch {
      up = false;
    } finally {
      if (timer) clearTimeout(timer);
    }
    return { up, seconds: Number(process.hrtime.bigint() - started) / 1e9 };
  })();
  dbProbeRun = { at: Date.now(), result };
  return result;
};

/** 1 when the database answered SELECT 1 within two seconds at scrape time, 0 when it did not. */
export const dbUp = new client.Gauge({
  name: 'db_up',
  help: '1 when the database answers, 0 when it does not (checked at scrape time)',
  registers: [registry],
  async collect() {
    if (probesOn) this.set((await dbProbe()).up ? 1 : 0);
  },
});

export const dbPingSeconds = new client.Gauge({
  name: 'db_ping_duration_seconds',
  help: 'Duration of the SELECT 1 run at scrape time (the two-second timeout when the database did not answer)',
  registers: [registry],
  async collect() {
    if (probesOn) this.set((await dbProbe()).seconds);
  },
});

/**
 * Days until each licensed module expires; negative once expired. A module
 * with a perpetual licence, or with no licence at all, has no sample.
 */
export const licenseDaysToExpiry = new client.Gauge({
  name: 'license_days_to_expiry',
  help: 'Days until the licence of a module expires (negative = expired); no sample for a perpetual licence',
  labelNames: ['module'] as const,
  registers: [registry],
  async collect() {
    if (!probesOn) return;
    try {
      const { moduleSnapshot } = await import('./modules/state');
      const snapshot = await moduleSnapshot();
      this.reset();
      for (const m of snapshot.statuses) if (m.days_left !== null) this.set({ module: m.key }, m.days_left);
    } catch {
      // Database or licence tables not reachable: keep the last values. db_up reports the outage.
    }
  },
});
