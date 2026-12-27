import type { Request, Response } from 'express';
import * as sso from './sso.service';
import { appBaseUrl, publicSsoConfig, ssoSettings } from './sso.config';
import { SSO_STATE_COOKIE, SSO_STATE_TTL_SECONDS } from './sso-tokens';
import { logger } from '../../lib/logger';

/**
 * The state cookie is scoped to the SSO endpoints, unreadable by scripts, and
 * SameSite=Lax: it is sent on the provider's redirect back (a top-level GET)
 * and on nothing a third-party page can trigger with a POST.
 */
const stateCookie = (value: string, maxAgeSeconds: number): string => {
  const redirect = ssoSettings()?.redirectUri;
  let path = '/api/auth/sso';
  let secure = false;
  if (redirect) {
    const u = new URL(redirect);
    path = u.pathname.replace(/\/callback\/?$/, '') || '/';
    secure = u.protocol === 'https:';
  }
  return `${SSO_STATE_COOKIE}=${value}; Path=${path}; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
};

const readCookie = (header: string | undefined, name: string): string | undefined => {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
};

/** Where the web application finishes the sign-in. The answer travels in the fragment, which is never sent to a server or kept in a Referer. */
const landing = (fragment: string) => `${appBaseUrl()}/login/sso#${fragment}`;

const one = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

export const ssoConfig = async (_req: Request, res: Response) => {
  res.json(publicSsoConfig());
};

export const ssoStart = async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const { redirectTo, stateCookie: value } = await sso.beginSsoLogin();
    res.setHeader('Set-Cookie', stateCookie(value, SSO_STATE_TTL_SECONDS));
    res.redirect(302, redirectTo);
  } catch (err) {
    const code = err instanceof sso.SsoError ? err.code : 'server_error';
    logger.warn({ ssoError: code }, `SSO sign-in could not start: ${(err as Error).message}`);
    res.redirect(302, landing(`error=${code}`));
  }
};

export const ssoCallback = async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const cookie = readCookie(req.headers.cookie, SSO_STATE_COOKIE);
  // One attempt per start: the cookie is removed whatever the outcome.
  res.setHeader('Set-Cookie', stateCookie('', 0));
  const result = await sso.completeSsoCallback({
    stateCookie: cookie,
    code: one(req.query.code),
    state: one(req.query.state),
    error: one(req.query.error),
    errorDescription: one(req.query.error_description),
  });
  res.redirect(302, landing('code' in result ? `code=${encodeURIComponent(result.code)}` : `error=${result.error}`));
};

export const ssoExchange = async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await sso.exchangeSsoCode(req.body.code));
};
