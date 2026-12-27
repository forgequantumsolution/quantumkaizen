import { z } from 'zod';

/**
 * What the web application may report about an error it hit: the message, the
 * stack, the page path and the build. Each field is cut to a fixed length
 * rather than refused, so an oversized stack still produces a report; any
 * other field is dropped. No dependency on the application, so it is
 * unit-tested directly.
 */
export const CLIENT_ERROR_LIMITS = { message: 500, stack: 4000, path: 300, appVersion: 40 } as const;

/** Largest request body the endpoint reads. */
export const CLIENT_ERROR_BODY_LIMIT = '8kb';

const cut = (max: number) => (s: string) => (s.length > max ? s.slice(0, max) : s);

/** The path of a page address: no origin, no query string, no fragment. */
export const pagePath = (value: string): string => {
  let v = value.trim();
  const origin = v.match(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i);
  if (origin) v = v.slice(origin[0].length);
  v = v.split(/[?#]/)[0];
  return v.startsWith('/') ? v : `/${v}`;
};

export const ClientErrorSchema = z.object({
  message: z.string().trim().min(1).transform(cut(CLIENT_ERROR_LIMITS.message)),
  stack: z.string().transform(cut(CLIENT_ERROR_LIMITS.stack)).optional(),
  path: z.string().transform(pagePath).transform(cut(CLIENT_ERROR_LIMITS.path)).optional(),
  appVersion: z.string().trim().transform(cut(CLIENT_ERROR_LIMITS.appVersion)).optional(),
  /** Where the web application caught it. */
  source: z.enum(['boundary', 'window', 'promise']).optional().catch(undefined),
});

export type ClientErrorReport = z.infer<typeof ClientErrorSchema>;
