import { createHash } from 'node:crypto';
import { hostname } from 'node:os';
import { env } from '../config/env';
import { jsonLogs, logger } from './logger';
import { appErrors, dbErrors, errorAlerts, jobFailures } from './metrics';
import { routeLabel, sanitizeRequestId } from './request-meta';

/**
 * One place every error goes through: the central error handler, the process
 * level handlers, failed jobs and errors reported by the web application.
 *
 *   1. log     one structured line (request id, user id, route pattern, stack)
 *   2. count   app_errors_total{kind,route,status}
 *   3. alert   a JSON POST to ERROR_WEBHOOK_URL, for server errors and
 *              unhandled failures only, de-duplicated and rate limited
 *   4. Sentry  only when SENTRY_DSN is set and @sentry/node is installed
 *
 * What never leaves this module: request bodies, headers, query strings. The
 * caller passes a short context, never the request. Error text is scrubbed
 * (see `scrub`) before it is logged or posted, because a message written by a
 * library can quote the data it failed on.
 */

export type ErrorKind = 'http' | 'client' | 'job' | 'unhandledRejection' | 'uncaughtException';

export interface ErrorContext {
  kind: ErrorKind;
  /** HTTP status sent to the caller, when there is one. */
  status?: number;
  /** Route pattern (/api/tickets/:id), never the concrete path. */
  route?: string;
  method?: string;
  requestId?: string;
  userId?: string;
  /** Job or queue name, for kind `job`. */
  job?: string;
  /** Kind `client` only: page path and build of the web application. */
  clientPath?: string;
  appVersion?: string;
  source?: string;
}

// ── Scrubbing ──────────────────────────────────────────────────────────────

const SENSITIVE_KEY = '[\\w-]*(?:password|passwd|secret|token|api[_-]?key|authorization|cookie)[\\w-]*';
const KEY_VALUE = new RegExp(`(["']?)\\b(${SENSITIVE_KEY})\\1\\s*[:=]\\s*("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|[^\\s,;&)}\\]]+)`, 'gi');

/**
 * Removes what must not reach a log or an alert from free text: credentials in
 * a URL, query strings, bearer tokens, JWTs, `password=...` style pairs and
 * e-mail addresses. Best effort on text the application did not write.
 */
export const scrub = (text: string): string =>
  text
    .replace(/:\/\/[^/\s:@]+:[^/\s@]+@/g, '://[redacted]@')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[redacted-jwt]')
    .replace(KEY_VALUE, '$2=[redacted]')
    .replace(/(\/[^\s?"'<>()]*)\?[^\s"'<>)]*/g, '$1?[redacted]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]');

const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max)}…` : s);

export interface NormalizedError {
  name: string;
  /** Scrubbed, up to 2000 characters. */
  message: string;
  /** Scrubbed, up to 6000 characters. */
  stack?: string;
  code?: string;
}

const MAX_MESSAGE = 2000;
const MAX_STACK = 6000;

export const normalizeError = (err: unknown): NormalizedError => {
  if (err && typeof err === 'object') {
    const e = err as { name?: unknown; message?: unknown; stack?: unknown; code?: unknown; errorCode?: unknown };
    const code = typeof e.code === 'string' ? e.code : typeof e.errorCode === 'string' ? e.errorCode : undefined;
    return {
      name: typeof e.name === 'string' && e.name ? clip(e.name, 80) : 'Error',
      message: clip(scrub(typeof e.message === 'string' ? e.message : 'Non-error object thrown'), MAX_MESSAGE),
      ...(typeof e.stack === 'string' ? { stack: clip(scrub(e.stack), MAX_STACK) } : {}),
      ...(code ? { code: clip(code, 40) } : {}),
    };
  }
  return { name: 'NonError', message: clip(scrub(typeof err === 'string' ? err : `Non-error value thrown (${typeof err})`), MAX_MESSAGE) };
};

/** First line of the message, for an alert: a multi-line message (Prisma) quotes the failing call below it. */
const headline = (message: string): string => clip((message.split('\n').find((l) => l.trim()) ?? '').trim(), 300);

/** First stack frame in application code, as `file:line`; falls back to the first frame. */
export const topFrame = (stack: string | undefined): string | undefined => {
  if (!stack) return undefined;
  const frames = stack.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('at '));
  const own = frames.find((l) => !l.includes('node_modules') && !l.includes('node:')) ?? frames[0];
  if (!own) return undefined;
  const m = own.match(/([^\s()]+):(\d+):\d+\)?$/);
  if (!m) return clip(own, 160);
  const file = m[1].replace(/^file:\/\//, '').split(/[\\/]/).slice(-3).join('/');
  return `${file}:${m[2]}`;
};

/**
 * The identity of an error for de-duplication. Ids and numbers in the message
 * are levelled, so "ticket 41 not found" and "ticket 42 not found" are one error.
 */
export const fingerprintOf = (e: NormalizedError, ctx: Pick<ErrorContext, 'kind' | 'route' | 'status' | 'job'>): string => {
  const message = headline(e.message)
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '#')
    .replace(/\b[0-9a-f]{12,}\b/g, '#')
    .replace(/\d+/g, '#');
  const parts = [ctx.kind, e.name, e.code ?? '', ctx.route ?? ctx.job ?? '', String(ctx.status ?? ''), message, topFrame(e.stack) ?? ''];
  return createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 12);
};

// ── De-duplication and rate limit ──────────────────────────────────────────

export type GateDecision =
  | { send: true; /** Times this same error was held back since its last alert. */ repeats: number; /** Alerts of any kind dropped by the per-minute ceiling since the last one sent. */ dropped: number }
  | { send: false; reason: 'cooldown' | 'cap' };

/**
 * Decides whether an alert goes out. Held in memory, per process: the same
 * fingerprint at most once per cooldown, and at most `maxPerMinute` alerts in
 * any one minute whatever they are. An outage that raises ten thousand errors
 * posts a handful of messages.
 */
export class AlertGate {
  private last = new Map<string, { at: number; repeats: number }>();
  private windowStart = 0;
  private windowCount = 0;
  private dropped = 0;

  constructor(private opts: { cooldownMs: () => number; maxPerMinute: () => number; maxEntries?: number }) {}

  decide(fingerprint: string, now: number = Date.now()): GateDecision {
    const cooldown = this.opts.cooldownMs();
    const seen = this.last.get(fingerprint);
    if (seen && cooldown > 0 && now - seen.at < cooldown) {
      seen.repeats++;
      return { send: false, reason: 'cooldown' };
    }
    if (now - this.windowStart >= 60_000) { this.windowStart = now; this.windowCount = 0; }
    if (this.windowCount >= this.opts.maxPerMinute()) {
      this.dropped++;
      return { send: false, reason: 'cap' };
    }
    this.windowCount++;
    const decision: GateDecision = { send: true, repeats: seen?.repeats ?? 0, dropped: this.dropped };
    this.dropped = 0;
    this.last.delete(fingerprint); // re-insert: the map stays ordered oldest first
    this.last.set(fingerprint, { at: now, repeats: 0 });
    this.prune(now, cooldown);
    return decision;
  }

  private prune(now: number, cooldown: number) {
    const max = this.opts.maxEntries ?? 1000;
    if (this.last.size <= max) return;
    for (const [k, v] of this.last) if (now - v.at >= cooldown) this.last.delete(k);
    for (const k of this.last.keys()) {
      if (this.last.size <= max) break;
      this.last.delete(k);
    }
  }

  get size() { return this.last.size; }
}

// ── Alert payload and delivery ─────────────────────────────────────────────

export interface AlertPayload {
  /** The whole alert as one line of text: what Slack and Teams incoming webhooks show. */
  text: string;
  service: string;
  environment: string;
  host: string;
  severity: 'critical' | 'error';
  kind: ErrorKind;
  error: string;
  message: string;
  code?: string;
  status?: number;
  method?: string;
  route?: string;
  job?: string;
  where?: string;
  requestId?: string;
  userId?: string;
  fingerprint: string;
  repeatsSinceLastAlert: number;
  alertsDroppedByRateLimit: number;
  timestamp: string;
}

const SERVICE = 'quantum-kaizen-api';

/** Built from a fixed list of fields. There is no way to pass a request, a body or a header in. */
export const buildAlert = (
  e: NormalizedError,
  ctx: ErrorContext,
  fingerprint: string,
  counts: { repeats: number; dropped: number } = { repeats: 0, dropped: 0 },
  now: Date = new Date(),
): AlertPayload => {
  const message = headline(e.message);
  const where = topFrame(e.stack);
  const target = ctx.kind === 'job' ? `job ${ctx.job ?? 'unknown'}` : ctx.route ? `${ctx.method ?? ''} ${ctx.route}`.trim() : ctx.kind;
  const severity = ctx.kind === 'uncaughtException' ? 'critical' : 'error';
  const lines = [
    `[${SERVICE} ${env.NODE_ENV}] ${ctx.kind}${ctx.status ? ` ${ctx.status}` : ''} on ${target}: ${e.name}: ${message}`,
    [where ? `at ${where}` : '', ctx.requestId ? `request ${ctx.requestId}` : '', `fingerprint ${fingerprint}`].filter(Boolean).join(' | '),
  ];
  if (counts.repeats > 0) lines.push(`Repeated ${counts.repeats} more time(s) since the last alert for this error.`);
  if (counts.dropped > 0) lines.push(`${counts.dropped} other alert(s) were dropped by the per-minute limit.`);
  return {
    text: lines.join('\n'),
    service: SERVICE,
    environment: env.NODE_ENV,
    host: hostname(),
    severity,
    kind: ctx.kind,
    error: e.name,
    message,
    ...(e.code ? { code: e.code } : {}),
    ...(ctx.status ? { status: ctx.status } : {}),
    ...(ctx.method ? { method: ctx.method } : {}),
    ...(ctx.route ? { route: ctx.route } : {}),
    ...(ctx.job ? { job: ctx.job } : {}),
    ...(where ? { where } : {}),
    ...(ctx.requestId ? { requestId: ctx.requestId } : {}),
    ...(ctx.userId ? { userId: ctx.userId } : {}),
    fingerprint,
    repeatsSinceLastAlert: counts.repeats,
    alertsDroppedByRateLimit: counts.dropped,
    timestamp: now.toISOString(),
  };
};

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number }>;

const WEBHOOK_TIMEOUT_MS = 3000;

/**
 * Posts one alert. Resolves true when the receiver accepted it and false for
 * anything else: a refusal, a timeout, an unreachable host, a fetch that
 * throws. It never rejects.
 */
export const postAlert = async (
  url: string,
  body: unknown,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
  timeoutMs: number = WEBHOOK_TIMEOUT_MS,
): Promise<boolean> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return !!res?.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

// ── Settings (overridable in unit tests) ───────────────────────────────────

interface Settings {
  webhookUrl: string | undefined;
  webhookFormat: 'generic' | 'text';
  cooldownSeconds: number;
  maxPerMinute: number;
  fetchImpl: FetchLike | undefined;
}

const defaults = (): Settings => ({
  webhookUrl: env.ERROR_WEBHOOK_URL,
  webhookFormat: env.ERROR_WEBHOOK_FORMAT,
  cooldownSeconds: env.ERROR_ALERT_COOLDOWN_SECONDS,
  maxPerMinute: env.ERROR_ALERT_MAX_PER_MINUTE,
  fetchImpl: undefined,
});

let settings: Settings = defaults();
const newGate = () => new AlertGate({ cooldownMs: () => settings.cooldownSeconds * 1000, maxPerMinute: () => settings.maxPerMinute });
let gate = newGate();
const pending = new Set<Promise<unknown>>();
let lastDeliveryWarning = 0;

/** Unit tests only: replace settings and forget what has been alerted. */
export const configureErrorReporter = (override: Partial<Settings> = {}) => {
  settings = { ...defaults(), ...override };
  gate = newGate();
  lastDeliveryWarning = 0;
};

/** Waits for alerts still on their way, up to `timeoutMs`. Used before the process exits. */
export const flushAlerts = async (timeoutMs = 2000): Promise<void> => {
  if (pending.size === 0) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.allSettled([...pending]),
    new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); }),
  ]);
  if (timer) clearTimeout(timer);
};

/** Server errors and unhandled failures raise an alert. Errors of the web application are logged and counted only. */
export const isAlertable = (ctx: Pick<ErrorContext, 'kind' | 'status'>): boolean =>
  ctx.kind === 'job' || ctx.kind === 'unhandledRejection' || ctx.kind === 'uncaughtException' || (ctx.kind === 'http' && (ctx.status ?? 500) >= 500);

const track = (p: Promise<unknown>) => {
  pending.add(p);
  void p.finally(() => pending.delete(p));
};

const sendAlert = (e: NormalizedError, ctx: ErrorContext, fingerprint: string) => {
  const url = settings.webhookUrl;
  if (!url) return;
  const decision = gate.decide(fingerprint);
  if (!decision.send) { errorAlerts.inc({ outcome: 'suppressed' }); return; }
  const payload = buildAlert(e, ctx, fingerprint, decision);
  const body = settings.webhookFormat === 'text' ? { text: payload.text } : payload;
  track(
    postAlert(url, body, settings.fetchImpl).then((ok) => {
      errorAlerts.inc({ outcome: ok ? 'sent' : 'failed' });
      // The address is a credential and is not logged. One warning a minute at most.
      if (!ok && Date.now() - lastDeliveryWarning >= 60_000) {
        lastDeliveryWarning = Date.now();
        logger.warn({ fingerprint }, 'error-alert-not-delivered');
      }
    }),
  );
};

// ── Optional Sentry ────────────────────────────────────────────────────────

interface SentryLike {
  init(options: Record<string, unknown>): unknown;
  captureException(err: unknown, hint?: Record<string, unknown>): unknown;
}

let sentry: Promise<SentryLike | null> | undefined;

/**
 * @sentry/node is not a dependency of this project. It is loaded by name at
 * run time, so the application builds and runs without it; when the package is
 * absent the DSN is ignored and a warning is logged once.
 */
const loadSentry = (): Promise<SentryLike | null> => {
  if (!env.SENTRY_DSN) return Promise.resolve(null);
  sentry ??= (async () => {
    try {
      const name = '@sentry/node';
      const mod = (await import(name)) as SentryLike & { default?: SentryLike };
      const api = typeof mod.init === 'function' ? mod : mod.default;
      if (!api || typeof api.init !== 'function') return null;
      // No default integrations: Sentry receives exactly what this module
      // passes it and installs no process handlers of its own.
      api.init({ dsn: env.SENTRY_DSN, environment: env.NODE_ENV, sendDefaultPii: false, defaultIntegrations: false, integrations: [] });
      logger.info('sentry-enabled');
      return api;
    } catch {
      logger.warn('SENTRY_DSN is set but the @sentry/node package is not installed: errors are not sent to Sentry');
      return null;
    }
  })();
  return sentry;
};

const sendToSentry = (e: NormalizedError, ctx: ErrorContext, fingerprint: string) => {
  if (!env.SENTRY_DSN) return;
  track(
    loadSentry()
      .then((api) => {
        if (!api) return;
        // A copy carrying the scrubbed text, not the original error object.
        const copy = new Error(e.message);
        copy.name = e.name;
        if (e.stack) copy.stack = e.stack;
        api.captureException(copy, {
          fingerprint: [fingerprint],
          tags: { kind: ctx.kind, route: ctx.route ?? ctx.job ?? 'none', status: String(ctx.status ?? 'none') },
          extra: { requestId: ctx.requestId, userId: ctx.userId, method: ctx.method },
        });
      })
      .catch(() => undefined),
  );
};

// ── The one entry point ────────────────────────────────────────────────────

const dbErrorCode = (e: NormalizedError): string | undefined => {
  if (!e.name.startsWith('PrismaClient')) return undefined;
  if (e.code) return e.code;
  return e.name.replace(/^PrismaClient/, '').replace(/Error$/, '').toLowerCase() || 'unknown';
};

/**
 * Report an error. Synchronous for the caller: it returns once the error is
 * logged and counted; the alert is posted in the background. It does not throw.
 */
export const reportError = (err: unknown, ctx: ErrorContext): void => {
  try {
    const e = normalizeError(err);
    const fingerprint = fingerprintOf(e, ctx);
    const route = ctx.kind === 'client' ? 'client' : ctx.kind === 'job' ? `job:${ctx.job ?? 'unknown'}` : ctx.route ?? 'none';

    appErrors.inc({ kind: ctx.kind, route, status: String(ctx.status ?? 'none') });
    if (ctx.kind === 'job') jobFailures.inc({ job_name: ctx.job ?? 'unknown' });
    const dbCode = dbErrorCode(e);
    if (dbCode) dbErrors.inc({ code: dbCode });

    const fields = {
      kind: ctx.kind,
      fingerprint,
      ...(ctx.status ? { status: ctx.status } : {}),
      ...(ctx.method ? { method: ctx.method } : {}),
      ...(ctx.route ? { route: ctx.route } : {}),
      ...(ctx.job ? { job: ctx.job } : {}),
      ...(ctx.requestId ? { requestId: ctx.requestId } : {}),
      ...(ctx.userId ? { userId: ctx.userId } : {}),
      ...(ctx.clientPath ? { clientPath: ctx.clientPath } : {}),
      ...(ctx.appVersion ? { appVersion: ctx.appVersion } : {}),
      ...(ctx.source ? { source: ctx.source } : {}),
      // Not under `err`: pino's serializer for that key would rewrite the type.
      error: { type: e.name, message: e.message, ...(e.code ? { code: e.code } : {}), ...(e.stack ? { stack: e.stack } : {}) },
    };
    if (ctx.kind === 'client') logger.warn(fields, 'client-error');
    else if (ctx.kind === 'uncaughtException') logger.fatal(fields, 'app-error');
    else logger.error(fields, 'app-error');
    // The development console also gets a readable stack.
    if (!jsonLogs && env.NODE_ENV !== 'test' && ctx.kind !== 'client') {
      console.error(`[${ctx.kind}] ${route}${ctx.requestId ? ` request ${ctx.requestId}` : ''}\n${e.stack ?? `${e.name}: ${e.message}`}`);
    }

    if (!isAlertable(ctx)) return;
    sendAlert(e, ctx, fingerprint);
    sendToSentry(e, ctx, fingerprint);
  } catch (inner) {
    // Reporting must never be the thing that breaks a request.
    try { console.error('[error-reporter] failed to report an error:', inner instanceof Error ? inner.message : inner); } catch { /* nothing left to do */ }
  }
};

/** The fields of a request that go into a report. Deliberately not the URL, the headers or the body. */
export const requestContext = (req: {
  method?: string;
  headers: Record<string, unknown>;
  user?: { userId?: string };
  baseUrl?: string;
  originalUrl?: string;
  route?: { path?: unknown };
}): Pick<ErrorContext, 'route' | 'method' | 'requestId' | 'userId'> => ({
  route: routeLabel(req),
  method: req.method,
  requestId: sanitizeRequestId(req.headers['x-request-id']),
  userId: req.user?.userId,
});

let handlersInstalled = false;

/**
 * Process-level handlers. Call once at start-up.
 *   unhandledRejection  reported; the process keeps running.
 *   uncaughtException   reported; then the process exits with code 1 once the
 *                       alert has had up to two seconds to leave, so the
 *                       supervisor restarts it from a clean state.
 */
export const installProcessErrorHandlers = (): void => {
  if (handlersInstalled) return;
  handlersInstalled = true;
  process.on('unhandledRejection', (reason) => reportError(reason, { kind: 'unhandledRejection' }));
  process.on('uncaughtException', (error) => {
    reportError(error, { kind: 'uncaughtException' });
    void flushAlerts(2000).finally(() => process.exit(1));
  });
};
