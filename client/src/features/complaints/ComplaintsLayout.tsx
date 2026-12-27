import { Outlet } from 'react-router-dom';
import { LayoutDashboard, MessageSquareWarning, List } from 'lucide-react';
import ModuleHeader from '@/components/layout/ModuleHeader';
import PageContainer from '@/components/layout/PageContainer';
import { useAuthStore } from '@/stores/authStore';

const TABS = [
  { to: '/complaints/dashboard', label: 'Overview', icon: LayoutDashboard, permission: 'complaint_analytics.read' },
  { to: '/complaints/list', label: 'Complaints', icon: List, permission: 'complaint.read' },
];

export default function ComplaintsLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const tabs = TABS.filter((t) => hasPermission(t.permission));
  return (
    <PageContainer>
      <ModuleHeader icon={MessageSquareWarning} title="Market complaints" tabs={tabs} description="Complaints from customers, patients, healthcare professionals, distributors and authorities" gutter={false} />
      <Outlet />
    </PageContainer>
  );
}
