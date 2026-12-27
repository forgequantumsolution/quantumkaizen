import { createHmac } from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import { DEFAULT_ABSOLUTE_SECONDS, parseDurationSeconds, tokenTtlSeconds } from './session-policy';

export interface JwtPayload {
  userId: string;
  email: string;
  /**
   * Audit-trail provenance. Optional so tokens issued before this was added
   * keep verifying until they expire — the audit writer falls back to a DB
   * lookup for the name, and a missing sessionId is recorded as such rather
   * than blocking the request.
   */
  name?: string;
  sessionId?: string;
  /**
   * Session start (seconds since epoch). Set only when the idle timeout is on:
   * it carries the absolute session limit across token refreshes.
   */
  sst?: number;
}

/** Thrown by signToken when the session has reached its absolute limit. */
export class SessionEndedError extends Error {
  constructor() {
    super('Session has reached its maximum length');
    this.name = 'SessionEndedError';
  }
}

const absoluteSeconds = () => parseDurationSeconds(env.JWT_EXPIRES_IN) ?? DEFAULT_ABSOLUTE_SECONDS;

export const signToken = (payload: JwtPayload): string => {
  // Strip anything a decoded token carries besides our own claims (iat, exp).
  const { userId, email, name, sessionId, sst } = payload;
  const claims: JwtPayload = { userId, email, ...(name ? { name } : {}), ...(sessionId ? { sessionId } : {}) };

  // Idle timeout off: exactly the behaviour before it existed.
  if (env.SESSION_IDLE_TIMEOUT_MINUTES <= 0) {
    return jwt.sign(claims, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN } as SignOptions);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const sessionStartSec = sst ?? nowSec;
  const ttl = tokenTtlSeconds({
    idleMinutes: env.SESSION_IDLE_TIMEOUT_MINUTES,
    absoluteSeconds: absoluteSeconds(),
    sessionStartSec,
    nowSec,
  });
  if (ttl <= 0) throw new SessionEndedError();
  return jwt.sign({ ...claims, sst: sessionStartSec }, env.JWT_SECRET, { expiresIn: ttl });
};

export const verifyToken = (token: string): JwtPayload =>
  jwt.verify(token, env.JWT_SECRET) as JwtPayload;

// ── MFA challenge ─────────────────────────────────────────────────────────
// Issued after a correct password for a user with MFA, exchanged with a code
// for the real token. Signed with a key of its own, so it can never pass
// verifyToken and be used as a session.

export const MFA_CHALLENGE_TTL_SECONDS = 5 * 60;
const MFA_AUDIENCE = 'qk:mfa-challenge';
const mfaChallengeSecret = () => createHmac('sha256', env.JWT_SECRET).update('qk:mfa-challenge:v1').digest('hex');

export const signMfaChallenge = (userId: string): string =>
  jwt.sign({ userId, purpose: 'mfa' }, mfaChallengeSecret(), { expiresIn: MFA_CHALLENGE_TTL_SECONDS, audience: MFA_AUDIENCE });

/** The user id the challenge was issued for. Throws when invalid or expired. */
export const verifyMfaChallenge = (token: string): string => {
  const p = jwt.verify(token, mfaChallengeSecret(), { audience: MFA_AUDIENCE }) as { userId?: string; purpose?: string };
  if (p.purpose !== 'mfa' || !p.userId) throw new Error('Not an MFA challenge');
  return p.userId;
};
