/**
 * Session lifetime rules. Pure: no environment, no clock of its own.
 *
 * Two limits apply to a session:
 *   absolute — the longest a session may last from sign-in (JWT_EXPIRES_IN);
 *   idle     — the longest it may go without activity (SESSION_IDLE_TIMEOUT_MINUTES).
 *
 * The idle limit is enforced without server-side session storage: each token
 * lives only for the idle period, and the web application swaps it for a fresh
 * one while the user is active (POST /auth/refresh). A user who stops working
 * stops refreshing, and the token runs out by itself. This holds across any
 * number of API processes.
 */

const UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400, w: 604_800 };

/** '8h', '30m', '45s', '1d', '2w' or a bare number of seconds. Null when not understood. */
export const parseDurationSeconds = (value: string | number): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*([smhdw])?\s*$/i.exec(value);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] ? UNIT_SECONDS[m[2].toLowerCase()]! : 1);
  return n > 0 ? Math.floor(n) : null;
};

export const DEFAULT_ABSOLUTE_SECONDS = 8 * 3600;

export interface TokenTtlInput {
  /** 0 = no idle limit. */
  idleMinutes: number;
  absoluteSeconds: number;
  /** When the session began (seconds since epoch). */
  sessionStartSec: number;
  nowSec: number;
}

/**
 * Seconds the next token should live: the idle period, cut short where the
 * absolute limit comes first. 0 or less means the session is over and no token
 * may be issued.
 */
export const tokenTtlSeconds = ({ idleMinutes, absoluteSeconds, sessionStartSec, nowSec }: TokenTtlInput): number => {
  const remaining = sessionStartSec + absoluteSeconds - nowSec;
  if (remaining <= 0) return 0;
  if (idleMinutes <= 0) return remaining;
  return Math.min(idleMinutes * 60, remaining);
};
