import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: { get, post } }));
import ConnectedRecords from './ConnectedRecords';

const base = {
  record: { type: 'OosInvestigation', id: 'o1', number: 'OOS-1', title: 'Assay low' }, can_link: true, ready: true,
  raise: [{ workflow_id: 'w1', workflow_name: 'Change', type_name: 'Change Control' }],
  data: [
    { type: 'Capa', type_label: 'CAPA', group: 'Quality events', id: 'c1', number: 'CAPA-9', title: 'Fix balance', route: '/audit/capa/c1', state: 'OPEN', relation: 'CAPA raised from this', note: null, link_id: null },
    { type: 'Document', type_label: 'Document', group: 'Documents', id: 'd1', number: 'SOP-3', title: 'Weighing', route: '/dms/d1', state: 'EFFECTIVE', relation: 'Procedure followed', note: null, link_id: 'l1' },
  ],
};
const show = (over = {}) => {
  get.mockImplementation((url: string) => Promise.resolve({ data:
    url.endsWith('/connections') ? { ...base, ...over }
      : url === '/records/types' ? { data: [{ type: 'Sample', label: 'Sample', group: 'Laboratory' }] }
        : { data: [{ id: 's1', number: 'SMP-7', title: 'Paracetamol' }] } }));
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ConnectedRecords type="OosInvestigation" id="o1" /></MemoryRouter></QueryClientProvider>);
};

describe('ConnectedRecords', () => {
  beforeEach(() => { get.mockReset(); post.mockReset().mockResolvedValue({ data: { id: 'x' } }); });

  it('lists connected records with links, and unlinks only those made by hand', async () => {
    show();
    expect(await screen.findByRole('link', { name: /CAPA-9/ })).toHaveAttribute('href', '/audit/capa/c1');
    expect(screen.getByRole('button', { name: 'Unlink SOP-3' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlink CAPA-9' })).toBeNull();
  });

  it('links a record found by search', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Link' }));
    const dialog = screen.getByText('Link a record').closest('.fixed') as HTMLElement;
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Kind of record' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Sample' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: /SMP-7/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Link record' }));
    expect(post).toHaveBeenCalledWith('/records/OosInvestigation/o1/links', { target_type: 'Sample', target_id: 's1', relation: 'RELATED', note: undefined });
  });

  it('offers nothing to somebody who can only read', async () => {
    show({ can_link: false, raise: [], data: [] });
    expect(await screen.findByText('Nothing connected yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
