import { useEffect } from 'react';
import { useAuthStore } from '@/stores/authStore';

/** Minutes without any mouse, keyboard or touch activity before the user is signed out. */
export const IDLE_MINUTES = Number(import.meta.env.VITE_IDLE_MINUTES ?? 30);
const KEY = 'qk_last_activity';

/**
 * Signs the user out after a period of no activity (21 CFR 11.10(d) / Annex 11 §12).
 * The last-activity time is kept in localStorage so every open tab shares it.
 */
export function useIdleLogout() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const logout = useAuthStore((s) => s.logout);
  useEffect(() => {
    if (!isAuthenticated || !(IDLE_MINUTES > 0)) return;
    const limit = IDLE_MINUTES * 60_000;
    let last = 0;
    const touch = () => {
      const now = Date.now();
      if (now - last < 5000) return; // at most one write every 5 s
      last = now;
      localStorage.setItem(KEY, String(now));
    };
    localStorage.setItem(KEY, String(Date.now()));
    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = window.setInterval(() => {
      const seen = Number(localStorage.getItem(KEY) ?? 0);
      if (Date.now() - seen > limit) {
        logout();
        sessionStorage.setItem('qk_logout_reason', `You were signed out after ${IDLE_MINUTES} minutes without activity.`);
        window.location.assign('/login');
      }
    }, 15_000);
    return () => { events.forEach((e) => window.removeEventListener(e, touch)); window.clearInterval(timer); };
  }, [isAuthenticated, logout]);
}
