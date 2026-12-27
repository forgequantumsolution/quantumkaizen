# Monitoring and alerting

What the application emits, how to connect it to an alerting channel, what each alert means and what to do first.

## Status of this work

| Item | State |
|---|---|
| Error reporter, de-duplication, rate limit, redaction | Unit-tested (`backend/tests/unit/error-reporter.test.ts`). |
| Webhook delivery | Tested against a throwaway local HTTP receiver. **Not tested against Slack, Teams or any real receiver.** |
| `POST /api/client-errors` | Tested with curl against the development server: 204, 400, 413 and 429 as designed. The browser side (error screen, `window.onerror`) was type-checked and linted, **not exercised in a browser**. |
| New metrics | Rendered once from the metrics registry against the development database. **Not scraped by a real Prometheus.** |
| `ops/monitoring/prometheus-alerts.yml` | Parses as YAML with the rule-file structure. **Not checked with `promtool`, not loaded into Prometheus, no alert has ever fired from it.** |
| `ops/monitoring/prometheus-scrape.yml` | Example only. Not run. |
| Sentry forwarding | Written, **never run**: `@sentry/node` is not installed. |
| Worker metrics listener (`WORKER_METRICS_PORT`) | Type-checked only. **Not run** (needs Redis). |

Before go-live: run `promtool check rules ops/monitoring/prometheus-alerts.yml`, load the rules, and cause each failure once on a test system to see the alert arrive. Record that as part of operational qualification.

## What is emitted

### Log

One JSON line per event on standard output in production (`LOG_FORMAT=json`). Errors are written by `backend/src/lib/errorReporter.ts`:

| Field | Content |
|---|---|
| `msg` | `app-error` (server) or `client-error` (reported by the web application) |
| `kind` | `http`, `job`, `unhandledRejection`, `uncaughtException`, `client` |
| `requestId` | Same value as the `X-Request-Id` response header and the audit trail |
| `userId` | The signed-in user, when there is one |
| `route`, `method`, `status` | Route pattern (`/api/tickets/:id`), never the concrete address |
| `fingerprint` | 12 characters identifying the error; the same value appears in the alert |
| `error.type`, `error.message`, `error.stack`, `error.code` | The error, after scrubbing |

Never logged or alerted: request bodies, request headers, query strings. Error text is scrubbed of passwords and other `key=value` secrets, bearer tokens, JWTs, credentials inside addresses, query strings and e-mail addresses. Scrubbing free text is best effort: an error message from a library can quote data in a form the patterns do not recognise. Treat the log as confidential.

### Metrics

`GET /metrics` on the API, Prometheus text format, with `Authorization: Bearer <METRICS_TOKEN>`. Without `METRICS_TOKEN` the endpoint answers 404.

| Metric | Type | Meaning |
|---|---|---|
| `http_request_duration_seconds` | histogram | Every request, by `method`, `route`, `status_code` |
| `app_errors_total{kind,route,status}` | counter | Every error that reached the reporter. `route` is a route pattern, `client`, or `job:<name>` |
| `db_errors_total{code}` | counter | Database errors that surfaced as an application error, by Prisma code |
| `db_up` | gauge | 1 when `SELECT 1` answered within 2 s at scrape time |
| `db_ping_duration_seconds` | gauge | Duration of that `SELECT 1` |
| `auth_signin_failures_total{route,status_code}` | counter | Refused requests (401, 403, 423, 429) on `/api/auth/login`, `/api/auth/mfa/verify`, `/api/auth/sso/exchange` |
| `job_failures_total{job_name}` | counter | Failed background jobs |
| `license_days_to_expiry{module}` | gauge | Days to licence expiry per module; negative once expired; no sample for a perpetual licence or in evaluation mode |
| `error_alerts_total{outcome}` | counter | Webhook alerts: `sent`, `suppressed`, `failed` |
| `process_*`, `nodejs_*` | various | Standard Node.js process metrics (memory, CPU, event loop lag, restarts) |

Counters are per process and start from zero at every restart.

`job_failures_total`: the audit-chain sealing job runs in the API process and is always visible. The SLA sweep, approval deadline and daily schedule jobs run in the worker (`npm run worker`), which has no HTTP server of its own. Set `WORKER_METRICS_PORT` (for example 9464) in the worker's environment to open `/metrics` there, with the same `METRICS_TOKEN`. Without it, worker job failures reach the log and the webhook but not Prometheus.

### Health endpoints

- `GET /health/live` — the process is up. No dependencies.
- `GET /health/ready` — the database answers; 503 when it does not.

### Errors from the web application

The web application reports rendering errors (the "Something went wrong" screen), uncaught errors and unhandled promise rejections to `POST /api/client-errors`: message, stack, page path without the query string, and build label. At most five reports per page load, each error once; reporting stops for that page load if a report fails. Failed API calls are not reported from the browser (the server already records them).

The endpoint accepts anonymous callers (the sign-in page can fail too), is limited to 10 requests a minute per address and 8 KB per request, and writes nothing to the database. Reports are logged (`client-error`) and counted (`app_errors_total{kind="client"}`). They never raise a webhook alert on their own, because an anonymous caller could otherwise write to your alert channel; the `QmsClientErrorSpike` rule covers them.

Set `VITE_APP_VERSION` when building the client (a version or commit id) to see which build an error came from. Unset, reports carry `production`.

Stacks from a production build are minified. Source maps are not produced for production builds, so a stack names bundled files and positions, not source lines.

## Wiring option A: the webhook alone

The smallest set-up. No Prometheus needed.

```
ERROR_WEBHOOK_URL="https://hooks.slack.com/services/..."
# ERROR_WEBHOOK_FORMAT="generic"
# ERROR_ALERT_COOLDOWN_SECONDS=300
# ERROR_ALERT_MAX_PER_MINUTE=10
```

What raises an alert: a response with status 500 or above, an unhandled promise rejection, an uncaught exception, a failed job. A 4xx response and a browser error do not.

Limits, held in memory per process:

- the same error (same fingerprint) is posted at most once per `ERROR_ALERT_COOLDOWN_SECONDS`; the next alert for it says how many times it repeated;
- at most `ERROR_ALERT_MAX_PER_MINUTE` alerts in a minute whatever the errors are; the next alert says how many were dropped.

With several API processes each keeps its own count, so the ceiling is per process. After a restart the memory is empty and a recurring error alerts again.

The request is a JSON `POST` with a 3-second timeout, sent after the response to the user. A failed post is counted (`error_alerts_total{outcome="failed"}`) and logged as `error-alert-not-delivered`, at most once a minute; it is not retried.

Body (`generic` format):

```json
{
  "text": "[quantum-kaizen-api production] http 500 on GET /api/tickets/:id: TypeError: ...\nat modules/ticket/ticket.service.ts:42 | request 3f2b... | fingerprint 820a4d72c395",
  "service": "quantum-kaizen-api", "environment": "production", "host": "qms-01",
  "severity": "error", "kind": "http", "error": "TypeError", "message": "...",
  "status": 500, "method": "GET", "route": "/api/tickets/:id",
  "where": "modules/ticket/ticket.service.ts:42",
  "requestId": "3f2b...", "userId": "...", "fingerprint": "820a4d72c395",
  "repeatsSinceLastAlert": 0, "alertsDroppedByRateLimit": 0,
  "timestamp": "2026-01-01T00:00:00.000Z"
}
```

- **Slack incoming webhook**: shows `text`. If Slack refuses the extra fields, set `ERROR_WEBHOOK_FORMAT="text"`.
- **Microsoft Teams**: the older "Incoming Webhook" connector shows `text`. The newer Workflows (Power Automate) webhooks expect an Adaptive Card; build the flow to read the `text` field of the request, or put a small relay in between. Not tested here.
- **Any other receiver** (PagerDuty or Opsgenie through a relay, an internal service): use the structured fields.

The webhook address is a credential. It lives in the environment only and is never logged.

What the webhook alone does not tell you: that the process is down (a dead process posts nothing), that the database is slow, that a licence is about to expire. For those use option B, or at least an external uptime check on `/health/ready`.

## Wiring option B: Prometheus and Alertmanager

1. Set `METRICS_TOKEN` (16+ characters) in `backend/.env` and restart the API.
2. Check: `curl -H "Authorization: Bearer $METRICS_TOKEN" http://127.0.0.1:4000/metrics`.
3. Copy `ops/monitoring/prometheus-scrape.yml` into your Prometheus configuration and adjust the targets. The token goes in a file (`credentials_file`), not in the configuration.
4. Copy `ops/monitoring/prometheus-alerts.yml` to the rules directory. Run `promtool check rules` on it. The rules match on the job names `quantum-kaizen-api` and `quantum-kaizen-worker`.
5. Route alerts in Alertmanager. A minimal example:

```yaml
route:
  receiver: qms-team
  group_by: [alertname]
  group_wait: 30s
  repeat_interval: 4h
  routes:
    - matchers: [severity="critical"]
      receiver: qms-oncall
receivers:
  - name: qms-team
    slack_configs:
      - api_url_file: /etc/alertmanager/secrets/slack-url
        channel: '#qms-alerts'
  - name: qms-oncall
    email_configs:
      - to: oncall@example.com
```

6. Optional: node_exporter on the host for the disk and memory alerts; blackbox_exporter for the outside readiness probe.

Both options can run together: the webhook gives the error detail within seconds, Prometheus gives rates, absence and trends.

`/metrics` must not be reachable from the internet. Keep it on the internal network or block the path at the reverse proxy; the token is a second barrier, not the only one.

## Optional: Sentry

Sentry is not a dependency of this project. To enable it:

```
npm install @sentry/node --workspace backend
```

and set `SENTRY_DSN` in `backend/.env`. With the DSN set but the package missing, a warning is logged once and nothing else changes. The same errors that raise a webhook alert are forwarded, with the scrubbed message and stack, the fingerprint and the tags `kind`, `route`, `status`. Sentry's own automatic instrumentation is switched off, so it receives only what the reporter passes. This path has not been run. Adding a package to a validated system is a change to assess under change control.

## Alerts

Severity `critical` = someone acts now. `warning` = look the same working day.

### Availability

**QmsApiDown** — Prometheus cannot read `/metrics` for 2 minutes.
1. `curl http://<host>:4000/health/live`. No answer: the process is down. Check the supervisor (systemd, PM2, container) and the last log lines for `uncaughtException` or an out-of-memory kill.
2. Answers 200: the process is up; the scrape is failing. Check `METRICS_TOKEN` against the token file, and the network path.

**QmsApiNotScraped** — no target exists for the API job. Check the Prometheus configuration; nothing is being watched while this fires.

**QmsDatabaseUnreachable** — `SELECT 1` fails at every scrape for 2 minutes. Users cannot work.
1. `curl http://<host>:4000/health/ready` (503 confirms).
2. Check the database service and its provider status page, then network and credentials (`DATABASE_URL`).
3. Look at `db_errors_total` by code: P1001/P1002 unreachable, P1000 credentials, P2024 pool exhausted.
4. Records were not lost by this alone; requests failed and users must retry. If the outage was long, note it as an incident.

**QmsDatabaseSlow** — the ping takes over 1 s for 10 minutes. Check database load, long-running queries, and the network between API and database. Expect QmsSlowRequestsP95 alongside.

**QmsApiRestarting** — more than two restarts in 30 minutes. Read the log just before each restart: `uncaughtException` (a code fault, fix or roll back), an out-of-memory kill (see QmsProcessMemoryHigh), or the supervisor's health check failing.

**QmsReadinessProbeFailing** (needs blackbox_exporter) — `/health/ready` fails from outside. If QmsDatabaseUnreachable is silent, the fault is in front of the API: reverse proxy, TLS certificate, DNS, firewall.

### Errors

**QmsHigh5xxRate** — over 5% of requests fail with a server error for 5 minutes.
1. Was there a deploy in the last hour? Roll back first, investigate after.
2. `sum by (route) (rate(http_request_duration_seconds_count{status_code=~"5.."}[5m]))` shows which routes.
3. Search the log for `app-error` on that route; the stack and `requestId` are there.
4. All routes at once usually means the database: check `db_up`.

**QmsServerErrors** — more than 5 server errors on one route in 15 minutes. A fault in one function. Find the `app-error` lines for the route, and note which records were involved (by `requestId` in the audit trail) in case a user's action was left half-done.

**QmsErrorSpike** — more than 20 reported errors of any server kind in 10 minutes. Break down with `sum by (kind, route) (increase(app_errors_total[10m]))`.

**QmsUnhandledError** — code failed outside a request. For `unhandledRejection` the process keeps running: find the `app-error` line with that kind and raise a defect. For `uncaughtException` the process exits after logging and the supervisor must restart it. Note: the counter for `uncaughtException` usually is not scraped before the process exits, so this alert is unreliable for that kind; the webhook alert, the log line and QmsApiRestarting are what tell you.

**QmsDatabaseErrors** — see the codes under QmsDatabaseUnreachable. P2024 with a healthy database means the connection pool is too small for the load or a query is holding connections.

**QmsClientErrorSpike** — more than 30 browser error reports in 15 minutes. Search the log for `client-error`; check `appVersion` (one build only = that release) and `clientPath` (one page only = that page). Just after a deploy a short burst of chunk-load errors from browsers holding the old build is expected and clears on reload.

**QmsErrorAlertsNotDelivered** — the webhook post is failing. Check that the address is still valid (Slack and Teams revoke unused or leaked webhooks) and that the server may make outbound HTTPS requests. Errors are still logged and counted.

### Latency

**QmsSlowRequestsP95** — 95% of requests take over 2 s for 10 minutes. `histogram_quantile(0.95, sum by (le, route) (rate(http_request_duration_seconds_bucket[5m])))` shows which routes. Then database ping, event loop lag, host CPU.

**QmsEventLoopLag** — the Node.js process is blocked for long stretches. Usually one heavy operation (large export, report, import). Find it by the slowest routes at that time.

**QmsProcessMemoryHigh** — resident memory above the threshold for 15 minutes. The 1.5 GB in the rule is a placeholder: set it to about 80% of the memory the process may use. Rising steadily across days = a leak; schedule a restart and raise a defect.

### Jobs

**QmsJobFailing** — a background job failed in the last 30 minutes. The log has `app-error` with `kind":"job"` and the job name.
- `audit-seal`: the audit trail hash chain is not being extended. Entries are still written. Usually the database; clears itself when the cause does.
- `sla-sweep`, `approval-deadline`: overdue items are not being escalated and deadline notices not sent. Once fixed, `npm run sla:sweep` runs a sweep by hand.
- `audit-schedule`: the daily tick (scheduled audits, document review flags, certificate and calibration expiry, stability pulls, licence notices) did not complete.
- `worker-boot`: the worker did not start; check `REDIS_URL` and Redis.

**QmsAuditSealFailing** — sealing has failed more than 5 times in 15 minutes. Treat as a data-integrity incident in progress: the window of unsealed audit entries is growing. Restore the cause (almost always database reachability), confirm in the log that sealing resumed, and record the unsealed period.

**QmsWorkerDown** — the worker cannot be scraped. Only meaningful where `WORKER_METRICS_PORT` is set. Check the worker process and Redis.

### Security

**QmsSigninFailureSpike** — more than 30 refused sign-ins in 10 minutes.
1. `sum by (route, status_code) (increase(auth_signin_failures_total[10m]))`: 401 = wrong password or code, 423/403 = locked or refused accounts, 429 = rate limited.
2. Check the audit trail for the failed sign-in entries: one account from many addresses, or many accounts from one address, is an attack. Many users at the start of a shift after a password-policy or SSO change is not.
3. For an attack: block the source at the firewall or proxy; confirm that account lockout (`LOGIN_MAX_ATTEMPTS`) is doing its work; inform the security contact.

**QmsSigninRateLimited** — the sign-in rate limit is being reached. Sustained = automated guessing. A single burst can be an office behind one address; if it is, review `AUTH_RATE_LIMIT_MAX` and `TRUST_PROXY`.

### Licence

**QmsLicenceExpiringSoon** — a module's licence ends within 14 days. Request the renewal from the vendor and install it on the licence page of the administration area. After expiry and the grace period the module is read-only.

**QmsLicenceExpired** — the licence has ended. The value is days since expiry, as a negative number. The module is in grace or read-only. Install the renewed licence.

### Host (need node_exporter)

**QmsHostDiskAlmostFull** — less than 15% free. Find what grew (logs, uploads, database files, backups). A full disk stops the database.

**QmsHostMemoryLow** — less than 10% available. Find the process using it; expect the kernel to kill the largest one if it continues.

## What is not monitored

- **Whether the process is up, if you use the webhook alone.** A dead process sends nothing. Use Prometheus (`up`) or an external uptime check.
- **Backups.** Nothing here checks that a backup ran or can be restored.
- **Database internals.** Connection count, replication lag, storage, slow queries: only reachability and one ping are measured. Use the database provider's monitoring. There is no per-query failure counter: `db_errors_total` counts only database errors that surfaced as a failed request or job.
- **Redis and queue depth.** No metric for waiting or stuck jobs; only failures are counted. A job that never starts is invisible.
- **Worker jobs in Prometheus, unless `WORKER_METRICS_PORT` is set and scraped.**
- **Outgoing e-mail and notifications.** A notification that is not delivered raises nothing.
- **Integrations** (ERP interface, instrument imports, outgoing webhooks): only as HTTP status codes of their routes.
- **Audit trail integrity itself.** Sealing failures are counted; a chain verification failure is not a metric.
- **Certificate expiry, DNS, the reverse proxy**: outside the application. The blackbox probe covers them only if set up.
- **Business conditions**: overdue CAPAs, out-of-specification results, training due. Those are application features, not operational alerts.
- **Browser performance and user experience.** Only errors are reported, and minified.
- **Uptime history, SLA reporting, dashboards.** No Grafana dashboard is supplied.
- **Log shipping and retention.** The application writes to standard output; collecting, retaining and protecting the log is the host's job.
- **Disk and memory of the host** without node_exporter.

## Behaviour to know

- An unhandled promise rejection is reported and the process keeps running. Without a handler Node.js would end the process; this is a deliberate change.
- An uncaught exception is reported, then the process exits with code 1 after giving the alert up to two seconds to leave. A supervisor must restart it.
- A request body the JSON parser refuses (not JSON, or too large) is answered with 400 or 413 and is not reported as a server error. Previously it was answered with 500.
- In development (`LOG_FORMAT=pretty`) an error prints the JSON line and a readable stack.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `METRICS_TOKEN` | unset | Bearer token for `/metrics`. Unset = 404. |
| `ERROR_WEBHOOK_URL` | unset | Address alerts are posted to. Unset = log and count only. |
| `ERROR_WEBHOOK_FORMAT` | `generic` | `generic` = `text` plus fields; `text` = `text` only. |
| `ERROR_ALERT_COOLDOWN_SECONDS` | 300 | Same error posted at most once in this period. 0 = no de-duplication. |
| `ERROR_ALERT_MAX_PER_MINUTE` | 10 | Ceiling on alerts per minute, per process. |
| `SENTRY_DSN` | unset | Used only when `@sentry/node` is installed. |
| `WORKER_METRICS_PORT` | unset | Port of `/metrics` in the job worker. Needs `METRICS_TOKEN`. |
| `VITE_APP_VERSION` (client build) | unset | Build label sent with browser error reports. |
