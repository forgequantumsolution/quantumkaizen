import { createRemoteJWKSet, customFetch, errors as joseErrors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { HttpError } from '../../lib/httpError';
import { logger } from '../../lib/logger';
import { MFA_CHALLENGE_TTL_SECONDS, signMfaChallenge } from '../../lib/jwt';
import { issueSession, recordFailedLogin } from './auth.service';
import { getEnabledMfa } from './mfa.service';
import { ssoSettings, type SsoSettings } from './sso.config';
import {
  newLoginState, pkceChallenge, sameString, signExchangeCode, signLoginState, verifyExchangeCode, verifyLoginState,
} from './sso-tokens';

/**
 * Single sign-on through the organisation's identity provider: OpenID Connect,
 * authorization-code flow with PKCE.
 *
 *   /sso/start     → the provider, with state, nonce and a PKCE challenge
 *   /sso/callback  → code exchanged, ID token verified, user matched by e-mail,
 *                    browser sent to the web application with a 60-second code
 *   /sso/exchange  → that code swapped for the same { user, token } a password
 *                    sign-in returns (or the MFA challenge)
 *
 * Accounts are never created here: the e-mail must belong to an existing,
 * active user. Roles and permissions stay managed in the application.
 */

/** Short reason shown by the web application (client/src/pages/SsoCallbackPage.tsx maps each to a sentence). */
export type SsoErrorCode =
  | 'sso_disabled'
  | 'state_invalid'
  | 'provider_denied'
  | 'provider_error'
  | 'provider_unreachable'
  | 'token_invalid'
  | 'email_missing'
  | 'email_unverified'
  | 'no_account'
  | 'account_inactive'
  | 'account_locked'
  | 'server_error';

export class SsoError extends Error {
  constructor(public code: SsoErrorCode, detail: string) {
    super(detail);
    this.name = 'SsoError';
  }
}

// ── Provider metadata (discovery) ──────────────────────────────────────────

interface ProviderMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  token_endpoint_auth_methods_supported?: string[];
}

const HTTP_TIMEOUT_MS = 10_000;
const METADATA_TTL_MS = 60 * 60_000;
const noSlash = (s: string) => s.replace(/\/+$/, '');

// A cache of public provider data, not flow state: each instance fills its own.
let provider: { forIssuer: string; at: number; metadata: ProviderMetadata; keys: JWTVerifyGetKey } | null = null;

/** For tests. */
export const resetSsoProviderCache = () => { provider = null; };

const loadProvider = async (cfg: SsoSettings) => {
  if (provider && provider.forIssuer === cfg.issuer && Date.now() - provider.at < METADATA_TTL_MS) return provider;
  let doc: Partial<ProviderMetadata>;
  try {
    const res = await fetch(`${noSlash(cfg.issuer)}/.well-known/openid-configuration`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    doc = (await res.json()) as Partial<ProviderMetadata>;
  } catch (err) {
    throw new SsoError('provider_unreachable', `Provider metadata could not be read: ${(err as Error).message}`);
  }
  // The document must speak for the issuer that was configured (OIDC Discovery §4.3).
  if (typeof doc.issuer !== 'string' || noSlash(doc.issuer) !== noSlash(cfg.issuer)) {
    throw new SsoError('provider_error', `Provider metadata names issuer "${String(doc.issuer)}", not the configured "${cfg.issuer}"`);
  }
  for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri'] as const) {
    if (typeof doc[k] !== 'string' || !/^https?:\/\//.test(doc[k] as string)) throw new SsoError('provider_error', `Provider metadata has no usable ${k}`);
  }
  const metadata = doc as ProviderMetadata;
  const keys = createRemoteJWKSet(new URL(metadata.jwks_uri), {
    timeoutDuration: HTTP_TIMEOUT_MS,
    [customFetch]: (url, init) => fetch(url, init),
  });
  provider = { forIssuer: cfg.issuer, at: Date.now(), metadata, keys };
  return provider;
};

// ── Step 1: send the browser to the provider ───────────────────────────────

/** The provider address to redirect to, and the signed value for the state cookie. */
export const beginSsoLogin = async (): Promise<{ redirectTo: string; stateCookie: string }> => {
  const cfg = ssoSettings();
  if (!cfg) throw new SsoError('sso_disabled', 'SSO is not configured');
  const { metadata } = await loadProvider(cfg);
  const login = newLoginState();
  const url = new URL(metadata.authorization_endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', cfg.clientId);
  url.searchParams.set('redirect_uri', cfg.redirectUri);
  url.searchParams.set('scope', cfg.scopes);
  url.searchParams.set('state', login.state);
  url.searchParams.set('nonce', login.nonce);
  url.searchParams.set('code_challenge', pkceChallenge(login.codeVerifier));
  url.searchParams.set('code_challenge_method', 'S256');
  return { redirectTo: url.toString(), stateCookie: signLoginState(login) };
};

// ── Step 2: the provider sends the browser back ────────────────────────────

const redeemCode = async (cfg: SsoSettings, metadata: ProviderMetadata, code: string, codeVerifier: string): Promise<string> => {
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri, code_verifier: codeVerifier });
  const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  // client_secret_basic is the OIDC default when the provider lists nothing.
  const methods = metadata.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
  if (cfg.clientSecret && methods.includes('client_secret_basic')) {
    const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+');
    headers.Authorization = `Basic ${Buffer.from(`${enc(cfg.clientId)}:${enc(cfg.clientSecret)}`).toString('base64')}`;
  } else {
    body.set('client_id', cfg.clientId);
    if (cfg.clientSecret) body.set('client_secret', cfg.clientSecret);
  }
  let res: Response;
  let json: { id_token?: unknown; error?: unknown; error_description?: unknown };
  try {
    res = await fetch(metadata.token_endpoint, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    json = (await res.json()) as typeof json;
  } catch (err) {
    throw new SsoError('provider_unreachable', `Token endpoint could not be reached: ${(err as Error).message}`);
  }
  if (!res.ok || typeof json.id_token !== 'string') {
    throw new SsoError('provider_error', `Token endpoint refused the code: ${String(json.error ?? `HTTP ${res.status}`)}${json.error_description ? ` — ${String(json.error_description)}` : ''}`);
  }
  return json.id_token;
};

/** Signature algorithms accepted on an ID token: public-key only. A token signed with a shared secret, or unsigned, is refused. */
const ID_TOKEN_ALGORITHMS = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA'];

export interface IdTokenExpectation {
  /** The provider's issuer, as its metadata states it. */
  issuer: string;
  clientId: string;
  nonce: string;
  /** Claim that carries the e-mail address. */
  emailClaim: string;
}

/**
 * Verifies an ID token (OIDC Core §3.1.3.7) and returns the e-mail address it
 * vouches for, lower-cased. Checked: signature against the provider's keys,
 * issuer, audience (and authorised party), expiry, nonce, and that the address
 * is not marked unverified. Throws SsoError otherwise.
 */
export const verifyIdToken = async (idToken: string, keys: JWTVerifyGetKey, expect: IdTokenExpectation): Promise<{ email: string; subject: string }> => {
  let claims: JWTPayload;
  try {
    ({ payload: claims } = await jwtVerify(idToken, keys, {
      issuer: expect.issuer,
      audience: expect.clientId,
      algorithms: ID_TOKEN_ALGORITHMS,
      requiredClaims: ['iss', 'aud', 'exp', 'sub'],
      clockTolerance: 30,
    }));
  } catch (err) {
    if (err instanceof joseErrors.JWKSTimeout) throw new SsoError('provider_unreachable', 'Provider signing keys could not be read');
    throw new SsoError('token_invalid', `ID token rejected: ${err instanceof joseErrors.JOSEError ? `${err.code} ${err.message}` : (err as Error).message}`);
  }
  // A token for several audiences must say it was issued to this client.
  if (claims.azp !== undefined ? claims.azp !== expect.clientId : Array.isArray(claims.aud) && claims.aud.length > 1) {
    throw new SsoError('token_invalid', 'ID token rejected: authorised party is not this client');
  }
  if (typeof claims.nonce !== 'string' || !sameString(claims.nonce, expect.nonce)) {
    throw new SsoError('token_invalid', 'ID token rejected: nonce does not match this sign-in');
  }
  const raw = claims[expect.emailClaim];
  if (typeof raw !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(raw.trim())) {
    throw new SsoError('email_missing', `ID token has no e-mail address in the "${expect.emailClaim}" claim`);
  }
  // Providers that omit email_verified (Entra ID) are accepted; an explicit "no" is not.
  if (claims.email_verified === false || claims.email_verified === 'false') {
    throw new SsoError('email_unverified', 'The provider reports this e-mail address as not verified');
  }
  return { email: raw.trim().toLowerCase(), subject: String(claims.sub) };
};

/**
 * The existing, usable account for an address the provider vouched for.
 * No account is created: an unknown address is refused and recorded.
 */
export const resolveSsoUser = async (email: string) => {
  const matches = await prisma.user.findMany({ where: { email: { equals: email, mode: 'insensitive' } }, take: 2 });
  if (matches.length === 0) {
    await recordFailedLogin(email, null, 'SSO: no account for this address (accounts are not created by SSO)');
    throw new SsoError('no_account', 'No account for this address');
  }
  if (matches.length > 1) {
    // Two accounts whose addresses differ only by letter case: signing either in would be a guess.
    await recordFailedLogin(email, null, 'SSO: more than one account matches this address');
    throw new SsoError('no_account', 'More than one account matches this address');
  }
  const user = matches[0];
  if (!user.isActive) {
    await recordFailedLogin(email, user.id, 'SSO: account is deactivated');
    throw new SsoError('account_inactive', 'Account is deactivated');
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await recordFailedLogin(email, user.id, 'SSO: account is locked');
    throw new SsoError('account_locked', 'Account is locked');
  }
  return user;
};

export interface SsoCallbackInput {
  /** Value of the state cookie set by /sso/start, if the browser sent one. */
  stateCookie: string | undefined;
  code?: string;
  state?: string;
  /** Set by the provider when it refuses (the user cancelled, is not assigned to the application, ...). */
  error?: string;
  errorDescription?: string;
}

/**
 * Finishes the provider round trip. Never throws: the answer is either a
 * one-time code for the web application or a short reason it can show.
 */
export const completeSsoCallback = async (input: SsoCallbackInput): Promise<{ code: string } | { error: SsoErrorCode }> => {
  try {
    const cfg = ssoSettings();
    if (!cfg) throw new SsoError('sso_disabled', 'SSO is not configured');

    // The cookie proves this browser started the sign-in; the state proves the
    // answer belongs to that start. Checked before anything the provider says.
    let login;
    try {
      login = verifyLoginState(input.stateCookie ?? '');
    } catch {
      throw new SsoError('state_invalid', 'State cookie missing, altered or expired');
    }
    if (!input.state || !sameString(input.state, login.state)) throw new SsoError('state_invalid', 'State does not match this sign-in');

    if (input.error) {
      const detail = `Provider answered ${input.error}${input.errorDescription ? `: ${input.errorDescription.slice(0, 300)}` : ''}`;
      await recordFailedLogin('SSO', null, `SSO: ${detail}`);
      throw new SsoError(input.error === 'access_denied' ? 'provider_denied' : 'provider_error', detail);
    }
    if (!input.code) throw new SsoError('provider_error', 'Provider sent neither a code nor an error');

    const { metadata, keys } = await loadProvider(cfg);
    const idToken = await redeemCode(cfg, metadata, input.code, login.codeVerifier);
    let identity;
    try {
      identity = await verifyIdToken(idToken, keys, { issuer: metadata.issuer, clientId: cfg.clientId, nonce: login.nonce, emailClaim: cfg.emailClaim });
    } catch (err) {
      if (err instanceof SsoError && err.code !== 'provider_unreachable') await recordFailedLogin('SSO', null, `SSO: ${err.message}`);
      throw err;
    }
    const user = await resolveSsoUser(identity.email);
    return { code: signExchangeCode(user.id) };
  } catch (err) {
    if (err instanceof SsoError) {
      logger.warn({ ssoError: err.code }, `SSO sign-in refused: ${err.message}`);
      return { error: err.code };
    }
    logger.error({ err }, 'SSO sign-in failed unexpectedly');
    return { error: 'server_error' };
  }
};

// ── Step 3: the web application swaps the one-time code for a session ──────

const codeRefused = () => new HttpError(400, 'This sign-in link is no longer valid. Start the sign-in again.', { code: 'SSO_CODE_INVALID' });

/**
 * Swaps the code from /sso/callback for what a password sign-in returns:
 * `{ user, token }`, or the MFA challenge when the user enrolled the
 * application's own MFA and SSO_TRUSTS_IDP_MFA is not 'true'.
 *
 * One use: opening the session stamps the user's last sign-in time, and a code
 * issued at or before that time is refused. The stamp is a single conditional
 * UPDATE, so of two simultaneous uses — on any instance — only one succeeds.
 */
export const exchangeSsoCode = async (code: string) => {
  let claims;
  try {
    claims = verifyExchangeCode(code);
  } catch {
    throw codeRefused();
  }
  // The account is checked again: it may have been deactivated or locked since the callback.
  const dbUser = await prisma.user.findUnique({ where: { id: claims.userId } });
  if (!dbUser || !dbUser.isActive) throw codeRefused();
  if (dbUser.lockedUntil && dbUser.lockedUntil > new Date()) {
    throw new HttpError(423, 'Account locked. Try again later or ask an administrator.', { code: 'ACCOUNT_LOCKED' });
  }

  const mfa = await getEnabledMfa(dbUser.id);
  if (mfa && env.SSO_TRUSTS_IDP_MFA !== 'true') {
    // Same second step as a password sign-in: POST /auth/mfa/verify.
    return {
      mfaRequired: true as const,
      challengeToken: signMfaChallenge(dbUser.id),
      expiresInSeconds: MFA_CHALLENGE_TTL_SECONDS,
      email: dbUser.email,
    };
  }

  const issuedAt = new Date(claims.issuedAtMs);
  // Never earlier than the code itself, so the code is spent even if this
  // instance's clock is behind the one that issued it.
  const loginAt = new Date(Math.max(Date.now(), claims.issuedAtMs + 1));
  const claimed = await prisma.user.updateMany({
    where: { id: dbUser.id, OR: [{ lastLoginAt: null }, { lastLoginAt: { lt: issuedAt } }] },
    data: { lastLoginAt: loginAt },
  });
  if (claimed.count !== 1) throw codeRefused();

  const session = await issueSession(dbUser, 'SSO (OIDC)', loginAt);
  return env.MFA_REQUIRED === 'true' && !mfa && env.SSO_TRUSTS_IDP_MFA !== 'true' ? { ...session, mfaEnrollmentRequired: true as const } : session;
};
