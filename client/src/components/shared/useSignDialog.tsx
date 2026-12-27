import { useCallback, useState, type ReactNode } from 'react';
import { App } from 'antd';
import SignDialog, { type SignValues } from '@/features/lims/resources/SignDialog';
import { extractErr } from '@/features/lims/resources/shared';

export type { SignValues };

export interface SignRequest {
  title: string;
  /** One or two sentences saying what is being signed. */
  description?: ReactNode;
  confirmLabel?: string;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  danger?: boolean;
  /** Message shown when the signed step went through. */
  success?: string;
  /** Sends the step with the reason and the password. Throwing keeps the dialog open with the server's message. */
  run: (values: SignValues) => Promise<unknown>;
}

/**
 * The standard electronic-signature prompt (reason of at least ten characters
 * and the password or signature PIN) for any page:
 *
 *   const signer = useSignDialog();
 *   <Button onClick={() => signer.ask({ title: 'Approve', run: (v) => approve.mutateAsync({ id, ...v }) })} />
 *   {signer.element}
 *
 * A refusal (wrong password, locked account, second-person rule) is shown and
 * the dialog stays open, so the user can correct the entry.
 */
export function useSignDialog() {
  const { message } = App.useApp();
  const [request, setRequest] = useState<SignRequest | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = useCallback((r: SignRequest) => setRequest(r), []);
  const close = useCallback(() => { if (!busy) setRequest(null); }, [busy]);

  const confirm = async (values: SignValues) => {
    if (!request) return;
    setBusy(true);
    try {
      await request.run(values);
      message.success(request.success ?? 'Signed');
      setRequest(null);
    } catch (err) {
      message.error(extractErr(err, 'The step could not be signed.'));
    } finally {
      setBusy(false);
    }
  };

  const element = (
    <SignDialog
      open={!!request}
      title={request?.title ?? ''}
      description={request?.description}
      confirmLabel={request?.confirmLabel}
      reasonLabel={request?.reasonLabel}
      reasonPlaceholder={request?.reasonPlaceholder}
      danger={request?.danger}
      loading={busy}
      onCancel={close}
      onConfirm={confirm}
    />
  );

  return { ask, element, busy };
}
