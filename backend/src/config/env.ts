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
  // Key the ERP sends in X-Api-Key. Unset = the ERP interface is switched off.
  ERP_API_KEY: z.string().min(32).optional(),
  // Open sign-up. Off by default: users are created by an administrator.
  ALLOW_SELF_REGISTRATION: z.enum(['true', 'false']).default('false'),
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
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

if (env.NODE_ENV === 'production' && env.CORS_ORIGIN.split(',').some((o) => o.trim() === '*')) {
  console.warn('SECURITY WARNING: CORS_ORIGIN is "*" in production. Set it to the web application\'s address.');
}
