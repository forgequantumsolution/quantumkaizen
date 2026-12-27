/**
 * Password re-use and forced change (21 CFR 11.300(b), Annex 11 §12).
 *
 *  - A new password must differ from the current one and from the previous
 *    ones, PASSWORD_HISTORY_COUNT in total (default 5). Earlier hashes are kept
 *    in PasswordHistory (migration 20261228090000_part11_hardening). Until that
 *    table exists only the current password is compared.
 *  - A password set by an administrator is marked as "must be changed": the
 *    change date is set to the epoch, which the sign-in reads as expired
 *    whatever PASSWORD_MAX_AGE_DAYS is. No new column is needed for it.
 */
import { prismaBase } from './prisma';
import { env } from '../config/env';
import { HttpError } from './httpError';
import { verifyPassword } from './password';
import { ifTableExists } from './session-state';

/** `passwordChangedAt` of a password its owner has to replace at next sign-in. */
export const MUST_CHANGE_SENTINEL = new Date(0);

export const mustChangePassword = (u: { passwordChangedAt: Date | null }): boolean =>
  !!u.passwordChangedAt && u.passwordChangedAt.getTime() === MUST_CHANGE_SENTINEL.getTime();

/** What an administrator-set password gets as its change date. */
export const adminSetPasswordDate = (now: Date = new Date()): Date =>
  env.FORCE_PASSWORD_CHANGE_ON_RESET === 'true' ? MUST_CHANGE_SENTINEL : now;

export const passwordReusedError = (count: number) =>
  new HttpError(400, count > 1 ? `The new password must differ from your last ${count} passwords.` : 'The new password must differ from the current one.', { code: 'PASSWORD_REUSED' });

/** Pure: is `candidate` one of the given hashes? `verify` is injectable for tests. */
export const matchesAny = async (
  candidate: string,
  hashes: string[],
  verify: (plain: string, hash: string) => Promise<boolean> = verifyPassword,
): Promise<boolean> => {
  for (const h of hashes) if (await verify(candidate, h)) return true;
  return false;
};

/** Refuse a new password that is the current one or one of the remembered ones. */
export const assertPasswordNotReused = async (userId: string, currentHash: string, candidate: string): Promise<void> => {
  const keep = env.PASSWORD_HISTORY_COUNT;
  if (keep <= 0) return;
  const earlier = keep > 1
    ? await ifTableExists(
        'PasswordHistory',
        () => prismaBase.passwordHistory.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: keep - 1, select: { passwordHash: true } }),
        [],
      )
    : [];
  if (await matchesAny(candidate, [currentHash, ...earlier.map((e) => e.passwordHash)])) throw passwordReusedError(keep);
};

/** Remember the hash that is being replaced, and drop what is older than the rule needs. */
export const rememberPassword = async (userId: string, replacedHash: string): Promise<void> => {
  const keep = env.PASSWORD_HISTORY_COUNT;
  if (keep <= 1) return;
  await ifTableExists(
    'PasswordHistory',
    async () => {
      await prismaBase.passwordHistory.create({ data: { userId, passwordHash: replacedHash } });
      const stale = await prismaBase.passwordHistory.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, skip: keep - 1, select: { id: true } });
      if (stale.length) await prismaBase.passwordHistory.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
      return true;
    },
    false,
  );
};
