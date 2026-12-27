// On-the-job training (task qualification): types and TanStack Query hooks.
// Backend: /api/lms/ojt.
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { retryUnlessRefused, type Move } from '@/components/record/recordApi';
import type { Tone } from '@/components/record/RecordParts';

export const BASE = '/lms/ojt';
export const PERM = { read: 'lms_ojt.read', write: 'lms_ojt.write', train: 'lms_ojt.train', assess: 'lms_ojt.assess', report: 'lms_ojt.report' } as const;
/** Any of these lets a person into the on-the-job training area. */
export const OJT_PERMISSIONS: string[] = Object.values(PERM);

export const STATUSES = ['NOT_STARTED', 'PREREQUISITES_PENDING', 'IN_TRAINING', 'AWAITING_ASSESSMENT', 'QUALIFIED', 'EXPIRED', 'DISQUALIFIED'] as const;
export type OjtStatus = (typeof STATUSES)[number];
export const STATUS: Record<OjtStatus, { label: string; tone: Tone }> = {
  NOT_STARTED: { label: 'Not started', tone: 'neutral' },
  PREREQUISITES_PENDING: { label: 'Prerequisites pending', tone: 'warn' },
  IN_TRAINING: { label: 'In training', tone: 'info' },
  AWAITING_ASSESSMENT: { label: 'Awaiting assessment', tone: 'info' },
  QUALIFIED: { label: 'Qualified', tone: 'good' },
  EXPIRED: { label: 'Expired', tone: 'bad' },
  DISQUALIFIED: { label: 'Disqualified', tone: 'bad' },
};
/** The stages shown on the stepper, in order. */
export const STAGES = (['NOT_STARTED', 'PREREQUISITES_PENDING', 'IN_TRAINING', 'AWAITING_ASSESSMENT', 'QUALIFIED'] as const).map((s) => ({ key: s as string, label: STATUS[s].label }));

/** What a matrix cell can show: a record's status, or one of the states with no record behind it. */
export type CellState = OjtStatus | 'REQUIRED' | 'EXPIRING';
export const CELL: Record<CellState, { label: string; short: string; tone: Tone }> = {
  ...Object.fromEntries(STATUSES.map((s) => [s, { label: STATUS[s].label, short: STATUS[s].label, tone: STATUS[s].tone }])) as Record<OjtStatus, { label: string; short: string; tone: Tone }>,
  PREREQUISITES_PENDING: { label: 'Prerequisites pending', short: 'Prerequisites', tone: 'warn' },
  AWAITING_ASSESSMENT: { label: 'Awaiting assessment', short: 'Assessment', tone: 'info' },
  REQUIRED: { label: 'Required, not assigned', short: 'Not assigned', tone: 'warn' },
  EXPIRING: { label: 'Qualified, expires within 60 days', short: 'Expiring', tone: 'warn' },
};

export const TASK_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Draft', tone: 'warn' },
  ACTIVE: { label: 'In use', tone: 'good' },
  SUPERSEDED: { label: 'Replaced', tone: 'neutral' },
  RETIRED: { label: 'Retired', tone: 'neutral' },
};
export const KIND: Record<string, string> = { SUPERVISED: 'Supervised observation', INDEPENDENT: 'Independent demonstration' };
export const BASIS: Record<string, string> = { NAMED_TRAINER: 'Named trainer for the task', ROLE: 'Role allowed to train the task', QUALIFIED: 'Qualified for the task' };
export const TARGET: Record<string, string> = { ROLE: 'Role', DEPARTMENT: 'Department', USER: 'Person' };

// ── Types ──

export interface Progress {
  observations: number; demonstrations: number; required: { observations: number; demonstrations: number };
  awaitingAck: number; failed: number; observationsLeft: number; demonstrationsLeft: number; complete: boolean;
}
export interface Step { id: string; seq: number; text: string; critical: boolean }
export interface StepResult extends Step { ok: boolean; note: string | null }

export interface TaskRow {
  id: string; code: string; version: number; is_latest_version: boolean; status: string; status_name: string; title: string; description: string | null;
  department_id: string | null; department_name: string | null; area: string | null; gxp_critical: boolean;
  prerequisite_course_ids: string[]; prerequisite_document_ids: string[]; required_observations: number; required_demonstrations: number;
  trainer_role_ids: string[]; trainer_user_ids: string[]; validity_months: number; requal_rule: 'FULL' | 'REDUCED'; requal_observations: number; requal_demonstrations: number;
  change_summary: string | null; published_at: string | null; retired_at: string | null; retire_reason: string | null; created_at: string;
  step_count?: number; qualified_count?: number; in_progress_count?: number;
}
export interface TaskDetail extends TaskRow {
  steps: Step[];
  prerequisite_courses: { id: string; label: string }[];
  prerequisite_documents: { id: string; label: string }[];
  trainer_roles: { id: string; name: string }[];
  trainer_users: { id: string; name: string }[];
  created_by_name: string | null; published_by_name: string | null; retired_by_name: string | null;
  versions: { id: string; version: number; status: string; status_name: string; published_at: string | null; change_summary: string | null; is_latest_version: boolean }[];
  can: { edit: boolean; publish: boolean; new_version: boolean; retire: boolean; assign: boolean };
}

export interface QualificationRow {
  id: string; qualification_no: string; task_id: string; task_code: string; task_version: number; task_title: string; gxp_critical: boolean;
  user_id: string; user_name: string; department_name: string | null; supervisor_name: string | null;
  status: OjtStatus; status_name: string; cycle: number; reduced_programme: boolean; due_date: string | null; started_at: string | null;
  qualified_at: string | null; expires_at: string | null; disqualified_at: string | null; created_at: string;
  progress: Progress; overdue: boolean; days_to_expiry: number | null; required?: boolean;
}
export interface Observation {
  id: string; kind: 'SUPERVISED' | 'INDEPENDENT'; seq: number; performed_at: string; context: string; comments: string | null; result: 'PASS' | 'FAIL';
  steps: StepResult[]; trainer_id: string; trainer_name: string; trainer_basis: string; trainer_signed_at: string;
  acknowledged_at: string | null; acknowledged_by_name: string | null; trainee_comment: string | null; can_acknowledge: boolean;
}
export interface Prerequisite { kind: 'COURSE' | 'DOCUMENT'; id: string; label: string; met: boolean; note: string }
export interface QualificationDetail extends Omit<QualificationRow, 'task_title' | 'gxp_critical'> {
  is_mine: boolean; employee_id: string | null; designation: string | null; site_name: string | null;
  qualified_by_name: string | null; disqualified_by_name: string | null; created_by_name: string | null;
  previous_status: string | null; source: string; sent_for_assessment_at: string | null; assessment_comments: string | null; disqualify_reason: string | null;
  required_observations: number; required_demonstrations: number;
  task: { id: string; code: string; version: number; title: string; description: string | null; area: string | null; gxp_critical: boolean; validity_months: number; status: string; steps: Step[]; newer_version: number | null };
  prerequisites: Prerequisite[]; prerequisites_checked: boolean;
  next_kind: 'SUPERVISED' | 'INDEPENDENT' | null;
  observations: Observation[];
  moves: Move[];
  can: { record_observation: { allowed: boolean; reason: string | null }; requalify: { allowed: boolean; reason: string | null } };
  cycles: { id: string; qualification_no: string; cycle: number; status: OjtStatus; status_name: string; task_version: number; qualified_at: string | null; expires_at: string | null; disqualified_at: string | null }[];
}

export interface PendingObservation {
  id: string; kind: string; seq: number; result: 'PASS' | 'FAIL'; performed_at: string; trainer_signed_at: string; trainer_name?: string; user_name?: string; days_waiting?: number;
  qualification_id: string; qualification_no: string; task_title: string;
}
export interface MyData {
  data: QualificationRow[];
  not_assigned: { task_id: string; task_code: string; task_title: string; gxp_critical: boolean }[];
  to_acknowledge: PendingObservation[];
}
export interface QueueData { can_train: boolean; can_assess: boolean; to_record: QualificationRow[]; awaiting_acknowledgement: PendingObservation[]; to_assess: QualificationRow[] }

export interface MatrixCell { state: CellState; qualification_id: string | null; expires_at: string | null; required: boolean }
export interface MatrixData {
  tasks: { id: string; code: string; title: string; gxp_critical: boolean }[];
  people: { id: string; name: string; employee_id: string | null; department_name: string | null; role_name: string | null; required_count: number; cells: Record<string, MatrixCell> }[];
  totals: Record<string, number>;
  capped: boolean;
}
export interface Requirement { id: string; task_code: string; task_title: string | null; task_status: string | null; target_type: string; target_id: string; target_name: string; due_within_days: number | null; is_active: boolean }

export interface BoardLine { id: string; qualification_no: string; user_name: string; department_name: string | null; task_title: string; gxp_critical: boolean; status: OjtStatus; status_name: string; expires_at: string | null; due_date: string | null; sent_for_assessment_at: string | null }
export interface BoardData {
  as_of: string;
  summary: {
    total: number; qualified: number; in_training: number; not_started: number; awaiting_assessment: number; expired: number; disqualified: number;
    expiring_60d: number; expiring_30d: number; overdue: number; pending_acknowledgement: number; required_not_assigned: number; gxp_critical_not_qualified: number;
  };
  by_department: { department: string; qualified: number; in_training: number; expired: number }[];
  observations_by_month: { month: string; passed: number; failed: number }[];
  expiring: BoardLine[]; overdue: BoardLine[]; awaiting_assessment: BoardLine[];
}

export interface ListFilters { status?: string; task_code?: string; department_id?: string; expiring_days?: number; overdue?: 'true'; q?: string; page?: number; page_size?: number }
export interface QualificationList { data: QualificationRow[]; total: number; page: number; page_size: number }
export interface NamedOption { id: string; name?: string; number?: string; title?: string }

// ── Queries ──

const K = { all: ['lms-ojt'] as const };
const clean = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null));
const get = <T,>(path: string, params?: object) => api.get(`${BASE}${path}`, { params: params ? clean(params) : undefined }).then((r) => r.data as T);

export const useMyQualifications = () => useQuery<MyData>({ queryKey: [...K.all, 'my'], queryFn: () => get('/my'), retry: retryUnlessRefused });
export const useTrainerQueue = () => useQuery<QueueData>({ queryKey: [...K.all, 'queue'], queryFn: () => get('/queue'), retry: retryUnlessRefused });
export const useOjtBoard = (months: number) => useQuery<BoardData>({ queryKey: [...K.all, 'board', months], queryFn: () => get('/board', { months }), retry: retryUnlessRefused });
export const useOjtMatrix = (filters: { department_id?: string; only_involved?: 'true' }) =>
  useQuery<MatrixData>({ queryKey: [...K.all, 'matrix', filters], queryFn: () => get('/matrix', filters), placeholderData: keepPreviousData, retry: retryUnlessRefused });
export const useRequirements = (enabled = true) => useQuery<{ data: Requirement[] }>({ queryKey: [...K.all, 'requirements'], queryFn: () => get('/requirements'), enabled, retry: retryUnlessRefused });
export const useTasks = (filters: { status?: string; q?: string; department_id?: string }) =>
  useQuery<{ data: TaskRow[] }>({ queryKey: [...K.all, 'tasks', filters], queryFn: () => get('/tasks', filters), placeholderData: keepPreviousData, retry: retryUnlessRefused });
export const useTask = (id?: string | null) => useQuery<TaskDetail>({ queryKey: [...K.all, 'task', id ?? ''], queryFn: () => get(`/tasks/${id}`), enabled: !!id, retry: retryUnlessRefused });
export const useQualifications = (filters: ListFilters, enabled = true) =>
  useQuery<QualificationList>({ queryKey: [...K.all, 'list', filters], queryFn: () => get('/qualifications', filters), enabled, placeholderData: keepPreviousData, retry: retryUnlessRefused });
export const useQualification = (id?: string) => useQuery<QualificationDetail>({ queryKey: [...K.all, 'one', id ?? ''], queryFn: () => get(`/qualifications/${id}`), enabled: !!id, retry: retryUnlessRefused });
export const fetchQualificationExport = (filters: ListFilters) => get<{ data: QualificationRow[]; capped: boolean }>('/qualifications/export', { ...filters, page: undefined, page_size: undefined });
/** Options for a picker, loaded once (the lists are short: roles, departments, courses, tasks). */
export const useOptions = (kind: 'users' | 'courses' | 'documents' | 'roles' | 'departments' | 'tasks', enabled = true) =>
  useQuery<{ available: boolean; data: NamedOption[] }>({ queryKey: [...K.all, 'options', kind], queryFn: () => get(`/lookups/${kind}`), enabled, staleTime: 60_000, retry: false });

// ── Changes ──

/** One hook for every change: `path` is the address under /lms/ojt. After it, everything on-the-job is read again. */
export const useOjtAction = <T = unknown,>() => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { method: 'put' | 'post'; path: string; body?: unknown }) => api.request({ method: v.method, url: `${BASE}${v.path}`, data: v.body }).then((r) => r.data as T),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: K.all });
      qc.invalidateQueries({ queryKey: ['record'] });
    },
  });
};

export const progressText = (p: Progress) =>
  `${Math.min(p.observations, p.required.observations)}/${p.required.observations} observed${p.required.demonstrations ? ` · ${Math.min(p.demonstrations, p.required.demonstrations)}/${p.required.demonstrations} independent` : ''}`;
