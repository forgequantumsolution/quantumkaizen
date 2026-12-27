// On-the-job training inside the Training module: one tab of LmsModuleLayout
// ("On the job") that opens this row of sections. Each section is shown to
// those who hold its permission; `/lms/ojt` opens the first one a person may see.
import { NavLink, Navigate, Outlet } from 'react-router-dom';
import { BadgeCheck, ClipboardSignature, Grid3x3, LayoutDashboard, ListChecks } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { cn } from '@/lib/utils';
import { PERM } from './api';

const SECTIONS: { to: string; label: string; icon: typeof BadgeCheck; permission: string[] }[] = [
  { to: '/lms/ojt/my', label: 'My qualifications', icon: BadgeCheck, permission: [PERM.read] },
  { to: '/lms/ojt/queue', label: 'Trainer queue', icon: ClipboardSignature, permission: [PERM.train, PERM.assess] },
  { to: '/lms/ojt/tasks', label: 'Tasks', icon: ListChecks, permission: [PERM.read] },
  { to: '/lms/ojt/matrix', label: 'Matrix', icon: Grid3x3, permission: [PERM.report] },
  { to: '/lms/ojt/board', label: 'Board', icon: LayoutDashboard, permission: [PERM.report] },
];

const useSections = () => {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  return SECTIONS.filter((s) => s.permission.some(hasPermission));
};

export default function OjtLayout() {
  const sections = useSections();
  return (
    <div className="space-y-3 px-4 pt-3 sm:px-6">
      <nav aria-label="On-the-job training" className="flex flex-wrap items-center gap-1 border-b border-gray-200 pb-2 print:hidden">
        {sections.map((s) => {
          const Icon = s.icon;
          return (
            <NavLink key={s.to} to={s.to} className={({ isActive }) => cn('inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors', isActive ? 'bg-blue-50 font-medium text-blue-700' : 'text-gray-700 hover:bg-gray-100')}>
              <Icon size={14} className="shrink-0" />{s.label}
            </NavLink>
          );
        })}
      </nav>
      <Outlet />
    </div>
  );
}

export function OjtIndexRedirect() {
  const sections = useSections();
  return <Navigate to={sections[0]?.to ?? '/lms/my'} replace />;
}
