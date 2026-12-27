import { z } from 'zod';

export const IdParamSchema = z.object({ id: z.string().min(1) });

/** 2 MB of file is about 2.7 MB of base64. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** Every matched row goes through result entry one test at a time, so a file is kept to a size that finishes in one request. */
export const MAX_ROWS = 500;

const file = {
  file_name: z.string().trim().min(1).max(255).optional(),
  /** An uploaded file: its bytes, base64-encoded, so the hash is of the file as the instrument wrote it. */
  content_base64: z.string().max(Math.ceil(MAX_FILE_BYTES / 3) * 4 + 16).optional(),
  /** Pasted text. Hashed as UTF-8. */
  content_text: z.string().max(MAX_FILE_BYTES).optional(),
  delimiter: z.enum([',', ';', '\t', '|']).optional(),
  has_header: z.boolean().optional(),
  instrument_type: z.string().trim().max(40).optional().nullable(),
};
const oneContent = (v: { content_base64?: string; content_text?: string }) => (v.content_base64 != null) !== (v.content_text != null);
const oneContentMessage = { message: 'Send either content_base64 (an uploaded file) or content_text (pasted text).', path: ['content_base64'] };

const col = z.string().max(200).optional().nullable();
/** Field → name of the column that holds it. */
const mapping = z.object({ sample_number: col, test: col, parameter: col, value: col, unit: col, instrument: col, analysed_at: col, analyst: col });

export const InspectSchema = z.object(file).refine(oneContent, oneContentMessage);

const previewShape = { ...file, mapping, decimal: z.enum(['.', ',']).optional() };
export const PreviewSchema = z.object(previewShape).refine(oneContent, oneContentMessage);

export const CommitSchema = z.object({
  ...previewShape,
  /** The hash the preview returned: the commit is refused if the content is not the content that was previewed. */
  expected_sha256: z.string().regex(/^[0-9a-f]{64}$/i, 'expected_sha256 must be the SHA-256 the preview returned'),
  credential: z.string().optional().nullable(), // e-signature credential — required
  reason: z.string().optional().nullable(), // at least 10 characters
}).refine(oneContent, oneContentMessage);

export const ListImportsQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(200).optional(),
});

export type InspectInput = z.infer<typeof InspectSchema>;
export type PreviewInput = z.infer<typeof PreviewSchema>;
export type CommitInput = z.infer<typeof CommitSchema>;
export type ListImportsQuery = z.infer<typeof ListImportsQuerySchema>;
