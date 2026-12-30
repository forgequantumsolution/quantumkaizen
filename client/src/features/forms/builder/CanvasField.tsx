import { memo } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Dropdown, type MenuProps } from 'antd';
import { CircleAlert, Eye, GripVertical, MoreHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FIELD_CATALOG } from '../fieldCatalog';
import FieldRenderer from '../FieldRenderer';
import { isRuleConfigured } from '../lib/dependency';
import type { Field } from '../lib/formOps';
import { areaKey, type DragItem, type Drop } from './dnd';

const SPAN: Record<string, number> = { '25': 3, '33': 4, '50': 6, '66': 8, '75': 9, '100': 12 };
const PREVIEW_ROWS = 3;

const LINE = {
  top: '-top-2 inset-x-0 h-1',
  bottom: '-bottom-2 inset-x-0 h-1',
  left: '-left-2 inset-y-0 w-1',
  right: '-right-2 inset-y-0 w-1',
} as const;

export function DropLine({ side }: { side: Drop['line']['side'] }) {
  if (side === 'inside') return null;
  return <span aria-hidden className={cn('absolute z-10 rounded-full bg-blue-600 pointer-events-none', LINE[side])} />;
}

/** Tables can hold dozens of ready-made rows; the canvas only needs an idea of them. */
function TablePreview({ field }: { field: Field }) {
  const columns = field.fields ?? [];
  const rows = Array.isArray(field.value) ? (field.value as Record<string, unknown>[]) : [];
  if (columns.length === 0) return <p className="text-sm text-gray-600">No columns yet</p>;
  const text = (v: unknown) =>
    v === null || v === undefined ? '' : typeof v === 'object' ? ((v as { name?: string }).name ?? '') : String(v);
  return (
    <div className="overflow-hidden rounded-md border border-gray-200">
      <table className="w-full table-fixed text-left text-xs">
        <thead className="bg-gray-50 text-gray-700">
          <tr>
            {columns.map((c) => (
              <th key={c.field_id ?? c.name} className="px-2 py-1.5 font-medium truncate">
                {c.label}
                {c.required && <span className="text-red-600"> *</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(rows.length ? rows.slice(0, PREVIEW_ROWS) : [{}]).map((row, i) => (
            <tr key={i} className="border-t border-gray-100 text-gray-800">
              {columns.map((c) => (
                <td key={c.field_id ?? c.name} className="px-2 py-1.5 truncate">
                  {text((row as Record<string, unknown>)[c.name]) || '\u00a0'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > PREVIEW_ROWS && (
        <p className="border-t border-gray-100 px-2 py-1 text-xs text-gray-600">and {rows.length - PREVIEW_ROWS} more rows</p>
      )}
    </div>
  );
}

const noop = () => undefined;
/** Heavy inputs re-render only when the field itself changes, not on every drag step. */
const FieldPreview = memo(function FieldPreview({ field }: { field: Field }) {
  return (
    // Looks like the real field but cannot be clicked or tabbed into.
    <div {...{ inert: '' }} aria-hidden className="mt-1.5 pointer-events-none select-none">
      {field.type === 'table' ? (
        <TablePreview field={field} />
      ) : (
        <FieldRenderer field={field} value={field.value} onChange={noop} disabled />
      )}
      {field.helpText && <p className="mt-1 text-xs text-gray-600">{field.helpText}</p>}
    </div>
  );
});

export interface FieldActions {
  select: (id: string) => void;
  menu: (id: string) => NonNullable<MenuProps['items']>;
  onMenu: (id: string, key: string) => void;
}

export default memo(function CanvasField({
  field,
  selected,
  dragging,
  line,
  problem,
  actions,
}: {
  field: Field;
  selected: boolean;
  dragging: boolean;
  line: Drop['line']['side'] | null;
  problem: boolean;
  actions: FieldActions;
}) {
  const id = field.field_id;
  const drop = useDroppable({ id: areaKey({ kind: 'field', id }) });
  const drag = useDraggable({
    id: `drag-field:${id}`,
    data: { kind: 'field', id } satisfies DragItem,
    attributes: { roleDescription: 'draggable field' },
  });
  const Icon = FIELD_CATALOG[field.type ?? '']?.icon;
  const name = field.label.trim() || 'Untitled field';

  return (
    <div
      ref={drop.setNodeRef}
      id={`canvas-${id}`}
      onClick={() => actions.select(id)}
      style={{ gridColumn: `span ${SPAN[field.width ?? '100'] ?? 12}` }}
      className={cn(
        'relative min-w-0 rounded-lg border bg-white pl-1 pr-2 py-2 cursor-pointer transition-colors',
        selected ? 'border-gold-500 ring-1 ring-gold-500' : 'border-gray-200 hover:border-gray-400',
        dragging && 'opacity-40',
      )}
    >
      {line && <DropLine side={line} />}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          ref={drag.setNodeRef}
          {...drag.attributes}
          {...drag.listeners}
          aria-label={`Move ${name}`}
          className="shrink-0 w-6 h-7 flex items-center justify-center rounded text-gray-500 hover:text-gray-900 hover:bg-gray-100 cursor-grab active:cursor-grabbing touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
        >
          <GripVertical size={15} />
        </button>
        <button
          type="button"
          aria-pressed={selected}
          onClick={(e) => {
            e.stopPropagation();
            actions.select(id);
          }}
          className="min-w-0 flex-1 flex items-center gap-1.5 text-left text-sm font-medium text-gray-900 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
        >
          {Icon && <Icon size={14} className="shrink-0 text-gray-500" aria-hidden />}
          <span className="truncate" title={name}>
            {name}
          </span>
          {field.required && (
            <span className="text-red-600" title="Required">
              *
            </span>
          )}
        </button>
        {isRuleConfigured(field.dependency) && (
          <span title="Shown only when its visibility rule matches">
            <Eye size={14} className="text-gray-600" aria-label="Has a visibility rule" />
          </span>
        )}
        {problem && (
          <span title="Has a problem to fix">
            <CircleAlert size={15} className="text-red-600" aria-label="Has a problem to fix" />
          </span>
        )}
        <span onClick={(e) => e.stopPropagation()}>
          <Dropdown
            trigger={['click']}
            placement="bottomRight"
            destroyOnHidden
            menu={{ items: actions.menu(id), onClick: ({ key }) => actions.onMenu(id, key) }}
          >
            <button
              type="button"
              aria-label={`Options for ${name}`}
              className="shrink-0 w-7 h-7 flex items-center justify-center rounded text-gray-500 hover:text-gray-900 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
            >
              <MoreHorizontal size={16} />
            </button>
          </Dropdown>
        </span>
      </div>
      <div className="pl-7">
        <FieldPreview field={field} />
      </div>
    </div>
  );
});
