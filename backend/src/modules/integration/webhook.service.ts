/**
 * Outbound webhooks: the endpoints an administrator registers, and their
 * delivery log. Sending is in webhook.dispatch.ts; the rules (signature, address
 * filter, retry schedule) are in lib/webhook-kit.ts. See docs/integrations/webhooks.md.
 */
import { randomUUID } from 'node:crypto';
import type { Prisma, WebhookDelivery, WebhookEndpoint } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFound } from '../../lib/httpError';
import { actorName, refuse } from '../../lib/lims-kit';
import {
  checkWebhookUrl, encryptWebhookSecret, newWebhookSecret, MAX_ATTEMPTS, RETRY_DELAYS_MS, DELIVERY_TIMEOUT_MS,
  WEBHOOK_EVENTS, WEBHOOK_TEST_EVENT, WebhookUrlError,
} from '../../lib/webhook-kit';
import { allowHttp, assertPublicHost, attemptDelivery, buildPayload, invalidateEndpointCache, webhookKey } from './webhook.dispatch';
import { whenSetUp } from './integration-setup';
import type { CreateEndpointInput, ListDeliveriesQuery, UpdateEndpointInput } from './webhook.schema';

const WHAT = 'Webhooks';
const MAX_ENDPOINTS = 25;

/** Never includes the secret. */
const serializeEndpoint = (e: WebhookEndpoint, last?: WebhookDelivery | null) => ({
  id: e.id, name: e.name, url: e.url, events: e.events, is_active: e.isActive,
  secret_hint: e.secretHint ? `…${e.secretHint}` : null,
  created_by: e.createdByName, created_at: e.createdAt, updated_at: e.updatedAt,
  last_delivery: last ? { status: last.status, event_type: last.eventType, status_code: last.lastStatusCode, at: last.lastAttemptAt ?? last.createdAt } : null,
});

const serializeDelivery = (d: WebhookDelivery & { endpoint?: { name: string } | null }, withPayload = false) => ({
  id: d.id, endpoint_id: d.endpointId, endpoint_name: d.endpoint?.name ?? null, event_id: d.eventId, event_type: d.eventType,
  status: d.status, attempt_count: d.attemptCount, max_attempts: MAX_ATTEMPTS, status_code: d.lastStatusCode, last_error: d.lastError,
  duration_ms: d.lastDurationMs, next_attempt_at: d.nextAttemptAt, last_attempt_at: d.lastAttemptAt, delivered_at: d.deliveredAt, created_at: d.createdAt,
  ...(withPayload ? { payload: d.payload } : {}),
});

/** The URL rules, then a DNS check, as a 400 the form can show. */
const assertUsableUrl = async (raw: string): Promise<string> => {
  let url: URL;
  try {
    url = checkWebhookUrl(raw, { allowHttp: allowHttp() });
  } catch (e) {
    if (e instanceof WebhookUrlError) throw refuse(e.code, e.message);
    throw e;
  }
  try {
    await assertPublicHost(url.hostname);
  } catch (e) {
    const blockedAddress = (e as { code?: string }).code === 'WEBHOOK_ADDRESS_BLOCKED';
    throw refuse(
      blockedAddress ? 'WEBHOOK_URL_BLOCKED' : 'WEBHOOK_URL_UNRESOLVED',
      blockedAddress
        ? 'The endpoint must be a public address: this host resolves to a loopback, private, link-local or metadata address.'
        : `The host ${url.hostname} could not be resolved. Check the address.`,
    );
  }
  return url.toString();
};

export const eventCatalogue = () => ({
  events: WEBHOOK_EVENTS,
  delivery: { timeout_ms: DELIVERY_TIMEOUT_MS, max_attempts: MAX_ATTEMPTS, retry_delays_ms: RETRY_DELAYS_MS },
});

export const listEndpoints = async () =>
  whenSetUp(WHAT, async () => {
    const rows = await prisma.webhookEndpoint.findMany({ where: { isDeleted: false }, orderBy: { createdAt: 'asc' } });
    const last = rows.length
      ? await prisma.webhookDelivery.findMany({ where: { endpointId: { in: rows.map((r) => r.id) } }, orderBy: { createdAt: 'desc' }, distinct: ['endpointId'] })
      : [];
    const byEndpoint = new Map(last.map((d) => [d.endpointId, d]));
    return { data: rows.map((r) => serializeEndpoint(r, byEndpoint.get(r.id))) };
  });

/** The only response that ever carries the secret. */
export const createEndpoint = async (input: CreateEndpointInput, userId?: string) => {
  const url = await assertUsableUrl(input.url);
  return whenSetUp(WHAT, async () => {
    if ((await prisma.webhookEndpoint.count({ where: { isDeleted: false } })) >= MAX_ENDPOINTS) {
      throw refuse('WEBHOOK_LIMIT', `No more than ${MAX_ENDPOINTS} endpoints can be registered. Remove one you no longer use.`);
    }
    const id = randomUUID();
    const secret = newWebhookSecret();
    const row = await prisma.webhookEndpoint.create({
      data: {
        id, name: input.name, url, events: input.events, secretEnc: encryptWebhookSecret(secret, webhookKey(), id), secretHint: secret.slice(-4),
        createdById: userId ?? null, createdByName: await actorName(userId),
      },
    });
    invalidateEndpointCache();
    return { ...serializeEndpoint(row), secret };
  });
};

const findEndpoint = async (id: string) => {
  const row = await prisma.webhookEndpoint.findFirst({ where: { id, isDeleted: false } });
  if (!row) throw NotFound('Webhook endpoint not found');
  return row;
};

export const updateEndpoint = async (id: string, input: UpdateEndpointInput) => {
  const url = input.url !== undefined ? await assertUsableUrl(input.url) : undefined;
  return whenSetUp(WHAT, async () => {
    await findEndpoint(id);
    const data: Prisma.WebhookEndpointUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (url !== undefined) data.url = url;
    if (input.events !== undefined) data.events = input.events;
    if (input.is_active !== undefined) data.isActive = input.is_active;
    const row = await prisma.webhookEndpoint.update({ where: { id }, data });
    invalidateEndpointCache();
    return serializeEndpoint(row);
  });
};

/** Removed from the list and never sent to again. The row and its delivery log are kept. */
export const removeEndpoint = async (id: string) =>
  whenSetUp(WHAT, async () => {
    await findEndpoint(id);
    await prisma.webhookEndpoint.update({ where: { id }, data: { isDeleted: true, isActive: false, deletedAt: new Date() } });
    invalidateEndpointCache();
  });

/** Sends a `webhook.test` event now, once, and reports what the endpoint answered. Works on a disabled endpoint too. */
export const sendTestEvent = async (id: string, userId?: string) =>
  whenSetUp(WHAT, async () => {
    const endpoint = await findEndpoint(id);
    const eventId = randomUUID();
    const now = new Date();
    const payload = buildPayload(eventId, WEBHOOK_TEST_EVENT, { message: 'Test event. No record was changed.', endpoint: endpoint.name, sent_by: await actorName(userId) }, now);
    const d = await prisma.webhookDelivery.create({ data: { endpointId: endpoint.id, eventId, eventType: WEBHOOK_TEST_EVENT, payload, nextAttemptAt: now } });
    await attemptDelivery(d.id, { noRetry: true });
    return serializeDelivery(await prisma.webhookDelivery.findUniqueOrThrow({ where: { id: d.id }, include: { endpoint: { select: { name: true } } } }), true);
  });

export const listDeliveries = async (q: ListDeliveriesQuery) =>
  whenSetUp(WHAT, async () => {
    const where: Prisma.WebhookDeliveryWhereInput = {};
    if (q.endpoint_id) where.endpointId = q.endpoint_id;
    if (q.status) where.status = q.status;
    const rows = await prisma.webhookDelivery.findMany({ where, orderBy: { createdAt: 'desc' }, take: q.limit ?? 50, include: { endpoint: { select: { name: true } } } });
    return { data: rows.map((d) => serializeDelivery(d)) };
  });

export const getDelivery = async (id: string) =>
  whenSetUp(WHAT, async () => {
    const d = await prisma.webhookDelivery.findUnique({ where: { id }, include: { endpoint: { select: { name: true } } } });
    if (!d) throw NotFound('Delivery not found');
    return serializeDelivery(d, true);
  });
