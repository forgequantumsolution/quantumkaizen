/** "investigationDueAt" → "investigation_due_at". */
export const snakeKey = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

type Snake<S extends string> = S extends `${infer H}${infer T}` ? `${H extends Lowercase<H> ? H : `_${Lowercase<H>}`}${Snake<T>}` : S;
export type SnakeKeys<T> = { [K in keyof T as K extends string ? Snake<K> : K]: T[K] };

/** A row with its own keys in snake_case, as the API returns them. Not deep. */
export const snake = <T extends Record<string, unknown>>(row: T): SnakeKeys<T> =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [snakeKey(k), v])) as SnakeKeys<T>;
