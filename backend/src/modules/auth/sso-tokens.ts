import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';

/**
 * The two short-lived signed values the SSO flow needs. Nothing is kept in
 * server memory, so any API instance can finish what another one started.
 *
 * Each is signed with a key of its own, derived from JWT_SECRET, and carries
 * its own audience — so neither can pass verifyToken and be used as a session,
 * neither can stand in for the other, and neither is an MFA challenge.
 */

const derive = (label: string) => createHmac('sha256', env.JWT_SECRET).update(label).digest('hex');

const b64url = (buf: Buffer) => buf.toString('base64url');

// ── Login state: state + nonce + PKCE verifier, held in an httpOnly cookie ──

export const SSO_STATE_COOKIE = 'qk_sso';
export const SSO_STATE_TTL_SECONDS = 10 * 60;
const STATE_AUDIENCE = 'qk:sso-state';
const stateSecret = () => derive('qk:sso-state:v1');

export interface SsoLoginState {
  /** Sent to the provider and expected back unchanged (CSRF protection). */
  state: string;
  /** Sent to the provider and expected inside the ID token (replay protection). */
  nonce: string;
  /** PKCE secret: only its SHA-256 goes to the provider at the start. */
  codeVerifier: string;
}

export const newLoginState = (): SsoLoginState => ({
  state: b64url(randomBytes(24)),
  nonce: b64url(randomBytes(24)),
  codeVerifier: b64url(randomBytes(32)),
});

/** PKCE S256 challenge for a verifier (RFC 7636). */
export const pkceChallenge = (codeVerifier: string): string => b64url(createHash('sha256').update(codeVerifier).digest());

export const signLoginState = (s: SsoLoginState): string =>
  jwt.sign({ s: s.state, n: s.nonce, v: s.codeVerifier }, stateSecret(), { expiresIn: SSO_STATE_TTL_SECONDS, audience: STATE_AUDIENCE });

/** Throws when the cookie is missing, altered or older than 10 minutes. */
export const verifyLoginState = (token: string): SsoLoginState => {
  const p = jwt.verify(token, stateSecret(), { audience: STATE_AUDIENCE, algorithms: ['HS256'] }) as { s?: string; n?: string; v?: string };
  if (!p.s || !p.n || !p.v) throw new Error('Not an SSO login state');
  return { state: p.s, nonce: p.n, codeVerifier: p.v };
};

/** Constant-time comparison of two short strings. */
export const sameString = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// ── Exchange code: handed to the web application in the URL fragment ──

export const SSO_EXCHANGE_TTL_SECONDS = 60;
const EXCHANGE_AUDIENCE = 'qk:sso-exchange';
const exchangeSecret = () => derive('qk:sso-exchange:v1');

export interface SsoExchangeClaims {
  userId: string;
  /** When the code was issued (ms). A sign-in recorded at or after this moment means the code is spent. */
  issuedAtMs: number;
}

export const signExchangeCode = (userId: string, issuedAtMs = Date.now()): string =>
  jwt.sign({ userId, t: issuedAtMs, purpose: 'sso-exchange' }, exchangeSecret(), { expiresIn: SSO_EXCHANGE_TTL_SECONDS, audience: EXCHANGE_AUDIENCE });

/** Throws when the code is invalid, of another kind, or older than 60 seconds. */
export const verifyExchangeCode = (code: string): SsoExchangeClaims => {
  const p = jwt.verify(code, exchangeSecret(), { audience: EXCHANGE_AUDIENCE, algorithms: ['HS256'] }) as { userId?: string; t?: number; purpose?: string };
  if (p.purpose !== 'sso-exchange' || !p.userId || typeof p.t !== 'number') throw new Error('Not an SSO exchange code');
  return { userId: p.userId, issuedAtMs: p.t };
};
