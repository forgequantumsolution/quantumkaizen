// Route chunks: the loader while a page downloads, and the reload-once guard
// for a chunk that no longer exists after a deploy.
import { Component, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { lazyPage } from './lazyPage';

const RELOAD_KEY = 'qk:chunk-reload-at';
const T0 = new Date('2026-06-01T10:00:00.000Z').getTime();

class Boundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };
  static getDerivedStateFromError(e: Error) { return { message: e.message }; }
  render() { return this.state.message ? <p role="alert">{this.state.message}</p> : this.props.children; }
}

const reload = vi.fn();
/** React re-throws a render error as a window error event; these are expected here. */
const expected = (e: ErrorEvent) => e.preventDefault();

/** Renders a page whose chunk fails to load, and waits for the error to surface. */
const openBrokenPage = async () => {
  const Page = lazyPage(() => Promise.reject(new Error('Failed to fetch dynamically imported module')));
  const view = render(<Boundary><Page /></Boundary>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Failed to fetch dynamically imported module');
  view.unmount();
};

beforeEach(() => {
  reload.mockReset();
  // Only the clock is faked: React still schedules with real timers.
  vi.useFakeTimers({ toFake: ['Date'], now: T0 });
  vi.stubGlobal('location', { ...window.location, reload });
  vi.spyOn(console, 'error').mockImplementation(() => {}); // React reports the caught error
  window.addEventListener('error', expected);
});
afterEach(() => {
  window.removeEventListener('error', expected);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('lazyPage', () => {
  it('shows the loader, then the page', async () => {
    let finish!: (m: { default: () => JSX.Element }) => void;
    const Page = lazyPage(() => new Promise((resolve) => { finish = resolve; }));
    render(<Page />);
    expect(screen.getByRole('status', { name: 'Loading page' })).toBeInTheDocument();
    finish({ default: () => <h1>Samples</h1> });
    expect(await screen.findByRole('heading', { name: 'Samples' })).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading page' })).not.toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads once when a chunk cannot be loaded, and remembers when', async () => {
    await openBrokenPage();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RELOAD_KEY)).toBe(String(T0));
  });

  it('does not reload again within 30 seconds, so a real outage cannot loop', async () => {
    await openBrokenPage();
    vi.setSystemTime(T0 + 29_000);
    await openBrokenPage();
    vi.setSystemTime(T0 + 30_000);
    await openBrokenPage();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(RELOAD_KEY)).toBe(String(T0));
  });

  it('reloads again once more than 30 seconds have passed', async () => {
    await openBrokenPage();
    vi.setSystemTime(T0 + 30_001);
    await openBrokenPage();
    expect(reload).toHaveBeenCalledTimes(2);
    expect(sessionStorage.getItem(RELOAD_KEY)).toBe(String(T0 + 30_001));
  });

  it('still surfaces the error when the reload guard cannot be stored', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage is blocked'); });
    await openBrokenPage();
    expect(reload).not.toHaveBeenCalled();
  });
});
