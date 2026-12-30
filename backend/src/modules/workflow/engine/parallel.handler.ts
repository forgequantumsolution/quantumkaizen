import type { JoinType, Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

type Edges = Map<string, string[]>;

/** Every stage reachable from `start`, `start` included, without going through `stopAt`. Pure. */
export const reachable = (edges: Edges, start: string, stopAt: string | null): string[] => {
  const seen = new Set<string>();
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (id === stopAt || seen.has(id)) continue;
    seen.add(id);
    queue.push(...(edges.get(id) ?? []));
  }
  return [...seen];
};

const loadEdges = async (tx: Tx, stageId: string) => {
  const { workflowId } = await tx.workflowStage.findUniqueOrThrow({ where: { id: stageId }, select: { workflowId: true } });
  const [rows, joins] = await Promise.all([
    tx.workflowTransition.findMany({
      where: { workflowId, isDeleted: false }, orderBy: { branchOrder: 'asc' }, select: { fromStageId: true, toStageId: true },
    }),
    tx.workflowStage.findMany({ where: { workflowId, stageType: 'JOIN', isDeleted: false }, select: { id: true } }),
  ]);
  const edges: Edges = new Map();
  for (const r of rows) edges.set(r.fromStageId, [...(edges.get(r.fromStageId) ?? []), r.toStageId]);
  return { edges, joinIds: joins.map((j) => j.id) };
};

/** The first join that every branch leads to, for a fork saved without naming its join. Pure. */
export const inferJoin = (edges: Edges, joinIds: string[], starts: string[]): string | null => {
  const sets = starts.map((s) => reachable(edges, s, null));
  const common = joinIds.filter((j) => sets.every((s) => s.includes(j)));
  if (common.length <= 1) return common[0] ?? null;
  // The nearest is the one from which the others can still be reached.
  return common.find((j) => common.every((other) => other === j || reachable(edges, j, null).includes(other))) ?? common[0]!;
};

/**
 * A ticket passes a fork: one ParallelBranchTracking row per branch.
 * branchPath is every stage the branch may visit before the join, so the join
 * can tell which branch has arrived.
 */
export const startBranches = async (
  tx: Tx,
  params: { ticketId: string; forkStageId: string; joinStageId: string | null; branchStartStageIds: string[] },
): Promise<void> => {
  const { edges, joinIds } = await loadEdges(tx, params.forkStageId);
  const joinStageId = params.joinStageId ?? inferJoin(edges, joinIds, params.branchStartStageIds);

  // Sent back to before the fork and through it again: the earlier round is over.
  await tx.parallelBranchTracking.updateMany({
    where: { ticketId: params.ticketId, forkStageId: params.forkStageId, status: 'ACTIVE' },
    data: { status: 'CANCELLED', completedAt: new Date() },
  });
  for (const startId of params.branchStartStageIds) {
    await tx.parallelBranchTracking.create({
      data: {
        ticketId: params.ticketId,
        forkStageId: params.forkStageId,
        joinStageId,
        branchPath: reachable(edges, startId, joinStageId) as Prisma.InputJsonValue,
        status: 'ACTIVE',
      },
    });
  }
};

export const hasOpenBranch = async (tx: Tx, ticketId: string, forkStageId: string): Promise<boolean> =>
  (await tx.parallelBranchTracking.count({ where: { ticketId, forkStageId, status: 'ACTIVE' } })) > 0;

const pathOf = (v: Prisma.JsonValue): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/**
 * A branch reaches a join. AND: go on when no branch is still open. OR: the
 * first one is enough, and the stages the other branches are on are closed.
 */
export const arriveAtJoin = async (
  tx: Tx,
  params: { ticketId: string; joinStageId: string; cameFromId: string; joinType: JoinType },
): Promise<{ proceed: boolean; cancelledStages: { id: string; name: string }[] }> => {
  const active = await tx.parallelBranchTracking.findMany({
    where: { ticketId: params.ticketId, joinStageId: params.joinStageId, status: 'ACTIVE' },
    orderBy: { startedAt: 'asc' },
    select: { id: true, forkStageId: true, branchPath: true },
  });
  // Nothing is waiting here (a decision led to this join): walk through.
  if (active.length === 0) return { proceed: true, cancelledStages: [] };

  const arrived =
    active.find((b) => pathOf(b.branchPath).includes(params.cameFromId)) ??
    // A branch that runs from the fork straight to the join has an empty path.
    active.find((b) => b.forkStageId === params.cameFromId && pathOf(b.branchPath).length === 0) ??
    active[0]!;
  await tx.parallelBranchTracking.update({ where: { id: arrived.id }, data: { status: 'COMPLETED', completedAt: new Date() } });

  const others = active.filter((b) => b.id !== arrived.id);
  if (params.joinType === 'AND') return { proceed: others.length === 0, cancelledStages: [] };

  if (others.length > 0) {
    await tx.parallelBranchTracking.updateMany({
      where: { id: { in: others.map((b) => b.id) } },
      data: { status: 'CANCELLED', completedAt: new Date() },
    });
  }
  const own = new Set(pathOf(arrived.branchPath));
  const otherStageIds = [...new Set(others.flatMap((b) => pathOf(b.branchPath)))].filter((id) => !own.has(id));
  if (otherStageIds.length === 0) return { proceed: true, cancelledStages: [] };
  // Tracking, not currentStages: a sibling entered moments ago in this same move
  // is already tracked but not connected to the flow yet.
  const open = await tx.ticketStageTracking.findMany({
    where: { ticketId: params.ticketId, isActive: true, stageId: { in: otherStageIds } },
    select: { stageId: true, stageName: true },
  });
  return { proceed: true, cancelledStages: open.map((s) => ({ id: s.stageId!, name: s.stageName })) };
};

/** The ticket stops, or goes back to before the fork: nothing is waiting at a join any more. */
export const cancelBranchesContaining = async (tx: Tx, ticketId: string, stageId: string | null): Promise<string[]> => {
  const active = await tx.parallelBranchTracking.findMany({ where: { ticketId, status: 'ACTIVE' }, select: { id: true, forkStageId: true, branchPath: true } });
  const forks = stageId === null ? null : new Set(active.filter((b) => pathOf(b.branchPath).includes(stageId)).map((b) => b.forkStageId));
  const hit = forks === null ? active : active.filter((b) => forks.has(b.forkStageId));
  if (hit.length > 0) {
    await tx.parallelBranchTracking.updateMany({ where: { id: { in: hit.map((b) => b.id) } }, data: { status: 'CANCELLED', completedAt: new Date() } });
  }
  return [...new Set(hit.flatMap((b) => pathOf(b.branchPath)))];
};
