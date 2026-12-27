import type { ElementType } from 'react';
import {
  LayoutDashboard, TestTubes, ClipboardList, Microscope, Thermometer, AlertTriangle, Award, ShieldCheck,
  Boxes, Layers, PackageCheck, Archive, Activity, FileBarChart, FlaskConical, Beaker, Droplets, ScrollText,
  Cylinder, UserCheck, LayoutGrid, FileUp,
} from 'lucide-react';

/**
 * The one definition of LIMS operations navigation.
 *
 *   section → an entry in the sidebar (under "LIMS")
 *   tab     → a page inside that section, shown in the tab bar at the top
 *
 * The sidebar (components/layout/Sidebar.tsx), the tab bar and the route guard
 * (LimsModuleLayout.tsx, LimsRouteGuard.tsx) all read this list, so what a user
 * can see and what a user can open can never disagree. Each tab is gated by one
 * read permission; a section shows when the user can open at least one of its
 * tabs. Grant the keys in Access Control → Menu Access (lib/navAccess.ts).
 */
export interface LimsTab {
  to: string;
  label: string;
  icon: ElementType;
  permission: string;
  /** Match this route exactly (a tab whose route is a prefix of its siblings). */
  end?: boolean;
  /** Routes of full-page detail screens that belong to this tab. */
  detail?: string[];
}
export interface LimsSection {
  key: string;
  label: string;
  icon: ElementType;
  description: string;
  tabs: LimsTab[];
}

export const LIMS_SECTIONS: LimsSection[] = [
  {
    key: 'overview', label: 'Overview', icon: LayoutDashboard, description: 'Workload, turnaround and quality at a glance',
    tabs: [
      { to: '/lims/dashboard', label: 'Dashboard', icon: LayoutDashboard, permission: 'lims_dashboard.read' },
      { to: '/lims/reports', label: 'Reports', icon: FileBarChart, permission: 'lims_dashboard.read' },
    ],
  },
  {
    key: 'testing', label: 'Samples & Testing', icon: TestTubes, description: 'Receive samples, run tests, review results',
    tabs: [
      { to: '/lims/samples', label: 'Samples', icon: TestTubes, permission: 'sample.read' },
      { to: '/lims/worklists', label: 'Worklists', icon: ClipboardList, permission: 'worklist.read' },
      // Results from an instrument file (docs/integrations/instrument-import.md). Its key belongs to the Integrations module.
      { to: '/lims/import-results', label: 'Import Results', icon: FileUp, permission: 'instrument_import.read' },
      { to: '/lims/qc', label: 'Quality Control', icon: Microscope, permission: 'qc.read' },
    ],
  },
  {
    key: 'batches', label: 'Batches & Release', icon: Layers, description: 'Batches, usage decision, release, certificates and retained samples',
    tabs: [
      { to: '/lims/batches', label: 'Batches', icon: Layers, permission: 'batch.read' },
      { to: '/lims/release', label: 'Release', icon: PackageCheck, permission: 'batch.read' },
      { to: '/lims/coa', label: 'Certificates (CoA)', icon: Award, permission: 'coa.read' },
      { to: '/lims/retained', label: 'Retained Samples', icon: Archive, permission: 'retained.read' },
    ],
  },
  {
    key: 'investigations', label: 'OOS / OOT', icon: AlertTriangle, description: 'Out-of-specification and out-of-trend investigations',
    tabs: [{ to: '/lims/oos', label: 'Investigations', icon: AlertTriangle, permission: 'oos.read' }],
  },
  {
    key: 'stability', label: 'Stability', icon: Thermometer, description: 'Stability protocols, pulls, excursions and shelf-life reports',
    tabs: [{ to: '/lims/stability', label: 'Studies', icon: Thermometer, permission: 'stability.read' }],
  },
  {
    key: 'monitoring', label: 'Monitoring', icon: Activity, description: 'Environmental and water monitoring, media fills',
    tabs: [{ to: '/lims/monitoring', label: 'Monitoring', icon: Activity, permission: 'monitoring.read' }],
  },
  {
    key: 'resources', label: 'Lab Resources', icon: Boxes, description: 'Reagents, standards, solutions, columns and analyst authorisation',
    tabs: [
      { to: '/lims/resources', end: true, label: 'Overview', icon: LayoutGrid, permission: 'reagent.read' },
      { to: '/lims/resources/reagents', label: 'Reagents', icon: FlaskConical, permission: 'reagent.read' },
      { to: '/lims/resources/reference-standards', label: 'Reference Standards', icon: Award, permission: 'ref_standard.read' },
      { to: '/lims/resources/working-standards', label: 'Working Standards', icon: Beaker, permission: 'working_standard.read' },
      { to: '/lims/resources/solutions', label: 'Solutions', icon: Droplets, permission: 'solution.read' },
      { to: '/lims/resources/recipes', label: 'Recipes', icon: ScrollText, permission: 'solution_recipe.read' },
      { to: '/lims/resources/columns', label: 'Columns', icon: Cylinder, permission: 'lab_column.read' },
      { to: '/lims/resources/authorisations', label: 'Analyst Authorisation', icon: UserCheck, permission: 'analyst_auth.read' },
    ],
  },
  {
    key: 'data-review', label: 'Data Review', icon: ShieldCheck, description: 'Audit trail, data integrity and periodic review',
    tabs: [{ to: '/lims/data-review', label: 'Data Review', icon: ShieldCheck, permission: 'data_review.read' }],
  },
];

const matches = (t: LimsTab, pathname: string) =>
  t.end ? pathname === t.to || pathname === `${t.to}/` : pathname === t.to || pathname.startsWith(`${t.to}/`);

/** The section and tab a pathname belongs to (the longest matching route wins). */
export const findLimsTab = (pathname: string): { section: LimsSection; tab: LimsTab } | null => {
  let best: { section: LimsSection; tab: LimsTab } | null = null;
  for (const section of LIMS_SECTIONS) {
    for (const tab of section.tabs) {
      if (matches(tab, pathname) && (!best || tab.to.length > best.tab.to.length)) best = { section, tab };
    }
  }
  return best;
};

/** Every read permission that opens some part of LIMS operations. */
export const LIMS_READ_PERMISSIONS = [...new Set(LIMS_SECTIONS.flatMap((s) => s.tabs.map((t) => t.permission)))];
