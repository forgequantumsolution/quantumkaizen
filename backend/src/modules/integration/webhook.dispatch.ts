/**
 * Outbound webhooks: queueing and sending.
 *
 *   emitEvent()            called by the code that caused the event. Writes one
 *                          WebhookDelivery row per subscribed endpoint and starts
 *                          the first attempt in the background. It never throws
 *                          and callers do not wait for the HTTP request.
 *   attemptDelivery()      one signed POST: 10 s limit, no redirects, the host is
 *                          resolved and refused when it is not a public address.
 *   pumpDueDeliveries()    sends retries that are due. Runs on a timer in the API
 *                          process (index.ts), so retries survive a restart and
 *                          need no Redis.
 *
 * The WebhookDelivery table is both the log and the retry queue. The existing
 * BullMQ queue is not used: the API process never connects to Redis and the
 * worker is optional, while events are raised inside the API process.
 */
import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';
import type { LookupFunction } from 'node:net';
import { randomUUID } from 'node:crypto';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { moduleActive } from '../../lib/modules/state';
import {
  checkWebhookUrl, decryptWebhookSecret, deriveWebhookKey, isBlockedAddress, isDelivered, nextRetryDelayMs, signBody,
  DELIVERY_HEADER, DELIVERY_TIMEOUT_MS, EVENT_HEADER, SIGNATURE_HEADER, TIMESTAMP_HEADER, WEBHOOK_TEST_EVENT,
  type WebhookEventType,
} from '../../lib/webhook-kit';
import { isMissingTable } from './integration-setup';

export const webhookKey = (): Buffer => deriveWebhookKey(env.WEBHOOK_ENCRYPTION_KEY, env.JWT_SECRET);
/** http is accepted only outside production (local receivers during development). */
export const allowHttp = (): boolean => env.NODE_ENV !== 'production';

const log = (msg: string, e?: unknown) => console.error(`[webhooks] ${msg}`, e instanceof Error ? e.message : e ?? '');

// ─────────────────────────── Transport ───────────────────────────

export interface AttemptResult {
  statusCode: number | null;
  error: string | null;
  durationMs: number;
}
export type Transport = (url: URL, body: string, headers: Record<string, string>) => Promise<AttemptResult>;

class BlockedAddressError extends Error {
  code = 'WEBHOOK_ADDRESS_BLOCKED';
}

/**
 * DNS lookup used for the connection itself, so the address that was checked
 * is the address that is connected to (no second, unchecked resolution). The
 * request is refused when any address the name resolves to is not public.
 */
export const guardedLookup = ((hostname: string, options: unknown, callback: unknown) => {
  const opts = (typeof options === 'function' ? {} : options ?? {}) as { all?: boolean; family?: number };
  const cb = (typeof options === 'function' ? options : callback) as (err: Error | null, address?: unknown, family?: number) => void;
  dnsLookup(hostname, { all: true, family: typeof opts.family === 'number' ? opts.family : 0 }, (err, addresses) => {
    if (err) return cb(err);
    if (!addresses.length) return cb(new Error(`${hostname} did not resolve to an address`));
    const bad = addresses.find((a) => isBlockedAddress(a.address));
    if (bad) return cb(new BlockedAddressError(`${hostname} resolves to ${bad.address}, which is not a public address`));
    if (opts.all) return cb(null, addresses);
    cb(null, addresses[0]!.address, addresses[0]!.family);
  });
}) as unknown as LookupFunction;

/** Resolves a host and throws when it points at a blocked address. Used when an endpoint is registered. */
export const assertPublicHost = (hostname: string): Promise<void> =>
  new Promise((resolve, reject) => {
    (guardedLookup as unknown as (h: string, o: object, cb: (e: Error | null) => void) => void)(hostname.replace(/^\[|\]$/g, ''), { all: true }, (e) => (e ? reject(e) : resolve()));
  });

export const httpTransport: Transport = (url, body, headers) =>
  new Promise((resolve) => {
    const started = Date.now();
    let settled = false;
    const done = (statusCode: number | null, error: string | null) => {
      if (settled) return;
      settled = true;
      resolve({ statusCode, error, durationMs: Date.now() - started });
    };
    try {
      const lib = url.protocol === 'https:' ? https : http;
      const req = lib.request(
        url,
        {
          method: 'POST',
          headers: { ...headers, 'Content-Length': String(Buffer.byteLength(body)) },
          lookup: guardedLookup,
          agent: false, // one connection per delivery: nothing is reused across endpoints
          signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
        },
        (res) => {
          const code = res.statusCode ?? null;
          // The answer's body is not needed. A redirect is reported, never followed.
          res.destroy();
          done(code, isDelivered(code) ? null : code != null && code >= 300 && code < 400 ? `HTTP ${code} (redirects are not followed)` : `HTTP ${code ?? 'no status'}`);
        },
      );
      req.on('error', (e: NodeJS.ErrnoException) => {
        const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError' || e.code === 'ABORT_ERR';
        done(null, timedOut ? `No answer within ${DELIVERY_TIMEOUT_MS / 1000} s` : (e.message || e.code || 'Request failed').slice(0, 500));
      });
      req.end(body);
    } catch (e) {
      done(null, e instanceof Error ? e.message.slice(0, 500) : 'Request failed');
    }
  });

// ─────────────────────────── One attempt ───────────────────────────

/** While an attempt is in flight the row is leased, so the retry pump does not send it a second time. */
const LEASE_MS = 60_000;

export interface AttemptOptions {
  transport?: Transport;
  /** A test event is tried once. */
  noRetry?: boolean;
}

/**
 * Send one delivery, if it is still pending and nobody else is sending it.
 * Returns the delivery's status afterwards, or null when there was nothing to do.
 */
export const attemptDelivery = async (deliveryId: string, opts: AttemptOptions = {}): Promise<'DELIVERED' | 'PENDING' | 'FAILED' | null> => {
  const d = await prisma.webhookDelivery.findUnique({ where: { id: deliveryId }, include: { endpoint: true } });
  if (!d || d.status !== 'PENDING') return null;
  const now = new Date();
  // Claim this attempt: only one caller moves attemptCount from n to n + 1.
  const claim = await prisma.webhookDelivery.updateMany({
    where: { id: d.id, status: 'PENDING', attemptCount: d.attemptCount },
    data: { attemptCount: d.attemptCount + 1, lastAttemptAt: now, nextAttemptAt: new Date(now.getTime() + LEASE_MS) },
  });
  if (claim.count !== 1) return null;
  const made = d.attemptCount + 1;

  const finish = async (r: AttemptResult, final: boolean) => {
    const ok = isDelivered(r.statusCode);
    const delay = ok || final || opts.noRetry ? null : nextRetryDelayMs(made);
    const status = ok ? 'DELIVERED' : delay == null ? 'FAILED' : 'PENDING';
    await prisma.webhookDelivery.update({
      where: { id: d.id },
      data: {
        status, lastStatusCode: r.statusCode, lastError: ok ? null : r.error, lastDurationMs: r.durationMs,
        deliveredAt: ok ? new Date() : null, nextAttemptAt: delay == null ? null : new Date(Date.now() + delay),
      },
    });
    return status as 'DELIVERED' | 'PENDING' | 'FAILED';
  };

  const isTest = d.eventType === WEBHOOK_TEST_EVENT;
  if (d.endpoint.isDeleted || (!d.endpoint.isActive && !isTest)) {
    return finish({ statusCode: null, error: 'The endpoint was disabled before this event could be delivered.', durationMs: 0 }, true);
  }

  let url: URL;
  let secret: string;
  try {
    url = checkWebhookUrl(d.endpoint.url, { allowHttp: allowHttp() });
    secret = decryptWebhookSecret(d.endpoint.secretEnc, webhookKey(), d.endpoint.id);
  } catch (e) {
    // Not something a retry can fix: the URL is not allowed, or the stored secret cannot be read.
    return finish({ statusCode: null, error: e instanceof Error ? e.message : 'The endpoint cannot be used.', durationMs: 0 }, true);
  }

  const result = await (opts.transport ?? httpTransport)(url, d.payload, {
    'Content-Type': 'application/json',
    'User-Agent': 'QuantumKaizen-Webhooks/1.0',
    [EVENT_HEADER]: d.eventType,
    [DELIVERY_HEADER]: d.id,
    [TIMESTAMP_HEADER]: String(Math.floor(now.getTime() / 1000)),
    [SIGNATURE_HEADER]: signBody(d.payload, secret),
  });
  return finish(result, false);
};

// ─────────────────────────── Emitting ───────────────────────────

// Subscriptions change rarely and events can be frequent: read them at most every 30 s.
const CACHE_MS = 30_000;
let cache: { at: number; endpoints: { id: string; events: string[] }[] } | null = null;
// When the tables are not there yet, look again only every few minutes.
const MISSING_RECHECK_MS = 5 * 60_000;
let missingUntil = 0;

export const invalidateEndpointCache = () => { cache = null; };

const activeEndpoints = async () => {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.endpoints;
  const endpoints = await prisma.webhookEndpoint.findMany({ where: { isActive: true, isDeleted: false }, select: { id: true, events: true } });
  cache = { at: Date.now(), endpoints };
  return endpoints;
};

export type EventData = Record<string, unknown>;

/** The request body of an event. The same text is stored, signed and sent on every attempt. */
export const buildPayload = (eventId: string, type: string, data: EventData, at: Date = new Date()): string =>
  JSON.stringify({ id: eventId, type, created_at: at.toISOString(), data });

/**
 * Raise an event. Safe to call from anywhere after the change it reports has
 * been committed: it never throws, and the promise resolves once the deliveries
 * are queued (not once they are sent). Request handlers call it with `void`.
 *
 * `data` may be a function, so that the lookups for a payload are only made
 * when some endpoint actually subscribes to the event.
 */
export const emitEvent = async (type: WebhookEventType, data: EventData | (() => Promise<EventData> | EventData)): Promise<void> => {
  try {
    if (Date.now() < missingUntil) return;
    if (!(await moduleActive('integration'))) return;
    const targets = (await activeEndpoints()).filter((e) => e.events.includes(type));
    if (!targets.length) return;
    const now = new Date();
    const eventId = randomUUID();
    const body = buildPayload(eventId, type, typeof data === 'function' ? await data() : data, now);
    const rows = targets.map((t) => ({ id: randomUUID(), endpointId: t.id, eventId, eventType: type, payload: body, nextAttemptAt: now }));
    await prisma.webhookDelivery.createMany({ data: rows });
    for (const r of rows) void attemptDelivery(r.id).catch((e) => log(`delivery ${r.id} failed`, e));
  } catch (e) {
    if (isMissingTable(e)) { missingUntil = Date.now() + MISSING_RECHECK_MS; return; }
    log(`could not queue ${type}`, e);
  }
};

// ─────────────────────────── Retry pump ───────────────────────────

let pumping = false;

/** Send the deliveries whose next attempt is due. Never throws. */
export const pumpDueDeliveries = async (limit = 25): Promise<number> => {
  if (pumping || Date.now() < missingUntil) return 0;
  pumping = true;
  try {
    if (!(await moduleActive('integration'))) return 0;
    const due = await prisma.webhookDelivery.findMany({
      where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } },
      orderBy: { nextAttemptAt: 'asc' }, take: limit, select: { id: true },
    });
    let sent = 0;
    for (const d of due) {
      try { if (await attemptDelivery(d.id)) sent += 1; } catch (e) { log(`delivery ${d.id} failed`, e); }
    }
    return sent;
  } catch (e) {
    if (isMissingTable(e)) missingUntil = Date.now() + MISSING_RECHECK_MS;
    else log('retry pass failed', e);
    return 0;
  } finally {
    pumping = false;
  }
};
