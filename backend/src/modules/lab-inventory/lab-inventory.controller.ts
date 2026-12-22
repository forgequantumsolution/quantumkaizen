import type { Request, Response } from 'express';
import * as svc from './lab-inventory.service';

const uid = (req: Request) => req.user?.userId;
const id = (req: Request) => req.params.id as string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = (req: Request) => req.query as any;

export const overview = async (_req: Request, res: Response) => res.json(await svc.getOverview());

// reagents
export const listReagents = async (req: Request, res: Response) => res.json(await svc.listReagents(q(req)));
export const createReagent = async (req: Request, res: Response) => res.status(201).json(await svc.createReagent(req.body, uid(req)));
export const releaseReagent = async (req: Request, res: Response) => res.json(await svc.releaseReagent(id(req), req.body, uid(req)));
export const quarantineReagent = async (req: Request, res: Response) => res.json(await svc.quarantineReagent(id(req), req.body, uid(req)));
export const consumeReagent = async (req: Request, res: Response) => res.json(await svc.consumeReagent(id(req), req.body));

// reference standards
export const listRefStds = async (req: Request, res: Response) => res.json(await svc.listRefStds(q(req)));
export const createRefStd = async (req: Request, res: Response) => res.status(201).json(await svc.createRefStd(req.body, uid(req)));
export const releaseRefStd = async (req: Request, res: Response) => res.json(await svc.moveRefStd(id(req), 'RELEASED', req.body, uid(req)));
export const recallRefStd = async (req: Request, res: Response) => res.json(await svc.moveRefStd(id(req), 'RECALLED', req.body, uid(req)));
export const disposeRefStd = async (req: Request, res: Response) => res.json(await svc.moveRefStd(id(req), 'DISPOSED', req.body, uid(req)));
export const issueRefStd = async (req: Request, res: Response) => res.json(await svc.issueRefStd(id(req), req.body, uid(req)));

// working standards
export const listWorkingStds = async (req: Request, res: Response) => res.json(await svc.listWorkingStds(q(req)));
export const prepareWorkingStd = async (req: Request, res: Response) => res.status(201).json(await svc.prepareWorkingStd(req.body, uid(req)));
export const verifyWorkingStd = async (req: Request, res: Response) => res.json(await svc.decideWorkingStd(id(req), 'RELEASED', req.body, uid(req)));
export const rejectWorkingStd = async (req: Request, res: Response) => res.json(await svc.decideWorkingStd(id(req), 'REJECTED', req.body, uid(req)));

// recipes + solutions
export const listRecipes = async (req: Request, res: Response) => res.json(await svc.listRecipes(q(req)));
export const createRecipe = async (req: Request, res: Response) => res.status(201).json(await svc.createRecipe(req.body, uid(req)));
export const updateRecipe = async (req: Request, res: Response) => res.json(await svc.updateRecipe(id(req), req.body, uid(req)));
export const approveRecipe = async (req: Request, res: Response) => res.json(await svc.moveRecipe(id(req), 'APPROVED', req.body, uid(req)));
export const retireRecipe = async (req: Request, res: Response) => res.json(await svc.moveRecipe(id(req), 'RETIRED', req.body, uid(req)));
export const listSolutions = async (req: Request, res: Response) => res.json(await svc.listSolutions(q(req)));
export const prepareSolution = async (req: Request, res: Response) => res.status(201).json(await svc.prepareSolution(req.body, uid(req)));
export const discardSolution = async (req: Request, res: Response) => res.json(await svc.discardSolution(id(req), uid(req)));

// columns
export const listColumns = async (req: Request, res: Response) => res.json(await svc.listColumns(q(req)));
export const createColumn = async (req: Request, res: Response) => res.status(201).json(await svc.createColumn(req.body, uid(req)));
export const setColumnStatus = async (req: Request, res: Response) => res.json(await svc.setColumnStatus(id(req), req.body, uid(req)));

// analyst authorisation
export const listAuthorisations = async (req: Request, res: Response) => res.json(await svc.listAuthorisations(q(req)));
export const grantAuthorisation = async (req: Request, res: Response) => res.status(201).json(await svc.grantAuthorisation(req.body, uid(req)));
export const revokeAuthorisation = async (req: Request, res: Response) => res.json(await svc.revokeAuthorisation(id(req), req.body, uid(req)));
