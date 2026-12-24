/**
 * Lab Resources API client — reagents, reference / working standards, solution
 * recipes, prepared solutions, columns and analyst authorisation.
 * Backend: /api/lab-inventory.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

// ─── Shared ────────────────────────────────────────────────────────────────

/** Every signed step carries the signer's password / signature PIN and a reason. */
export interface SignBody {
  credential: string;
  reason: string;
}

export interface ListParams {
  search?: string;
  status?: string;
}

type WithId<T> = T & { id: string };

// ─── Types ─────────────────────────────────────────────────────────────────

export type ReagentStatus = 'QUARANTINE' | 'IN_USE' | 'CONSUMED';

export interface Reagent {
  id: string;
  code: string;
  name: string;
  grade: string | null;
  lot_no: string;
  supplier_name: string | null;
  quantity: number;
  unit: string;
  expiry_at: string;
  status: ReagentStatus;
  is_gxp: boolean;
  expired: boolean;
  released_by_id: string | null;
  released_at: string | null;
  remarks: string | null;
  created_by_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReagentCreateBody {
  name: string;
  grade?: string | null;
  lot_no: string;
  supplier_name?: string | null;
  quantity: number;
  unit: string;
  expiry_at: string;
  is_gxp?: boolean;
  remarks?: string | null;
}

export interface ReagentConsumeBody {
  quantity: number;
  remarks?: string | null;
}

export type RefStdStatus = 'QUARANTINE' | 'RELEASED' | 'RECALLED' | 'DISPOSED';

export interface StandardIssuance {
  id: string;
  quantity: number;
  issued_to: string;
  purpose: string;
  issued_by_name: string | null;
  issued_at: string;
}

export interface ReferenceStandard {
  id: string;
  code: string;
  name: string;
  source: string | null;
  lot_no: string;
  potency: number;
  quantity: number;
  unit: string;
  received_at: string | null;
  expiry_at: string;
  status: RefStdStatus;
  storage: string | null;
  expired: boolean;
  released_by_id: string | null;
  released_at: string | null;
  created_by_id: string | null;
  created_at: string;
  updated_at: string;
  /** Present on list and issue responses; absent on create / release / recall / dispose. */
  issuances?: StandardIssuance[];
}

export interface RefStdCreateBody {
  name: string;
  source?: string | null;
  lot_no: string;
  potency: number;
  quantity: number;
  unit: string;
  received_at?: string | null;
  expiry_at: string;
  storage?: string | null;
}

export interface RefStdIssueBody {
  quantity: number;
  issued_to: string;
  purpose: string;
}

export type WorkingStdStatus = 'PENDING_VERIFICATION' | 'RELEASED' | 'REJECTED';

export interface WorkingStandard {
  id: string;
  code: string;
  name: string;
  reference_standard_id: string;
  reference_standard_code: string;
  reference_standard_name: string;
  potency: number;
  amount_used: number;
  unit: string;
  prepared_by_id: string | null;
  prepared_by_name: string | null;
  prepared_at: string;
  expiry_at: string;
  expired: boolean;
  status: WorkingStdStatus;
  verified_by_name: string | null;
  verified_at: string | null;
}

export interface WorkingStdPrepareBody {
  reference_standard_id: string;
  name: string;
  potency: number;
  shelf_life_days: number;
  amount: number;
}

export type RecipeStatus = 'DRAFT' | 'APPROVED' | 'RETIRED';

export interface SolutionRecipe {
  id: string;
  code: string;
  name: string;
  instructions: string;
  shelf_life_days: number;
  status: RecipeStatus;
  approved_by_id: string | null;
  approved_at: string | null;
  created_by_id: string | null;
  updated_by_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecipeUpsertBody {
  name: string;
  instructions: string;
  shelf_life_days: number;
}

export type SolutionStatus = 'IN_USE' | 'DISCARDED';

export interface SolutionReagent {
  reagent_id: string;
  code: string;
  name: string;
  lot_no: string;
  quantity_used: number | null;
  unit: string;
  reagent_status: ReagentStatus;
  reagent_expired_at_preparation: boolean;
}

export interface Solution {
  id: string;
  code: string;
  recipe_id: string;
  recipe_code: string;
  recipe_name: string;
  volume: string;
  preparation_record: string;
  prepared_by_name: string | null;
  prepared_at: string;
  expiry_at: string;
  expired: boolean;
  status: SolutionStatus;
  discarded_at: string | null;
  reagents: SolutionReagent[];
}

export interface SolutionPrepareBody {
  recipe_id: string;
  volume: string;
  preparation_record: string;
  reagents: { reagent_id: string; quantity_used?: number | null }[];
}

export type ColumnStatus = 'AVAILABLE' | 'IN_USE' | 'QUARANTINED' | 'RETIRED';
/** The statuses a person can set by hand; IN_USE is set by the test that holds the column. */
export type ColumnManualStatus = 'AVAILABLE' | 'QUARANTINED' | 'RETIRED';

export interface LabColumn {
  id: string;
  code: string;
  chemistry: string;
  dimensions: string | null;
  serial_no: string;
  manufacturer: string | null;
  status: ColumnStatus;
  injections: number;
  max_injections: number;
  life_used_pct: number;
  methods: { id: string; code: string; name: string }[];
  events: { id: string; event: string; by_name: string | null; occurred_at: string }[];
  created_at: string;
  updated_at: string;
}

export interface ColumnCreateBody {
  chemistry: string;
  dimensions?: string | null;
  serial_no: string;
  manufacturer?: string | null;
  max_injections: number;
  method_ids?: string[];
}

export interface ColumnStatusBody extends SignBody {
  status: ColumnManualStatus;
}

export type AuthorisationStatus = 'AUTHORISED' | 'EXPIRED' | 'REVOKED';

export interface AnalystAuthorisation {
  id: string;
  user_id: string;
  user_name: string;
  method_id: string;
  method_code: string;
  method_name: string;
  status: AuthorisationStatus;
  authorised_at: string;
  valid_until: string;
  granted_by_name: string | null;
  revoked_at: string | null;
  days_left: number;
}

export interface AuthorisationGrantBody extends SignBody {
  user_id: string;
  method_id: string;
  months: number;
}

export interface AuthorisationListParams {
  user_id?: string;
  method_id?: string;
}

interface ExpiryTally {
  total: number;
  expired: number;
  expiring_30d: number;
}

export interface LabOverview {
  reagents: ExpiryTally & { in_quarantine: number };
  reference_standards: ExpiryTally & { in_quarantine: number };
  working_standards: ExpiryTally & { pending_verification: number };
  solutions: ExpiryTally;
  columns: { total: number; in_use: number; quarantined: number; near_end_of_life: number };
  authorisations: ExpiryTally;
}

// ─── Query keys ────────────────────────────────────────────────────────────

const ROOT = 'lab-inventory';
const keys = {
  overview: [ROOT, 'overview'] as const,
  reagents: [ROOT, 'reagents'] as const,
  refStds: [ROOT, 'reference-standards'] as const,
  workingStds: [ROOT, 'working-standards'] as const,
  recipes: [ROOT, 'solution-recipes'] as const,
  solutions: [ROOT, 'solutions'] as const,
  columns: [ROOT, 'columns'] as const,
  authorisations: [ROOT, 'authorisations'] as const,
};
type ListKey = Exclude<keyof typeof keys, 'overview'>;

/** Refresh the given lists and, always, the overview counts. */
const refresh = (qc: QueryClient, ...lists: ListKey[]) => {
  lists.forEach((k) => qc.invalidateQueries({ queryKey: keys[k] }));
  return qc.invalidateQueries({ queryKey: keys.overview });
};

const BASE = '/lab-inventory';

const useList = <T, P extends object = ListParams>(key: ListKey, path: string, params: P, enabled = true) =>
  useQuery<{ data: T[] }>({
    queryKey: [...keys[key], params],
    queryFn: () => api.get(`${BASE}/${path}`, { params }).then((r) => r.data),
    enabled,
  });

/** POST to the collection (`body` only) and refresh the given lists. */
const useCreate = <T, B>(path: string, ...lists: ListKey[]) => {
  const qc = useQueryClient();
  return useMutation<T, unknown, B>({
    mutationFn: (b) => api.post(`${BASE}/${path}`, b).then((r) => r.data),
    onSuccess: () => refresh(qc, ...lists),
  });
};

/** POST to `/:id/<action>` with the rest of the variables as the body. */
const useAction = <T, B extends object>(path: string, action: string, ...lists: ListKey[]) => {
  const qc = useQueryClient();
  return useMutation<T, unknown, WithId<B>>({
    mutationFn: ({ id, ...body }) => api.post(`${BASE}/${path}/${id}/${action}`, body).then((r) => r.data),
    onSuccess: () => refresh(qc, ...lists),
  });
};

// ─── Overview ──────────────────────────────────────────────────────────────

export const useLabOverview = () =>
  useQuery<LabOverview>({
    queryKey: keys.overview,
    queryFn: () => api.get(`${BASE}/overview`).then((r) => r.data),
  });

// ─── Reagents ──────────────────────────────────────────────────────────────

export const useReagents = (params: ListParams = {}, enabled = true) => useList<Reagent>('reagents', 'reagents', params, enabled);
export const useCreateReagent = () => useCreate<Reagent, ReagentCreateBody>('reagents', 'reagents');
export const useReleaseReagent = () => useAction<Reagent, SignBody>('reagents', 'release', 'reagents');
export const useQuarantineReagent = () => useAction<Reagent, SignBody>('reagents', 'quarantine', 'reagents');
export const useConsumeReagent = () => useAction<Reagent, ReagentConsumeBody>('reagents', 'consume', 'reagents');

// ─── Reference standards ───────────────────────────────────────────────────

export const useReferenceStandards = (params: ListParams = {}, enabled = true) =>
  useList<ReferenceStandard>('refStds', 'reference-standards', params, enabled);
export const useCreateReferenceStandard = () => useCreate<ReferenceStandard, RefStdCreateBody>('reference-standards', 'refStds');
export const useReleaseReferenceStandard = () => useAction<ReferenceStandard, SignBody>('reference-standards', 'release', 'refStds');
export const useRecallReferenceStandard = () => useAction<ReferenceStandard, SignBody>('reference-standards', 'recall', 'refStds');
export const useDisposeReferenceStandard = () => useAction<ReferenceStandard, SignBody>('reference-standards', 'dispose', 'refStds');
export const useIssueReferenceStandard = () => useAction<ReferenceStandard, RefStdIssueBody>('reference-standards', 'issue', 'refStds');

// ─── Working standards ─────────────────────────────────────────────────────

export const useWorkingStandards = (params: ListParams = {}) => useList<WorkingStandard>('workingStds', 'working-standards', params);
/** Preparing takes stock from the parent reference standard, so that list refreshes too. */
export const usePrepareWorkingStandard = () =>
  useCreate<WorkingStandard, WorkingStdPrepareBody>('working-standards', 'workingStds', 'refStds');
export const useVerifyWorkingStandard = () => useAction<WorkingStandard, SignBody>('working-standards', 'verify', 'workingStds');
export const useRejectWorkingStandard = () => useAction<WorkingStandard, SignBody>('working-standards', 'reject', 'workingStds');

// ─── Solution recipes ──────────────────────────────────────────────────────

export const useSolutionRecipes = (params: ListParams = {}, enabled = true) =>
  useList<SolutionRecipe>('recipes', 'solution-recipes', params, enabled);
export const useCreateSolutionRecipe = () => useCreate<SolutionRecipe, RecipeUpsertBody>('solution-recipes', 'recipes');
export const useUpdateSolutionRecipe = () => {
  const qc = useQueryClient();
  return useMutation<SolutionRecipe, unknown, WithId<RecipeUpsertBody>>({
    mutationFn: ({ id, ...body }) => api.put(`${BASE}/solution-recipes/${id}`, body).then((r) => r.data),
    onSuccess: () => refresh(qc, 'recipes'),
  });
};
export const useApproveSolutionRecipe = () => useAction<SolutionRecipe, SignBody>('solution-recipes', 'approve', 'recipes');
export const useRetireSolutionRecipe = () => useAction<SolutionRecipe, SignBody>('solution-recipes', 'retire', 'recipes');

// ─── Solutions ─────────────────────────────────────────────────────────────

export const useSolutions = (params: ListParams = {}) => useList<Solution>('solutions', 'solutions', params);
/** Preparing takes stock from the reagent lots used, so that list refreshes too. */
export const usePrepareSolution = () => useCreate<Solution, SolutionPrepareBody>('solutions', 'solutions', 'reagents');
export const useDiscardSolution = () => {
  const qc = useQueryClient();
  return useMutation<Solution, unknown, string>({
    mutationFn: (id) => api.post(`${BASE}/solutions/${id}/discard`).then((r) => r.data),
    onSuccess: () => refresh(qc, 'solutions'),
  });
};

// ─── Columns ───────────────────────────────────────────────────────────────

export const useLabColumns = (params: ListParams = {}) => useList<LabColumn>('columns', 'columns', params);
export const useCreateLabColumn = () => useCreate<LabColumn, ColumnCreateBody>('columns', 'columns');
export const useSetLabColumnStatus = () => useAction<LabColumn, ColumnStatusBody>('columns', 'status', 'columns');

// ─── Analyst authorisation ─────────────────────────────────────────────────

export const useAuthorisations = (params: AuthorisationListParams = {}) =>
  useList<AnalystAuthorisation, AuthorisationListParams>('authorisations', 'authorisations', params);
export const useGrantAuthorisation = () => useCreate<AnalystAuthorisation, AuthorisationGrantBody>('authorisations', 'authorisations');
export const useRevokeAuthorisation = () => useAction<AnalystAuthorisation, SignBody>('authorisations', 'revoke', 'authorisations');
