// Inspection management: types and TanStack Query hooks. Backend: /api/inspections.
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { retryUnlessRefused, type Move } from '@/components/record/recordApi';
import type { Tone } from '@/components/record/RecordParts';

export const STATUSES = ['PLANNED', 'IN_PROGRESS', 'CLOSED_OUT', 'RESPONSE_DUE', 'RESPONSE_SUBMITTED', 'COMMITMENTS_IN_PROGRESS', 'CLOSED', 'CANCELLED'] as const;
export type InspectionStatus = (typeof STATUSES)[number];
export const STATUS: Record<InspectionStatus, { label: string; tone: Tone }> = {
  PLANNED: { label: 'Planned', tone: 'info' },
  IN_PROGRESS: { label: 'In progress', tone: 'warn' },
  CLOSED_OUT: { label: 'Closed out on site', tone: 'info' },
  RESPONSE_DUE: { label: 'Response due', tone: 'warn' },
  RESPONSE_SUBMITTED: { label: 'Response submitted', tone: 'info' },
  COMMITMENTS_IN_PROGRESS: { label: 'Commitments in progress', tone: 'info' },
  CLOSED: { label: 'Closed', tone: 'good' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};
/** The stages shown on the stepper, in order. */
export const STAGES = STATUSES.filter((s) => s !== 'CANCELLED').map((s) => ({ key: s as string, label: STATUS[s].label }));

export const REQUEST_STATUSES = ['OPEN', 'RETRIEVING', 'UNDER_REVIEW', 'PROVIDED', 'DECLINED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS: Record<RequestStatus, { label: string; tone: Tone }> = {
  OPEN: { label: 'Open', tone: 'warn' },
  RETRIEVING: { label: 'Being retrieved', tone: 'info' },
  UNDER_REVIEW: { label: 'Under review', tone: 'info' },
  PROVIDED: { label: 'Provided', tone: 'good' },
  DECLINED: { label: 'Declined', tone: 'neutral' },
};

export const CLASSIFICATIONS = ['CRITICAL', 'MAJOR', 'MINOR', 'RECOMMENDATION'] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];
export const CLASSIFICATION: Record<Classification, { label: string; tone: Tone }> = {
  CRITICAL: { label: 'Critical', tone: 'bad' },
  MAJOR: { label: 'Major', tone: 'warn' },
  MINOR: { label: 'Minor', tone: 'neutral' },
  RECOMMENDATION: { label: 'Recommendation', tone: 'info' },
};

export const COMMITMENT_KINDS = ['CORRECTIVE', 'PREVENTIVE'] as const;
export type CommitmentState = 'COMPLETED' | 'CANCELLED' | 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK';
export const COMMITMENT_STATE: Record<CommitmentState, { label: string; tone: Tone }> = {
  COMPLETED: { label: 'Completed', tone: 'good' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  OVERDUE: { label: 'Overdue', tone: 'bad' },
  DUE_SOON: { label: 'Due soon', tone: 'warn' },
  ON_TRACK: { label: 'On track', tone: 'info' },
};

export type ReadinessStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'READY' | 'NOT_READY' | 'NOT_APPLICABLE';
export const READINESS_TONE: Record<string, Tone> = { NOT_STARTED: 'neutral', IN_PROGRESS: 'info', READY: 'good', NOT_READY: 'bad', NOT_APPLICABLE: 'neutral', EMPTY: 'neutral' };
export const READINESS_STATE_LABEL: Record<string, string> = { EMPTY: 'No items', READY: 'Ready', NOT_READY: 'Not ready', IN_PROGRESS: 'In progress', NOT_STARTED: 'Not started' };

export interface Counts { requests_open: number; observations: number; commitments_open: number; commitments_overdue: number }

export interface Inspection {
  id: string; inspection_no: string; site_id: string | null; site_name: string | null; status: InspectionStatus; status_name: string; title: string;
  authority: string; authority_label: string; authority_name: string | null; inspection_type: string; type_name: string; announced: boolean;
  scope_sites: string[]; scope_products: string[]; scope_systems: string[]; scope_notes: string | null;
  planned_start: string; planned_end: string | null; actual_start: string | null; actual_end: string | null;
  lead_inspector: string | null; inspectors: string[];
  host_id: string | null; host_name: string | null; coordinator_id: string | null; scribe_id: string | null; back_room_lead_id: string | null;
  request_target_minutes: number;
  outcome: string | null; outcome_name: string | null; outcome_notes: string | null; authority_reference: string | null;
  response_days: number | null; response_working_days: boolean | null; response_due_at: string | null; response_approved_at: string | null;
  response_submitted_at: string | null; response_reference: string | null; response_overdue: boolean;
  closed_at: string | null; closure_summary: string | null; cancel_reason: string | null; reopened_at: string | null; reopen_reason: string | null;
  created_at: string; updated_at: string;
  counts: Counts;
}

export interface InspectionRequest {
  id: string; request_no: number; asked_at: string; inspector_name: string | null; description: string; assigned_to_id: string | null; assigned_to_name: string | null;
  status: RequestStatus; status_name: string; provided_at: string | null; declined_at: string | null; provided_description: string | null;
  document_id: string | null; document_number: string | null; reviewed_by_id: string | null; reviewed_by_name: string | null; reviewed_at: string | null;
  decline_reason: string | null; notes: string | null; open: boolean; age_minutes: number; over_target: boolean;
}

export interface Commitment {
  id: string; inspection_id: string; observation_id: string; commitment_no: number; kind: 'CORRECTIVE' | 'PREVENTIVE'; description: string;
  owner_id: string | null; owner_name: string | null; due_at: string; status: 'OPEN' | 'COMPLETED' | 'CANCELLED'; state: CommitmentState; days_left: number;
  completed_at: string | null; completed_by_name: string | null; completion_note: string | null; cancel_reason: string | null;
  ticket_id: string | null; ticket: { id: string; number: string | null; title: string | null; state: string | null; type: string | null } | null;
}
export interface TrackedCommitment extends Commitment {
  inspection: { id: string; inspection_no: string; title: string; authority_label: string; status_name: string };
  observation: { observation_no: number; classification: Classification; classification_name: string; authority_reference: string | null };
}

export interface Observation {
  id: string; observation_no: number; text: string; classification: Classification; classification_name: string; authority_reference: string | null; area: string | null;
  request_ids: string[]; requests: { id: string; request_no: number }[];
  root_cause_summary: string | null; response_text: string | null; response_updated_at: string | null;
  is_withdrawn: boolean; withdrawn_reason: string | null; withdrawn_at: string | null;
  commitments: Commitment[];
}

export interface ReadinessItem { id: string; area: string; area_name: string; item: string; owner_id: string | null; owner_name: string | null; status: ReadinessStatus; status_name: string; evidence_note: string | null }
export interface Rollup { total: number; applicable: number; ready: number; in_progress: number; not_ready: number; not_started: number; not_applicable: number; ready_pct: number | null; state: string }
export interface DaySummary { day: string; asked: number; provided: number; declined: number; open: number; over_target: number; avg_minutes: number | null }

export type Section = 'details' | 'outcome' | 'requests' | 'observations' | 'response' | 'commitments' | 'submission' | 'readiness' | 'files';

export interface InspectionDetail extends Inspection {
  coordinator_name: string | null; scribe_name: string | null; back_room_lead_name: string | null; created_by_name: string | null; closed_by_name: string | null;
  moves: Move[];
  editable: Record<Section, boolean>;
  response: {
    rule: { days: number; working_days: boolean; own: boolean }; due_at: string | null; overdue: boolean; gaps: string[];
    approved_at: string | null; approved_by_name: string | null; can_approve: boolean; submitted_at: string | null; reference: string | null;
    commitment_change_needs_reason: boolean;
  };
  requests: InspectionRequest[];
  request_summary: DaySummary[];
  observations: Observation[];
  readiness: { items: ReadinessItem[]; overall: Rollup; by_area: (Rollup & { area: string; name: string })[] };
}

export interface Named { code: string; name: string }
export interface Options {
  authorities: { code: string; name: string; named: boolean; outcomes: Named[] }[];
  types: Named[]; readiness_areas: Named[]; readiness_statuses: Named[];
  readiness_template: { area: string; item: string }[];
  response_rules: { default: { days: number; working_days: boolean }; by_authority: Record<string, { days: number; working_days: boolean }> };
  request_target_minutes: number;
}

export interface InspectionList { data: Inspection[]; total: number; page: number; page_size: number; counts: Record<string, number> }
export interface ListFilters { status?: string; authority?: string; inspection_type?: string; outcome?: string; q?: string; site_id?: string; mine?: 'true'; page?: number; page_size?: number }
export interface CommitmentList { data: TrackedCommitment[]; total: number; page: number; page_size: number; counts: Record<string, number> }
export interface CommitmentFilters { status?: string; kind?: string; authority?: string; q?: string; mine?: 'true'; page?: number; page_size?: number }

export interface Tally { name: string; count: number }
export interface WorkItem { id: string; inspection_id: string; inspection_no: string; task: string; detail: string; owner_name: string | null; status_name: string; due_at: string; late: boolean; tab: string | null }
export interface InspectionOverview {
  generated_at: string; months: number;
  kpis: {
    upcoming: number; next_inspection: { id: string; inspection_no: string; planned_start: string; authority_label: string } | null; in_progress: number;
    open_requests: number; requests_over_target: number; observations_in_period: number; critical_in_period: number; major_in_period: number;
    commitments_open: number; commitments_overdue: number; responses_due: number; responses_overdue: number; inspections_in_period: number; adverse_outcomes_in_period: number;
  };
  observations_by_classification: Tally[]; observations_by_area: Tally[];
  commitments_by_month: { month: string; due: number; closed: number }[];
  inspections_by_authority: Tally[]; inspections_by_outcome: (Tally & { adverse: boolean })[]; by_status: Tally[];
  worklist: WorkItem[];
}

export interface SnapshotRow { key: string; label: string; available: boolean; count: number | null; note: string; path: string | null }

const K = {
  all: ['inspections'] as const,
  list: (f: ListFilters) => ['inspections', 'list', f] as const,
  one: (id: string) => ['inspections', 'one', id] as const,
  commitments: (f: CommitmentFilters) => ['inspections', 'commitments', f] as const,
  overview: (months: number, site?: string) => ['inspections', 'overview', months, site ?? ''] as const,
  snapshot: (id: string) => ['inspections', 'snapshot', id] as const,
};
const clean = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null));
/** The browser's offset from UTC, so the daily request summary follows the day at the site. */
const tz = () => -new Date().getTimezoneOffset();

export const useInspections = (filters: ListFilters) =>
  useQuery<InspectionList>({ queryKey: K.list(filters), queryFn: () => api.get('/inspections', { params: clean(filters) }).then((r) => r.data), placeholderData: keepPreviousData, retry: retryUnlessRefused });

/** `live` re-reads the record every 30 seconds: the request log is worked by several people at once. */
export const useInspection = (id?: string, live = false) =>
  useQuery<InspectionDetail>({
    queryKey: K.one(id ?? ''), queryFn: () => api.get(`/inspections/${id}`, { params: { tz_offset: tz() } }).then((r) => r.data), enabled: !!id, retry: retryUnlessRefused,
    refetchInterval: live ? 30_000 : false,
  });

export const useInspectionOptions = () =>
  useQuery<Options>({ queryKey: ['inspections', 'options'], queryFn: () => api.get('/inspections/options').then((r) => r.data), staleTime: 10 * 60_000, retry: retryUnlessRefused });

export const useInspectionOverview = (months: number, siteId?: string) =>
  useQuery<InspectionOverview>({ queryKey: K.overview(months, siteId), queryFn: () => api.get('/inspections/analytics/overview', { params: clean({ months, site_id: siteId }) }).then((r) => r.data), retry: retryUnlessRefused });

export const useCommitments = (filters: CommitmentFilters) =>
  useQuery<CommitmentList>({ queryKey: K.commitments(filters), queryFn: () => api.get('/inspections/commitments', { params: clean(filters) }).then((r) => r.data), placeholderData: keepPreviousData, retry: retryUnlessRefused });

export const useReadinessSnapshot = (id: string, enabled = true) =>
  useQuery<{ generated_at: string; data: SnapshotRow[] }>({ queryKey: K.snapshot(id), queryFn: () => api.get(`/inspections/${id}/readiness/snapshot`).then((r) => r.data), enabled, staleTime: 60_000, retry: retryUnlessRefused });

/** Every row under the filters, for the export. The server records the export in the audit trail. */
export const fetchInspectionExport = (filters: ListFilters) =>
  api.get('/inspections/export', { params: clean({ ...filters, page: undefined, page_size: undefined }) }).then((r) => r.data as { data: Inspection[]; capped: boolean });
export const fetchCommitmentExport = (filters: CommitmentFilters) =>
  api.get('/inspections/commitments/export', { params: clean({ ...filters, page: undefined, page_size: undefined }) }).then((r) => r.data as { data: TrackedCommitment[]; capped: boolean });

/** After any change: the record, the lists, the board, and the record's history and signatures. */
const useAfterChange = () => {
  const qc = useQueryClient();
  return (d?: InspectionDetail) => {
    if (d?.id) qc.setQueryData(K.one(d.id), d);
    qc.invalidateQueries({ queryKey: K.all });
    qc.invalidateQueries({ queryKey: ['record'] });
  };
};

export const useCreateInspection = () => {
  const after = useAfterChange();
  return useMutation({ mutationFn: (body: Record<string, unknown>) => api.post('/inspections', body).then((r) => r.data as InspectionDetail), onSuccess: after });
};

/** One hook for every change to an inspection: `path` is the part after the id ('' for the details). */
export const useInspectionAction = (id: string) => {
  const after = useAfterChange();
  return useMutation({
    mutationFn: (v: { method: 'put' | 'post'; path: string; body?: unknown }) =>
      api.request({ method: v.method, url: `/inspections/${id}${v.path}`, data: v.body }).then((r) => r.data as InspectionDetail),
    onSuccess: after,
  });
};
export type InspectionActionRun = (v: { method: 'put' | 'post'; path: string; body?: unknown }, ok: string, done?: () => void) => void;

/** "2 h 05 min" for a wait in minutes. */
export const fmtMinutes = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`);
