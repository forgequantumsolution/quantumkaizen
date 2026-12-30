// Drag-to-resize columns for an antd Table. Widths are remembered in this browser.
//
//   const table = useResizableColumns<Row>('lims.samples', columns, 900);
//   <Table {...table} className="smart-table" tableLayout="fixed" … />
//
// Every column needs a `key`. Dragging an edge moves space between the two columns beside it,
// so the table never grows past its box. It scrolls sideways only below the minimum table width.
import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ThHTMLAttributes } from 'react';
import type { ColumnType } from 'antd/es/table';

type Widths = Record<string, number>;
type KeyedColumn<T> = ColumnType<T> & { key: string };

const MIN_WIDTH = 80;
const KEY_STEP = 16;

/** Moves the edge between two columns by `delta`, keeping both readable and their sum unchanged. */
const moveEdge = (w: Widths, key: string, nextKey: string, delta: number): Widths => {
  const left = w[key] ?? MIN_WIDTH;
  const right = w[nextKey] ?? MIN_WIDTH;
  const d = Math.max(Math.min(0, MIN_WIDTH - left), Math.min(Math.max(0, right - MIN_WIDTH), delta));
  return { ...w, [key]: left + d, [nextKey]: right - d };
};

interface HeaderCellProps extends ThHTMLAttributes<HTMLTableCellElement> {
  resizeKey?: string;
  /** Column to the right; the last column has none and so no handle. */
  nextKey?: string;
  onWidths?: (widths: Widths, done: boolean) => void;
  onReset?: () => void;
}

/** Widths as drawn now, so the first drag starts from exactly what is on screen. */
const measure = (handle: HTMLElement): Widths => {
  const cells = handle.closest('tr')?.querySelectorAll<HTMLElement>('th[data-resize-key]') ?? [];
  return Object.fromEntries(Array.from(cells, (c) => [c.dataset.resizeKey!, c.getBoundingClientRect().width]));
};

function HeaderCell({ resizeKey, nextKey, onWidths, onReset, children, ...rest }: HeaderCellProps) {
  const drag = useRef<{ x: number; start: Widths; latest: Widths | null } | null>(null);
  if (!resizeKey || !nextKey || !onWidths) return <th {...rest} data-resize-key={resizeKey}>{children}</th>;

  const onPointerDown = (e: PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, start: measure(e.currentTarget), latest: null };
  };
  const onPointerMove = (e: PointerEvent<HTMLSpanElement>) => {
    const d = drag.current;
    if (!d || (!d.latest && e.clientX === d.x)) return;
    d.latest = moveEdge(d.start, resizeKey, nextKey, e.clientX - d.x);
    onWidths(d.latest, false);
  };
  const endDrag = () => {
    const latest = drag.current?.latest;
    drag.current = null;
    if (latest) onWidths(latest, true);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    onWidths(moveEdge(measure(e.currentTarget), resizeKey, nextKey, e.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP), true);
  };

  return (
    <th {...rest} data-resize-key={resizeKey}>
      {children}
      <span
        className="col-resize-handle" role="separator" aria-orientation="vertical" aria-label="Resize column" tabIndex={0}
        title="Drag to resize. Double-click to reset all columns."
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
        onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()} onDoubleClick={onReset}
      />
    </th>
  );
}

// Must stay the same object between renders, or the header would remount mid-drag.
const components = { header: { cell: HeaderCell } };

function load(storageKey: string): Widths | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    return v && typeof v === 'object' ? v as Widths : null;
  } catch { return null; }
}

export function useResizableColumns<T>(name: string, columns: KeyedColumn<T>[], minTableWidth: number) {
  const storageKey = `table-widths:${name}`;
  const [saved, setSaved] = useState<Widths | null>(() => load(storageKey));

  const onWidths = useCallback((next: Widths, done: boolean) => {
    setSaved(next);
    if (done) try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* storage unavailable: keep for this visit */ }
  }, [storageKey]);
  const onReset = useCallback(() => {
    setSaved(null);
    try { localStorage.removeItem(storageKey); } catch { /* nothing stored */ }
  }, [storageKey]);

  return useMemo(() => {
    // Ignore saved widths that no longer match the table's columns.
    const widths = saved && columns.every((c) => Number.isFinite(saved[c.key])) ? saved : null;
    const total = widths ? columns.reduce((sum, c) => sum + widths[c.key]!, 0) : 0;
    const out: ColumnType<T>[] = columns.map((c, i) => ({
      ...c,
      // Shares of the table, so the columns always fill it exactly, whatever the window size.
      width: widths ? `${(widths[c.key]! / total) * 100}%` : c.width,
      onHeaderCell: () => ({ resizeKey: c.key, nextKey: columns[i + 1]?.key, onWidths, onReset }) as ThHTMLAttributes<HTMLTableCellElement>,
    }));
    return { columns: out, components, scroll: { x: minTableWidth } };
  }, [columns, saved, minTableWidth, onWidths, onReset]);
}
