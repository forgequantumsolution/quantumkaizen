import { Outlet } from 'react-router-dom';
import ModuleHeader from '@/components/layout/ModuleHeader';
import {
  LayoutDashboard,
  Ruler,
  CalendarClock,
  ClipboardCheck,
  AlertTriangle,
  Repeat,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useCapabilities } from '@/lib/api/calibration';

/**
 * Calibration module shell — segmented pill tabs, mirroring LimsModuleLayout.
 *
 * Day-to-day work only. Set-up-once surfaces (industry packs, policy, instrument
 * categories, reference standards, providers, MSA) live in the separate
 * Configuration shell so this row stays readable.
 *
 * Two gates, deliberately distinct:
 *   `permission` — WHO may see the tab (Access Control → Menu Access).
 *   `feature`    — WHETHER the capability exists here at all, from the site's
 *                  industry pack. In-use checks are meaningless outside
 *                  FMCG/pharma. Hiding them is honest, not coy.
 */
const TABS: {
  to: string;
  label: string;
  icon: typeof Ruler;
  permission: string;
  feature?: 'in_use_checks';
}[] = [
  { to: '/calibration/dashboard', label: 'Overview', icon: LayoutDashboard, permission: 'calibration_analytics.read' },
  { to: '/calibration/instruments', label: 'Instruments', icon: Ruler, permission: 'calibration_instrument.read' },
  { to: '/calibration/schedule', label: 'Schedule', icon: CalendarClock, permission: 'calibration_event.read' },
  { to: '/calibration/events', label: 'Calibrations', icon: ClipboardCheck, permission: 'calibration_event.read' },
  { to: '/calibration/oot', label: 'Out of Tolerance', icon: AlertTriangle, permission: 'calibration_oot.read' },
  { to: '/calibration/checks', label: 'In-Use Checks', icon: Repeat, permission: 'calibration_check.read', feature: 'in_use_checks' },
];

export default function CalibrationModuleLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const { data: caps } = useCapabilities();

  const tabs = TABS.filter((t) => {
    if (!hasPermission(t.permission)) return false;
    // Until capabilities load, show everything rather than flickering tabs away.
    if (t.feature && caps && !caps.features[t.feature]) return false;
    return true;
  });

  return (
    <div>
      <ModuleHeader
        icon={Ruler}
        title="Calibration"
        meta={caps?.industry_pack && caps.industry_pack !== 'CUSTOM' ? `${caps.industry_pack} pack` : undefined}
        tabs={tabs}
      />

      <Outlet />
    </div>
  );
}
