import { Outlet, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { LIMS_SECTIONS } from './limsNav';

/** Shown in place of a page the signed-in user has no permission to open. */
export function NoAccess({ permission }: { permission?: string }) {
  const navigate = useNavigate();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  // somewhere this user CAN go, so the screen is never a dead end
  const home = LIMS_SECTIONS.flatMap((s) => s.tabs).find((t) => hasPermission(t.permission));
  return (
    <div className="px-4 sm:px-6 py-16 flex justify-center">
      <div className="max-w-md text-center">
        <span className="inline-flex w-12 h-12 rounded-full bg-gray-100 text-gray-500 items-center justify-center mb-4"><Lock size={20} /></span>
        <h2 className="text-lg font-semibold text-gray-900">You do not have access to this page</h2>
        <p className="mt-2 text-sm text-gray-500">
          Your role does not include the permission this page needs{permission ? <> (<code className="text-xs bg-gray-100 px-1 py-0.5 rounded">{permission}</code>)</> : null}.
          Ask an administrator to grant it in Access Control.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={() => navigate(-1)} className="px-3 py-1.5 text-sm font-medium rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50">Go back</button>
          {home && <button type="button" onClick={() => navigate(home.to)} className="px-3 py-1.5 text-sm font-medium rounded-md bg-gold-600 text-white hover:bg-gold-700">Open {home.label}</button>}
        </div>
      </div>
    </div>
  );
}

/** Route wrapper: renders the nested routes only when the user holds the permission. */
export default function LimsRouteGuard({ permission }: { permission: string }) {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  return hasPermission(permission) ? <Outlet /> : <NoAccess permission={permission} />;
}
