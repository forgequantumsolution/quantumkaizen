import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useSiteStore } from '@/stores/siteStore';
import type { NamedRef, StageActionBehavior, UserRef } from './workflow';
import { approvalKeys } from './approval';
import { slaKeys } from './sla';
import { stageFormKeys } from './stageForm';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TicketCurrentStage {
  id: string;
  name: string;
  canonicalId: string;
  stageType: 'STAGE' | 'FORK' | 'JOIN' | 'DECISION' | 'AUDIT_FORMS';
}

export interface TicketFlowSummary {
  id: string;
  isCompleted: boolean;
  /** Terminal rejection — the flow was stopped by a REJECT action or an
   *  approval rejection. Also isCompleted (no current stages). Drives the
   *  "Rejected" status label. */
  isRejected: boolean;
  workflowId: string;
  workflowName: string;
  workflowVersion: number;
  currentStages: TicketCurrentStage[];
}

export interface TicketSummary {
  id: string;
  uniqueId: string;
  title: string;
  isOnHold: boolean;
  isDeleted: boolean;
  dueDate: string | null;
  classification: TicketClassification | null;
  createdAt: string;
  updatedAt: string;
  priority: NamedRef | null;
  severity: SeverityRef | null;
  department: { id: string; name: string; code: string } | null;
  site: { id: string; name: string; code: string } | null;
  createdBy: UserRef | null;
  /** Individual currently responsible for the ticket. Null until first assigned. */
  assignee: UserRef | null;
  /** Escalation ladder position: 0 = original owner, 1 = manager, 2 = dept head. */
  escalationLevel: number;
  flows: TicketFlowSummary[];
  /** Direct child tickets (e.g. CAPAs raised from this ticket). Drives the
   *  list's expand affordance. Children may be a different workflow type. */
  childCount?: number;
}

export interface TicketDetail extends TicketSummary {
  description: string | null;
  ticketReason: string | null;
  customFields: Record<string, unknown> | null;
  holdReason: string | null;
  heldAt: string | null;
  heldBy: { id: string; name: string } | null;
  parentTicket: { id: string; uniqueId: string; title: string } | null;
  parentTicketStage: { id: string; name: string; canonicalId: string } | null;
  flows: (TicketFlowSummary & {
    completedAt: string | null;
    rejectedAt: string | null;
    statusUpdatedAt: string;
    workflow: { id: string; name: string; version: number; typeId: string | null };
  })[];
}

// ─── Ticket outcome ───────────────────────────────────────────────────────────

/**
 * A rejected flow is ALSO `isCompleted` — terminal rejection works by clearing
 * the flow's current stages, which is the same signal the engine uses for a
 * successful finish (see `terminateTicketAsRejected` in the backend engine).
 * So `isCompleted` alone means "finished", not "finished successfully", and any
 * UI that reads it without also checking `isRejected` will label a rejected
 * ticket "Completed".
 *
 * Derive the display state from `ticketOutcome` instead of testing the flags
 * directly, so there is one place that knows the precedence.
 */
export type TicketOutcome = 'no-flow' | 'rejected' | 'completed' | 'on-hold' | 'open';

interface OutcomeInput {
  isOnHold?: boolean;
  flows: { isCompleted: boolean; isRejected: boolean }[];
}

/**
 * Precedence: terminal states (rejected, completed) outrank `on-hold`. A hold
 * placed before the flow ended is stale once it has — reporting "On Hold" for a
 * ticket nobody can act on again would be misleading.
 */
export const ticketOutcome = (ticket: OutcomeInput): TicketOutcome => {
  const flow = ticket.flows[0];
  if (!flow) return 'no-flow';
  if (flow.isRejected) return 'rejected';
  if (flow.isCompleted) return 'completed';
  if (ticket.isOnHold) return 'on-hold';
  return 'open';
};

export const OUTCOME_LABEL: Record<TicketOutcome, string> = {
  'no-flow': 'No flow',
  rejected: 'Rejected',
  completed: 'Completed',
  'on-hold': 'On Hold',
  open: 'Open',
};

/** Finished, either way — use for open/closed splits and backlog counts. */
export const isClosed = (ticket: OutcomeInput): boolean => {
  const o = ticketOutcome(ticket);
  return o === 'completed' || o === 'rejected';
};

/** Finished successfully — use for completion rates, cycle time, throughput. */
export const isCompletedSuccessfully = (ticket: OutcomeInput): boolean =>
  ticketOutcome(ticket) === 'completed';

export const isRejected = (ticket: OutcomeInput): boolean =>
  ticketOutcome(ticket) === 'rejected';

export interface AllowedAction {
  id: string;
  name: string;
  behavior: StageActionBehavior;
  isPrimary: boolean;
  canPerform: boolean;
  canPerformReason?: string;
  /** An approval-type action: the server needs the password and a reason of 10+ characters. */
  requiresSignature?: boolean;
  /** This action collects approvals before the ticket moves. */
  requiresApproval?: boolean;
  /** …and the signed-in person's approval would count now. */
  isApprover?: boolean;
  alreadyDecided?: boolean;
  /** Set when this person may decide but not move records: use POST /approvals/:id/decide. */
  decideInstanceId?: string | null;
  /** What must be done first (forms, child tickets), in words. */
  blockedReason?: string | null;
  nextStages?: { id: string; name: string }[];
  endsTicket?: boolean;
}

export interface StageApprovalView {
  instanceId: string | null;
  actionId: string;
  actionName: string;
  mode: 'SINGLE' | 'ANY' | 'QUORUM' | 'ALL_REQUIRED' | 'SEQUENTIAL';
  approvedCount: number;
  requiredCount: number;
  approvedBy: { name: string; at: string; comment: string | null }[];
  waitingOn: { kind: 'user' | 'role'; id: string; name: string }[];
  startedAt: string | null;
  deadlineAt: string | null;
}

export interface UnmetForm {
  bindingId: string;
  formId: string;
  title: string;
  mode: string;
  expectedCount?: number;
  submittedCount?: number;
}

export interface StageActionsView {
  stageId: string;
  stageName: string;
  stageCanonicalId: string;
  stageType: TicketCurrentStage['stageType'];
  actions: AllowedAction[];
  approvals: StageApprovalView[];
  unmetForms: UnmetForm[];
  blockingChildren: { id: string; uniqueId: string; title: string; workflowName: string | null }[];
  returnTargets: { id: string; name: string; lastPerson: string | null }[];
  canSendBack: boolean;
  sendBackNeedsSignature?: boolean;
}

export type TicketClassification =
  | 'PRODUCT'
  | 'PROCESS'
  | 'SYSTEM'
  | 'EQUIPMENT'
  | 'DOCUMENTATION'
  | 'TRAINING'
  | 'OTHER';

export interface SeverityRef {
  id: string;
  name: string;
  level: number;
  color: string | null;
}

export interface RaiseTicketInput {
  workflowId: string;
  title: string;
  description?: string;
  ticketReason?: string;
  priorityId?: string | null;
  departmentId?: string | null;
  siteId?: string | null;
  severityId?: string | null;
  dueDate?: string | null;
  classification?: TicketClassification | null;
  /** Who will look after it. Left empty, the first step's default owner applies. */
  assigneeId?: string | null;
}

export interface UpdateTicketInput {
  title?: string;
  description?: string | null;
  ticketReason?: string | null;
  priorityId?: string | null;
  departmentId?: string | null;
  siteId?: string | null;
  severityId?: string | null;
  dueDate?: string | null;
  classification?: TicketClassification | null;
}

export interface AssignTicketInput {
  /** null clears the assignment. */
  assigneeId: string | null;
  note?: string;
}

export interface TransitionInput {
  actionId: string;
  remarks?: string;
  returnToStageId?: string;
  reassignToUserId?: string;
  /** On an action that collects approvals: approve (default) or reject. */
  approvalDecision?: 'APPROVED' | 'REJECTED';
  /** Electronic signature for approval-type actions: password or signature PIN, and the reason. */
  credential?: string;
  reason?: string;
}

export interface TransitionResult {
  status: 'transitioned' | 'completed' | 'held' | 'returned' | 'reassigned' | 'pending_approval' | 'rejected';
  ticketId: string;
  flowId: string;
  enteredStages: { id: string; name: string }[];
  exitedStages: { id: string; name: string }[];
  isCompleted: boolean;
  /** With status 'pending_approval': whose approval is still needed. */
  approval?: { remaining?: { waitingOn?: string[] } };
}

export interface SendBackInput {
  returnToStageId: string;
  reason: string;
  credential?: string;
  stageId?: string;
}

export interface WorkItem {
  ticketId: string;
  uniqueId: string;
  title: string;
  module: string | null;
  workflowName: string | null;
  stageName: string;
  waitingSince: string;
  dueAt: string | null;
  priority: string | null;
  raisedBy: string | null;
  assignee: string | null;
  isOnHold: boolean;
  detail: string | null;
}
export type WorkList = 'approvals' | 'forms' | 'assigned' | 'raised';
export interface MyWork {
  counts: Record<WorkList | 'actionable', number>;
  items: Record<WorkList, WorkItem[]>;
}

export interface TicketList {
  items: TicketSummary[];
  total: number;
  page: number;
  pageSize: number;
  /** Counts over everything the filters match, not just this page. */
  summary?: { open: number; completed: number; rejected: number };
}

export interface ListTicketsQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  workflowId?: string;
  workflowTypeId?: string;
  /** Navbar site selection. Narrows to one site; server ignores it if out of scope. */
  siteId?: string;
  /** A user id, or the literal 'unassigned', to filter by responsible individual. */
  assigneeId?: string;
  priorityId?: string;
  status?: 'open' | 'completed' | 'rejected' | 'all';
  mine?: 'true' | 'false';
  includeDeleted?: 'true' | 'false';
}

export interface TrackingRow {
  id: string;
  stageId: string | null;
  stageName: string;
  enteredAt: string;
  exitedAt: string | null;
  durationSec: number | null;
  isActive: boolean;
  isOnHold: boolean;
  holdReason: string | null;
  remarks: string | null;
  performedBy: UserRef | null;
  postAction: {
    id: string;
    workflowAction: { name: string; behavior: StageActionBehavior };
  } | null;
  returnedFromStage: { id: string; name: string } | null;
}

export type TimelineEntry =
  | { kind: 'stage_entered'; at: string; stageName: string; performedBy: { id: string; name: string } | null }
  | {
      kind: 'stage_exited';
      at: string;
      stageName: string;
      actionName: string | null;
      performedBy: { id: string; name: string } | null;
    }
  | { kind: 'comment'; at: string; body: string; author: { id: string; name: string } | null };

export interface TicketComment {
  id: string;
  body: string;
  createdAt: string;
  author: UserRef | null;
}

export interface TicketDoc {
  id: string;
  fileUrl: string;
  fileName: string;
  mimeType: string | null;
  fileSizeBytes: number | null;
  docType: 'ATTACHMENT' | 'EVIDENCE' | 'REPORT' | 'FORM_SUBMISSION' | 'OTHER';
  stageId: string | null;
  createdAt: string;
  uploadedBy: { id: string; name: string } | null;
}

// ─── Query keys ───────────────────────────────────────────────────────────────

export const ticketKeys = {
  all: ['tickets'] as const,
  list: (filters: ListTicketsQuery) => ['tickets', 'list', filters] as const,
  detail: (id: string) => ['tickets', 'detail', id] as const,
  allowedActions: (id: string) => ['tickets', 'allowed-actions', id] as const,
  track: (id: string) => ['tickets', 'track', id] as const,
  timeline: (id: string) => ['tickets', 'timeline', id] as const,
  comments: (id: string) => ['tickets', 'comments', id] as const,
  docs: (id: string) => ['tickets', 'docs', id] as const,
  childTriggers: (id: string) => ['tickets', 'child-triggers', id] as const,
  myWork: (siteId: string | null) => ['tickets', 'my-work', siteId] as const,
};

// ─── Child-workflow triggers (runtime "Raise child ticket" options) ────────────

export interface StageChildTrigger {
  id: string;
  parent_stage_id: string;
  stage_name: string | null;
  child_workflow_id: string;
  child_workflow_name: string;
  child_module: string | null;
  is_blocking: boolean;
  allow_multiple: boolean;
  order: number;
  already_raised: boolean;
}

export interface SpawnChildInput {
  childWorkflowId: string;
  parentStageId?: string;
  title: string;
  description?: string;
}

// ─── Hooks ────────────────────────────────────────────────────────────────────

export const useTickets = (filters: ListTicketsQuery = {}) => {
  // Auto-scope every ticket list to the navbar's active site (unless the caller
  // pinned one explicitly). Included in the query key so switching site refetches.
  const activeSiteId = useSiteStore((s) => s.selectedSiteId);
  const merged: ListTicketsQuery =
    activeSiteId && !filters.siteId ? { ...filters, siteId: activeSiteId } : filters;
  return useQuery<TicketList>({
    queryKey: ticketKeys.list(merged),
    queryFn: () => api.get('/tickets', { params: merged }).then((r) => r.data),
  });
};

export const useTicket = (id: string | undefined) =>
  useQuery<TicketDetail>({
    queryKey: ticketKeys.detail(id ?? ''),
    queryFn: () => api.get(`/tickets/${id}`).then((r) => r.data),
    enabled: !!id,
  });

export const useRaiseTicket = () => {
  const qc = useQueryClient();
  return useMutation<
    { ticketId: string; flowId: string; uniqueId: string },
    unknown,
    RaiseTicketInput
  >({
    mutationFn: (input) => api.post('/tickets', input).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ticketKeys.all }),
  });
};

export const useUpdateTicket = (id: string) => {
  const qc = useQueryClient();
  return useMutation<TicketDetail, unknown, UpdateTicketInput>({
    mutationFn: (body) => api.patch(`/tickets/${id}`, body).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ticketKeys.detail(id) });
      qc.invalidateQueries({ queryKey: ticketKeys.all });
    },
  });
};

// (Re)assign the individual responsible for a ticket. Preserves the escalation
// ladder position (manual hand-off ≠ escalation). Refreshes detail + list.
export const useAssignTicket = (id: string) => {
  const qc = useQueryClient();
  return useMutation<TicketDetail, unknown, AssignTicketInput>({
    mutationFn: (body) => api.patch(`/tickets/${id}/assign`, body).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ticketKeys.detail(id) });
      qc.invalidateQueries({ queryKey: ticketKeys.all });
    },
  });
};

export const useDeleteTicket = () => {
  const qc = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (id) => api.delete(`/tickets/${id}`).then(() => undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ticketKeys.all }),
  });
};

export const useAllowedActions = (id: string | undefined) =>
  useQuery<StageActionsView[]>({
    queryKey: ticketKeys.allowedActions(id ?? ''),
    queryFn: () => api.get(`/tickets/${id}/allowed-actions`).then((r) => r.data),
    enabled: !!id,
  });

/** Everything that shows where a ticket stands: refetched after it moves. */
const useRefreshTicket = (id: string) => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ticketKeys.all }); // detail, actions, history, lists and My work
    qc.invalidateQueries({ queryKey: approvalKeys.ticketInstances(id) });
    qc.invalidateQueries({ queryKey: slaKeys.ticketSla(id) });
    qc.invalidateQueries({ queryKey: stageFormKeys.ticket(id) });
  };
};

export const useTransition = (id: string) => {
  const refresh = useRefreshTicket(id);
  return useMutation<TransitionResult, unknown, TransitionInput>({
    mutationFn: (body) => api.post(`/tickets/${id}/transition`, body).then((r) => r.data),
    onSuccess: refresh,
  });
};

/** Return the ticket to an earlier step to be corrected. It stays open. */
export const useSendBack = (id: string) => {
  const refresh = useRefreshTicket(id);
  return useMutation<TransitionResult, unknown, SendBackInput>({
    mutationFn: (body) => api.post(`/tickets/${id}/send-back`, body).then((r) => r.data),
    onSuccess: refresh,
  });
};

/** For approvers who may decide but not move records. */
export const useDecide = (id: string) => {
  const refresh = useRefreshTicket(id);
  return useMutation<{ transition?: TransitionResult }, unknown, { instanceId: string; decision: 'APPROVED' | 'REJECTED'; comment: string; credential?: string }>({
    mutationFn: ({ instanceId, ...body }) => api.post(`/approvals/${instanceId}/decide`, body).then((r) => r.data),
    onSuccess: refresh,
  });
};

export interface TicketStep { id: string; canonicalId: string; name: string; isInitial: boolean }

/** The ticket's steps in order. Needs only the right to read the ticket. */
export const useTicketSteps = (id: string) =>
  useQuery<{ items: TicketStep[] }>({
    queryKey: ['ticket-steps', id],
    queryFn: () => api.get(`/tickets/${id}/steps`).then((r) => r.data),
    staleTime: 5 * 60_000, // a ticket keeps the workflow version it was raised on
  });

/** What is waiting for the signed-in person, in the site chosen in the top bar. */
export const useMyWork = () => {
  const siteId = useSiteStore((s) => s.selectedSiteId);
  return useQuery<MyWork>({
    queryKey: ticketKeys.myWork(siteId),
    queryFn: () => api.get('/my-work', { params: siteId ? { siteId } : {} }).then((r) => r.data),
    staleTime: 30_000,
    refetchInterval: 120_000,
    refetchOnWindowFocus: true,
  });
};

// Configured child-workflow triggers for this ticket's current stage(s).
export const useStageChildTriggers = (id: string | undefined, enabled = true) =>
  useQuery<{ data: StageChildTrigger[] }>({
    queryKey: ticketKeys.childTriggers(id ?? ''),
    queryFn: () => api.get(`/tickets/${id}/child-triggers`).then((r) => r.data),
    enabled: !!id && enabled,
  });

// Raise a child ticket (spawn-child). Nests under the parent; refreshes the
// sidebar CHILD RECORDS + the raise options (allowMultiple gating).
export const useSpawnChild = (id: string) => {
  const qc = useQueryClient();
  return useMutation<{ ticketId: string; uniqueId?: string }, unknown, SpawnChildInput>({
    mutationFn: (body) => api.post(`/tickets/${id}/spawn-child`, body).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ticketKeys.detail(id) });
      qc.invalidateQueries({ queryKey: ticketKeys.childTriggers(id) });
      qc.invalidateQueries({ queryKey: ['ticket-children', id] });
      qc.invalidateQueries({ queryKey: ticketKeys.all });
    },
  });
};

export const useHoldTicket = (id: string) => {
  const refresh = useRefreshTicket(id);
  return useMutation<void, unknown, { reason: string }>({
    mutationFn: (body) => api.post(`/tickets/${id}/hold`, body).then(() => undefined),
    onSuccess: refresh,
  });
};

export const useResumeTicket = (id: string) => {
  const refresh = useRefreshTicket(id);
  return useMutation<void, unknown, void>({
    mutationFn: () => api.post(`/tickets/${id}/resume`).then(() => undefined),
    onSuccess: refresh,
  });
};

export const useTicketTrack = (id: string | undefined) =>
  useQuery<TrackingRow[]>({
    queryKey: ticketKeys.track(id ?? ''),
    queryFn: () => api.get(`/tickets/${id}/track`).then((r) => r.data),
    enabled: !!id,
  });

export const useTicketTimeline = (id: string | undefined) =>
  useQuery<TimelineEntry[]>({
    queryKey: ticketKeys.timeline(id ?? ''),
    queryFn: () => api.get(`/tickets/${id}/timeline`).then((r) => r.data),
    enabled: !!id,
  });

export const useTicketComments = (id: string | undefined) =>
  useQuery<{ items: TicketComment[]; total: number }>({
    queryKey: ticketKeys.comments(id ?? ''),
    queryFn: () => api.get(`/tickets/${id}/comments`, { params: { pageSize: 100 } }).then((r) => r.data),
    enabled: !!id,
  });

export const useAddComment = (id: string) => {
  const qc = useQueryClient();
  return useMutation<TicketComment, unknown, { body: string }>({
    mutationFn: (input) => api.post(`/tickets/${id}/comments`, input).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ticketKeys.comments(id) });
      qc.invalidateQueries({ queryKey: ticketKeys.timeline(id) });
    },
  });
};

export const useDeleteComment = (id: string) => {
  const qc = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (commentId) =>
      api.delete(`/tickets/${id}/comments/${commentId}`).then(() => undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ticketKeys.comments(id) }),
  });
};

export const useTicketDocs = (id: string | undefined) =>
  useQuery<TicketDoc[]>({
    queryKey: ticketKeys.docs(id ?? ''),
    queryFn: () => api.get(`/tickets/${id}/docs`).then((r) => r.data),
    enabled: !!id,
  });

export const useAttachDoc = (id: string) => {
  const qc = useQueryClient();
  return useMutation<
    TicketDoc,
    unknown,
    { fileUrl: string; fileName: string; mimeType?: string; fileSizeBytes?: number; docType?: TicketDoc['docType']; stageId?: string }
  >({
    mutationFn: (body) => api.post(`/tickets/${id}/docs`, body).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ticketKeys.docs(id) }),
  });
};

export const useDeleteDoc = (id: string) => {
  const qc = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (docId) => api.delete(`/tickets/${id}/docs/${docId}`).then(() => undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ticketKeys.docs(id) }),
  });
};
