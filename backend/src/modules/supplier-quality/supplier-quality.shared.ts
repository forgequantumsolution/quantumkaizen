/** Small helpers shared by the supplier-quality services. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Forbidden, HttpError, NotFound } from '../../lib/httpError';
import { canUseSite, type SiteScope } from '../../middleware/permissions';
import { resolveConfig, type SupplierQualityConfig } from './supplier-quality.rules';

/** Who is acting: the user, the sites they may see, and the permission keys they hold. */
export interface Ctx { userId: string; scope: SiteScope; keys: Set<string> }

export const NOT_SET_UP = 'This feature is not set up yet: apply the database migration';

/** True for "table does not exist" / "column does not exist": the migration has not been applied. */
export const isMissingTable = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2021' || err.code === 'P2022');

/** Turns a missing-table error into a 503 the client can explain; anything else is passed through. */
export const asNotSetUp = (err: unknown): unknown =>
  isMissingTable(err) ? new HttpError(503, NOT_SET_UP, { code: 'MIGRATION_NOT_APPLIED' }) : err;

/**
 * `where` for a table whose `siteId` is the receiving site and null means every
 * site. A requested site outside the user's scope never widens what they see.
 */
export const siteWhere = (scope: SiteScope, requested?: string | null): { OR?: Array<{ siteId: string | null | { in: string[] } }> } => {
  if (scope.all) return requested ? { OR: [{ siteId: null }, { siteId: requested }] } : {};
  const ids = requested && scope.siteIds.includes(requested) ? [requested] : scope.siteIds;
  return { OR: [{ siteId: null }, { siteId: { in: ids } }] };
};

/** Refuse a write for a site the user is not allowed to act for. A record for every site (null) needs the all-sites scope. */
export const assertSite = (ctx: Ctx, siteId: string | null | undefined, what = 'this record'): void => {
  if (siteId ? canUseSite(ctx.scope, siteId) : true) return;
  throw Forbidden(`You cannot change ${what}: it belongs to another site.`);
};

export const mustSupplier = async (id: string) => {
  const s = await prisma.supplier.findFirst({ where: { id, isDeleted: false } });
  if (!s) throw NotFound('Supplier not found');
  return s;
};

export const userNameOf = async (id?: string | null): Promise<string | null> => {
  if (!id) return null;
  const u = await prisma.user.findUnique({ where: { id }, select: { name: true } });
  if (!u) throw NotFound('User not found');
  return u.name;
};

export const siteNames = async (ids: Array<string | null | undefined>): Promise<Map<string, string>> => {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await prisma.site.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } });
  return new Map(rows.map((r) => [r.id, r.name]));
};

export const loadConfig = async (): Promise<SupplierQualityConfig> =>
  resolveConfig(await prisma.supplierQualityConfig.findUnique({ where: { id: 'default' } }));
