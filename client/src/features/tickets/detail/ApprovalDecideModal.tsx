/**
 * Approver-facing modal: approve or reject a PENDING approval instance.
 *
 * Calls `POST /api/approvals/:instanceId/decide` via `useDecideApproval`.
 * On REJECTED: the instance flips REJECTED and the ticket is terminated
 * (stages cleared, status → Rejected). On APPROVED + satisfied: caller still
 * needs to invoke the underlying action via `/transition` to advance the ticket.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Button, Input, Modal, Textarea } from '@/components/ui';
import api from '@/lib/api';
import {
  useDecideApproval,
  type ApprovalDecision,
  type ApprovalInstance,
} from '@/lib/api/approval';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  instance: ApprovalInstance;
}

/** Shortest reason the server accepts on a signed decision. */
const SIGN_REASON_MIN = 10;

export default function ApprovalDecideModal({ isOpen, onClose, instance }: Props) {
  const [decision, setDecision] = useState<ApprovalDecision>('APPROVED');
  const [comment, setComment] = useState('');
  const [credential, setCredential] = useState('');
  const decide = useDecideApproval(instance.id, instance.ticketId);

  // The server says whether an approval decision is an electronic signature
  // (ESIGN_ON_APPROVAL). Until it has answered, the dialog asks for one.
  const { data: policy } = useQuery<{ esignOnApproval?: boolean }>({
    queryKey: ['auth', 'session-policy'],
    queryFn: () => api.get('/auth/session-policy').then((r) => r.data),
    staleTime: 5 * 60_000,
  });
  const needsSignature = policy?.esignOnApproval !== false;
  const reasonLength = comment.trim().length;
  const signatureReady = !needsSignature || (reasonLength >= SIGN_REASON_MIN && credential.length > 0);

  // Never keep a typed password once the dialog is closed.
  useEffect(() => { if (!isOpen) setCredential(''); }, [isOpen]);

  const submit = async () => {
    if (comment.length > 500) {
      toast.error('Comment must be ≤ 500 characters');
      return;
    }
    try {
      const result = await decide.mutateAsync({
        decision,
        comment: comment.trim() || undefined,
        ...(needsSignature ? { credential } : {}),
      });
      if (result.status === 'SATISFIED') {
        toast.success('Approved — re-invoke the action to advance the ticket');
      } else if (result.status === 'REJECTED') {
        toast.success('Rejected — ticket closed');
      } else {
        toast.success('Decision recorded — waiting for more approvers');
      }
      setComment('');
      setCredential('');
      onClose();
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data
          ?.error?.message ?? 'Failed to record decision';
      toast.error(msg);
    }
  };

  const action = instance.policy.action.workflowAction;
  const stage = instance.policy.stage;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Decide approval">
      <div className="space-y-3">
        <div className="text-xs text-gray-600 space-y-0.5">
          <div>
            <span className="text-gray-400">Action:</span> {action.name}
          </div>
          <div>
            <span className="text-gray-400">Stage:</span> {stage.name}
          </div>
          <div>
            <span className="text-gray-400">Mode:</span> {instance.policy.mode}{' '}
            {instance.policy.mode === 'QUORUM' && `(${instance.policy.requiredCount} required)`}
          </div>
        </div>

        <div className="flex items-center gap-3 text-sm">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              checked={decision === 'APPROVED'}
              onChange={() => setDecision('APPROVED')}
            />
            <span className="text-green-700">Approve</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="radio"
              checked={decision === 'REJECTED'}
              onChange={() => setDecision('REJECTED')}
            />
            <span className="text-red-700">Reject</span>
          </label>
        </div>

        <div>
          <label className="text-xs font-medium text-gray-700">
            {needsSignature ? (
              <>Reason <span className="text-red-500">*</span> <span className="text-gray-400">(at least {SIGN_REASON_MIN} characters, max 500)</span></>
            ) : (
              <>Comment <span className="text-gray-400">(optional, max 500)</span></>
            )}
          </label>
          <Textarea
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={
              decision === 'REJECTED'
                ? 'Why is this being rejected?'
                : 'Optional note'
            }
          />
        </div>

        {needsSignature && (
          <div>
            <label className="text-xs font-medium text-gray-700" htmlFor="approval-decide-credential">
              Password or signature PIN <span className="text-red-500">*</span>
            </label>
            <Input
              id="approval-decide-credential"
              type="password"
              autoComplete="off"
              value={credential}
              onChange={(e) => setCredential(e.target.value)}
              placeholder="Your e-signature"
            />
            <p className="mt-1 text-[11px] text-gray-500">
              Your decision is an electronic signature: it is recorded with your name, the date and time, and the reason.
            </p>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={decision === 'REJECTED' ? 'danger' : 'primary'}
            onClick={submit}
            isLoading={decide.isPending}
            disabled={decide.isPending || !signatureReady}
          >
            {decision === 'REJECTED' ? 'Reject' : 'Approve'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
