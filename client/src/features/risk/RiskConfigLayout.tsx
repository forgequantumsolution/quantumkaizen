import { Outlet } from 'react-router-dom';
import ModuleHeader from '@/components/layout/ModuleHeader';
import { Grid3x3, FolderTree, Library, Settings2 } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { useAuthStore } from '@/stores/authStore';

// `permission` gates each tab — see lib/navAccess.ts + Access Control → Menu Access.
const TABS = [
  {
    to: '/risk/config/frameworks',
    label: 'Frameworks',
    icon: Grid3x3,
    permission: 'risk_framework.read',
  },
  {
    to: '/risk/config/categories',
    label: 'Categories',
    icon: FolderTree,
    permission: 'risk_category.read',
  },
  { to: '/risk/config/library', label: 'Libraries', icon: Library, permission: 'risk_library.read' },
];

export default function RiskConfigLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const tabs = TABS.filter((t) => hasPermission(t.permission));

  return (
    <PageContainer>
      <ModuleHeader icon={Settings2} eyebrow="Risk" title="Configuration" tabs={tabs} gutter={false} />

      <Outlet />
    </PageContainer>
  );
}
