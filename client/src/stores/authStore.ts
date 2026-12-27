import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '@/lib/api';

export interface SiteRef {
  id: string;
  code: string;
  name: string;
}

interface AuthUser {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: string;
  roleName: string | null;
  /** Profile photo (http(s) URL or base64 data-URL); null → show initials. */
  avatarUrl: string | null;
  department?: string;
  /** The user's assigned site (used to default the navbar selector). */
  site?: SiteRef | null;
  /** Sites the user may see/switch in the navbar (their own, or all if viewAll). */
  allowedSites: SiteRef[];
  employeeId: string;
  permissions: string[];
}

export interface MfaChallenge {
  mfaRequired: true;
  challengeToken: string;
  expiresInSeconds: number;
}

/** Set at sign-in when the organisation requires MFA and this account has none yet. Read by the login page. */
export const MFA_SETUP_FLAG = 'qk_mfa_setup_required';

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  /**
   * Signs in. Resolves with nothing when the session is open. For a user who
   * enrolled MFA it resolves with a challenge instead: no session yet — pass it
   * with a code to `completeMfaLogin`.
   */
  login: (email: string, password: string, tenantCode?: string) => Promise<MfaChallenge | void>;
  /** Second step of sign-in: the challenge from `login` plus an authenticator or recovery code. */
  completeMfaLogin: (challengeToken: string, code: string) => Promise<void>;
  /**
   * Last step of single sign-on: swaps the one-time code the server put in the
   * address for a session. Resolves like `login` — with an MFA challenge (plus
   * the account's e-mail) when the user enrolled the application's own MFA.
   */
  completeSsoLogin: (code: string) => Promise<(MfaChallenge & { email?: string }) | void>;
  logout: () => void;
  setUser: (user: AuthUser) => void;
  /** Re-fetch the current user from /auth/me and refresh permissions in place.
   * Used after an access-control change so the sidebar/gates update without a
   * re-login. No-ops (and stays silent) when not authenticated. */
  refreshUser: () => Promise<void>;
  hasPermission: (key: string) => boolean;
  /** @deprecated persist middleware handles rehydration automatically */
  loadFromStorage: () => void;
}

interface BackendUser {
  id: string;
  email: string;
  name: string;
  employeeId: string | null;
  avatarUrl?: string | null;
  isActive: boolean;
  departmentId: string | null;
  roleId: string | null;
  role: { id: string; name: string } | null;
  department?: { id: string; code: string; name: string } | null;
  site?: SiteRef | null;
  allowedSites?: SiteRef[];
  permissions: string[];
}

function mapBackendUser(u: BackendUser): AuthUser {
  return {
    id: u.id,
    tenantId: 'default',
    email: u.email,
    name: u.name,
    role: u.role?.name ?? 'NONE',
    roleName: u.role?.name ?? null,
    avatarUrl: u.avatarUrl ?? null,
    department: u.department?.name ?? undefined,
    site: u.site ?? null,
    allowedSites: Array.isArray(u.allowedSites) ? u.allowedSites : [],
    employeeId: u.employeeId ?? u.id,
    permissions: Array.isArray(u.permissions) ? u.permissions : [],
  };
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,

      login: async (email, password, tenantCode) => {
        set({ isLoading: true });
        try {
          const response = await api.post('/auth/login', { email, password, tenantCode });
          // Backend returns the body as { user, token } (see backend/src/modules/auth/auth.controller.ts).
          // role/department arrive as objects — map them to the flat AuthUser shape.
          if (response.data?.mfaRequired) {
            set({ isLoading: false });
            return response.data as MfaChallenge;
          }
          const { user: backendUser, token } = response.data;
          const user = mapBackendUser(backendUser);
          if (response.data.mfaEnrollmentRequired) sessionStorage.setItem(MFA_SETUP_FLAG, '1');

          localStorage.setItem('qk_token', token);
          localStorage.setItem('qk_user', JSON.stringify(user));
          set({ user, token, isAuthenticated: true, isLoading: false });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      completeMfaLogin: async (challengeToken, code) => {
        set({ isLoading: true });
        try {
          const response = await api.post('/auth/mfa/verify', { challengeToken, code });
          const { user: backendUser, token } = response.data;
          const user = mapBackendUser(backendUser);
          localStorage.setItem('qk_token', token);
          localStorage.setItem('qk_user', JSON.stringify(user));
          set({ user, token, isAuthenticated: true, isLoading: false });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      completeSsoLogin: async (code) => {
        set({ isLoading: true });
        try {
          const response = await api.post('/auth/sso/exchange', { code });
          if (response.data?.mfaRequired) {
            set({ isLoading: false });
            return response.data as MfaChallenge & { email?: string };
          }
          const { user: backendUser, token } = response.data;
          const user = mapBackendUser(backendUser);
          if (response.data.mfaEnrollmentRequired) sessionStorage.setItem(MFA_SETUP_FLAG, '1');
          localStorage.setItem('qk_token', token);
          localStorage.setItem('qk_user', JSON.stringify(user));
          set({ user, token, isAuthenticated: true, isLoading: false });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      logout: () => {
        // Server-side sign-out: the session is ended for every copy of the
        // token, not just removed from this browser. Best effort — the local
        // sign-out below happens whatever the server answers.
        const token = get().token;
        if (token) {
          try {
            void Promise.resolve(api.post('/auth/logout', {}, { headers: { Authorization: `Bearer ${token}` } })).catch(() => undefined);
          } catch { /* signing out locally is enough */ }
        }
        localStorage.removeItem('qk_token');
        localStorage.removeItem('qk_user');
        set({ user: null, token: null, isAuthenticated: false });
      },

      setUser: (user) => set({ user }),

      refreshUser: async () => {
        if (!get().token) return;
        try {
          const response = await api.get('/auth/me');
          const user = mapBackendUser(response.data.user);
          localStorage.setItem('qk_user', JSON.stringify(user));
          set({ user });
        } catch {
          // Leave the existing user in place on a transient failure — the next
          // login/refresh will reconcile. A 401 is handled by the api layer.
        }
      },

      hasPermission: (key) => {
        const u = get().user;
        return !!u && u.permissions.includes(key);
      },

      loadFromStorage: () => {
        const token = localStorage.getItem('qk_token');
        const userStr = localStorage.getItem('qk_user');
        if (token && userStr) {
          try {
            const user = JSON.parse(userStr);
            set({ user, token, isAuthenticated: true });
          } catch {
            localStorage.removeItem('qk_token');
            localStorage.removeItem('qk_user');
          }
        }
      },
    }),
    {
      name: 'qk-auth',
      partialize: (state) => ({
        user: state.user,
        token: state.token,
        isAuthenticated: state.isAuthenticated,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        const t = state.token;
        const looksLikeJwt = typeof t === 'string' && t.split('.').length === 3;
        // Reject persisted users from older builds where `role` was still the
        // raw backend object — Sidebar etc. assume role is a string.
        const hasFlatUserShape =
          !!state.user && typeof (state.user as { role?: unknown }).role === 'string';
        if (!looksLikeJwt || !hasFlatUserShape) {
          state.token = null;
          state.user = null;
          state.isAuthenticated = false;
          localStorage.removeItem('qk_token');
          localStorage.removeItem('qk_user');
          localStorage.removeItem('qk-auth');
        }
      },
    },
  ),
);

export const useHasPermission = (key: string): boolean =>
  useAuthStore((s) => s.user?.permissions.includes(key) ?? false);

/**
 * True if ANY held permission key matches `predicate`. Used where a single
 * exact key can't express "any workflow type" — e.g. whether to show the
 * "Raise Ticket" button at all, aggregating across every `wf_type.<id>.create`
 * a user might hold, since there's no longer a single master key for that.
 */
export const useHasAnyPermissionMatching = (predicate: (key: string) => boolean): boolean =>
  useAuthStore((s) => (s.user?.permissions ?? []).some(predicate));
