/**
 * Shared building blocks for LIMS modules (docs/LIMS-kairoz-port-plan.md, phase 0).
 *
 *  - `refuse`            a business-rule refusal with a stable code the UI and
 *                        reports can key on (e.g. ANALYST_NOT_AUTHORISED)
 *  - `nextNumber`        collision-free record numbers
 *  - `signStep`          a mandatory e-signature: credential + reason
 *  - `assertOtherPerson` segregation of duties
 *  - `isExpired` / `actorName`
 */
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { getAuditContext } from './audit-context';
import { hashRecordNow } from './signature-hash';
import { HttpError, Unauthorized } from './httpError';
import { checkSigningCredential } from './esign';
import { recordAudit } from './audit';
import { criticalityFor, moduleFor } from './audit-scope';

// ─────────────────────────── Refusals ───────────────────────────

/** A refused step. `code` is stable; `message` is for the person reading it. */
export const refuse = (code: string, message: string, status = 400) =>
  new HttpError(status, message, { code });

// ─────────────────────────── Numbering ───────────────────────────

export interface NumberOptions {
  /** Restart the series each calendar year and put the year in the number. */
  perYear?: boolean;
  /** Zero-padding of the running part. Default 4. */
  pad?: number;
  /** Separator between the parts. Default "-". */
  sep?: string;
  /**
   * Numbers already in use for this series (same prefix and year), read once
   * when the series has no counter yet. Lets an existing series carry on from
   * its highest number instead of starting again at 1.
   */
  existing?: (startsWith: string) => Promise<string[]>;
}

/** Highest running number at the end of the given record numbers. */
export const highestNumber = (codes: string[]): number =>
  codes.reduce((max, c) => { const m = /(\d+)$/.exec(c); return m ? Math.max(max, Number(m[1])) : max; }, 0);

/**
 * Next number in a series: `RG-0001`, or `SOL-2026-0001` with `perYear`.
 *
 * Backed by one counter row per series that is incremented in a single atomic
 * statement, so concurrent callers always receive different numbers. A number
 * that was handed out is never reused, even if the caller's create then fails.
 */
export const nextNumber = async (prefix: string, opts: NumberOptions = {}): Promise<string> => {
  const { perYear = false, pad = 4, sep = '-' } = opts;
  const year = new Date().getFullYear();
  const key = perYear ? `${prefix}:${year}` : prefix;
  if (opts.existing && !(await prisma.limsCounter.findUnique({ where: { key }, select: { key: true } }))) {
    const start = highestNumber(await opts.existing(perYear ? `${prefix}${sep}${year}${sep}` : `${prefix}${sep}`));
    // skipDuplicates: if another request seeded the counter first, theirs stands.
    await prisma.limsCounter.createMany({ data: [{ key, value: start }], skipDuplicates: true });
  }
  const row = await prisma.limsCounter.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
  });
  const n = String(row.value).padStart(pad, '0');
  return perYear ? `${prefix}${sep}${year}${sep}${n}` : `${prefix}${sep}${n}`;
};

// ─────────────────────────── Dates / actors ───────────────────────────

export const isExpired = (d: Date | null | undefined, at: Date = new Date()): boolean =>
  !!d && d.getTime() < at.getTime();

/** Display name of a user, for the denormalised `*ByName` stamps. */
export const actorName = async (userId?: string | null): Promise<string | null> => {
  if (!userId) return null;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return u?.name ?? null;
};

// ─────────────────────────── Segregation of duties ───────────────────────────

/**
 * Refuse when the acting user is one of `others` (the author, the preparer, the
 * analyst…). Compares user ids, so it holds however roles are configured.
 */
export const assertOtherPerson = (
  actorId: string | undefined,
  others: Array<string | null | undefined>,
  code: string,
  message: string,
): void => {
  if (actorId && others.some((o) => o && o === actorId)) throw refuse(code, message, 403);
};

// ─────────────────────────── E-signature ───────────────────────────

export interface SignStepInput {
  entityType: string;
  entityId: string;
  /** What the signature means, e.g. "Released". Printed on reports. */
  meaning: string;
  /** Signature PIN if enrolled, else the account password. */
  credential?: string | null;
  /** Why. At least 10 characters. */
  reason?: string | null;
}

export const SIGN_REASON_MIN = 10;

/**
 * Check a signature without recording it. Call this before changing anything,
 * after every business rule has passed, so a refused step never leaves a
 * signature behind and a wrong password never leaves a half-done step.
 */
export const verifySigner = async (
  input: Pick<SignStepInput, 'credential' | 'reason'> & Partial<Pick<SignStepInput, 'entityType' | 'entityId' | 'meaning'>>,
  userId?: string,
): Promise<{ userId: string; userName: string }> => {
  if (!userId) throw Unauthorized('Authentication required to sign');
  if (!input.credential) throw refuse('SIGNATURE_REQUIRED', 'This step needs your electronic signature.');
  const reason = (input.reason ?? '').trim();
  if (reason.length < SIGN_REASON_MIN) {
    throw refuse('SIGNATURE_REASON_TOO_SHORT', `Give a reason of at least ${SIGN_REASON_MIN} characters.`);
  }
  // The credential itself is checked in one place for the whole application:
  // a wrong one is audited (SIGN_FAILED), counts toward the account lockout,
  // and a locked account is refused (lib/esign.ts).
  return checkSigningCredential(userId, input.credential, {
    entityType: input.entityType, entityId: input.entityId, meaning: input.meaning,
  });
};

export interface CommitOptions {
  /**
   * The transaction the signed change runs in. With it the signature, its
   * audit entry and the change commit or roll back together, and the content
   * hash is taken of the record as that transaction leaves it.
   */
  tx?: Prisma.TransactionClient;
  /** Controlled vocabulary code; derived from the meaning when not given. */
  meaningCode?: string;
}

/**
 * Write the signature of an already-verified signer: the ESignature row and a
 * SIGN audit entry that carries the reason, linked to each other. The
 * signature stores a SHA-256 of the signed record as it is at this moment
 * (lib/signature-hash.ts), so call it after the change, inside its transaction.
 */
export const commitSignature = async (
  input: Omit<SignStepInput, 'credential'>,
  signer: { userId: string; userName: string },
  opts: CommitOptions = {},
): Promise<string> => {
  const db = opts.tx ?? prisma;
  const auditEntryId = await recordAudit(
    {
      entityType: input.entityType,
      entityId: input.entityId,
      action: 'SIGN',
      newValue: input.meaning,
      reason: (input.reason ?? '').trim(),
      module: moduleFor(input.entityType),
      criticality: criticalityFor(input.entityType),
    },
    { userId: signer.userId, ...(opts.tx ? { tx: opts.tx } : {}) },
  );
  const ctx = getAuditContext();
  const sig = await db.eSignature.create({
    data: {
      entityType: input.entityType,
      entityId: input.entityId,
      meaning: input.meaning,
      meaningCode: opts.meaningCode ?? input.meaning.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, ''),
      userId: signer.userId,
      userName: signer.userName,
      auditEntryId,
      recordHash: await hashRecordNow(db, input.entityType, input.entityId, input.meaning),
      sessionId: ctx?.sessionId ?? null,
      ipAddress: ctx?.ipAddress ?? null,
    },
  });
  return sig.id;
};

/**
 * A signed change in one transaction: `change` runs first, then the signature
 * is written on the record as `change` left it. Either both are saved or
 * neither is.
 */
export const signedChange = async <T>(
  input: Omit<SignStepInput, 'credential'>,
  signer: { userId: string; userName: string },
  change: (tx: Prisma.TransactionClient) => Promise<T>,
  opts: Omit<CommitOptions, 'tx'> = {},
): Promise<{ result: T; signatureId: string }> =>
  prisma.$transaction(async (tx) => {
    const result = await change(tx);
    const signatureId = await commitSignature(input, signer, { ...opts, tx });
    return { result, signatureId };
  }, { timeout: 20_000 });

/** Verify and record in one call, for steps with nothing to do in between. */
export const signStep = async (input: SignStepInput, userId?: string): Promise<string> =>
  commitSignature(input, await verifySigner(input, userId));
