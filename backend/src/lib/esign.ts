/**
 * The one place a signing credential is checked (21 CFR 11.300(d), Annex 11 §12).
 *
 * Every electronic signature in the application comes through
 * `checkSigningCredential`: `verifySigner` (lib/lims-kit.ts), `recordSignature`
 * (modules/audit/compliance.service.ts) and anything added later. On a wrong
 * credential it
 *   - writes a SIGN_FAILED audit entry naming the record and the meaning
 *     (never the credential),
 *   - counts the attempt against the same counter as a failed sign-in, and
 *   - refuses while the account is locked, even with the right credential.
 */
import { prisma } from './prisma';
import { HttpError, NotFound, Unauthorized } from './httpError';
import { verifyPassword } from './password';
import { recordAudit } from './audit';
import { getAuditContext } from './audit-context';
import { env } from '../config/env';
import { accountLockedError, clearFailedAttempts, isLocked, registerFailedAttempt } from './account-lockout';

export interface SigningContext {
  /** The record being signed, when the caller knows it at this point. */
  entityType?: string | null;
  entityId?: string | null;
  /** What the signature would have meant, e.g. "Approved". */
  meaning?: string | null;
}

export interface VerifiedSigner {
  userId: string;
  userName: string;
}

const invalidCredentials = () =>
  new HttpError(401, 'Signature credential is incorrect.', { code: 'SIGNATURE_INVALID_CREDENTIALS' });

/**
 * Records a refused signature. The entry sits on the signed record when the
 * caller named it and on the user otherwise; in both cases it carries the
 * request that was being made, so a reviewer can see what was attempted.
 */
export const recordFailedSignature = async (
  user: { id: string; email?: string | null },
  ctx: SigningContext,
  why: string,
): Promise<void> => {
  const route = getAuditContext()?.route;
  const onRecord = !!(ctx.entityType && ctx.entityId);
  await recordAudit(
    {
      entityType: onRecord ? ctx.entityType! : 'User',
      entityId: onRecord ? ctx.entityId! : user.id,
      action: 'SIGN_FAILED',
      module: 'SECURITY',
      criticality: 'CRITICAL',
      entityLabel: user.email ?? null,
      field: route ?? null,
      newValue: ctx.meaning ?? null,
      reason: why,
    },
    { userId: user.id },
  );
};

/**
 * Check `credential` (signature PIN when enrolled, else the account password)
 * for `userId`. Returns the signer or throws; never returns on a wrong or
 * missing credential.
 */
export const checkSigningCredential = async (
  userId: string | undefined,
  credential: string | null | undefined,
  ctx: SigningContext = {},
): Promise<VerifiedSigner> => {
  if (!userId) throw Unauthorized('Authentication required to sign');
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, isActive: true, passwordHash: true, signaturePinHash: true, failedLoginCount: true, lockedUntil: true },
  });
  if (!user || !user.isActive) throw NotFound('User not found');

  if (isLocked(user)) {
    await recordFailedSignature(user, ctx, 'Account is locked');
    throw accountLockedError(user);
  }

  const hash = user.signaturePinHash ?? user.passwordHash;
  const ok = !!credential && !!hash && (await verifyPassword(credential, hash));
  if (!ok) {
    const { locked } = await registerFailedAttempt(user);
    await recordFailedSignature(
      user,
      ctx,
      locked ? `Incorrect signature credential — account locked for ${env.LOGIN_LOCK_MINUTES} minutes` : 'Incorrect signature credential',
    );
    throw invalidCredentials();
  }

  await clearFailedAttempts(user);
  return { userId: user.id, userName: user.name };
};
