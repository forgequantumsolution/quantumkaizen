import 'dotenv/config';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().url(),
  DIRECT_URL: z.string().url().optional(),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 chars'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  CORS_ORIGIN: z.string().default('*'),
  // Login protection: lock the account after this many wrong passwords in a row.
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).default(15),
  // Password age in days after which a login is refused until the password is changed. 0 = passwords do not expire.
  PASSWORD_MAX_AGE_DAYS: z.coerce.number().int().min(0).default(0),
  // ── Part 11 / Annex 11 controls ────────────────────────────────────────
  // Approval-type actions on quality-event records (tickets) and approval
  // decisions need the user's password and a reason. 'false' = a click, as before.
  ESIGN_ON_APPROVAL: z.enum(['true', 'false']).default('true'),
  // The approver / reviewer of a record must not be its author or performer.
  // SUPER_ADMIN is not exempt. 'false' is for single-user demonstrations only.
  ENFORCE_SECOND_PERSON: z.enum(['true', 'false']).default('true'),
  // A new password must differ from this many previous ones. 0 = no history check.
  PASSWORD_HISTORY_COUNT: z.coerce.number().int().min(0).max(24).default(5),
  // A password set by an administrator (new account or reset) must be changed
  // by its owner at the next sign-in.
  FORCE_PASSWORD_CHANGE_ON_RESET: z.enum(['true', 'false']).default('true'),
  // A workflow can be published only by a second person, after somebody has
  // submitted it for review. Off by default.
  WORKFLOW_PUBLISH_REVIEW: z.enum(['true', 'false']).default('false'),
  // Outgoing e-mail for workflow stages with "send e-mail" switched on. Off
  // until both SMTP_HOST and MAIL_FROM are set.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false'),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  // Address people open the application at; used for links in e-mails.
  APP_URL: z.string().url().optional(),
  // Key the ERP sends in X-Api-Key. Unset = the ERP interface is switched off.
  ERP_API_KEY: z.string().min(32).optional(),
  // Key that encrypts webhook signing secrets at rest (32+ random characters).
  // Unset = a key derived from JWT_SECRET; then rotating JWT_SECRET makes every
  // stored webhook secret unreadable and the endpoints must be created again.
  WEBHOOK_ENCRYPTION_KEY: z.string().min(32).optional(),
  // Open sign-up. Off by default: users are created by an administrator.
  ALLOW_SELF_REGISTRATION: z.enum(['true', 'false']).default('false'),
  // Module licensing. 'true' = a valid licence must be installed, and only licensed
  // modules work. 'false' = evaluation mode: with no licence installed every module
  // is available. Unset = required in production, evaluation elsewhere.
  // Document control: a new revision can be opened only by an approved change
  // request. Set to false to allow the direct "Revise" button again.
  DMS_REVISION_REQUIRES_CHANGE_REQUEST: z.enum(['true', 'false']).default('true'),
  LICENSE_REQUIRED: z.enum(['true', 'false']).optional(),
  // PEM public key that licence files are verified against. Unset = the vendor
  // key built into the application.
  LICENSE_PUBLIC_KEY: z.string().optional(),
  // Phase 3 — BullMQ worker. Optional: when unset, `npm run worker` logs +
  // exits gracefully. The API process never connects to Redis.
  REDIS_URL: z.string().optional(),
  // Override the default 15-min / 30-min cron cadences for dev/test runs.
  // Standard 5-field crontab.
  SLA_SWEEP_CRON: z.string().default('*/15 * * * *'),
  APPROVAL_DEADLINE_CRON: z.string().default('*/30 * * * *'),
  // Audit schedule recurrence sweep — spawns due audits from schedule rules.
  AUDIT_SCHEDULE_CRON: z.string().default('0 1 * * *'),
  // How often the audit hash chain is sealed. This is the size of the window in
  // which entries are written but not yet chained — a compliance property, so
  // keep it short. 30s by default.
  AUDIT_SEAL_INTERVAL_MS: z.coerce.number().default(30_000),

  // ── Sign-in security (R5) ──────────────────────────────────────────────
  // Express "trust proxy". 'true' trusts every X-Forwarded-For hop (the
  // behaviour before this setting existed). In production set it to the number
  // of proxies in front of the API (usually 1): with 'true' a caller can forge
  // X-Forwarded-For and so pick its own rate-limit bucket.
  TRUST_PROXY: z.string().default('true'),
  // Rate limiting. Always off when NODE_ENV=test.
  RATE_LIMIT_ENABLED: z.enum(['true', 'false']).default('true'),
  // Whole API: requests per window, per signed-in user (per address when anonymous).
  // Unset = 600 in production, 10000 elsewhere.
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).default(60),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).optional(),
  // Sign-in, password reset and MFA endpoints: requests per window, per address.
  // Unset = 30 in production, 300 elsewhere.
  AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).optional(),
  // Key that encrypts authenticator-app secrets at rest (32+ random characters).
  // Unset = a key derived from JWT_SECRET; then rotating JWT_SECRET makes every
  // enrolled authenticator unusable. Set it in production and keep it stable.
  MFA_ENCRYPTION_KEY: z.string().min(32).optional(),
  // Name shown in the authenticator app.
  MFA_ISSUER: z.string().min(1).default('Quantum Kairoz'),
  // 'true' = users without MFA are told to enrol right after sign-in.
  MFA_REQUIRED: z.enum(['true', 'false']).default('false'),
  // Minutes without activity after which a session ends. 0 = the server does
  // not enforce it (the token lives for JWT_EXPIRES_IN, as before).
  // Unset = 30 in production, 0 elsewhere. JWT_EXPIRES_IN stays the absolute cap.
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().min(0).optional(),
  // Seconds of warning the web application shows before the idle sign-out.
  SESSION_IDLE_WARNING_SECONDS: z.coerce.number().int().min(0).default(60),

  // ── Single sign-on (OpenID Connect) ────────────────────────────────────
  // Off unless the issuer, the client id and the redirect URI are all set.
  // Issuer exactly as the provider publishes it, e.g.
  // https://login.microsoftonline.com/<tenant-id>/v2.0 or https://<org>.okta.com
  SSO_OIDC_ISSUER: z.string().url().optional(),
  SSO_OIDC_CLIENT_ID: z.string().min(1).optional(),
  // Unset = public client (PKCE only).
  SSO_OIDC_CLIENT_SECRET: z.string().min(1).optional(),
  // The address the provider sends the browser back to: <API address>/api/auth/sso/callback.
  // Must be registered with the provider, and on the same host the browser reaches /api/auth/sso/start on.
  SSO_OIDC_REDIRECT_URI: z.string().url().optional(),
  SSO_OIDC_SCOPES: z.string().min(1).default('openid email profile'),
  // ID-token claim that holds the user's e-mail address. Entra ID without the
  // optional `email` claim: use preferred_username.
  SSO_OIDC_EMAIL_CLAIM: z.string().min(1).default('email'),
  SSO_BUTTON_LABEL: z.string().min(1).max(60).default('Sign in with SSO'),
  // 'admins_only' = with SSO on, only SUPER_ADMIN accounts may still sign in with a password.
  SSO_PASSWORD_LOGIN: z.enum(['allow', 'admins_only']).default('allow'),
  // 'true' = a user who enrolled the application's own MFA is not asked for its code after SSO.
  SSO_TRUSTS_IDP_MFA: z.enum(['true', 'false']).default('false'),
  // Address of the web application, where the browser lands after SSO.
  // Unset = the host of SSO_OIDC_REDIRECT_URI (web application and /api on one address).
  // Set it when the web application is served from a different address than the API.
  SSO_APP_URL: z.string().url().optional(),

  // ── Monitoring (R6) ────────────────────────────────────────────────────
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // 'json' = one structured line per request (pino). 'pretty' = the coloured
  // development log (morgan). Unset = json in production, pretty in development.
  LOG_FORMAT: z.enum(['json', 'pretty']).optional(),
  // Bearer token a scraper sends to GET /metrics. Unset = /metrics answers 404.
  METRICS_TOKEN: z.string().min(16).optional(),
  // Error alerts. Incoming-webhook address (Slack, Teams, or any receiver of a
  // JSON POST) that server errors and unhandled failures are posted to.
  // Unset = errors are logged and counted, nothing is posted.
  ERROR_WEBHOOK_URL: z.string().url().optional(),
  // 'generic' = a `text` field plus structured fields. 'text' = `text` only,
  // for receivers that refuse unknown fields.
  ERROR_WEBHOOK_FORMAT: z.enum(['generic', 'text']).default('generic'),
  // The same error (same fingerprint) is posted at most once in this many seconds.
  ERROR_ALERT_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(300),
  // Ceiling on alerts posted per minute, whatever the errors are.
  ERROR_ALERT_MAX_PER_MINUTE: z.coerce.number().int().min(1).default(10),
  // Optional Sentry. Used only when the @sentry/node package is also installed.
  SENTRY_DSN: z.string().url().optional(),
  // Port of the metrics listener in the job worker (`npm run worker`), which has
  // no HTTP server otherwise. Unset = the worker exposes no metrics. Needs METRICS_TOKEN.
  WORKER_METRICS_PORT: z.coerce.number().int().min(1).max(65535).optional(),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const isProd = parsed.data.NODE_ENV === 'production';

export const env = {
  ...parsed.data,
  // Defaults that depend on the environment: strict in production, generous in development.
  RATE_LIMIT_MAX: parsed.data.RATE_LIMIT_MAX ?? (isProd ? 600 : 10_000),
  AUTH_RATE_LIMIT_MAX: parsed.data.AUTH_RATE_LIMIT_MAX ?? (isProd ? 30 : 300),
  SESSION_IDLE_TIMEOUT_MINUTES: parsed.data.SESSION_IDLE_TIMEOUT_MINUTES ?? (isProd ? 30 : 0),
  LOG_FORMAT: parsed.data.LOG_FORMAT ?? (isProd ? ('json' as const) : ('pretty' as const)),
};

if (env.NODE_ENV === 'production' && env.CORS_ORIGIN.split(',').some((o) => o.trim() === '*')) {
  console.warn('SECURITY WARNING: CORS_ORIGIN is "*" in production. Set it to the web application\'s address.');
}

if (env.NODE_ENV === 'production' && !env.MFA_ENCRYPTION_KEY) {
  console.warn('SECURITY WARNING: MFA_ENCRYPTION_KEY is not set. Authenticator secrets are encrypted with a key derived from JWT_SECRET; rotating JWT_SECRET will lock out every user who enrolled MFA.');
}

{
  const set = [env.SSO_OIDC_ISSUER, env.SSO_OIDC_CLIENT_ID, env.SSO_OIDC_REDIRECT_URI].filter(Boolean).length;
  if (set > 0 && set < 3) {
    console.warn('SSO is OFF: SSO_OIDC_ISSUER, SSO_OIDC_CLIENT_ID and SSO_OIDC_REDIRECT_URI must all be set.');
  }
}
