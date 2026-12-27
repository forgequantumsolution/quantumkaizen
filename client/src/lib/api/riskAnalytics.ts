/**
 * Risk dashboard API client. Backend routes are mounted under /api/risk/analytics/*.
 *
 * `overview` is one payload for the whole board. `risk.read` opens it; the
 * `controls`, `reviews`, `assessments` and `registers` blocks are present only
 * when the signed-in user also holds that module's read permission, so a widget
 * is drawn only when its block arrived.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface KeyCount { key: string; count: number }
export interface NameCount { name: string; count: number }
export interface LevelRef { code: string; label: string; color: string }
export type HeatStage = 'residual' | 'initial';

export interface RiskRow {
  id: string; risk_number: string; title: string; status: string; treatment: string | null;
  score: number | null; stage: 'RESIDUAL' | 'INITIAL';
  level: (LevelRef & { acceptance: string }) | null;
  owner: string | null; has_owner: boolean; identified_at: string;
}

export interface RiskOverview {
  generated_at: string;
  period: { from: string; to: string; months: number; year: number | null };
  years: number[];
  include_closed: boolean;
  risks: {
    total: number; open: number; closed: number; by_status: KeyCount[];
    new_in_period: number; closed_in_period: number;
    /** Open risks whose current level (residual once assessed, otherwise initial) is not ACCEPTABLE in the framework. */
    above_acceptable: number; unacceptable: number;
    unscored: number; residual_assessed: number; no_owner: number; no_treatment_decision: number;
    reviews_past_due: number; reviews_due_30d: number;
    reduction: { pct: number | null; risks: number };
    by_level: (LevelRef & { order: number; acceptance: string; initial: number; residual: number; current: number })[];
    no_level: { initial: number; residual: number; current: number };
    by_treatment: KeyCount[];
    ageing: { bucket: string; count: number }[];
    monthly: { month: string; opened: number; closed: number }[];
    level_trend: { series: { level_code: string; level_label: string; color: string | null; counts: number[]; total: number }[]; snapshots: number };
    review_schedule: { month: string; reviews: number }[];
    by_category: NameCount[]; by_department: NameCount[];
    top: RiskRow[]; unattended: RiskRow[];
  };
  heatmap: {
    framework: { id: string; name: string }; total: number;
    /** False when the framework scores on more than two factors, so a cell has no single level. */
    two_axis: boolean;
    row: { key: string; label: string; levels: { rank: number; label: string }[] };
    col: { key: string; label: string; levels: { rank: number; label: string }[] };
    cells: { row: number; col: number; initial: number; residual: number; level: LevelRef | null }[];
    unscored: { initial: number; residual: number };
  } | null;
  frameworks: { id: string; name: string; open_risks: number }[];
  registers?: { id: string; name: string; number: string; count: number }[];
  controls?: {
    total: number; by_status: KeyCount[]; overdue: number; due_30d: number; awaiting_verification: number;
    effectiveness: { effective: number; ineffective: number; not_verified: number };
    overdue_list: { id: string; control_number: string; title: string; status: string; due_date: string | null; days_overdue: number; risk_id: string; risk_number: string }[];
    risks_without_controls: number; risks_without_controls_list: RiskRow[];
  };
  reviews?: {
    overdue: number; due_30d: number; completed_in_period: number; on_time_in_period: number; outcomes: KeyCount[];
    overdue_list: { id: string; due_at: string; days_overdue: number; risk_id: string; risk_number: string; title: string; status: string }[];
  };
  assessments?: {
    total: number; by_status: KeyCount[]; open: number; pending_approval: number; review_overdue: number;
    pending_list: { id: string; assessment_number: string; title: string; status: string; since: string }[];
  };
}

export interface RiskOverviewFilter {
  months: number; /** A calendar year; replaces `months`. */ year?: number;
  registerId?: string; siteId?: string; frameworkId?: string; includeClosed?: boolean;
}

export const useRiskOverview = (f: RiskOverviewFilter, enabled = true) =>
  useQuery<RiskOverview>({
    queryKey: ['risk', 'analytics', 'overview', f.year ?? f.months, f.registerId ?? null, f.siteId ?? null, f.frameworkId ?? null, !!f.includeClosed],
    queryFn: () => api.get('/risk/analytics/overview', {
      params: {
        ...(f.year ? { year: f.year } : { months: f.months }),
        registerId: f.registerId, siteId: f.siteId, frameworkId: f.frameworkId,
        ...(f.includeClosed ? { includeClosed: 'true' } : {}),
      },
    }).then((r) => r.data.data),
    enabled,
    refetchInterval: 5 * 60_000,
    placeholderData: (prev) => prev, // keep the board steady while a filter change loads
  });

export interface RiskCategoryRow {
  category_id: string | null; category_name: string; risk_count: number;
  avg_residual_score: number | null; avg_initial_score: number | null;
}

/** Mean initial and residual score per category, for the treatment-effect table. */
export const useRiskByCategory = (f: { registerId?: string; siteId?: string; includeClosed?: boolean }) =>
  useQuery<{ total: number; categories: RiskCategoryRow[] }>({
    queryKey: ['risk', 'analytics', 'by-category', f.registerId ?? null, f.siteId ?? null, !!f.includeClosed],
    // `includeClosed` is sent only when true: the endpoint coerces the text "false" to true.
    queryFn: () => api.get('/risk/analytics/by-category', { params: { registerId: f.registerId, siteId: f.siteId, ...(f.includeClosed ? { includeClosed: true } : {}) } }).then((r) => r.data.data),
    placeholderData: (prev) => prev,
  });
