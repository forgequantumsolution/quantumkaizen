import { z } from 'zod';

/** Changes here alter what a validated system does, so each one is signed with a reason. */
const Signed = { reason: z.string().trim().min(10, 'Give a reason of at least 10 characters.'), credential: z.string().min(1, 'Your password is needed to sign.') };

export const ToggleSchema = z.object({ enabled: z.boolean(), ...Signed });
export const LicenseTextSchema = z.object({ license: z.string().trim().min(20).max(20_000) });
export const InstallLicenseSchema = z.object({ license: z.string().trim().min(20).max(20_000), ...Signed });

export type ToggleInput = z.infer<typeof ToggleSchema>;
export type InstallLicenseInput = z.infer<typeof InstallLicenseSchema>;
