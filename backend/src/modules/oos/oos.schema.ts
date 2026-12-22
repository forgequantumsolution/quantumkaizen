import { z } from 'zod';

export const IdParamSchema = z.object({ id: z.string().min(1) });

export const OpenInvestigationSchema = z.object({
  title: z.string().min(1),
  sample_id: z.string().optional().nullable(),
  sample_test_id: z.string().optional().nullable(),
  result_id: z.string().optional().nullable(),
  kind: z.enum(['OOS', 'OOT']).optional(),
});

export const ListInvestigationQuerySchema = z.object({
  status: z.string().optional(),
  phase: z.string().optional(),
  kind: z.enum(['OOS', 'OOT']).optional(),
  sample_id: z.string().optional(),
  search: z.string().optional(),
  page_size: z.coerce.number().int().positive().max(500).optional(),
});

export const UpdateInvestigationSchema = z.object({
  title: z.string().optional(),
  hypothesis: z.string().optional().nullable(),
  investigation_summary: z.string().optional().nullable(),
  retest_required: z.boolean().optional(),
  resample_required: z.boolean().optional(),
  classification: z.string().optional().nullable(),
  // Phase Ia laboratory checks: the full list, each item answered.
  phase1_checklist: z.array(z.object({ key: z.string(), label: z.string(), ok: z.boolean().nullable(), note: z.string().optional().nullable() })).optional(),
});

export const AdvancePhaseSchema = z.object({
  phase: z.enum(['PHASE_1B', 'PHASE_2', 'CLOSED']),
  investigation_summary: z.string().optional().nullable(),
  remarks: z.string().optional().nullable(),
});

export const CloseInvestigationSchema = z.object({
  classification: z.enum(['LAB_ERROR', 'NON_LAB_ERROR', 'CONFIRMED_OOS', 'INVALIDATED']),
  conclusion: z.string().optional().nullable(),
  capa_id: z.string().optional().nullable(),
  credential: z.string().optional().nullable(), // required; the conclusion is the signature reason
});

// Raise a QMS CAPA directly from this OOS investigation (LIMS → QMS bridge).
export const CreateCapaFromOosSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(4000).optional().nullable(),
  type: z.enum(['CORRECTIVE', 'PREVENTIVE', 'BOTH']).optional(),
  owner_id: z.string().optional().nullable(),
  due_date: z.string().optional().nullable(),
  // CAPA workflow initiation-stage form: { sectionName: { fieldName: value } }
  init_form_id: z.string().optional().nullable(),
  init_responses: z.record(z.record(z.unknown())).optional(),
});

export type CreateCapaFromOosInput = z.infer<typeof CreateCapaFromOosSchema>;
export type OpenInvestigationInput = z.infer<typeof OpenInvestigationSchema>;
export type ListInvestigationQuery = z.infer<typeof ListInvestigationQuerySchema>;
export type UpdateInvestigationInput = z.infer<typeof UpdateInvestigationSchema>;
export type AdvancePhaseInput = z.infer<typeof AdvancePhaseSchema>;
export type CloseInvestigationInput = z.infer<typeof CloseInvestigationSchema>;
