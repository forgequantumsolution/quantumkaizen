// What a user sees when they open the address of a module that is switched
// off, read-only, or fully available.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ExpiryWarning, ModuleStatus, ModulesOverview } from '@/lib/api/modules';

const { useModules } = vi.hoisted(() => ({ useModules: vi.fn() }));
vi.mock('@/lib/api/modules', () => ({ useModules }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

import ModuleGuard from './ModuleGuard';
import { useAuthStore } from '@/stores/authStore';

const mod = (over: Partial<ModuleStatus> & Pick<ModuleStatus, 'key' | 'name'>): ModuleStatus => ({
  description: '', parent: null, state: 'on', reason: null, licensed: true, enabled: true, expires_at: null, days_left: null, in_grace: false, client_paths: [], ...over,
});
const overview = (modules: ModuleStatus[], warnings: ExpiryWarning[] = []): { data: ModulesOverview } => ({ data: { mode: 'licensed', modules, warnings } });

const signInWith = (permissions: string[]) =>
  useAuthStore.setState({
    isAuthenticated: true, token: 'a.b.c',
    user: { id: 'u', tenantId: 'default', email: 'u@example.test', name: 'U', role: 'ADMIN', roleName: 'ADMIN', avatarUrl: null, allowedSites: [], employeeId: 'u', permissions },
  });

const open = (path: string) =>
  render(<MemoryRouter initialEntries={[path]}><ModuleGuard><p>Page content</p></ModuleGuard></MemoryRouter>);

const LIMS = mod({ key: 'lims', name: 'Laboratory (LIMS)', client_paths: ['/lims'] });
const STABILITY = mod({ key: 'lims.stability', name: 'Stability studies', parent: 'lims', client_paths: ['/lims/stability'] });
const DMS = mod({ key: 'dms', name: 'Document management', client_paths: ['/dms'] });

beforeEach(() => {
  useModules.mockReset();
  signInWith([]);
});

describe('a module that is off', () => {
  it('blocks the page and says why, without rendering it', () => {
    useModules.mockReturnValue(overview([{ ...DMS, state: 'off', reason: 'disabled', enabled: false }]));
    open('/dms/documents/42');
    expect(screen.getByRole('heading', { name: 'Document management is not available' })).toBeInTheDocument();
    expect(screen.getByText(/An administrator has switched it off\. Nothing has been deleted\./)).toBeInTheDocument();
    expect(screen.queryByText('Page content')).not.toBeInTheDocument();
  });

  it('gives the reason that applies', () => {
    useModules.mockReturnValue(overview([{ ...DMS, state: 'off', reason: 'not_licensed', licensed: false }]));
    open('/dms');
    expect(screen.getByText(/It is not included in your organisation’s licence\./)).toBeInTheDocument();
  });

  it('sends an ordinary user to their administrator and a licence manager to the settings', () => {
    useModules.mockReturnValue(overview([{ ...DMS, state: 'off', reason: 'disabled' }]));
    const first = open('/dms');
    expect(screen.getByText('Ask your administrator if you need it.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Modules and licence' })).not.toBeInTheDocument();
    first.unmount();

    signInWith(['license.manage']);
    open('/dms');
    expect(screen.getByRole('link', { name: 'Modules and licence' })).toHaveAttribute('href', '/settings?section=modules');
    expect(screen.queryByText('Ask your administrator if you need it.')).not.toBeInTheDocument();
  });

  it('applies the most specific module: a sub-module that is off does not block the rest of its module', () => {
    useModules.mockReturnValue(overview([LIMS, { ...STABILITY, state: 'off', reason: 'disabled' }]));
    const stability = open('/lims/stability/studies');
    expect(screen.getByRole('heading', { name: 'Stability studies is not available' })).toBeInTheDocument();
    stability.unmount();

    open('/lims/samples');
    expect(screen.getByText('Page content')).toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('matches whole path segments, so /dmsx is not /dms', () => {
    useModules.mockReturnValue(overview([{ ...DMS, state: 'off', reason: 'disabled' }]));
    open('/dmsx/anything');
    expect(screen.getByText('Page content')).toBeInTheDocument();
  });
});

describe('a module that is read-only', () => {
  it('shows the page under a banner that says so', () => {
    useModules.mockReturnValue(overview([{ ...LIMS, state: 'read_only', reason: 'expired', days_left: -45 }]));
    open('/lims/samples');
    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('Laboratory (LIMS) is read-only because its licence has expired. Records can be viewed, printed and exported, but not created or changed.');
    expect(screen.getByText('Page content')).toBeInTheDocument();
  });

  it('shows no banner on the pages of other modules', () => {
    useModules.mockReturnValue(overview([{ ...LIMS, state: 'read_only', reason: 'expired' }, DMS]));
    open('/dms');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('Page content')).toBeInTheDocument();
  });
});

describe('a module that is on', () => {
  it('renders the page and nothing else', () => {
    useModules.mockReturnValue(overview([DMS, LIMS]));
    open('/dms/documents');
    expect(screen.getByText('Page content')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('renders the page while module availability is still loading, and on pages no module owns', () => {
    useModules.mockReturnValue({ data: undefined });
    const loading = open('/dms');
    expect(screen.getByText('Page content')).toBeInTheDocument();
    loading.unmount();

    useModules.mockReturnValue(overview([{ ...DMS, state: 'off', reason: 'disabled' }]));
    open('/settings');
    expect(screen.getByText('Page content')).toBeInTheDocument();
  });
});

describe('licence expiry notice', () => {
  const soon: ExpiryWarning = { module: 'dms', name: 'Document management', days_left: 12, in_grace: false, state: 'on' };

  it('is shown to those who manage the licence', () => {
    signInWith(['license.manage']);
    useModules.mockReturnValue(overview([DMS], [soon]));
    open('/dms');
    expect(screen.getByRole('status')).toHaveTextContent('The licence for Document management expires in 12 days.');
    expect(screen.getByText('Page content')).toBeInTheDocument();
  });

  it('is not shown to anybody else', () => {
    useModules.mockReturnValue(overview([DMS], [soon]));
    open('/dms');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says so when the module is in its grace period, and counts when there are several', () => {
    signInWith(['license.manage']);
    useModules.mockReturnValue(overview([DMS], [{ ...soon, days_left: -3, in_grace: true }]));
    const one = open('/dms');
    expect(screen.getByRole('status')).toHaveTextContent('The licence for Document management has expired and is in its grace period.');
    one.unmount();

    useModules.mockReturnValue(overview([DMS, LIMS], [soon, { ...soon, module: 'lims', name: 'Laboratory (LIMS)' }]));
    open('/dms');
    expect(screen.getByRole('status')).toHaveTextContent('The licence for 2 modules expires soon or is in its grace period.');
  });
});
