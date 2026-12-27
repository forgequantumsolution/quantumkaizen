import { Outlet } from 'react-router-dom';
import ModuleHeader from '@/components/layout/ModuleHeader';
import {
  LayoutDashboard,
  FolderKanban,
  ShieldAlert,
  ClipboardList,
  ShieldCheck,
  CalendarClock,
} from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { useAuthStore } from '@/stores/authStore';

// Ordered to follow the ICH Q9 cycle as it is actually run: you assess a process
// first, promote the lines that matter into a register, then treat and review the
// resulting risks. `permission` gates each tab — keep this order and the tab list
// in lib/navAccess.ts (Access Control → Menu Access) in step.
const TABS = [
  { to: '/risk/dashboard', label: 'Overview', icon: LayoutDashboard, permission: 'risk.read' },
  { to: '/risk/assessments', label: 'Assessments', icon: ClipboardList, permission: 'risk_assessment.read' },
  { to: '/risk/registers', label: 'Registers', icon: FolderKanban, permission: 'risk_register.read' },
  { to: '/risk/risks', label: 'Risks', icon: ShieldAlert, permission: 'risk.read' },
  { to: '/risk/controls', label: 'Controls', icon: ShieldCheck, permission: 'risk_control.read' },
  { to: '/risk/reviews', label: 'Reviews', icon: CalendarClock, permission: 'risk_review.read' },
];

export default function RiskModuleLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const tabs = TABS.filter((t) => hasPermission(t.permission));

  return (
    <PageContainer>
      {/* The risk pages render bare, so this layout owns the page chrome (padding + rhythm). */}
      <ModuleHeader icon={ShieldAlert} title="Risk" tabs={tabs} gutter={false} />

      <Outlet />
    </PageContainer>
  );
}
