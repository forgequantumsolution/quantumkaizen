import { useEffect, useState, type ReactNode } from 'react';
import { Button, Input, Modal } from 'antd';
import { F } from './resources/shared';
import { MIN_REASON_LENGTH } from './resources/SignDialog';

interface ReasonDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  /** Extra fields shown above the reason. */
  children?: ReactNode;
  reasonLabel?: string;
  placeholder?: string;
  confirmLabel?: string;
  danger?: boolean;
  confirmDisabled?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

/**
 * A stated reason without a signature: for steps the server records with a
 * reason of at least ten characters but does not ask a password for.
 */
export default function ReasonDialog({
  open, title, description, children, reasonLabel = 'Reason *', placeholder = 'Why is this step being taken?',
  confirmLabel = 'Confirm', danger, confirmDisabled, loading, onCancel, onConfirm,
}: ReasonDialogProps) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (!open) setReason(''); }, [open]);

  const length = reason.trim().length;
  const reasonOk = length >= MIN_REASON_LENGTH;
  const valid = reasonOk && !confirmDisabled;

  return (
    <Modal
      title={title} open={open} onCancel={onCancel} centered destroyOnClose maskClosable={!loading}
      footer={[
        <Button key="cancel" onClick={onCancel} disabled={loading}>Cancel</Button>,
        <Button key="confirm" type="primary" danger={danger} disabled={!valid} loading={loading} onClick={() => valid && onConfirm(reason.trim())}>{confirmLabel}</Button>,
      ]}
    >
      <div className="space-y-3">
        {description && <p className="text-sm text-gray-600">{description}</p>}
        {children}
        <F label={reasonLabel}>
          <Input.TextArea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} />
          <div className={`mt-1 text-[11px] ${reasonOk ? 'text-emerald-600' : 'text-gray-500'}`}>
            {reasonOk ? 'Long enough.' : `At least ${MIN_REASON_LENGTH} characters (${length}/${MIN_REASON_LENGTH}).`}
          </div>
        </F>
      </div>
    </Modal>
  );
}
