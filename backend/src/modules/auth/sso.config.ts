import { env } from '../../config/env';

/**
 * Single sign-on settings, read from the environment only (config/env.ts).
 * Kept apart from sso.service.ts so that auth.service.ts can ask "is password
 * sign-in restricted?" without pulling in the OIDC code.
 */

export interface SsoSettings {
  issuer: string;
  clientId: string;
  clientSecret: string | undefined;
  redirectUri: string;
  scopes: string;
  emailClaim: string;
}

/** The provider settings, or null when SSO is off. */
export const ssoSettings = (): SsoSettings | null => {
  if (!env.SSO_OIDC_ISSUER || !env.SSO_OIDC_CLIENT_ID || !env.SSO_OIDC_REDIRECT_URI) return null;
  // `openid` is what makes the provider return an ID token: always asked for.
  const scopes = env.SSO_OIDC_SCOPES.split(/\s+/).filter(Boolean);
  if (!scopes.includes('openid')) scopes.unshift('openid');
  return {
    issuer: env.SSO_OIDC_ISSUER,
    clientId: env.SSO_OIDC_CLIENT_ID,
    clientSecret: env.SSO_OIDC_CLIENT_SECRET,
    redirectUri: env.SSO_OIDC_REDIRECT_URI,
    scopes: scopes.join(' '),
    emailClaim: env.SSO_OIDC_EMAIL_CLAIM,
  };
};

export const ssoEnabled = (): boolean => ssoSettings() !== null;

/** True when password sign-in is limited to administrators. Never true with SSO off: nobody could sign in. */
export const passwordLoginAdminsOnly = (): boolean => ssoEnabled() && env.SSO_PASSWORD_LOGIN === 'admins_only';

/** What the login page needs. Public: no secrets, no provider address. */
export const publicSsoConfig = () => ({
  enabled: ssoEnabled(),
  label: env.SSO_BUTTON_LABEL,
  passwordLogin: passwordLoginAdminsOnly() ? ('admins_only' as const) : ('allow' as const),
});

/**
 * Address of the web application, without a trailing slash: SSO_APP_URL, or the
 * host of the redirect URI (the usual deployment serves the web application and
 * /api from one address). Empty = relative to the host the API was reached on.
 */
export const appBaseUrl = (): string => {
  if (env.SSO_APP_URL) return env.SSO_APP_URL.replace(/\/+$/, '');
  return env.SSO_OIDC_REDIRECT_URI ? new URL(env.SSO_OIDC_REDIRECT_URI).origin : '';
};

/** The role that keeps password sign-in under SSO_PASSWORD_LOGIN=admins_only (the break-glass account). */
export const PASSWORD_LOGIN_ADMIN_ROLE = 'SUPER_ADMIN';
