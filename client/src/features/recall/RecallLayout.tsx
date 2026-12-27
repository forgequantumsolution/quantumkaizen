import { Outlet } from 'react-router-dom';
import { LayoutDashboard, PackageX, List } from 'lucide-react';
import ModuleHeader from '@/components/layout/ModuleHeader';
import PageContainer from '@/components/layout/PageContainer';
import { useAuthStore } from '@/stores/authStore';

const TABS = [
  { to: '/recalls/dashboard', label: 'Overview', icon: LayoutDashboard, permission: 'recall_analytics.read' },
  { to: '/recalls/list', label: 'Recalls', icon: List, permission: 'recall.read' },
];

export default function RecallLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const tabs = TABS.filter((t) => hasPermission(t.permission));
  return (
    <PageContainer>
      <ModuleHeader icon={PackageX} title="Product recall" tabs={tabs} description="Recalls and mock recalls: batches, distribution, notifications and reconciliation" gutter={false} />
      <Outlet />
    </PageContainer>
  );
}
