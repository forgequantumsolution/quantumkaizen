import {
  startHistory,
  useHistory,
  historyReducer as reduce,
  type HistoryAction,
  type HistoryState,
} from '@/lib/useHistory';
import type { Graph } from './lib/graphOps';

export const initialHistory: HistoryState<Graph> = startHistory({ nodes: [], edges: [] });
export const historyReducer = (s: HistoryState<Graph>, a: HistoryAction<Graph>) => reduce(s, a);

export function useBuilderHistory() {
  const { present, ...rest } = useHistory<Graph>(initialHistory.present);
  return { graph: present, ...rest };
}
