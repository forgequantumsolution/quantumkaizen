import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Undo2, X } from 'lucide-react';
import { Card } from '@/components/ui';
import { useTicketSteps, type TicketStep, type TrackingRow } from '@/lib/api/ticket';
import { formatDate } from '@/lib/utils';
import type { SelectedStageInfo } from './TicketFlowCanvas';
import { stepStates, type StepState } from './stepStates';

const EMPTY_TRACK: TrackingRow[] = [];

type StageStatus = StepState | 'current';

interface StageTab extends SelectedStageInfo {
  order: number;
  status: StageStatus;
  by: string | null;
  at: string | null;
}

interface Props {
  ticketId: string;
  /** Stage canonical IDs the ticket is currently parked on. */
  currentStageIds?: string[];
  /** Stage persisted IDs (UUIDs) — used as a fallback match. */
  currentPersistedStageIds?: string[];
  /** When true, every stage renders in its "completed" colour. */
  isCompleted?: boolean;
  /**
   * Terminal rejection. A rejected flow is also `isCompleted`, so this must be
   * checked first — otherwise every stage in the graph, including ones the
   * ticket never reached, renders green.
   */
  isRejected?: boolean;
  /** The ticket's own history: which steps it was really on, when, and who moved it on. */
  track?: TrackingRow[];
  /** Canonical id of the tab currently selected by the parent. */
  selectedCanonicalId?: string | null;
  /** Fired when the user clicks a stage tab. */
  onStageSelect?: (info: SelectedStageInfo) => void;
}

export default function StageTabs({
  ticketId,
  currentStageIds = [],
  currentPersistedStageIds = [],
  isCompleted = false,
  isRejected = false,
  track = EMPTY_TRACK,
  selectedCanonicalId = null,
  onStageSelect,
}: Props) {
  const { data, isLoading, error } = useTicketSteps(ticketId);

  const currentIdSet = useMemo(() => new Set(currentStageIds), [currentStageIds]);
  const currentPersistedSet = useMemo(
    () => new Set(currentPersistedStageIds),
    [currentPersistedStageIds],
  );
  const states = useMemo(() => stepStates(track, isRejected), [track, isRejected]);

  const stages = useMemo<StageTab[]>(() => {
    const isCurrentOf = (n: TicketStep) => currentIdSet.has(n.canonicalId) || currentPersistedSet.has(n.id);
    return (data?.items ?? []).map((n, idx) => {
      const current = isCurrentOf(n);
      const state = states.get(n.id);
      return {
        canonicalId: n.canonicalId,
        persistedId: n.id,
        name: n.name,
        isCurrent: !isCompleted && !isRejected && current,
        isInitial: n.isInitial,
        order: idx,
        status: !isCompleted && current ? 'current' : state?.state ?? (isCompleted ? 'skipped' : 'upcoming'),
        by: state?.by ?? null,
        at: state?.at ?? null,
      };
    });
  }, [
    data,
    currentIdSet,
    currentPersistedSet,
    isCompleted,
    isRejected,
    states,
  ]);

  // Default selection follows the current (or last) stage until the user picks.
  const [internalSelected, setInternalSelected] = useState<string | null>(null);
  useEffect(() => {
    // On a rejected flow there is no current stage — land on the one it stopped
    // at rather than the last stage in the graph, which was never reached.
    const fallback =
      stages.find((s) => s.status === 'current')?.canonicalId ??
      stages.find((s) => s.status === 'rejected')?.canonicalId ??
      stages[stages.length - 1]?.canonicalId ??
      null;
    setInternalSelected(fallback);
  }, [stages]);

  const activeId = selectedCanonicalId ?? internalSelected;

  if (isLoading) {
    return (
      <Card noPadding>
        <div className="flex items-center justify-center gap-2 py-6 text-gray-400">
          <Loader2 size={16} className="animate-spin" />
          <span className="text-xs">Loading stages…</span>
        </div>
      </Card>
    );
  }

  // The next-step card still says where the ticket stands.
  if (error || stages.length === 0) return null;

  const handleSelect = (s: StageTab) => {
    setInternalSelected(s.canonicalId);
    onStageSelect?.({
      canonicalId: s.canonicalId,
      persistedId: s.persistedId,
      name: s.name,
      isCurrent: s.isCurrent,
      isInitial: s.isInitial,
    });
  };

  return (
    <Card className="!p-3">
      <ol aria-label="Steps" className="flex gap-1 overflow-x-auto pb-1">
        {stages.map((s, i) => (
          <StageStep key={s.canonicalId} stage={s} number={i + 1} isActive={activeId === s.canonicalId} onSelect={() => handleSelect(s)} />
        ))}
      </ol>
    </Card>
  );
}

const LOOK: Record<StageStatus, { label: string; dot: string; name: string; Icon?: React.ElementType }> = {
  done: { label: 'Done', dot: 'bg-emerald-600 text-white', name: 'text-gray-900', Icon: Check },
  current: { label: 'Now', dot: 'bg-[#8A6C18] text-white', name: 'text-gray-900 font-semibold' },
  returned: { label: 'To be done again', dot: 'bg-amber-100 text-amber-800', name: 'text-gray-700', Icon: Undo2 },
  rejected: { label: 'Rejected here', dot: 'bg-red-600 text-white', name: 'text-red-700 font-semibold', Icon: X },
  skipped: { label: 'Not needed', dot: 'bg-gray-100 text-gray-500', name: 'text-gray-500' },
  upcoming: { label: 'Not started', dot: 'bg-gray-100 text-gray-600', name: 'text-gray-600' },
};

function StageStep({ stage, number, isActive, onSelect }: { stage: StageTab; number: number; isActive: boolean; onSelect: () => void }) {
  const look = LOOK[stage.status];
  const note = (stage.status === 'done' || stage.status === 'rejected') && stage.at
    ? `${stage.by ? `${stage.by}, ` : ''}${formatDate(stage.at)}`
    : look.label;
  return (
    <li className="min-w-[132px] flex-1" aria-current={stage.status === 'current' ? 'step' : undefined}>
      <button
        type="button" onClick={onSelect} aria-pressed={isActive} title={`${stage.name}: ${look.label}`}
        className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-gray-50 ${isActive ? 'bg-gray-100' : ''}`}
      >
        <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${look.dot}`}>
          {look.Icon ? <look.Icon size={12} strokeWidth={3} /> : number}
        </span>
        <span className="min-w-0">
          <span className={`block truncate text-sm ${look.name}`}>{stage.name}</span>
          <span className="block truncate text-xs text-gray-500">{note}</span>
        </span>
      </button>
    </li>
  );
}
