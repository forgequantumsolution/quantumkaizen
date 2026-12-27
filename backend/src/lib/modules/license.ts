/**
 * Licence files: what they contain and how they are verified.
 *
 * A licence is text of the form  QKL1.<payload>.<signature>  where payload is
 * base64url JSON and signature is an Ed25519 signature over the payload text.
 * It is verified with the vendor's public key only, so it can be checked on a
 * closed network and cannot be altered or forged by the customer. The private
 * key lives with the vendor and never enters this repository.
 */
import { createPublicKey, verify } from 'crypto';
import { z } from 'zod';
import { env } from '../../config/env';
import { MODULE_KEYS } from './registry';
import { VENDOR_PUBLIC_KEY } from './license-public-key';

export const LICENSE_PREFIX = 'QKL1';

const PayloadSchema = z.object({
  v: z.literal(1),
  licence_id: z.string().min(1),
  customer: z.string().min(1),
  /** The deployment this licence is bound to (the organisation id shown in the admin screen). */
  deployment_id: z.string().min(1),
  issued_at: z.string().datetime(),
  /** Licensed modules. A module that is not listed is not licensed. `expires_at: null` = perpetual. */
  modules: z.record(z.object({ expires_at: z.string().datetime().nullable() })),
  limits: z.object({ named_users: z.number().int().positive().nullable(), sites: z.number().int().positive().nullable() }),
  /** Days of full use after expiry before a module becomes read-only. */
  grace_days: z.number().int().min(0).max(365),
});
export type LicensePayload = z.infer<typeof PayloadSchema>;

export type LicenseCheck = { ok: true; payload: LicensePayload; unknownModules: string[] } | { ok: false; error: string };

const publicKeyPem = () => (env.LICENSE_PUBLIC_KEY ?? VENDOR_PUBLIC_KEY).replace(/\\n/g, '\n');

/** Verify a licence text. `pem` is only passed by tests. */
export function checkLicense(text: string, pem: string = publicKeyPem()): LicenseCheck {
  const parts = text.trim().replace(/\s+/g, '').split('.');
  if (parts.length !== 3 || parts[0] !== LICENSE_PREFIX) return { ok: false, error: 'This is not a licence file.' };
  const [, body, signature] = parts as [string, string, string];
  let valid = false;
  try {
    valid = verify(null, Buffer.from(body, 'utf8'), createPublicKey(pem), Buffer.from(signature, 'base64url'));
  } catch {
    return { ok: false, error: 'The licence could not be verified.' };
  }
  if (!valid) return { ok: false, error: 'The licence signature is not valid. The file may have been changed.' };
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, error: 'The licence content cannot be read.' };
  }
  const parsed = PayloadSchema.safeParse(json);
  if (!parsed.success) return { ok: false, error: 'The licence content is not in the expected format.' };
  // A newer licence may name a module this version does not have; that is not an error.
  const unknownModules = Object.keys(parsed.data.modules).filter((k) => !MODULE_KEYS.includes(k));
  return { ok: true, payload: parsed.data, unknownModules };
}

/** Whether a licence must be installed for modules to work. */
export const licenseRequired = (): boolean => (env.LICENSE_REQUIRED ? env.LICENSE_REQUIRED === 'true' : env.NODE_ENV === 'production');
