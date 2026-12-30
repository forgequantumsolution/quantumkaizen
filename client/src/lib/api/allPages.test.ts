import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { get } }));
import { allPages } from './allPages';

const serve = (count: number, total = count) => get.mockImplementation((_url: string, { params }: { params: { page: number; page_size: number } }) =>
  Promise.resolve({ data: { total, data: Array.from({ length: count }, (_, i) => i).slice((params.page - 1) * params.page_size, params.page * params.page_size) } }));

describe('allPages', () => {
  beforeEach(() => { get.mockReset(); });

  it('joins every page of a long list', async () => {
    serve(450);
    const r = await allPages<number>('/x', { search: 'a' });
    expect(r.data).toHaveLength(450);
    expect(new Set(r.data).size).toBe(450);
    expect(get).toHaveBeenCalledTimes(3);
    expect(get.mock.calls[0][1].params).toMatchObject({ search: 'a', page: 1 });
  });

  it('asks once for a short or empty list', async () => {
    serve(0);
    expect((await allPages('/x')).data).toEqual([]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('stops when the server runs out of rows early', async () => {
    serve(200, 999);
    expect((await allPages('/x')).data).toHaveLength(200);
    expect(get).toHaveBeenCalledTimes(2);
  });
});
