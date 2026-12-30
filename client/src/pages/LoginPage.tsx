import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Formik, Form, type FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { Button as AntButton, Input as AntInput, Form as AntForm } from 'antd';
import { Mail, Lock, AlertCircle, Info, Check, Circle, ShieldCheck, KeyRound } from 'lucide-react';
import { useAuthStore, MFA_SETUP_FLAG } from '@/stores/authStore';
import { api } from '@/lib/api';
import './LoginPage.css';

interface FormValues {
  email: string;
  password: string;
}

const validationSchema = Yup.object({
  email: Yup.string().email('Invalid email address').required('Email is required'),
  password: Yup.string().required('Password is required'),
});

const TENANT_CODE = 'AURORA-PH';

/** The rules the server applies to a new password. */
const PASSWORD_RULES: { label: string; test: (p: string) => boolean }[] = [
  { label: 'At least 10 characters', test: (p) => p.length >= 10 },
  { label: 'An upper-case letter', test: (p) => /[A-Z]/.test(p) },
  { label: 'A lower-case letter', test: (p) => /[a-z]/.test(p) },
  { label: 'A digit', test: (p) => /[0-9]/.test(p) },
  { label: 'A symbol', test: (p) => /[^A-Za-z0-9]/.test(p) },
];

type ErrorBody = { error?: { message?: string; details?: { code?: string } } | string; message?: string };
const serverMessageOf = (body: ErrorBody | undefined): string | undefined =>
  (typeof body?.error === 'object' ? body.error?.message : typeof body?.error === 'string' ? body.error : undefined) ?? body?.message;

const PILLS = [
  'Deviation & CAPA',
  'LIMS & CoA',
  'Document Control',
  'GMP Audits',
  'GMP Training',
  'Schedule M',
  '21 CFR Part 11',
];

export default function LoginPage() {
  const navigate = useNavigate();
  const { login, completeMfaLogin } = useAuthStore();
  const [error, setError] = useState('');
  // Why the last session ended (for example an idle sign-out). Read once, then
  // removed, so it is not shown again on the next visit.
  // The read is kept free of side effects (React runs initialisers twice in
  // development); the removal happens once the page is on screen.
  const [notice, setNotice] = useState(() => {
    try { return sessionStorage.getItem('qk_logout_reason') ?? ''; } catch { return ''; }
  });
  useEffect(() => {
    try { sessionStorage.removeItem('qk_logout_reason'); } catch { /* storage unavailable */ }
  }, []);

  // Set when sign-in is refused because the password is too old: the user sets a new one here.
  const [expired, setExpired] = useState<{ email: string; message: string } | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changing, setChanging] = useState(false);

  // Set when the password was right and the account has MFA: the second step asks for a code.
  // Single sign-on hands over here (location state) when the account also has the application's own MFA.
  const location = useLocation();
  const [mfa, setMfa] = useState<{ challengeToken: string; email: string } | null>(
    () => (location.state as { mfa?: { challengeToken: string; email: string } } | null)?.mfa ?? null,
  );

  // Single sign-on: shown only when the server says it is configured.
  const [sso, setSso] = useState<{ label: string; passwordLogin: 'allow' | 'admins_only' } | null>(null);
  // With SSO_PASSWORD_LOGIN=admins_only the password form is tucked away until asked for.
  const [showPassword, setShowPassword] = useState(false);
  useEffect(() => {
    let alive = true;
    api.get('/auth/sso/config')
      .then((r) => { if (alive && r.data?.enabled === true) setSso({ label: String(r.data.label || 'Sign in with SSO'), passwordLogin: r.data.passwordLogin === 'admins_only' ? 'admins_only' : 'allow' }); })
      .catch(() => { /* no SSO button; password sign-in is unaffected */ });
    return () => { alive = false; };
  }, []);
  const ssoStartUrl = `${String(api.defaults.baseURL ?? '/api').replace(/\/+$/, '')}/auth/sso/start`;
  const passwordHidden = sso?.passwordLogin === 'admins_only' && !showPassword;
  const [mfaCode, setMfaCode] = useState('');
  const [verifying, setVerifying] = useState(false);

  /** Where to go once the session is open. An account that must set up MFA lands on the profile page. */
  const enter = () => {
    let setup = false;
    try { setup = sessionStorage.getItem(MFA_SETUP_FLAG) === '1'; sessionStorage.removeItem(MFA_SETUP_FLAG); } catch { /* storage unavailable */ }
    navigate(setup ? '/profile?mfa=setup' : '/dashboard');
  };

  const leaveMfa = (message = '') => { setMfa(null); setMfaCode(''); setError(message); };

  const handleMfaVerify = async () => {
    const code = mfaCode.trim();
    if (!mfa || code.length < 6 || verifying) return;
    setError('');
    setVerifying(true);
    try {
      await completeMfaLogin(mfa.challengeToken, code);
      enter();
    } catch (err) {
      const res = (err as { response?: { status?: number; data?: ErrorBody } })?.response;
      const serverMessage = serverMessageOf(res?.data);
      const code = typeof res?.data?.error === 'object' ? res.data.error?.details?.code : undefined;
      // The challenge ran out (5 minutes): back to the password step.
      if (code === 'MFA_CHALLENGE_EXPIRED') leaveMfa(serverMessage ?? 'The sign-in took too long. Enter your password again.');
      else if (!res) setError('The server could not be reached. Check your connection and try again.');
      else { setError(serverMessage ?? 'That code is not correct. Try again.'); setMfaCode(''); }
    } finally {
      setVerifying(false);
    }
  };

  const rulesMet = PASSWORD_RULES.every((r) => r.test(newPassword));
  const confirmMatches = confirmPassword.length > 0 && confirmPassword === newPassword;
  const sameAsCurrent = newPassword.length > 0 && newPassword === currentPassword;
  const canChange = !!currentPassword && rulesMet && confirmMatches && !sameAsCurrent;

  const leaveExpired = () => { setExpired(null); setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setError(''); };

  const handleChangeExpired = async () => {
    if (!expired || !canChange || changing) return;
    setError('');
    setChanging(true);
    try {
      await api.post('/auth/change-expired-password', { email: expired.email, current_password: currentPassword, new_password: newPassword });
    } catch (err) {
      const res = (err as { response?: { status?: number; data?: ErrorBody } })?.response;
      setError(!res ? 'The server could not be reached. Check your connection and try again.' : serverMessageOf(res.data) ?? 'The password could not be changed. Check the current password and try again.');
      setChanging(false);
      return;
    }
    try {
      const challenge = await login(expired.email, newPassword, TENANT_CODE);
      if (challenge) {
        const email = expired.email;
        leaveExpired();
        setMfaCode('');
        setMfa({ challengeToken: challenge.challengeToken, email });
        return;
      }
      enter();
    } catch (err) {
      // The password is changed; only the sign-in after it failed.
      const detail = serverMessageOf((err as { response?: { data?: ErrorBody } })?.response?.data);
      const email = expired.email;
      leaveExpired();
      setNotice(`Your password was changed. Sign in as ${email} with the new password.${detail ? ` (${detail})` : ''}`);
    } finally {
      setChanging(false);
    }
  };

  const handleSubmit = async (values: FormValues, helpers: FormikHelpers<FormValues>) => {
    setError('');
    setNotice('');
    try {
      const challenge = await login(values.email, values.password, TENANT_CODE);
      if (challenge) {
        setMfaCode('');
        setMfa({ challengeToken: challenge.challengeToken, email: values.email });
        return;
      }
      enter();
    } catch (err) {
      const res = (err as { response?: { status?: number; data?: ErrorBody } })?.response;
      const body = res?.data;
      const serverMessage = serverMessageOf(body);
      // An expired password is not a failed sign-in: offer to set a new one.
      if (res?.status === 403 && typeof body?.error === 'object' && body.error?.details?.code === 'PASSWORD_EXPIRED') {
        setCurrentPassword(values.password); setNewPassword(''); setConfirmPassword('');
        setExpired({ email: values.email, message: serverMessage ?? 'Your password has expired. Set a new password to sign in.' });
        return;
      }
      // A locked account (423) and rate limiting (429) carry their own explanation; show it as sent.
      if (res?.status === 423) setError(serverMessage ?? 'This account is locked after too many wrong passwords. Contact your administrator.');
      else if (res?.status === 429) setError(serverMessage ?? 'Too many sign-in attempts. Wait a little and try again.');
      else if (!res) setError('The server could not be reached. Check your connection and try again.');
      else setError(serverMessage ?? 'Invalid credentials. Please try again.');
    } finally {
      helpers.setSubmitting(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-overlay" />

      <div className="login-brand">
        <div className="login-brand-eyebrow">
          <span className="login-brand-dot" />
          <span className="login-brand-eyebrow-text">Pharmaceutical Quality Management</span>
        </div>

        <h1 className="login-brand-headline">
          Uncompromising Quality.
          <br />
          <em>Continuous Improvement.</em>
        </h1>

        <p className="login-brand-desc">
          QMS, LIMS and document control for pharmaceutical manufacturers in India — deviations,
          CAPA, OOS, training and GMP audits with electronic signatures, in a single platform.
        </p>

        <div className="login-brand-pills">
          {PILLS.map((p) => (
            <span key={p} className="login-brand-pill">
              {p}
            </span>
          ))}
        </div>
      </div>

      <div className="login-card-wrap">
        <div className="login-card">
          <div className="login-card-top">
            <img src="/golden_blue_logo.png" alt="Quantum Kairoz" className="login-card-logo" />
            <div className="login-card-product">
              Quantum <span>Kairoz</span>
            </div>
          </div>

          <div className="login-card-body">
            <div className="login-card-title-row">
              <h2 className="login-card-title">{expired ? 'Set a new password' : mfa ? 'Verification code' : 'Sign In'}</h2>
            </div>

            {expired && (
              <AntForm layout="vertical" component={false}>
                <form onSubmit={(e) => { e.preventDefault(); void handleChangeExpired(); }} noValidate>
                  <div className="login-error" role="status" style={{ background: 'rgba(59, 130, 246, 0.1)', borderColor: 'rgba(59, 130, 246, 0.3)', color: '#93c5fd' }}>
                    <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{expired.message}<br />Account: {expired.email}</span>
                  </div>
                  {error && (
                    <div className="login-error" role="alert">
                      <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                      {error}
                    </div>
                  )}
                  <AntForm.Item label="Current password" className="!mb-3">
                    <AntInput.Password
                      size="large" prefix={<Lock size={14} className="text-gray-400" />} value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" name="current-password"
                    />
                  </AntForm.Item>
                  <AntForm.Item label="New password" className="!mb-2" validateStatus={sameAsCurrent ? 'error' : ''}>
                    <AntInput.Password
                      size="large" prefix={<Lock size={14} className="text-gray-400" />} value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" name="new-password" autoFocus
                    />
                  </AntForm.Item>
                  <ul aria-label="Password rules" style={{ listStyle: 'none', padding: 0, margin: '0 0 12px', fontSize: 12, lineHeight: 1.7 }}>
                    {PASSWORD_RULES.map((r) => {
                      const ok = r.test(newPassword);
                      return (
                        <li key={r.label} style={{ display: 'flex', alignItems: 'center', gap: 6, color: ok ? '#6ee7b7' : '#9ca3af' }}>
                          {ok ? <Check size={13} aria-hidden /> : <Circle size={13} aria-hidden />}
                          <span>{r.label}<span className="sr-only">{ok ? ' (met)' : ' (not met)'}</span></span>
                        </li>
                      );
                    })}
                    {sameAsCurrent && <li style={{ color: '#fca5a5' }}>The new password must differ from the current one.</li>}
                  </ul>
                  <AntForm.Item
                    label="Confirm new password" className="!mb-4"
                    validateStatus={confirmPassword && !confirmMatches ? 'error' : ''}
                    help={confirmPassword && !confirmMatches ? <span style={{ color: '#fca5a5' }}>The two passwords do not match.</span> : undefined}
                  >
                    <AntInput.Password
                      size="large" prefix={<Lock size={14} className="text-gray-400" />} value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" name="confirm-password"
                    />
                  </AntForm.Item>
                  <AntButton type="primary" size="large" htmlType="submit" block loading={changing} disabled={!canChange}>
                    Set password and sign in
                  </AntButton>
                  <AntButton type="link" block onClick={leaveExpired} disabled={changing} style={{ marginTop: 8 }}>
                    Back to sign in
                  </AntButton>
                </form>
              </AntForm>
            )}

            {mfa && !expired && (
              <AntForm layout="vertical" component={false}>
                <form onSubmit={(e) => { e.preventDefault(); void handleMfaVerify(); }} noValidate>
                  <div className="login-error" role="status" style={{ background: 'rgba(59, 130, 246, 0.1)', borderColor: 'rgba(59, 130, 246, 0.3)', color: '#93c5fd' }}>
                    <ShieldCheck size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>Enter the 6-digit code from your authenticator app.<br />Account: {mfa.email}</span>
                  </div>
                  {error && (
                    <div className="login-error" role="alert">
                      <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                      {error}
                    </div>
                  )}
                  <AntForm.Item
                    label="Verification code" className="!mb-4"
                    help={<span style={{ color: '#9ca3af', fontSize: 12 }}>No phone? Enter one of your recovery codes instead.</span>}
                  >
                    <AntInput
                      size="large" prefix={<ShieldCheck size={14} className="text-gray-400" />} value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)} placeholder="123456" maxLength={20}
                      autoComplete="one-time-code" inputMode="text" name="one-time-code" autoFocus
                    />
                  </AntForm.Item>
                  <AntButton type="primary" size="large" htmlType="submit" block loading={verifying} disabled={mfaCode.trim().length < 6}>
                    Verify and sign in
                  </AntButton>
                  <AntButton type="link" block onClick={() => leaveMfa()} disabled={verifying} style={{ marginTop: 8 }}>
                    Back to sign in
                  </AntButton>
                </form>
              </AntForm>
            )}

            {!expired && !mfa && sso && (
              <div style={{ marginBottom: passwordHidden ? 0 : 16 }}>
                {passwordHidden && notice && (
                  <div className="login-error" role="status" style={{ background: 'rgba(59, 130, 246, 0.1)', borderColor: 'rgba(59, 130, 246, 0.3)', color: '#93c5fd' }}>
                    <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                    {notice}
                  </div>
                )}
                <AntButton type={passwordHidden ? 'primary' : 'default'} size="large" block href={ssoStartUrl} icon={<KeyRound size={15} />}>
                  {sso.label}
                </AntButton>
                {passwordHidden ? (
                  <AntButton type="link" block onClick={() => setShowPassword(true)} style={{ marginTop: 8 }}>
                    Administrator? Sign in with a password
                  </AntButton>
                ) : (
                  <div aria-hidden style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, color: '#9ca3af', fontSize: 12 }}>
                    <span style={{ flex: 1, height: 1, background: 'rgba(156, 163, 175, 0.3)' }} />
                    or
                    <span style={{ flex: 1, height: 1, background: 'rgba(156, 163, 175, 0.3)' }} />
                  </div>
                )}
              </div>
            )}

            {!expired && !mfa && !passwordHidden && <Formik<FormValues>
              initialValues={{ email: '', password: '' }}
              validationSchema={validationSchema}
              onSubmit={handleSubmit}
            >
              {({ values, errors, touched, setFieldValue, isSubmitting, handleSubmit }) => (
                <AntForm layout="vertical" component={false}>
                <Form>
                  {notice && !error && (
                    <div className="login-error" role="status" style={{ background: 'rgba(59, 130, 246, 0.1)', borderColor: 'rgba(59, 130, 246, 0.3)', color: '#93c5fd' }}>
                      <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                      {notice}
                    </div>
                  )}
                  {(error || (touched.email && errors.email) || (touched.password && errors.password)) && (
                    <div className="login-error">
                      <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                      {error ||
                        (touched.email && errors.email) ||
                        (touched.password && errors.password)}
                    </div>
                  )}

                  <AntForm.Item
                    label="Email address"
                    validateStatus={touched.email && errors.email ? 'error' : ''}
                    className="!mb-3"
                  >
                    <AntInput
                      size="large"
                      prefix={<Mail size={14} className="text-gray-400" />}
                      type="email"
                      value={values.email}
                      onChange={(e) => setFieldValue('email', e.target.value)}
                      placeholder="you@example.com"
                      autoComplete="email"
                    />
                  </AntForm.Item>

                  <AntForm.Item
                    label="Password"
                    validateStatus={touched.password && errors.password ? 'error' : ''}
                    className="!mb-4"
                  >
                    <AntInput.Password
                      size="large"
                      prefix={<Lock size={14} className="text-gray-400" />}
                      value={values.password}
                      onChange={(e) => setFieldValue('password', e.target.value)}
                      placeholder="••••••••"
                      autoComplete="current-password"
                    />
                  </AntForm.Item>

                  <AntButton
                    type="primary"
                    size="large"
                    htmlType="submit"
                    block
                    loading={isSubmitting}
                  >
                    Sign In
                  </AntButton>
                </Form>
                </AntForm>
              )}
            </Formik>}
          </div>

          <div className="login-card-footer">
            Powered by Quantum Kairoz · Forge Quantum Solutions
          </div>
        </div>
      </div>
    </div>
  );
}
