/**
 * Approval layer: who has to approve, who still can, and whether it is enough.
 *
 * Modes:
 *   SINGLE / ANY   one of the listed people
 *   QUORUM         `requiredCount` different listed people
 *   ALL_REQUIRED   every named (active) user, and at least one holder of each role
 *   SEQUENTIAL     one approval per step, strictly in order
 *
 * An approval is opened when a ticket enters the stage, so that it can be
 * listed, reminded about and expire. One rejection ends it in every mode; the
 * orchestrator then stops the ticket.
 *
 * `evaluateApproval` and `eligibility` are pure and hold all the rules. The
 * same functions answer "may I approve?" on the ticket page, "what is waiting
 * for me?" on My work and "may this decision be recorded?" here, so the three
 * cannot disagree.
 */
import { Prisma } from '@prisma/client';
import { BadRequest, HttpError, NotFound } from '../../../lib/httpError';
import { secondPersonEnforced } from '../../../lib/second-person';
import { emitAuditEvent } from './audit.emitter';
import type { ActorContext } from './types';

type Db = Prisma.TransactionClient;
export type ApprovalDecision = 'APPROVED' | 'REJECTED';
type ApprovalMode = 'SINGLE' | 'ALL_REQUIRED' | 'QUORUM' | 'SEQUENTIAL' | 'ANY';

// ─── Policy lookup ─────────────────────────────────────────────────────────

export const policySelect = {
  id: true,
  workflowId: true,
  stageId: true,
  actionId: true,
  mode: true,
  requiredCount: true,
  allowSelfApproval: true,
  approvalSequence: true,
  approvalSlaHours: true,
  approverRoles: { select: { id: true, name: true } },
  approverUsers: { select: { id: true, name: true } },
} satisfies Prisma.ApprovalPolicySelect;

export type LoadedPolicy = Prisma.ApprovalPolicyGetPayload<{ select: typeof policySelect }>;

export const activePoliciesFor = (db: Db, stageIds: string[]): Promise<LoadedPolicy[]> =>
  db.approvalPolicy.findMany({
    where: { stageId: { in: stageIds }, isActive: true, isDeleted: false, action: { isDeleted: false } },
    select: policySelect,
  });

export const getPolicy = (db: Db, stageId: string, actionId: string): Promise<LoadedPolicy | null> =>
  db.approvalPolicy.findFirst({ where: { stageId, actionId, isActive: true, isDeleted: false }, select: policySelect });

interface SequenceStep { order: number; roleId?: string; userId?: string; label?: string }

export const sequenceOf = (json: Prisma.JsonValue | null): SequenceStep[] =>
  (Array.isArray(json) ? (json as unknown as SequenceStep[]) : [])
    .filter((s) => s && typeof s.order === 'number' && (s.roleId || s.userId))
    .sort((a, b) => a.order - b.order);

// ─── People ────────────────────────────────────────────────────────────────

export interface Person { id: string; name: string; roleId: string | null }

/** The active users a set of policies can involve, and the names of their roles. One query each. */
export interface Directory { people: Person[]; roleNames: Map<string, string>; userNames: Map<string, string> }

export const loadDirectory = async (db: Db, policies: LoadedPolicy[]): Promise<Directory> => {
  const roleIds = new Set<string>();
  const userIds = new Set<string>();
  for (const p of policies) {
    p.approverRoles.forEach((r) => roleIds.add(r.id));
    p.approverUsers.forEach((u) => userIds.add(u.id));
    for (const s of sequenceOf(p.approvalSequence)) {
      if (s.roleId) roleIds.add(s.roleId);
      if (s.userId) userIds.add(s.userId);
    }
  }
  if (roleIds.size + userIds.size === 0) return { people: [], roleNames: new Map(), userNames: new Map() };
  const [users, roles] = await Promise.all([
    db.user.findMany({
      where: { OR: [{ id: { in: [...userIds] } }, { roleId: { in: [...roleIds] }, isActive: true }] },
      select: { id: true, name: true, roleId: true, isActive: true },
    }),
    db.role.findMany({ where: { id: { in: [...roleIds] } }, select: { id: true, name: true } }),
  ]);
  return {
    people: users.filter((u) => u.isActive).map(({ id, name, roleId }) => ({ id, name, roleId })),
    roleNames: new Map(roles.map((r) => [r.id, r.name])),
    userNames: new Map(users.map((u) => [u.id, u.name])),
  };
};

// ─── The rules (pure) ──────────────────────────────────────────────────────

export interface RecordRef { approverId: string; decision: ApprovalDecision; sequenceOrder: number }

export type PolicyRules = Pick<LoadedPolicy, 'requiredCount' | 'allowSelfApproval' | 'approvalSequence' | 'approverRoles' | 'approverUsers'> & { mode: ApprovalMode };

interface Requirement {
  roleId?: string;
  userId?: string;
  /** SEQUENTIAL only. */
  order?: number;
  done: boolean;
  /** Who can still fill it. Empty = nobody listed can; an administrator may stand in. */
  able: string[];
}

export interface ApprovalState {
  satisfied: boolean;
  approvedCount: number;
  requiredCount: number;
  /** Which sequence step a decision made now belongs to (0 outside SEQUENTIAL). */
  step: number;
  /** Users whose approval would count now. */
  able: string[];
  /** Nobody listed is able to approve what is still missing. */
  stuck: boolean;
  waitingOn: { kind: 'user' | 'role'; id: string; name: string }[];
}

export const evaluateApproval = (
  policy: PolicyRules,
  records: RecordRef[],
  dir: Directory,
  creatorId: string | null,
): ApprovalState => {
  const approved = records.filter((r) => r.decision === 'APPROVED');
  const decided = new Set(records.map((r) => r.approverId));
  const named = new Set(policy.approverUsers.map((u) => u.id));
  const person = new Map(dir.people.map((p) => [p.id, p]));

  // The author may not approve their own record, unless the policy allows it or
  // names them personally (the policy's author chose that person).
  const mayDecide = (id: string, namedHere: boolean) =>
    !decided.has(id) && (policy.allowSelfApproval || namedHere || id !== creatorId);
  const holdersOf = (roleId: string) => dir.people.filter((p) => p.roleId === roleId).map((p) => p.id);
  const label = (r: { userId?: string; roleId?: string }) =>
    r.userId
      ? { kind: 'user' as const, id: r.userId, name: dir.userNames.get(r.userId) ?? 'Unknown user' }
      : { kind: 'role' as const, id: r.roleId!, name: dir.roleNames.get(r.roleId!) ?? 'Unknown role' };

  const ofRequirements = (reqs: Requirement[], current: Requirement[], step: number): ApprovalState => {
    const doneCount = reqs.filter((r) => r.done).length;
    const open = current.filter((r) => !r.done);
    return {
      satisfied: doneCount === reqs.length && approved.length >= 1,
      approvedCount: doneCount,
      requiredCount: reqs.length,
      step,
      able: [...new Set(open.flatMap((r) => r.able))],
      stuck: open.some((r) => r.able.length === 0),
      waitingOn: open.map(label),
    };
  };

  const sequence = policy.mode === 'SEQUENTIAL' ? sequenceOf(policy.approvalSequence) : [];
  if (sequence.length > 0) {
    const reqs = sequence.map<Requirement>((s) => ({
      ...(s.userId ? { userId: s.userId } : { roleId: s.roleId }),
      order: s.order,
      done: approved.some((r) => r.sequenceOrder === s.order),
      able: s.userId
        ? (person.has(s.userId) && mayDecide(s.userId, true) ? [s.userId] : [])
        : holdersOf(s.roleId!).filter((id) => mayDecide(id, named.has(id))),
    }));
    const now = reqs.find((r) => !r.done);
    return ofRequirements(reqs, now ? [now] : [], now?.order ?? 0);
  }

  if (policy.mode === 'ALL_REQUIRED') {
    const approvers = new Set(approved.map((r) => r.approverId));
    // An approval nobody listed could give is an administrator standing in.
    const standIn = approved.some((r) => !named.has(r.approverId) && !policy.approverRoles.some((role) => person.get(r.approverId)?.roleId === role.id));
    const reqs: Requirement[] = [
      ...policy.approverUsers
        .filter((u) => person.has(u.id) || approvers.has(u.id)) // someone who has left cannot be waited for
        .map<Requirement>((u) => ({ userId: u.id, done: approvers.has(u.id), able: mayDecide(u.id, true) ? [u.id] : [] })),
      ...policy.approverRoles.map<Requirement>((r) => {
        const able = holdersOf(r.id).filter((id) => mayDecide(id, named.has(id)));
        const byHolder = approved.some((a) => person.get(a.approverId)?.roleId === r.id);
        return { roleId: r.id, done: byHolder || (standIn && able.length === 0), able };
      }),
    ];
    if (reqs.length > 0) return ofRequirements(reqs, reqs, 0);
  }

  // SINGLE, ANY, QUORUM, and a policy that names nobody.
  const needed = policy.mode === 'QUORUM' ? Math.max(1, policy.requiredCount) : 1;
  const count = new Set(approved.map((r) => r.approverId)).size;
  const roles = new Set(policy.approverRoles.map((r) => r.id));
  const able = dir.people
    .filter((p) => (named.has(p.id) || (!!p.roleId && roles.has(p.roleId))) && mayDecide(p.id, named.has(p.id)))
    .map((p) => p.id);
  const satisfied = count >= needed;
  return {
    satisfied,
    approvedCount: Math.min(count, needed),
    requiredCount: needed,
    step: 0,
    able: satisfied ? [] : able,
    stuck: !satisfied && able.length < needed - count,
    waitingOn: satisfied
      ? []
      : [
          ...policy.approverUsers.filter((u) => able.includes(u.id)).map((u) => label({ userId: u.id })),
          ...policy.approverRoles.map((r) => label({ roleId: r.id })),
        ],
  };
};

export interface Voter { id: string; roleId: string | null; isSuperAdmin: boolean }

export type Eligibility = { ok: true } | { ok: false; code: 'ALREADY_DECIDED' | 'OWN_RECORD' | 'NOT_YOUR_TURN' | 'NOT_AN_APPROVER'; reason: string };

/** May this person decide now, and if not, why not (in words for the screen)? */
export const eligibility = (
  policy: PolicyRules,
  state: ApprovalState,
  records: RecordRef[],
  voter: Voter,
  creatorId: string | null,
  secondPerson: boolean = secondPersonEnforced(),
): Eligibility => {
  const own = records.find((r) => r.approverId === voter.id);
  if (own) return { ok: false, code: 'ALREADY_DECIDED', reason: `You have already ${own.decision === 'APPROVED' ? 'approved' : 'rejected'} this` };
  if (state.able.includes(voter.id)) return { ok: true };

  const named = policy.approverUsers.some((u) => u.id === voter.id);
  const isCreator = voter.id === creatorId;
  if (isCreator && !policy.allowSelfApproval && !named && (secondPerson || !voter.isSuperAdmin)) {
    return { ok: false, code: 'OWN_RECORD', reason: 'You raised this record, so a second person has to approve it' };
  }
  if (voter.isSuperAdmin) {
    // Any one approval is enough, or nobody listed can give the missing one.
    const anyOne = policy.mode === 'SINGLE' || policy.mode === 'ANY' || policy.mode === 'QUORUM';
    if (anyOne || state.stuck) return { ok: true };
  }
  const listed =
    named ||
    policy.approverRoles.some((r) => r.id === voter.roleId) ||
    sequenceOf(policy.approvalSequence).some((s) => s.userId === voter.id || (!!s.roleId && s.roleId === voter.roleId));
  const who = state.waitingOn.map((w) => w.name).join(', ') || 'another approver';
  return listed
    ? { ok: false, code: 'NOT_YOUR_TURN', reason: `Waiting for ${who}` }
    : { ok: false, code: 'NOT_AN_APPROVER', reason: `Only ${who} can approve this` };
};

// ─── Instance lifecycle ────────────────────────────────────────────────────

const recordSelect = { approverId: true, decision: true, sequenceOrder: true } satisfies Prisma.ApprovalRecordSelect;
const instanceSelect = { id: true, deadlineAt: true, records: { select: recordSelect } } satisfies Prisma.ApprovalInstanceSelect;

const ensureInstance = async (tx: Db, ticketId: string, policy: LoadedPolicy) => {
  const open = await tx.approvalInstance.findFirst({ where: { ticketId, policyId: policy.id, status: 'PENDING' }, select: instanceSelect });
  if (open) return open;
  return tx.approvalInstance.create({
    data: {
      ticketId,
      policyId: policy.id,
      triggeringActionId: policy.actionId,
      status: 'PENDING',
      deadlineAt: policy.approvalSlaHours ? new Date(Date.now() + policy.approvalSlaHours * 3_600_000) : null,
      currentSequenceOrder: sequenceOf(policy.approvalSequence)[0]?.order ?? 1,
    },
    select: instanceSelect,
  });
};

/** On entry to a stage: open its approvals, so they show as waiting and their deadline runs. */
export const openApprovalsForStage = async (tx: Db, ticketId: string, stageId: string): Promise<void> => {
  for (const p of await activePoliciesFor(tx, [stageId])) await ensureInstance(tx, ticketId, p);
};

/** On leaving a stage: approvals still open there can no longer be given. */
export const invalidateOpenApprovals = async (
  tx: Db, ticketId: string, stageId: string, reason: string, actorId: string | null,
): Promise<void> => {
  const open = await tx.approvalInstance.findMany({
    where: { ticketId, status: 'PENDING', policy: { stageId } },
    select: { id: true, _count: { select: { records: true } } },
  });
  if (open.length === 0) return;
  await tx.approvalInstance.updateMany({
    where: { id: { in: open.map((o) => o.id) } },
    data: { status: 'INVALIDATED', invalidatedAt: new Date(), invalidatedReason: reason },
  });
  // Approvals already given are being set aside: that belongs in the trail.
  const withDecisions = open.filter((o) => o._count.records > 0).map((o) => o.id);
  if (withDecisions.length > 0) {
    await emitAuditEvent(tx, { ticketId }, 'APPROVAL_INVALIDATED', { instanceIds: withDecisions, stageId, reason }, actorId ? { id: actorId } : null);
  }
};

// ─── Deciding ──────────────────────────────────────────────────────────────

export const loadVoter = async (db: Db, userId: string): Promise<Voter> => {
  const u = await db.user.findUnique({ where: { id: userId }, select: { roleId: true, role: { select: { name: true } } } });
  return { id: userId, roleId: u?.roleId ?? null, isSuperAdmin: u?.role?.name === 'SUPER_ADMIN' };
};

const ERROR_STATUS = { ALREADY_DECIDED: 400, OWN_RECORD: 403, NOT_YOUR_TURN: 403, NOT_AN_APPROVER: 403 } as const;

/** Refuse before anything is signed or written. */
export const assertMayDecide = async (tx: Db, ticketId: string, policy: LoadedPolicy, actorId: string, creatorId: string | null) => {
  const [instance, dir, voter] = await Promise.all([ensureInstance(tx, ticketId, policy), loadDirectory(tx, [policy]), loadVoter(tx, actorId)]);
  const records = instance.records as RecordRef[];
  const state = evaluateApproval(policy, records, dir, creatorId);
  const e = eligibility(policy, state, records, voter, creatorId);
  if (!e.ok) throw new HttpError(ERROR_STATUS[e.code], `${e.reason}.`, { code: e.code === 'OWN_RECORD' ? 'SECOND_PERSON_REQUIRED' : e.code });
  return { instance, dir, voter, state };
};

export interface DecideResult {
  status: 'satisfied' | 'pending' | 'rejected';
  instanceId: string;
  remaining?: { rolesRequired: number; recordedApprovers: number; waitingOn: string[] };
}

/** Record one decision, already checked by `assertMayDecide`, and say where that leaves the approval. */
export const decide = async (
  tx: Db,
  params: {
    ticketId: string;
    policy: LoadedPolicy;
    checked: Awaited<ReturnType<typeof assertMayDecide>>;
    creatorId: string | null;
    decision: ApprovalDecision;
    comment?: string | null;
    actor: ActorContext;
  },
): Promise<DecideResult> => {
  const { policy, checked: { instance, dir, voter, state } } = params;
  const current = await tx.approvalInstance.findUnique({ where: { id: instance.id }, select: { status: true } });
  if (!current) throw NotFound('Approval not found');
  if (current.status !== 'PENDING') throw BadRequest('This approval has already been closed');

  const named = policy.approverUsers.some((u) => u.id === voter.id);
  const viaRole = !named && !!voter.roleId &&
    (policy.approverRoles.some((r) => r.id === voter.roleId) || sequenceOf(policy.approvalSequence).some((s) => s.roleId === voter.roleId));
  await tx.approvalRecord.create({
    data: {
      instanceId: instance.id,
      approverId: voter.id,
      approvedAsRoleId: viaRole ? voter.roleId : null,
      decision: params.decision,
      comment: params.comment ?? null,
      sequenceOrder: state.step,
    },
  });

  const facts = { instanceId: instance.id, policyId: policy.id, policyMode: policy.mode, comment: params.comment ?? null };
  if (params.decision === 'REJECTED') {
    await tx.approvalInstance.update({ where: { id: instance.id }, data: { status: 'REJECTED', completedAt: new Date() } });
    await emitAuditEvent(tx, { ticketId: params.ticketId }, 'APPROVAL_REJECTED', facts, params.actor);
    return { status: 'rejected', instanceId: instance.id };
  }

  const records: RecordRef[] = [...(instance.records as RecordRef[]), { approverId: voter.id, decision: 'APPROVED', sequenceOrder: state.step }];
  const after = evaluateApproval(policy, records, dir, params.creatorId);
  if (after.satisfied) {
    await tx.approvalInstance.update({ where: { id: instance.id }, data: { status: 'SATISFIED', completedAt: new Date() } });
    await emitAuditEvent(tx, { ticketId: params.ticketId }, 'APPROVAL_SATISFIED', facts, params.actor);
    return { status: 'satisfied', instanceId: instance.id };
  }

  if (after.step > 0) await tx.approvalInstance.update({ where: { id: instance.id }, data: { currentSequenceOrder: after.step } });
  await emitAuditEvent(tx, { ticketId: params.ticketId }, 'APPROVAL_DECISION_RECORDED', { ...facts, decision: 'APPROVED' }, params.actor);
  return {
    status: 'pending',
    instanceId: instance.id,
    remaining: { rolesRequired: after.requiredCount, recordedApprovers: after.approvedCount, waitingOn: after.waitingOn.map((w) => w.name) },
  };
};
