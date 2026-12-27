import { lazy, Suspense, type ComponentType } from 'react';
import { Spin } from 'antd';

const RELOAD_KEY = 'qk:chunk-reload-at';

/**
 * A dynamic import fails when the browser holds an index.html from before a
 * deploy and asks for a chunk hash that no longer exists. Reload once to pick
 * up the new build; the timestamp guard stops a reload loop when the failure
 * is something else (offline, server down), in which case the error surfaces.
 */
function recoverFromStaleChunk(err: unknown): never {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last > 30_000) {
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      window.location.reload();
    }
  } catch {
    // sessionStorage unavailable — fall through and surface the error.
  }
  throw err;
}

/** Centred spinner that fills the page slot while a route chunk downloads. */
export function PageLoader() {
  return (
    <div
      role="status"
      aria-label="Loading page"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', width: '100%' }}
    >
      <Spin size="large" />
    </div>
  );
}

/**
 * Route-level code splitting. Returns a component that loads its module on
 * first render and carries its own Suspense boundary, so the fallback appears
 * exactly where the page would — inside whichever layout <Outlet /> renders it
 * — and the sidebar, header and module tab bars stay mounted. Route pages take
 * no props (they read params from the router), so none are forwarded.
 */
export function lazyPage(load: () => Promise<{ default: ComponentType }>): ComponentType {
  const Lazy = lazy(() => load().catch(recoverFromStaleChunk));
  function LazyPage() {
    return (
      <Suspense fallback={<PageLoader />}>
        <Lazy />
      </Suspense>
    );
  }
  return LazyPage;
}
