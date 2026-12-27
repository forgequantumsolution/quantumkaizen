/**
 * Outbound webhooks — endpoints and delivery log. Backend: /api/integrations/webhooks.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface WebhookEventDef {
  type: string;
  label: string;
  description: string;
}

export interface WebhookCatalogue {
  events: WebhookEventDef[];
  delivery: { timeout_ms: number; max_attempts: number; retry_delays_ms: number[] };
}

export type DeliveryStatus = 'PENDING' | 'DELIVERED' | 'FAILED';

export interface WebhookEndpoint {
  id: string;
  name: string;
  url: string;
  events: string[];
  is_active: boolean;
  /** The end of the signing secret, to tell endpoints apart. The secret itself is never returned. */
  secret_hint: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  last_delivery: { status: DeliveryStatus; event_type: string; status_code: number | null; at: string } | null;
}

/** Returned once, by create only. */
export interface CreatedWebhookEndpoint extends WebhookEndpoint {
  secret: string;
}

export interface WebhookDelivery {
  id: string;
  endpoint_id: string;
  endpoint_name: string | null;
  event_id: string;
  event_type: string;
  status: DeliveryStatus;
  attempt_count: number;
  max_attempts: number;
  status_code: number | null;
  last_error: string | null;
  duration_ms: number | null;
  next_attempt_at: string | null;
  last_attempt_at: string | null;
  delivered_at: string | null;
  created_at: string;
  /** Only on a single delivery and on the answer to "send test event". */
  payload?: string;
}

export interface EndpointBody {
  name: string;
  url: string;
  events: string[];
}

const BASE = '/integrations/webhooks';
const keys = {
  all: ['webhooks'] as const,
  catalogue: ['webhooks', 'events'] as const,
  endpoints: ['webhooks', 'endpoints'] as const,
  deliveries: (p: object) => ['webhooks', 'deliveries', p] as const,
  delivery: (id: string) => ['webhooks', 'delivery', id] as const,
};

export const useWebhookCatalogue = (enabled = true) =>
  useQuery<WebhookCatalogue>({ queryKey: keys.catalogue, queryFn: () => api.get(`${BASE}/events`).then((r) => r.data), enabled, staleTime: Infinity });

export const useWebhookEndpoints = (enabled = true) =>
  useQuery<{ data: WebhookEndpoint[] }>({ queryKey: keys.endpoints, queryFn: () => api.get(BASE).then((r) => r.data), enabled });

export const useWebhookDeliveries = (params: { endpoint_id?: string; status?: DeliveryStatus; limit?: number } = {}, enabled = true) =>
  useQuery<{ data: WebhookDelivery[] }>({ queryKey: keys.deliveries(params), queryFn: () => api.get(`${BASE}/deliveries`, { params }).then((r) => r.data), enabled });

export const useWebhookDelivery = (id: string | undefined) =>
  useQuery<WebhookDelivery>({ queryKey: keys.delivery(id ?? ''), queryFn: () => api.get(`${BASE}/deliveries/${id}`).then((r) => r.data), enabled: !!id });

const useInvalidating = <TData, TVars>(mutationFn: (vars: TVars) => Promise<TData>) => {
  const qc = useQueryClient();
  return useMutation<TData, unknown, TVars>({ mutationFn, onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }) });
};

export const useCreateWebhookEndpoint = () =>
  useInvalidating<CreatedWebhookEndpoint, EndpointBody>((body) => api.post(BASE, body).then((r) => r.data));

export const useUpdateWebhookEndpoint = () =>
  useInvalidating<WebhookEndpoint, { id: string } & Partial<EndpointBody> & { is_active?: boolean }>(({ id, ...body }) => api.patch(`${BASE}/${id}`, body).then((r) => r.data));

export const useRemoveWebhookEndpoint = () =>
  useInvalidating<void, string>((id) => api.delete(`${BASE}/${id}`).then(() => undefined));

export const useTestWebhookEndpoint = () =>
  useInvalidating<WebhookDelivery, string>((id) => api.post(`${BASE}/${id}/test`).then((r) => r.data));
