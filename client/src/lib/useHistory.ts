import { useCallback, useReducer } from 'react';

const LIMIT = 100;
/** Edits with the same key within this time count as one step (typing a name). */
const MERGE_MS = 1000;

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  lastKey: string | null;
  lastAt: number;
}

export type HistoryAction<T> =
  | { type: 'reset'; value: T }
  | { type: 'commit'; update: (v: T) => T; key?: string; at: number }
  | { type: 'undo' }
  | { type: 'redo' };

export const startHistory = <T>(present: T): HistoryState<T> => ({
  past: [],
  present,
  future: [],
  lastKey: null,
  lastAt: 0,
});

export const historyReducer = <T>(s: HistoryState<T>, a: HistoryAction<T>): HistoryState<T> => {
  switch (a.type) {
    case 'reset':
      return startHistory(a.value);
    case 'commit': {
      const next = a.update(s.present);
      if (next === s.present) return s;
      const merge = !!a.key && a.key === s.lastKey && a.at - s.lastAt < MERGE_MS;
      return {
        past: merge ? s.past : [...s.past, s.present].slice(-LIMIT),
        present: next,
        future: [],
        lastKey: a.key ?? null,
        lastAt: a.at,
      };
    }
    case 'undo': {
      const prev = s.past[s.past.length - 1];
      if (!prev) return s;
      return { past: s.past.slice(0, -1), present: prev, future: [s.present, ...s.future], lastKey: null, lastAt: 0 };
    }
    case 'redo': {
      const [next, ...future] = s.future;
      if (!next) return s;
      return { past: [...s.past, s.present], present: next, future, lastKey: null, lastAt: 0 };
    }
  }
};

/** Undo and redo for a value that is only ever replaced, never changed in place. */
export function useHistory<T>(initial: T) {
  const [state, dispatch] = useReducer(historyReducer<T>, initial, startHistory);
  const commit = useCallback(
    (update: (v: T) => T, key?: string) => dispatch({ type: 'commit', update, key, at: Date.now() }),
    [],
  );
  const reset = useCallback((value: T) => dispatch({ type: 'reset', value }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  return {
    present: state.present,
    commit,
    reset,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
