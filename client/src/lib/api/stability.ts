/**
 * LIMS 2.0 — Stability (ICH Q1A) API client. Backend: /api/stability.
 * Stability studies, storage conditions and the timepoint pull schedule.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type StudyStatus = 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
export type PullStatus = 'SCHEDULED' | 'DUE' | 'PULLED' | 'TESTED' | 'SKIPPED';

export type ConditionKind = 'LONG_TERM' | 'INTERMEDIATE' | 'ACCELERATED' | 'REFRIGERATED' | 'FREEZER';
export type StudyType = 'LONG_TERM' | 'ACCELERATED' | 'INTERMEDIATE' | 'ON_GOING' | 'PHOTOSTABILITY' | 'IN_USE';
export type ClimaticZone = 'I' | 'II' | 'III' | 'IVa' | 'IVb';

export interface Condition {
  id: string;
  name: string;
  temp_zone: string | null;
  storage_location_id: string | null;
  orientation: string | null;
  temp_c: number | null;
  rh_pct: number | null;
  kind: ConditionKind | null;
}

export interface Pull {
  id: string;
  condition_id: string | null;
  condition_name: string | null;
  timepoint_label: string;
  timepoint_months: number;
  scheduled_date: string;
  status: PullStatus;
  sample_id: string | null;
  pulled_at: string | null;
  tested_at: string | null;
  pulled_by: string | null;
  late_reason: string | null;
  /** The pull may be taken between these dates without a reason. */
  window_from: string;
  window_to: string;
}

export interface StabilityExcursion {
  id: string;
  code: string;
  study_id: string;
  condition_id: string | null;
  condition_name: string | null;
  started_at: string;
  ended_at: string | null;
  min_temp_c: number | null;
  max_temp_c: number | null;
  max_rh_pct: number | null;
  description: string;
  impact: string | null;
  deviation_ref: string | null;
  status: 'OPEN' | 'CLOSED';
  reported_by: string | null;
  closed_by: string | null;
  closed_at: string | null;
}

export interface StudySummary {
  id: string;
  code: string;
  title: string;
  product_name: string;
  batch_no: string | null;
  status: StudyStatus;
  start_date: string | null;
  timepoints_months: string;
  pull_count: number;
  created_at: string;
}

export interface Study extends StudySummary {
  product_id: string | null;
  spec_version_id: string | null;
  packaging: string | null;
  protocol_no: string | null;
  study_type: StudyType | null;
  climatic_zone: ClimaticZone | null;
  pull_window_days: number;
  proposed_shelf_life_months: number | null;
  protocol_approved_by: string | null;
  protocol_approved_at: string | null;
  created_by_id: string | null;
  conditions: Condition[];
  pulls: Pull[];
  excursions: StabilityExcursion[];
}

export interface ConditionInput {
  name: string;
  temp_zone?: string | null;
  storage_location_id?: string | null;
  orientation?: string | null;
  temp_c?: number | null;
  rh_pct?: number | null;
  kind?: ConditionKind | null;
}

export interface StudyUpsert {
  product_name: string;
  product_id?: string | null;
  batch_no?: string | null;
  title: string;
  spec_version_id?: string | null;
  packaging?: string | null;
  timepoints_months?: string;
  protocol_no?: string | null;
  study_type?: StudyType | null;
  climatic_zone?: ClimaticZone | null;
  pull_window_days?: number | null;
  proposed_shelf_life_months?: number | null;
  conditions?: ConditionInput[];
}

/** ICH Q1A(R2) storage conditions offered by the server. */
export interface PresetCondition { kind: ConditionKind; name: string; temp_c: number; rh_pct: number | null; timepoints_months: string }
export interface StabilityPresets {
  zones: { zone: ClimaticZone; label: string; conditions: PresetCondition[] }[];
  cold: PresetCondition[];
  tolerance: string;
}

export interface ExcursionBody {
  condition_id?: string | null;
  started_at: string;
  ended_at?: string | null;
  min_temp_c?: number | null;
  max_temp_c?: number | null;
  max_rh_pct?: number | null;
  description: string;
}
export interface CloseExcursionBody {
  impact: string;
  ended_at?: string | null;
  deviation_ref?: string | null;
  credential: string;
  reason: string;
}

// ── report ──
export interface ReportPoint { months: number; value: number | null; text: string | null; evaluation: string; reviewed: boolean }
export interface ReportRegression {
  n: number; slope: number; intercept: number; r2: number | null; residual_sd: number;
  line: { months: number; fit: number; lower95: number; upper95: number }[];
}
export interface ReportShelfLife { crossing_months: number | null; supported_months: number | null; limiting: 'lower' | 'upper' | null; note: string }
export interface ReportAttribute {
  test: string; analyte: string; unit: string | null; lower: number | null; upper: number | null; decimals: number | null;
  points: ReportPoint[];
  regression: ReportRegression | null;
  shelf_life: ReportShelfLife | null;
  any_oos: boolean;
}
export interface ReportCondition {
  id: string; name: string; kind: ConditionKind | null; temp_c: number | null; rh_pct: number | null;
  timepoints: { months: number; label: string; status: PullStatus; pulled_at: string | null; sample_id: string | null }[];
  attributes: ReportAttribute[];
  supported_shelf_life_months: number | null;
}
export interface StabilityReport {
  study: {
    id: string; code: string; title: string; product_name: string; batch_no: string | null; packaging: string | null; status: StudyStatus; start_date: string | null;
    protocol_no: string | null; study_type: StudyType | null; climatic_zone: ClimaticZone | null; proposed_shelf_life_months: number | null;
    protocol_approved_by: string | null; protocol_approved_at: string | null;
  };
  conditions: ReportCondition[];
  excursions: StabilityExcursion[];
  open_excursions: number;
  supported_shelf_life_months: number | null;
  method: string;
}

export interface ListStudiesParams {
  status?: StudyStatus;
  search?: string;
}

const keys = {
  all: ['stability'] as const,
  list: (p: ListStudiesParams) => ['stability', 'list', p] as const,
  detail: (id: string) => ['stability', id] as const,
};

export const useStabilityStudies = (params: ListStudiesParams = {}) =>
  useQuery<{ data: StudySummary[] }>({
    queryKey: keys.list(params),
    queryFn: () => api.get('/stability', { params }).then((r) => r.data),
  });

export const useStabilityStudy = (id: string | undefined) =>
  useQuery<Study>({
    queryKey: keys.detail(id ?? ''),
    queryFn: () => api.get(`/stability/${id}`).then((r) => r.data),
    enabled: !!id,
  });

export const useStabilityPresets = (enabled = true) =>
  useQuery<StabilityPresets>({ queryKey: ['stability', 'presets'], queryFn: () => api.get('/stability/presets').then((r) => r.data), enabled, staleTime: 60 * 60_000 });

export const useStabilityReport = (id: string | undefined, enabled = true) =>
  useQuery<StabilityReport>({ queryKey: ['stability', id ?? '', 'report'], queryFn: () => api.get(`/stability/${id}/report`).then((r) => r.data), enabled: !!id && enabled });

/** Full replace of a draft study. The server clears the protocol approval. */
export const useUpdateStudy = (id: string) => {
  const qc = useQueryClient();
  return useMutation<Study, unknown, StudyUpsert>({
    mutationFn: (b) => api.put(`/stability/${id}`, b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

/** E-signed by a person other than the author. */
export const useApproveProtocol = (id: string) => {
  const qc = useQueryClient();
  return useMutation<Study, unknown, { credential: string; reason: string }>({
    mutationFn: (b) => api.post(`/stability/${id}/approve-protocol`, b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const useReportExcursion = (id: string) => {
  const qc = useQueryClient();
  return useMutation<StabilityExcursion, unknown, ExcursionBody>({
    mutationFn: (b) => api.post(`/stability/${id}/excursions`, b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const useCloseStabilityExcursion = () => {
  const qc = useQueryClient();
  return useMutation<StabilityExcursion, unknown, CloseExcursionBody & { id: string }>({
    mutationFn: ({ id, ...b }) => api.post(`/stability/excursions/${id}/close`, b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const useCreateStudy = () => {
  const qc = useQueryClient();
  return useMutation<Study, unknown, StudyUpsert>({
    mutationFn: (b) => api.post('/stability', b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const useAddCondition = (id: string) => {
  const qc = useQueryClient();
  return useMutation<Study, unknown, ConditionInput>({
    mutationFn: (b) => api.post(`/stability/${id}/conditions`, b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const useActivateStudy = (id: string) => {
  const qc = useQueryClient();
  return useMutation<Study, unknown, { start_date?: string | null }>({
    mutationFn: (b) => api.post(`/stability/${id}/activate`, b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const useCompleteStudy = (id: string) => {
  const qc = useQueryClient();
  return useMutation<Study, unknown, void>({
    mutationFn: () => api.post(`/stability/${id}/complete`, {}).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const usePullTimepoint = () => {
  const qc = useQueryClient();
  return useMutation<{ pull_id: string; sample_id: string; sample_number: string }, unknown, { pullId: string; late_reason?: string | null }>({
    mutationFn: ({ pullId, late_reason }) => api.post(`/stability/pulls/${pullId}/pull`, late_reason ? { late_reason } : {}).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const STUDY_STATUS_BADGE: Record<StudyStatus, string> = {
  DRAFT: 'bg-gray-100 text-gray-700 border-gray-200',
  ACTIVE: 'bg-blue-50 text-blue-700 border-blue-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-red-50 text-red-700 border-red-200',
};

export const PULL_STATUS_BADGE: Record<PullStatus, string> = {
  SCHEDULED: 'bg-gray-100 text-gray-700 border-gray-200',
  DUE: 'bg-amber-50 text-amber-700 border-amber-200',
  PULLED: 'bg-blue-50 text-blue-700 border-blue-200',
  TESTED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SKIPPED: 'bg-slate-100 text-slate-500 border-slate-200',
};

export const STUDY_TYPE_LABELS: Record<StudyType, string> = {
  LONG_TERM: 'Long-term', ACCELERATED: 'Accelerated', INTERMEDIATE: 'Intermediate', ON_GOING: 'On-going', PHOTOSTABILITY: 'Photostability', IN_USE: 'In-use',
};
export const CONDITION_KIND_LABELS: Record<ConditionKind, string> = {
  LONG_TERM: 'Long-term', INTERMEDIATE: 'Intermediate', ACCELERATED: 'Accelerated', REFRIGERATED: 'Refrigerated', FREEZER: 'Freezer',
};
export const CLIMATIC_ZONES: ClimaticZone[] = ['I', 'II', 'III', 'IVa', 'IVb'];
/** "30 °C / 75 % RH", from the numeric set-points when present, else the free-text zone. */
export const conditionSetPoint = (c: { temp_c?: number | null; rh_pct?: number | null; temp_zone?: string | null }): string =>
  c.temp_c != null ? `${c.temp_c} °C${c.rh_pct != null ? ` / ${c.rh_pct} % RH` : ''}` : c.temp_zone || '—';
