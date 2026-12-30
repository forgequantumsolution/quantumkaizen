/** Builder dialogs: review & publish, test run. */
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { Button, Input, Modal, Select, Textarea } from '@/components/ui';
import type { WorkflowDraftReview } from '@/lib/api/workflow';
import { formatDateTime } from '@/lib/utils';
import type { StageNodeData } from './builder.types';
import { useNames } from './inspector/pickers';
import { useVariables } from './inspector/PathEditor';
import { actionRefs, policyAt } from './lib/actions';
import type { CheckIssue } from './lib/checks';
import { variableWord } from './lib/conditions';
import type { WorkflowChange } from './lib/diff';
import type { Graph } from './lib/graphOps';
import * as S from './lib/simulate';
import { summarisePolicy } from './lib/wording';

const MARK = { added: 'Added', removed: 'Removed', changed: 'Changed' } as const;
const MARK_CLASS = {
  added: 'bg-green-50 text-green-800',
  removed: 'bg-red-50 text-red-800',
  changed: 'bg-gray-100 text-gray-800',
} as const;

export function ChangeList({ changes }: { changes: WorkflowChange[] }) {
  return (
    <ul className="divide-y divide-gray-100">
      {changes.map((c, i) => (
        <li key={`${c.kind}-${c.nodeId}-${i}`} className="py-2.5">
          <div className="flex items-baseline gap-2">
            <span className={`text-xs font-medium px-1.5 py-0.5 rounded shrink-0 ${MARK_CLASS[c.kind]}`}>{MARK[c.kind]}</span>
            <span className="text-sm font-medium text-gray-900">{c.title}</span>
          </div>
          {c.details.length > 0 && (
            <ul className="mt-1 ml-1 list-disc pl-5 text-sm text-gray-700 space-y-0.5">
              {c.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

export const REASON_MIN = 5;

export function ReviewPublishDialog({
  isOpen,
  onClose,
  firstVersion,
  liveVersion,
  changes,
  warnings,
  review,
  reviewRequired,
  isRequester,
  busy,
  onPublish,
  onRequestReview,
}: {
  isOpen: boolean;
  onClose: () => void;
  /** Nothing has been published yet, so no reason is needed. */
  firstVersion: boolean;
  liveVersion: number | null;
  changes: WorkflowChange[];
  warnings: CheckIssue[];
  review: WorkflowDraftReview | null;
  reviewRequired: boolean;
  isRequester: boolean;
  busy: boolean;
  onPublish: (reason: string) => void;
  onRequestReview: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (isOpen) setReason(review?.reason ?? '');
  }, [isOpen, review]);

  // Asking for a review always needs a reason; publishing only after version 1.
  const askingReview = reviewRequired && !review;
  const waiting = reviewRequired && !!review && isRequester;
  const needsReason = askingReview || !firstVersion;
  const short = needsReason && reason.trim().length < REASON_MIN;
  const nothing = !firstVersion && changes.length === 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={busy ? () => undefined : onClose}
      size="lg"
      title={askingReview ? 'Review and send for approval' : 'Review and publish'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {waiting ? 'Close' : 'Keep editing'}
          </Button>
          {!waiting && (
            <Button
              onClick={() => (askingReview ? onRequestReview : onPublish)(reason.trim())}
              isLoading={busy}
              disabled={busy || short || nothing}
            >
              {askingReview ? 'Send for approval' : 'Publish'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        {review && (
          <p className="text-sm text-gray-800 rounded-lg bg-gold-50 border border-gold-200 px-3 py-2">
            {isRequester
              ? `You sent this for approval on ${formatDateTime(review.requestedAt)}. Someone else must publish it. Editing the workflow cancels the request.`
              : `${review.requestedByName} sent this for approval on ${formatDateTime(review.requestedAt)}. Check the changes, then publish.`}
          </p>
        )}
        <section>
          <h4 className="text-sm font-semibold text-gray-900">
            {firstVersion
              ? 'This will be the first version'
              : `What changes from ${liveVersion ? `version ${liveVersion}` : 'the live version'}`}
          </h4>
          {nothing ? (
            <p className="text-sm text-gray-600 mt-1">Nothing has changed, so there is nothing to publish.</p>
          ) : (
            <ChangeList changes={changes} />
          )}
        </section>
        {warnings.length > 0 && (
          <section>
            <h4 className="text-sm font-semibold text-gray-900">Worth checking</h4>
            <ul className="mt-1 list-disc pl-5 text-sm text-amber-800 space-y-0.5">
              {warnings.map((w) => (
                <li key={w.id}>{w.message}</li>
              ))}
            </ul>
          </section>
        )}
        {!nothing && needsReason && !waiting && (
          <Textarea
            label="Why is it changing?"
            aria-label="Why is it changing?"
            required
            value={reason}
            readOnly={!!review}
            maxLength={1000}
            autoSize={{ minRows: 2, maxRows: 6 }}
            placeholder="Kept in the version history"
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        {!nothing && (
          <p className="text-sm text-gray-600">
            New tickets will use this version. Open tickets stay on the version they started with.
          </p>
        )}
      </div>
    </Modal>
  );
}

const STATUS_TEXT: Record<S.SimState['status'], string> = {
  open: '',
  on_hold: 'The ticket is on hold.',
  completed: 'The ticket reached the end of the workflow.',
  rejected: 'The ticket was closed as rejected.',
  stuck: 'The ticket is stuck. Fix the workflow and try again.',
};

export function TestRunDialog({
  isOpen,
  onClose,
  graph,
  siteId,
}: {
  isOpen: boolean;
  onClose: () => void;
  graph: Graph;
  siteId: string | null;
}) {
  const names = useNames(siteId);
  const [state, setState] = useState<S.SimState>(() => S.startSimulation(graph));
  const [values, setValues] = useState<Record<string, string>>({});
  const restart = () => {
    setState(S.startSimulation(graph));
    setValues({});
  };
  // Start again on opening; the draft behind an open dialog cannot change.
  useEffect(() => {
    if (isOpen) restart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const variables = useVariables(graph, isOpen ? (state.asking?.decisionId ?? null) : null);
  const stages = useMemo(() => graph.nodes.filter((n) => n.type === 'stage'), [graph]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title="Test run"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="outline" onClick={restart}>
            <RotateCcw size={14} />
            <span>Start again</span>
          </Button>
        </>
      }
    >
      <p className="text-sm text-gray-600 mb-4">
        Walk a pretend ticket through your draft. No ticket is created and nobody is notified.
      </p>
      <div className="grid md:grid-cols-[1fr_220px] gap-5">
        <div className="space-y-3" aria-live="polite">
          {state.asking && (
            <form
              className="rounded-lg border border-gold-300 bg-gold-50 p-3 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                setState(S.answer(graph, state, values));
              }}
            >
              <p className="text-sm font-medium text-gray-900">
                {graph.nodes.find((n) => n.id === state.asking!.decisionId)?.data.label}: what does this ticket say?
              </p>
              {state.asking.variables.map((v) => {
                const known = variables.find((x) => x.value === v);
                const label = known?.label ?? variableWord(v);
                const set = (value: string) => setValues((s) => ({ ...s, [v]: value }));
                return (
                  <div key={v}>
                    <span className="text-xs font-medium text-gray-700 block mb-1">{label}</span>
                    {known?.choices?.length ? (
                      <Select
                        aria-label={label}
                        value={values[v] ?? ''}
                        onChange={(e) => set(e.target.value)}
                        options={[{ value: '', label: 'Not filled in' }, ...known.choices.map((c) => ({ value: c, label: c }))]}
                      />
                    ) : (
                      <Input aria-label={label} value={values[v] ?? ''} onChange={(e) => set(e.target.value)} />
                    )}
                  </div>
                );
              })}
              <Button htmlType="submit" size="sm">
                Continue
              </Button>
            </form>
          )}

          {STATUS_TEXT[state.status] && (
            <p className="text-sm font-medium text-gray-900 rounded-lg bg-gray-100 px-3 py-2">{STATUS_TEXT[state.status]}</p>
          )}

          {state.at.map((t) => {
            const node = stages.find((n) => n.id === t.stageId);
            if (!node) return null;
            const d = node.data as StageNodeData;
            const refs = actionRefs(d).filter((r) =>
              state.status === 'on_hold' ? r.action.behavior === 'UNHOLD' : r.action.behavior !== 'UNHOLD',
            );
            const required = (d.formBindings ?? []).filter((f) => f.isRequired);
            return (
              <div key={t.stageId} className="rounded-lg border border-gray-200 p-3">
                <div className="text-sm font-semibold text-gray-900">Now at: {d.label}</div>
                {d.additional_data?.description && (
                  <p className="text-sm text-gray-600 mt-0.5">{d.additional_data.description}</p>
                )}
                {required.length > 0 && (
                  <p className="text-xs text-gray-600 mt-1">
                    To fill first: {required.map((f) => f.formTitle ?? 'form').join(', ')}
                  </p>
                )}
                <div className="mt-2 space-y-1.5">
                  {refs.map((r) => {
                    const p = policyAt(d, r.kind, r.index);
                    return (
                      <div key={r.action.stage_status_id}>
                        <Button
                          size="sm"
                          variant={r.kind === 'primary' ? 'primary' : 'outline'}
                          disabled={!!state.asking || !r.action.behavior}
                          onClick={() => setState(S.act(graph, state, t.stageId, r.action.behavior!))}
                        >
                          {r.action.stage_status_name ?? 'Action'}
                        </Button>
                        {p && <span className="block text-xs text-gray-600 mt-0.5">Needs approval. {summarisePolicy(p, names)}</span>}
                      </div>
                    );
                  })}
                  {refs.length === 0 && (
                    <p className="text-sm text-red-700">
                      {state.status === 'on_hold' ? 'No action here resumes the ticket.' : 'No actions here: the ticket would stop.'}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div>
          <h4 className="text-xs font-semibold text-gray-700 mb-1.5">What happened</h4>
          <ol className="text-xs text-gray-700 space-y-1">
            {state.log.map((l, i) => (
              <li key={i} className="flex gap-1.5">
                <ArrowRight size={12} className="mt-0.5 shrink-0 text-gray-400" />
                {l}
              </li>
            ))}
          </ol>
          {state.status === 'completed' && stages.some((s) => !state.visited.includes(s.id)) && (
            <p className="text-xs text-gray-600 mt-3">
              Not visited: {stages.filter((s) => !state.visited.includes(s.id)).map((s) => s.data.label).join(', ')}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
