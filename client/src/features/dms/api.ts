/**
 * DMS document control — API client: document types, controlled copies, print
 * control, change requests, distribution and effectivity.
 * Backend: /api/dms (backend/src/modules/dms/dms-control.routes.ts).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { DocumentType } from '@/lib/api/dms';

// ─────────────────────────── Errors ───────────────────────────

type ApiError = { response?: { status?: number; data?: { error?: { message?: string; details?: unknown } } } };

/** The message the server sent with a refused request, including the first field error of a failed validation. */
export const errorText = (e: unknown, fallback = 'The action could not be completed.'): string => {
  const err = (e as ApiError)?.response?.data?.error;
  const details = err?.details;
  if (err?.message === 'Validation failed' && details && typeof details === 'object') {
    const first = Object.values(details as Record<string, string[]>).flat()[0];
    if (first) return String(first);
  }
  return err?.message ?? fallback;
};

/** True when the server says the document-control tables are not in the database yet. */
export const isNotSetUp = (e: unknown): boolean => (e as ApiError)?.response?.status === 503;

// ─────────────────────────── Types ───────────────────────────

export interface DocTypeConfig {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: DocumentType;
  number_prefix: string;
  number_per_year: boolean;
  number_pad: number;
  number_example: string;
  review_period_days: number;
  approver_role_ids: string[];
  approver_roles: { id: string; name: string }[];
  training_required: boolean;
  has_template: boolean;
  template_content_type: 'EDITOR' | 'FILE' | null;
  template_file_name: string | null;
  template_file_mime: string | null;
  template_file_size: number | null;
  is_active: boolean;
  template_content?: string | null;
  template_file_data?: string | null;
}

export interface DocTypeBody {
  code?: string;
  name?: string;
  description?: string | null;
  category?: DocumentType;
  number_prefix?: string;
  number_per_year?: boolean;
  number_pad?: number;
  review_period_days?: number;
  approver_role_ids?: string[];
  training_required?: boolean;
  is_active?: boolean;
  template_content_type?: 'EDITOR' | 'FILE' | null;
  template_content?: string | null;
  template_file_name?: string | null;
  template_file_mime?: string | null;
  template_file_size?: number | null;
  template_file_data?: string | null;
}

export type CopyStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'ISSUED' | 'RETRIEVAL_DUE' | 'RETRIEVED' | 'DESTROYED';

export interface ControlledCopy {
  id: string;
  document_id: string;
  doc_number: string | null;
  doc_title: string | null;
  version_id: string;
  version_label: string;
  copy_number: number | null;
  status: CopyStatus;
  overdue: boolean;
  holder_user_id: string | null;
  holder_name: string;
  location: string;
  purpose: string | null;
  requested_by: string | null;
  requested_at: string;
  approved_by: string | null;
  approved_at: string | null;
  rejected_reason: string | null;
  issued_by: string | null;
  issued_at: string | null;
  retrieval_due_at: string | null;
  retrieval_flagged_at: string | null;
  retrieval_reason: string | null;
  closed_by: string | null;
  closed_at: string | null;
  destruction_method: string | null;
  destruction_witness: string | null;
  closure_note: string | null;
}

export interface CopyTotals {
  issued: number; outstanding: number; retrieval_due: number; overdue: number; retrieved: number; destroyed: number; pending: number; balanced: boolean;
}
export interface Reconciliation {
  items: (CopyTotals & { document_id: string; doc_number: string | null; title: string | null; document_status: string | null })[];
  totals: CopyTotals;
}
export type CopyView = 'outstanding' | 'overdue' | 'pending' | 'closed';

export type DcrStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'IMPLEMENTED';
export type DcrChangeType = 'ADMINISTRATIVE' | 'MINOR' | 'MAJOR' | 'REGULATORY' | 'CORRECTIVE';

export interface DcrItem {
  id: string;
  document_id: string;
  doc_number: string | null;
  title: string | null;
  document_status: string | null;
  change_description: string | null;
  revision_version_id: string | null;
  revision_version_label: string | null;
  revision_opened_at: string | null;
  implemented_at: string | null;
}

export interface ChangeRequest {
  id: string;
  dcr_number: string;
  title: string;
  reason: string;
  change_type: DcrChangeType;
  description: string | null;
  status: DcrStatus;
  ticket: { id: string; number: string; title: string } | null;
  requested_by_id: string | null;
  requested_by: string | null;
  submitted_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  implemented_at: string | null;
  created_at: string;
  items: DcrItem[];
  /** Only on the answer to an approval: documents whose revision could not be opened. */
  revision_failures?: string[];
}

export interface DcrBody {
  title: string;
  reason: string;
  change_type: DcrChangeType;
  description?: string | null;
  ticket_id?: string | null;
  items: { document_id: string; change_description?: string | null }[];
}

export type VersionStatus = 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'EFFECTIVE' | 'SUPERSEDED' | 'OBSOLETE';
export type DistributionTargetType = 'DEPARTMENT' | 'ROLE' | 'SITE' | 'USER';

export interface DocumentControl {
  document_id: string;
  document_type: { id: string; code: string; name: string } | null;
  review_period_days: number | null;
  training_required: boolean;
  training_courses_linked: number;
  approver_roles: { id: string; name: string }[];
  versions: { id: string; version_label: string; status: VersionStatus; status_label: string }[];
  scheduled: { id: string; version_id: string; version_label: string; effective_at: string; scheduled_by: string | null; scheduled_at: string } | null;
  distribution: { id: string; type: DistributionTargetType; target_id: string; name: string; added_at: string }[];
  recipient_count: number;
}

export interface DistributeResult { recipients: number; reads_assigned: number; training_assigned: number; training_note: string | null }

export interface PrintLogEntry {
  id: string;
  action: 'PRINT' | 'DOWNLOAD';
  format: 'PDF' | 'IMAGE' | 'HTML' | 'ORIGINAL';
  stamped: boolean;
  version_id: string;
  version_label: string;
  version_status: VersionStatus;
  copy_id: string | null;
  copy_number: number | null;
  stamp_text: string;
  user_name: string;
  created_at: string;
}

export interface Stamp { header: string; footer: string; diagonal: string; controlled: boolean }
export interface HtmlPrint {
  format: 'HTML';
  stamp: Stamp;
  html: string;
  document: { doc_number: string; title: string; version_label: string; status: string; effective_date: string | null };
}

export interface ControlOverview {
  generated_at: string;
  copies: CopyTotals & {
    by_status: { key: CopyStatus; count: number }[];
    list: {
      id: string; document_id: string; doc_number: string | null; title: string | null; copy_number: number | null; holder_name: string; location: string;
      version_label: string; status: CopyStatus; retrieval_due_at: string | null; requested_at: string; overdue: boolean;
    }[];
  };
  change_requests: {
    open: number; awaiting_approval: number; late_days: number; awaiting_over_late_days: number; approved_not_implemented: number;
    by_status: { key: DcrStatus; count: number }[];
    list: { id: string; dcr_number: string; title: string; status: DcrStatus; change_type: DcrChangeType; since: string; age_days: number }[];
  };
  scheduled: { id: string; document_id: string; doc_number: string | null; title: string | null; version_label: string; effective_at: string }[];
  prints_30d: { total: number; printed: number; downloaded: number; not_stamped: number };
}

// ─────────────────────────── Labels ───────────────────────────

export const COPY_STATUS_LABELS: Record<CopyStatus, string> = {
  REQUESTED: 'Requested', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled',
  ISSUED: 'Issued', RETRIEVAL_DUE: 'Recalled', RETRIEVED: 'Retrieved', DESTROYED: 'Destroyed',
};
export const DCR_STATUS_LABELS: Record<DcrStatus, string> = {
  DRAFT: 'Draft', SUBMITTED: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Rejected', CANCELLED: 'Cancelled', IMPLEMENTED: 'Implemented',
};
export const DCR_TYPE_LABELS: Record<DcrChangeType, string> = {
  ADMINISTRATIVE: 'Administrative', MINOR: 'Minor', MAJOR: 'Major', REGULATORY: 'Regulatory', CORRECTIVE: 'Corrective',
};
export const TARGET_LABELS: Record<DistributionTargetType, string> = { DEPARTMENT: 'Department', ROLE: 'Role', SITE: 'Site', USER: 'Person' };

// ─────────────────────────── Keys ───────────────────────────

const k = {
  types: ['dms', 'types'] as const,
  copies: ['dms', 'copies'] as const,
  dcrs: ['dms', 'dcrs'] as const,
  control: (id: string) => ['dms', 'control', id] as const,
  printLog: (id: string) => ['dms', 'print-log', id] as const,
  overview: ['dms', 'control-overview'] as const,
};

/** A 503 means "not set up": asking again will not change the answer. */
const retry = (count: number, e: unknown) => !isNotSetUp(e) && count < 2;

// ─────────────────────────── Document types ───────────────────────────

export const useDocTypes = (includeInactive = false, enabled = true) =>
  useQuery<{ items: DocTypeConfig[] }>({
    queryKey: [...k.types, includeInactive],
    queryFn: () => api.get('/dms/document-types', { params: includeInactive ? { include_inactive: 'true' } : {} }).then((r) => r.data),
    enabled,
    retry,
  });

export const fetchDocType = (id: string): Promise<DocTypeConfig> => api.get(`/dms/document-types/${id}`).then((r) => r.data);

export const useSaveDocType = () => {
  const qc = useQueryClient();
  return useMutation<DocTypeConfig, unknown, { id?: string; body: DocTypeBody }>({
    mutationFn: ({ id, body }) => (id ? api.put(`/dms/document-types/${id}`, body) : api.post('/dms/document-types', body)).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: k.types }),
  });
};

// ─────────────────────────── Controlled copies ───────────────────────────

export interface CopyFilters { document_id?: string; view?: CopyView; search?: string }

export const useCopies = (filters: CopyFilters = {}) =>
  useQuery<{ items: ControlledCopy[] }>({
    queryKey: [...k.copies, 'list', filters],
    queryFn: () => api.get('/dms/controlled-copies', { params: filters }).then((r) => r.data),
    retry,
  });

export const useReconciliation = (enabled = true) =>
  useQuery<Reconciliation>({
    queryKey: [...k.copies, 'reconciliation'],
    queryFn: () => api.get('/dms/controlled-copies/reconciliation').then((r) => r.data),
    enabled,
    retry,
  });

const useCopyInvalidate = () => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: k.copies });
    qc.invalidateQueries({ queryKey: k.overview });
  };
};

export interface RequestCopyBody { holder_user_id?: string | null; holder_name: string; location: string; purpose?: string | null }

export const useRequestCopy = (documentId: string) => {
  const done = useCopyInvalidate();
  return useMutation<ControlledCopy, unknown, RequestCopyBody>({
    mutationFn: (body) => api.post(`/dms/documents/${documentId}/controlled-copies`, body).then((r) => r.data),
    onSuccess: done,
  });
};

export type CopyAction = 'approve' | 'reject' | 'cancel' | 'issue' | 'recall' | 'retrieve' | 'destroy';

export const useCopyAction = () => {
  const done = useCopyInvalidate();
  return useMutation<ControlledCopy, unknown, { id: string; action: CopyAction; body?: Record<string, unknown> }>({
    mutationFn: ({ id, action, body }) => api.post(`/dms/controlled-copies/${id}/${action}`, body ?? {}).then((r) => r.data),
    onSuccess: done,
  });
};

// ─────────────────────────── Print log ───────────────────────────

export const usePrintLog = (documentId: string) =>
  useQuery<{ items: PrintLogEntry[] }>({
    queryKey: k.printLog(documentId),
    queryFn: () => api.get(`/dms/documents/${documentId}/print-log`).then((r) => r.data),
    retry,
  });

export const printLogKey = k.printLog;

// ─────────────────────────── Change requests ───────────────────────────

export interface DcrFilters { status?: DcrStatus; open?: 'true' | 'false'; document_id?: string; search?: string }

export const useChangeRequests = (filters: DcrFilters = {}) =>
  useQuery<{ items: ChangeRequest[] }>({
    queryKey: [...k.dcrs, 'list', filters],
    queryFn: () => api.get('/dms/change-requests', { params: filters }).then((r) => r.data),
    retry,
  });

const useDcrInvalidate = () => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: k.dcrs });
    qc.invalidateQueries({ queryKey: k.overview });
    // Approval opens revisions, so documents change too.
    qc.invalidateQueries({ queryKey: ['dms', 'documents'] });
  };
};

export const useSaveDcr = () => {
  const done = useDcrInvalidate();
  return useMutation<ChangeRequest, unknown, { id?: string; body: DcrBody }>({
    mutationFn: ({ id, body }) => (id ? api.put(`/dms/change-requests/${id}`, body) : api.post('/dms/change-requests', body)).then((r) => r.data),
    onSuccess: done,
  });
};

export type DcrAction = 'submit' | 'approve' | 'reject' | 'cancel';

export const useDcrAction = () => {
  const done = useDcrInvalidate();
  return useMutation<ChangeRequest, unknown, { id: string; action: DcrAction; body?: Record<string, unknown> }>({
    mutationFn: ({ id, action, body }) => api.post(`/dms/change-requests/${id}/${action}`, body ?? {}).then((r) => r.data),
    onSuccess: done,
  });
};

// ─────────────────────────── Distribution and effectivity ───────────────────────────

export const useDocumentControl = (documentId: string | undefined) =>
  useQuery<DocumentControl>({
    queryKey: k.control(documentId ?? ''),
    queryFn: () => api.get(`/dms/documents/${documentId}/control`).then((r) => r.data),
    enabled: !!documentId,
    retry,
  });

const useControlMutation = <TBody, TResult = DocumentControl>(documentId: string, call: (body: TBody) => Promise<{ data: TResult }>) => {
  const qc = useQueryClient();
  return useMutation<TResult, unknown, TBody>({
    mutationFn: (body) => call(body).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: k.control(documentId) });
      qc.invalidateQueries({ queryKey: ['dms', 'documents'] });
      qc.invalidateQueries({ queryKey: k.overview });
    },
  });
};

export const useSetDistribution = (documentId: string) =>
  useControlMutation<{ targets: { type: DistributionTargetType; id: string }[] }>(documentId, (body) => api.put(`/dms/documents/${documentId}/distribution`, body));

export const useDistribute = (documentId: string) =>
  useControlMutation<void, DistributeResult>(documentId, () => api.post(`/dms/documents/${documentId}/distribute`, {}));

export const useUpdateControlSettings = (documentId: string) =>
  useControlMutation<{ review_period_days?: number; training_required?: boolean }>(documentId, (body) => api.put(`/dms/documents/${documentId}/control-settings`, body));

export const useCancelScheduled = (documentId: string) =>
  useControlMutation<{ reason: string }>(documentId, (body) => api.post(`/dms/documents/${documentId}/effectivity/cancel`, body));

// ─────────────────────────── Dashboard ───────────────────────────

export const useControlOverview = () =>
  useQuery<ControlOverview>({
    queryKey: k.overview,
    queryFn: () => api.get('/dms/control-overview').then((r) => r.data),
    retry,
  });
