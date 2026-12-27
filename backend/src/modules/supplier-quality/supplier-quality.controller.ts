/** Supplier qualification controllers: thin, no logic. Each builds the acting context and calls a service. */
import type { Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { getEffectivePermissionKeys, resolveSiteScope } from '../../middleware/permissions';
import * as svc from './supplier-quality.service';
import * as asl from './asl.service';
import * as qual from './qualification.service';
import * as scar from './scar.service';
import * as cards from './scorecard.service';
import { getDashboard } from './supplier-quality-analytics.service';
import type { Ctx } from './supplier-quality.shared';
import type * as S from './supplier-quality.schema';

const ctxOf = async (req: Request): Promise<Ctx> => {
  const userId = req.user!.userId;
  const [scope, keys] = await Promise.all([resolveSiteScope(userId), getEffectivePermissionKeys(userId)]);
  return { userId, scope, keys };
};
const id = (req: Request) => req.params.id as string;
const childId = (req: Request) => req.params.childId as string;
const query = <T>(req: Request) => req.query as unknown as T;

// ── Board, settings, pickers ──
export const dashboard = async (req: Request, res: Response) => res.json(await getDashboard(query<S.DashboardQuery>(req), await ctxOf(req)));
export const getConfig = async (_req: Request, res: Response) => res.json(await svc.getConfig());
export const updateConfig = async (req: Request, res: Response) => res.json(await svc.updateConfig(req.body as S.UpdateConfigInput, await ctxOf(req)));
/** People, sites and LIMS products to choose from in the module's forms. */
export const options = async (req: Request, res: Response) => {
  const ctx = await ctxOf(req);
  const [users, sites, products] = await Promise.all([
    prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' }, take: 1000 }),
    prisma.site.findMany({ where: { isActive: true, ...(ctx.scope.all ? {} : { id: { in: ctx.scope.siteIds } }) }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.product.findMany({ where: { isDeleted: false, isActive: true }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' }, take: 2000 }),
  ]);
  res.json({ users, sites, products, all_sites: ctx.scope.all });
};

// ── Suppliers ──
export const listSuppliers = async (req: Request, res: Response) => res.json(await svc.listSuppliers(query<S.ListSuppliersQuery>(req), await ctxOf(req)));
export const getSupplier = async (req: Request, res: Response) => res.json(await svc.getSupplier(id(req), await ctxOf(req)));
export const createSupplier = async (req: Request, res: Response) => res.status(201).json(await svc.createSupplier(req.body as S.CreateSupplierInput, await ctxOf(req)));
export const updateProfile = async (req: Request, res: Response) => res.json(await svc.updateProfile(id(req), req.body as S.UpdateProfileInput, await ctxOf(req)));

export const createSite = async (req: Request, res: Response) => res.status(201).json(await svc.saveSite(id(req), null, req.body as S.SiteUpsertInput, await ctxOf(req)));
export const updateSite = async (req: Request, res: Response) => res.json(await svc.saveSite(id(req), childId(req), req.body as S.SiteUpsertInput, await ctxOf(req)));
export const createContact = async (req: Request, res: Response) => res.status(201).json(await svc.saveContact(id(req), null, req.body as S.ContactUpsertInput, await ctxOf(req)));
export const updateContact = async (req: Request, res: Response) => res.json(await svc.saveContact(id(req), childId(req), req.body as S.ContactUpsertInput, await ctxOf(req)));
export const createMaterial = async (req: Request, res: Response) => res.status(201).json(await svc.saveMaterial(id(req), null, req.body as S.MaterialUpsertInput, await ctxOf(req)));
export const updateMaterial = async (req: Request, res: Response) => res.json(await svc.saveMaterial(id(req), childId(req), req.body as S.MaterialUpsertInput, await ctxOf(req)));
export const createCertificate = async (req: Request, res: Response) => res.status(201).json(await svc.saveCertificate(id(req), null, req.body as S.CertificateUpsertInput, await ctxOf(req)));
export const updateCertificate = async (req: Request, res: Response) => res.json(await svc.saveCertificate(id(req), childId(req), req.body as S.CertificateUpsertInput, await ctxOf(req)));
export const createAgreement = async (req: Request, res: Response) => res.status(201).json(await svc.saveAgreement(id(req), null, req.body as S.AgreementUpsertInput, await ctxOf(req)));
export const updateAgreement = async (req: Request, res: Response) => res.json(await svc.saveAgreement(id(req), childId(req), req.body as S.AgreementUpsertInput, await ctxOf(req)));

export const listAudits = async (req: Request, res: Response) => res.json(await svc.listAudits(id(req)));
export const linkAudit = async (req: Request, res: Response) => res.status(201).json(await svc.linkAudit(id(req), req.body as S.LinkAuditInput, await ctxOf(req)));
export const unlinkAudit = async (req: Request, res: Response) => res.json(await svc.unlinkAudit(id(req), childId(req), await ctxOf(req)));
export const auditOptions = async (req: Request, res: Response) => res.json(await svc.auditOptions((req.query as { search?: string }).search));
export const history = async (req: Request, res: Response) => res.json(await svc.history(id(req)));

// ── Approved supplier list ──
export const listAsl = async (req: Request, res: Response) => res.json(await asl.listAsl(query<S.ListAslQuery>(req), await ctxOf(req)));
export const createAslEntry = async (req: Request, res: Response) => res.status(201).json(await asl.createEntry(req.body as S.CreateAslEntryInput, await ctxOf(req)));
export const transitionAsl = async (req: Request, res: Response) => res.json(await asl.transition(id(req), req.body as S.AslTransitionInput, await ctxOf(req)));
export const requalifications = async (req: Request, res: Response) => res.json(await asl.requalificationWorklist(query<S.RequalificationQuery>(req), await ctxOf(req)));

// ── Qualification ──
export const startQualification = async (req: Request, res: Response) => res.status(201).json(await qual.startQualification(id(req), req.body as S.StartQualificationInput, await ctxOf(req)));
export const getQualification = async (req: Request, res: Response) => res.json(await qual.getQualification(id(req)));
export const updateStep = async (req: Request, res: Response) => res.json(await qual.updateStep(id(req), childId(req), req.body as S.StepUpdateInput, await ctxOf(req)));
export const decideQualification = async (req: Request, res: Response) => res.json(await qual.decide(id(req), req.body as S.DecideQualificationInput, await ctxOf(req)));
export const cancelQualification = async (req: Request, res: Response) => res.json(await qual.cancel(id(req), (req.body as { reason: string }).reason, await ctxOf(req)));

// ── SCAR ──
export const listScars = async (req: Request, res: Response) => res.json(await scar.listScars(query<S.ListScarQuery>(req), await ctxOf(req)));
export const getScar = async (req: Request, res: Response) => res.json(await scar.getScar(id(req), await ctxOf(req)));
export const createScar = async (req: Request, res: Response) => res.status(201).json(await scar.createScar(req.body as S.CreateScarInput, await ctxOf(req)));
export const updateScar = async (req: Request, res: Response) => res.json(await scar.updateScar(id(req), req.body as S.UpdateScarInput, await ctxOf(req)));
export const transitionScar = async (req: Request, res: Response) => res.json(await scar.transitionScar(id(req), req.body as S.ScarTransitionInput, await ctxOf(req)));

// ── Scorecard ──
export const listScorecards = async (req: Request, res: Response) => res.json(await cards.listScorecards(id(req)));
export const suggestScorecard = async (req: Request, res: Response) => {
  const q = query<{ from: Date; to: Date }>(req);
  res.json(await cards.suggest(id(req), q.from, q.to, await ctxOf(req)));
};
export const saveScorecard = async (req: Request, res: Response) => res.json(await cards.saveScorecard(id(req), req.body as S.SaveScorecardInput, await ctxOf(req)));
