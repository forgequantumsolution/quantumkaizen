/**
 * Server-side session control (21 CFR 11.10(d), Annex 11 §12).
 *
 * A bearer token is checked against the account on every request, so that
 *   - a deactivated account,
 *   - a locked account,
 *   - a session the user signed out of (RevokedSession), and
 *   - every session opened before an administrator reset the password
 *     (UserSecurityState.sessionsValidAfter)
 * stop working without waiting for the token to expire.
 *
 * The answer is cached per user and per session for a short time (the same
 * 30 s as the permission cache) and dropped in this process the moment the
 * application changes it, so the cost is one small read per user per window.
 *
 * RevokedSession and UserSecurityState come with the migration
 * 20261228090000_part11_hardening. Until it is applied the tables do not exist:
 * that is treated as "nothing revoked", never as an error, so sign-in and every
 * request keep working. The isActive / lock checks need no new table.
 */
import { Prisma } from '@prisma/client';
import { prismaBase } from './prisma';

const TTL_MS = 30_000;
/** How long a "table does not exist" answer is remembered. */
const ABSENT_TTL_MS = 5 * 60_000;

export type SessionRefusal = 'ACCOUNT_DEACTIVATED' | 'ACCOUNT_LOCKED' | 'SESSION_REVOKED' | 'SESSION_SUPERSEDED';

interface UserState {
  exists: boolean;
  isActive: boolean;
  lockedUntil: Date | null;
  /** Seconds since epoch; tokens issued before it are refused. */
  validAfterSec: number | null;
  expires: number;
}

const users = new Map<string, UserState>();
const sessions = new Map<string, { revoked: boolean; expires: number }>();
const absentUntil = new Map<string, number>();

/** Prisma's "table / column does not exist" errors: the migration is not applied yet. */
export const isMissingTable = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2021' || err.code === 'P2022');

/**
 * Run a query on a table that may not exist yet. Returns `fallback` when the
 * table is missing and remembers that for a few minutes, so a database without
 * the migration is not asked again on every request.
 */
export const ifTableExists = async <T>(table: string, query: () => Promise<T>, fallback: T): Promise<T> => {
  const until = absentUntil.get(table);
  if (until && until > Date.now()) return fallback;
  try {
    const out = await query();
    absentUntil.delete(table);
    return out;
  } catch (err) {
    if (!isMissingTable(err)) throw err;
    absentUntil.set(table, Date.now() + ABSENT_TTL_MS);
    return fallback;
  }
};

const loadUser = async (userId: string): Promise<UserState> => {
  const hit = users.get(userId);
  if (hit && hit.expires > Date.now()) return hit;
  const u = await prismaBase.user.findUnique({ where: { id: userId }, select: { isActive: true, lockedUntil: true } });
  const sec = u
    ? await ifTableExists('UserSecurityState', () => prismaBase.userSecurityState.findUnique({ where: { userId }, select: { sessionsValidAfter: true } }), null)
    : null;
  const state: UserState = {
    exists: !!u,
    isActive: u?.isActive ?? false,
    lockedUntil: u?.lockedUntil ?? null,
    validAfterSec: sec?.sessionsValidAfter ? Math.floor(sec.sessionsValidAfter.getTime() / 1000) : null,
    expires: Date.now() + TTL_MS,
  };
  users.set(userId, state);
  return state;
};

const isRevoked = async (sessionId: string): Promise<boolean> => {
  const hit = sessions.get(sessionId);
  if (hit && hit.expires > Date.now()) return hit.revoked;
  const row = await ifTableExists('RevokedSession', () => prismaBase.revokedSession.findUnique({ where: { sessionId }, select: { sessionId: true } }), null);
  sessions.set(sessionId, { revoked: !!row, expires: Date.now() + TTL_MS });
  if (sessions.size > 20_000) for (const [k, v] of sessions) if (v.expires <= Date.now()) sessions.delete(k);
  return !!row;
};

/** Pure decision, unit-tested: why a token may no longer be used, or null. */
export const refusalFor = (
  state: Pick<UserState, 'exists' | 'isActive' | 'lockedUntil' | 'validAfterSec'>,
  token: { iat?: number },
  revoked: boolean,
  now: Date = new Date(),
): SessionRefusal | null => {
  if (!state.exists || !state.isActive) return 'ACCOUNT_DEACTIVATED';
  if (state.lockedUntil && state.lockedUntil.getTime() > now.getTime()) return 'ACCOUNT_LOCKED';
  if (revoked) return 'SESSION_REVOKED';
  if (state.validAfterSec !== null && typeof token.iat === 'number' && token.iat < state.validAfterSec) return 'SESSION_SUPERSEDED';
  return null;
};

/** Why this (already signature-verified) token must be refused, or null when it may be used. */
export const sessionRefusal = async (token: { userId: string; sessionId?: string; iat?: number }): Promise<SessionRefusal | null> => {
  const state = await loadUser(token.userId);
  const revoked = token.sessionId ? await isRevoked(token.sessionId) : false;
  return refusalFor(state, token, revoked);
};

/** Drop the cached answer for a user (deactivation, lock, unlock, reset), or for everyone. */
export const invalidateSessionState = (userId?: string): void => {
  if (userId) users.delete(userId);
  else { users.clear(); sessions.clear(); absentUntil.clear(); }
};

/**
 * End one session (sign-out). Returns false when the table is not there yet:
 * the caller still answers 200, the browser still drops its token.
 */
export const revokeSession = async (token: { userId: string; sessionId?: string; exp?: number }, reason = 'sign-out'): Promise<boolean> => {
  if (!token.sessionId) return false;
  const sessionId = token.sessionId;
  const expiresAt = token.exp ? new Date(token.exp * 1000) : null;
  const done = await ifTableExists(
    'RevokedSession',
    async () => {
      await prismaBase.revokedSession.upsert({
        where: { sessionId },
        create: { sessionId, userId: token.userId, reason, expiresAt },
        update: {},
      });
      return true;
    },
    false,
  );
  sessions.set(sessionId, { revoked: done, expires: Date.now() + TTL_MS });
  return done;
};

/** End every session of a user opened before now (administrator password reset). */
export const endAllSessions = async (userId: string): Promise<boolean> => {
  const now = new Date();
  const done = await ifTableExists(
    'UserSecurityState',
    async () => {
      await prismaBase.userSecurityState.upsert({
        where: { userId },
        create: { userId, sessionsValidAfter: now },
        update: { sessionsValidAfter: now },
      });
      return true;
    },
    false,
  );
  users.delete(userId);
  return done;
};
