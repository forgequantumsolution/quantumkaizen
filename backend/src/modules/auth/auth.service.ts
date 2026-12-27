import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { hashPassword, verifyPassword } from '../../lib/password';
import { SessionEndedError, signMfaChallenge, signToken, verifyMfaChallenge, MFA_CHALLENGE_TTL_SECONDS, type JwtPayload } from '../../lib/jwt';
import { BadRequest, Conflict, Forbidden, HttpError, Unauthorized } from '../../lib/httpError';
import { env } from '../../config/env';
import { computeEffectivePermissions } from '../../lib/effective-permissions';
import { recordAudit } from '../../lib/audit';
import { syncMatrixForUser } from '../lms/lms-assign.service';
import { getEnabledMfa, verifyLoginCode } from './mfa.service';
import { PASSWORD_LOGIN_ADMIN_ROLE, passwordLoginAdminsOnly } from './sso.config';
import type { ChangePasswordInput, LoginInput, MfaVerifyInput, RegisterInput } from './auth.schema';
import { accountLockedError, isLocked, registerFailedAttempt } from '../../lib/account-lockout';
import { assertPasswordNotReused, mustChangePassword, rememberPassword } from '../../lib/password-history';
import { revokeSession } from '../../lib/session-state';

const publicUserSelect = {
  id: true,
  email: true,
  name: true,
  employeeId: true,
  firstName: true,
  lastName: true,
  designation: true,
  avatarUrl: true,
  isActive: true,
  departmentId: true,
  roleId: true,
  siteId: true,
  createdAt: true,
  updatedAt: true,
  site: { select: { id: true, code: true, name: true } },
  department: { select: { id: true, code: true, name: true } },
  role: {
    select: {
      id: true,
      name: true,
      permissions: { select: { key: true } },
    },
  },
} satisfies Prisma.UserSelect;

type RawUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

/**
 * Shape the public user payload and attach the flattened effective-permission
 * list. Permissions come from the shared resolver (role ∪ department ∪ user
 * GRANT − user DENY, SUPER_ADMIN → all) so /login and /me never drift from the
 * route guard. Existing users (no dept grants / overrides) resolve identically.
 */
const flatten = async (user: RawUser) => {
  const { role, site, ...rest } = user;
  const permissions = [...(await computeEffectivePermissions(user.id))];
  // Sites the user may see/switch in the navbar. viewAll holders (admins) get
  // every active site; everyone else is pinned to their own assigned site.
  const canViewAll = permissions.includes('site.view_all');
  const allowedSites = canViewAll
    ? await prisma.site.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true },
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      })
    : site
      ? [site]
      : [];
  return {
    ...rest,
    site: site ?? null,
    allowedSites,
    role: role ? { id: role.id, name: role.name } : null,
    permissions,
  };
};

export const registerUser = async (input: RegisterInput) => {
  if (env.ALLOW_SELF_REGISTRATION !== 'true') throw Forbidden('Sign-up is closed. Ask an administrator to create your account.');
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw Conflict('Email already in use');

  const passwordHash = await hashPassword(input.password);

  const user = await prisma.user.create({
    data: {
      email: input.email,
      name: input.name,
      passwordHash,
      passwordChangedAt: new Date(),
    },
    select: publicUserSelect,
  });

  // Self-registration is a join too — same treatment as an admin-created user
  // (see applyTrainingMatrix in user.service.ts). Never allowed to fail signup.
  try {
    await syncMatrixForUser(user.id);
  } catch {
    // Swallowed by design: a matrix misconfiguration must not block registration.
  }

  const token = signToken({
    userId: user.id,
    email: user.email,
    name: user.name,
    sessionId: randomUUID(),
  });
  return { user: await flatten(user), token };
};

/**
 * Records a rejected authentication attempt.
 *
 * Failed logins are the events a security review looks for first, and they are
 * the ones the system never wrote down before. The attempted address is
 * recorded (it is an identifier, not a secret); the submitted password never is.
 * A miss on an unknown address is still recorded — repeated attempts against
 * addresses that do not exist is exactly the pattern worth seeing.
 */
export const recordFailedLogin = async (email: string, userId: string | null, why: string) => {
  await recordAudit({
    entityType: 'User',
    entityId: userId ?? 'unknown',
    action: 'LOGIN_FAILED',
    module: 'SECURITY',
    criticality: 'CRITICAL',
    entityLabel: email,
    newValue: email,
    reason: why,
  });
};

export const loginUser = async (input: LoginInput) => {
  const dbUser = await prisma.user.findUnique({ where: { email: input.email } });
  if (!dbUser) {
    await recordFailedLogin(input.email, null, 'No account for this address');
    throw Unauthorized('Invalid credentials');
  }
  if (!dbUser.isActive) {
    await recordFailedLogin(input.email, dbUser.id, 'Account is deactivated');
    throw Unauthorized('Invalid credentials');
  }

  // A locked account refuses even the right password until the lock runs out,
  // so a guessing attack cannot keep trying behind the scenes.
  if (isLocked(dbUser)) {
    await recordFailedLogin(input.email, dbUser.id, 'Account is locked');
    throw accountLockedError(dbUser);
  }

  const ok = await verifyPassword(input.password, dbUser.passwordHash);
  if (!ok) {
    // One counter for sign-in, the expired-password form and electronic
    // signatures (lib/account-lockout.ts).
    const { locked: lock } = await registerFailedAttempt(dbUser);
    await recordFailedLogin(input.email, dbUser.id, lock ? `Incorrect password — account locked for ${env.LOGIN_LOCK_MINUTES} minutes` : 'Incorrect password');
    throw Unauthorized('Invalid credentials');
  }

  // SSO_PASSWORD_LOGIN=admins_only: everybody but the administrator signs in
  // through the identity provider. Checked after the password, so the answer
  // tells nothing to somebody who does not hold it. Never applies with SSO off.
  if (passwordLoginAdminsOnly()) {
    const role = dbUser.roleId ? await prisma.role.findUnique({ where: { id: dbUser.roleId }, select: { name: true } }) : null;
    if (role?.name !== PASSWORD_LOGIN_ADMIN_ROLE) {
      await recordFailedLogin(input.email, dbUser.id, 'Password sign-in is limited to administrators (SSO_PASSWORD_LOGIN=admins_only)');
      throw new HttpError(403, 'Password sign-in is switched off for this account. Use single sign-on.', { code: 'SSO_REQUIRED' });
    }
  }

  // The right password, but set by an administrator (new account or reset):
  // its owner has to replace it before a session is opened.
  if (mustChangePassword(dbUser)) {
    await prisma.user.update({ where: { id: dbUser.id }, data: { failedLoginCount: 0 } });
    throw new HttpError(403, 'Your password was set by an administrator. Set a new password of your own to sign in.', { code: 'PASSWORD_EXPIRED' });
  }

  // The right password, but too old: refuse the session until it is changed.
  if (env.PASSWORD_MAX_AGE_DAYS > 0) {
    const since = dbUser.passwordChangedAt ?? dbUser.createdAt;
    if (Date.now() - since.getTime() > env.PASSWORD_MAX_AGE_DAYS * 86_400_000) {
      await prisma.user.update({ where: { id: dbUser.id }, data: { failedLoginCount: 0 } });
      throw new HttpError(403, `Your password is more than ${env.PASSWORD_MAX_AGE_DAYS} days old. Set a new password to sign in.`, { code: 'PASSWORD_EXPIRED' });
    }
  }

  // A user who enrolled MFA gets a short-lived challenge in place of a session;
  // POST /auth/mfa/verify exchanges it, with a code, for the real token.
  // Everybody else is signed in here, exactly as before.
  const mfa = await getEnabledMfa(dbUser.id);
  if (mfa) {
    await prisma.user.update({ where: { id: dbUser.id }, data: { failedLoginCount: 0, lockedUntil: null } });
    return {
      mfaRequired: true as const,
      challengeToken: signMfaChallenge(dbUser.id),
      expiresInSeconds: MFA_CHALLENGE_TTL_SECONDS,
    };
  }

  const session = await issueSession(dbUser);
  // MFA_REQUIRED: the account has no authenticator yet — the web application sends the user to set one up.
  return env.MFA_REQUIRED === 'true' ? { ...session, mfaEnrollmentRequired: true as const } : session;
};

/**
 * Issues the session for a user whose identity is fully established, and records the LOGIN.
 * Shared by password, MFA and SSO sign-in (sso.service.ts), so all three yield the same thing.
 */
export const issueSession = async (dbUser: { id: string; name: string }, via?: string, loginAt: Date = new Date()) => {
  const user = await prisma.user.findUnique({
    where: { id: dbUser.id },
    select: publicUserSelect,
  });
  if (!user) throw Unauthorized('Invalid credentials');

  await prisma.user.update({
    where: { id: dbUser.id },
    data: { lastLoginAt: loginAt, failedLoginCount: 0, lockedUntil: null },
  });

  // One session id per login, carried in the token and stamped on every audit
  // entry, so a run of actions can be tied back to a single authentication.
  const sessionId = randomUUID();
  const token = signToken({
    userId: user.id,
    email: user.email,
    name: dbUser.name,
    sessionId,
  });

  // Stamped onto the context first so the LOGIN entry carries the same session
  // id as every action that follows it.
  await recordAudit(
    {
      entityType: 'User',
      entityId: user.id,
      action: 'LOGIN',
      module: 'SECURITY',
      entityLabel: user.email,
      ...(via ? { newValue: via } : {}),
    },
    { userId: user.id, context: { sessionId, userName: dbUser.name } },
  );

  return { user: await flatten(user), token };
};

/**
 * Second step of sign-in for a user with MFA: the challenge from /auth/login
 * plus a code from the authenticator app (or a recovery code).
 */
export const completeMfaLogin = async (input: MfaVerifyInput) => {
  let userId: string;
  try {
    userId = verifyMfaChallenge(input.challengeToken);
  } catch {
    throw new HttpError(401, 'The sign-in took too long. Enter your password again.', { code: 'MFA_CHALLENGE_EXPIRED' });
  }
  const dbUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!dbUser || !dbUser.isActive) throw Unauthorized('Invalid credentials');
  if (dbUser.lockedUntil && dbUser.lockedUntil > new Date()) {
    throw new HttpError(423, 'Account locked. Try again later or ask an administrator.', { code: 'ACCOUNT_LOCKED' });
  }
  const method = await verifyLoginCode({ id: dbUser.id, email: dbUser.email }, input.code);
  return issueSession(dbUser, method === 'recovery' ? 'MFA: recovery code' : 'MFA: authenticator app');
};

/** What the web application needs to know before and after sign-in. Public: no secrets. */
export const sessionPolicy = () => ({
  idleTimeoutMinutes: env.SESSION_IDLE_TIMEOUT_MINUTES,
  idleWarningSeconds: env.SESSION_IDLE_WARNING_SECONDS,
  mfaRequired: env.MFA_REQUIRED === 'true',
  // Approval decisions on quality-event records ask for password and reason.
  esignOnApproval: env.ESIGN_ON_APPROVAL === 'true',
});

/**
 * Swaps a valid token for a fresh one while the user is active (idle timeout).
 * The session id and the session start are kept, so the absolute limit
 * (JWT_EXPIRES_IN) still applies. With the idle timeout off there is nothing to
 * extend and `token` is null.
 */
export const refreshSession = async (current: JwtPayload & { iat?: number }) => {
  if (env.SESSION_IDLE_TIMEOUT_MINUTES <= 0) return { token: null, ...sessionPolicy() };
  const u = await prisma.user.findUnique({ where: { id: current.userId }, select: { id: true, email: true, name: true, isActive: true } });
  if (!u || !u.isActive) throw Unauthorized('Invalid or expired token');
  try {
    const token = signToken({
      userId: u.id,
      email: u.email,
      name: u.name,
      sessionId: current.sessionId,
      // A token from before the idle timeout was switched on has no start: its issue time stands in.
      sst: current.sst ?? current.iat,
    });
    return { token, ...sessionPolicy() };
  } catch (err) {
    if (err instanceof SessionEndedError) throw new HttpError(401, 'Your session has reached its maximum length. Sign in again.', { code: 'SESSION_ENDED' });
    throw err;
  }
};

export const getCurrentUser = async (userId: string) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: publicUserSelect });
  return user ? await flatten(user) : null;
};

/** A signed-in user changes their own password. The current password is checked first. */
/**
 * Change a password without a session: for a user whose password has expired.
 * The current password is checked under the same lockout rules as a login.
 */
export const changeExpiredPassword = async (input: { email: string; current_password: string; new_password: string }) => {
  const u = await prisma.user.findUnique({ where: { email: input.email } });
  if (!u || !u.isActive) throw Unauthorized('Invalid credentials');
  if (isLocked(u)) throw accountLockedError(u);
  if (!(await verifyPassword(input.current_password, u.passwordHash))) {
    await registerFailedAttempt(u);
    await recordFailedLogin(input.email, u.id, 'Incorrect password (password change)');
    throw Unauthorized('Invalid credentials');
  }
  if (input.current_password === input.new_password) throw BadRequest('The new password must differ from the current one');
  await assertPasswordNotReused(u.id, u.passwordHash, input.new_password);
  await rememberPassword(u.id, u.passwordHash);
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(input.new_password), passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } });
  await recordAudit({ entityType: 'User', entityId: u.id, action: 'UPDATE', module: 'SECURITY', criticality: 'CRITICAL', entityLabel: u.email, field: 'password', newValue: 'changed (expired)' }, { userId: u.id });
};

export const changePassword = async (userId: string, input: ChangePasswordInput) => {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, passwordHash: true, failedLoginCount: true, lockedUntil: true } });
  if (!u) throw Unauthorized();
  if (isLocked(u)) throw accountLockedError(u);
  if (!(await verifyPassword(input.current_password, u.passwordHash))) {
    // A guess at the current password counts like a wrong password at sign-in.
    await registerFailedAttempt(u);
    await recordFailedLogin(u.email, u.id, 'Incorrect current password (password change)');
    throw Unauthorized('Current password is incorrect');
  }
  if (input.current_password === input.new_password) throw BadRequest('The new password must differ from the current one');
  await assertPasswordNotReused(u.id, u.passwordHash, input.new_password);
  await rememberPassword(u.id, u.passwordHash);
  await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(input.new_password), passwordChangedAt: new Date(), failedLoginCount: 0 } });
  await recordAudit({ entityType: 'User', entityId: u.id, action: 'UPDATE', module: 'SECURITY', criticality: 'CRITICAL', entityLabel: u.email, field: 'password', newValue: 'changed' }, { userId: u.id });
};

/**
 * Server-side sign-out: the session id of this token is listed as ended, so the
 * token stops working at once (and so does any token refreshed from it). The
 * LOGOUT is written to the audit trail either way.
 */
export const logoutUser = async (current: JwtPayload & { exp?: number }) => {
  const revoked = await revokeSession(current);
  await recordAudit(
    { entityType: 'User', entityId: current.userId, action: 'LOGOUT', module: 'SECURITY', entityLabel: current.email },
    { userId: current.userId },
  );
  return { ok: true, revoked };
};
