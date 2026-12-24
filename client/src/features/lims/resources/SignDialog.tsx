import { useEffect, useState, type ReactNode } from 'react';
import { Button, Input, Modal } from 'antd';
import { F } from './shared';

export const MIN_REASON_LENGTH = 10;

export interface SignValues {
  credential: string;
  reason: string;
}

interface SignDialogProps {
  open: boolean;
  title: string;
  /** One or two sentences saying what is being signed. */
  description?: ReactNode;
  /** Extra fields shown above the signature (for example a picker). */
  children?: ReactNode;
  confirmLabel?: string;
  /** Label of the reason box, when the reason has a more specific name (for example a conclusion). */
  reasonLabel?: string;
  reasonPlaceholder?: string;
  /** Renders the confirm button as a destructive action. */
  danger?: boolean;
  /** Set to true to block confirm until the extra fields are valid. */
  confirmDisabled?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: (values: SignValues) => void;
}

/**
 * One dialog for every signed step in Lab Resources. The server requires both
 * the signer's password / signature PIN and a reason of at least ten
 * characters, so confirm stays disabled until both are present.
 */
export default function SignDialog({
  open, title, description, children, confirmLabel = 'Sign & confirm',
  reasonLabel = 'Reason *', reasonPlaceholder = 'Why is this step being taken?', danger, confirmDisabled, loading, onCancel, onConfirm,
}: SignDialogProps) {
  const [credential, setCredential] = useState('');
  const [reason, setReason] = useState('');

  // Never keep a typed credential around once the dialog is closed.
  useEffect(() => {
    if (!open) { setCredential(''); setReason(''); }
  }, [open]);

  const reasonLength = reason.trim().length;
  const reasonOk = reasonLength >= MIN_REASON_LENGTH;
  const valid = credential.length > 0 && reasonOk && !confirmDisabled;
  const submit = () => { if (valid && !loading) onConfirm({ credential, reason: reason.trim() }); };

  return (
    <Modal
      title={title}
      open={open}
      onCancel={onCancel}
      centered
      destroyOnClose
      maskClosable={!loading}
      footer={[
        <Button key="cancel" onClick={onCancel} disabled={loading}>Cancel</Button>,
        <Button key="confirm" type="primary" danger={danger} disabled={!valid} loading={loading} onClick={submit}>{confirmLabel}</Button>,
      ]}
    >
      <div className="space-y-3">
        {description && <p className="text-sm text-gray-600">{description}</p>}
        {children}
        <F label={reasonLabel}>
          <Input.TextArea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={reasonPlaceholder}
          />
          <div className={`mt-1 text-[11px] ${reasonOk ? 'text-emerald-600' : 'text-gray-500'}`}>
            {reasonOk
              ? 'Long enough.'
              : `At least ${MIN_REASON_LENGTH} characters (${reasonLength}/${MIN_REASON_LENGTH}).`}
          </div>
        </F>
        <F label="Password or signature PIN *">
          <Input.Password
            value={credential}
            onChange={(e) => setCredential(e.target.value)}
            autoComplete="off"
            placeholder="Your e-signature"
            onPressEnter={submit}
          />
        </F>
      </div>
    </Modal>
  );
}
