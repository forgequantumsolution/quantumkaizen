// The standard list table: grid lines, drag-to-resize columns, and pages that fit the window.
// Columns that do not fit the width move into a "+" detail under each row, so a list never
// needs sideways scrolling and nothing is cut off.
// Use it for a page's main list; keep the plain antd Table for small tables inside cards and dialogs.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Table, type TableProps } from 'antd';
import type { ColumnType } from 'antd/es/table';
import { useResizableColumns } from '@/hooks/useResizableColumns';
import { useRowsThatFit } from '@/hooks/useRowsThatFit';

const DEFAULT_COLUMN = 170;
const EXPAND_COLUMN = 48;
/** Columns kept whatever the width, besides the first two. */
const KEEP = new Set(['Action', 'Status']);

interface ListTableProps<T> extends Omit<TableProps<T>, 'size' | 'scroll' | 'bordered' | 'tableLayout' | 'components' | 'className'> {
  /** Unique name; the column widths a person picks are remembered under it. */
  name: string;
  columns: NonNullable<TableProps<T>['columns']>;
  /** Titles of the columns to move into the row detail first. The rest follow from the right. */
  hideFirst?: string[];
  /** Set false when other content above takes most of the window: pages then hold 10 rows. */
  fit?: boolean;
  /** Height in pixels of anything the page shows under the table. */
  below?: number;
  /** For lists paged by the server: told how many rows fit, now and whenever that changes. */
  onPageSize?: (rows: number) => void;
}

const px = <T,>(c: ColumnType<T>) => (typeof c.width === 'number' ? c.width : DEFAULT_COLUMN);

function cellOf<T extends object>(c: ColumnType<T>, row: T, index: number): ReactNode {
  const path = c.dataIndex === undefined ? [] : Array.isArray(c.dataIndex) ? c.dataIndex : [c.dataIndex];
  const value = path.reduce<unknown>((v, k) => (v as Record<string, unknown> | null | undefined)?.[String(k)], row);
  return (c.render ? c.render(path.length ? value : row, row, index) : value) as ReactNode;
}

export default function ListTable<T extends object>({
  name, columns, hideFirst, fit = true, below = 0, onPageSize, pagination, expandable, ...rest
}: ListTableProps<T>) {
  const boxRef = useRef<HTMLDivElement>(null);
  const fitted = useRowsThatFit(boxRef, below);
  useEffect(() => { onPageSize?.(fitted); }, [fitted, onPageSize]);

  const [room, setRoom] = useState(Infinity);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const update = () => { if (box.clientWidth) setRoom(box.clientWidth); };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const hasOwnDetail = !!expandable;
  const { shown, hidden, width } = useMemo(() => {
    const cols = (columns as ColumnType<T>[]).map((c, i) => {
      const actions = c.title === '';
      return {
        ...c,
        fixed: undefined, // everything fits, so nothing needs pinning
        key: String(c.key ?? (typeof c.title === 'string' && c.title ? c.title : `col-${i}`)),
        title: actions ? 'Action' : c.title,
        className: [c.className, actions && 'col-actions'].filter(Boolean).join(' ') || undefined,
      };
    });
    const first = (hideFirst ?? []).map((t) => cols.find((c) => c.title === t)).filter((c) => c !== undefined);
    const others = cols.slice(2).reverse().filter((c) => !KEEP.has(String(c.title)) && !first.includes(c));
    const out = new Set<string>();
    let total = cols.reduce((sum, c) => sum + px(c), hasOwnDetail ? EXPAND_COLUMN : 0);
    for (const c of [...first, ...others]) {
      if (total <= room) break;
      if (!out.size && !hasOwnDetail) total += EXPAND_COLUMN;
      out.add(c.key);
      total -= px(c);
    }
    return { shown: cols.filter((c) => !out.has(c.key)), hidden: cols.filter((c) => out.has(c.key)), width: total };
  }, [columns, hideFirst, room, hasOwnDetail]);
  const table = useResizableColumns<T>(name, shown, width);

  const ownDetail = expandable?.expandedRowRender;
  const detail: TableProps<T>['expandable'] = hidden.length === 0 ? expandable : {
    ...expandable,
    rowExpandable: undefined,
    expandedRowRender: (row, index, indent, expanded) => (
      <div>
        <dl className="flex flex-wrap gap-x-8 gap-y-3">
          {hidden.map((c) => (
            <div key={c.key}>
              <dt className="text-xs text-gray-500">{c.title as ReactNode}</dt>
              <dd className="text-sm text-gray-900 mt-0.5">{cellOf(c, row, index)}</dd>
            </div>
          ))}
        </dl>
        {ownDetail && (expandable?.rowExpandable?.(row) ?? true) && <div className="mt-4">{ownDetail(row, index, indent, expanded)}</div>}
      </div>
    ),
  };

  return (
    <div ref={boxRef} className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <Table<T>
        {...rest} {...table} expandable={detail} size="middle" bordered tableLayout="fixed" className="smart-table"
        pagination={pagination === false ? false : {
          pageSize: fit ? fitted : 10, showSizeChanger: false,
          showTotal: (n, [from, to]) => `${from}–${to} of ${n}`,
          ...pagination,
          // Room on the right for the chat button.
          style: { margin: '12px 80px 12px 16px' },
        }}
      />
    </div>
  );
}
