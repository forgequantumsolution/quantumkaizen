import { Outlet } from 'react-router-dom';
import { LayoutDashboard, List, ListChecks, SearchCheck } from 'lucide-react';
import ModuleHeader from '@/components/layout/ModuleHeader';
import PageContainer from '@/components/layout/PageContainer';
import { useAuthStore } from '@/stores/authStore';

const TABS = [
  { to: '/inspections/dashboard', label: 'Overview', icon: LayoutDashboard, permission: 'reg_inspection_analytics.read' },
  { to: '/inspections/list', label: 'Inspections', icon: List, permission: 'reg_inspection.read' },
  { to: '/inspections/commitments', label: 'Commitments', icon: ListChecks, permission: 'reg_inspection.read' },
];

export default function InspectionsLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const tabs = TABS.filter((t) => hasPermission(t.permission));
  return (
    <PageContainer>
      <ModuleHeader icon={SearchCheck} title="Inspection management" tabs={tabs} description="Inspections by authorities, customers and notified bodies: requests, observations, responses, commitments and readiness" gutter={false} />
      <Outlet />
    </PageContainer>
  );
}
