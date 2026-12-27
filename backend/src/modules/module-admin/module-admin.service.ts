/**
 * Modules and licence: what is available, the administrator's switches, and
 * installing a licence. See docs/MODULE-LICENSING-and-production-readiness-plan.md.
 */
import { hashRecordNow } from '../../lib/signature-hash';
import { prisma } from '../../lib/prisma';
import { BadRequest, Conflict, NotFound } from '../../lib/httpError';
import { recordAudit } from '../../lib/audit';
import { verifySigner } from '../../lib/lims-kit';
import { invalidatePermissionCache } from '../../middleware/permissions';
import { moduleDef, childrenOf } from '../../lib/modules/registry';
import { checkLicense, licenseRequired, type LicensePayload } from '../../lib/modules/license';
import { computeStatuses, type ModuleStatus } from '../../lib/modules/status';
import { deploymentId, invalidateModuleCache, moduleSnapshot } from '../../lib/modules/state';
import type { InstallLicenseInput, ToggleInput } from './module-admin.schema';

const EXPIRY_WARNING_DAYS = 30;

/** Named users and sites in use, against the licence limits. */
async function usage(license: LicensePayload | null) {
  const [users, sites] = await Promise.all([prisma.user.count({ where: { isActive: true } }), prisma.site.count({ where: { isActive: true } })]);
  return {
    named_users: { used: users, limit: license?.limits.named_users ?? null },
    sites: { used: sites, limit: license?.limits.sites ?? null },
  };
}

/** What every signed-in user's client needs: the state of each module. */
export async function overview() {
  const snap = await moduleSnapshot();
  return {
    mode: snap.mode,
    modules: snap.statuses,
    warnings: snap.statuses.filter((s) => s.licensed && s.days_left !== null && s.days_left <= EXPIRY_WARNING_DAYS && !s.parent)
      .map((s) => ({ module: s.key, name: s.name, days_left: s.days_left!, in_grace: s.in_grace, state: s.state })),
  };
}

/** The administrator's view: the same, plus the licence itself and the limits. */
export async function adminOverview() {
  const snap = await moduleSnapshot();
  const base = await overview();
  const current = snap.license && await prisma.license.findFirst({ where: { isCurrent: true }, orderBy: { uploadedAt: 'desc' }, select: { id: true, uploadedAt: true, uploadedByName: true } });
  return {
    ...base,
    deployment_id: snap.deploymentId,
    license_required: licenseRequired(),
    license: snap.license && {
      licence_id: snap.license.licence_id, customer: snap.license.customer, issued_at: snap.license.issued_at, grace_days: snap.license.grace_days,
      installed_at: current?.uploadedAt ?? null, installed_by: current?.uploadedByName ?? null,
    },
    usage: await usage(snap.license),
  };
}

const sign = async (userId: string, signer: { userName: string }, entityType: string, entityId: string, meaning: string, reason: string, change: { field: string; oldValue: string | null; newValue: string }, label: string) => {
  const auditEntryId = await recordAudit(
    { entityType, entityId, entityLabel: label, action: 'SIGN', module: 'ADMIN', criticality: 'CRITICAL', field: change.field, oldValue: change.oldValue, newValue: change.newValue, reason },
    { userId },
  );
  await prisma.eSignature.create({
    data: { entityType, entityId, meaning, meaningCode: meaning.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), userId, userName: signer.userName, auditEntryId, recordHash: await hashRecordNow(prisma, entityType, entityId, meaning) },
  });
};

/** Switch a licensed module on or off. Nothing is deleted either way. */
export async function setEnabled(key: string, input: ToggleInput, userId: string) {
  const def = moduleDef(key);
  if (!def) throw NotFound('No such module.');
  const before = (await moduleSnapshot()).byKey.get(key)!;
  if (!before.licensed) throw Conflict(`${def.name} is not included in your licence, so it cannot be switched on or off.`);
  if (before.enabled === input.enabled) throw Conflict(`${def.name} is already switched ${input.enabled ? 'on' : 'off'}.`);
  const signer = await verifySigner({ credential: input.credential, reason: input.reason }, userId);

  await prisma.moduleSetting.upsert({
    where: { moduleKey: key },
    create: { moduleKey: key, enabled: input.enabled, reason: input.reason, updatedById: userId, updatedByName: signer.userName },
    update: { enabled: input.enabled, reason: input.reason, updatedById: userId, updatedByName: signer.userName },
  });
  await sign(userId, signer, 'ModuleSetting', key, input.enabled ? 'Module switched on' : 'Module switched off', input.reason,
    { field: 'enabled', oldValue: String(before.enabled), newValue: String(input.enabled) }, def.name);
  invalidateModuleCache();
  invalidatePermissionCache();
  return { ...(await adminOverview()), affected: [key, ...childrenOf(key)] };
}

/** Check a licence text against the key and this deployment, without installing it. */
async function verified(text: string): Promise<LicensePayload> {
  const check = checkLicense(text);
  if (!check.ok) throw BadRequest(check.error, { code: 'LICENSE_INVALID' });
  const dep = await deploymentId();
  if (check.payload.deployment_id !== dep) {
    throw BadRequest('This licence was issued for a different installation. Send your deployment id to the vendor and ask for a licence for it.', { code: 'LICENSE_WRONG_DEPLOYMENT' });
  }
  return check.payload;
}

/** What installing a licence would change, module by module. Installs nothing. */
export async function previewLicense(text: string) {
  const payload = await verified(text);
  const snap = await moduleSnapshot();
  const settings = Object.fromEntries(snap.statuses.map((s) => [s.key, s.enabled]));
  const after = computeStatuses({ license: payload, required: true, settings, now: new Date() });
  const changes = after.map((a: ModuleStatus) => {
    const b = snap.byKey.get(a.key)!;
    return { module: a.key, name: a.name, parent: a.parent, before: b.state, after: a.state, licensed: a.licensed, expires_at: a.expires_at, days_left: a.days_left };
  });
  return {
    licence_id: payload.licence_id, customer: payload.customer, issued_at: payload.issued_at, grace_days: payload.grace_days,
    limits: payload.limits, usage: await usage(payload), changes,
    losing_access: changes.filter((c) => c.before !== 'off' && c.after === 'off').map((c) => c.name),
  };
}

export async function installLicense(input: InstallLicenseInput, userId: string) {
  const payload = await verified(input.license);
  const signer = await verifySigner({ credential: input.credential, reason: input.reason }, userId);
  const previous = (await moduleSnapshot()).license;

  // One batch, not an interactive transaction: an interactive one times out
  // after 5 s on a slow database link and would leave the install half done.
  const [, row] = await prisma.$transaction([
    prisma.license.updateMany({ where: { isCurrent: true }, data: { isCurrent: false } }),
    prisma.license.create({
      data: { raw: input.license.trim(), payload, licenceId: payload.licence_id, customer: payload.customer, isCurrent: true, uploadedById: userId, uploadedByName: signer.userName, reason: input.reason },
      select: { id: true },
    }),
  ]);
  await sign(userId, signer, 'License', row.id, 'Licence installed', input.reason,
    { field: 'licence_id', oldValue: previous?.licence_id ?? null, newValue: payload.licence_id }, `Licence for ${payload.customer}`);
  invalidateModuleCache();
  invalidatePermissionCache();
  return adminOverview();
}

export async function licenseHistory() {
  const rows = await prisma.license.findMany({
    orderBy: { uploadedAt: 'desc' }, take: 50,
    select: { id: true, licenceId: true, customer: true, isCurrent: true, uploadedAt: true, uploadedByName: true, reason: true, payload: true },
  });
  return rows.map(({ payload, ...r }) => ({ ...r, modules: Object.keys((payload as unknown as LicensePayload).modules ?? {}) }));
}

// ── Limits, checked where users and sites are created ─────────────────────────

/** Refuse a new active user once the licensed number of named users is reached. */
export async function assertUserLimit() {
  const limit = (await moduleSnapshot()).license?.limits.named_users;
  if (limit == null) return;
  if (await prisma.user.count({ where: { isActive: true } }) >= limit) {
    throw Conflict(`Your licence covers ${limit} active users and all of them are in use. Deactivate a user or ask the vendor for more.`);
  }
}

/** Refuse a new site once the licensed number of sites is reached. */
export async function assertSiteLimit() {
  const limit = (await moduleSnapshot()).license?.limits.sites;
  if (limit == null) return;
  if (await prisma.site.count({ where: { isActive: true } }) >= limit) {
    throw Conflict(`Your licence covers ${limit} sites and all of them are in use. Ask the vendor for more.`);
  }
}
