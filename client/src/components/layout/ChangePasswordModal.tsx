import { useEffect, useState } from 'react';
import { App, Button, Input, Modal } from 'antd';
import { Check, Circle } from 'lucide-react';
import { api } from '@/lib/api';

/** The server's rule for a new password (backend lib/password-policy.ts). */
const RULES: { label: string; test: (v: string) => boolean }[] = [
  { label: 'At least 10 characters', test: (v) => v.length >= 10 },
  { label: 'An upper-case letter', test: (v) => /[A-Z]/.test(v) },
  { label: 'A lower-case letter', test: (v) => /[a-z]/.test(v) },
  { label: 'A digit', test: (v) => /\d/.test(v) },
  { label: 'A symbol', test: (v) => /[^A-Za-z0-9]/.test(v) },
];
const MAX_LENGTH = 128;

const extractErr = (err: unknown): string =>
  (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'The password could not be changed';

function Label({ children }: { children: string }) {
  return <label className="block text-[11px] font-medium text-gray-600 mb-1">{children}</label>;
}

/** A signed-in user changes their own password. Opened from the user menu in the top bar. */
export default function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Never keep typed passwords around once the dialog is closed.
  useEffect(() => {
    if (!open) { setCurrent(''); setNext(''); setConfirm(''); setError(null); setSaving(false); }
  }, [open]);

  const rulesOk = RULES.every((r) => r.test(next)) && next.length <= MAX_LENGTH;
  const matches = confirm.length > 0 && confirm === next;
  const differs = next.length === 0 || next !== current;
  const valid = current.length > 0 && rulesOk && matches && differs;

  const submit = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.post('/auth/change-password', { current_password: current, new_password: next });
      message.success('Password changed');
      onClose();
    } catch (e) {
      setError(extractErr(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Change password" open={open} onCancel={onClose} centered destroyOnClose maskClosable={!saving} width={420}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={saving}>Cancel</Button>,
        <Button key="save" type="primary" disabled={!valid} loading={saving} onClick={submit}>Change password</Button>,
      ]}
    >
      <div className="space-y-3">
        {error && <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700" role="alert">{error}</div>}
        <div>
          <Label>Current password *</Label>
          <Input.Password value={current} onChange={(e) => { setCurrent(e.target.value); setError(null); }} autoComplete="current-password" />
        </div>
        <div>
          <Label>New password *</Label>
          <Input.Password value={next} maxLength={MAX_LENGTH} onChange={(e) => { setNext(e.target.value); setError(null); }} autoComplete="new-password" />
          <ul className="mt-1.5 space-y-0.5">
            {RULES.map((r) => {
              const ok = r.test(next);
              return (
                <li key={r.label} className={`flex items-center gap-1.5 text-[11px] ${ok ? 'text-emerald-600' : 'text-gray-500'}`}>
                  {ok ? <Check size={11} /> : <Circle size={11} />}{r.label}
                </li>
              );
            })}
          </ul>
          {!differs && <div className="mt-1 text-[11px] text-red-600">The new password must differ from the current one.</div>}
        </div>
        <div>
          <Label>Confirm new password *</Label>
          <Input.Password value={confirm} maxLength={MAX_LENGTH} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" onPressEnter={submit}
            status={confirm.length > 0 && !matches ? 'error' : undefined} />
          {confirm.length > 0 && !matches && <div className="mt-1 text-[11px] text-red-600">The two passwords do not match.</div>}
        </div>
      </div>
    </Modal>
  );
}
