/**
 * LIMS 2.0 — Testing & Results API client. Backend: /api/testing.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type Evaluation = 'PENDING' | 'PASS' | 'OOS' | 'OOT' | 'NA';
export type SampleTestStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'REVIEWED' | 'CANCELLED';
export type OverallResult = 'PASS' | 'OOS' | 'FAIL';
export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type WorklistStatus = 'OPEN' | 'IN_PROGRESS' | 'CLOSED';
export type Disposition = 'RELEASED' | 'REJECTED';

/** What a calculation stored: formula version, raw inputs, intermediate steps, unrounded and rounded value. */
export interface CalcRecord {
  /** Id of the formula version used (the server sends this one key in camelCase). */
  formulaId?: string;
  code: string;
  name: string;
  version: number;
  kind: string;
  constants: Record<string, number>;
  inputs: Record<string, unknown>;
  steps: { label: string; value: string }[];
  unrounded: number;
  rounded: number;
  decimals: number;
  /** Outcome of a staged acceptance rule (dissolution, content uniformity). */
  complies?: boolean;
  stage?: string;
}

export interface Result {
  id: string;
  analyte_name: string;
  unit: string | null;
  numeric_value: number | null;
  text_value: string | null;
  evaluation: Evaluation;
  is_out_of_spec: boolean;
  min_value: number | null;
  max_value: number | null;
  /** The specification's wording for a written result, e.g. "White, round tablets". */
  text_criteria?: string | null;
  /** Alert (trend) limits: a value inside the specification but outside these is OOT. */
  alert_min?: number | null;
  alert_max?: number | null;
  decimals: number | null;
  /** Formula version the value was calculated with, e.g. "CALC-ASSAY v1". */
  calculation: string | null;
  calc_record?: CalcRecord | null;
  entered_at: string;
}

/** An earlier value of a result, kept when the value was changed. */
export interface ResultRevision {
  id: string;
  result_id: string;
  analyte_name: string;
  unit: string | null;
  numeric_value: number | null;
  text_value: string | null;
  evaluation: Evaluation;
  calc_record?: CalcRecord | null;
  reason: string | null;
  changed_by: string | null;
  changed_at: string;
}

export interface SampleTest {
  id: string;
  sample_id: string;
  test_definition_id: string;
  test_name: string;
  /** Method of the test definition: decides which calculation formula is required. */
  method_id?: string | null;
  spec_version_id: string | null;
  worklist_id: string | null;
  status: SampleTestStatus;
  overall_result: OverallResult | null;
  analyst_name: string | null;
  instrument_id: string | null;
  started_at: string | null;
  completed_at: string | null;
  review_status: ReviewStatus;
  reviewed_by_id: string | null;
  reviewed_at: string | null;
  // method / execution context
  technique: string | null;
  method_name: string | null;
  sop_ref: string | null;
  guidance: string | null;
  instrument_name: string | null;
  results: Result[];
  created_at: string;
  sample_number?: string;
  product_name?: string;
}

export interface Worklist {
  id: string;
  code: string;
  name: string;
  status: WorklistStatus;
  analyst_name: string | null;
  instrument_id: string | null;
  /** Code and name of the instrument, or the text typed on older worklists. */
  instrument_name?: string | null;
  system_suitability: string | null;
  notes: string | null;
  test_count: number;
  created_at: string;
  updated_at: string;
  tests?: SampleTest[];
}

export interface AssignTestsBody {
  from_product?: boolean;
  panel_id?: string;
  test_definition_ids?: string[];
}
export interface AssignTestsResponse {
  assigned: number;
  spec_version: { id: string; code: string; name: string } | null;
}

export interface StartTestBody {
  analyst_name?: string | null;
  instrument_id?: string | null;
}

export interface EnterResultsBody {
  analyst_name?: string;
  instrument_id?: string;
  results: { result_id: string; numeric_value?: number | null; text_value?: string | null; complies?: boolean }[];
  /** Required (10+ characters) when a value that was already saved is changed. */
  change_reason?: string | null;
}

export interface ReviewTestBody {
  decision: 'APPROVED' | 'REJECTED';
  /** The signature reason, at least 10 characters. */
  reason: string;
  credential: string;
}

export interface DisposeSampleBody {
  disposition: Disposition;
  reason: string;
  credential: string;
}
export interface DisposeSampleResponse {
  id: string;
  sample_number: string;
  status: string;
  disposition: string;
}

export interface WorklistUpsert {
  name: string;
  analyst_name?: string;
  instrument_id?: string;
  notes?: string;
  system_suitability?: string;
  sample_test_ids?: string[];
  status?: WorklistStatus;
}

const keys = {
  all: ['testing'] as const,
  testsForSample: (sampleId: string) => ['testing', 'samples', sampleId, 'tests'] as const,
  test: (id: string) => ['testing', 'tests', id] as const,
  worklists: (p: object) => ['testing', 'worklists', 'list', p] as const,
  worklist: (id: string) => ['testing', 'worklists', id] as const,
};

// ── Sample Tests ──
export const useSampleTestsForSample = (sampleId: string | undefined) =>
  useQuery<{ data: SampleTest[] }>({
    queryKey: keys.testsForSample(sampleId ?? ''),
    queryFn: () => api.get(`/testing/samples/${sampleId}/tests`).then((r) => r.data),
    enabled: !!sampleId,
  });

// List sample tests across samples (W-3) — e.g. unassigned tests for worklist attach.
export const useSampleTests = (
  params: { unassigned?: boolean; worklist_id?: string; status?: string; review_status?: string } = {},
  options: { enabled?: boolean } = {},
) =>
  useQuery<{ data: SampleTest[] }>({
    queryKey: [...keys.all, 'tests', params],
    queryFn: () => api.get('/testing/tests', { params }).then((r) => r.data),
    enabled: options.enabled ?? true,
  });

/** A sample's status follows its tests, and a failed result opens an investigation. */
const followTests = (qc: QueryClient) => {
  qc.invalidateQueries({ queryKey: ['samples'] });
  qc.invalidateQueries({ queryKey: ['oos'] });
};

export const useAssignTests = (sampleId: string) => {
  const qc = useQueryClient();
  return useMutation<AssignTestsResponse, unknown, AssignTestsBody>({
    mutationFn: (b) => api.post(`/testing/samples/${sampleId}/assign`, b).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.testsForSample(sampleId) });
      qc.invalidateQueries({ queryKey: keys.all });
    },
  });
};

export const useStartTest = (testId: string) => {
  const qc = useQueryClient();
  return useMutation<SampleTest, unknown, StartTestBody>({
    mutationFn: (b) => api.post(`/testing/tests/${testId}/start`, b).then((r) => r.data),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: keys.test(testId) });
      qc.invalidateQueries({ queryKey: keys.testsForSample(t.sample_id) });
      qc.invalidateQueries({ queryKey: keys.all });
      followTests(qc);
    },
  });
};

export const useEnterResults = (testId: string) => {
  const qc = useQueryClient();
  return useMutation<SampleTest, unknown, EnterResultsBody>({
    mutationFn: (b) => api.post(`/testing/tests/${testId}/results`, b).then((r) => r.data),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: keys.test(testId) });
      qc.invalidateQueries({ queryKey: keys.testsForSample(t.sample_id) });
      qc.invalidateQueries({ queryKey: keys.all });
      followTests(qc);
    },
  });
};

/** Earlier values of this test's results, newest first. */
export const useResultHistory = (testId: string | undefined) =>
  useQuery<{ data: ResultRevision[] }>({
    queryKey: [...keys.test(testId ?? ''), 'history'],
    queryFn: () => api.get(`/testing/tests/${testId}/history`).then((r) => r.data),
    enabled: !!testId,
  });

export const useReviewTest = (testId: string) => {
  const qc = useQueryClient();
  return useMutation<SampleTest, unknown, ReviewTestBody>({
    mutationFn: (b) => api.post(`/testing/tests/${testId}/review`, b).then((r) => r.data),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: keys.test(testId) });
      qc.invalidateQueries({ queryKey: keys.testsForSample(t.sample_id) });
      qc.invalidateQueries({ queryKey: keys.all });
      followTests(qc);
    },
  });
};

export const useDisposeSample = (sampleId: string) => {
  const qc = useQueryClient();
  return useMutation<DisposeSampleResponse, unknown, DisposeSampleBody>({
    mutationFn: (b) => api.post(`/testing/samples/${sampleId}/dispose`, b).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.testsForSample(sampleId) });
      qc.invalidateQueries({ queryKey: ['samples'] });
      qc.invalidateQueries({ queryKey: keys.all });
    },
  });
};

// ── Worklists ──
export const useWorklists = (params: { status?: WorklistStatus; search?: string } = {}) =>
  useQuery<{ data: Worklist[] }>({
    queryKey: keys.worklists(params),
    queryFn: () => api.get('/testing/worklists', { params }).then((r) => r.data),
  });

export const useWorklist = (id: string | undefined) =>
  useQuery<Worklist>({
    queryKey: keys.worklist(id ?? ''),
    queryFn: () => api.get(`/testing/worklists/${id}`).then((r) => r.data),
    enabled: !!id,
  });

export const useCreateWorklist = () => {
  const qc = useQueryClient();
  return useMutation<Worklist, unknown, WorklistUpsert>({
    mutationFn: (b) => api.post('/testing/worklists', b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const useUpdateWorklist = (id: string) => {
  const qc = useQueryClient();
  return useMutation<Worklist, unknown, WorklistUpsert>({
    mutationFn: (b) => api.put(`/testing/worklists/${id}`, b).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.worklist(id) });
      qc.invalidateQueries({ queryKey: keys.all });
    },
  });
};

export const useCloseWorklist = (id: string) => {
  const qc = useQueryClient();
  return useMutation<Worklist, unknown, void>({
    mutationFn: () => api.post(`/testing/worklists/${id}/close`, {}).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.worklist(id) });
      qc.invalidateQueries({ queryKey: keys.all });
    },
  });
};

export const useRemoveTestFromWorklist = () => {
  const qc = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (testId) => api.delete(`/testing/tests/${testId}/worklist`).then(() => undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

// ── Badge / label maps ──
export const SAMPLE_TEST_STATUS_BADGE: Record<SampleTestStatus, string> = {
  PENDING: 'bg-gray-100 text-gray-700 border-gray-200',
  IN_PROGRESS: 'bg-blue-50 text-blue-700 border-blue-200',
  COMPLETED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  REVIEWED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-slate-100 text-slate-500 border-slate-200',
};
export const SAMPLE_TEST_STATUS_LABELS: Record<SampleTestStatus, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  REVIEWED: 'Reviewed',
  CANCELLED: 'Cancelled',
};

// Result-flag colours use the semantic status TEXT tokens (FQS-QK-UIUX-002 §7)
// so OOS/OOT/pass render in the WCAG-rated foregrounds; each badge always
// carries its EVALUATION_LABELS text, so colour is never the sole indicator.
export const EVALUATION_BADGE: Record<Evaluation, string> = {
  PASS: 'bg-emerald-50 text-state-approved border-emerald-200',
  OOS: 'bg-red-50 text-state-oos border-red-200',
  FAIL: 'bg-red-50 text-state-oos border-red-200',
  OOT: 'bg-amber-50 text-state-oot border-amber-200',
  PENDING: 'bg-gray-100 text-gray-700 border-gray-200',
  NA: 'bg-gray-100 text-gray-500 border-gray-200',
} as Record<Evaluation, string>;
export const EVALUATION_LABELS: Record<Evaluation, string> = {
  PASS: 'Pass',
  OOS: 'OOS',
  OOT: 'OOT',
  PENDING: 'Pending',
  NA: 'N/A',
};

export const WORKLIST_STATUS_BADGE: Record<WorklistStatus, string> = {
  OPEN: 'bg-blue-50 text-blue-700 border-blue-200',
  IN_PROGRESS: 'bg-amber-50 text-amber-700 border-amber-200',
  CLOSED: 'bg-slate-100 text-slate-500 border-slate-200',
};
export const WORKLIST_STATUS_LABELS: Record<WorklistStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In Progress',
  CLOSED: 'Closed',
};

export function specLimitLabel(r: Pick<Result, 'min_value' | 'max_value'>): string {
  if (r.min_value != null && r.max_value != null) return `${r.min_value}..${r.max_value}`;
  if (r.max_value != null) return `≤ ${r.max_value}`;
  if (r.min_value != null) return `≥ ${r.min_value}`;
  return '—';
}

// Acceptance criteria in words (with unit), for the analyst worksheet.
export function acceptanceText(r: Pick<Result, 'min_value' | 'max_value' | 'unit' | 'text_criteria'>): string {
  const u = r.unit ? ` ${r.unit}` : '';
  if (r.min_value != null && r.max_value != null) return `${r.min_value} – ${r.max_value}${u}`;
  if (r.max_value != null) return `≤ ${r.max_value}${u}`;
  if (r.min_value != null) return `≥ ${r.min_value}${u}`;
  return r.text_criteria || 'Qualitative (no numeric limit)';
}

// Live PASS/OOS/OOT preview as the analyst types, before saving. The server
// decides on save (it also applies rounding); this is only a hint.
export function previewEvaluation(
  r: Pick<Result, 'min_value' | 'max_value' | 'alert_min' | 'alert_max'>,
  value: number | null | undefined,
): 'PASS' | 'OOS' | 'OOT' | null {
  if (value == null || (r.min_value == null && r.max_value == null)) return null;
  const oos = (r.min_value != null && value < r.min_value) || (r.max_value != null && value > r.max_value);
  if (oos) return 'OOS';
  const oot = (r.alert_min != null && value < r.alert_min) || (r.alert_max != null && value > r.alert_max);
  return oot ? 'OOT' : 'PASS';
}

/** True when the result already holds a saved value. */
export const hasSavedValue = (r: Pick<Result, 'numeric_value' | 'text_value'>): boolean =>
  r.numeric_value != null || (r.text_value != null && r.text_value !== '');

export type ResultEdits = Record<string, { numeric_value?: number | null; text_value?: string | null; complies?: boolean }>;

/** A written result that must be judged against the specification's wording. */
export const isJudged = (r: Pick<Result, 'min_value' | 'max_value' | 'text_criteria'>): boolean => r.min_value == null && r.max_value == null && !!r.text_criteria;
/** What was decided when a written result was saved. */
export const savedVerdict = (r: Pick<Result, 'evaluation'>): boolean | undefined => (r.evaluation === 'PASS' ? true : r.evaluation === 'OOS' ? false : undefined);

/** The first written result still waiting for "Complies" or "Does not comply". */
export const missingVerdict = (results: Result[], edits: ResultEdits): Result | undefined =>
  results.find((r) => isJudged(r) && !!edits[r.id]?.text_value?.trim() && edits[r.id]?.complies === undefined);

/**
 * Turn the unsaved grid edits into the request rows, and count how many replace
 * a value that was already saved (the server wants a reason for those).
 */
export function buildResultRows(results: Result[], edits: ResultEdits): { rows: EnterResultsBody['results']; changed: number } {
  const byId = new Map(results.map((r) => [r.id, r]));
  const rows: EnterResultsBody['results'] = [];
  let changed = 0;
  for (const [result_id, v] of Object.entries(edits)) {
    if (v.numeric_value === undefined && v.text_value === undefined) continue;
    const saved = byId.get(result_id);
    if (!saved) continue;
    const numeric = v.numeric_value ?? null;
    const text = v.text_value ?? null;
    const same = saved.numeric_value === numeric && (saved.text_value ?? '') === (text ?? '')
      && (v.complies === undefined || v.complies === savedVerdict(saved));
    if (hasSavedValue(saved)) {
      if (same) continue; // nothing actually changed
      changed += 1;
    }
    rows.push({ result_id, ...v });
  }
  return { rows, changed };
}

export function alertLimitText(r: Pick<Result, 'alert_min' | 'alert_max'>): string | null {
  if (r.alert_min != null && r.alert_max != null) return `${r.alert_min} – ${r.alert_max}`;
  if (r.alert_max != null) return `≤ ${r.alert_max}`;
  if (r.alert_min != null) return `≥ ${r.alert_min}`;
  return null;
}

export const OVERALL_RESULT_BADGE: Record<OverallResult, string> = {
  PASS: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  OOS: 'bg-red-50 text-red-700 border-red-200',
  FAIL: 'bg-red-50 text-red-700 border-red-200',
};
