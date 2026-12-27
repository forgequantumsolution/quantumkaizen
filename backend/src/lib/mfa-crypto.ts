import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';

/**
 * Pure helpers for MFA with an authenticator app (TOTP, RFC 6238).
 *
 * Nothing here reads the environment or the database: the key is passed in, so
 * the functions can be unit-tested as they are. The service layer
 * (modules/auth/mfa.service.ts) supplies the key and the storage.
 */

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** One period either side of now: tolerates a slightly wrong phone clock. */
export const TOTP_TOLERANCE_SECONDS = 30;
export const RECOVERY_CODE_COUNT = 10;

// ── Key ──────────────────────────────────────────────────────────────────

/**
 * 32-byte key from the configured secret. A dedicated MFA key is preferred;
 * without one the key is derived from the JWT secret under a separate label,
 * so the two uses never share key material directly.
 */
export const deriveMfaKey = (mfaKey: string | undefined, jwtSecret: string): Buffer =>
  createHash('sha256')
    .update(mfaKey ? `qk:mfa-key:v1:${mfaKey}` : `qk:mfa-key:v1:derived-from-jwt:${jwtSecret}`)
    .digest();

// ── Secret at rest (AES-256-GCM) ─────────────────────────────────────────

const b64 = (b: Buffer) => b.toString('base64url');

/**
 * Encrypts a TOTP secret. `userId` is bound in as associated data, so a stored
 * value copied onto another user's row does not decrypt.
 * Format: v1.<iv>.<tag>.<ciphertext> (base64url parts).
 */
export const encryptSecret = (plain: string, key: Buffer, userId: string): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(userId, 'utf8'));
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', b64(iv), b64(cipher.getAuthTag()), b64(ct)].join('.');
};

/** Throws when the value was tampered with, belongs to another user, or the key changed. */
export const decryptSecret = (stored: string, key: Buffer, userId: string): string => {
  const [version, iv, tag, ct] = stored.split('.');
  if (version !== 'v1' || !iv || !tag || !ct) throw new Error('Unreadable MFA secret');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(userId, 'utf8'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
};

// ── TOTP ─────────────────────────────────────────────────────────────────

/** New base32 shared secret (160 bits). */
export const newTotpSecret = (): string => generateSecret();

/** The otpauth:// address an authenticator app reads from a QR code. */
export const totpUri = (secret: string, accountLabel: string, issuer: string): string =>
  generateURI({ issuer, label: accountLabel, secret, digits: TOTP_DIGITS, period: TOTP_PERIOD_SECONDS });

export const looksLikeTotp = (code: string): boolean => /^\d{6}$/.test(code.replace(/\s+/g, ''));

/**
 * Checks a 6-digit code.
 *
 * `lastUsedStep` is the time step of the last code this user was let in with:
 * a code from that step or an earlier one is refused, so a code seen over the
 * user's shoulder cannot be used a second time.
 *
 * Returns the matched time step (to store as the new `lastUsedStep`), or null.
 */
export const verifyTotp = (
  secret: string,
  code: string,
  opts: { lastUsedStep?: number | null; nowSeconds?: number } = {},
): number | null => {
  const token = code.replace(/\s+/g, '');
  if (!looksLikeTotp(token)) return null;
  try {
    const result = verifySync({
      secret,
      token,
      digits: TOTP_DIGITS,
      period: TOTP_PERIOD_SECONDS,
      epochTolerance: TOTP_TOLERANCE_SECONDS,
      ...(opts.nowSeconds !== undefined ? { epoch: opts.nowSeconds } : {}),
      ...(opts.lastUsedStep != null ? { afterTimeStep: opts.lastUsedStep } : {}),
    });
    if (!result.valid) return null;
    const step = Math.floor((result as { epoch: number }).epoch / TOTP_PERIOD_SECONDS);
    // Checked here as well, not only inside the library.
    if (opts.lastUsedStep != null && step <= opts.lastUsedStep) return null;
    return step;
  } catch {
    return null;
  }
};

// ── Recovery codes ───────────────────────────────────────────────────────

// No 0/O, 1/I/L: the codes are typed by hand from a printout.
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** One code, shown as XXXXX-XXXXX (about 49 bits). */
export const newRecoveryCode = (): string => {
  let s = '';
  for (let i = 0; i < 10; i++) s += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
};

export const newRecoveryCodes = (count = RECOVERY_CODE_COUNT): string[] => {
  const set = new Set<string>();
  while (set.size < count) set.add(newRecoveryCode());
  return [...set];
};

/** Upper case, no spaces or dashes: what the user typed, as it is hashed. */
export const normalizeRecoveryCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

export const looksLikeRecoveryCode = (code: string): boolean => {
  const n = normalizeRecoveryCode(code);
  return n.length === 10 && [...n].every((c) => RECOVERY_ALPHABET.includes(c));
};

/** Keyed hash stored in place of the code. The codes are random, so a fast keyed hash is enough. */
export const hashRecoveryCode = (code: string, key: Buffer): string =>
  createHmac('sha256', key).update(`qk:mfa-recovery:v1:${normalizeRecoveryCode(code)}`).digest('hex');

/** Constant-time string comparison. */
export const safeEqual = (a: string, b: string): boolean => {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
};
