/**
 * Pure building blocks for outbound webhooks. Nothing here reads the database
 * or the environment, so every rule can be unit-tested as it is.
 *
 *  - the event catalogue
 *  - the signature (`X-QK-Signature: sha256=<hex HMAC-SHA256 of the raw body>`)
 *  - the SSRF address filter and the URL rules
 *  - the retry schedule
 *  - encryption of the endpoint secret at rest
 */
import { BlockList, isIP } from 'node:net';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// ─────────────────────────── Events ───────────────────────────

export const WEBHOOK_EVENTS = [
  { type: 'ticket.created', label: 'Record created', description: 'A quality record (CAPA, deviation, change control, audit or any workflow ticket) was raised.' },
  { type: 'ticket.closed', label: 'Record closed', description: 'A quality record reached the end of its workflow (completed or rejected).' },
  { type: 'ticket.overdue', label: 'Record overdue', description: 'A stage of a quality record passed its SLA deadline.' },
  { type: 'oos.raised', label: 'OOS / OOT raised', description: 'An out-of-specification or out-of-trend investigation was opened.' },
  { type: 'document.effective', label: 'Document made effective', description: 'A controlled document version became effective.' },
  { type: 'batch.released', label: 'Batch released', description: 'A batch was released to a market by QA.' },
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number]['type'];
export const WEBHOOK_EVENT_TYPES = WEBHOOK_EVENTS.map((e) => e.type) as [WebhookEventType, ...WebhookEventType[]];
/** Sent only by "Send test event"; an endpoint receives it whatever it subscribes to. */
export const WEBHOOK_TEST_EVENT = 'webhook.test';

// ─────────────────────────── Signature ───────────────────────────

export const SIGNATURE_HEADER = 'X-QK-Signature';
export const TIMESTAMP_HEADER = 'X-QK-Timestamp';
export const EVENT_HEADER = 'X-QK-Event';
export const DELIVERY_HEADER = 'X-QK-Delivery';

/** `sha256=<hex>`: HMAC-SHA256 of the exact bytes of the request body, keyed with the endpoint secret. */
export const signBody = (rawBody: string | Buffer, secret: string): string =>
  `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;

/** Constant-time check of a signature header. The reference for the receiving side. */
export const verifySignature = (rawBody: string | Buffer, secret: string, header: string | undefined | null): boolean => {
  if (!header) return false;
  const want = Buffer.from(signBody(rawBody, secret));
  const got = Buffer.from(header.trim());
  return got.length === want.length && timingSafeEqual(got, want);
};

export const newWebhookSecret = (): string => `whsec_${randomBytes(32).toString('base64url')}`;

// ─────────────────────────── Secret at rest ───────────────────────────

/** 32-byte key. A dedicated key is preferred; else one derived from the JWT secret under its own label. */
export const deriveWebhookKey = (webhookKey: string | undefined, jwtSecret: string): Buffer =>
  createHash('sha256')
    .update(webhookKey ? `qk:webhook-key:v1:${webhookKey}` : `qk:webhook-key:v1:derived-from-jwt:${jwtSecret}`)
    .digest();

const b64 = (b: Buffer) => b.toString('base64url');

/** AES-256-GCM. The endpoint id is bound in, so a value copied onto another row does not decrypt. */
export const encryptWebhookSecret = (plain: string, key: Buffer, endpointId: string): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(endpointId, 'utf8'));
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', b64(iv), b64(cipher.getAuthTag()), b64(ct)].join('.');
};

/** Throws when the value was changed, belongs to another endpoint, or the key changed. */
export const decryptWebhookSecret = (stored: string, key: Buffer, endpointId: string): string => {
  const [version, iv, tag, ct] = stored.split('.');
  if (version !== 'v1' || !iv || !tag || !ct) throw new Error('Unreadable webhook secret');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(endpointId, 'utf8'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
};

// ─────────────────────────── SSRF filter ───────────────────────────

const blocked = new BlockList();
// IPv4
blocked.addSubnet('0.0.0.0', 8, 'ipv4'); // "this network"
blocked.addSubnet('10.0.0.0', 8, 'ipv4'); // private
blocked.addSubnet('100.64.0.0', 10, 'ipv4'); // carrier-grade NAT
blocked.addSubnet('127.0.0.0', 8, 'ipv4'); // loopback
blocked.addSubnet('169.254.0.0', 16, 'ipv4'); // link-local, cloud metadata (169.254.169.254)
blocked.addSubnet('172.16.0.0', 12, 'ipv4'); // private
blocked.addSubnet('192.0.0.0', 24, 'ipv4'); // IETF protocol assignments
blocked.addSubnet('192.0.2.0', 24, 'ipv4'); // documentation
blocked.addSubnet('192.88.99.0', 24, 'ipv4'); // 6to4 relay
blocked.addSubnet('192.168.0.0', 16, 'ipv4'); // private
blocked.addSubnet('198.18.0.0', 15, 'ipv4'); // benchmarking
blocked.addSubnet('198.51.100.0', 24, 'ipv4'); // documentation
blocked.addSubnet('203.0.113.0', 24, 'ipv4'); // documentation
blocked.addSubnet('224.0.0.0', 4, 'ipv4'); // multicast
blocked.addSubnet('240.0.0.0', 4, 'ipv4'); // reserved, broadcast
// IPv6
blocked.addAddress('::', 'ipv6'); // unspecified
blocked.addAddress('::1', 'ipv6'); // loopback
blocked.addSubnet('64:ff9b:1::', 48, 'ipv6'); // local-use NAT64
blocked.addSubnet('100::', 64, 'ipv6'); // discard
blocked.addSubnet('2001:db8::', 32, 'ipv6'); // documentation
blocked.addSubnet('fc00::', 7, 'ipv6'); // unique local (includes fd00:ec2::254 metadata)
blocked.addSubnet('fe80::', 10, 'ipv6'); // link-local
blocked.addSubnet('fec0::', 10, 'ipv6'); // site-local (deprecated)
blocked.addSubnet('ff00::', 8, 'ipv6'); // multicast

/** The 16 bytes of an IPv6 address, or null when the text is not one. */
const ipv6Bytes = (address: string): number[] | null => {
  let a = address;
  const zone = a.indexOf('%');
  if (zone !== -1) a = a.slice(0, zone);
  if (isIP(a) !== 6) return null;
  // A dotted IPv4 tail ("::ffff:1.2.3.4") becomes two hex groups.
  const lastColon = a.lastIndexOf(':');
  const tail = a.slice(lastColon + 1);
  if (tail.includes('.')) {
    const p = tail.split('.').map(Number);
    a = `${a.slice(0, lastColon + 1)}${((p[0]! << 8) | p[1]!).toString(16)}:${((p[2]! << 8) | p[3]!).toString(16)}`;
  }
  const [head, rest] = a.split('::');
  const left = head ? head.split(':') : [];
  const right = rest !== undefined && rest !== '' ? rest.split(':') : [];
  const groups = rest === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  if (groups.length !== 8) return null;
  return groups.flatMap((g) => { const n = parseInt(g, 16); return [(n >> 8) & 0xff, n & 0xff]; });
};

/**
 * True for an address a webhook must never be sent to: loopback, private,
 * link-local, cloud-metadata, multicast, reserved and documentation ranges.
 * An IPv6 address that carries an IPv4 one (IPv4-mapped, IPv4-compatible,
 * NAT64, 6to4) is judged by the IPv4 address inside it. Anything that is not
 * an IP address at all is refused.
 */
export const isBlockedAddress = (address: string): boolean => {
  const a = address.trim().replace(/^\[|\]$/g, '');
  const family = isIP(a.split('%')[0]!);
  if (family === 4) return blocked.check(a, 'ipv4');
  if (family !== 6) return true;
  const b = ipv6Bytes(a);
  if (!b) return true;
  const v4 = (i: number) => `${b[i]}.${b[i + 1]}.${b[i + 2]}.${b[i + 3]}`;
  const zero = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);
  // ::ffff:a.b.c.d (IPv4-mapped) and ::a.b.c.d (IPv4-compatible, deprecated)
  if (zero(0, 10) && b[10] === 0xff && b[11] === 0xff) return blocked.check(v4(12), 'ipv4');
  if (zero(0, 12) && !(zero(12, 15) && b[15]! <= 1)) return blocked.check(v4(12), 'ipv4');
  // 64:ff9b::/96 (NAT64) and 2002::/16 (6to4) embed an IPv4 address.
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zero(4, 12)) return blocked.check(v4(12), 'ipv4');
  if (b[0] === 0x20 && b[1] === 0x02) return blocked.check(v4(2), 'ipv4');
  return blocked.check(a.split('%')[0]!, 'ipv6');
};

export class WebhookUrlError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'WebhookUrlError';
  }
}

/**
 * The rules a webhook URL must meet before any network call: https (http only
 * outside production), no credentials in the URL, and when the host is written
 * as an IP address, not a blocked one. A host name is checked again after it is
 * resolved (see the guarded lookup in the dispatcher).
 */
export const checkWebhookUrl = (raw: string, opts: { allowHttp: boolean }): URL => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new WebhookUrlError('WEBHOOK_URL_INVALID', 'Enter a full URL, for example https://example.com/hooks/qms.');
  }
  if (url.protocol !== 'https:' && !(opts.allowHttp && url.protocol === 'http:')) {
    throw new WebhookUrlError('WEBHOOK_URL_NOT_HTTPS', 'The endpoint must use https.');
  }
  if (url.username || url.password) {
    throw new WebhookUrlError('WEBHOOK_URL_CREDENTIALS', 'Do not put a user name or password in the URL.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) throw new WebhookUrlError('WEBHOOK_URL_INVALID', 'The URL has no host.');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new WebhookUrlError('WEBHOOK_URL_BLOCKED', 'The endpoint must be a public address.');
  }
  if (isIP(host) && isBlockedAddress(host)) {
    throw new WebhookUrlError('WEBHOOK_URL_BLOCKED', 'The endpoint must be a public address: loopback, private, link-local and metadata addresses are refused.');
  }
  return url;
};

// ─────────────────────────── Retry schedule ───────────────────────────

export const DELIVERY_TIMEOUT_MS = 10_000;
/** Waits after the 1st, 2nd, 3rd and 4th failed attempt. A 5th failure is final. */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

/** How long to wait after `attemptsMade` failed attempts, or null when no attempt is left. */
export const nextRetryDelayMs = (attemptsMade: number): number | null =>
  attemptsMade >= 1 && attemptsMade < MAX_ATTEMPTS ? RETRY_DELAYS_MS[attemptsMade - 1]! : null;

/** Only a 2xx answer counts as delivered. A redirect is not followed and counts as a failure. */
export const isDelivered = (statusCode: number | null | undefined): boolean =>
  statusCode != null && statusCode >= 200 && statusCode < 300;
