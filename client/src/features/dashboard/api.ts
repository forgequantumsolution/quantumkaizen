import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** One workflow module (CAPA, change control, deviation, …) on the main dashboard. */
export interface RecordsModule {
  type_id: string; name: string; total: number; open: number; overdue: number; on_hold: number; escalated: number; no_due_date: number;
  opened_in_period: number; closed_in_period: number; rejected_in_period: number; closed_with_due: number; closed_on_time: number;
  avg_days_to_close: number | null; on_time_pct: number | null;
}

/** Quality records across the workflow modules the signed-in user may read. */
export interface QualityRecords {
  generated_at: string;
  period_days: number | null;
  year: number | null;
  /** False when the user may read no workflow module at all. */
  readable: boolean;
  modules: RecordsModule[];
  totals: (Omit<RecordsModule, 'type_id' | 'name'>) | null;
  monthly: { month: string; opened: number; closed: number }[];
  ageing: { bucket: string; count: number }[];
  overdue_total?: number;
  overdue: { id: string; record: string; title: string; module: string; type_id: string; stage: string | null; owner: string | null; due_date: string; days_late: number; on_hold: boolean }[];
}

export interface RecordsFilter { days: number; /** A calendar year; replaces `days`. */ year?: number; siteId?: string | null }

export const useQualityRecords = (f: RecordsFilter) =>
  useQuery<QualityRecords>({
    queryKey: ['dashboard', 'records', f.year ?? f.days, f.siteId ?? null],
    queryFn: () => api.get('/dashboard/records', { params: { ...(f.year ? { year: f.year } : { days: f.days }), siteId: f.siteId ?? undefined } }).then((r) => r.data),
    refetchInterval: 5 * 60_000,
    placeholderData: (prev) => prev, // keep the board steady while a filter change loads
  });
