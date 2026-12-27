// Market complaints: types and TanStack Query hooks. Backend: /api/complaints.
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { retryUnlessRefused, type LinkedRecord, type Move } from '@/components/record/recordApi';
import type { Tone } from '@/components/record/RecordParts';

export const STATUSES = ['RECEIVED', 'CLASSIFIED', 'UNDER_INVESTIGATION', 'INVESTIGATED', 'RESPONDED', 'CLOSED', 'CANCELLED'] as const;
export type ComplaintStatus = (typeof STATUSES)[number];
export const STATUS: Record<ComplaintStatus, { label: string; tone: Tone }> = {
  RECEIVED: { label: 'Received', tone: 'info' },
  CLASSIFIED: { label: 'Classified', tone: 'info' },
  UNDER_INVESTIGATION: { label: 'Under investigation', tone: 'warn' },
  INVESTIGATED: { label: 'Investigation complete', tone: 'info' },
  RESPONDED: { label: 'Response sent', tone: 'info' },
  CLOSED: { label: 'Closed', tone: 'good' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};
/** The stages shown on the stepper, in order. */
export const STAGES = STATUSES.filter((s) => s !== 'CANCELLED').map((s) => ({ key: s as string, label: STATUS[s].label }));

export const SOURCES = ['CUSTOMER', 'PATIENT', 'HEALTHCARE_PROFESSIONAL', 'DISTRIBUTOR', 'AUTHORITY'] as const;
export const CHANNELS = ['PHONE', 'EMAIL', 'LETTER', 'WEB', 'IN_PERSON', 'OTHER'] as const;
export const SEVERITIES = ['CRITICAL', 'MAJOR', 'MINOR'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_TONE: Record<Severity, Tone> = { CRITICAL: 'bad', MAJOR: 'warn', MINOR: 'neutral' };
export const CATEGORIES = ['QUALITY_DEFECT', 'ADVERSE_EVENT', 'COUNTERFEIT_SUSPECT', 'PACKAGING', 'SERVICE'] as const;
export const CATEGORY_LABEL: Record<string, string> = {
  QUALITY_DEFECT: 'Quality defect', ADVERSE_EVENT: 'Adverse event', COUNTERFEIT_SUSPECT: 'Suspected counterfeit', PACKAGING: 'Packaging', SERVICE: 'Service', NOT_SET: 'Not classified',
};
export const SOURCE_LABEL: Record<string, string> = { HEALTHCARE_PROFESSIONAL: 'Healthcare professional' };
export const BATCH_RECORD_REVIEWS = ['NO_ANOMALY', 'ANOMALY_FOUND', 'NOT_APPLICABLE'] as const;
export const BATCH_RECORD_LABEL: Record<string, string> = { NO_ANOMALY: 'Reviewed, no anomaly', ANOMALY_FOUND: 'Reviewed, anomaly found', NOT_APPLICABLE: 'Not applicable' };
export const RETAINED_RESULTS = ['CONFORMS', 'DOES_NOT_CONFORM', 'NOT_AVAILABLE', 'NOT_APPLICABLE'] as const;
export const RETAINED_LABEL: Record<string, string> = { CONFORMS: 'Checked, conforms', DOES_NOT_CONFORM: 'Checked, does not conform', NOT_AVAILABLE: 'No retained sample available', NOT_APPLICABLE: 'Not applicable' };
export const JUSTIFIED = ['JUSTIFIED', 'NOT_JUSTIFIED', 'INCONCLUSIVE'] as const;
export const JUSTIFIED_LABEL: Record<string, string> = { JUSTIFIED: 'Justified', NOT_JUSTIFIED: 'Not justified', INCONCLUSIVE: 'Inconclusive' };

export interface Overdue { ack: boolean; investigation: boolean; report: boolean; any: boolean }

export interface Complaint {
  id: string; complaint_no: string; site_id: string | null; site_name: string | null; status: ComplaintStatus; status_name: string;
  received_at: string; source: string; channel: string | null;
  reporter_name: string | null; reporter_organisation: string | null; reporter_email: string | null; reporter_phone: string | null; country: string | null;
  product_id: string | null; product_name: string; strength: string | null; pack_size: string | null; batch_id: string | null; batch_no: string | null; expiry_date: string | null;
  description: string; sample_available: boolean; sample_received_at: string | null;
  severity: Severity | null; category: string | null; defect_type: string | null; classified_at: string | null;
  ack_due_at: string | null; acknowledged_at: string | null; ack_method: string | null; ack_notes: string | null;
  investigation_due_at: string | null; owner_id: string | null; owner_name: string | null;
  batch_record_review: string | null; batch_record_notes: string | null; retained_sample_id: string | null; retained_sample_result: string | null; retained_sample_notes: string | null;
  lab_reference: string | null; root_cause: string | null; root_cause_category: string | null; justified: string | null; investigation_summary: string | null; investigation_completed_at: string | null;
  other_batches_affected: boolean | null; other_markets_affected: boolean | null; impact_assessment: string | null;
  reportable: boolean | null; report_authority: string | null; report_deadline: string | null; report_submitted_at: string | null; report_reference: string | null;
  reportability_notes: string | null; reportability_decided_at: string | null;
  responded_at: string | null; response_summary: string | null;
  closed_at: string | null; closure_summary: string | null; cancel_reason: string | null; reopened_at: string | null; reopen_reason: string | null; reopen_count: number;
  is_repeat: boolean; repeat_same_batch: string[]; repeat_same_defect: string[];
  created_at: string; updated_at: string;
  overdue: Overdue;
}

export type Section = 'intake' | 'classification' | 'acknowledgement' | 'investigation' | 'reportability' | 'response' | 'links';

export interface ComplaintDetail extends Complaint {
  created_by_name: string | null; classified_by_name: string | null; acknowledged_by_name: string | null; investigation_completed_by_name: string | null;
  reportability_decided_by_name: string | null; responded_by_name: string | null; closed_by_name: string | null;
  moves: Move[];
  editable: Record<Section, boolean>;
  due_rules: { ack_working_days: number; investigation_days: Record<Severity, number> };
  links: LinkedRecord[];
  repeats: { id: string; complaint_no: string; received_at: string; status: ComplaintStatus; category: string | null; batch_no: string | null; same_batch: boolean; same_defect: boolean }[];
}

export interface ComplaintList { data: Complaint[]; total: number; page: number; page_size: number; counts: Record<string, number> }
export interface ListFilters {
  status?: string; severity?: string; category?: string; source?: string; q?: string; site_id?: string; owner_id?: string; batch_no?: string;
  repeat?: 'true' | 'false'; reportable?: 'true' | 'false'; page?: number; page_size?: number;
}

export interface Named { name: string; count: number }
export interface WorkItem { id: string; complaint_no: string; product_name: string; batch_no: string | null; severity: Severity | null; status: ComplaintStatus; status_name: string; owner_name: string | null; task: string; due_at: string; late: boolean }
export interface ComplaintOverview {
  generated_at: string; months: number;
  kpis: {
    open: number; critical_open: number; overdue_acknowledgement: number; overdue_investigation: number; reports_pending: number; reports_overdue: number;
    received_in_period: number; closed_in_period: number; repeats_in_period: number; avg_days_to_close: number | null; justified_pct: number | null;
  };
  by_month: { month: string; received: number; closed: number }[];
  by_status: Named[]; by_severity: Named[]; by_category: Named[]; by_product: Named[]; by_market: Named[];
  worklist: WorkItem[];
}

export interface ProductOption { id: string; code: string; name: string; strength: string | null; dosage_form: string | null; markets: string | null }
export interface BatchOption { id: string; batch_no: string; product_id: string; product_name: string; strength: string | null; mfg_date: string; exp_date: string; size: number; unit: string; status: string; markets: string | null }
export interface RetainedOption { id: string; code: string; qty_remaining: number; unit: string; status: string; retain_until: string }
export interface UserOption { id: string; name: string; department: string | null }

const K = {
  all: ['complaints'] as const,
  list: (f: ListFilters) => ['complaints', 'list', f] as const,
  one: (id: string) => ['complaints', 'one', id] as const,
  overview: (months: number, site?: string) => ['complaints', 'overview', months, site ?? ''] as const,
};
const clean = (o: object) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null));

export const useComplaints = (filters: ListFilters) =>
  useQuery<ComplaintList>({ queryKey: K.list(filters), queryFn: () => api.get('/complaints', { params: clean(filters) }).then((r) => r.data), placeholderData: keepPreviousData, retry: retryUnlessRefused });

export const useComplaint = (id?: string) =>
  useQuery<ComplaintDetail>({ queryKey: K.one(id ?? ''), queryFn: () => api.get(`/complaints/${id}`).then((r) => r.data), enabled: !!id, retry: retryUnlessRefused });

export const useComplaintOverview = (months: number, siteId?: string) =>
  useQuery<ComplaintOverview>({ queryKey: K.overview(months, siteId), queryFn: () => api.get('/complaints/analytics/overview', { params: clean({ months, site_id: siteId }) }).then((r) => r.data), retry: retryUnlessRefused });

/** Every row under the filters, for the export. The server records the export in the audit trail. */
export const fetchComplaintExport = (filters: ListFilters) =>
  api.get('/complaints/export', { params: clean({ ...filters, page: undefined, page_size: undefined }) }).then((r) => r.data as { data: Complaint[]; capped: boolean });

/** After any change: the record, the lists, the board, and the record's history and signatures. */
const useAfterChange = () => {
  const qc = useQueryClient();
  return (d?: ComplaintDetail) => {
    if (d?.id) qc.setQueryData(K.one(d.id), d);
    qc.invalidateQueries({ queryKey: K.all });
    qc.invalidateQueries({ queryKey: ['record'] });
  };
};

export const useCreateComplaint = () => {
  const after = useAfterChange();
  return useMutation({ mutationFn: (body: Record<string, unknown>) => api.post('/complaints', body).then((r) => r.data as ComplaintDetail), onSuccess: after });
};

/** One hook for every change to a complaint: `path` is the part after the id ('' for the intake details). */
export const useComplaintAction = (id: string) => {
  const after = useAfterChange();
  return useMutation({
    mutationFn: (v: { method: 'put' | 'post' | 'delete'; path: string; body?: unknown }) =>
      api.request({ method: v.method, url: `/complaints/${id}${v.path}`, data: v.body }).then((r) => r.data as ComplaintDetail),
    onSuccess: after,
  });
};
