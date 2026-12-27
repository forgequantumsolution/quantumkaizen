import { Prisma, type UserMfa } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { verifyPassword } from '../../lib/password';
import { BadRequest, Conflict, HttpError, NotFound, Unauthorized } from '../../lib/httpError';
import { recordAudit } from '../../lib/audit';
import {
  decryptSecret,
  deriveMfaKey,
  encryptSecret,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  looksLikeTotp,
  newRecoveryCodes,
  newTotpSecret,
  totpUri,
  verifyTotp,
} from '../../lib/mfa-crypto';

/**
 * MFA with an authenticator app (TOTP).
 *
 * State lives in two tables of its own (UserMfa, MfaRecoveryCode) and nothing
 * is added to User. A UserMfa row with `enabledAt = null` is an enrolment that
 * was started and not yet confirmed with a code; it has no effect on sign-in.
 */

const key = () => deriveMfaKey(env.MFA_ENCRYPTION_KEY, env.JWT_SECRET);

/** The MFA tables are missing: the migration has not been applied to this database. */
export const isMissingMfaTable = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2021' || err.code === 'P2022');

let warnedMissing = false;
const warnMissing = () => {
  if (warnedMissing) return;
  warnedMissing = true;
  console.warn('MFA tables are not in the database yet (apply migration 20261227090000_mfa). MFA is treated as not enrolled for every user.');
};

const notAvailable = () => new HttpError(503, 'MFA is not available yet: the database has not been upgraded. Ask an administrator.', { code: 'MFA_NOT_AVAILABLE' });

/**
 * The user's confirmed MFA enrolment, or null.
 *
 * Called on every sign-in, so it must never break one: when the tables do not
 * exist yet the user is simply "not enrolled".
 */
export const getEnabledMfa = async (userId: string): Promise<UserMfa | null> => {
  try {
    const row = await prisma.userMfa.findUnique({ where: { userId } });
    return row?.enabledAt ? row : null;
  } catch (err) {
    if (isMissingMfaTable(err)) { warnMissing(); return null; }
    throw err;
  }
};

export const getMfaStatus = async (userId: string) => {
  const required = env.MFA_REQUIRED === 'true';
  try {
    const row = await prisma.userMfa.findUnique({ where: { userId } });
    const enabled = !!row?.enabledAt;
    const recoveryCodesRemaining = enabled
      ? await prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } })
      : 0;
    return { available: true, enabled, enabledAt: row?.enabledAt ?? null, recoveryCodesRemaining, required };
  } catch (err) {
    if (isMissingMfaTable(err)) { warnMissing(); return { available: false, enabled: false, enabledAt: null, recoveryCodesRemaining: 0, required }; }
    throw err;
  }
};

const mfaAudit = async (
  user: { id: string; email: string },
  action: 'MFA_ENROLL' | 'MFA_DISABLE' | 'MFA_FAILED' | 'LOGIN_FAILED' | 'UPDATE',
  detail: string,
  actorId?: string,
) => {
  await recordAudit(
    {
      entityType: 'User',
      entityId: user.id,
      action,
      module: 'SECURITY',
      criticality: 'CRITICAL',
      entityLabel: user.email,
      field: 'mfa',
      newValue: detail,
      reason: action === 'MFA_FAILED' || action === 'LOGIN_FAILED' ? detail : null,
    },
    { userId: actorId ?? user.id },
  );
};

const assertNotLocked = (row: UserMfa) => {
  if (row.lockedUntil && row.lockedUntil > new Date()) {
    const mins = Math.max(1, Math.ceil((row.lockedUntil.getTime() - Date.now()) / 60_000));
    throw new HttpError(423, `Too many wrong verification codes. Try again in ${mins} minute${mins === 1 ? '' : 's'} or ask an administrator.`, { code: 'MFA_LOCKED' });
  }
};

/** Counts a wrong code; locks code entry after LOGIN_MAX_ATTEMPTS in a row. Returns true when it locked. */
const registerFailure = async (row: UserMfa): Promise<boolean> => {
  const count = row.failedCount + 1;
  const lock = count >= env.LOGIN_MAX_ATTEMPTS;
  await prisma.userMfa.update({
    where: { id: row.id },
    data: { failedCount: lock ? 0 : count, lockedUntil: lock ? new Date(Date.now() + env.LOGIN_LOCK_MINUTES * 60_000) : null },
  });
  return lock;
};

export type MfaMethod = 'totp' | 'recovery';

/**
 * Checks a code against the user's enrolment: a 6-digit authenticator code, or
 * a one-time recovery code. Both are consumed with a conditional update, so two
 * requests racing with the same code cannot both pass.
 */
const checkCode = async (row: UserMfa, code: string): Promise<MfaMethod | null> => {
  if (looksLikeTotp(code)) {
    let secret: string;
    try {
      secret = decryptSecret(row.secretEnc, key(), row.userId);
    } catch {
      // The key changed or the row was altered. Not the user's mistake.
      throw new HttpError(500, 'The stored MFA secret cannot be read. Ask an administrator to reset MFA for this account.', { code: 'MFA_SECRET_UNREADABLE' });
    }
    const step = verifyTotp(secret, code, { lastUsedStep: row.lastUsedStep });
    if (step === null) return null;
    const claimed = await prisma.userMfa.updateMany({
      where: { id: row.id, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }] },
      data: { lastUsedStep: step, failedCount: 0, lockedUntil: null },
    });
    return claimed.count === 1 ? 'totp' : null;
  }
  if (looksLikeRecoveryCode(code)) {
    const used = await prisma.mfaRecoveryCode.updateMany({
      where: { userId: row.userId, codeHash: hashRecoveryCode(code, key()), usedAt: null },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) return null;
    await prisma.userMfa.update({ where: { id: row.id }, data: { failedCount: 0, lockedUntil: null } });
    return 'recovery';
  }
  return null;
};

/**
 * Second step of sign-in. Returns how the user proved themselves; throws 401
 * on a wrong code. The caller issues the session.
 */
export const verifyLoginCode = async (user: { id: string; email: string }, code: string): Promise<MfaMethod> => {
  const row = await getEnabledMfa(user.id);
  if (!row) throw Unauthorized('Invalid credentials');
  assertNotLocked(row);
  const method = await checkCode(row, code);
  if (!method) {
    const locked = await registerFailure(row);
    await mfaAudit(user, 'LOGIN_FAILED', locked ? `Incorrect MFA code — code entry locked for ${env.LOGIN_LOCK_MINUTES} minutes` : 'Incorrect MFA code');
    throw new HttpError(401, 'That code is not correct. Check the authenticator app and try again.', { code: 'MFA_INVALID_CODE' });
  }
  if (method === 'recovery') await mfaAudit(user, 'UPDATE', 'Signed in with a recovery code');
  return method;
};

const loadUser = async (userId: string) => {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, passwordHash: true, isActive: true } });
  if (!u || !u.isActive) throw Unauthorized();
  return u;
};

// The session stays valid on a wrong password here: the web application reads
// the *_INVALID_CREDENTIALS code and shows the message without signing out.
const assertPassword = async (u: { id: string; email: string; passwordHash: string }, password: string, what: string) => {
  if (await verifyPassword(password, u.passwordHash)) return;
  await mfaAudit(u, 'MFA_FAILED', `Incorrect password (${what})`);
  throw new HttpError(401, 'The password is not correct.', { code: 'MFA_INVALID_CREDENTIALS' });
};

const wrapMissing = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (isMissingMfaTable(err)) { warnMissing(); throw notAvailable(); }
    throw err;
  }
};

/**
 * Starts (or restarts) enrolment: a new secret is stored, not yet active.
 * The password is asked for again so that a borrowed session cannot attach
 * somebody else's phone to the account.
 */
export const startEnrollment = (userId: string, password: string) =>
  wrapMissing(async () => {
    const u = await loadUser(userId);
    await assertPassword(u, password, 'MFA enrolment');
    const existing = await prisma.userMfa.findUnique({ where: { userId } });
    if (existing?.enabledAt) throw Conflict('MFA is already switched on for this account. Switch it off first to enrol a new device.');

    const secret = newTotpSecret();
    const secretEnc = encryptSecret(secret, key(), userId);
    await prisma.userMfa.upsert({
      where: { userId },
      create: { userId, secretEnc },
      update: { secretEnc, enabledAt: null, lastUsedStep: null, failedCount: 0, lockedUntil: null },
    });
    return { secret, otpauthUri: totpUri(secret, u.email, env.MFA_ISSUER), issuer: env.MFA_ISSUER, account: u.email };
  });

const replaceRecoveryCodes = async (tx: Prisma.TransactionClient, userId: string): Promise<string[]> => {
  const codes = newRecoveryCodes();
  await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
  await tx.mfaRecoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c, key()) })) });
  return codes;
};

/** Confirms enrolment with a first code. Returns the recovery codes: shown once, never again. */
export const confirmEnrollment = (userId: string, code: string) =>
  wrapMissing(async () => {
    const u = await loadUser(userId);
    const row = await prisma.userMfa.findUnique({ where: { userId } });
    if (!row) throw BadRequest('Start MFA set-up first.', { code: 'MFA_NOT_STARTED' });
    if (row.enabledAt) throw Conflict('MFA is already switched on for this account.');
    assertNotLocked(row);

    const step = looksLikeTotp(code) ? verifyTotp(decryptSecret(row.secretEnc, key(), userId), code) : null;
    if (step === null) {
      await registerFailure(row);
      await mfaAudit(u, 'MFA_FAILED', 'Incorrect code (MFA enrolment)');
      throw BadRequest('That code is not correct. Check the authenticator app and try again.', { code: 'MFA_INVALID_CODE' });
    }

    const recoveryCodes = await prisma.$transaction(async (tx) => {
      await tx.userMfa.update({ where: { id: row.id }, data: { enabledAt: new Date(), lastUsedStep: step, failedCount: 0, lockedUntil: null } });
      return replaceRecoveryCodes(tx, userId);
    });
    await mfaAudit(u, 'MFA_ENROLL', 'Authenticator app enrolled');
    return { recoveryCodes };
  });

/** Password and a current code (or a recovery code), both checked, for anything that weakens the account. */
const reauthenticate = async (userId: string, password: string, code: string, what: string) => {
  const u = await loadUser(userId);
  await assertPassword(u, password, what);
  const row = await prisma.userMfa.findUnique({ where: { userId } });
  if (!row?.enabledAt) throw BadRequest('MFA is not switched on for this account.', { code: 'MFA_NOT_ENABLED' });
  assertNotLocked(row);
  const method = await checkCode(row, code);
  if (!method) {
    await registerFailure(row);
    await mfaAudit(u, 'MFA_FAILED', `Incorrect code (${what})`);
    throw BadRequest('That code is not correct. Check the authenticator app and try again.', { code: 'MFA_INVALID_CODE' });
  }
  return { u, row };
};

export const disableMfa = (userId: string, password: string, code: string) =>
  wrapMissing(async () => {
    const { u } = await reauthenticate(userId, password, code, 'MFA switch-off');
    await prisma.$transaction([
      prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
      prisma.userMfa.deleteMany({ where: { userId } }),
    ]);
    await mfaAudit(u, 'MFA_DISABLE', 'Authenticator app removed by the user');
  });

export const regenerateRecoveryCodes = (userId: string, password: string, code: string) =>
  wrapMissing(async () => {
    const { u } = await reauthenticate(userId, password, code, 'new recovery codes');
    const recoveryCodes = await prisma.$transaction((tx) => replaceRecoveryCodes(tx, userId));
    await mfaAudit(u, 'UPDATE', 'Recovery codes replaced');
    return { recoveryCodes };
  });

/**
 * An administrator removes MFA from an account (lost phone and no recovery
 * codes). The user signs in with the password alone afterwards and enrols again.
 */
export const adminResetMfa = (targetUserId: string, actorId: string) =>
  wrapMissing(async () => {
    const target = await prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true, email: true } });
    if (!target) throw NotFound('User not found');
    const removed = await prisma.$transaction([
      prisma.mfaRecoveryCode.deleteMany({ where: { userId: targetUserId } }),
      prisma.userMfa.deleteMany({ where: { userId: targetUserId } }),
    ]);
    if (removed[1].count === 0) throw BadRequest('MFA is not switched on for this account.', { code: 'MFA_NOT_ENABLED' });
    await mfaAudit(target, 'MFA_DISABLE', 'MFA reset by an administrator', actorId);
  });
