import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Spin } from 'antd';
import { AlertCircle } from 'lucide-react';
import { useAuthStore, MFA_SETUP_FLAG } from '@/stores/authStore';
import './LoginPage.css';

/**
 * Where the server sends the browser after single sign-on: /login/sso#code=…
 * or /login/sso#error=…. The answer is in the fragment, which is never sent to
 * a server; it is read once and removed from the address straight away. A code
 * is swapped for the session at POST /auth/sso/exchange.
 */

/** The server's short reasons (backend sso.service.ts, SsoErrorCode) in plain words. */
const MESSAGES: Record<string, string> = {
  sso_disabled: 'Single sign-on is not set up for this application. Sign in with your email and password.',
  state_invalid: 'The sign-in took too long or was started in another browser window. Start it again.',
  provider_denied: 'Your organisation\'s sign-in service did not let you in. You may have cancelled, or you may not be assigned to this application.',
  provider_error: 'Your organisation\'s sign-in service returned an error. Try again; if it keeps happening, tell your administrator.',
  provider_unreachable: 'Your organisation\'s sign-in service could not be reached. Try again in a moment.',
  token_invalid: 'The answer from your organisation\'s sign-in service could not be trusted, so you were not signed in. Try again; if it keeps happening, tell your administrator.',
  email_missing: 'Your organisation\'s sign-in service did not send an email address for you. Ask your administrator to check the single sign-on set-up.',
  email_unverified: 'Your email address is not verified with your organisation\'s sign-in service. Verify it there, then try again.',
  no_account: 'You are signed in with your organisation, but you have no account in this application. Ask your administrator to create one for your email address.',
  account_inactive: 'Your account in this application is deactivated. Ask your administrator to reactivate it.',
  account_locked: 'Your account is locked after too many wrong passwords. Try again later or ask your administrator.',
  server_error: 'Something went wrong while signing you in. Try again.',
};
const UNKNOWN = 'You could not be signed in. Start the sign-in again.';

type ErrorBody = { error?: { message?: string } | string };

export default function SsoCallbackPage() {
  const navigate = useNavigate();
  const completeSsoLogin = useAuthStore((s) => s.completeSsoLogin);
  const [error, setError] = useState('');
  // The code works once: React's development double-run of effects must not spend it twice.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const code = params.get('code');
    const failure = params.get('error');
    // Out of the address bar and the history entry before anything else happens.
    window.history.replaceState(window.history.state, '', window.location.pathname);

    if (failure) { setError(MESSAGES[failure] ?? UNKNOWN); return; }
    if (!code) { setError(UNKNOWN); return; }

    completeSsoLogin(code)
      .then((challenge) => {
        if (challenge) {
          // The account has the application's own MFA: the login page asks for the code.
          navigate('/login', { replace: true, state: { mfa: { challengeToken: challenge.challengeToken, email: challenge.email ?? '' } } });
          return;
        }
        let setup = false;
        try { setup = sessionStorage.getItem(MFA_SETUP_FLAG) === '1'; sessionStorage.removeItem(MFA_SETUP_FLAG); } catch { /* storage unavailable */ }
        navigate(setup ? '/profile?mfa=setup' : '/dashboard', { replace: true });
      })
      .catch((err) => {
        const res = (err as { response?: { status?: number; data?: ErrorBody } })?.response;
        const sent = typeof res?.data?.error === 'object' ? res.data.error?.message : undefined;
        setError(!res ? 'The server could not be reached. Check your connection and start the sign-in again.' : sent ?? UNKNOWN);
      });
  }, [completeSsoLogin, navigate]);

  return (
    <div className="login-page">
      <div className="login-overlay" />
      <div className="login-card-wrap" style={{ margin: '0 auto' }}>
        <div className="login-card">
          <div className="login-card-top">
            <img src="/golden_blue_logo.png" alt="Quantum Kairoz" className="login-card-logo" />
            <div className="login-card-product">
              Quantum <span>Kairoz</span>
            </div>
          </div>
          <div className="login-card-body">
            <div className="login-card-title-row">
              <h2 className="login-card-title">{error ? 'Sign-in not completed' : 'Signing you in'}</h2>
            </div>
            {error ? (
              <>
                <div className="login-error" role="alert">
                  <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{error}</span>
                </div>
                <Link to="/login" replace style={{ display: 'block', textAlign: 'center', marginTop: 12 }}>
                  Back to sign in
                </Link>
              </>
            ) : (
              <div role="status" aria-label="Signing you in" style={{ display: 'flex', justifyContent: 'center', padding: '24px 0' }}>
                <Spin size="large" />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
