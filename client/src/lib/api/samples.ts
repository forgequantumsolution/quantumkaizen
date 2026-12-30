/**
 * LIMS — Sample lifecycle API client. Backend: /api/samples.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { batchKeys } from '@/lib/api/batches';

export type SampleStatus = 'REGISTERED' | 'IN_TESTING' | 'IN_REVIEW' | 'RELEASED' | 'REJECTED' | 'CANCELLED';
export type CustodyAction = 'REGISTERED' | 'RECEIVED' | 'TRANSFERRED' | 'STORED' | 'ALIQUOTED' | 'RETURNED' | 'DISPOSED';

export interface StorageLocation {
  id: string; code: string; name: string; type: string | null; temp_zone: string | null; location: string | null; is_active: boolean;
}
export interface StorageUpsert { name: string; type?: string | null; temp_zone?: string | null; location?: string | null; is_active?: boolean; }

export interface CustodyEvent {
  id: string; action: CustodyAction; from_location_name: string | null; to_location_name: string | null; handler_name: string | null; occurred_at: string; remarks: string | null;
}
export interface Aliquot {
  id: string; code: string; storage_location_name: string | null; temp_zone: string | null; quantity: number | null; unit: string | null; expiry_at: string | null; status: string; created_at: string;
}
export type ReceiptDecision = 'ACCEPTED' | 'ACCEPTED_WITH_REMARKS' | 'REJECTED';
export type SamplingPlan = 'ROOT_N_PLUS_1' | 'ALL' | 'FIXED';
export interface ReceiptCheck { key: string; label: string; ok: boolean }

/** The checks made when a sample arrives in QC. Keys and labels match the server. */
export const RECEIPT_CHECKS: { key: string; label: string }[] = [
  { key: 'container', label: 'Container intact, no damage or leakage' },
  { key: 'seal', label: 'Seal / tamper-evident closure intact' },
  { key: 'label', label: 'Label legible and matches the request (name, batch, quantity)' },
  { key: 'quantity', label: 'Quantity sufficient for full testing and a reserve' },
  { key: 'storage', label: 'Received within the required storage condition' },
  { key: 'documents', label: 'Sampling record / request received with the sample' },
];

export const RECEIPT_DECISION_LABELS: Record<ReceiptDecision, string> = {
  ACCEPTED: 'Accepted', ACCEPTED_WITH_REMARKS: 'Accepted with remarks', REJECTED: 'Rejected',
};
export const SAMPLING_PLAN_LABELS: Record<SamplingPlan, string> = {
  ROOT_N_PLUS_1: '√n + 1', ALL: 'All containers', FIXED: 'Fixed number',
};
/** Containers to open under the √n + 1 plan, never more than were received. */
export const rootNPlusOne = (n: number): number => Math.min(n, Math.ceil(Math.sqrt(n)) + 1);

export interface ReceiveSampleBody {
  decision: ReceiptDecision;
  checklist: { key: string; ok: boolean }[];
  temperature_c?: number | null;
  remarks?: string | null;
}

export interface SampleSummary {
  id: string; sample_number: string; barcode: string; product_name: string; product_id: string | null; batch_no: string | null; batch_id: string | null; sample_type: string | null;
  source_site: string | null; specification_id: string | null; quantity: number | null; unit: string | null;
  collected_at: string | null; received_at: string | null; status: SampleStatus; lab_id: string | null;
  current_location_id: string | null; priority: string | null; remarks: string | null; aliquot_count: number;
  customer_id: string | null; supplier_id: string | null; sampling_point_id: string | null;
  /** Analytical report number, assigned by the server at registration. */
  ar_number?: string | null; due_at?: string | null; disposition?: string | null;
  receipt_status?: ReceiptDecision | null; receipt_at?: string | null; receipt_remarks?: string | null;
  receipt_temp_c?: number | null; receipt_checklist?: ReceiptCheck[] | null;
  sampling_plan?: SamplingPlan | null; containers_total?: number | null; containers_sampled?: number | null;
  created_at: string; updated_at: string;
}
export interface SampleDetail extends SampleSummary {
  current_location_name: string | null; specification_label: string | null; lab_name: string | null;
  customer_name: string | null; supplier_name: string | null; sampling_point_name: string | null;
  custody_events: CustodyEvent[]; aliquots: Aliquot[];
}
export interface RegisterSampleBody {
  product_name: string; product_id?: string | null; batch_no?: string | null;
  /** Link to a Batch record; the server fills batch_no from it. */
  batch_id?: string | null; sample_type?: string | null; source_site?: string | null;
  specification_id?: string | null; quantity?: number | null; unit?: string | null; collected_at?: string | null;
  received_at?: string | null; lab_id?: string | null; current_location_id?: string | null; priority?: string | null; remarks?: string | null;
  customer_id?: string | null; supplier_id?: string | null; sampling_point_id?: string | null;
  sampling_plan?: SamplingPlan | null; containers_total?: number | null;
  /** Only for the FIXED plan; the server works out the others. */
  containers_sampled?: number | null;
}

const keys = {
  all: ['samples'] as const,
  list: (p: object) => ['samples', 'list', p] as const,
  detail: (id: string) => ['samples', id] as const,
  storage: ['samples', 'storage'] as const,
};

// ── Storage ──
export const useStorageLocations = (params: { search?: string } = {}) =>
  useQuery<{ data: StorageLocation[] }>({ queryKey: [...keys.storage, params], queryFn: () => api.get('/samples/storage-locations', { params }).then((r) => r.data) });
export const useCreateStorage = () => { const qc = useQueryClient(); return useMutation<StorageLocation, unknown, StorageUpsert>({ mutationFn: (b) => api.post('/samples/storage-locations', b).then((r) => r.data), onSuccess: () => qc.invalidateQueries({ queryKey: keys.storage }) }); };
export const useUpdateStorage = (id: string) => { const qc = useQueryClient(); return useMutation<StorageLocation, unknown, StorageUpsert>({ mutationFn: (b) => api.put(`/samples/storage-locations/${id}`, b).then((r) => r.data), onSuccess: () => qc.invalidateQueries({ queryKey: keys.storage }) }); };
export const useDeleteStorage = () => { const qc = useQueryClient(); return useMutation<void, unknown, string>({ mutationFn: (id) => api.delete(`/samples/storage-locations/${id}`).then(() => undefined), onSuccess: () => qc.invalidateQueries({ queryKey: keys.storage }) }); };

// ── Samples ──
export type SampleSortField = 'sample_number' | 'created_at' | 'due_at';
export const useSamples = (params: { status?: SampleStatus; search?: string; lab_id?: string; page?: number; page_size?: number; sort_by?: SampleSortField; sort_dir?: 'asc' | 'desc' } = {}) =>
  useQuery<{ data: SampleSummary[]; total: number }>({ queryKey: keys.list(params), queryFn: () => api.get('/samples', { params: { page_size: 200, ...params } }).then((r) => r.data),
    placeholderData: (prev) => prev }); // keep the table steady while the next page loads
export const useSample = (id: string | undefined) =>
  useQuery<SampleDetail>({ queryKey: keys.detail(id ?? ''), queryFn: () => api.get(`/samples/${id}`).then((r) => r.data), enabled: !!id });
export const useRegisterSample = () => { const qc = useQueryClient(); return useMutation<SampleDetail, unknown, RegisterSampleBody>({ mutationFn: (b) => api.post('/samples', b).then((r) => r.data),
  // The first sample puts a quarantined batch under test and every sample raises its sample count.
  onSuccess: () => { qc.invalidateQueries({ queryKey: batchKeys.all }); return qc.invalidateQueries({ queryKey: keys.all }); } }); };
export const useReceiveSample = (id: string) => { const qc = useQueryClient(); return useMutation<SampleDetail, unknown, ReceiveSampleBody>({ mutationFn: (b) => api.post(`/samples/${id}/receive`, b).then((r) => r.data), onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }) }); };
export const useTransitionSample = (id: string) => { const qc = useQueryClient(); return useMutation<SampleDetail, unknown, { status: SampleStatus; remarks?: string | null }>({ mutationFn: (b) => api.post(`/samples/${id}/transition`, b).then((r) => r.data), onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }) }); };
export const useAddCustody = (id: string) => { const qc = useQueryClient(); return useMutation<SampleDetail, unknown, { action: CustodyAction; from_location_id?: string | null; to_location_id?: string | null; handler_name?: string | null; remarks?: string | null }>({ mutationFn: (b) => api.post(`/samples/${id}/custody`, b).then((r) => r.data), onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }) }); };
export const useAddAliquot = (id: string) => { const qc = useQueryClient(); return useMutation<SampleDetail, unknown, { storage_location_id?: string | null; temp_zone?: string | null; quantity?: number | null; unit?: string | null; expiry_at?: string | null }>({ mutationFn: (b) => api.post(`/samples/${id}/aliquots`, b).then((r) => r.data), onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }) }); };
export const useDeleteSample = () => { const qc = useQueryClient(); return useMutation<void, unknown, string>({ mutationFn: (id) => api.delete(`/samples/${id}`).then(() => undefined), onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }) }); };

export const SAMPLE_STATUS_LABELS: Record<SampleStatus, string> = {
  REGISTERED: 'Registered', IN_TESTING: 'In Testing', IN_REVIEW: 'In Review', RELEASED: 'Released', REJECTED: 'Rejected', CANCELLED: 'Cancelled',
};

// Lifecycle progression only. Final RELEASE/REJECT is an e-signed disposition
// (see SampleTestsPanel) — gated on reviewed tests + no OOS — not a free enum hop.
export const SAMPLE_NEXT_STEPS: Record<SampleStatus, { status: SampleStatus; label: string; danger?: boolean }[]> = {
  REGISTERED: [{ status: 'IN_TESTING', label: 'Start Testing' }, { status: 'CANCELLED', label: 'Cancel', danger: true }],
  IN_TESTING: [{ status: 'IN_REVIEW', label: 'Send to Review' }],
  IN_REVIEW: [{ status: 'IN_TESTING', label: 'Return to Testing' }],
  RELEASED: [], REJECTED: [], CANCELLED: [],
};
