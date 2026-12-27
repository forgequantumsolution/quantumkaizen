/**
 * LIMS 2.0 — Analytics & Data Review API client.
 * Backend routes are mounted under /api/lims-analytics/*.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

// ── Types ──
export interface StatusCount {
  status: string;
  count: number;
}
export interface AnalystCount {
  analyst: string;
  count: number;
}

export interface LimsDashboardKpis {
  samples_in_testing: number;
  pending_reviews: number;
  open_oos: number;
  oos_rate_30d: number;
  qc_rejects_30d: number;
  stability_due_pulls: number;
  equipment_overdue: number;
  certs_expiring_30d: number;
  coas_issued: number;
}
export interface LimsDashboard {
  samples_by_status: StatusCount[];
  kpis: LimsDashboardKpis;
}

export interface LimsTat {
  released_count: number;
  avg_tat_days: number;
  p90_tat_days: number;
  overdue_in_testing: number;
}

export interface LimsWorkload {
  by_status: StatusCount[];
  by_analyst: AnalystCount[];
  open_worklists: number;
}

export interface AuditEntry {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  reason: string | null;
  user_name: string | null;
  created_at: string;
}

export interface AuditReviewParams {
  entity_type?: string;
  action?: string;
  user?: string;
  search?: string;
  from?: string;
  to?: string;
  page?: number;
  page_size?: number;
}
export interface AuditReviewResponse {
  total: number;
  page: number;
  page_size: number;
  data: AuditEntry[];
}

const keys = {
  all: ['lims-analytics'] as const,
  dashboard: ['lims-analytics', 'dashboard'] as const,
  tat: ['lims-analytics', 'tat'] as const,
  workload: ['lims-analytics', 'workload'] as const,
  auditReview: (p: AuditReviewParams) => ['lims-analytics', 'audit-review', p] as const,
  entityTypes: ['lims-analytics', 'audit-entity-types'] as const,
};

// ── Hooks ──
export const useLimsDashboard = () =>
  useQuery<LimsDashboard>({
    queryKey: keys.dashboard,
    queryFn: () => api.get('/lims-analytics/dashboard').then((r) => r.data),
  });

export const useLimsTat = () =>
  useQuery<LimsTat>({
    queryKey: keys.tat,
    queryFn: () => api.get('/lims-analytics/tat').then((r) => r.data),
  });

export const useLimsWorkload = () =>
  useQuery<LimsWorkload>({
    queryKey: keys.workload,
    queryFn: () => api.get('/lims-analytics/workload').then((r) => r.data),
  });

export const useAuditReview = (params: AuditReviewParams = {}) =>
  useQuery<AuditReviewResponse>({
    queryKey: keys.auditReview(params),
    queryFn: () => api.get('/lims-analytics/audit-review', { params }).then((r) => r.data),
  });

export const useAuditEntityTypes = () =>
  useQuery<{ data: string[] }>({
    queryKey: keys.entityTypes,
    queryFn: () => api.get('/lims-analytics/audit-entity-types').then((r) => r.data),
  });

// ── Module overview (the LIMS dashboard) ──
// A block is missing when the signed-in user may not read that module.
type KeyCount = { key: string; count: number };
type Expiry = { expired: number; expiring_30d: number };
export interface LimsOverview {
  generated_at: string;
  period_days: number | null;
  year: number | null;
  /** Calendar years that can be chosen. */
  years: number[];
  product_id: string | null;
  /** Choices for the product filter. */
  products: { id: string; code: string; name: string }[];
  samples?: {
    by_status: KeyCount[]; open: number; awaiting_testing: number; in_testing: number; in_review: number;
    overdue: number; due_in_3_days: number;
    ageing: { bucket: string; count: number }[];
    on_time: { with_due_date: number; on_time: number; pct: number | null };
    registered_in_period: number; released_in_period: number;
    weekly: { week: string; registered: number; released: number; avg_tat_days: number | null }[];
    tat: { released: number; avg_days: number | null; p90_days: number | null };
    oldest_open: { id: string; number: string; product: string; batch_no: string | null; status: string; due_at: string | null; created_at: string }[];
  };
  testing?: { weekly_results: { week: string; pass: number; not_pass: number }[]; by_status: KeyCount[]; pending: number; in_progress: number; pending_review: number; by_analyst: { analyst: string; count: number }[]; open_worklists: number };
  oos?: {
    weekly: { week: string; opened: number; closed: number }[];
    ageing: { bucket: string; count: number }[];
    open: number; open_oos: number; open_oot: number; open_over_30_days: number; by_phase: KeyCount[];
    opened_in_period: number; closed_in_period: number; tests_completed: number; oos_tests: number; oos_rate: number | null;
    oldest_open: { id: string; code: string; title: string; kind: string; phase: string; age_days: number }[];
  };
  qc?: { points: { at: string; z: number; status: string; material: string }[]; runs: number; accept: number; warn: number; reject: number };
  batches?: {
    by_status: KeyCount[]; in_progress: number; quarantine: number; under_test: number; awaiting_release: number; released: number; rejected: number;
    retest_due_30d: number; expiring_90d: number;
    awaiting_release_list: { id: string; batch_no: string; product: string; since: string }[];
  };
  coa?: { draft: number; issued: number; revoked: number; issued_in_period: number };
  retained?: { retained: number; on_hold: number; destroyed: number; past_retention: number; retention_ends_90d: number };
  stability?: {
    pulls_by_month: { month: string; pulls: number }[];
    active_studies: number; draft_studies: number; completed_studies: number;
    pulls_overdue: number; pulls_due_30d: number; pulls_awaiting_test: number; open_excursions: number;
    next_pulls: { id: string; study_id: string; study_code: string; product: string; timepoint: string; condition: string | null; scheduled: string; overdue: boolean }[];
  };
  monitoring?: {
    weekly: { week: string; within: number; alert: number; action: number }[];
    active_points: number; open_excursions: number;
    em: { within: number; alert: number; action: number }; water: { within: number; alert: number; action: number };
    media_fills_due_30d: number; media_fills_incubating: number;
  };
  resources?: {
    reagents?: Expiry; reference_standards?: Expiry; working_standards?: Expiry & { pending_verification: number };
    solutions?: Expiry; columns?: { active: number; near_limit: number }; analyst_authorisations?: Expiry;
    equipment?: { total: number; calibration_overdue: number; calibration_due_30d: number };
  };
  compliance?: {
    last_audit_review: { reviewed_at: string; period_end: string; reviewer: string; outcome: string; days_ago: number } | null;
    formulas_awaiting_approval: number; certifications_expiring_30d: number;
  };
}

export interface LimsOverviewFilter { days: number; /** A calendar year; replaces `days`. */ year?: number; productId?: string }

export const useLimsOverview = (f: LimsOverviewFilter, enabled = true) =>
  useQuery<LimsOverview>({
    queryKey: [...keys.all, 'overview', f.year ?? f.days, f.productId ?? null],
    queryFn: () => api.get('/lims-analytics/overview', { params: f.year ? { year: f.year, product_id: f.productId } : { days: f.days, product_id: f.productId } }).then((r) => r.data),
    enabled,
    refetchInterval: 5 * 60_000,
    placeholderData: (prev) => prev, // keep the page steady while a filter change loads
  });
