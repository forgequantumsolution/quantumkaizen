import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Formik, Form, type FormikHelpers } from 'formik';
import * as Yup from 'yup';
import { Button as AntButton, Input as AntInput, Form as AntForm } from 'antd';
import { Mail, Lock, AlertCircle, Info, Check, Circle } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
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
  'Document Control',
  'CAPA',
  'Risk Management',
  'Training & LMS',
  'Audits',
  '21 CFR Part 11',
];

export default function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuthStore();
  const [error, setError] = useState('');
  // Why the last session ended (for example an idle sign-out). Read once, then
  // removed, so it is not shown again on the next visit.
  const [notice, setNotice] = useState(() => {
    try {
      const reason = sessionStorage.getItem('qk_logout_reason');
      if (reason) sessionStorage.removeItem('qk_logout_reason');
      return reason ?? '';
    } catch { return ''; }
  });

  // Set when sign-in is refused because the password is too old: the user sets a new one here.
  const [expired, setExpired] = useState<{ email: string; message: string } | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changing, setChanging] = useState(false);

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
      await login(expired.email, newPassword, TENANT_CODE);
      navigate('/dashboard');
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
      await login(values.email, values.password, TENANT_CODE);
      navigate('/dashboard');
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
          <span className="login-brand-eyebrow-text">Enterprise Quality Management</span>
        </div>

        <h1 className="login-brand-headline">
          Uncompromising Quality.
          <br />
          <em>Continuous Improvement.</em>
        </h1>

        <p className="login-brand-desc">
          Enterprise QMS for manufacturing and regulated industries — Document Control, CAPA, Risk,
          Training, Audits and 21 CFR Part 11 e-signatures, unified in a single compliance platform.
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
              <h2 className="login-card-title">{expired ? 'Set a new password' : 'Sign In'}</h2>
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

            {!expired && <Formik<FormValues>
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
