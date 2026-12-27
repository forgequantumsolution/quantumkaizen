/**
 * The live state of every module: the installed licence and the switches, read
 * from the database and cached briefly. Everything that enforces a module (the
 * API gate, the permission filter, jobs, cross-module calls) asks here.
 */
import { prisma } from '../prisma';
import { typeIdFromKey } from '../rbac-workflow-types';
import { typeIdFromFindingKey } from '../rbac-findings';
import { checkLicense, licenseRequired, type LicensePayload } from './license';
import { computeStatuses, type ModuleState, type ModuleStatus } from './status';
import { moduleForPermission, moduleForWorkflowType } from './registry';

export interface Snapshot {
  /** evaluation = no licence installed and none required: every module is available. */
  mode: 'licensed' | 'evaluation' | 'unlicensed';
  license: LicensePayload | null;
  /** The organisation id: the value a licence is bound to. */
  deploymentId: string | null;
  statuses: ModuleStatus[];
  byKey: Map<string, ModuleStatus>;
  /** workflow type id → the module its tickets belong to. */
  typeModule: Map<string, string>;
}

const TTL_MS = 30_000;
let cached: { at: number; value: Snapshot } | null = null;
let warned = false;

/** A table from a migration that has not been applied yet reads as empty. */
const tolerant = async <T>(read: () => Promise<T>, empty: T): Promise<T> => {
  try {
    return await read();
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== 'P2021' && code !== 'P2022') throw e;
    if (!warned) { warned = true; console.warn('[modules] licensing tables are missing: apply the module_licensing migration.'); }
    return empty;
  }
};

export async function deploymentId(): Promise<string | null> {
  return (await prisma.organization.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } }))?.id ?? null;
}

async function load(): Promise<Snapshot> {
  const [settings, current, types, dep] = await Promise.all([
    tolerant(() => prisma.moduleSetting.findMany({ select: { moduleKey: true, enabled: true } }), []),
    tolerant(() => prisma.license.findFirst({ where: { isCurrent: true }, orderBy: { uploadedAt: 'desc' }, select: { raw: true } }), null),
    prisma.workflowType.findMany({ select: { id: true, name: true } }),
    deploymentId(),
  ]);

  // Verified again on every load: a stored licence is trusted only while it
  // still checks out against the key and this deployment.
  let license: LicensePayload | null = null;
  if (current) {
    const check = checkLicense(current.raw);
    if (check.ok && check.payload.deployment_id === dep) license = check.payload;
  }
  const required = licenseRequired();
  const statuses = computeStatuses({ license, required, settings: Object.fromEntries(settings.map((s) => [s.moduleKey, s.enabled])), now: new Date() });
  return {
    mode: license ? 'licensed' : required ? 'unlicensed' : 'evaluation',
    license, deploymentId: dep, statuses,
    byKey: new Map(statuses.map((s) => [s.key, s])),
    typeModule: new Map(types.map((t) => [t.id, moduleForWorkflowType(t.name)])),
  };
}

export async function moduleSnapshot(): Promise<Snapshot> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  const value = await load();
  cached = { at: Date.now(), value };
  return value;
}

/** Call after a licence or a switch changes. */
export const invalidateModuleCache = () => { cached = null; };

/** The state of one module. A key that is not a module (platform functions) is always on. */
export async function moduleState(key: string): Promise<ModuleState> {
  return (await moduleSnapshot()).byKey.get(key)?.state ?? 'on';
}

/** True when a module can be changed, not just viewed. For cross-module calls and jobs. */
export const moduleActive = async (key: string): Promise<boolean> => (await moduleState(key)) === 'on';

/** The module a permission key belongs to, including the per-workflow-type keys. */
export function permissionModule(key: string, snap: Snapshot): string | null {
  const typeId = typeIdFromKey(key) ?? typeIdFromFindingKey(key);
  if (typeId) return snap.typeModule.get(typeId) ?? 'qms.custom';
  return moduleForPermission(key);
}

export type PermissionAvailability = 'not_licensed' | 'disabled' | 'read_only' | null;

/** Why granting a permission has no effect right now, or null when it works. */
export function permissionAvailability(key: string, snap: Pick<Snapshot, 'byKey' | 'typeModule'>): PermissionAvailability {
  const mod = permissionModule(key, snap as Snapshot);
  const st = mod ? snap.byKey.get(mod) : undefined;
  if (!st || st.state === 'on') return null;
  if (st.state === 'read_only') return key.endsWith('.read') ? null : 'read_only';
  return st.licensed ? 'disabled' : 'not_licensed';
}

/**
 * Remove the permissions of modules that are not available: all of them for a
 * module that is off, everything except reading for one that is read-only.
 * The client builds its menus from these keys, so this one filter is also what
 * hides an unavailable module's screens.
 */
export async function filterByModules(keys: Set<string>): Promise<Set<string>> {
  const snap = await moduleSnapshot();
  const out = new Set<string>();
  for (const key of keys) {
    const mod = permissionModule(key, snap);
    const state = mod ? snap.byKey.get(mod)?.state ?? 'on' : 'on';
    if (state === 'on' || (state === 'read_only' && key.endsWith('.read'))) out.add(key);
  }
  return out;
}
