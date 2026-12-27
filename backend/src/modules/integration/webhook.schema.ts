import { z } from 'zod';
import { WEBHOOK_EVENT_TYPES } from '../../lib/webhook-kit';

export const IdParamSchema = z.object({ id: z.string().min(1) });

const events = z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1, 'Choose at least one event').transform((v) => [...new Set(v)]);

export const CreateEndpointSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: z.string().trim().min(1).max(2000),
  events,
});

export const UpdateEndpointSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  url: z.string().trim().min(1).max(2000).optional(),
  events: events.optional(),
  is_active: z.boolean().optional(),
});

export const ListDeliveriesQuerySchema = z.object({
  endpoint_id: z.string().optional(),
  status: z.enum(['PENDING', 'DELIVERED', 'FAILED']).optional(),
  limit: z.coerce.number().int().positive().max(200).optional(),
});

export type CreateEndpointInput = z.infer<typeof CreateEndpointSchema>;
export type UpdateEndpointInput = z.infer<typeof UpdateEndpointSchema>;
export type ListDeliveriesQuery = z.infer<typeof ListDeliveriesQuerySchema>;
