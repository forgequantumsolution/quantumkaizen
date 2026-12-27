import pino from 'pino';
import { env } from '../config/env';

/**
 * Structured application log: one JSON object per line on stdout, for a log
 * collector to pick up.
 *
 * What is never logged: request and response bodies, passwords, tokens, the
 * Authorization and Cookie headers, query strings. The request serialiser in
 * middleware/request-logger.ts writes a fixed short list of fields; the
 * `redact` list below is a second line of defence for anything logged by hand.
 */
export const REDACT_PATHS = [
  'password', 'passwordHash', 'current_password', 'new_password', 'token', 'challengeToken',
  'secret', 'code', 'authorization', 'cookie',
  '*.password', '*.passwordHash', '*.current_password', '*.new_password', '*.token', '*.challengeToken',
  '*.secret', '*.authorization', '*.cookie',
  'req.headers.authorization', 'req.headers.cookie', 'req.body', 'res.headers["set-cookie"]',
];

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  base: { service: 'quantum-kaizen-api', env: env.NODE_ENV },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: { paths: REDACT_PATHS, censor: '[redacted]' },
});

/** True when the process writes JSON logs (production by default). */
export const jsonLogs = env.LOG_FORMAT === 'json';
