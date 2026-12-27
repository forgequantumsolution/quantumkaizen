// Quality tools on CAPA, change control and deviation tickets: types and hooks.
// The server answers every change with the whole set of tools of the ticket
// (the "bundle"), so the page always shows one consistent state.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { retryUnlessRefused } from '@/components/record/recordApi';

export type Kind = 'deviation' | 'capa' | 'change';
export type Panel = 'investigation' | 'deviation' | 'change' | 'capa';
export type Section = 'investigation' | 'classification' | 'batches' | 'containment' | 'recurrence' | 'impact' | 'plan' | 'review' | 'actions' | 'effectiveness';
export type QualityClass = 'CRITICAL' | 'MAJOR' | 'MINOR';
export interface Named { value: string; label: string }

export interface ToolContext {
  ticket_id: string; number: string;
  /** Null when this type of record has no quality tools, or its module is switched off. */
  kind: Kind | null; panels: Panel[];
  module_key: string; module_state: 'on' | 'read_only' | 'off';
  closed: boolean; rejected: boolean;
  can_edit: boolean; can_sign: boolean; can_override: boolean;
  editable: Record<Section, boolean>;
}

export interface WhyStep { id: string; number: number; why: string; because: string; evidence: string | null; is_root_cause: boolean }
export type CauseMark = 'CONTRIBUTING' | 'ROOT' | 'RULED_OUT';
export interface Cause { id: string; category: string; cause: string; mark: CauseMark; evidence: string | null }
export interface Investigation {
  status: 'IN_PROGRESS' | 'COMPLETED'; locked: boolean;
  fishbone_categories: string[]; fault_tree_notes: string | null;
  root_cause_statement: string | null; root_cause_category: string | null; conclusion: string | null;
  completed_at: string | null; completed_by_name: string | null;
  reopened_at: string | null; reopen_reason: string | null; reopen_count: number;
  why_steps: WhyStep[]; causes: Cause[]; missing: string[];
}

export interface ToolAction {
  id: string; kind: string; kind_name: string; description: string; owner_id: string | null; owner_name: string | null;
  due_date: string | null; status: 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED'; status_name: string; overdue: boolean;
  evidence: string | null; status_reason: string | null; done_at: string | null; done_by_name: string | null;
  needs_verification: boolean; needs_evidence: boolean;
  verified_at: string | null; verified_by_name: string | null; verification_note: string | null; can_verify: boolean; created_at: string;
}

export interface BatchImpact {
  id: string; batch_id: string | null; batch_no: string; product_id: string | null; product_name: string | null;
  disposition: string; disposition_name: string; rationale: string | null; decided_at: string | null; decided_by_name: string | null;
}
export interface SimilarRecord { ticket_id: string; number: string | null; title: string | null; state: string | null; raised_at: string; matched_on: string[] }
interface Classified {
  computed_class: QualityClass | null; computed_reasons: string[];
  override_class: QualityClass | null; override_reason: string | null; overridden_at: string | null; overridden_by_name: string | null;
  class: QualityClass | null;
}
export interface Deviation extends Classified {
  answers: Record<string, boolean | null | undefined>; unanswered: string[];
  classified_at: string | null; classified_by_name: string | null;
  equipment: string | null; product_name: string | null; area: string | null;
  recurrence: boolean | null; recurrence_justification: string | null; recurrence_decided_at: string | null; recurrence_decided_by_name: string | null;
  similar: SimilarRecord[]; batches: BatchImpact[]; actions: ToolAction[];
}

export type ImpactAnswer = 'YES' | 'NO' | 'NA';
export interface DocRef { id: string | null; number: string; title: string | null }
export interface ImpactArea {
  area: string; label: string; hint: string; impacted: ImpactAnswer | null; assessor_id: string | null; assessor_name: string | null;
  assessment: string | null; detail: string | null; documents: DocRef[]; assessed_at: string | null;
}
export interface Change extends Classified {
  areas: ImpactArea[]; unanswered: { area: string; label: string; missing: string }[];
  impact_signed_at: string | null; impact_signed_by_name: string | null; impact_reopened_at: string | null; impact_reopen_reason: string | null;
  review: { effective: boolean | null; unintended_effects: boolean | null; unintended_details: string | null; summary: string | null; signed_at: string | null; signed_by_name: string | null; missing: string[] };
  actions: ToolAction[];
}

export interface EffectivenessCheck {
  id: string; round: number; measure: string | null; success_criteria: string | null; due_type: 'DATE' | 'BATCHES' | null; due_date: string | null; after_batches: number | null;
  result: string | null; conclusion: 'EFFECTIVE' | 'NOT_EFFECTIVE' | null; follow_up_type: 'REOPEN' | 'NEW_CAPA' | null; follow_up_reference: string | null;
  concluded_at: string | null; concluded_by_name: string | null; state: 'PLANNING' | 'PLANNED' | 'DUE_SOON' | 'OVERDUE' | 'EFFECTIVE' | 'NOT_EFFECTIVE'; state_name: string;
}
export interface Capa { actions: ToolAction[]; checks: EffectivenessCheck[]; can_plan_check: boolean }

export interface ReadinessItem { key: string; label: string; done: boolean; detail: string | null }
export interface Readiness { ready: boolean; missing: ReadinessItem[]; items: ReadinessItem[] }

export interface ToolLists {
  root_cause_categories: Named[]; cause_marks: Named[]; fishbone_default: string[];
  deviation_questions: { key: string; label: string }[]; dispositions: Named[];
  impact_areas: { key: string; label: string; hint: string }[]; action_kinds: Named[]; action_statuses: Named[]; follow_ups: Named[]; classes: QualityClass[];
}

export interface Bundle {
  context: ToolContext; lists: ToolLists;
  investigation: Investigation | null; deviation: Deviation | null; change: Change | null; capa: Capa | null;
  readiness: Readiness;
}

export interface ToolHistory {
  entries: { id: string; part: string; action: string; field: string | null; old_value: string | null; new_value: string | null; reason: string | null; user_name: string; user_role: string | null; created_at: string }[];
  signatures: { id: string; meaning: string; user_name: string; signed_at: string; invalidated_at: string | null; reason: string | null }[];
}

export interface Overview {
  overdue_actions: { count: number; rows: { id: string; ticket_id: string; number: string; description: string; kind_name: string; owner_name: string | null; due_date: string | null }[] };
  effectiveness_due: { count: number; rows: { id: string; ticket_id: string; number: string; measure: string | null; due_date: string | null; overdue: boolean }[] };
  deviation_classes: { key: string; value: number }[];
  root_causes: { key: string; label: string; value: number }[];
  investigations: number;
}

export const LOOKUPS = '/quality-tools/lookups';
const base = (ticketId: string) => `/quality-tools/tickets/${ticketId}`;
const keys = {
  context: (id: string) => ['quality-tools', id, 'context'] as const,
  bundle: (id: string) => ['quality-tools', id, 'bundle'] as const,
  history: (id: string) => ['quality-tools', id, 'history'] as const,
};

/** Which tool tabs a ticket has. Cheap, and never fails a ticket for having none. */
export const useToolContext = (ticketId?: string) =>
  useQuery<ToolContext>({
    queryKey: keys.context(ticketId ?? ''),
    queryFn: () => api.get(`${base(ticketId!)}/context`).then((r) => r.data),
    enabled: !!ticketId,
    staleTime: 60_000,
    retry: false,
  });

export const useTools = (ticketId: string, enabled = true) =>
  useQuery<Bundle>({ queryKey: keys.bundle(ticketId), queryFn: () => api.get(base(ticketId)).then((r) => r.data), enabled, retry: retryUnlessRefused });

export const useToolHistory = (ticketId: string, enabled = true) =>
  useQuery<ToolHistory>({ queryKey: keys.history(ticketId), queryFn: () => api.get(`${base(ticketId)}/history`).then((r) => r.data), enabled, retry: retryUnlessRefused });

export interface ToolRequest { method: 'post' | 'put' | 'delete'; path: string; body?: unknown }

/** One mutation for every tool: `path` is relative to the ticket, e.g. "/investigation/whys". */
export const useToolMutation = (ticketId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (req: ToolRequest) => api.request<Bundle>({ method: req.method, url: `${base(ticketId)}${req.path}`, data: req.body }).then((r) => r.data),
    onSuccess: (data) => {
      qc.setQueryData(keys.bundle(ticketId), data);
      qc.invalidateQueries({ queryKey: keys.history(ticketId) });
      qc.invalidateQueries({ queryKey: ['quality-tools', 'overview'] });
    },
  });
};
export type ToolMutation = ReturnType<typeof useToolMutation>;

export const useToolsOverview = (kind: Kind) =>
  useQuery<Overview>({
    queryKey: ['quality-tools', 'overview', kind],
    queryFn: () => api.get('/quality-tools/analytics/overview', { params: { kind } }).then((r) => r.data),
    staleTime: 60_000,
    retry: retryUnlessRefused,
  });

/** The tabs a ticket page adds, in order. Ids are prefixed so they cannot collide with the page's own tabs. */
export const TAB_PREFIX = 'qt-';
export const PANEL_LABEL: Record<Kind, Partial<Record<Panel, string>>> = {
  deviation: { investigation: 'Investigation', deviation: 'Impact and classification' },
  capa: { investigation: 'Investigation', capa: 'Actions and effectiveness' },
  change: { change: 'Impact and plan' },
};
export const toolTabs = (ctx?: ToolContext | null): { id: string; label: string }[] =>
  ctx?.kind ? ctx.panels.map((p) => ({ id: `${TAB_PREFIX}${p}`, label: PANEL_LABEL[ctx.kind!][p] ?? p })) : [];
