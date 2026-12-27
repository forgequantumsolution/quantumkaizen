import { Navigate, Outlet, useLocation } from 'react-router-dom';
import ModuleHeader from '@/components/layout/ModuleHeader';
import { useAuthStore } from '@/stores/authStore';
import { findLimsTab } from './limsNav';
import { NoAccess } from './LimsRouteGuard';

// LIMS operations frame. The sidebar lists the sections (Samples & Testing,
// Batches & Release, …); this header names the section in view and shows its
// pages as tabs. Sections, tabs and their permissions all come from limsNav.ts.
// Set-up-once master data lives under "LIMS Configuration" (LimsConfigLayout).
export default function LimsModuleLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const { pathname } = useLocation();
  const here = findLimsTab(pathname);
  const tabs = (here?.section.tabs ?? []).filter((t) => hasPermission(t.permission));

  if (!here) return <Outlet />;
  const allowed = hasPermission(here.tab.permission);
  // Landing on a section's first page without access to it: open the first page of the section the user may see.
  if (!allowed && tabs.length && here.tab === here.section.tabs[0]) return <Navigate to={tabs[0].to} replace />;

  return (
    <div>
      <ModuleHeader icon={here.section.icon} eyebrow="LIMS" title={here.section.label} tabs={tabs} description={here.section.description} />
      {allowed ? <Outlet /> : <NoAccess permission={here.tab.permission} />}
    </div>
  );
}
