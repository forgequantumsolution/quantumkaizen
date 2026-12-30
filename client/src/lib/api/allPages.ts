import { api } from '@/lib/api';

interface Page<T> { data: T[]; total: number }

/** Loads every page of a master list, so a dropdown never stops at the server's page limit. */
export async function allPages<T, R extends Page<T> = Page<T>>(url: string, params: object = {}): Promise<R> {
  const get = (page: number) => api.get<R>(url, { params: { ...params, page, page_size: 200 } }).then((r) => r.data);
  const first = await get(1);
  const rows = [...first.data];
  for (let page = 2; rows.length < first.total; page++) {
    const next = await get(page);
    if (!next.data.length) break;
    rows.push(...next.data);
  }
  return { ...first, data: rows };
}
