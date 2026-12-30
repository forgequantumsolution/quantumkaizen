/** Confirms one step on a ticket: says what it will do, then asks only for what that step needs. */
import { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Button, Input, Modal, Select, Textarea } from '@/components/ui';
import { apiError } from '@/components/record/recordApi';
import { useUserDirectory } from '@/features/admin/users/hooks';
import {
  useDecide, useSendBack, useTransition, type AllowedAction, type StageActionsView, type TransitionResult,
} from '@/lib/api/ticket';

export type StepChoice =
  | { kind: 'action'; action: AllowedAction }
  /** Rejecting an approval, where the workflow has no separate Reject step. */
  | { kind: 'reject'; action: AllowedAction }
  | { kind: 'send-back' };
export type Step = StepChoice & { stage: StageActionsView };

/** Shortest reason the server accepts on a signed step. */
const SIGN_REASON_MIN = 10;

export const resultMessage = (r: TransitionResult): string => {
  const to = r.enteredStages?.map((s) => s.name).join(', ');
  switch (r.status) {
    case 'completed': return 'Ticket completed';
    case 'rejected': return 'Ticket rejected and closed';
    case 'held': return 'Ticket put on hold';
    case 'reassigned': return 'Ticket reassigned';
    case 'returned': return to ? `Sent back to ${to}` : 'Ticket sent back';
    case 'pending_approval': {
      const names = r.approval?.remaining?.waitingOn?.join(', ');
      return names ? `Your approval is recorded. Still needed: ${names}` : 'Your approval is recorded';
    }
    default: return to ? `Moved to ${to}` : 'Ticket moved on';
  }
};

export default function StepDialog({ ticketId, step, onClose }: { ticketId: string; step: Step; onClose: () => void }) {
  const { stage } = step;
  const action = step.kind === 'send-back' ? null : step.action;
  const behavior = step.kind === 'send-back' ? 'RETURN' : step.kind === 'reject' ? 'REJECT' : step.action.behavior;
  const isReturn = behavior === 'RETURN';
  const isReject = behavior === 'REJECT';
  const isReassign = behavior === 'REASSIGN';

  const transition = useTransition(ticketId);
  const sendBack = useSendBack(ticketId);
  const decide = useDecide(ticketId);
  const { data: people } = useUserDirectory();
  const [reason, setReason] = useState('');
  const [credential, setCredential] = useState('');
  const [returnTo, setReturnTo] = useState(stage.returnTargets.length === 1 ? stage.returnTargets[0]!.id : '');
  const [assignee, setAssignee] = useState('');
  const id = useId();

  const busy = transition.isPending || sendBack.isPending || decide.isPending;
  const signed = action ? !!action.requiresSignature : !!stage.sendBackNeedsSignature;
  const reasonRequired = signed || isReturn || isReject || behavior === 'HOLD';
  const min = signed ? SIGN_REASON_MIN : reasonRequired ? 1 : 0;
  const length = reason.trim().length;
  const ready = length >= min && (!signed || credential.length > 0) && (!isReturn || !!returnTo) && (!isReassign || !!assignee);

  const title = step.kind === 'send-back' ? 'Send back' : step.kind === 'reject' ? 'Reject' : step.action.name;
  const next = (action?.nextStages ?? []).map((s) => s.name).join(', ');
  const effect =
    isReject ? 'This closes the ticket as rejected. It cannot be reopened. To have it corrected instead, use Send back.'
    : isReturn ? 'The ticket stays open and goes back to be corrected. Approvals already given on this step will be asked for again.'
    : behavior === 'HOLD' ? 'The ticket is paused, and so is its deadline, until someone resumes it.'
    : isReassign ? 'The ticket stays on this step and gets a new owner.'
    : action?.requiresApproval ? `Records your approval.${next ? ` When every approval is in, the ticket moves to ${next}.` : action.endsTicket ? ' When every approval is in, the ticket is completed.' : ''}`
    : next ? `Moves the ticket to ${next}.` : action?.endsTicket ? 'Completes the ticket.' : null;

  const submit = async () => {
    const text = reason.trim();
    const signature = signed ? { credential } : {};
    try {
      let message: string;
      if (step.kind === 'send-back') {
        message = resultMessage(await sendBack.mutateAsync({ returnToStageId: returnTo, reason: text, stageId: stage.stageId, ...signature }));
      } else if (step.action.decideInstanceId) {
        const res = await decide.mutateAsync({
          instanceId: step.action.decideInstanceId, decision: step.kind === 'reject' ? 'REJECTED' : 'APPROVED', comment: text, ...signature,
        });
        message = res.transition ? resultMessage(res.transition) : 'Your decision is recorded';
      } else {
        message = resultMessage(await transition.mutateAsync({
          actionId: step.action.id,
          remarks: text || undefined,
          ...(signed ? { credential, reason: text } : {}),
          ...(isReturn ? { returnToStageId: returnTo } : {}),
          ...(isReassign ? { reassignToUserId: assignee } : {}),
          ...(step.kind === 'reject' ? { approvalDecision: 'REJECTED' as const } : {}),
        }));
      }
      toast.success(message);
      onClose();
    } catch (e) {
      setCredential('');
      toast.error(apiError(e, 'This step could not be completed.'));
    }
  };

  return (
    <Modal
      isOpen onClose={() => !busy && onClose()} title={`${title}: ${stage.stageName}`} size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant={isReject ? 'danger' : 'primary'} onClick={submit} isLoading={busy} disabled={busy || !ready}>
            {signed ? `Sign and ${title.toLowerCase()}` : title}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {effect && <p className="text-sm text-gray-700">{effect}</p>}
        {isReturn && (
          <Select
            label="Send back to" value={returnTo} onChange={(e) => setReturnTo(e.target.value)} placeholder="Choose a step"
            options={stage.returnTargets.map((t) => ({ value: t.id, label: t.lastPerson ? `${t.name} (last done by ${t.lastPerson})` : t.name }))}
          />
        )}
        {isReassign && (
          <Select
            label="New owner" value={assignee} onChange={(e) => setAssignee(e.target.value)} placeholder="Choose a person"
            options={(people?.items ?? []).map((p) => ({ value: p.id, label: p.isAvailable ? p.name : `${p.name} (out of office)` }))}
          />
        )}
        <div>
          <label htmlFor={`${id}-reason`} className="mb-1 block text-sm font-medium text-gray-700">
            {isReturn ? 'What needs correcting?' : reasonRequired ? 'Reason' : 'Comment (optional)'}
          </label>
          <Textarea id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} />
          {signed && length < SIGN_REASON_MIN && <p className="mt-1 text-xs text-gray-500">At least {SIGN_REASON_MIN} characters ({length} so far).</p>}
        </div>
        {signed && (
          <div>
            <label htmlFor={`${id}-credential`} className="mb-1 block text-sm font-medium text-gray-700">Password or signature PIN</label>
            <Input id={`${id}-credential`} type="password" autoComplete="off" value={credential} onChange={(e) => setCredential(e.target.value)} />
            <p className="mt-1 text-xs text-gray-500">This is your electronic signature. It is recorded with your name, the time and "{title}".</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
