import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Input } from 'antd';
import { QRCodeSVG } from 'qrcode.react';
import { AlertTriangle, Copy, KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge, Button, Card, Modal } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * Sign-in security on the profile page: MFA with an authenticator app.
 *
 * Set-up: password → scan the QR code → enter a first code → recovery codes
 * (shown once). Switching MFA off and replacing the recovery codes both ask for
 * the password and a current code.
 */

interface MfaStatus {
  /** False when the server's database has not been upgraded for MFA yet. */
  available: boolean;
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesRemaining: number;
  /** The organisation requires MFA for every account. */
  required: boolean;
}

interface Enrollment {
  secret: string;
  otpauthUri: string;
  issuer: string;
  account: string;
}

type Flow =
  | { kind: 'enroll-password' }
  | { kind: 'enroll-scan'; enrollment: Enrollment }
  | { kind: 'codes'; codes: string[]; title: string }
  | { kind: 'disable' }
  | { kind: 'regenerate' };

const messageOf = (err: unknown, fallback: string): string => {
  const res = (err as { response?: { data?: { error?: { message?: string } } } })?.response;
  if (!res) return 'The server could not be reached. Check your connection and try again.';
  return res.data?.error?.message ?? fallback;
};

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const copy = async (text: string, what: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error('Could not copy. Select the text and copy it by hand.');
  }
};

function ErrorLine({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
      <AlertTriangle size={13} className="mt-0.5 shrink-0" />
      {text}
    </p>
  );
}

export default function MfaCard() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const setupAsked = params.get('mfa') === 'setup';

  const { data: status, isLoading, isError } = useQuery<MfaStatus>({
    queryKey: ['auth-mfa-status'],
    queryFn: () => api.get('/auth/mfa/status').then((r) => r.data),
    staleTime: 30_000,
  });

  const [flow, setFlow] = useState<Flow | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reset = () => { setPassword(''); setCode(''); setError(''); setBusy(false); };
  const open = (next: Flow) => { reset(); setFlow(next); };
  const close = () => {
    reset();
    setFlow(null);
    if (setupAsked) { params.delete('mfa'); setParams(params, { replace: true }); }
  };
  const refresh = () => qc.invalidateQueries({ queryKey: ['auth-mfa-status'] });

  const run = async (fn: () => Promise<void>, fallback: string) => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(messageOf(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const startEnroll = () =>
    run(async () => {
      const { data } = await api.post<Enrollment>('/auth/mfa/enroll', { password });
      setPassword('');
      setFlow({ kind: 'enroll-scan', enrollment: data });
    }, 'MFA set-up could not be started.');

  const confirmEnroll = () =>
    run(async () => {
      const { data } = await api.post<{ recoveryCodes: string[] }>('/auth/mfa/confirm', { code: code.trim() });
      setCode('');
      setFlow({ kind: 'codes', codes: data.recoveryCodes, title: 'MFA is on. Save your recovery codes' });
      void refresh();
    }, 'The code could not be checked.');

  const disable = () =>
    run(async () => {
      await api.post('/auth/mfa/disable', { password, code: code.trim() });
      toast.success('MFA is switched off');
      void refresh();
      close();
    }, 'MFA could not be switched off.');

  const regenerate = () =>
    run(async () => {
      const { data } = await api.post<{ recoveryCodes: string[] }>('/auth/mfa/recovery-codes', { password, code: code.trim() });
      reset();
      setFlow({ kind: 'codes', codes: data.recoveryCodes, title: 'New recovery codes' });
      void refresh();
    }, 'New recovery codes could not be made.');

  const enabled = !!status?.enabled;
  const unavailable = status ? !status.available : false;
  const codeReady = code.trim().length >= 6;

  return (
    <Card>
      <h3 className="text-sm font-semibold text-ink">Sign-in security</h3>
      <p className="mt-0.5 text-xs text-ink-tertiary">
        A second step at sign-in: a code from an authenticator app on your phone.
      </p>

      {(setupAsked || status?.required) && status && !enabled && !unavailable && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          Your organisation requires multi-factor authentication. Set it up now to keep your account protected.
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-surface-border px-4 py-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
            <Smartphone size={14} className="text-ink-tertiary" />
            Authenticator app (MFA)
            {status && !unavailable && (
              <Badge variant={enabled ? 'success' : 'danger'} dot>{enabled ? 'On' : 'Off'}</Badge>
            )}
          </p>
          <p className="mt-0.5 text-xs text-ink-tertiary">
            {isLoading
              ? 'Loading…'
              : isError
                ? 'The MFA status could not be loaded.'
                : unavailable
                  ? 'Not available yet on this server. Ask your administrator.'
                  : enabled
                    ? `On since ${fmtDate(status?.enabledAt)}. You are asked for a code each time you sign in.`
                    : 'Off. Your password is the only thing protecting this account.'}
          </p>
        </div>
        {status && !unavailable && (
          enabled ? (
            <Button variant="reject" onClick={() => open({ kind: 'disable' })}>Switch off</Button>
          ) : (
            <Button variant="secondary" onClick={() => open({ kind: 'enroll-password' })}>
              <ShieldCheck size={15} />
              <span className="ml-1">Set up</span>
            </Button>
          )
        )}
      </div>

      {enabled && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-surface-border px-4 py-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
              <KeyRound size={14} className="text-ink-tertiary" />
              Recovery codes
            </p>
            <p className="mt-0.5 text-xs text-ink-tertiary">
              {status?.recoveryCodesRemaining ?? 0} unused. Each code signs you in once if you do not have your phone.
              {(status?.recoveryCodesRemaining ?? 0) <= 2 && ' Make new codes soon.'}
            </p>
          </div>
          <Button variant="outline" onClick={() => open({ kind: 'regenerate' })}>Make new codes</Button>
        </div>
      )}

      {/* ── Set-up, step 1: password ── */}
      <Modal
        isOpen={flow?.kind === 'enroll-password'}
        onClose={close}
        title="Set up MFA"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
            <Button onClick={startEnroll} loading={busy} disabled={!password}>Continue</Button>
          </>
        }
      >
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (password) void startEnroll(); }}>
          <p className="text-sm text-ink-secondary">
            You need an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy or
            similar). Confirm your password to begin.
          </p>
          <ErrorLine text={error} />
          <label className="block text-xs font-medium text-ink-secondary" htmlFor="mfa-enroll-password">Password</label>
          <Input.Password id="mfa-enroll-password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus />
        </form>
      </Modal>

      {/* ── Set-up, step 2: scan and confirm ── */}
      <Modal
        isOpen={flow?.kind === 'enroll-scan'}
        onClose={close}
        title="Scan the QR code"
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
            <Button onClick={confirmEnroll} loading={busy} disabled={!codeReady}>Switch on MFA</Button>
          </>
        }
      >
        {flow?.kind === 'enroll-scan' && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (codeReady) void confirmEnroll(); }}>
            <p className="text-sm text-ink-secondary">
              1. Open the authenticator app and scan this code. 2. Enter the 6-digit code the app shows.
            </p>
            <div className="flex flex-wrap items-start gap-4">
              <div className="rounded-lg border border-surface-border bg-white p-3">
                <QRCodeSVG value={flow.enrollment.otpauthUri} size={168} />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-xs text-ink-tertiary">Cannot scan? Type this key into the app (time-based, 6 digits):</p>
                <p className="break-all rounded border border-surface-border bg-surface-bg px-2 py-1.5 font-mono text-xs text-ink">
                  {flow.enrollment.secret}
                </p>
                <Button variant="ghost" size="sm" onClick={() => copy(flow.enrollment.secret, 'Key')}>
                  <Copy size={13} />
                  <span className="ml-1">Copy key</span>
                </Button>
                <p className="text-xs text-ink-tertiary">Account: {flow.enrollment.account}</p>
              </div>
            </div>
            <ErrorLine text={error} />
            <div>
              <label className="block text-xs font-medium text-ink-secondary" htmlFor="mfa-enroll-code">Code from the app</label>
              <Input id="mfa-enroll-code" className="mt-1" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" maxLength={6} inputMode="numeric" autoComplete="one-time-code" autoFocus />
            </div>
          </form>
        )}
      </Modal>

      {/* ── Recovery codes, shown once ── */}
      <Modal
        isOpen={flow?.kind === 'codes'}
        onClose={close}
        title={flow?.kind === 'codes' ? flow.title : ''}
        size="md"
        footer={<Button onClick={close}>I have saved them</Button>}
      >
        {flow?.kind === 'codes' && (
          <div className="space-y-3">
            <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              These codes are shown only now. Keep them somewhere safe, away from your phone. Each one works once.
            </p>
            <ul className="grid grid-cols-2 gap-2">
              {flow.codes.map((c) => (
                <li key={c} className="rounded border border-surface-border bg-surface-bg px-2 py-1.5 text-center font-mono text-sm text-ink">{c}</li>
              ))}
            </ul>
            <Button variant="outline" onClick={() => copy(flow.codes.join('\n'), 'Recovery codes')}>
              <Copy size={14} />
              <span className="ml-1">Copy all</span>
            </Button>
          </div>
        )}
      </Modal>

      {/* ── Switch off / new recovery codes: password and a code ── */}
      <Modal
        isOpen={flow?.kind === 'disable' || flow?.kind === 'regenerate'}
        onClose={close}
        title={flow?.kind === 'disable' ? 'Switch off MFA' : 'Make new recovery codes'}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={close} disabled={busy}>Cancel</Button>
            {flow?.kind === 'disable' ? (
              <Button variant="danger" onClick={disable} loading={busy} disabled={!password || !codeReady}>Switch off MFA</Button>
            ) : (
              <Button onClick={regenerate} loading={busy} disabled={!password || !codeReady}>Make new codes</Button>
            )}
          </>
        }
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!password || !codeReady) return;
            void (flow?.kind === 'disable' ? disable() : regenerate());
          }}
        >
          <p className="text-sm text-ink-secondary">
            {flow?.kind === 'disable'
              ? 'After this your password alone signs you in, and your recovery codes stop working. This is recorded in the audit trail.'
              : 'Your current recovery codes stop working and ten new ones are made.'}
          </p>
          <ErrorLine text={error} />
          <div>
            <label className="block text-xs font-medium text-ink-secondary" htmlFor="mfa-reauth-password">Password</label>
            <Input.Password id="mfa-reauth-password" className="mt-1" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus />
          </div>
          <div>
            <label className="block text-xs font-medium text-ink-secondary" htmlFor="mfa-reauth-code">Code from the app, or a recovery code</label>
            <Input id="mfa-reauth-code" className="mt-1" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" maxLength={20} autoComplete="one-time-code" />
          </div>
          {/* Lets Enter submit the form: the visible buttons are in the dialog footer. */}
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      </Modal>
    </Card>
  );
}
