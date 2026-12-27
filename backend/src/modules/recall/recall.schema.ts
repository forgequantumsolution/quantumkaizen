import { z } from 'zod';
import {
  CLASSES, CONSIGNEE_TYPES, DEPTHS, EFFECTIVENESS_LEVELS, EFFECTIVENESS_RESULTS, LINK_RELATIONS, NOTIFY_CHANNELS, RETURN_KINDS, STATUSES,
  TRIGGERS, TYPES,
} from './recall.rules';

const text = (max: number) => z.string().trim().max(max);
const opt = (max: number) => text(max).optional().nullable().transform((v) => (v ? v : null));
const date = z.coerce.date();
const optDate = z.coerce.date().optional().nullable();
const qty = z.coerce.number().finite().min(0, 'A quantity cannot be negative').max(1e12);
const posQty = z.coerce.number().finite().gt(0, 'Enter a quantity above zero').max(1e12);
const reason = text(1000).min(10, 'Give a reason of at least 10 characters');

export const IdParam = z.object({ id: z.string().min(1) });
export const ChildParam = z.object({ id: z.string().min(1), childId: z.string().min(1) });
export const FileParam = z.object({ id: z.string().min(1), fileId: z.string().min(1) });

const details = {
  title: text(300).min(5, 'Give the recall a title of at least 5 characters'),
  trigger_type: z.enum(TRIGGERS),
  trigger_reference: opt(200),
  recall_class: z.enum(CLASSES).optional().nullable(),
  depth: z.enum(DEPTHS).optional().nullable(),
  recall_type: z.enum(TYPES).optional().nullable(),
  product_id: opt(64),
  product_name: opt(200),
  reason: text(8000).min(10, 'Describe the reason in at least 10 characters'),
  health_hazard_summary: opt(8000),
  initiated_at: date,
};
const coordination = {
  markets: opt(500),
  coordinator_id: opt(64),
  target_completion_at: optDate,
};
const productGiven = (v: { product_id?: string | null; product_name?: string | null }) => !!v.product_id || !!v.product_name;
const productMsg = { message: 'Choose a product or type its name', path: ['product_name'] };

export const CreateSchema = z
  .object({
    ...details, ...coordination,
    is_mock: z.boolean().default(false),
    site_id: opt(64),
    /** The complaint that triggered the recall; it is linked to the new recall. */
    complaint_id: opt(64),
  })
  .refine(productGiven, productMsg)
  .refine((v) => v.initiated_at.getTime() <= Date.now() + 86_400_000, { message: 'The start date cannot be in the future', path: ['initiated_at'] });
export type CreateInput = z.infer<typeof CreateSchema>;

export const UpdateDetailsSchema = z.object(details).refine(productGiven, productMsg);
export type UpdateDetailsInput = z.infer<typeof UpdateDetailsSchema>;

export const CoordinationSchema = z.object(coordination);
export type CoordinationInput = z.infer<typeof CoordinationSchema>;

export const ClosureSchema = z.object({ closure_summary: opt(8000), unaccounted_justification: opt(8000) });
export type ClosureInput = z.infer<typeof ClosureSchema>;

export const BatchSchema = z
  .object({
    batch_id: opt(64),
    batch_no: opt(100),
    expiry_date: optDate,
    qty_manufactured: qty,
    qty_distributed: qty,
    qty_in_stock: qty.default(0),
    unit: text(30).min(1, 'Give the unit'),
    remarks: opt(2000),
  })
  .refine((v) => !!v.batch_id || !!v.batch_no, { message: 'Choose a batch or type its number', path: ['batch_no'] })
  .refine((v) => v.qty_distributed <= v.qty_manufactured, { message: 'The quantity distributed cannot be more than the quantity manufactured', path: ['qty_distributed'] })
  .refine((v) => v.qty_distributed + v.qty_in_stock <= v.qty_manufactured, { message: 'Distributed plus in stock cannot be more than the quantity manufactured', path: ['qty_in_stock'] });
export type BatchInput = z.infer<typeof BatchSchema>;

const line = {
  recall_batch_id: z.string().min(1),
  consignee_name: text(300).min(1, 'Name the consignee'),
  consignee_type: z.enum(CONSIGNEE_TYPES).optional().nullable(),
  country: opt(100),
  contact: opt(300),
  qty_shipped: posQty,
  shipped_at: optDate,
  remarks: opt(2000),
};
export const DistributionSchema = z.object(line);
export type DistributionInput = z.infer<typeof DistributionSchema>;
export const DistributionBulkSchema = z.object({ lines: z.array(z.object(line)).min(1).max(500) });
export type DistributionBulkInput = z.infer<typeof DistributionBulkSchema>;

export const NotificationSchema = z
  .object({
    /** The lines being updated together, e.g. every consignee an email went to. */
    line_ids: z.array(z.string().min(1)).min(1).max(500),
    notified_at: optDate,
    notify_channel: z.enum(NOTIFY_CHANNELS).optional().nullable(),
    acknowledged_at: optDate,
  })
  .refine((v) => !!v.notified_at || !!v.acknowledged_at, { message: 'Give the date sent or the date acknowledged', path: ['notified_at'] });
export type NotificationInput = z.infer<typeof NotificationSchema>;

export const WithdrawSchema = z.object({ reason });

export const ReturnSchema = z.object({
  distribution_id: z.string().min(1),
  kind: z.enum(RETURN_KINDS),
  quantity: posQty,
  recorded_on: date,
  reference: opt(200),
  remarks: opt(2000),
});
export type ReturnInput = z.infer<typeof ReturnSchema>;

export const AuthoritySchema = z.object({
  authority: text(200).min(2, 'Name the authority'),
  country: opt(100),
  deadline_at: optDate,
  submitted_at: optDate,
  reference: opt(200),
  method: opt(100),
  remarks: opt(2000),
});
export type AuthorityInput = z.infer<typeof AuthoritySchema>;

export const EffectivenessSchema = z
  .object({
    level: z.enum(EFFECTIVENESS_LEVELS),
    checked_at: date,
    consignees_total: z.coerce.number().int().min(1, 'Give the number of consignees'),
    consignees_contacted: z.coerce.number().int().min(0),
    consignees_confirmed: z.coerce.number().int().min(0),
    result: z.enum(EFFECTIVENESS_RESULTS),
    method: opt(200),
    remarks: opt(4000),
  })
  .refine((v) => v.consignees_contacted <= v.consignees_total, { message: 'Cannot contact more consignees than there are', path: ['consignees_contacted'] })
  .refine((v) => v.consignees_confirmed <= v.consignees_contacted, { message: 'Cannot confirm more consignees than were contacted', path: ['consignees_confirmed'] });
export type EffectivenessInput = z.infer<typeof EffectivenessSchema>;

export const TransitionSchema = z.object({
  to: z.enum(STATUSES),
  reason: opt(1000),
  credential: z.string().max(200).optional().nullable(),
});
export type TransitionInput = z.infer<typeof TransitionSchema>;

export const LinkSchema = z.object({
  entity_type: z.enum(['TICKET', 'COMPLAINT']),
  entity_id: z.string().min(1),
  relation: z.enum(LINK_RELATIONS),
});
export type LinkInput = z.infer<typeof LinkSchema>;

export const ListQuery = z.object({
  /** A status, or OPEN (not closed or cancelled). */
  status: z.enum([...STATUSES, 'OPEN']).optional(),
  /** real (default) leaves mock recalls out; mock shows only them. */
  kind: z.enum(['real', 'mock', 'all']).default('real'),
  recall_class: z.enum(CLASSES).optional(),
  trigger_type: z.enum(TRIGGERS).optional(),
  q: z.string().trim().max(200).optional(),
  site_id: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(25),
});
export type ListInput = z.infer<typeof ListQuery>;

export const AnalyticsQuery = z.object({
  months: z.coerce.number().int().min(1).max(36).default(12),
  site_id: z.string().optional(),
});
export type AnalyticsInput = z.infer<typeof AnalyticsQuery>;

export const LookupQuery = z.object({
  q: z.string().trim().max(100).optional(),
  product_id: z.string().optional(),
});
