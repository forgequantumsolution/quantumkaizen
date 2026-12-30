/** Plain words for the values the builder stores. No raw enum reaches users. */
import type { StageActionBehavior, WorkflowLifecycleStatus } from '@/lib/api/workflow';
import type { ApprovalSequenceStep, EmbeddedApprovalPolicy, NodeKind } from '../builder.types';

export const KIND_LABEL: Record<NodeKind, string> = {
  stage: 'Stage',
  fork: 'Parallel work',
  join: 'Wait for all',
  decision: 'Choose a path',
};

export const KIND_HELP: Record<NodeKind, string> = {
  stage: 'A step where someone does or checks something',
  fork: 'Two or more stages run at the same time',
  join: 'Continues once the parallel stages are finished',
  decision: 'Sends the ticket down one path, based on a rule',
};

export const BEHAVIOR_HELP: Record<StageActionBehavior, string> = {
  FORWARD: 'Moves the ticket to the next stage',
  REJECT: 'Closes the ticket as rejected',
  RETURN: 'Sends the ticket back to the previous stage',
  HOLD: 'Pauses the ticket',
  UNHOLD: 'Resumes a paused ticket',
  REASSIGN: 'Gives the ticket to someone else',
};

export const STATUS_WORD: Record<WorkflowLifecycleStatus, string> = {
  ACTIVE: 'On',
  INACTIVE: 'Off',
  DRAFT: 'Draft',
  DRAFT_UPDATE: 'Draft',
};

/** The four choices offered to users. SINGLE and ANY behave the same. */
export type ApprovalChoice = 'ANY' | 'ALL_REQUIRED' | 'QUORUM' | 'SEQUENTIAL';

export const APPROVAL_CHOICES: { value: ApprovalChoice; label: string; help: string }[] = [
  { value: 'ANY', label: 'Any one person', help: 'The first person to decide settles it.' },
  {
    value: 'ALL_REQUIRED',
    label: 'Everyone listed',
    help: 'Every named person, plus at least one person from each role.',
  },
  { value: 'QUORUM', label: 'At least N people', help: 'You choose how many approvals are enough.' },
  {
    value: 'SEQUENTIAL',
    label: 'One after another',
    help: 'Each approver is asked only after the one before has approved.',
  },
];

export const toChoice = (mode: EmbeddedApprovalPolicy['mode']): ApprovalChoice =>
  mode === 'SINGLE' ? 'ANY' : mode;

export const approvalModeLabel = (mode: EmbeddedApprovalPolicy['mode'], count = 1): string => {
  const c = toChoice(mode);
  if (c === 'QUORUM') return `At least ${count} ${count === 1 ? 'person' : 'people'}`;
  return APPROVAL_CHOICES.find((x) => x.value === c)!.label;
};

export const sequenceOf = (p: Pick<EmbeddedApprovalPolicy, 'approvalSequence'>): ApprovalSequenceStep[] =>
  Array.isArray(p.approvalSequence)
    ? [...(p.approvalSequence as ApprovalSequenceStep[])].sort((a, b) => a.order - b.order)
    : [];

export interface NameLookup {
  role: (id: string) => string | undefined;
  user: (id: string) => string | undefined;
}

export const NO_NAMES: NameLookup = { role: () => undefined, user: () => undefined };

const joinNames = (names: string[], word: string): string => {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`;
};

/** One readable line, e.g. "Everyone listed: QA Manager and Asha R.". */
export const summarisePolicy = (p: EmbeddedApprovalPolicy, names: NameLookup): string => {
  const off = p.isActive ? '' : ' (switched off)';
  if (p.mode === 'SEQUENTIAL') {
    const steps = sequenceOf(p).map(
      (s) =>
        s.label ??
        (s.roleId ? names.role(s.roleId) : s.userId ? names.user(s.userId) : undefined) ??
        'Unknown',
    );
    return steps.length
      ? `One after another: ${steps.join(', then ')}${off}`
      : `One after another: nobody chosen yet${off}`;
  }
  const who = [
    ...p.approverRoleIds.map((id) => names.role(id) ?? 'a role'),
    ...p.approverUserIds.map((id) => names.user(id) ?? 'a person'),
  ];
  const mode = approvalModeLabel(p.mode, p.requiredCount);
  if (who.length === 0) return `${mode}: nobody chosen yet${off}`;
  return `${mode}: ${joinNames(who, p.mode === 'ALL_REQUIRED' ? 'and' : 'or')}${off}`;
};

export const formatHours = (hours: number): string => {
  const h = Math.round(hours * 10) / 10;
  if (h >= 48 && h % 24 === 0) return `${h / 24} days`;
  return `${h} ${h === 1 ? 'hour' : 'hours'}`;
};
