/**
 * "What happens next": the one place on a ticket that says whose turn it is,
 * what is missing, and offers the steps the signed-in person can take.
 *
 * Everything shown comes from GET /tickets/:id/allowed-actions, which applies
 * the engine's own rules, so a step offered here is one the server will accept.
 * Also used on the CAPA page.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Dropdown } from 'antd';
import {
  ArrowRight, Check, CheckCircle2, ClipboardList, Clock, GitBranch, Hourglass, MoreHorizontal, Pause, PenLine, Play, Undo2, UserCog, XCircle,
} from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { apiError } from '@/components/record/recordApi';
import {
  useAllowedActions, useResumeTicket, useStageChildTriggers,
  type AllowedAction, type StageActionsView, type StageChildTrigger,
} from '@/lib/api/ticket';
import type { StageActionBehavior } from '@/lib/api/workflow';
import { cn, formatDate } from '@/lib/utils';
import StepDialog, { type Step, type StepChoice } from './StepDialog';
import RaiseChildModal from './RaiseChildModal';

interface Props {
  ticketId: string;
  isOnHold: boolean;
  isCompleted: boolean;
  canTransition: boolean;
  holdReason?: string | null;
  /** Canonical id of the step being looked at; child tickets are offered only on their own step. */
  selectedStageCanonicalId?: string | null;
  /** Takes the reader to the forms of the current step. */
  onOpenForms?: () => void;
}

const ICON: Record<StageActionBehavior, React.ElementType> = {
  FORWARD: ArrowRight, REJECT: XCircle, HOLD: Pause, UNHOLD: Play, RETURN: Undo2, REASSIGN: UserCog,
};

const list = (names: string[]) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

type Tone = 'act' | 'todo' | 'wait' | 'hold';
const TONE: Record<Tone, { bar: string; icon: string; Icon: React.ElementType }> = {
  act: { bar: 'border-l-[#C9A84C]', icon: 'bg-[#C9A84C]/15 text-[#8A6C18]', Icon: PenLine },
  todo: { bar: 'border-l-blue-500', icon: 'bg-blue-50 text-blue-700', Icon: ClipboardList },
  wait: { bar: 'border-l-gray-300', icon: 'bg-gray-100 text-gray-600', Icon: Hourglass },
  hold: { bar: 'border-l-amber-500', icon: 'bg-amber-50 text-amber-700', Icon: Pause },
};

/** One sentence for where the step stands. Exported for its tests. */
export const describeStage = (stage: StageActionsView): { tone: Tone; title: string } => {
  const forward = stage.actions.filter((a) => a.behavior === 'FORWARD');
  const mine = forward.filter((a) => a.canPerform);
  const approve = mine.find((a) => a.requiresApproval);
  const blocked = stage.unmetForms.length > 0 || stage.blockingChildren.length > 0;
  if (stage.unmetForms.length > 0) {
    return { tone: 'todo', title: `${plural(stage.unmetForms.length, 'form')} to complete before this can move on` };
  }
  if (stage.blockingChildren.length > 0) {
    return { tone: 'wait', title: `Waiting for ${plural(stage.blockingChildren.length, 'child ticket')} to close` };
  }
  if (approve && !blocked) return { tone: 'act', title: 'Your approval is needed' };
  if (mine.length > 0) return { tone: 'act', title: 'Ready for the next step' };
  const waiting = [...new Set(stage.approvals.flatMap((a) => a.waitingOn.map((w) => w.name)))];
  if (waiting.length > 0) return { tone: 'wait', title: `Waiting for approval from ${list(waiting)}` };
  if (stage.actions.length === 0) return { tone: 'wait', title: 'No next step is set up for this stage' };
  return { tone: 'wait', title: 'Waiting for someone else' };
};

export default function ActionBar({
  ticketId, isOnHold, isCompleted, canTransition, holdReason, selectedStageCanonicalId = null, onOpenForms,
}: Props) {
  const { data: stages = [], isLoading, isError, refetch } = useAllowedActions(isCompleted ? undefined : ticketId);
  const { data: childTriggers } = useStageChildTriggers(ticketId, !isCompleted);
  const resume = useResumeTicket(ticketId);
  const [step, setStep] = useState<Step | null>(null);
  const [raising, setRaising] = useState<StageChildTrigger | null>(null);

  const triggersByStage = useMemo(() => {
    const map = new Map<string, StageChildTrigger[]>();
    for (const t of childTriggers?.data ?? []) map.set(t.parent_stage_id, [...(map.get(t.parent_stage_id) ?? []), t]);
    return map;
  }, [childTriggers]);

  if (isCompleted) return null;

  const onResume = () =>
    resume.mutate(undefined, {
      onSuccess: () => toast.success('Ticket resumed'),
      onError: (e) => toast.error(apiError(e, 'The ticket could not be resumed.')),
    });

  if (isOnHold) {
    return (
      <Shell tone="hold" stageName={stages.map((s) => s.stageName).join(', ')} title="On hold"
        buttons={canTransition && (
          <Button variant="primary" onClick={onResume} isLoading={resume.isPending} icon={<Play size={14} />}>Resume</Button>
        )}
      >
        <p>{holdReason ? `Reason: ${holdReason}` : 'Nothing can be done on this ticket until it is resumed.'}</p>
      </Shell>
    );
  }
  if (isLoading) return <Card className="!p-4"><p role="status" className="text-sm text-gray-500">Checking what happens next…</p></Card>;
  if (isError) {
    return (
      <Card className="!p-4">
        <p className="text-sm text-red-700">
          The next step could not be loaded.{' '}
          <button type="button" className="font-medium underline" onClick={() => refetch()}>Try again</button>
        </p>
      </Card>
    );
  }
  if (stages.length === 0) return null;

  return (
    <>
      <div className="space-y-3">
        {stages.map((stage) => (
          <StageCard
            key={stage.stageId}
            stage={stage}
            onStep={(s) => setStep({ ...s, stage })}
            onOpenForms={onOpenForms}
            triggers={!selectedStageCanonicalId || selectedStageCanonicalId === stage.stageCanonicalId ? triggersByStage.get(stage.stageId) ?? [] : []}
            onRaise={setRaising}
          />
        ))}
      </div>
      {step && <StepDialog ticketId={ticketId} step={step} onClose={() => setStep(null)} />}
      {raising && <RaiseChildModal ticketId={ticketId} trigger={raising} onClose={() => setRaising(null)} />}
    </>
  );
}

function StageCard({ stage, onStep, onOpenForms, triggers, onRaise }: {
  stage: StageActionsView;
  onStep: (s: StepChoice) => void;
  onOpenForms?: () => void;
  triggers: StageChildTrigger[];
  onRaise: (t: StageChildTrigger) => void;
}) {
  const { tone, title } = describeStage(stage);
  // Resuming is its own control, shown while the ticket is on hold.
  const actions = stage.actions.filter((a) => a.behavior !== 'UNHOLD');
  const mine = actions.filter((a) => a.canPerform);
  const forward = mine.filter((a) => a.behavior === 'FORWARD').sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  const reject = mine.find((a) => a.behavior === 'REJECT');
  const approving = forward.find((a) => a.requiresApproval);
  const returnAction = mine.find((a) => a.behavior === 'RETURN');
  const canReturn = stage.returnTargets.length > 0;
  const extra = mine.filter((a) => !['FORWARD', 'REJECT', 'RETURN'].includes(a.behavior));
  const notMine = actions.filter((a) => !a.canPerform);
  const onlyOwn = forward.length + (reject ? 1 : 0) === 0;

  const menu = [
    ...extra.map((a) => {
      const Icon = ICON[a.behavior];
      return { key: a.id, label: a.name, icon: <Icon size={14} />, onClick: () => onStep({ kind: 'action', action: a }) };
    }),
    ...triggers.map((t) => ({
      key: t.id, label: t.already_raised ? `${t.child_workflow_name} already raised` : `Raise ${t.child_workflow_name}`,
      icon: <GitBranch size={14} />, disabled: t.already_raised, onClick: () => onRaise(t),
    })),
  ];

  const buttons = (
    <>
      {menu.length > 0 && (
        <Dropdown trigger={['click']} menu={{ items: menu }}>
          <Button variant="outline" aria-label="More steps" icon={<MoreHorizontal size={15} />}>More</Button>
        </Dropdown>
      )}
      {canReturn && (returnAction || stage.canSendBack) && (
        <Button variant="outline" icon={<Undo2 size={14} />}
          onClick={() => onStep(returnAction ? { kind: 'action', action: returnAction } : { kind: 'send-back' })}>
          {returnAction?.name ?? 'Send back'}
        </Button>
      )}
      {reject ? (
        <Button variant="reject" icon={<XCircle size={14} />} onClick={() => onStep({ kind: 'action', action: reject })}>{reject.name}</Button>
      ) : approving && (
        <Button variant="reject" icon={<XCircle size={14} />} onClick={() => onStep({ kind: 'reject', action: approving })}>Reject</Button>
      )}
      {forward.map((a, i) => (
        <Button key={a.id} variant={i === 0 ? 'primary' : 'outline'} disabled={!!a.blockedReason} title={a.blockedReason ?? undefined}
          icon={a.requiresApproval ? <Check size={14} /> : <ArrowRight size={14} />} onClick={() => onStep({ kind: 'action', action: a })}>
          {a.name}
        </Button>
      ))}
    </>
  );

  return (
    <Shell tone={tone} stageName={stage.stageName} title={title} buttons={buttons}>
      {stage.unmetForms.length > 0 && (
        <ul className="space-y-1">
          {stage.unmetForms.map((f) => (
            <li key={f.bindingId} className="flex flex-wrap items-center gap-x-2">
              <ClipboardList size={14} className="shrink-0 text-blue-600" />
              <span className="font-medium text-gray-800">{f.title}</span>
              {!!f.expectedCount && f.expectedCount > 1 && <span className="text-gray-500">{f.submittedCount ?? 0} of {f.expectedCount} people done</span>}
              {onOpenForms && <button type="button" onClick={onOpenForms} className="font-medium text-blue-700 hover:underline">Open form</button>}
            </li>
          ))}
        </ul>
      )}
      {stage.blockingChildren.length > 0 && (
        <ul className="space-y-1">
          {stage.blockingChildren.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <GitBranch size={14} className="shrink-0 text-gray-400" />
              <Link to={`/tickets/${c.id}`} className="font-medium text-blue-700 hover:underline">{c.uniqueId}</Link>
              <span className="truncate">{c.title}</span>
            </li>
          ))}
        </ul>
      )}
      {stage.approvals.map((a) => (
        <div key={a.actionId} className="space-y-1">
          {(a.requiredCount > 1 || a.approvedBy.length > 0) && (
            <p className="font-medium text-gray-800">{a.actionName}: {a.approvedCount} of {a.requiredCount} approved</p>
          )}
          {a.approvedBy.map((p) => (
            <p key={`${p.name}${p.at}`} className="flex items-center gap-1.5">
              <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />{p.name} approved on {formatDate(p.at)}
            </p>
          ))}
          {a.waitingOn.length > 0 && (a.approvedBy.length > 0 || approving) && (
            <p className="flex items-center gap-1.5"><Hourglass size={13} className="shrink-0 text-gray-400" />Still needed: {list(a.waitingOn.map((w) => w.name))}</p>
          )}
          {a.deadlineAt && (
            <p className={cn('flex items-center gap-1.5', Date.parse(a.deadlineAt) < Date.now() && 'font-medium text-red-700')}>
              <Clock size={13} className="shrink-0" />Approve by {formatDate(a.deadlineAt)}
            </p>
          )}
        </div>
      ))}
      {tone === 'act' && forward[0] && <NextHint action={forward[0]} />}
      {onlyOwn && notMine.length > 0 && stage.approvals.length === 0 && (
        <p>{[...new Set(notMine.map((a) => a.canPerformReason).filter(Boolean))].slice(0, 2).join('. ')}</p>
      )}
      {actions.some((a) => a.alreadyDecided) && <p>Your approval is recorded.</p>}
    </Shell>
  );
}

function NextHint({ action }: { action: AllowedAction }) {
  const next = (action.nextStages ?? []).map((s) => s.name);
  if (action.requiresApproval) {
    return <p>When every approval is in, this {next.length > 0 ? <>moves to <span className="font-medium text-gray-800">{list(next)}</span></> : 'ticket is completed'}.</p>;
  }
  if (next.length > 0) return <p>{action.name} moves this to <span className="font-medium text-gray-800">{list(next)}</span>.</p>;
  return action.endsTicket ? <p>{action.name} completes this ticket.</p> : null;
}

function Shell({ tone, stageName, title, buttons, children }: {
  tone: Tone; stageName: string; title: string; buttons?: React.ReactNode; children?: React.ReactNode;
}) {
  const t = TONE[tone];
  return (
    <section aria-label="Next step" className={cn('rounded-xl border border-gray-200 border-l-4 bg-white p-4 shadow-sm', t.bar)}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', t.icon)}><t.Icon size={18} /></span>
        <div className="min-w-[220px] flex-1">
          {stageName && <p className="text-xs text-gray-500">Current step: {stageName}</p>}
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <div className="mt-1.5 space-y-1.5 text-sm text-gray-600">{children}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">{buttons}</div>
      </div>
    </section>
  );
}
