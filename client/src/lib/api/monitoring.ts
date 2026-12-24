/**
 * LIMS — environmental, water and media-fill monitoring. Backend: /api/monitoring.
 * Limits are built into the server; the catalog carries them for display only.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type PointKind = 'EM' | 'WATER';
export type MonSession = 'AT_REST' | 'IN_OPERATION';
export type MonStatus = 'WITHIN' | 'ALERT' | 'ACTION';
export type MonFrequency = 'EVERY_SESSION' | 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type MediaFillStatus = 'INCUBATING' | 'PASSED' | 'FAILED';

export interface LimitSet { alert?: number; action?: number; min?: number }

export interface MonitoringCatalog {
  grades: string[];
  sessions: MonSession[];
  water_systems: string[];
  frequencies: MonFrequency[];
  em_methods: { key: string; label: string; unit: string; viable: boolean }[];
  water_params: { key: string; label: string; unit: string }[];
  em_limits: ({ grade: string; session: MonSession; method: string } & LimitSet)[];
  water_limits: ({ system: string; parameter: string } & LimitSet)[];
  media_fill: { min_units: number; incubation_days: number; requalification_days: number };
  basis: string;
}

export interface LineStatus { line: string; qualified: boolean; detail: string; next_due: string | null; incubating: number }

export interface MonitoringSummary {
  points: { em: number; water: number; overdue: number; overdue_codes: string[] };
  last_30_days: Record<'em' | 'water', { total: number; alert: number; action: number }>;
  open_excursions: number;
  lines: LineStatus[];
}

export interface MonitoringPoint {
  id: string;
  code: string;
  kind: PointKind;
  room: string | null;
  location: string;
  grade: string | null;
  water_system: string | null;
  parameters: string[];
  frequency: MonFrequency;
  is_active: boolean;
  last_sampled_at: string | null;
  next_due_at: string | null;
  overdue: boolean;
  created_at: string;
}

export interface MonitoringResult {
  id: string;
  code: string;
  kind: PointKind;
  point_id: string;
  point_code: string;
  point_location: string;
  room: string | null;
  grade: string | null;
  water_system: string | null;
  parameter: string;
  parameter_label: string;
  session: MonSession | null;
  value: number;
  unit: string;
  alert_limit: number | null;
  action_limit: number | null;
  min_limit: number | null;
  status: MonStatus;
  organism: string | null;
  batch_id: string | null;
  sampled_at: string;
  late_reason: string | null;
  recorded_by: string | null;
  excursion_status: 'OPEN' | 'CLOSED' | null;
  deviation_ref: string | null;
  excursion_note: string | null;
  closed_by: string | null;
  closed_at: string | null;
  created_at: string;
}

export interface MediaFill {
  id: string;
  code: string;
  line: string;
  medium: string;
  container: string;
  shift: string | null;
  operators: string[];
  started_on: string;
  units_filled: number;
  units_rejected: number;
  units_incubated: number;
  incubation: string | null;
  worst_case: string | null;
  interventions: string[];
  justification: string | null;
  status: MediaFillStatus;
  contaminated: number | null;
  read_at: string | null;
  read_by: string | null;
  next_due: string | null;
  deviation_ref: string | null;
  created_by: string | null;
  created_at: string;
  readable_from: string;
}

export interface PointCreateBody {
  code: string;
  kind: PointKind;
  room?: string | null;
  location: string;
  grade?: string | null;
  water_system?: string | null;
  parameters: string[];
  frequency: MonFrequency;
}
export interface PointUpdateBody {
  room?: string | null;
  location?: string;
  parameters?: string[];
  frequency?: MonFrequency;
  is_active?: boolean;
}

export interface ResultBody {
  point_id: string;
  parameter: string;
  session?: MonSession | null;
  value: number;
  organism?: string | null;
  batch_id?: string | null;
  sampled_at?: string | null;
  late_reason?: string | null;
  credential: string;
  reason: string;
}

export interface ListResultsParams {
  kind?: PointKind;
  point_id?: string;
  parameter?: string;
  status?: MonStatus;
  excursion?: 'OPEN' | 'CLOSED';
  from?: string;
  to?: string;
  limit?: number;
}

export interface MediaFillBody {
  line: string;
  medium: string;
  container: string;
  shift?: string | null;
  operators: string[];
  started_on?: string | null;
  late_reason?: string | null;
  units_filled: number;
  units_rejected: number;
  units_incubated: number;
  incubation?: string | null;
  worst_case?: string | null;
  interventions?: string[];
  justification?: string | null;
}

const keys = {
  all: ['monitoring'] as const,
  catalog: ['monitoring', 'catalog'] as const,
  summary: ['monitoring', 'summary'] as const,
  points: (p: object) => ['monitoring', 'points', p] as const,
  results: (p: object) => ['monitoring', 'results', p] as const,
  mediaFills: ['monitoring', 'media-fills'] as const,
  lines: ['monitoring', 'lines'] as const,
};

export const useMonitoringCatalog = () =>
  useQuery<MonitoringCatalog>({ queryKey: keys.catalog, queryFn: () => api.get('/monitoring/catalog').then((r) => r.data), staleTime: 60 * 60_000 });

export const useMonitoringSummary = () =>
  useQuery<MonitoringSummary>({ queryKey: keys.summary, queryFn: () => api.get('/monitoring/summary').then((r) => r.data) });

export const useMonitoringPoints = (params: { kind?: PointKind; active?: 'true' | 'false' } = {}) =>
  useQuery<{ data: MonitoringPoint[] }>({ queryKey: keys.points(params), queryFn: () => api.get('/monitoring/points', { params }).then((r) => r.data) });

export const useMonitoringResults = (params: ListResultsParams = {}, enabled = true) =>
  useQuery<{ data: MonitoringResult[] }>({ queryKey: keys.results(params), queryFn: () => api.get('/monitoring/results', { params }).then((r) => r.data), enabled });

export const useMediaFills = () =>
  useQuery<{ data: MediaFill[] }>({ queryKey: keys.mediaFills, queryFn: () => api.get('/monitoring/media-fills').then((r) => r.data) });

export const useMediaFillLines = () =>
  useQuery<{ data: LineStatus[] }>({ queryKey: keys.lines, queryFn: () => api.get('/monitoring/lines').then((r) => r.data) });

const useMonMutation = <T, B>(run: (b: B) => Promise<T>) => {
  const qc = useQueryClient();
  return useMutation<T, unknown, B>({ mutationFn: run, onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }) });
};

export const useCreatePoint = () =>
  useMonMutation<MonitoringPoint, PointCreateBody>((b) => api.post('/monitoring/points', b).then((r) => r.data));
export const useUpdatePoint = () =>
  useMonMutation<MonitoringPoint, PointUpdateBody & { id: string }>(({ id, ...b }) => api.put(`/monitoring/points/${id}`, b).then((r) => r.data));
export const useRecordMonitoringResult = () =>
  useMonMutation<MonitoringResult, ResultBody>((b) => api.post('/monitoring/results', b).then((r) => r.data));
export const useCloseMonitoringExcursion = () =>
  useMonMutation<MonitoringResult, { id: string; deviation_ref: string; note: string; credential: string; reason: string }>(
    ({ id, ...b }) => api.post(`/monitoring/results/${id}/close-excursion`, b).then((r) => r.data));
export const usePlanMediaFill = () =>
  useMonMutation<MediaFill, MediaFillBody>((b) => api.post('/monitoring/media-fills', b).then((r) => r.data));
export const useReadMediaFill = () =>
  useMonMutation<MediaFill, { id: string; contaminated: number; deviation_ref?: string | null; credential: string; reason: string }>(
    ({ id, ...b }) => api.post(`/monitoring/media-fills/${id}/read`, b).then((r) => r.data));

// ── display helpers ──────────────────────────────────────────────────────────
export const SESSION_LABELS: Record<MonSession, string> = { AT_REST: 'At rest', IN_OPERATION: 'In operation' };
export const FREQUENCY_LABELS: Record<MonFrequency, string> = { EVERY_SESSION: 'Every session', DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly' };
export const WATER_SYSTEM_LABELS: Record<string, string> = { PW: 'Purified water', WFI: 'Water for injection' };

/** Label and unit of a room method or a water parameter. */
export const parameterMeta = (c: MonitoringCatalog | undefined, kind: PointKind, key: string): { label: string; unit: string; viable?: boolean } =>
  (kind === 'EM' ? c?.em_methods.find((m) => m.key === key) : c?.water_params.find((m) => m.key === key)) ?? { label: key, unit: '' };

/** The limit the server will apply to a result at this point, or null when none is defined. */
export const limitsFor = (c: MonitoringCatalog | undefined, point: Pick<MonitoringPoint, 'kind' | 'grade' | 'water_system'> | undefined, parameter: string | undefined, session?: MonSession | null): LimitSet | null => {
  if (!c || !point || !parameter) return null;
  if (point.kind === 'EM') {
    if (!session) return null;
    return c.em_limits.find((l) => l.grade === point.grade && l.method === parameter && l.session === session) ?? null;
  }
  return c.water_limits.find((l) => l.system === point.water_system && l.parameter === parameter) ?? null;
};

/** Parameters that have a limit for the grade (any session) or the water system. */
export const parametersFor = (c: MonitoringCatalog | undefined, kind: PointKind, gradeOrSystem: string | null | undefined): string[] => {
  if (!c || !gradeOrSystem) return [];
  if (kind === 'EM') return c.em_methods.map((m) => m.key).filter((k) => c.em_limits.some((l) => l.grade === gradeOrSystem && l.method === k));
  // The server accepts a water parameter only when it has an upper (action) limit.
  return c.water_params.map((m) => m.key).filter((k) => c.water_limits.some((l) => l.system === gradeOrSystem && l.parameter === k && l.action != null));
};
