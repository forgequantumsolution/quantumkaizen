import { Navigate, Outlet } from 'react-router-dom';
import ModuleHeader from '@/components/layout/ModuleHeader';
import {
  GraduationCap, LayoutDashboard, Award, Compass, Users, ClipboardCheck, Gauge, Settings2, BadgeCheck,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';

// Training & Qualification (LMS) surfaced as segmented pill tabs so every section
// opens inside one shared frame (mirrors LimsModuleLayout / AuditModuleLayout).
// The "Configuration" tab opens an in-module sub-layout (LmsConfigLayout) holding
// the set-up-once authoring screens — it is NOT a separate top-level sidebar
// entry. `activeFor` keeps a tab lit across the routes it owns; `permission`
// gates each tab (see lib/navAccess.ts + Access Control → Menu Access).
// Drill-down pages (course player, exam, builders, certificate) stay full-page.
// The Overview board is a management view: it shares the Reports permission.
export const OVERVIEW_PERMISSION = 'lms_report.read';

const TABS: {
  to: string;
  label: string;
  icon: typeof Award;
  permission: string | string[];
  activeFor?: string[];
}[] = [
  { to: '/lms/overview', label: 'Overview', icon: LayoutDashboard, permission: OVERVIEW_PERMISSION },
  { to: '/lms/my', label: 'My Training', icon: Award, permission: 'lms_my.read' },
  { to: '/lms/catalog', label: 'Catalog', icon: Compass, permission: 'lms_my.read' },
  { to: '/lms/admin/assignments', label: 'Assignments', icon: Users, permission: 'lms_enrollment.assign' },
  { to: '/lms/admin/grading', label: 'Results', icon: ClipboardCheck, permission: 'lms_assessment.grade' },
  { to: '/lms/admin/reports', label: 'Reports', icon: Gauge, permission: 'lms_report.read' },
  // On-the-job training / task qualification (features/lms/ojt); its own row of sections sits below.
  { to: '/lms/ojt', label: 'On the job', icon: BadgeCheck, permission: ['lms_ojt.read', 'lms_ojt.write', 'lms_ojt.train', 'lms_ojt.assess', 'lms_ojt.report'] },
  {
    to: '/lms/admin/courses',
    label: 'Configuration',
    icon: Settings2,
    permission: ['lms_course.read', 'lms_enrollment.read', 'lms_matrix.read'],
    activeFor: ['/lms/admin/courses', '/lms/admin/curricula', '/lms/admin/matrix'],
  },
];

export default function LmsModuleLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const can = (p: string | string[]) => (Array.isArray(p) ? p.some(hasPermission) : hasPermission(p));
  const tabs = TABS.filter((t) => can(t.permission));

  return (
    <div>
      <ModuleHeader icon={GraduationCap} title="Training" tabs={tabs} />

      <Outlet />
    </div>
  );
}

/** `/lms` opens the Overview board for those who may see it, My Training for everyone else. */
export function LmsIndexRedirect() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  return <Navigate to={hasPermission(OVERVIEW_PERMISSION) ? '/lms/overview' : '/lms/my'} replace />;
}
