/**
 * Periodic audit-trail review. Backend: /api/audit-reviews.
 * A review is signed once for a module and a period; it is never edited or deleted.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type ReviewScope = 'LIMS' | 'QMS' | 'DMS' | 'LMS' | 'WORKFLOW' | 'ADMIN' | 'SECURITY';
export type ReviewOutcome = 'NO_ISSUES' | 'ISSUES_RAISED';
export const REVIEW_SCOPE_LABELS: Record<ReviewScope, string> = {
  LIMS: 'LIMS', QMS: 'QMS', DMS: 'Documents', LMS: 'Training', WORKFLOW: 'Workflow', ADMIN: 'Administration', SECURITY: 'Security',
};

export interface ReviewStatusRow { scope: ReviewScope; reviewed_up_to: string | null; next_due_at: string | null; overdue: boolean }
export interface ReviewStatus { interval_days: number; data: ReviewStatusRow[] }

export interface AuditTrailReview {
  id: string;
  scope: ReviewScope;
  period_start: string;
  period_end: string;
  event_count: number;
  outcome: ReviewOutcome;
  findings: string | null;
  reviewer: string | null;
  signature_id: string | null;
  reviewed_at: string;
}

export interface ReviewPreview {
  scope: ReviewScope;
  period_start: string;
  period_end: string;
  event_count: number;
  by_action: { action: string; count: number }[];
  with_reason: number;
  critical: number;
  deletes: number;
}

export interface ReviewPeriod { scope: ReviewScope; period_start: string; period_end: string }
export interface ReviewBody extends ReviewPeriod {
  outcome: ReviewOutcome;
  findings?: string | null;
  credential: string;
  reason: string;
}

const keys = {
  all: ['audit-reviews'] as const,
  status: ['audit-reviews', 'status'] as const,
  list: (scope?: ReviewScope) => ['audit-reviews', 'list', scope ?? 'ALL'] as const,
  preview: (p: ReviewPeriod) => ['audit-reviews', 'preview', p] as const,
};

export const useAuditReviewStatus = (enabled = true) =>
  useQuery<ReviewStatus>({ queryKey: keys.status, queryFn: () => api.get('/audit-reviews/status').then((r) => r.data), enabled });

export const useAuditReviews = (scope?: ReviewScope, enabled = true) =>
  useQuery<{ data: AuditTrailReview[] }>({ queryKey: keys.list(scope), queryFn: () => api.get('/audit-reviews', { params: { scope } }).then((r) => r.data), enabled });

/** Counts for the period about to be signed. Not cached for long: the trail keeps growing. */
export const useAuditReviewPreview = (p: ReviewPeriod | null) =>
  useQuery<ReviewPreview>({
    queryKey: keys.preview(p ?? { scope: 'LIMS', period_start: '', period_end: '' }),
    queryFn: () => api.get('/audit-reviews/preview', { params: p }).then((r) => r.data),
    enabled: !!p,
    retry: false,
    staleTime: 0,
  });

export const useSignAuditReview = () => {
  const qc = useQueryClient();
  return useMutation<AuditTrailReview, unknown, ReviewBody>({
    mutationFn: (b) => api.post('/audit-reviews', b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};
