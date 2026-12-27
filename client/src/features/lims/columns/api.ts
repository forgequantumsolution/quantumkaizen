// Column register, usage log and the consumables used in a test run: types and
// TanStack Query hooks. Backend: /api/lab-inventory/column-register and
// /api/lab-inventory/run-usage (backend/src/modules/lab-inventory/column.*.ts).
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { retryUnlessRefused, type Move } from '@/components/record/recordApi';
import type { Tone } from '@/components/record/RecordParts';

export const REGISTER = '/lab-inventory/column-register';
export const RUN_USAGE = '/lab-inventory/run-usage';

export const STATUSES = ['NEW', 'QUALIFIED', 'IN_USE', 'UNDER_OBSERVATION', 'RETIRED'] as const;
export type ColumnStatus = (typeof STATUSES)[number];
export const STATUS: Record<ColumnStatus, { label: string; tone: Tone }> = {
  NEW: { label: 'New', tone: 'info' },
  QUALIFIED: { label: 'Qualified', tone: 'good' },
  IN_USE: { label: 'In use', tone: 'good' },
  UNDER_OBSERVATION: { label: 'Under observation', tone: 'warn' },
  RETIRED: { label: 'Retired', tone: 'neutral' },
};
export const STAGES = STATUSES.filter((s) => s !== 'UNDER_OBSERVATION').map((s) => ({ key: s as string, label: STATUS[s].label }));

export const COLUMN_TYPES = ['HPLC', 'UPLC', 'GC'] as const;
export const PHASES = ['C18', 'C8', 'PHENYL', 'CYANO', 'AMINO', 'HILIC', 'SILICA', 'ION_EXCHANGE', 'SEC', 'CHIRAL', 'GC_NON_POLAR', 'GC_MID_POLAR', 'GC_POLAR', 'OTHER'] as const;
export const PHASE_LABEL: Record<string, string> = {
  C18: 'C18 (ODS)', C8: 'C8', PHENYL: 'Phenyl', CYANO: 'Cyano', AMINO: 'Amino', HILIC: 'HILIC', SILICA: 'Silica (normal phase)', ION_EXCHANGE: 'Ion exchange',
  SEC: 'Size exclusion (SEC)', CHIRAL: 'Chiral', GC_NON_POLAR: 'GC non-polar', GC_MID_POLAR: 'GC mid-polar', GC_POLAR: 'GC polar (wax)', OTHER: 'Other',
};
export const PRESSURE_UNITS = ['bar', 'psi', 'MPa', 'kPa'] as const;

export interface Life { injection_pct: number | null; age_pct: number | null; age_months: number | null; life_pct: number; exceeded: boolean; warning: boolean; reasons: string[] }

export interface Column {
  id: string; code: string; chemistry: string; dimensions: string | null; serial_no: string; manufacturer: string | null;
  column_type: string; phase: string; phase_name: string; part_no: string | null; lot_no: string | null;
  length_mm: number | null; inner_diameter_mm: number | null; particle_size_um: number | null; received_at: string | null; certificate_ref: string | null;
  storage_solvent: string | null; storage_location: string | null; instrument_id: string | null; instrument_code: string | null;
  is_dedicated: boolean; dedicated_to: string[];
  dedicated_product_id: string | null; dedicated_product_name: string | null; dedicated_method_id: string | null; dedicated_method_name: string | null;
  dedicated_test_definition_id: string | null; dedicated_test_name: string | null; dedication_note: string | null;
  status: ColumnStatus; status_name: string; status_reason: string | null; status_changed_at: string | null;
  injections: number; opening_injections: number; max_injections: number; max_age_months: number; max_age_is_default: boolean;
  age_from: string; first_used_at: string | null; last_used_at: string | null; life: Life;
  min_plates: number | null; max_tailing: number | null; max_pressure: number | null; min_resolution: number | null; pressure_unit: string;
  performance_flagged: boolean; performance_reasons: string[]; performance_flagged_at: string | null;
  methods: { id: string; code: string; name: string }[];
  has_profile: boolean; site_id: string | null; created_at: string; updated_at: string;
}

export interface UsageEntry {
  id: string; column_id: string; corrects_id: string | null; correction_reason: string | null; superseded: boolean;
  used_at: string; analyst_id: string | null; analyst_name: string | null; instrument_id: string | null; instrument_code: string | null;
  method_id: string | null; method_code: string | null; test_definition_id: string | null; test_name: string | null;
  product_id: string | null; product_name: string | null; batch_no: string | null; sample_ref: string | null; sample_test_id: string | null;
  mobile_phase: string | null; injections: number; pressure_start: number | null; pressure_end: number | null;
  plates: number | null; tailing: number | null; resolution: number | null; rsd_pct: number | null;
  wash_performed: boolean; wash_details: string | null; storage_solvent_after: string | null; remarks: string | null;
  dedication_override: boolean; override_justification: string | null; breaches: string[]; created_at: string;
}

export interface TrendPoint { run: number; used_at: string; plates: number | null; tailing: number | null; resolution: number | null; pressure: number | null; injections_after: number }

export interface ColumnDetail extends Column {
  effective_limits: { min_plates: number | null; max_tailing: number | null; max_pressure: number | null; min_resolution: number | null };
  settings: { warn_pct: number; trend_runs: number; trend_change_pct: number; dedication_policy: 'REFUSE' | 'ALLOW_WITH_JUSTIFICATION' };
  moves: Move[];
  usage: UsageEntry[];
  trend: TrendPoint[];
}

export interface ListFilters {
  q?: string; status?: string; phase?: string; column_type?: string; dedication?: string; instrument_id?: string;
  near_end_of_life?: 'true'; flagged?: 'true';
}
export interface ColumnList { data: Column[]; counts: { all: number; near_end_of_life: number; flagged: number }; instruments: { id: string; code: string }[] }

interface Brief { id: string; code: string; chemistry: string; status: ColumnStatus; status_name: string; life_pct: number; reasons: string[]; performance_reasons: string[] }
export interface ColumnOverview {
  total: number; by_status: { status: ColumnStatus; name: string; count: number }[];
  near_end_of_life: Brief[]; near_end_of_life_count: number; flagged: Brief[]; flagged_count: number; dedicated_count: number;
}

export interface Limits { minPlates?: number | null; maxTailing?: number | null; maxPressure?: number | null; minResolution?: number | null }
export interface ColumnSettings {
  phase_defaults: Record<string, { maxInjections: number; maxAgeMonths: number }>;
  dedication_policy: 'REFUSE' | 'ALLOW_WITH_JUSTIFICATION'; warn_pct: number; trend_runs: number; trend_change_pct: number;
  method_limits: Record<string, Limits>;
  phase_names: Record<string, string>; methods: { id: string; code: string; name: string }[];
}

/** What the register form sends. */
export interface RegisterBody {
  column_type: string; phase: string; chemistry: string; serial_no?: string; manufacturer: string | null; part_no: string | null; lot_no: string | null;
  length_mm: number | null; inner_diameter_mm: number | null; particle_size_um: number | null; received_at: string | null; certificate_ref: string | null;
  storage_solvent: string | null; storage_location: string | null; instrument_id: string | null;
  dedicated_product_id: string | null; dedicated_product_name: string | null; dedicated_method_id: string | null; dedicated_method_name: string | null;
  dedicated_test_definition_id: string | null; dedicated_test_name: string | null; dedication_note: string | null;
  max_injections: number | null; max_age_months: number | null; min_plates: number | null; max_tailing: number | null; max_pressure: number | null;
  pressure_unit: string; min_resolution: number | null; opening_injections?: number; reason?: string | null;
}

export interface UsageBody {
  used_at: string; instrument_id?: string | null; sample_test_id?: string | null; method_id?: string | null; test_definition_id?: string | null;
  product_id?: string | null; product_name?: string | null; batch_no?: string | null; sample_ref?: string | null; mobile_phase?: string | null;
  injections: number; pressure_start?: number | null; pressure_end?: number | null; plates?: number | null; tailing?: number | null; resolution?: number | null;
  rsd_pct?: number | null; wash_performed: boolean; wash_details?: string | null; storage_solvent_after?: string | null; remarks?: string | null;
  override_justification?: string | null; correction_reason?: string;
}

// ─────────────────────────── Register ───────────────────────────

const KEY = ['lims-columns'] as const;

export const useColumns = (filters: ListFilters) =>
  useQuery<ColumnList>({ queryKey: [...KEY, 'list', filters], queryFn: () => api.get(REGISTER, { params: filters }).then((r) => r.data), placeholderData: keepPreviousData, retry: retryUnlessRefused });

export const useColumn = (id: string) =>
  useQuery<ColumnDetail>({ queryKey: [...KEY, 'one', id], queryFn: () => api.get(`${REGISTER}/${id}`).then((r) => r.data), enabled: !!id, retry: retryUnlessRefused });

export const useColumnOverview = (enabled = true) =>
  useQuery<ColumnOverview>({ queryKey: [...KEY, 'overview'], queryFn: () => api.get(`${REGISTER}/overview`).then((r) => r.data), enabled, retry: retryUnlessRefused });

export const useColumnSettings = (enabled = true) =>
  useQuery<ColumnSettings>({ queryKey: [...KEY, 'settings'], queryFn: () => api.get(`${REGISTER}/settings`).then((r) => r.data), enabled, retry: retryUnlessRefused });

/** After any change: the register, the lab-resources overview and what tests show are all stale. */
const useRefresh = () => {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: KEY }),
    qc.invalidateQueries({ queryKey: ['record'] }),
    qc.invalidateQueries({ queryKey: ['lab-inventory'] }),
  ]);
};

export const useSaveSettings = () => {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: Omit<ColumnSettings, 'phase_names' | 'methods'> & { reason: string }) => api.put(`${REGISTER}/settings`, body).then((r) => r.data as ColumnSettings), onSuccess: refresh });
};

export const useCreateColumn = () => {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: RegisterBody) => api.post(REGISTER, body).then((r) => r.data as ColumnDetail), onSuccess: refresh });
};

export const useUpdateColumn = (id: string) => {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: RegisterBody) => api.put(`${REGISTER}/${id}`, body).then((r) => r.data as ColumnDetail), onSuccess: refresh });
};

export const useMoveColumn = (id: string) => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: { to: string; reason: string | null; credential: string | null }) => api.post(`${REGISTER}/${id}/transition`, body).then((r) => r.data as ColumnDetail),
    onSuccess: refresh,
  });
};

/** Record a run, or (with `usageId`) a correction of an earlier entry. */
export const useLogUsage = () => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ columnId, usageId, body }: { columnId: string; usageId?: string; body: UsageBody }) =>
      api.post(usageId ? `${REGISTER}/${columnId}/usage/${usageId}/correct` : `${REGISTER}/${columnId}/usage`, body).then((r) => r.data as { id: string }),
    onSuccess: refresh,
  });
};

// ─────────────────────────── Used in a test run ───────────────────────────

export const CONSUMABLE_TYPES = ['REAGENT', 'REFERENCE_STANDARD', 'WORKING_STANDARD', 'SOLUTION'] as const;
export type ConsumableType = (typeof CONSUMABLE_TYPES)[number];
export const CONSUMABLE_LABEL: Record<ConsumableType, string> = { REAGENT: 'Reagent', REFERENCE_STANDARD: 'Reference standard', WORKING_STANDARD: 'Working standard', SOLUTION: 'Solution' };

export interface EligibleColumn {
  id: string; code: string; chemistry: string; dimensions: string | null; serial_no: string; status_name: string; dedicated_to: string[];
  injections: number; max_injections: number; life_pct: number; pressure_unit: string;
  eligible: boolean; overridable: boolean; reasons: string[]; warnings: string[];
}
export interface ConsumableLine {
  id: string; item_type: ConsumableType; item_type_name: string; item_id: string; item_code: string; item_name: string; lot_no: string | null;
  quantity: number | null; unit: string | null; expiry_at: string | null; stock_after: number | null; purpose: string | null; used_at: string; used_by_name: string | null;
  withdrawn: boolean; withdrawn_reason: string | null; withdrawn_by_name: string | null; withdrawn_at: string | null;
}
export interface RunUsage {
  test: {
    id: string; status: string; open: boolean; test_name: string; technique: string | null; chromatographic: boolean; product_name: string | null;
    batch_no: string | null; sample_ref: string; method: string | null; instrument_id: string | null; instrument_code: string | null;
  };
  dedication_policy: 'REFUSE' | 'ALLOW_WITH_JUSTIFICATION'; can_override: boolean;
  columns: EligibleColumn[];
  column_usage: (UsageEntry & { column_code: string })[];
  consumables: ConsumableLine[];
  standing_consumables: number;
}
export interface ConsumableOption { id: string; code: string; name: string; lot_no: string | null; quantity: number | null; unit: string | null; expiry_at: string | null; has_stock: boolean; usable: boolean; reason: string | null }

const runKey = (sampleTestId: string) => [...KEY, 'run', sampleTestId] as const;

export const useRunUsage = (sampleTestId: string, enabled = true) =>
  useQuery<RunUsage>({ queryKey: runKey(sampleTestId), queryFn: () => api.get(`${RUN_USAGE}/${sampleTestId}`).then((r) => r.data), enabled: enabled && !!sampleTestId, retry: retryUnlessRefused });

export const useConsumableOptions = (type: ConsumableType, q: string, enabled: boolean) =>
  useQuery<{ data: ConsumableOption[] }>({
    queryKey: [...KEY, 'consumables', type, q], queryFn: () => api.get(`${RUN_USAGE}/lookups/consumables`, { params: { type, q: q || undefined } }).then((r) => r.data),
    enabled, staleTime: 15_000, retry: false,
  });

export const useAddConsumable = (sampleTestId: string) => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (body: { item_type: ConsumableType; item_id: string; quantity: number | null; purpose?: string | null }) => api.post(`${RUN_USAGE}/${sampleTestId}/consumables`, body).then((r) => r.data as RunUsage),
    onSuccess: refresh,
  });
};

export const useWithdrawConsumable = (sampleTestId: string) => {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ lineId, reason }: { lineId: string; reason: string }) => api.post(`${RUN_USAGE}/${sampleTestId}/consumables/${lineId}/withdraw`, { reason }).then((r) => r.data as RunUsage),
    onSuccess: refresh,
  });
};

// ─────────────────────────── Small helpers ───────────────────────────

/** Tone of the life gauge: red past the end, amber in the warning band. */
export const lifeTone = (l: Pick<Life, 'exceeded' | 'warning'>): Tone => (l.exceeded ? 'bad' : l.warning ? 'warn' : 'good');
export const num = (v: number | null | undefined, digits = 2) => (v === null || v === undefined ? '—' : v.toLocaleString('en-GB', { maximumFractionDigits: digits }));
