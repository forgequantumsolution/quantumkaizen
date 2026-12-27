// The Modules and licence screen: which switches can be used, and that no
// change goes out without a reason and a password.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ModuleStatus, ModulesAdmin } from '@/lib/api/modules';

const hooks = vi.hoisted(() => ({
  useModulesAdmin: vi.fn(), useToggleModule: vi.fn(), usePreviewLicense: vi.fn(), useInstallLicense: vi.fn(), useLicenseHistory: vi.fn(),
}));
vi.mock('@/lib/api/modules', () => ({ ...hooks, apiMessage: (_e: unknown, fallback: string) => fallback }));
vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import ModulesTab from './ModulesTab';
import { useAuthStore } from '@/stores/authStore';

const mod = (over: Partial<ModuleStatus> & Pick<ModuleStatus, 'key' | 'name'>): ModuleStatus => ({
  description: `${over.name} description`, parent: null, state: 'on', reason: null, licensed: true, enabled: true, expires_at: null, days_left: null, in_grace: false, client_paths: [], ...over,
});

const ADMIN: ModulesAdmin = {
  mode: 'licensed', warnings: [], deployment_id: 'dep-123', license_required: true,
  license: { licence_id: 'LIC-1', customer: 'Example Pharma', issued_at: '2026-01-15T00:00:00.000Z', grace_days: 30, installed_at: '2026-01-20T00:00:00.000Z', installed_by: 'Priya Admin' },
  usage: { named_users: { used: 12, limit: 50 }, sites: { used: 2, limit: 2 } },
  modules: [
    mod({ key: 'dms', name: 'Document management' }),
    mod({ key: 'lims', name: 'Laboratory (LIMS)', expires_at: '2026-09-30T23:59:59.000Z', days_left: 20 }),
    mod({ key: 'lims.stability', name: 'Stability studies', parent: 'lims' }),
    mod({ key: 'calibration', name: 'Calibration', state: 'off', reason: 'disabled', enabled: false }),
    mod({ key: 'risk', name: 'Risk management', state: 'off', reason: 'not_licensed', licensed: false }),
  ],
};

const mutate = vi.fn();
const refetch = vi.fn();

const signInWith = (permissions: string[]) =>
  useAuthStore.setState({
    isAuthenticated: true, token: 'a.b.c',
    user: { id: 'u', tenantId: 'default', email: 'u@example.test', name: 'U', role: 'ADMIN', roleName: 'ADMIN', avatarUrl: null, allowedSites: [], employeeId: 'u', permissions },
  });

const switchFor = (name: string, to: 'on' | 'off') => screen.getByRole('switch', { name: `${name}: switch ${to}` });

beforeEach(() => {
  mutate.mockReset(); refetch.mockReset();
  hooks.useModulesAdmin.mockReturnValue({ data: ADMIN, isLoading: false, isError: false, refetch });
  hooks.useToggleModule.mockReturnValue({ mutate, isPending: false });
  hooks.usePreviewLicense.mockReturnValue({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false, error: null });
  hooks.useInstallLicense.mockReturnValue({ mutate: vi.fn(), isPending: false });
  hooks.useLicenseHistory.mockReturnValue({ data: [], isLoading: false });
  signInWith(['module.manage', 'license.manage']);
});

describe('the module switches', () => {
  it('reflect each module: on, switched off, and not licensed', () => {
    render(<ModulesTab />);
    expect(switchFor('Document management', 'off')).toBeChecked();
    expect(switchFor('Document management', 'off')).toBeEnabled();
    expect(switchFor('Calibration', 'on')).not.toBeChecked();
    expect(switchFor('Calibration', 'on')).toBeEnabled();
  });

  it('cannot be used for a module that is not in the licence', async () => {
    render(<ModulesTab />);
    const risk = switchFor('Risk management', 'off');
    expect(risk).toBeDisabled();
    expect(risk).not.toBeChecked();
    await userEvent.click(risk);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const row = screen.getByText('Risk management').closest('tr')!;
    expect(within(row).getByText('Not in your licence')).toBeInTheDocument();
    expect(within(row).getByText('Not licensed')).toBeInTheDocument();
  });

  it('cannot be used at all without the module.manage permission', () => {
    signInWith(['license.manage']);
    render(<ModulesTab />);
    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(5);
    for (const s of switches) expect(s).toBeDisabled();
  });

  it('show the licence state next to each module', () => {
    render(<ModulesTab />);
    const row = (name: string) => screen.getByText(name).closest('tr')!;
    expect(within(row('Document management')).getByText('Does not expire')).toBeInTheDocument();
    expect(within(row('Laboratory (LIMS)')).getByText(/30 Sept? 2026 · 20 d left/)).toBeInTheDocument();
    expect(within(row('Calibration')).getByText('Switched off')).toBeInTheDocument();
  });
});

describe('switching a module off', () => {
  const openDialog = async () => {
    render(<ModulesTab />);
    await userEvent.click(switchFor('Document management', 'off'));
    const dialog = await screen.findByRole('dialog');
    return {
      dialog,
      confirm: within(dialog).getByRole('button', { name: 'Sign and switch off' }),
      reason: within(dialog).getByLabelText(/^Reason/),
      password: within(dialog).getByLabelText(/^Your password, to sign/),
    };
  };

  it('asks for a signature before anything is sent', async () => {
    const { dialog } = await openDialog();
    expect(within(dialog).getByText('Switch off: Document management')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('will disappear from every user’s menus and its functions will be blocked. No data is deleted.');
    expect(dialog).toHaveTextContent('This is recorded in the audit trail with your name, the time and the reason.');
    expect(mutate).not.toHaveBeenCalled();
  });

  it('mentions the sub-modules when the module has some', async () => {
    render(<ModulesTab />);
    await userEvent.click(switchFor('Laboratory (LIMS)', 'off'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Laboratory (LIMS) and its sub-modules will disappear');
  });

  it('keeps the confirm button disabled until there is a reason of 10 characters and a password', async () => {
    const { confirm, reason, password } = await openDialog();
    expect(confirm).toBeDisabled();

    await userEvent.type(reason, 'Too short');           // 9 characters
    await userEvent.type(password, 'my-password');
    expect(confirm).toBeDisabled();

    await userEvent.clear(password);
    await userEvent.type(reason, '!');                   // 10 characters, no password
    expect(confirm).toBeDisabled();

    await userEvent.type(password, 'my-password');
    expect(confirm).toBeEnabled();
  });

  it('does not count spaces towards the reason', async () => {
    const { confirm, reason, password } = await openDialog();
    await userEvent.type(password, 'my-password');
    await userEvent.type(reason, '   short    ');        // 12 typed, 5 real
    expect(confirm).toBeDisabled();
  });

  it('sends the module, the new state, the trimmed reason and the password', async () => {
    const { confirm, reason, password } = await openDialog();
    await userEvent.type(reason, '  Replaced by the corporate DMS  ');
    await userEvent.type(password, 'my-password');
    await userEvent.click(confirm);

    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]![0]).toEqual({ key: 'dms', enabled: false, reason: 'Replaced by the corporate DMS', credential: 'my-password' });
  });

  it('sends nothing when the dialog is cancelled', async () => {
    const { dialog, reason, password } = await openDialog();
    await userEvent.type(reason, 'Replaced by the corporate DMS');
    await userEvent.type(password, 'my-password');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(mutate).not.toHaveBeenCalled();
  });

  it('asks to switch on, not off, for a module that is off', async () => {
    render(<ModulesTab />);
    await userEvent.click(switchFor('Calibration', 'on'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Switch on: Calibration')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), 'Calibration is back in scope');
    await userEvent.type(within(dialog).getByLabelText(/^Your password, to sign/), 'my-password');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sign and switch on' }));
    expect(mutate.mock.calls[0]![0]).toEqual({ key: 'calibration', enabled: true, reason: 'Calibration is back in scope', credential: 'my-password' });
  });
});

describe('the licence panel', () => {
  it('shows who the licence is for, the deployment id and the limits in use', () => {
    render(<ModulesTab />);
    expect(screen.getByText('Licensed')).toBeInTheDocument();
    expect(screen.getByText('Example Pharma')).toBeInTheDocument();
    expect(screen.getByText('dep-123')).toBeInTheDocument();
    expect(screen.getByText('Active users').parentElement).toHaveTextContent('12 of 50');
    // 2 of 2 sites: the limit is reached and it says so; users are not at their limit.
    expect(screen.getAllByText('Limit reached: no more can be added')).toHaveLength(1);
    expect(screen.getByText('Sites').parentElement).toHaveTextContent('Limit reached');
  });

  it('offers installing a licence only to those who may', () => {
    const { unmount } = render(<ModulesTab />);
    expect(screen.getByRole('button', { name: 'Install a licence' })).toBeInTheDocument();
    unmount();
    signInWith(['module.manage']);
    render(<ModulesTab />);
    expect(screen.queryByRole('button', { name: 'Install a licence' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'History' })).not.toBeInTheDocument();
  });

  it('says plainly when no licence is installed', () => {
    hooks.useModulesAdmin.mockReturnValue({ data: { ...ADMIN, mode: 'unlicensed', license: null }, isLoading: false, isError: false, refetch });
    render(<ModulesTab />);
    expect(screen.getByText('No licence')).toBeInTheDocument();
    expect(screen.getByText('No valid licence is installed')).toBeInTheDocument();
  });

  it('offers a retry when the data cannot be loaded', async () => {
    hooks.useModulesAdmin.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    render(<ModulesTab />);
    expect(screen.getByText(/Modules and licence could not be loaded\./)).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
