// Reports errors of the web application to the API (POST /api/client-errors),
// where they are logged and counted with the server's own errors.
//
// What is sent: the error message, the stack, the page path (no query string)
// and the build. Nothing else: no form values, no storage, no request data.
//
// It cannot become a loop or a flood: an error is reported once, at most
// MAX_REPORTS go out per page load, and the first report that fails switches
// reporting off until the page is loaded again. Plain fetch, not the axios
// instance: no interceptors, no sign-out on 401, nothing that can itself throw
// into the handlers below.

export type ClientErrorSource = 'boundary' | 'window' | 'promise';

const MAX_REPORTS = 5;
const MAX_MESSAGE = 500;
const MAX_STACK = 4000;

const baseURL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '/api';
const appVersion = (import.meta.env.VITE_APP_VERSION as string | undefined)?.trim() || import.meta.env.MODE;

const seen = new Set<string>();
let sent = 0;
let off = false;

/** Noise that says nothing about the application. */
const IGNORED = [/^ResizeObserver loop/i, /^Script error\.?$/i];

const describe = (error: unknown): { message: string; stack?: string } | null => {
  if (error && typeof error === 'object') {
    // A failed API call is the server's to report (it has the request id and the cause), not a fault of this code.
    if ((error as { isAxiosError?: unknown }).isAxiosError === true) return null;
    const e = error as { name?: unknown; message?: unknown; stack?: unknown };
    const message = typeof e.message === 'string' ? e.message : '';
    if (!message) return null;
    const name = typeof e.name === 'string' && e.name && e.name !== 'Error' ? `${e.name}: ` : '';
    return { message: `${name}${message}`, stack: typeof e.stack === 'string' ? e.stack : undefined };
  }
  return typeof error === 'string' && error ? { message: error } : null;
};

export function reportClientError(error: unknown, source: ClientErrorSource): void {
  try {
    if (off || sent >= MAX_REPORTS) return;
    const d = describe(error);
    if (!d || IGNORED.some((re) => re.test(d.message))) return;
    const key = `${d.message}|${d.stack?.split('\n')[1] ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    sent += 1;

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const token = localStorage.getItem('qk_token');
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch { /* storage unavailable: report anonymously */ }

    void fetch(`${baseURL}/client-errors`, {
      method: 'POST',
      headers,
      keepalive: true,
      body: JSON.stringify({
        message: d.message.slice(0, MAX_MESSAGE),
        stack: d.stack?.slice(0, MAX_STACK),
        path: window.location.pathname,
        appVersion,
        source,
      }),
    }).then(
      (res) => { if (!res.ok) off = true; },
      () => { off = true; },
    );
  } catch {
    off = true;
  }
}

let installed = false;

/** window.onerror and unhandled promise rejections. Call once, before the first render. */
export function installGlobalErrorReporting(): void {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (event) => {
    // Resource load failures (an image, a script tag) arrive here without an error object: not reported.
    if (event.error) reportClientError(event.error, 'window');
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportClientError(event.reason, 'promise');
  });
}
