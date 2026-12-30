import { useCallback, useMemo, useRef, useState } from 'react';
import { useSelector, useStore } from 'react-redux';
import dayjs, { isDayjs } from 'dayjs';
import { replacePageFilters, setPageFilter } from './pageFiltersSlice';
import type { RootState } from './index';

// Redux holds plain data only, so a picked date is kept as its ISO text.
interface StoredDate { $date: string }
const isStoredDate = (v: unknown): v is StoredDate => typeof v === 'object' && v !== null && '$date' in v;
const pack = (v: unknown): unknown => (isDayjs(v) ? { $date: v.toISOString() } : Array.isArray(v) ? v.map(pack) : v);
const unpack = (v: unknown): unknown => (isStoredDate(v) ? dayjs(v.$date) : Array.isArray(v) ? v.map(unpack) : v);

/**
 * One filter of a list page, kept in the Redux store. Used exactly like useState:
 *
 *   const [status, setStatus] = usePageFilter<Status | undefined>('lims.oos', 'status', undefined);
 */
export function usePageFilter<T>(page: string, name: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const store = useStore<RootState>();
  const first = useRef(initial).current;
  const read = useCallback((s: RootState): unknown => {
    const values = s.pageFilters[page];
    return values && name in values ? values[name] : undefined;
  }, [page, name]);
  const has = useSelector((s: RootState) => !!s.pageFilters[page] && name in s.pageFilters[page]!);
  const stored = useSelector(read);
  const value = useMemo(() => (has ? unpack(stored) as T : first), [has, stored, first]);

  const set = useCallback((next: T | ((prev: T) => T)) => {
    const values = store.getState().pageFilters[page];
    const prev = values && name in values ? unpack(values[name]) as T : first;
    const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
    store.dispatch(setPageFilter({ page, name, value: pack(v) }));
  }, [store, page, name, first]);
  return [value, set];
}

/**
 * A link that opens a list already filtered (a dashboard tile, say) wins over what
 * was left there last time. Call it before the page's usePageFilter calls, with the
 * values from the address; when none is set, the remembered filters stay.
 */
export function useLinkedFilters(page: string, fromLink: Record<string, unknown>) {
  const store = useStore<RootState>();
  useState(() => {
    const values = Object.fromEntries(Object.entries(fromLink).filter(([, v]) => v !== undefined && v !== null && v !== false));
    if (Object.keys(values).length) store.dispatch(replacePageFilters({ page, values }));
    return null;
  });
}
