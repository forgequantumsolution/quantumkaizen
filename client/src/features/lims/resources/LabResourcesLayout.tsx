import { Outlet } from 'react-router-dom';

/**
 * Lab Resources — the consumables, standards, columns and analyst
 * authorisations a test depends on. Its pages are the tabs of the
 * "Lab Resources" section in features/lims/limsNav.ts; the LIMS frame
 * (LimsModuleLayout) draws the tab bar and checks each page's permission.
 */
export default function LabResourcesLayout() {
  return <Outlet />;
}
