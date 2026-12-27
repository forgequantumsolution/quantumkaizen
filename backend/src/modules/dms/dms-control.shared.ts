/**
 * DMS document control — helpers shared by the copy, print, change-request,
 * distribution and type services.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError, NotFound } from '../../lib/httpError';
import { resolveSiteScope } from '../../middleware/permissions';
import { versionStatus, type VersionStatus } from './dms-control.rules';

// ─────────────────────────── "Not set up yet" ───────────────────────────

/** The table or column is not in the database: the migration has not been applied. */
export const isNotSetUp = (e: unknown): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && (e.code === 'P2021' || e.code === 'P2022');

export const notSetUp = () =>
  new HttpError(503, 'This feature is not set up yet: apply the database migration', { code: 'FEATURE_NOT_SET_UP' });

/** Run a document-control operation; a missing table answers 503 with a plain message, not 500. */
export const guarded = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    if (isNotSetUp(e)) throw notSetUp();
    throw e;
  }
};

/**
 * Run a follow-up step of an existing DMS operation (issue, approve, retire).
 * It must never fail that operation: before the migration is applied it does
 * nothing, and any other failure is logged and left for the daily sweep.
 */
export const bestEffort = async <T>(what: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    // eslint-disable-next-line no-console
    if (!isNotSetUp(e)) console.error(`[dms] ${what} failed`, e);
    return fallback;
  }
};

// ─────────────────────────── Site scope ───────────────────────────

export const siteOf = async (userId?: string): Promise<string | null> => {
  if (!userId) return null;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { siteId: true } });
  return u?.siteId ?? null;
};

/**
 * Rows the caller may see: everything for a holder of "view all sites",
 * otherwise the caller's own site plus records that belong to no site.
 */
export const siteWhere = async (userId?: string): Promise<{ OR?: Array<{ siteId: string | null | { in: string[] } }> }> => {
  if (!userId) return {};
  const scope = await resolveSiteScope(userId);
  if (scope.all) return {};
  return { OR: [{ siteId: null }, { siteId: { in: scope.siteIds } }] };
};

// ─────────────────────────── Names ───────────────────────────

export const userNames = async (ids: Array<string | null | undefined>): Promise<Map<string, string>> => {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map();
  const rows = await prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
  return new Map(rows.map((u) => [u.id, u.name]));
};

// ─────────────────────────── Documents ───────────────────────────

/** Version fields without the stored content, which can be megabytes. */
export const VERSION_LIGHT = {
  id: true, version: true, versionLabel: true, contentType: true, isLocked: true,
  fileName: true, fileMime: true, fileSize: true, createdAt: true,
} as const;

export const loadDoc = async (id: string) => {
  const d = await prisma.document.findFirst({
    where: { id, isDeleted: false },
    select: {
      id: true, docNumber: true, title: true, type: true, status: true, currentVersionId: true,
      effectiveDate: true, reviewDueDate: true, departmentId: true, ownerId: true,
      versions: { select: VERSION_LIGHT, orderBy: { version: 'desc' } },
    },
  });
  if (!d) throw NotFound('Document not found');
  return d;
};
export type LoadedDoc = Awaited<ReturnType<typeof loadDoc>>;

export const statusOfVersion = (d: LoadedDoc, versionId: string): VersionStatus => {
  const v = d.versions.find((x) => x.id === versionId);
  if (!v) throw NotFound('Version not found');
  const current = d.versions.find((x) => x.id === d.currentVersionId) ?? null;
  return versionStatus({
    docStatus: d.status,
    currentVersion: current?.version ?? null,
    version: { version: v.version, isLocked: v.isLocked, isCurrent: v.id === d.currentVersionId },
  });
};

export const docLabels = async (ids: string[]) => {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, { doc_number: string; title: string; status: string }>();
  const rows = await prisma.document.findMany({ where: { id: { in: unique } }, select: { id: true, docNumber: true, title: true, status: true } });
  return new Map(rows.map((d) => [d.id, { doc_number: d.docNumber, title: d.title, status: d.status as string }]));
};
