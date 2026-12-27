# Outbound webhooks

For the team that builds the receiving side.

When something happens in the QMS/LIMS, the application sends an HTTPS `POST` with a JSON body to each endpoint that subscribes to that event. An administrator registers endpoints under **Integrations → Webhooks** (permissions `webhook.read` to view, `webhook.manage` to change).

## Events

| `type` | Sent when | `data` |
|---|---|---|
| `ticket.created` | A quality record (CAPA, deviation, change control, audit, any workflow ticket) is raised | `ticket_id`, `number`, `title`, `workflow`, `parent_ticket_id`, `raised_at` |
| `ticket.closed` | A record reaches the end of its workflow through a user action | as `ticket.created`, plus `outcome` (`completed` or `rejected`) |
| `ticket.overdue` | A stage of a record passes its SLA deadline | `ticket_id`, `number`, `title`, `stage`, `deadline`, `sla_timer_id` |
| `oos.raised` | An OOS or OOT investigation is opened | `investigation_id`, `code`, `kind` (`OOS` or `OOT`), `title`, `sample_id`, `sample_test_id`, `result_id`, `opened_at` |
| `document.effective` | A controlled document version becomes effective | `document_id`, `doc_number`, `title`, `type`, `version`, `effective_date`, `review_due_date` |
| `batch.released` | QA releases a batch to a market | `release_id`, `cert_no`, `batch_id`, `batch_no`, `product_code`, `product_name`, `market`, `qty_released`, `unit`, `released_at` |
| `webhook.test` | An administrator presses **Send test** | `message`, `endpoint`, `sent_by` |

Notes:

- `ticket.overdue` is raised by the SLA sweep, which runs in the job worker (or `npm run sla:sweep`). Without the worker there are no overdue events.
- `ticket.closed` is not sent when a record is closed by an automatic SLA transition rather than by a person.
- A value in `data` can be `null`. New fields may be added to `data`; ignore fields you do not know.

## Request

```
POST /your/path HTTP/1.1
Content-Type: application/json
User-Agent: QuantumKaizen-Webhooks/1.0
X-QK-Event: ticket.created
X-QK-Delivery: 6f0c2c5e-8a55-4d0e-9a3e-0d5a2f1f7c11
X-QK-Timestamp: 1798365600
X-QK-Signature: sha256=3f1c…e9
```

```json
{
  "id": "b7a0c1de-2f4e-4c57-9d59-6f0a6f3f2a10",
  "type": "ticket.created",
  "created_at": "2026-12-27T10:00:00.000Z",
  "data": {
    "ticket_id": "0d1e…",
    "number": "CAPA-0042",
    "title": "Label mix-up on line 3",
    "workflow": "CAPA",
    "parent_ticket_id": null,
    "raised_at": "2026-12-27T10:00:00.000Z"
  }
}
```

| Header | Meaning |
|---|---|
| `X-QK-Event` | The event type, same as `type` in the body. |
| `X-QK-Delivery` | Id of this delivery (one event to one endpoint). The same on every retry. |
| `X-QK-Timestamp` | Unix time, in seconds, of this attempt. Changes on a retry. |
| `X-QK-Signature` | `sha256=` followed by the hex HMAC-SHA256 of the raw request body, keyed with the endpoint's secret. |

`id` in the body identifies the event. When two endpoints subscribe to the same event they receive the same `id` with different `X-QK-Delivery` values.

## Verify the signature

The secret (`whsec_…`) is shown once, when the endpoint is created. It cannot be read back; if it is lost, remove the endpoint and add it again.

Compute the HMAC over the bytes of the body exactly as received, before any JSON parsing, and compare in constant time.

Node.js (Express):

```js
const crypto = require('node:crypto');
const express = require('express');
const app = express();

// Keep the raw bytes: the signature is over them, not over re-serialised JSON.
app.post('/hooks/qms', express.raw({ type: 'application/json' }), (req, res) => {
  const expected = 'sha256=' + crypto.createHmac('sha256', process.env.QK_WEBHOOK_SECRET).update(req.body).digest('hex');
  const got = req.get('X-QK-Signature') || '';
  const ok = got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
  if (!ok) return res.status(401).end();

  const event = JSON.parse(req.body.toString('utf8'));
  // De-duplicate on event.id, then queue the work and answer quickly.
  res.status(204).end();
});
```

Python:

```python
import hashlib, hmac

def verify(raw_body: bytes, header: str, secret: str) -> bool:
    expected = "sha256=" + hmac.new(secret.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(header or "", expected)
```

The timestamp header is not part of the signature. To refuse replays, keep the `id` values you have processed and ignore an event whose signed `created_at` is older than you are willing to accept (allow for the retry window below, a little under three hours).

## What counts as delivered, and retries

- Answer with any `2xx` status within **10 seconds**. The response body is ignored.
- Anything else is a failed attempt: another status, no answer in 10 seconds, a connection or TLS error. A redirect (`3xx`) is not followed and counts as a failure.
- A failed delivery is tried again after **1 minute, 5 minutes, 30 minutes and 2 hours**: five attempts in all. After the fifth failure the delivery is marked failed and is not sent again.
- Retries are picked up once a minute, so an attempt can start up to a minute after it is due.
- A retry sends the same body, the same `X-QK-Delivery` and the same signature; only `X-QK-Timestamp` changes.
- Delivery is **at least once**. A request that you processed but answered too slowly is sent again: make the handler idempotent on `id`.
- Events are not ordered. Use `created_at` if order matters.
- Deliveries never delay or fail the user action that caused the event. They are queued after the action is saved.

Administrators see every delivery, its attempts, the last status and error under **Integrations → Webhooks → Recent deliveries**.

## Endpoint rules

- `https` only. Plain `http` is accepted only when the application runs with `NODE_ENV` other than `production`.
- The host must resolve to public addresses. Loopback, private (RFC 1918, unique-local IPv6), link-local, carrier-grade NAT and cloud-metadata addresses are refused, both when the endpoint is registered and at every delivery, on the address the connection is actually made to. If any address a host name resolves to is not public, the delivery is refused.
- No user name or password in the URL.
- A disabled endpoint receives nothing; events raised while it is disabled are not queued for later. Deliveries still waiting when an endpoint is disabled or removed are marked failed. **Send test** works on a disabled endpoint.
- At most 25 endpoints.

## Operations

- Tables `WebhookEndpoint` and `WebhookDelivery` come from migration `20261227150000_instrument_import`. Until it is applied the API answers `503` (`INTEGRATION_NOT_SET_UP`) and no event is queued.
- The secret is stored encrypted (AES-256-GCM). Set `WEBHOOK_ENCRYPTION_KEY` in production; without it the key is derived from `JWT_SECRET`, and rotating `JWT_SECRET` makes stored secrets unreadable (deliveries then fail with "Unreadable webhook secret" until the endpoints are created again).
- Webhooks belong to the `integration` module: when it is switched off or unlicensed, nothing is queued or sent.
- Code: `backend/src/lib/webhook-kit.ts` (signature, address filter, retry schedule), `backend/src/modules/integration/webhook.dispatch.ts` (queue and sending), `webhook.service.ts` (administration).
