import { useEffect } from 'react';
import { Modal } from 'antd';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';

/**
 * Minutes without any mouse, keyboard or touch activity before the user is
 * signed out, when the server does not set one. The server's value
 * (SESSION_IDLE_TIMEOUT_MINUTES, read from /auth/session-policy) wins when it
 * is on, so the browser and the token lifetime always agree.
 */
export const IDLE_MINUTES = Number(import.meta.env.VITE_IDLE_MINUTES ?? 30);
const DEFAULT_WARNING_SECONDS = 60;
const KEY = 'qk_last_activity';

interface SessionPolicy {
  idleTimeoutMinutes: number;
  idleWarningSeconds: number;
}

/** Expiry and issue time of the stored token, in ms. Null when it cannot be read. */
const tokenTimes = (): { exp: number; iat: number } | null => {
  try {
    const part = localStorage.getItem('qk_token')?.split('.')[1];
    if (!part) return null;
    const p = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof p.exp === 'number' && typeof p.iat === 'number' ? { exp: p.exp * 1000, iat: p.iat * 1000 } : null;
  } catch {
    return null;
  }
};

/**
 * Signs the user out after a period of no activity (21 CFR 11.10(d) / Annex 11 §12).
 *
 * - The last-activity time is kept in localStorage so every open tab shares it.
 * - A warning with a countdown is shown before the sign-out; "Stay signed in"
 *   (or any activity in another tab) cancels it.
 * - When the server enforces the idle timeout its tokens are short-lived:
 *   while the user is active the token is swapped for a fresh one
 *   (POST /auth/refresh). Background polling does not count as activity.
 */
export function useIdleLogout() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const logout = useAuthStore((s) => s.logout);
  useEffect(() => {
    if (!isAuthenticated) return;

    let idleMinutes = IDLE_MINUTES;
    let warningSeconds = DEFAULT_WARNING_SECONDS;
    let serverEnforced = false;
    let disposed = false;
    let refreshing = false;
    let lastWrite = 0;
    let warning: ReturnType<typeof Modal.confirm> | null = null;

    const refreshToken = async () => {
      if (refreshing || disposed) return;
      refreshing = true;
      try {
        const { data } = await api.post('/auth/refresh');
        if (!disposed && typeof data?.token === 'string') {
          localStorage.setItem('qk_token', data.token);
          useAuthStore.setState({ token: data.token });
        }
      } catch {
        // A 401 is handled by the api layer (sign-out). Anything else: try again on the next activity.
      } finally {
        refreshing = false;
      }
    };

    /** Swap the token once it is past half of its life. Only ever called on real user activity. */
    const refreshIfDue = () => {
      if (!serverEnforced) return;
      const t = tokenTimes();
      if (t && Date.now() > t.iat + (t.exp - t.iat) / 2) void refreshToken();
    };

    const closeWarning = () => { warning?.destroy(); warning = null; };

    const markActive = () => {
      lastWrite = Date.now();
      localStorage.setItem(KEY, String(lastWrite));
      refreshIfDue();
    };

    const touch = () => {
      if (warning) return; // while the warning is up, only its button keeps the session
      if (Date.now() - lastWrite < 5000) return; // at most one write every 5 s
      markActive();
    };

    const signOut = () => {
      closeWarning();
      logout();
      sessionStorage.setItem('qk_logout_reason', `You were signed out after ${idleMinutes} minute${idleMinutes === 1 ? '' : 's'} without activity.`);
      window.location.assign('/login');
    };

    const warningText = (secondsLeft: number) =>
      `You have not been active for a while. For security you will be signed out in ${secondsLeft} second${secondsLeft === 1 ? '' : 's'}. Unsaved work will be lost.`;

    const tick = () => {
      if (!(idleMinutes > 0)) return;
      const limit = idleMinutes * 60_000;
      // The warning never takes more than half of the idle period.
      const warnMs = Math.min(warningSeconds * 1000, limit / 2);
      const seen = Number(localStorage.getItem(KEY) ?? 0);
      const idleFor = Date.now() - seen;
      if (idleFor >= limit) return signOut();
      if (idleFor >= limit - warnMs && warnMs > 0) {
        const secondsLeft = Math.max(1, Math.ceil((limit - idleFor) / 1000));
        if (warning) warning.update({ content: warningText(secondsLeft) });
        else {
          warning = Modal.confirm({
            title: 'Are you still there?',
            content: warningText(secondsLeft),
            okText: 'Stay signed in',
            cancelText: 'Sign out now',
            closable: false,
            maskClosable: false,
            keyboard: false,
            centered: true,
            onOk: () => { warning = null; markActive(); },
            onCancel: () => { warning = null; signOut(); },
          });
        }
      } else if (warning) {
        closeWarning(); // activity in another tab
      }
    };

    markActive();
    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = window.setInterval(tick, 1000);

    // The server's policy, when it enforces one, replaces the build-time default.
    api.get<SessionPolicy>('/auth/session-policy')
      .then(({ data }) => {
        if (disposed || !data) return;
        if (Number(data.idleTimeoutMinutes) > 0) {
          idleMinutes = Number(data.idleTimeoutMinutes);
          serverEnforced = true;
        }
        if (Number.isFinite(Number(data.idleWarningSeconds))) warningSeconds = Number(data.idleWarningSeconds);
      })
      .catch(() => { /* older server or offline: keep the build-time default */ });

    return () => {
      disposed = true;
      events.forEach((e) => window.removeEventListener(e, touch));
      window.clearInterval(timer);
      closeWarning();
    };
  }, [isAuthenticated, logout]);
}
