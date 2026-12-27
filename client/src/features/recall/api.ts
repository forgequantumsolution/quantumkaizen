// Product recall and mock recall: types and TanStack Query hooks. Backend: /api/recalls.
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { retryUnlessRefused, type LinkedRecord, type Move } from '@/components/record/recordApi';
import type { Tone } from '@/components/record/RecordParts';

export const STATUSES = ['INITIATED', 'NOTIFYING', 'RETRIEVING', 'EFFECTIVENESS_CHECK', 'CLOSED', 'CANCELLED'] as const;
export type RecallStatus = (typeof STATUSES)[number];
export const STATUS: Record<RecallStatus, { label: string; tone: Tone }> = {
  INITIATED: { label: 'Initiated', tone: 'info' },
  NOTIFYING: { label: 'Notifying consignees', tone: 'warn' },
  RETRIEVING: { label: 'Retrieving stock', tone: 'warn' },
  EFFECTIVENESS_CHECK: { label: 'Effectiveness check', tone: 'info' },
  CLOSED: { label: 'Closed', tone: 'good' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};
export const STAGES = STATUSES.filter((s) => s !== 'CANCELLED').map((s) => ({ key: s as string, label: STATUS[s].label }));

export const TRIGGERS = ['COMPLAINT', 'DEVIATION', 'STABILITY', 'AUTHORITY', 'OTHER'] as const;
export const TRIGGER_LABEL: Record<string, string> = { COMPLAINT: 'Market complaint', DEVIATION: 'Deviation', STABILITY: 'Stability result', AUTHORITY: 'Regulatory authority', OTHER: 'Other' };
export const CLASSES = ['I', 'II', 'III'] as const;
export const CLASS_LABEL: Record<string, string> = { I: 'Class I', II: 'Class II', III: 'Class III', NOT_SET: 'Not classified' };
export const CLASS_HINT: Record<string, string> = {
  I: 'Class I: serious harm or death is reasonably probable',
  II: 'Class II: temporary or reversible harm; serious harm is remote',
  III: 'Class III: harm is not likely',
};
export const CLASS_TONE: Record<string, Tone> = { I: 'bad', II: 'warn', III: 'neutral' };
export const DEPTHS = ['WHOLESALE', 'RETAIL', 'PATIENT'] as const;
export const DEPTH_LABEL: Record<string, string> = { WHOLESALE: 'Wholesale level', RETAIL: 'Retail level', PATIENT: 'Patient / consumer level' };
export const TYPES = ['VOLUNTARY', 'MANDATED'] as const;
export const TYPE_LABEL: Record<string, string> = { VOLUNTARY: 'Voluntary', MANDATED: 'Mandated by an authority' };
export const CONSIGNEE_TYPES = ['WHOLESALER', 'DISTRIBUTOR', 'RETAILER', 'PHARMACY', 'HOSPITAL', 'PATIENT', 'OTHER'] as const;
export const NOTIFY_CHANNELS = ['EMAIL', 'PHONE', 'LETTER', 'VISIT', 'PUBLIC_NOTICE', 'OTHER'] as const;
export const EFFECTIVENESS_LEVELS = ['A', 'B', 'C', 'D', 'E'] as const;
export const LEVEL_LABEL: Record<string, string> = {
  A: 'Level A: every consignee contacted', B: 'Level B: more than 10% and less than 100%', C: 'Level C: 10% of consignees', D: 'Level D: 2% of consignees', E: 'Level E: no effectiveness check',
};
export const EFFECTIVENESS_RESULTS = ['EFFECTIVE', 'PARTLY_EFFECTIVE', 'NOT_EFFECTIVE'] as const;
export const RESULT_TONE: Record<string, Tone> = { EFFECTIVE: 'good', PARTLY_EFFECTIVE: 'warn', NOT_EFFECTIVE: 'bad' };

export interface Recall {
  id: string; recall_no: string; site_id: string | null; site_name: string | null; is_mock: boolean; status: RecallStatus; status_name: string; title: string;
  trigger_type: string; trigger_reference: string | null; recall_class: string | null; depth: string | null; recall_type: string | null;
  product_id: string | null; product_name: string; reason: string; health_hazard_summary: string | null; markets: string | null;
  coordinator_id: string | null; coordinator_name: string | null; initiated_at: string; target_completion_at: string | null;
  trace_completed_at: string | null; decision_rationale: string | null; decided_at: string | null;
  unaccounted_justification: string | null; closure_summary: string | null; closed_at: string | null; cancel_reason: string | null; reopened_at: string | null; reopen_reason: string | null;
  created_at: string; updated_at: string;
  batch_numbers: string[]; consignees: number; consignees_not_notified: number; consignees_not_acknowledged: number;
  authorities_pending: number; authorities_overdue: number; accounted_pct: number | null; time_to_trace_hours: number | null; overdue: boolean;
}

export interface Reconciled { distributed: number; traced: number; traced_pct: number | null; returned: number; destroyed: number; accounted: number; accounted_pct: number | null; unaccounted: number; over_returned: number }
export interface BatchReconciled extends Reconciled { id: string; batch_no: string; unit: string; manufactured: number; in_stock: number; consignees: number }

export interface RecallBatch { id: string; batch_id: string | null; batch_no: string; expiry_date: string | null; qty_manufactured: number; qty_distributed: number; qty_in_stock: number; unit: string; remarks: string | null; lines: number }
export interface DistributionLine {
  id: string; recall_batch_id: string; batch_no: string | null; unit: string | null; consignee_name: string; consignee_type: string | null; country: string | null; contact: string | null;
  qty_shipped: number; shipped_at: string | null; notified_at: string | null; notify_channel: string | null; acknowledged_at: string | null; remarks: string | null;
  is_withdrawn: boolean; withdrawn_reason: string | null; returned: number; destroyed: number; outstanding: number; over_returned: number;
}
export interface RecallReturn { id: string; distribution_id: string; consignee_name: string | null; batch_no: string | null; unit: string | null; kind: 'RETURNED' | 'DESTROYED'; quantity: number; recorded_on: string; reference: string | null; remarks: string | null; is_withdrawn: boolean; withdrawn_reason: string | null }
export interface AuthorityNotification { id: string; authority: string; country: string | null; deadline_at: string | null; submitted_at: string | null; reference: string | null; method: string | null; remarks: string | null; overdue: boolean }
export interface EffectivenessCheck { id: string; level: string; checked_at: string; consignees_total: number; consignees_contacted: number; consignees_confirmed: number; result: string; method: string | null; remarks: string | null; contacted_pct: number | null }

export type Section = 'details' | 'coordination' | 'batches' | 'distribution' | 'notifications' | 'returns' | 'authorities' | 'effectiveness' | 'closure' | 'links';

export interface RecallDetail extends Recall {
  created_by_name: string | null; decided_by_name: string | null; closed_by_name: string | null; trace_completed_by_name: string | null;
  moves: Move[];
  editable: Record<Section, boolean>;
  reconciliation: { batches: BatchReconciled[]; overall: (Reconciled & { unit: string | null }) | null; mixed_units: boolean };
  batches: RecallBatch[];
  distributions: DistributionLine[];
  returns: RecallReturn[];
  authorities: AuthorityNotification[];
  effectiveness: EffectivenessCheck[];
  links: LinkedRecord[];
}

export interface RecallList { data: Recall[]; total: number; page: number; page_size: number; counts: Record<string, number> }
export interface ListFilters { status?: string; kind?: 'real' | 'mock' | 'all'; recall_class?: string; trigger_type?: string; q?: string; site_id?: string; page?: number; page_size?: number }

export interface Named { name: string; count: number }
export interface BoardRecall {
  id: string; recall_no: string; title: string; is_mock: boolean; status: RecallStatus; status_name: string; recall_class: string | null; product_name: string; coordinator_name: string | null;
  initiated_at: string; target_completion_at: string | null; late: boolean; consignees: number; consignees_not_notified: number; consignees_not_acknowledged: number;
  authorities_pending: number; authorities_overdue: number; accounted_pct: number | null; time_to_trace_hours: number | null;
}
export interface RecallOverview {
  generated_at: string; months: number;
  kpis: { open: number; class_i_open: number; started_in_period: number; closed_in_period: number; avg_days_to_close: number | null; consignees_not_notified: number; authority_notifications_overdue: number; avg_accounted_pct: number | null };
  mock: { open: number; run_in_period: number; last_started_at: string | null; last_trace_hours: number | null; avg_trace_hours: number | null };
  by_month: { month: string; recalls: number; mock_recalls: number }[];
  by_status: Named[]; by_class: Named[]; by_trigger: Named[];
  open_recalls: BoardRecall[]; mock_recalls: BoardRecall[];
}

const K = {
  all: ['recalls'] as const,
  list: (f: ListFilters) => ['recalls', 'list', f] as const,
  one: (id: string) => ['recalls', 'one', id] as const,
  overview: (months: number, site?: string) => ['recalls', 'overview', months, site ?? ''] as const,
};
const clean = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null));

export const useRecalls = (filters: ListFilters) =>
  useQuery<RecallList>({ queryKey: K.list(filters), queryFn: () => api.get('/recalls', { params: clean(filters) }).then((r) => r.data), placeholderData: keepPreviousData, retry: retryUnlessRefused });

export const useRecall = (id?: string) =>
  useQuery<RecallDetail>({ queryKey: K.one(id ?? ''), queryFn: () => api.get(`/recalls/${id}`).then((r) => r.data), enabled: !!id, retry: retryUnlessRefused });

export const useRecallOverview = (months: number, siteId?: string) =>
  useQuery<RecallOverview>({ queryKey: K.overview(months, siteId), queryFn: () => api.get('/recalls/analytics/overview', { params: clean({ months, site_id: siteId }) }).then((r) => r.data), retry: retryUnlessRefused });

export const fetchRecallExport = (filters: ListFilters) =>
  api.get('/recalls/export', { params: clean({ ...filters, page: undefined, page_size: undefined }) }).then((r) => r.data as { data: Recall[]; capped: boolean });

const useAfterChange = () => {
  const qc = useQueryClient();
  return (d?: RecallDetail) => {
    if (d?.id) qc.setQueryData(K.one(d.id), d);
    qc.invalidateQueries({ queryKey: K.all });
    qc.invalidateQueries({ queryKey: ['record'] });
    // A recall started from a complaint, or linked to one, shows on the complaint too.
    qc.invalidateQueries({ queryKey: ['complaints'] });
  };
};

export const useCreateRecall = () => {
  const after = useAfterChange();
  return useMutation({ mutationFn: (body: Record<string, unknown>) => api.post('/recalls', body).then((r) => r.data as RecallDetail), onSuccess: after });
};

/** One hook for every change to a recall: `path` is the part after the id ('' for the details). */
export const useRecallAction = (id: string) => {
  const after = useAfterChange();
  return useMutation({
    mutationFn: (v: { method: 'put' | 'post' | 'delete'; path: string; body?: unknown }) =>
      api.request({ method: v.method, url: `/recalls/${id}${v.path}`, data: v.body }).then((r) => r.data as RecallDetail),
    onSuccess: after,
  });
};

/** "3.5 h", "2 d 4 h". */
export const fmtHours = (h: number | null | undefined) => {
  if (h === null || h === undefined) return '—';
  if (h < 48) return `${h} h`;
  return `${Math.floor(h / 24)} d ${Math.round(h % 24)} h`;
};
