/**
 * LIMS — retained (reserve) samples. Backend: /api/retained-samples.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type RetainedStatus = 'RETAINED' | 'ON_HOLD' | 'DESTROYED';

export interface RetainedWithdrawal {
  id: string;
  qty: number;
  purpose: string;
  reference: string | null;
  by: string | null;
  at: string;
}

export interface RetainedSample {
  id: string;
  code: string;
  batch_id: string;
  batch_no: string;
  product_name: string;
  sample_id: string | null;
  qty: number;
  qty_remaining: number;
  unit: string;
  storage_location_id: string | null;
  storage_location_name: string | null;
  position: string | null;
  retain_until: string;
  retention_over: boolean;
  days_left: number;
  status: RetainedStatus;
  hold_reason: string | null;
  destroyed_at: string | null;
  destroy_method: string | null;
  remarks: string | null;
  withdrawals: RetainedWithdrawal[];
  created_at: string;
}

export interface RetainedCreateBody {
  batch_id: string;
  sample_id?: string | null;
  qty: number;
  unit: string;
  storage_location_id?: string | null;
  position?: string | null;
  /** ISO date. Left out, the server uses the batch expiry plus one year. */
  retain_until?: string | null;
  remarks?: string | null;
}

export interface RetainedDestroyBody {
  method: string;
  credential: string;
  reason: string;
  witness_id: string;
  witness_credential: string;
}

export interface ListRetainedParams {
  status?: RetainedStatus;
  batch_id?: string;
  search?: string;
}

const keys = {
  all: ['retained-samples'] as const,
  list: (p: ListRetainedParams) => ['retained-samples', 'list', p] as const,
  detail: (id: string) => ['retained-samples', 'detail', id] as const,
};

export const useRetainedSamples = (params: ListRetainedParams = {}) =>
  useQuery<{ data: RetainedSample[] }>({
    queryKey: keys.list(params),
    queryFn: () => api.get('/retained-samples', { params }).then((r) => r.data),
  });

export const useRetainedSample = (id: string | undefined) =>
  useQuery<RetainedSample>({
    queryKey: keys.detail(id ?? ''),
    queryFn: () => api.get(`/retained-samples/${id}`).then((r) => r.data),
    enabled: !!id,
  });

const useRetainedMutation = <B,>(run: (b: B) => Promise<RetainedSample>) => {
  const qc = useQueryClient();
  return useMutation<RetainedSample, unknown, B>({
    mutationFn: run,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const useCreateRetained = () =>
  useRetainedMutation<RetainedCreateBody>((b) => api.post('/retained-samples', b).then((r) => r.data));

export const useWithdrawRetained = () =>
  useRetainedMutation<{ id: string; qty: number; purpose: string; reference?: string | null }>(
    ({ id, ...body }) => api.post(`/retained-samples/${id}/withdraw`, body).then((r) => r.data));

export const useHoldRetained = () =>
  useRetainedMutation<{ id: string; hold: boolean; reason: string }>(
    ({ id, ...body }) => api.post(`/retained-samples/${id}/hold`, body).then((r) => r.data));

export const useDestroyRetained = () =>
  useRetainedMutation<RetainedDestroyBody & { id: string }>(
    ({ id, ...body }) => api.post(`/retained-samples/${id}/destroy`, body).then((r) => r.data));
