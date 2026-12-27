/**
 * The one failed-credential counter of the application.
 *
 * A wrong password at sign-in, at the expired-password form and at an
 * electronic signature all count against the same account, and the account
 * locks at LOGIN_MAX_ATTEMPTS for LOGIN_LOCK_MINUTES. Kept in lib/ so that
 * the signing code does not have to import the auth module.
 */
import { prisma } from './prisma';
import { env } from '../config/env';
import { HttpError } from './httpError';
import { invalidateSessionState } from './session-state';

export interface LockState {
  failedLoginCount: number;
  lockedUntil: Date | null;
}

/** Pure: what the counter becomes after one more wrong credential. */
export const nextLockState = (
  current: Pick<LockState, 'failedLoginCount'>,
  now: Date = new Date(),
  maxAttempts: number = env.LOGIN_MAX_ATTEMPTS,
  lockMinutes: number = env.LOGIN_LOCK_MINUTES,
): LockState & { locked: boolean } => {
  const count = current.failedLoginCount + 1;
  const locked = count >= maxAttempts;
  return {
    locked,
    failedLoginCount: locked ? 0 : count,
    lockedUntil: locked ? new Date(now.getTime() + lockMinutes * 60_000) : null,
  };
};

export const isLocked = (u: Pick<LockState, 'lockedUntil'>, now: Date = new Date()): boolean =>
  !!u.lockedUntil && u.lockedUntil.getTime() > now.getTime();

export const lockMinutesLeft = (u: Pick<LockState, 'lockedUntil'>, now: Date = new Date()): number =>
  u.lockedUntil ? Math.max(1, Math.ceil((u.lockedUntil.getTime() - now.getTime()) / 60_000)) : 0;

export const accountLockedError = (u: Pick<LockState, 'lockedUntil'>): HttpError => {
  const mins = lockMinutesLeft(u);
  return new HttpError(423, `Account locked after too many wrong passwords. Try again in ${mins} minute${mins === 1 ? '' : 's'} or ask an administrator.`, { code: 'ACCOUNT_LOCKED' });
};

/** Count one wrong credential against the account. Returns whether it is now locked. */
export const registerFailedAttempt = async (u: { id: string; failedLoginCount: number }): Promise<{ locked: boolean }> => {
  const next = nextLockState(u);
  await prisma.user.update({
    where: { id: u.id },
    data: { failedLoginCount: next.failedLoginCount, lockedUntil: next.lockedUntil },
  });
  if (next.locked) {
    // The session check caches the lock state for a short time; drop it so the
    // open sessions of a locked account stop at once (lib/session-state.ts).
    invalidateSessionState(u.id);
  }
  return { locked: next.locked };
};

/** A correct credential clears the count (only writes when there is something to clear). */
export const clearFailedAttempts = async (u: { id: string; failedLoginCount: number }): Promise<void> => {
  if (u.failedLoginCount > 0) await prisma.user.update({ where: { id: u.id }, data: { failedLoginCount: 0 } });
};
