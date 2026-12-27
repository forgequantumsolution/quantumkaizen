/** On-the-job training: thin HTTP adapters. All logic lives in the services. */
import type { Request, Response } from 'express';
import { Unauthorized } from '../../lib/httpError';
import * as svc from './ojt.service';
import * as report from './ojt-report.service';
import type { BoardInput, ListInput, MatrixInput, TaskListInput } from './ojt.schema';

const uid = (req: Request): string => {
  if (!req.user?.userId) throw Unauthorized();
  return req.user.userId;
};
const id = (req: Request) => req.params.id as string;
const q = <T>(req: Request) => req.query as unknown as T;
const term = (req: Request) => (typeof req.query.q === 'string' && req.query.q ? req.query.q : undefined);

// Views
export const my = async (req: Request, res: Response) => res.json(await report.my(uid(req)));
export const queue = async (req: Request, res: Response) => res.json(await report.queue(uid(req)));
export const matrix = async (req: Request, res: Response) => res.json(await report.matrix(q<MatrixInput>(req), uid(req)));
export const board = async (req: Request, res: Response) => res.json(await report.board(q<BoardInput>(req), uid(req)));

// Tasks
export const listTasks = async (req: Request, res: Response) => res.json(await svc.listTasks(q<TaskListInput>(req)));
export const getTask = async (req: Request, res: Response) => res.json(await svc.getTask(id(req), uid(req)));
export const createTask = async (req: Request, res: Response) => res.status(201).json(await svc.createTask(req.body, uid(req)));
export const updateTask = async (req: Request, res: Response) => res.json(await svc.updateTask(id(req), req.body, uid(req)));
export const publishTask = async (req: Request, res: Response) => res.json(await svc.publishTask(id(req), req.body, uid(req)));
export const newTaskVersion = async (req: Request, res: Response) => res.status(201).json(await svc.newTaskVersion(id(req), uid(req)));
export const retireTask = async (req: Request, res: Response) => res.json(await svc.retireTask(id(req), req.body.reason, uid(req)));

// Requirements
export const listRequirements = async (_req: Request, res: Response) => res.json(await svc.listRequirements());
export const createRequirement = async (req: Request, res: Response) => res.status(201).json(await svc.createRequirement(req.body, uid(req)));
export const updateRequirement = async (req: Request, res: Response) => res.json(await svc.updateRequirement(id(req), req.body, uid(req)));
export const applyRequirements = async (req: Request, res: Response) => res.json(await svc.applyRequirements(uid(req)));

// Qualification records
export const list = async (req: Request, res: Response) => res.json(await svc.list(q<ListInput>(req), uid(req)));
export const exportRows = async (req: Request, res: Response) => res.json(await svc.exportRows(q<ListInput>(req), uid(req)));
export const assign = async (req: Request, res: Response) => res.status(201).json(await svc.assign(req.body, uid(req)));
export const get = async (req: Request, res: Response) => res.json(await svc.getById(id(req), uid(req)));
export const transition = async (req: Request, res: Response) => res.json(await svc.transition(id(req), req.body, uid(req)));
export const recordObservation = async (req: Request, res: Response) => res.status(201).json(await svc.recordObservation(id(req), req.body, uid(req)));
export const acknowledgeObservation = async (req: Request, res: Response) => res.json(await svc.acknowledgeObservation(id(req), req.params.obsId as string, req.body, uid(req)));
export const requalify = async (req: Request, res: Response) => res.status(201).json(await svc.requalify(id(req), req.body, uid(req)));
export const history = async (req: Request, res: Response) => res.json(await svc.history(id(req), uid(req)));
export const signatures = async (req: Request, res: Response) => res.json(await svc.signatures(id(req), uid(req)));

// Pickers
export const users = async (req: Request, res: Response) => res.json(await svc.lookups.users(term(req)));
export const courses = async (req: Request, res: Response) => res.json(await svc.lookups.courses(term(req)));
export const documents = async (req: Request, res: Response) => res.json(await svc.lookups.documents(term(req)));
export const roles = async (req: Request, res: Response) => res.json(await svc.lookups.roles(term(req)));
export const departments = async (req: Request, res: Response) => res.json(await svc.lookups.departments(term(req)));
export const tasks = async (req: Request, res: Response) => res.json(await svc.lookups.tasks(term(req)));
