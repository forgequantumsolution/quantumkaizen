import { NavLink, Outlet } from 'react-router-dom';
import {
  LayoutGrid, FlaskConical, Award, Beaker, Droplets, ScrollText, Cylinder, UserCheck,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { cn } from '@/lib/utils';

/**
 * Lab Resources — the consumables, standards, columns and analyst
 * authorisations a test depends on. Sits inside the LIMS tab bar
 * (LimsModuleLayout) and adds its own underline sub-navigation; each tab is
 * gated by that resource's read permission.
 */
const TABS = [
  { to: '/lims/resources', end: true, label: 'Overview', icon: LayoutGrid, permission: 'reagent.read' },
  { to: '/lims/resources/reagents', label: 'Reagents', icon: FlaskConical, permission: 'reagent.read' },
  { to: '/lims/resources/reference-standards', label: 'Reference Standards', icon: Award, permission: 'ref_standard.read' },
  { to: '/lims/resources/working-standards', label: 'Working Standards', icon: Beaker, permission: 'working_standard.read' },
  { to: '/lims/resources/solutions', label: 'Solutions', icon: Droplets, permission: 'solution.read' },
  { to: '/lims/resources/recipes', label: 'Recipes', icon: ScrollText, permission: 'solution_recipe.read' },
  { to: '/lims/resources/columns', label: 'Columns', icon: Cylinder, permission: 'lab_column.read' },
  { to: '/lims/resources/authorisations', label: 'Analyst Authorisation', icon: UserCheck, permission: 'analyst_auth.read' },
];

export default function LabResourcesLayout() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const tabs = TABS.filter((t) => hasPermission(t.permission));
  return (
    <div>
      <div className="px-4 sm:px-6 pt-3">
        <nav className="flex gap-1 border-b border-gray-200 overflow-x-auto" aria-label="Lab resources">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <NavLink
                key={t.to}
                to={t.to}
                end={t.end}
                className={({ isActive }) =>
                  cn(
                    'inline-flex items-center gap-1.5 px-3 py-2 -mb-px text-[13px] font-medium whitespace-nowrap border-b-2 transition-colors',
                    isActive
                      ? 'border-gold-500 text-gold-700'
                      : 'border-transparent text-gray-500 hover:text-gray-900 hover:border-gray-300',
                  )
                }
              >
                <Icon size={14} className="shrink-0" />
                {t.label}
              </NavLink>
            );
          })}
        </nav>
      </div>
      <Outlet />
    </div>
  );
}
