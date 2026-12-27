// Frame of the supplier qualification pages: the shared module header with the
// module's pages as tabs. Record pages (a supplier, a corrective action request)
// sit under the same header so the way back is always in view.
import { Outlet } from 'react-router-dom';
import { ClipboardCheck, LayoutDashboard, ListChecks, Truck, Wrench } from 'lucide-react';
import ModuleHeader from '@/components/layout/ModuleHeader';
import PageContainer from '@/components/layout/PageContainer';

const TABS = [
  { to: '/supplier-quality/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/supplier-quality/suppliers', label: 'Suppliers', icon: Truck },
  { to: '/supplier-quality/asl', label: 'Approved supplier list', icon: ListChecks },
  { to: '/supplier-quality/scars', label: 'Corrective actions', icon: Wrench },
];

export default function SupplierModuleLayout() {
  return (
    <PageContainer>
      <ModuleHeader icon={ClipboardCheck} title="Supplier qualification" tabs={TABS} gutter={false} />
      <Outlet />
    </PageContainer>
  );
}
