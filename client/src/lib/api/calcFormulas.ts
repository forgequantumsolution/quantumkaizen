/**
 * LIMS — calculation formulas. Backend: /api/calc-formulas and
 * /api/testing/results/:id/calculate.
 *
 * A formula version is written as a draft, approved with an e-signature by a
 * second person and never edited afterwards. A result is calculated from raw
 * data with an approved version; the server keeps the inputs and the steps.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { CalcRecord, SampleTest } from '@/lib/api/testing';

export type { CalcRecord };
export type FormulaStatus = 'DRAFT' | 'APPROVED' | 'RETIRED';

export interface CalcColumn {
  key: string;
  label: string;
  unit?: string;
  type?: 'number' | 'text';
  initial?: number;
  min?: number;
  /** The value must be strictly greater than this. */
  above?: number;
  max?: number;
  optional?: boolean;
}

export interface CalcField extends CalcColumn {
  /** One number, a list of numbers, a table of rows, or a choice. */
  kind: 'number' | 'list' | 'rows' | 'choice';
  hint?: string;
  /** Allowed number of values, for example 6, 12 or 24 units. */
  counts?: number[];
  minCount?: number;
  maxCount?: number;
  columns?: CalcColumn[];
  choices?: { value: string; label: string }[];
  /** The value must equal the lower specification limit of the result. */
  fromSpec?: 'lower';
}

export interface CalcConstantDef {
  key: string;
  label: string;
  value: number;
  unit?: string;
  min: number;
  max: number;
}

export interface CalcKindDef {
  kind: string;
  code: string;
  name: string;
  reference: string;
  equation: string;
  legend: string;
  constants: CalcConstantDef[];
  fields: CalcField[];
}

export interface CalcFormula {
  id: string;
  code: string;
  version: number;
  kind: string;
  name: string;
  status: FormulaStatus;
  constants: Record<string, number>;
  /** Methods this formula is required for. Empty: it may be picked for any method without a required formula. */
  method_ids: string[];
  change_note: string | null;
  authored_by: string | null;
  authored_by_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  retired_at: string | null;
  created_at: string;
  equation: string | null;
  reference: string | null;
}

export interface CalcFormulaCreateBody {
  kind: string;
  name?: string;
  constants?: Record<string, number>;
  method_ids?: string[];
  /** At least 10 characters. */
  change_note: string;
}

export interface CalculateBody {
  formula_id: string;
  /** Keys are the field keys exactly as /kinds gives them (camelCase). */
  inputs: Record<string, unknown>;
  /** True: work out the value and show it, save nothing. */
  preview?: boolean;
  instrument_id?: string | null;
  /** Required (10+ characters) when a saved value is being replaced. */
  change_reason?: string | null;
}

export interface CalculateResponse {
  saved: boolean;
  record: CalcRecord;
  /** Set when more units must be tested before there is a result. */
  next_stage: string | null;
  evaluation: string;
  test?: SampleTest;
}

export interface ListFormulasParams {
  status?: FormulaStatus;
  method_id?: string;
}

const keys = {
  all: ['calc-formulas'] as const,
  kinds: ['calc-formulas', 'kinds'] as const,
  list: (p: ListFormulasParams) => ['calc-formulas', 'list', p] as const,
};

/** The kinds of calculation and the entry form of each. Fixed by the server, so cached for the session. */
export const useCalcKinds = (options: { enabled?: boolean } = {}) =>
  useQuery<{ rounding_rule: string; data: CalcKindDef[] }>({
    queryKey: keys.kinds,
    queryFn: () => api.get('/calc-formulas/kinds').then((r) => r.data),
    staleTime: Infinity,
    enabled: options.enabled ?? true,
  });

export const useCalcFormulas = (params: ListFormulasParams = {}, options: { enabled?: boolean } = {}) =>
  useQuery<{ data: CalcFormula[] }>({
    queryKey: keys.list(params),
    queryFn: () => api.get('/calc-formulas', { params }).then((r) => r.data),
    enabled: options.enabled ?? true,
  });

const useFormulaMutation = <B,>(run: (b: B) => Promise<CalcFormula>) => {
  const qc = useQueryClient();
  return useMutation<CalcFormula, unknown, B>({
    mutationFn: run,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
};

export const useCreateCalcFormula = () =>
  useFormulaMutation<CalcFormulaCreateBody>((b) => api.post('/calc-formulas', b).then((r) => r.data));

export const useApproveCalcFormula = () =>
  useFormulaMutation<{ id: string; credential: string; reason: string }>(
    ({ id, ...body }) => api.post(`/calc-formulas/${id}/approve`, body).then((r) => r.data));

export const useRetireCalcFormula = () =>
  useFormulaMutation<{ id: string; credential: string; reason: string }>(
    ({ id, ...body }) => api.post(`/calc-formulas/${id}/retire`, body).then((r) => r.data));

/** Preview or save the calculation of one result. A saved calculation refreshes every test query. */
export const useCalculateResult = (resultId: string) => {
  const qc = useQueryClient();
  return useMutation<CalculateResponse, unknown, CalculateBody>({
    mutationFn: (b) => api.post(`/testing/results/${resultId}/calculate`, b).then((r) => r.data),
    onSuccess: (res) => {
      // Same root key as lib/api/testing.ts: sample tests, worklists and result history.
      if (res.saved) for (const key of ['testing', 'samples', 'oos']) qc.invalidateQueries({ queryKey: [key] });
    },
  });
};

/**
 * The approved formulas a test may use. A formula that lists the test's method
 * is required (the only choice); otherwise the formulas bound to no method are
 * offered.
 */
export function usableFormulas(formulas: CalcFormula[], methodId: string | null | undefined): { required: CalcFormula | null; options: CalcFormula[] } {
  const approved = formulas.filter((f) => f.status === 'APPROVED');
  const required = methodId ? approved.find((f) => f.method_ids.includes(methodId)) ?? null : null;
  return { required, options: required ? [required] : approved.filter((f) => f.method_ids.length === 0) };
}

export const useUsableFormulas = (methodId: string | null | undefined, enabled = true) => {
  const { data } = useCalcFormulas({ status: 'APPROVED' }, { enabled });
  return usableFormulas(data?.data ?? [], methodId);
};

export const formulaLabel = (f: Pick<CalcFormula, 'code' | 'version'>): string => `${f.code} v${f.version}`;
