/**
 * LIMS — Batches API client. Backend: /api/batches.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { MaterialType } from '@/lib/api/product';

export type BatchStatus = 'QUARANTINE' | 'UNDER_TEST' | 'QC_APPROVED' | 'RELEASED' | 'REJECTED';
export type BatchStockStatus = 'QUALITY_INSPECTION' | 'UNRESTRICTED' | 'RESTRICTED' | 'BLOCKED';
export type BatchSource = 'MANUAL' | 'ERP' | 'EBMR';

export interface BatchComponent {
  id: string;
  batch_no: string;
  product_name: string;
  material_type: MaterialType | null;
  status: BatchStatus;
}

export interface Batch {
  id: string;
  batch_no: string;
  product_id: string;
  product_code: string;
  product_name: string;
  material_type: MaterialType | null;
  mfg_date: string;
  exp_date: string;
  retest_date: string | null;
  size: number;
  unit: string;
  source: BatchSource;
  /** Moved by the work done on the batch, never edited by hand. */
  status: BatchStatus;
  stock_status: BatchStockStatus;
  markets: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  mfr_batch_no: string | null;
  mfg_site: string | null;
  grn_no: string | null;
  received_at: string | null;
  containers: number | null;
  remarks: string | null;
  expired: boolean;
  days_to_expiry: number;
  sample_count: number;
  components: BatchComponent[];
  created_at: string;
  updated_at: string;
}

/** The fields shared by create and edit. */
export interface BatchFields {
  batch_no: string;
  mfg_date: string;
  exp_date: string;
  retest_date?: string | null;
  size: number;
  unit: string;
  markets?: string | null;
  supplier_id?: string | null;
  mfr_batch_no?: string | null;
  mfg_site?: string | null;
  grn_no?: string | null;
  received_at?: string | null;
  containers?: number | null;
  remarks?: string | null;
  component_batch_ids?: string[];
}

export interface BatchCreateBody extends BatchFields {
  product_id: string;
}

/** An edit is a signed change: the signature travels in the same body as the fields. */
export interface BatchUpdateBody extends BatchFields {
  credential: string;
  reason: string;
}

export interface ListBatchesParams {
  search?: string;
  status?: BatchStatus;
  product_id?: string;
}

/** A released or rejected batch is closed to edits. */
export const isBatchClosed = (status: BatchStatus): boolean => status === 'RELEASED' || status === 'REJECTED';

export const batchKeys = {
  all: ['batches'] as const,
  list: (p: ListBatchesParams) => ['batches', 'list', p] as const,
  detail: (id: string) => ['batches', 'detail', id] as const,
};

/** The server returns at most the 500 most recently created batches that match. */
export const useBatches = (params: ListBatchesParams = {}, enabled = true) =>
  useQuery<{ data: Batch[] }>({
    queryKey: batchKeys.list(params),
    queryFn: () => api.get('/batches', { params }).then((r) => r.data),
    enabled,
  });

export const useBatch = (id: string | undefined) =>
  useQuery<Batch>({
    queryKey: batchKeys.detail(id ?? ''),
    queryFn: () => api.get(`/batches/${id}`).then((r) => r.data),
    enabled: !!id,
  });

export const useCreateBatch = () => {
  const qc = useQueryClient();
  return useMutation<Batch, unknown, BatchCreateBody>({
    mutationFn: (b) => api.post('/batches', b).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: batchKeys.all }),
  });
};

export const useUpdateBatch = () => {
  const qc = useQueryClient();
  return useMutation<Batch, unknown, BatchUpdateBody & { id: string }>({
    mutationFn: ({ id, ...body }) => api.put(`/batches/${id}`, body).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: batchKeys.all }),
  });
};
