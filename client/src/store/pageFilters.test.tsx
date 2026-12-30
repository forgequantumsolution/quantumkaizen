import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, useLocation } from 'react-router-dom';
import dayjs, { type Dayjs } from 'dayjs';
import { store } from './index';
import { clearAllPageFilters } from './pageFiltersSlice';
import { useLinkedFilters, usePageFilter } from './usePageFilter';
import { useRememberedParams, useSearchText } from './useRememberedParams';
import { useAuthStore } from '@/stores/authStore';
import ModuleHeader from '@/components/layout/ModuleHeader';
import PageToolbar from '@/components/layout/PageToolbar';

const Icon = () => <svg />;
const show = (ui: React.ReactNode, at = '/') => render(<Provider store={store}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></Provider>);
afterEach(() => { cleanup(); vi.useRealTimers(); act(() => { store.dispatch(clearAllPageFilters()); }); });

function List({ link }: { link?: string }) {
  useLinkedFilters('t.list', { status: link });
  const [status, setStatus] = usePageFilter<string | undefined>('t.list', 'status', undefined);
  const [search, setSearch] = usePageFilter<string>('t.list', 'search', '');
  const [day, setDay] = usePageFilter<Dayjs | null>('t.list', 'day', null);
  return (
    <>
      <p>{`${status ?? 'any'}|${search}|${day ? day.format('YYYY-MM-DD') : 'no day'}`}</p>
      <button onClick={() => { setStatus('OPEN'); setSearch((s) => `${s}a`); setSearch((s) => `${s}b`); setDay(dayjs('2026-03-04')); }}>set</button>
      <button onClick={() => { setStatus(undefined); setDay(null); }}>clear</button>
    </>
  );
}

describe('list filters in the store', () => {
  it('are kept when the page is left and opened again, and can be cleared', () => {
    show(<List />);
    screen.getByText('any||no day');
    fireEvent.click(screen.getByText('set'));
    screen.getByText('OPEN|ab|2026-03-04');
    cleanup();
    show(<List />);
    screen.getByText('OPEN|ab|2026-03-04');
    fireEvent.click(screen.getByText('clear'));
    screen.getByText('any|ab|no day');
  });

  it('a link that names a filter replaces what was left there', () => {
    show(<List />);
    fireEvent.click(screen.getByText('set'));
    cleanup();
    show(<List link="CLOSED" />);
    screen.getByText('CLOSED||no day');
  });

  it('are forgotten when the person signs out or changes, not when their details refresh', () => {
    const user = { id: 'u1', name: 'A' } as never;
    act(() => useAuthStore.setState({ user }));
    show(<List />);
    fireEvent.click(screen.getByText('set'));
    act(() => useAuthStore.setState({ user: { id: 'u1', name: 'B' } as never }));
    screen.getByText('OPEN|ab|2026-03-04');
    act(() => useAuthStore.setState({ user: null }));
    screen.getByText('any||no day');
  });
});

function AddressList() {
  const [params, setParams] = useRememberedParams('t.address');
  const [text, setText] = useSearchText(params.get('q') ?? '', (q) => setParams((p) => { const n = new URLSearchParams(p); if (q) n.set('q', q); else n.delete('q'); return n; }, { replace: true }));
  return <><input value={text} onChange={(e) => setText(e.target.value)} /><p>{`now:${params.toString()}`}</p><p>{`address:${useLocation().search}`}</p></>;
}

describe('filters kept in the address', () => {
  it('search as you type, and come back when the page is opened again', () => {
    vi.useFakeTimers();
    show(<AddressList />, '/?severity=HIGH&new=1');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'tab' } });
    act(() => { vi.advanceTimersByTime(350); });
    screen.getByText('address:?severity=HIGH&new=1&q=tab');
    cleanup();
    show(<AddressList />);
    // "new" opened a form once; it is not a filter.
    screen.getByText('now:severity=HIGH&q=tab');
    screen.getByText('address:?severity=HIGH&q=tab');
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('tab');
    cleanup();
    show(<AddressList />, '/?severity=LOW');
    screen.getByText('address:?severity=LOW');
  });
});

describe('PageToolbar', () => {
  it('puts its controls in the module header and does not repeat the title', () => {
    show(<><ModuleHeader icon={Icon} title="LIMS" /><PageToolbar icon={Icon} title="Samples"><button>New</button></PageToolbar></>);
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['LIMS']);
    expect(screen.getByText('New').parentElement!.id).toBe('module-header-actions');
  });
  it('brings its own header where there is none', () => {
    show(<PageToolbar icon={Icon} title="Tickets"><button>New</button></PageToolbar>);
    screen.getByRole('heading', { name: 'Tickets' });
    screen.getByText('New');
  });
});
