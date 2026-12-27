// Applies module availability to the page in view. The server already refuses
// the API of a module that is unlicensed or switched off, and the menus hide it;
// this covers someone opening its address directly, and tells users plainly when
// a module is read-only.
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Ban, Eye, CalendarClock } from 'lucide-react';
import PageContainer from './PageContainer';
import { useModules, type ModuleStatus } from '@/lib/api/modules';
import { useAuthStore } from '@/stores/authStore';

const WHY: Record<string, string> = {
  not_licensed: 'It is not included in your organisation’s licence.',
  disabled: 'An administrator has switched it off.',
  parent_off: 'The module it belongs to is not available.',
};

/** The most specific module that owns a path ("/lims/stability" before "/lims"). */
const owner = (pathname: string, modules: ModuleStatus[]) =>
  modules
    .flatMap((m) => m.client_paths.map((p) => [p, m] as const))
    .filter(([p]) => pathname === p || pathname.startsWith(`${p}/`))
    .sort((a, b) => b[0].length - a[0].length)[0]?.[1];

export default function ModuleGuard({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { data } = useModules();
  const canManage = useAuthStore((s) => s.hasPermission)('license.manage');
  const mod = data && owner(pathname, data.modules);
  const manage = canManage && <Link to="/settings?section=modules" className="font-medium text-blue-700 hover:underline">Modules and licence</Link>;

  if (mod?.state === 'off') {
    return (
      <PageContainer>
        <div className="mx-auto mt-16 max-w-md rounded-xl border border-gray-200 bg-white p-8 text-center">
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-500"><Ban size={20} /></span>
          <h1 className="mt-4 text-base font-semibold text-gray-900">{mod.name} is not available</h1>
          <p className="mt-1.5 text-sm text-gray-600">{WHY[mod.reason ?? ''] ?? 'This module is not available.'} Nothing has been deleted.</p>
          <p className="mt-4 text-sm">{manage || <span className="text-gray-500">Ask your administrator if you need it.</span>}</p>
        </div>
      </PageContainer>
    );
  }

  const expiring = canManage ? data?.warnings.filter((w) => w.state === 'on') ?? [] : [];
  return (
    <>
      {mod?.state === 'read_only' && (
        <div role="status" className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-6 py-2 text-[13px] text-amber-900 print:hidden">
          <Eye size={14} className="shrink-0" />
          <span><b>{mod.name} is read-only</b> because its licence has expired. Records can be viewed, printed and exported, but not created or changed.</span>
          {manage && <span className="ml-auto shrink-0">{manage}</span>}
        </div>
      )}
      {expiring.length > 0 && mod?.state !== 'read_only' && (
        <div role="status" className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-6 py-1.5 text-[12.5px] text-amber-900 print:hidden">
          <CalendarClock size={14} className="shrink-0" />
          <span>
            {expiring.length === 1
              ? `The licence for ${expiring[0]!.name} ${expiring[0]!.in_grace ? 'has expired and is in its grace period' : `expires in ${expiring[0]!.days_left} days`}.`
              : `The licence for ${expiring.length} modules expires soon or is in its grace period.`}
          </span>
          <span className="ml-auto shrink-0">{manage}</span>
        </div>
      )}
      {children}
    </>
  );
}
