import { z } from 'zod';

/** Offered in the organisation profile. */
export const INDUSTRIES = [
  'Pharmaceuticals',
  'API / Bulk Drugs',
  'Biotechnology & Vaccines',
  'Contract Manufacturing (CDMO)',
  'Contract Testing Laboratory',
  'Medical Devices',
  'AYUSH / Herbal',
  'Nutraceuticals',
  'Other',
] as const;

/** No longer offered, but still valid on organisations saved with them. */
export const LEGACY_INDUSTRIES = [
  'Automotive',
  'Chemical',
  'FMCG',
  'Food & Beverage',
  'Electronics',
  'Aerospace',
  'Manufacturing',
] as const;

export const IndustrySchema = z.enum([...INDUSTRIES, ...LEGACY_INDUSTRIES]);

// Logo may be an http(s) URL or an inline base64 data-URL (png/jpeg/svg).
const LogoValue = z
  .string()
  .refine(
    (v) => v === '' || /^https?:\/\//.test(v) || /^data:image\/(png|jpe?g|svg\+xml);base64,/.test(v),
    { message: 'Logo must be an http(s) URL or a base64 image data-URL' },
  )
  // ~1MB base64 ceiling to keep the org record and report payload sane.
  .refine((v) => v.length <= 1_400_000, { message: 'Logo image is too large (max ~1MB)' });

export const UpdateOrganizationSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  tenantCode: z.string().min(1).max(40).optional(),
  industry: IndustrySchema.optional(),
  website: z.string().url().or(z.literal('')).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  standards: z.array(z.string().min(1).max(60)).max(20).optional(),
  timezone: z.string().max(60).optional(),
  dateFormat: z.string().max(20).optional(),
  logoUrl: LogoValue.optional().nullable(),
  reportFooterText: z.string().max(200).optional().nullable(),
  licenceNo: z.string().max(80).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().email().max(120).or(z.literal('')).optional().nullable(),
});

export type UpdateOrganizationInput = z.infer<typeof UpdateOrganizationSchema>;
export type Industry = z.infer<typeof IndustrySchema>;
