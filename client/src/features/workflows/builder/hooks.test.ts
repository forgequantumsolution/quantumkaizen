import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { historyReducer, initialHistory } from './useBuilderHistory';
import type { Graph } from './lib/graphOps';
import { useAutosave } from './useAutosave';

describe('history', () => {
  const g = (n: number): Graph => ({ nodes: [], edges: [{ id: String(n), source: 'a', target: 'b' }] });
  const commit = (n: number, at: number, key?: string) => ({ type: 'commit' as const, update: () => g(n), at, key });
  it('undoes and redoes, and merges fast typing', () => {
    let s = historyReducer(initialHistory, commit(1, 0));
    s = historyReducer(s, commit(2, 5000, 'name'));
    s = historyReducer(s, commit(3, 5100, 'name'));
    expect(s.past).toHaveLength(2);
    s = historyReducer(s, { type: 'undo' });
    expect(s.present).toEqual(g(1));
    s = historyReducer(s, { type: 'redo' });
    expect(s.present).toEqual(g(3));
    s = historyReducer(historyReducer(s, { type: 'undo' }), commit(4, 9000));
    expect(s.future).toEqual([]);
  });
  it('ignores an edit that changes nothing', () => {
    expect(historyReducer(initialHistory, { type: 'commit', update: (x) => x, at: 0 })).toBe(initialHistory);
  });
});

describe('autosave', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const setup = (save: (v: string) => Promise<unknown>) => {
    const h = renderHook(({ v }) => useAutosave(v, save), { initialProps: { v: 'a' as string | null } });
    act(() => h.result.current.baseline('a', null));
    return h;
  };
  const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('saves once after the edits stop, and not when nothing changed', async () => {
    const save = vi.fn().mockResolvedValue(null);
    const h = setup(save);
    await tick(5000);
    expect(save).not.toHaveBeenCalled();
    h.rerender({ v: 'b' });
    await tick(500);
    h.rerender({ v: 'c' });
    await tick(1500);
    expect(save.mock.calls).toEqual([['c']]);
    expect(h.result.current.status).toBe('saved');
  });
  it('never overlaps saves and sends the latest last', async () => {
    const release: (() => void)[] = [];
    const save = vi.fn((_v: string) => new Promise<void>((r) => release.push(r)));
    const h = setup(save);
    h.rerender({ v: 'b' });
    await tick(1500);
    h.rerender({ v: 'c' });
    await tick(3000);
    expect(save).toHaveBeenCalledTimes(1);
    release[0]!();
    await tick(0);
    expect(save.mock.calls.map((c) => c[0])).toEqual(['b', 'c']);
  });
  it('reports a failure and can retry', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(null);
    const h = setup(save);
    h.rerender({ v: 'b' });
    await tick(1500);
    expect(h.result.current.status).toBe('error');
    let ok = false;
    await act(async () => void (ok = await h.result.current.flush()));
    expect(ok).toBe(true);
    expect(h.result.current.status).toBe('saved');
  });
  it('saves when the page is left', async () => {
    const save = vi.fn().mockResolvedValue(null);
    const h = setup(save);
    h.rerender({ v: 'b' });
    h.unmount();
    expect(save).toHaveBeenCalledWith('b');
  });
});
