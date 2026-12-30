import type { JoinType, Prisma, StageType, SplitType } from '@prisma/client';
import { BadRequest } from '../../../lib/httpError';
import { closeStageTracking, openStageTracking } from './tracking.layer';
import { evaluateCondition, hasCondition, type ConditionVars } from './decision.layer';
import { arriveAtJoin, hasOpenBranch, startBranches } from './parallel.handler';
import type { ActorContext } from './types';

type Tx = Prisma.TransactionClient;

export interface GraphStage {
  id: string;
  name: string;
  workflowId: string;
  stageType: StageType;
  splitType: SplitType | null;
  joinType: JoinType | null;
  joinPointId: string | null;
}

export const graphStageSelect = {
  id: true, name: true, workflowId: true, stageType: true, splitType: true, joinType: true, joinPointId: true,
} satisfies Prisma.WorkflowStageSelect;

export interface Path {
  stageId: string;
  branchName: string | null;
  condition: string | null;
}

/** People work on these. Fork, join and decision steps are routing only. */
export const isRoutingStage = (t: StageType): boolean => t === 'FORK' || t === 'JOIN' || t === 'DECISION';

/**
 * Which way out? Pure, so the rule is unit-tested.
 *  - an ordinary stage or a join has one way out (the first, if a definition
 *    published before that was checked has several);
 *  - a decision takes the first path whose condition is met, otherwise the
 *    path without a condition;
 *  - a fork takes every path, unless it is set to XOR (then as a decision) or
 *    OR (every path whose condition is met).
 */
export const choosePaths = (
  stage: Pick<GraphStage, 'name' | 'stageType' | 'splitType'>,
  paths: Path[],
  vars: ConditionVars,
): Path[] => {
  if (paths.length === 0) return [];
  if (stage.stageType !== 'FORK' && stage.stageType !== 'DECISION') return paths.slice(0, 1);

  const split: SplitType = stage.stageType === 'DECISION' ? 'XOR' : stage.splitType ?? 'AND';
  if (split === 'AND') return paths;

  const matching = paths.filter((p) => hasCondition(p.condition) && evaluateCondition(p.condition, vars));
  const otherwise = paths.filter((p) => !hasCondition(p.condition));
  if (split === 'OR') {
    const taken = [...matching, ...otherwise];
    if (taken.length > 0) return taken;
  } else {
    const taken = matching[0] ?? otherwise[0];
    if (taken) return [taken];
  }
  throw BadRequest(
    `No path out of "${stage.name}" matches this record. Ask an administrator to add an "Otherwise" path to the workflow.`,
    { code: 'NO_MATCHING_PATH' },
  );
};

const pathsFrom = async (tx: Tx, stageId: string): Promise<Path[]> => {
  const rows = await tx.workflowTransition.findMany({
    where: { fromStageId: stageId, isDeleted: false, toStage: { isDeleted: false } },
    orderBy: { branchOrder: 'asc' },
    select: { toStageId: true, branchName: true, condition: true },
  });
  return rows.map((t) => ({ stageId: t.toStageId, branchName: t.branchName, condition: t.condition }));
};

export interface RouteResult {
  /** Stages people now work on. */
  entered: { id: string; name: string }[];
  /** Stages closed as a side effect: the other branches of a join where the first one is enough. */
  cancelled: { id: string; name: string }[];
}

/**
 * Move on from a stage the ticket has just left, passing straight through
 * fork, join and decision steps until every path rests on a stage where
 * somebody has work to do, or ends.
 */
export const routeOnward = async (
  tx: Tx,
  params: { ticketId: string; from: GraphStage; vars: ConditionVars; actor: ActorContext | null },
): Promise<RouteResult> => {
  const result: RouteResult = { entered: [], cancelled: [] };
  // Publishing refuses loops; this stops an old or hand-made definition.
  let budget = 200;

  const leave = async (from: GraphStage): Promise<void> => {
    if (--budget < 0) throw BadRequest('This workflow loops without reaching a stage. Ask an administrator to correct it.');
    const chosen = choosePaths(from, await pathsFrom(tx, from.id), params.vars);
    if (from.stageType === 'FORK' && chosen.length > 0) {
      await startBranches(tx, {
        ticketId: params.ticketId,
        forkStageId: from.id,
        joinStageId: from.joinPointId,
        branchStartStageIds: chosen.map((c) => c.stageId),
      });
    }
    for (const [i, next] of chosen.entries()) {
      // A join where the first branch is enough may already have moved the ticket on.
      if (i > 0 && from.stageType === 'FORK' && !(await hasOpenBranch(tx, params.ticketId, from.id))) break;
      await arrive(next.stageId, from.id);
    }
  };

  const arrive = async (stageId: string, cameFromId: string): Promise<void> => {
    const stage = await tx.workflowStage.findUnique({ where: { id: stageId }, select: graphStageSelect });
    if (!stage) return;

    if (stage.stageType === 'JOIN') {
      const { proceed, cancelledStages } = await arriveAtJoin(tx, {
        ticketId: params.ticketId, joinStageId: stage.id, cameFromId, joinType: stage.joinType ?? 'AND',
      });
      for (const c of cancelledStages) {
        await closeStageTracking(tx, {
          ticketId: params.ticketId, stageId: c.id, performedById: params.actor?.id ?? null,
          remarks: 'Not needed: another branch was completed first',
        });
        result.cancelled.push(c);
        result.entered = result.entered.filter((e) => e.id !== c.id);
      }
      if (!proceed) return;
    }

    // Two branches may meet on the same stage; it is one visit, not two.
    const alreadyThere = await tx.ticketStageTracking.count({ where: { ticketId: params.ticketId, stageId: stage.id, isActive: true } });
    if (alreadyThere === 0) await openStageTracking(tx, params.ticketId, stage, params.actor);
    if (!isRoutingStage(stage.stageType)) {
      if (!result.entered.some((e) => e.id === stage.id)) result.entered.push({ id: stage.id, name: stage.name });
      return;
    }
    await closeStageTracking(tx, { ticketId: params.ticketId, stageId: stage.id, performedById: null });
    await leave(stage);
  };

  await leave(params.from);
  return result;
};
