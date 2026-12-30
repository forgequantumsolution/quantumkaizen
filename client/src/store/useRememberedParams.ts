import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore } from 'react-redux';
import { setPageFilter } from './pageFiltersSlice';
import type { RootState } from './index';

/** Address values that belong to one visit, not to the list's filters. */
const ONE_VISIT = ['new', 'page', 'complaint'];

/**
 * useSearchParams for a list page that keeps its filters in the address (so they can
 * be linked). They are also kept in the Redux store, and put back when the page is
 * opened again without any.
 */
export function useRememberedParams(page: string): ReturnType<typeof useSearchParams> {
  const store = useStore<RootState>();
  const [params, setParams] = useSearchParams();
  const [restored] = useState(() => {
    const last = store.getState().pageFilters[page]?.params;
    return typeof last === 'string' && last && ![...params.keys()].length ? new URLSearchParams(last) : null;
  });
  const pending = useRef(!!restored);
  useEffect(() => {
    if (pending.current && restored) { pending.current = false; setParams(restored, { replace: true }); return; }
    const kept = new URLSearchParams(params);
    ONE_VISIT.forEach((k) => kept.delete(k));
    store.dispatch(setPageFilter({ page, name: 'params', value: kept.toString() }));
  }, [params, setParams, store, page, restored]);
  // The first draw already uses the restored filters; the address follows right after.
  return [pending.current && restored ? restored : params, setParams];
}

/** The search box of such a page: applied to the address shortly after typing stops. */
export function useSearchText(q: string, apply: (q: string | undefined) => void): [string, (text: string) => void] {
  const [text, setText] = useState(q);
  const applied = useRef(q);
  const latest = useRef(apply);
  latest.current = apply;
  useEffect(() => { if (q !== applied.current) { applied.current = q; setText(q); } }, [q]);
  useEffect(() => {
    const next = text.trim();
    if (next === applied.current) return undefined;
    const t = setTimeout(() => { applied.current = next; latest.current(next || undefined); }, 300);
    return () => clearTimeout(t);
  }, [text]);
  return [text, setText];
}
