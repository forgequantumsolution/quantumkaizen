/**
 * LIMS — batch usage decision (QC) and market release (QA). Backend: /api/batch-releases.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { batchKeys, type BatchStatus } from '@/lib/api/batches';
import type { MaterialType } from '@/lib/api/product';

export type ReleaseStatus = 'QC_APPROVED' | 'RELEASED' | 'REJECTED';

export interface ReadinessLine {
  item: string;
  reference: string;
  status: string;
  ok: boolean;
}

export interface BatchReadiness {
  batch_id: string;
  batch_no: string;
  product_name: string;
  material_type: MaterialType | null;
  status: BatchStatus;
  ready: boolean;
  lines: ReadinessLine[];
}

export interface ReleaseRecord {
  id: string;
  cert_no: string;
  batch_id: string;
  batch_no: string;
  product_name: string;
  product_code: string;
  material_type: MaterialType | null;
  batch_size: number | null;
  batch_unit: string | null;
  mfg_date: string | null;
  exp_date: string | null;
  status: ReleaseStatus;
  market: string | null;
  qty_released: number | null;
  unit: string | null;
  remarks: string | null;
  qc_decision_by: string | null;
  qc_decision_at: string | null;
  released_by: string | null;
  released_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  reject_reason: string | null;
  created_at: string;
  /** Only on the detail response. */
  readiness?: ReadinessLine[];
}

export interface QcDecisionBody {
  decision: 'APPROVE' | 'REJECT';
  remarks?: string | null;
  credential: string;
  reason: string;
}

export interface MarketReleaseBody {
  market: string;
  qty_released: number;
  unit?: string | null;
  credential: string;
  reason: string;
}

const keys = {
  all: ['batch-releases'] as const,
  list: (p: object) => ['batch-releases', 'list', p] as const,
  detail: (id: string) => ['batch-releases', 'detail', id] as const,
  readiness: (batchId: string) => ['batch-releases', 'readiness', batchId] as const,
};

export const useBatchReadiness = (batchId: string | undefined) =>
  useQuery<BatchReadiness>({
    queryKey: keys.readiness(batchId ?? ''),
    queryFn: () => api.get(`/batch-releases/readiness/${batchId}`).then((r) => r.data),
    enabled: !!batchId,
  });

export const useReleaseRecords = (params: { status?: ReleaseStatus; batch_id?: string } = {}) =>
  useQuery<{ data: ReleaseRecord[] }>({
    queryKey: keys.list(params),
    queryFn: () => api.get('/batch-releases', { params }).then((r) => r.data),
  });

export const useReleaseRecord = (id: string | undefined) =>
  useQuery<ReleaseRecord>({
    queryKey: keys.detail(id ?? ''),
    queryFn: () => api.get(`/batch-releases/${id}`).then((r) => r.data),
    enabled: !!id,
  });

/** A decision moves the batch's own status, so the batch lists are refreshed too. */
export const useQcDecision = () => {
  const qc = useQueryClient();
  return useMutation<ReleaseRecord, unknown, QcDecisionBody & { batchId: string }>({
    mutationFn: ({ batchId, ...body }) => api.post(`/batch-releases/decide/${batchId}`, body).then((r) => r.data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: batchKeys.all }); return qc.invalidateQueries({ queryKey: keys.all }); },
  });
};

export const useMarketRelease = () => {
  const qc = useQueryClient();
  return useMutation<ReleaseRecord, unknown, MarketReleaseBody & { id: string }>({
    mutationFn: ({ id, ...body }) => api.post(`/batch-releases/${id}/release`, body).then((r) => r.data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: batchKeys.all }); return qc.invalidateQueries({ queryKey: keys.all }); },
  });
};
