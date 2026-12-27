// Sign-out after inactivity (21 CFR 11.10(d)). Time is faked: nothing here waits.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const { get, post, confirm } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), confirm: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: { get, post } }));
vi.mock('antd', () => ({ Modal: { confirm } }));

import { useIdleLogout } from './useIdleLogout';
import { useAuthStore } from '@/stores/authStore';

const T0 = new Date('2026-06-01T08:00:00.000Z').getTime();
const SECOND = 1000;
const assign = vi.fn();

type Dialog = { content: string; okText: string; onOk: () => void; onCancel: () => void };
/** The warning dialogs opened so far, each with spies on its handle. */
let dialogs: { config: Dialog; destroy: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> }[];

const jwt = (iatMs: number, expMs: number) => `h.${btoa(JSON.stringify({ iat: iatMs / 1000, exp: expMs / 1000 }))}.s`;

const signIn = (token = jwt(T0, T0 + 8 * 3600 * SECOND)) => {
  localStorage.setItem('qk_token', token);
  useAuthStore.setState({
    isAuthenticated: true, token,
    user: { id: 'u', tenantId: 'default', email: 'u@example.test', name: 'U', role: 'ANALYST', roleName: 'ANALYST', avatarUrl: null, allowedSites: [], employeeId: 'u', permissions: [] },
  });
};

/** Mounts the hook with the server policy "2 minutes idle, 30 seconds of warning". */
const start = async (policy: unknown = { idleTimeoutMinutes: 2, idleWarningSeconds: 30 }) => {
  get.mockResolvedValue({ data: policy });
  const hook = renderHook(() => useIdleLogout());
  await vi.advanceTimersByTimeAsync(0); // let the policy arrive
  return hook;
};
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const moveMouse = () => window.dispatchEvent(new Event('mousemove'));

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  get.mockReset(); post.mockReset(); assign.mockReset(); confirm.mockReset();
  dialogs = [];
  confirm.mockImplementation((config: Dialog) => {
    const handle = { config, destroy: vi.fn(), update: vi.fn() };
    dialogs.push(handle);
    return handle;
  });
  vi.stubGlobal('location', { ...window.location, assign });
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false, isLoading: false });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useIdleLogout', () => {
  it('does nothing while nobody is signed in', async () => {
    await start();
    expect(get).not.toHaveBeenCalled();
    await pass(10 * 60 * SECOND);
    expect(confirm).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('warns 30 seconds before the limit and signs out at the limit', async () => {
    signIn();
    await start();
    expect(get).toHaveBeenCalledWith('/auth/session-policy');

    await pass(89 * SECOND);
    expect(confirm).not.toHaveBeenCalled();

    await pass(1 * SECOND); // 90 s idle: 30 s left
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(dialogs[0]!.config).toMatchObject({ okText: 'Stay signed in' });
    expect(dialogs[0]!.config.content).toContain('signed out in 30 seconds');

    await pass(10 * SECOND); // the same dialog counts down
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(dialogs[0]!.update).toHaveBeenLastCalledWith({ content: expect.stringContaining('signed out in 20 seconds') });
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    await pass(20 * SECOND); // 120 s idle
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: false, token: null, user: null });
    expect(localStorage.getItem('qk_token')).toBeNull();
    expect(sessionStorage.getItem('qk_logout_reason')).toBe('You were signed out after 2 minutes without activity.');
    expect(assign).toHaveBeenCalledWith('/login');
    expect(dialogs[0]!.destroy).toHaveBeenCalled();
  });

  it('starts the count again on activity', async () => {
    signIn();
    await start();
    await pass(80 * SECOND);
    moveMouse();
    await pass(80 * SECOND); // 160 s after sign-in, 80 s after the last activity
    expect(confirm).not.toHaveBeenCalled();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);

    await pass(10 * SECOND); // 90 s after the last activity
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('ignores mouse movement while the warning is up: only its button keeps the session', async () => {
    signIn();
    await start();
    await pass(95 * SECOND);
    expect(confirm).toHaveBeenCalledTimes(1);

    moveMouse();
    await pass(25 * SECOND);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(assign).toHaveBeenCalledWith('/login');
  });

  it('keeps the session when "Stay signed in" is pressed', async () => {
    signIn();
    await start();
    await pass(100 * SECOND);
    dialogs[0]!.config.onOk();

    await pass(89 * SECOND); // the limit counted from the button, not from sign-in
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(assign).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledTimes(1);

    await pass(1 * SECOND);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('signs out at once when "Sign out now" is pressed', async () => {
    signIn();
    await start();
    await pass(95 * SECOND);
    dialogs[0]!.config.onCancel();
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(assign).toHaveBeenCalledWith('/login');
  });

  it('closes the warning when another tab reports activity', async () => {
    signIn();
    await start();
    await pass(95 * SECOND);
    expect(confirm).toHaveBeenCalledTimes(1);
    localStorage.setItem('qk_last_activity', String(Date.now())); // what the other tab writes
    await pass(1 * SECOND);
    expect(dialogs[0]!.destroy).toHaveBeenCalledTimes(1);
    await pass(60 * SECOND);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('never lets the warning take more than half of the idle period', async () => {
    signIn();
    await start({ idleTimeoutMinutes: 1, idleWarningSeconds: 50 }); // 50 s asked, 30 s allowed
    await pass(29 * SECOND);
    expect(confirm).not.toHaveBeenCalled();
    await pass(1 * SECOND);
    expect(confirm).toHaveBeenCalledTimes(1);
    await pass(30 * SECOND);
    expect(sessionStorage.getItem('qk_logout_reason')).toBe('You were signed out after 1 minute without activity.');
  });

  it('falls back to the built-in limit when the server gives no policy', async () => {
    signIn();
    get.mockRejectedValue(new Error('Network Error'));
    renderHook(() => useIdleLogout());
    await pass(0);
    await pass(28 * 60 * SECOND);
    expect(confirm).not.toHaveBeenCalled();
    await pass(61 * SECOND); // 29 min 1 s: inside the last minute of 30
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(post).not.toHaveBeenCalled(); // no token refresh unless the server enforces the timeout
  });

  it('swaps the token for a fresh one on activity, once it is past half of its life', async () => {
    signIn(jwt(T0, T0 + 120 * SECOND));
    post.mockResolvedValue({ data: { token: jwt(T0 + 70 * SECOND, T0 + 190 * SECOND) } });
    await start();

    await pass(50 * SECOND);
    moveMouse(); // 50 s: first half of the token's life
    await pass(0);
    expect(post).not.toHaveBeenCalled();

    await pass(20 * SECOND);
    moveMouse(); // 70 s: second half
    await pass(0);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith('/auth/refresh');
    expect(localStorage.getItem('qk_token')).toBe(jwt(T0 + 70 * SECOND, T0 + 190 * SECOND));
    expect(useAuthStore.getState().token).toBe(jwt(T0 + 70 * SECOND, T0 + 190 * SECOND));
  });

  it('stops watching when the component goes away', async () => {
    signIn();
    const hook = await start();
    hook.unmount();
    await pass(10 * 60 * SECOND);
    expect(confirm).not.toHaveBeenCalled();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });
});
