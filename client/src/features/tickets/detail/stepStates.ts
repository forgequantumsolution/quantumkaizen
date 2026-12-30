import type { TrackingRow } from '@/lib/api/ticket';

/** How a step the ticket is not on now stands. */
export type StepState = 'done' | 'returned' | 'rejected' | 'skipped' | 'upcoming';

export interface StepRecord { state: StepState; by: string | null; at: string | null }

const ms = (iso: string | null) => (iso ? Date.parse(iso) : NaN);

/**
 * Where each step stands, read from the ticket's own history rather than from
 * its position in the diagram: a branch never taken is not "done", and work
 * undone by a send-back has to be done again. Steps never entered are absent.
 */
export const stepStates = (rows: TrackingRow[], isRejected: boolean): Map<string, StepRecord> => {
  const out = new Map<string, StepRecord>();
  const sorted = rows.filter((r) => r.stageId).sort((a, b) => ms(a.enteredAt) - ms(b.enteredAt));

  // Sending back from C to A undoes every step entered since A was last entered,
  // C included. The row left behind (C's) carries `returnedFromStage`; the step
  // entered next is where the ticket went back to.
  const undone = new Set<string>();
  sorted.forEach((r, i) => {
    undone.delete(r.stageId!);
    const left = sorted.slice(0, i).some((x) => x.returnedFromStage && x.exitedAt && ms(x.exitedAt) <= ms(r.enteredAt)
      && !sorted.some((o, k) => k < i && o !== x && ms(o.enteredAt) >= ms(x.exitedAt)));
    if (!left) return;
    const before = sorted.slice(0, i);
    const from = before.map((x) => x.stageId).lastIndexOf(r.stageId);
    if (from < 0) return;
    for (const x of before.slice(from + 1)) if (x.stageId !== r.stageId) undone.add(x.stageId!);
  });

  for (const r of sorted) {
    // A rejected ticket stopped on the steps that nothing was entered after.
    const stopped = isRejected && !!r.exitedAt && !sorted.some((o) => o !== r && ms(o.enteredAt) >= ms(r.exitedAt));
    out.set(r.stageId!, {
      state: stopped ? 'rejected' : undone.has(r.stageId!) ? 'returned' : 'done',
      by: r.performedBy?.name ?? null,
      at: r.exitedAt,
    });
  }
  return out;
};
