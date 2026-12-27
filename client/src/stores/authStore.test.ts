// Sign-in state: what the store holds after each answer the server can give.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { post, get } = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: { post, get } }));

import { MFA_SETUP_FLAG, useAuthStore } from './authStore';

const BACKEND_USER = {
  id: 'u-1', email: 'analyst@example.test', name: 'Asha Analyst', employeeId: null, avatarUrl: null, isActive: true,
  departmentId: 'd-1', roleId: 'r-1', role: { id: 'r-1', name: 'QC_ANALYST' }, department: { id: 'd-1', code: 'QC', name: 'Quality Control' },
  site: { id: 's-1', code: 'HQ', name: 'Headquarters' }, allowedSites: [{ id: 's-1', code: 'HQ', name: 'Headquarters' }],
  permissions: ['sample.read', 'sample.create'],
};
const TOKEN = 'header.payload.signature';
const store = () => useAuthStore.getState();

beforeEach(() => {
  post.mockReset();
  get.mockReset();
  useAuthStore.setState({ user: null, token: null, isAuthenticated: false, isLoading: false });
});

describe('hasPermission', () => {
  it('is false for everything when nobody is signed in', () => {
    expect(store().hasPermission('sample.read')).toBe(false);
  });

  it('matches whole keys only', async () => {
    post.mockResolvedValue({ data: { user: BACKEND_USER, token: TOKEN } });
    await store().login('analyst@example.test', 'pw');
    expect(store().hasPermission('sample.read')).toBe(true);
    expect(store().hasPermission('sample.create')).toBe(true);
    expect(store().hasPermission('sample.delete')).toBe(false);
    expect(store().hasPermission('sample')).toBe(false);
    expect(store().hasPermission('sample.read.extra')).toBe(false);
    expect(store().hasPermission('')).toBe(false);
  });
});

describe('login', () => {
  it('opens a session and flattens the server user', async () => {
    post.mockResolvedValue({ data: { user: BACKEND_USER, token: TOKEN } });
    const result = await store().login('analyst@example.test', 'pw');

    expect(result).toBeUndefined();
    expect(post).toHaveBeenCalledWith('/auth/login', { email: 'analyst@example.test', password: 'pw', tenantCode: undefined });
    expect(store()).toMatchObject({ isAuthenticated: true, isLoading: false, token: TOKEN });
    expect(store().user).toEqual({
      id: 'u-1', tenantId: 'default', email: 'analyst@example.test', name: 'Asha Analyst', role: 'QC_ANALYST', roleName: 'QC_ANALYST', avatarUrl: null,
      department: 'Quality Control', site: BACKEND_USER.site, allowedSites: BACKEND_USER.allowedSites, employeeId: 'u-1', permissions: ['sample.read', 'sample.create'],
    });
    expect(localStorage.getItem('qk_token')).toBe(TOKEN);
    expect(sessionStorage.getItem(MFA_SETUP_FLAG)).toBeNull();
  });

  it('is loading while the request is in flight', async () => {
    let finish!: (v: unknown) => void;
    post.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const pending = store().login('analyst@example.test', 'pw');
    expect(store().isLoading).toBe(true);
    expect(store().isAuthenticated).toBe(false);
    finish({ data: { user: BACKEND_USER, token: TOKEN } });
    await pending;
    expect(store().isLoading).toBe(false);
  });

  it('copes with a user that has no role, department or permission list', async () => {
    post.mockResolvedValue({ data: { user: { ...BACKEND_USER, role: null, department: null, site: undefined, allowedSites: undefined, permissions: undefined, employeeId: 'E-77' }, token: TOKEN } });
    await store().login('analyst@example.test', 'pw');
    expect(store().user).toMatchObject({ role: 'NONE', roleName: null, department: undefined, site: null, allowedSites: [], permissions: [], employeeId: 'E-77' });
    expect(store().hasPermission('sample.read')).toBe(false);
  });

  it('stays signed out and passes the error on when the server refuses', async () => {
    const refusal = Object.assign(new Error('Request failed with status code 401'), { response: { status: 401 } });
    post.mockRejectedValue(refusal);
    await expect(store().login('analyst@example.test', 'wrong')).rejects.toBe(refusal);
    expect(store()).toMatchObject({ isAuthenticated: false, isLoading: false, token: null, user: null });
    expect(localStorage.getItem('qk_token')).toBeNull();
  });

  it('notes that an authenticator must be set up when the server says so', async () => {
    post.mockResolvedValue({ data: { user: BACKEND_USER, token: TOKEN, mfaEnrollmentRequired: true } });
    await store().login('analyst@example.test', 'pw');
    expect(store().isAuthenticated).toBe(true);
    expect(sessionStorage.getItem(MFA_SETUP_FLAG)).toBe('1');
  });
});

describe('sign-in with MFA', () => {
  const CHALLENGE = { mfaRequired: true as const, challengeToken: 'challenge-token-value', expiresInSeconds: 300 };

  it('returns the challenge and opens no session after the password', async () => {
    post.mockResolvedValue({ data: CHALLENGE });
    const result = await store().login('analyst@example.test', 'pw');
    expect(result).toEqual(CHALLENGE);
    expect(store()).toMatchObject({ isAuthenticated: false, isLoading: false, token: null, user: null });
    expect(localStorage.getItem('qk_token')).toBeNull();
    expect(store().hasPermission('sample.read')).toBe(false);
  });

  it('opens the session once the code is accepted', async () => {
    post.mockResolvedValueOnce({ data: CHALLENGE }).mockResolvedValueOnce({ data: { user: BACKEND_USER, token: TOKEN } });
    const challenge = await store().login('analyst@example.test', 'pw');
    await store().completeMfaLogin(challenge!.challengeToken, '123456');

    expect(post).toHaveBeenLastCalledWith('/auth/mfa/verify', { challengeToken: 'challenge-token-value', code: '123456' });
    expect(store()).toMatchObject({ isAuthenticated: true, isLoading: false, token: TOKEN });
    expect(store().hasPermission('sample.read')).toBe(true);
    expect(localStorage.getItem('qk_token')).toBe(TOKEN);
  });

  it('stays signed out when the code is wrong', async () => {
    const refusal = new Error('Request failed with status code 401');
    post.mockRejectedValue(refusal);
    await expect(store().completeMfaLogin('challenge-token-value', '000000')).rejects.toBe(refusal);
    expect(store()).toMatchObject({ isAuthenticated: false, isLoading: false, token: null, user: null });
  });

  it('treats single sign-on the same way: a challenge first, when the account has MFA', async () => {
    post.mockResolvedValue({ data: { ...CHALLENGE, email: 'analyst@example.test' } });
    const result = await store().completeSsoLogin('one-time-code');
    expect(post).toHaveBeenCalledWith('/auth/sso/exchange', { code: 'one-time-code' });
    expect(result).toMatchObject({ mfaRequired: true, email: 'analyst@example.test' });
    expect(store().isAuthenticated).toBe(false);
  });
});

describe('logout', () => {
  it('forgets the user, the token and every permission', async () => {
    post.mockResolvedValue({ data: { user: BACKEND_USER, token: TOKEN } });
    await store().login('analyst@example.test', 'pw');
    store().logout();
    expect(store()).toMatchObject({ isAuthenticated: false, token: null, user: null });
    expect(localStorage.getItem('qk_token')).toBeNull();
    expect(localStorage.getItem('qk_user')).toBeNull();
    expect(store().hasPermission('sample.read')).toBe(false);
  });
});

describe('refreshUser', () => {
  it('does nothing when nobody is signed in', async () => {
    await store().refreshUser();
    expect(get).not.toHaveBeenCalled();
  });

  it('takes the new permissions from the server', async () => {
    post.mockResolvedValue({ data: { user: BACKEND_USER, token: TOKEN } });
    await store().login('analyst@example.test', 'pw');
    get.mockResolvedValue({ data: { user: { ...BACKEND_USER, permissions: ['sample.read'] } } });
    await store().refreshUser();
    expect(get).toHaveBeenCalledWith('/auth/me');
    expect(store().hasPermission('sample.read')).toBe(true);
    expect(store().hasPermission('sample.create')).toBe(false);
    expect(store().token).toBe(TOKEN);
  });

  it('keeps the current user when the request fails', async () => {
    post.mockResolvedValue({ data: { user: BACKEND_USER, token: TOKEN } });
    await store().login('analyst@example.test', 'pw');
    get.mockRejectedValue(new Error('Network Error'));
    await expect(store().refreshUser()).resolves.toBeUndefined();
    expect(store().isAuthenticated).toBe(true);
    expect(store().hasPermission('sample.create')).toBe(true);
  });
});
