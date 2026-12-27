/**
 * Supplier qualification API client. Backend: /api/supplier-quality/* (module `supplier`).
 * Types mirror the server's snake_case payloads; hooks are TanStack Query.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const BASE = '/supplier-quality';

// ─── Vocabulary ───────────────────────────────────────────────────────────────

export type AslStatus = 'PENDING' | 'APPROVED' | 'CONDITIONAL' | 'SUSPENDED' | 'DISQUALIFIED';
export type OverallStatus = AslStatus | 'NOT_LISTED';
export type RiskClass = 'CRITICAL' | 'MAJOR' | 'MINOR';
export type DueState = 'OVERDUE' | 'DUE_SOON' | 'NOT_DUE';
export type ScarStatus = 'OPEN' | 'RESPONSE_RECEIVED' | 'VERIFICATION' | 'CLOSED' | 'CANCELLED';
export type StepStatus = 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'NOT_APPLICABLE';
export type QualificationStatus = 'IN_PROGRESS' | 'APPROVED' | 'CONDITIONAL' | 'REJECTED' | 'CANCELLED';
export interface Signature { reason: string; credential: string }
export interface KeyCount { key: string; count: number }
export interface Page<T> { data: T[]; total: number; page: number; page_size: number }

// ─── Types ────────────────────────────────────────────────────────────────────

export interface SupplierRow {
  id: string; code: string; name: string; country: string | null; is_active: boolean;
  supplier_type: string | null; risk_class: RiskClass | null; owner_name: string | null;
  status: OverallStatus; listings: number; listings_suspended: number;
  next_requalification_at: string | null; requalification_state: DueState;
  certificate_flag: 'EXPIRED' | 'EXPIRING' | null;
  scars_open: number; scars_overdue: number;
  score: number | null; grade: string | null; score_period: string | null;
  needs_attention: boolean;
}
export interface SupplierList extends Page<SupplierRow> { by_status: KeyCount[]; needs_attention: number }

export interface Profile {
  supplier_type: string | null; risk_class: RiskClass | null; risk_reasoning: string | null; regulatory_notes: string | null;
  website: string | null; phone: string | null; owner_id: string | null; owner_name: string | null; site_id: string | null; last_qualified_at: string | null;
}
export interface SupplierSite { id: string; name: string; site_type: string; address_line: string | null; city: string | null; state: string | null; country: string | null; postal_code: string | null; licence_no: string | null; is_active: boolean }
export interface SupplierContact { id: string; name: string; role: string | null; email: string | null; phone: string | null; is_primary: boolean; is_active: boolean }
export interface SupplierMaterial { id: string; material_code: string; material_name: string; category: string; product_id: string | null; supplier_site_id: string | null; specification: string | null; is_active: boolean }
export interface Certificate {
  id: string; cert_type: string; title: string | null; certificate_no: string | null; issued_by: string | null; issue_date: string | null; expiry_date: string | null;
  supplier_site_id: string | null; document_ref: string | null; notes: string | null; is_active: boolean; withdrawn_reason: string | null;
  state: 'VALID' | 'EXPIRING' | 'EXPIRED' | 'NO_EXPIRY' | 'WITHDRAWN'; days_left: number | null; last_notice_days: number | null; last_notice_at: string | null;
}
export interface Agreement { id: string; agreement_no: string | null; title: string; version: string; status: string; effective_date: string | null; review_due_date: string | null; document_ref: string | null; notes: string | null; review_state: DueState }
export interface AslEntry {
  id: string; supplier_id: string; supplier_code: string; supplier_name: string; supplier_country: string | null; supplier_type: string | null; risk_class: RiskClass | null;
  material_id: string; material_code: string; material_name: string; material_category: string;
  site_id: string | null; site_name: string | null; status: AslStatus; effective_date: string | null; conditions: string | null;
  next_requalification_at: string | null; requalification_state: DueState; qualification_id: string | null;
  last_decision_at: string | null; last_decision_by: string | null; last_decision_reason: string | null; updated_at: string;
}
export interface QualificationSummary { id: string; qual_no: string; type: string; status: QualificationStatus; risk_class: string; created_at: string; decided_at: string | null; decided_by: string | null }
export interface SupplierDetail {
  id: string; code: string; name: string; contact_name: string | null; email: string | null; country: string | null; is_active: boolean; risk_tier: string | null;
  profile: Profile; status: OverallStatus;
  sites: SupplierSite[]; contacts: SupplierContact[]; materials: SupplierMaterial[]; approvals: AslEntry[]; certificates: Certificate[]; agreements: Agreement[];
  qualifications: QualificationSummary[];
  summary: { certificate_flag: 'EXPIRED' | 'EXPIRING' | null; scars_open: number; scars_overdue: number; requalification_overdue: number; requalification_due: number };
}

export interface TrialBatch { batch_no: string; result: 'PASS' | 'FAIL' | 'PENDING'; note?: string | null }
export interface QualificationStep {
  id: string; step_key: string; label: string; sequence: number; required: boolean; status: StepStatus; result: 'PASS' | 'FAIL' | null;
  owner_id: string | null; owner_name: string | null; due_date: string | null; overdue: boolean; completed_at: string | null; completed_by: string | null; evidence_note: string | null;
  audit_register_id: string | null; audit_number: string | null; audit_title: string | null; audit_status: string | null; trial_batches: TrialBatch[];
}
export interface Qualification {
  id: string; qual_no: string; supplier_id: string; supplier_code: string; supplier_name: string; type: string; risk_class: string; scope: string | null;
  status: QualificationStatus; conditions: string | null; decision_reason: string | null; decided_at: string | null; decided_by: string | null; created_at: string;
  steps: QualificationStep[]; blockers: { APPROVED: string[]; CONDITIONAL: string[] };
}

export interface FindingTally { critical: number; major: number; minor: number; observation: number; open: number; total: number }
export interface LinkedAudit {
  link_id: string; audit_register_id: string; note: string | null; linked_at: string; found: boolean;
  register_number: string | null; title: string | null; status: string | null; audit_type: string | null; planned_date: string | null; auditor: string | null;
  program_status: string | null; completed_at: string | null; score: number | null; findings: FindingTally;
}
export interface LinkedAudits { data: LinkedAudit[]; totals: FindingTally & { audits: number } }
export interface AuditOption { id: string; register_number: string; title: string; audit_type: string; status: string; planned_date: string }

export interface Scar {
  id: string; scar_no: string; supplier_id: string; supplier_code: string; supplier_name: string;
  material_id: string | null; material_code: string | null; material_name: string | null; site_id: string | null; site_name: string | null;
  source: string; source_ref: string | null; title: string; description: string; severity: string; status: ScarStatus;
  owner_id: string | null; owner_name: string | null; issued_at: string; due_date: string; overdue: boolean; days_left: number | null;
  response_received_at: string | null; root_cause: string | null; corrective_action: string | null; preventive_action: string | null;
  response_review: string | null; verification_note: string | null; verified_at: string | null; verified_by: string | null;
  closed_at: string | null; closed_by: string | null; cancel_reason: string | null;
  capa_ticket_id: string | null; capa_ticket_number: string | null; next_statuses: ScarStatus[]; created_at: string; updated_at: string;
}
export interface ScarList extends Page<Scar> { counts: { all: number; open: number; overdue: number; by_status: KeyCount[] } }

export interface ScoreWeights { quality: number; delivery: number; complaints: number; scar: number; audit: number }
export interface ScoreFigures {
  lots_received: number | null; lots_rejected: number | null; complaints: number | null; scars_open: number | null; scars_overdue: number | null;
  audit_findings_critical: number | null; audit_findings_major: number | null; audit_findings_minor: number | null; deliveries_total: number | null; deliveries_on_time: number | null;
}
export interface Scorecard extends ScoreFigures {
  id: string; period_label: string; period_start: string; period_end: string; rejection_rate: number | null; on_time_rate: number | null;
  sources: Record<string, string>; weights: ScoreWeights | null; components: Record<keyof ScoreWeights, number | null> | null;
  score: number | null; grade: string | null; notes: string | null; updated_at: string;
}
export interface Scorecards { data: Scorecard[]; weights: ScoreWeights; current_period: { label: string; start: string; end: string } }
export interface ScoreSuggestion extends ScoreFigures { sources: Record<string, string>; audits_in_period: string[] }

export interface HistoryRow { id: string; record: string; label: string | null; action: string; field: string | null; old_value: string | null; new_value: string | null; reason: string | null; signed: boolean; user_name: string; at: string }

export interface Config {
  requal_years: Record<RiskClass, number>; score_weights: ScoreWeights; cert_notice_days: number[];
  defaults: { requal_years: Record<RiskClass, number>; score_weights: ScoreWeights; cert_notice_days: number[] };
}
export interface Options { users: { id: string; name: string }[]; sites: { id: string; code: string; name: string }[]; products: { id: string; code: string; name: string }[]; all_sites: boolean }

export interface Requalification extends AslEntry { days_left: number; qualification_in_progress: string | null }

export interface Dashboard {
  generated_at: string; months: number;
  suppliers: { total: number; active: number; no_risk_class: number; by_status_and_risk: ({ status: OverallStatus } & Record<RiskClass | 'NONE', number>)[] };
  listings: { total: number; approved: number; conditional: number; suspended: number; pending: number; disqualified: number };
  certificates: { expiring: number; expired: number; notice_days: number[]; list: { id: string; supplier_id: string; supplier_name: string; cert_type: string; certificate_no: string | null; expiry_date: string; days_left: number; state: 'EXPIRING' | 'EXPIRED' }[] };
  requalification: { due: number; overdue: number; list: { id: string; supplier_id: string; supplier_name: string; material: string; status: AslStatus; due_at: string; days_left: number; state: DueState }[] };
  scars: {
    open: number; overdue: number; awaiting_response: number; awaiting_review: number; awaiting_verification: number;
    by_month: { month: string; raised: number; closed: number }[];
    open_list: { id: string; scar_no: string; supplier_id: string; supplier_name: string; title: string; status: ScarStatus; severity: string; due_date: string; days_left: number; owner_name: string | null }[];
  };
  agreements: { review_overdue: number; list: { id: string; supplier_id: string; supplier_name: string; title: string; version: string; review_due_date: string; days_left: number }[] };
  qualifications: { in_progress: number; list: { id: string; qual_no: string; supplier_id: string; supplier_name: string; type: string; started_at: string; steps_done: number; steps_required: number; steps_overdue: number }[] };
  scores: { scored: number; average: number | null; distribution: { band: string; count: number }[]; lowest: { supplier_id: string; supplier_name: string; score: number; grade: string | null; period_label: string }[] };
}

// ─── Errors ───────────────────────────────────────────────────────────────────

type ApiError = { response?: { status?: number; data?: { error?: { message?: string; details?: unknown }; message?: string } } };
/** The server's own sentence for an error, or a plain fallback. Field errors from validation are appended. */
export const errorText = (e: unknown, fallback = 'Something went wrong. Try again.'): string => {
  const data = (e as ApiError)?.response?.data;
  const msg = data?.error?.message ?? data?.message;
  const details = data?.error?.details;
  if (msg === 'Validation failed' && details && typeof details === 'object') {
    const first = Object.values(details as Record<string, string[] | undefined>).flat().filter(Boolean)[0];
    if (first) return String(first);
  }
  return msg ?? fallback;
};
/** True when the module's tables are not there yet (the server answers 503). */
export const isNotSetUp = (e: unknown): boolean => (e as ApiError)?.response?.status === 503;

// ─── Queries ──────────────────────────────────────────────────────────────────

const key = (...parts: unknown[]) => ['supplier-quality', ...parts];
const get = <T>(url: string, params?: object) => api.get<T>(`${BASE}${url}`, { params }).then((r) => r.data);
/** A 503 ("not set up") or 403 will not get better by asking again. */
const retry = (count: number, e: unknown) => { const s = (e as ApiError)?.response?.status; return s !== 503 && s !== 403 && s !== 404 && count < 1; };

export const useDashboard = (params: { months: number; site_id?: string }) => useQuery({ queryKey: key('dashboard', params), queryFn: () => get<Dashboard>('/dashboard', params), retry });
export const useConfig = (enabled = true) => useQuery({ queryKey: key('config'), queryFn: () => get<Config>('/config'), enabled, retry });
export const useOptions = (enabled = true) => useQuery({ queryKey: key('options'), queryFn: () => get<Options>('/options'), enabled, staleTime: 5 * 60_000, retry });
export const useSuppliers = (params: object) => useQuery({ queryKey: key('suppliers', params), queryFn: () => get<SupplierList>('/suppliers', params), retry, placeholderData: (prev) => prev });
export const useSupplier = (id?: string) => useQuery({ queryKey: key('supplier', id), queryFn: () => get<SupplierDetail>(`/suppliers/${id}`), enabled: !!id, retry });
export const useAsl = (params: object) => useQuery({ queryKey: key('asl', params), queryFn: () => get<Page<AslEntry> & { by_status: KeyCount[] }>('/asl', params), retry, placeholderData: (prev) => prev });
/** One-off read of the list, for the CSV export (up to 500 lines). */
export const fetchAsl = (params: object) => get<Page<AslEntry> & { by_status: KeyCount[] }>('/asl', params);
export const useRequalifications = (params: { days: number; site_id?: string }) => useQuery({ queryKey: key('requalifications', params), queryFn: () => get<{ data: Requalification[]; overdue: number; due: number; horizon_days: number }>('/requalifications', params), retry });
export const useQualification = (id?: string | null) => useQuery({ queryKey: key('qualification', id), queryFn: () => get<Qualification>(`/qualifications/${id}`), enabled: !!id, retry });
export const useLinkedAudits = (supplierId?: string, enabled = true) => useQuery({ queryKey: key('audits', supplierId), queryFn: () => get<LinkedAudits>(`/suppliers/${supplierId}/audits`), enabled: !!supplierId && enabled, retry });
export const useAuditOptions = (search: string, enabled: boolean) => useQuery({ queryKey: key('audit-options', search), queryFn: () => get<AuditOption[]>('/audit-options', { search: search || undefined }), enabled, retry });
export const useScars = (params: object, enabled = true) => useQuery({ queryKey: key('scars', params), queryFn: () => get<ScarList>('/scars', params), enabled, retry, placeholderData: (prev) => prev });
export const useScar = (id?: string) => useQuery({ queryKey: key('scar', id), queryFn: () => get<Scar>(`/scars/${id}`), enabled: !!id, retry });
export const useScorecards = (supplierId?: string, enabled = true) => useQuery({ queryKey: key('scorecards', supplierId), queryFn: () => get<Scorecards>(`/suppliers/${supplierId}/scorecards`), enabled: !!supplierId && enabled, retry });
export const useHistory = (supplierId?: string, enabled = true) => useQuery({ queryKey: key('history', supplierId), queryFn: () => get<{ data: HistoryRow[]; limit: number }>(`/suppliers/${supplierId}/history`), enabled: !!supplierId && enabled, retry });
export const suggestScorecard = (supplierId: string, from: string, to: string) => get<ScoreSuggestion>(`/suppliers/${supplierId}/scorecards/suggest`, { from, to });

// ─── Mutations ────────────────────────────────────────────────────────────────
// Every change refreshes the whole module's cache: the board, the lists and the
// record pages all count the same rows, and the volumes are small.

type Body = Record<string, unknown>;
function useChange<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: key() }) });
}
const post = (url: string, body?: Body) => api.post(`${BASE}${url}`, body).then((r) => r.data);
const put = (url: string, body?: Body) => api.put(`${BASE}${url}`, body).then((r) => r.data);

export const useCreateSupplier = () => useChange((body: Body) => post('/suppliers', body) as Promise<SupplierDetail>);
export const useUpdateProfile = (id: string) => useChange((body: Body) => put(`/suppliers/${id}/profile`, body));
export type ChildKind = 'sites' | 'contacts' | 'materials' | 'certificates' | 'agreements';
/** Add (no childId) or edit a site, contact, material, certificate or agreement of a supplier. */
export const useSaveChild = (supplierId: string, kind: ChildKind) =>
  useChange(({ childId, body }: { childId?: string; body: Body }) => (childId ? put(`/suppliers/${supplierId}/${kind}/${childId}`, body) : post(`/suppliers/${supplierId}/${kind}`, body)));
export const useLinkAudit = (supplierId: string) => useChange((body: Body) => post(`/suppliers/${supplierId}/audits`, body));
export const useUnlinkAudit = (supplierId: string) => useChange((linkId: string) => api.delete(`${BASE}/suppliers/${supplierId}/audits/${linkId}`).then((r) => r.data));
export const useCreateAslEntry = () => useChange((body: Body) => post('/asl', body));
export const useAslTransition = () => useChange(({ id, body }: { id: string; body: Body }) => post(`/asl/${id}/transition`, body));
export const useStartQualification = (supplierId: string) => useChange((body: Body) => post(`/suppliers/${supplierId}/qualifications`, body) as Promise<Qualification>);
export const useUpdateStep = (qualificationId: string) => useChange(({ stepId, body }: { stepId: string; body: Body }) => put(`/qualifications/${qualificationId}/steps/${stepId}`, body));
export const useDecideQualification = (qualificationId: string) => useChange((body: Body) => post(`/qualifications/${qualificationId}/decide`, body));
export const useCancelQualification = (qualificationId: string) => useChange((body: Body) => post(`/qualifications/${qualificationId}/cancel`, body));
export const useCreateScar = () => useChange((body: Body) => post('/scars', body) as Promise<Scar>);
export const useUpdateScar = (id: string) => useChange((body: Body) => put(`/scars/${id}`, body));
export const useScarTransition = (id: string) => useChange((body: Body) => post(`/scars/${id}/transition`, body));
export const useSaveScorecard = (supplierId: string) => useChange((body: Body) => post(`/suppliers/${supplierId}/scorecards`, body));
export const useUpdateConfig = () => useChange((body: Body) => put('/config', body));
