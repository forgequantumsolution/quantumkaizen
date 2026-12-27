// Modules and licence: what is available in this installation, the
// administrator's on/off switches, and installing a licence.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';

export type ModuleState = 'on' | 'read_only' | 'off';
export type ModuleReason = 'not_licensed' | 'expired' | 'disabled' | 'parent_off' | 'parent_read_only';

export interface ModuleStatus {
  key: string; name: string; description: string; parent: string | null;
  state: ModuleState; reason: ModuleReason | null;
  licensed: boolean; /** The administrator's switch. */ enabled: boolean;
  expires_at: string | null; /** Negative once expired; null = perpetual. */ days_left: number | null;
  /** Expired, but still fully usable for the grace period. */ in_grace: boolean;
  client_paths: string[];
}
export interface ExpiryWarning { module: string; name: string; days_left: number; in_grace: boolean; state: ModuleState }

export interface ModulesOverview {
  /** evaluation = no licence installed and none required: every module is available. */
  mode: 'licensed' | 'evaluation' | 'unlicensed';
  modules: ModuleStatus[];
  warnings: ExpiryWarning[];
}
export interface Usage { named_users: { used: number; limit: number | null }; sites: { used: number; limit: number | null } }
export interface ModulesAdmin extends ModulesOverview {
  deployment_id: string | null;
  license_required: boolean;
  license: { licence_id: string; customer: string; issued_at: string; grace_days: number; installed_at: string | null; installed_by: string | null } | null;
  usage: Usage;
}
export interface LicensePreview {
  licence_id: string; customer: string; issued_at: string; grace_days: number;
  limits: { named_users: number | null; sites: number | null }; usage: Usage;
  changes: { module: string; name: string; parent: string | null; before: ModuleState; after: ModuleState; licensed: boolean; expires_at: string | null; days_left: number | null }[];
  /** Modules in use today that this licence would switch off. */
  losing_access: string[];
}
export interface LicenseHistoryRow { id: string; licenceId: string; customer: string; isCurrent: boolean; uploadedAt: string; uploadedByName: string | null; reason: string | null; modules: string[] }
export interface Signature { reason: string; credential: string }

const KEY = ['modules'] as const;

/** Module availability for the signed-in user's client. */
export const useModules = () => {
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  return useQuery<ModulesOverview>({ queryKey: [...KEY, 'overview'], queryFn: () => api.get('/modules').then((r) => r.data), enabled: signedIn, staleTime: 60_000, refetchInterval: 5 * 60_000 });
};
export const useModulesAdmin = () => useQuery<ModulesAdmin>({ queryKey: [...KEY, 'admin'], queryFn: () => api.get('/modules/admin').then((r) => r.data) });
export const useLicenseHistory = (enabled = true) => useQuery<LicenseHistoryRow[]>({ queryKey: [...KEY, 'history'], queryFn: () => api.get('/license/history').then((r) => r.data), enabled });

/** After a change, menus and permissions must follow at once: reload the user and every query. */
const useAfterChange = () => {
  const qc = useQueryClient();
  const refreshUser = useAuthStore((s) => s.refreshUser);
  return async () => { await refreshUser(); await qc.invalidateQueries(); };
};

export const useToggleModule = () => {
  const after = useAfterChange();
  return useMutation({ mutationFn: (v: { key: string; enabled: boolean } & Signature) => api.put(`/modules/${v.key}`, { enabled: v.enabled, reason: v.reason, credential: v.credential }).then((r) => r.data as ModulesAdmin), onSuccess: after });
};
export const usePreviewLicense = () => useMutation({ mutationFn: (license: string) => api.post('/license/preview', { license }).then((r) => r.data as LicensePreview) });
export const useInstallLicense = () => {
  const after = useAfterChange();
  return useMutation({ mutationFn: (v: { license: string } & Signature) => api.post('/license', v).then((r) => r.data as ModulesAdmin), onSuccess: after });
};

/** The message the server sent with a refused request. */
export const apiMessage = (e: unknown, fallback: string): string =>
  (e as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? fallback;
