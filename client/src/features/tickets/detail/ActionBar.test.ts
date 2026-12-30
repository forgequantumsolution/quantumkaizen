import { describe, expect, it } from 'vitest';
import type { AllowedAction, StageActionsView } from '@/lib/api/ticket';
import { describeStage } from './ActionBar';
import { resultMessage } from './StepDialog';

const action = (o: Partial<AllowedAction> = {}): AllowedAction => ({ id: 'a', name: 'Approve', behavior: 'FORWARD', isPrimary: true, canPerform: true, ...o });
const stage = (o: Partial<StageActionsView> = {}): StageActionsView => ({
  stageId: 's', stageName: 'QA review', stageCanonicalId: 's', stageType: 'STAGE', actions: [action()], approvals: [], unmetForms: [],
  blockingChildren: [], returnTargets: [], canSendBack: false, ...o,
});
const approval = (names: string[]) => ({
  instanceId: 'i', actionId: 'a', actionName: 'Approve', mode: 'ALL_REQUIRED' as const, approvedCount: 0, requiredCount: names.length,
  approvedBy: [], waitingOn: names.map((name) => ({ kind: 'user' as const, id: name, name })), startedAt: null, deadlineAt: null,
});

describe('describeStage', () => {
  it('asks an approver for their approval', () => {
    expect(describeStage(stage({ actions: [action({ requiresApproval: true })] })).title).toBe('Your approval is needed');
  });
  it('names the people waited for when it is not this person’s turn', () => {
    const s = stage({ actions: [action({ requiresApproval: true, canPerform: false })], approvals: [approval(['Asha', 'Ravi'])] });
    expect(describeStage(s)).toEqual({ tone: 'wait', title: 'Waiting for approval from Asha and Ravi' });
  });
  it('puts missing forms before everything else', () => {
    const s = stage({ actions: [action({ requiresApproval: true })], unmetForms: [{ bindingId: 'b', formId: 'f', title: 'Impact', mode: 'ANYONE' }] });
    expect(describeStage(s)).toEqual({ tone: 'todo', title: '1 form to complete before this can move on' });
  });
});

describe('resultMessage', () => {
  const r = { ticketId: 't', flowId: 'f', enteredStages: [], exitedStages: [], isCompleted: false };
  it('does not claim the ticket moved when approvals are still missing', () => {
    expect(resultMessage({ ...r, status: 'pending_approval', approval: { remaining: { waitingOn: ['Ravi'] } } }))
      .toBe('Your approval is recorded. Still needed: Ravi');
  });
  it('says a rejection closes the ticket', () => {
    expect(resultMessage({ ...r, status: 'rejected' })).toBe('Ticket rejected and closed');
  });
});
