import { useDraggable, useDroppable } from '@dnd-kit/core';
import { CircleAlert, GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { FormDoc, Section, Selection } from '../lib/formOps';
import { DropLine } from './CanvasField';
import { areaKey, type DragItem, type Drop } from './dnd';

/** The whole form at a glance. Sections are reordered here; fields can be dropped on one. */
function Row({
  section,
  number,
  selection,
  drop,
  problems,
  onSelect,
}: {
  section: Section;
  number: number;
  selection: Selection;
  drop: Drop | null;
  problems: Set<string>;
  onSelect: (s: Selection) => void;
}) {
  const id = section.section_id;
  const key = areaKey({ kind: 'outline', id });
  const target = useDroppable({ id: key });
  const handle = useDraggable({
    id: `drag-outline:${id}`,
    data: { kind: 'section', id } satisfies DragItem,
    attributes: { roleDescription: 'draggable section' },
  });
  const line = drop?.line.area === key ? drop.line.side : null;
  const name = section.section_name.trim() || 'Untitled section';
  const item = (selected: boolean) =>
    cn(
      'w-full min-w-0 flex items-center gap-1.5 rounded px-1.5 py-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500',
      selected ? 'bg-gold-50 text-gray-900 font-medium' : 'hover:bg-gray-100',
    );
  return (
    <li ref={target.setNodeRef} className={cn('relative rounded-lg py-1', line === 'inside' && 'ring-2 ring-blue-600 bg-blue-50')}>
      {line && <DropLine side={line} />}
      <div className="flex items-center">
        <button
          type="button"
          ref={handle.setNodeRef}
          {...handle.attributes}
          {...handle.listeners}
          aria-label={`Move section ${name}`}
          className="shrink-0 w-6 h-7 flex items-center justify-center rounded text-gray-500 hover:text-gray-900 cursor-grab touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
        >
          <GripVertical size={14} />
        </button>
        <button
          type="button"
          onClick={() => onSelect({ kind: 'section', id })}
          className={cn(item(selection?.kind === 'section' && selection.id === id), 'text-sm font-semibold text-gray-900')}
        >
          <span className="tabular-nums text-gray-600">{number}</span>
          <span className="truncate">{name}</span>
          {problems.has(id) && <CircleAlert size={13} className="shrink-0 text-red-600" aria-label="Has a problem to fix" />}
        </button>
      </div>
      <ul className="ml-6">
        {section.fields.map((f) => (
          <li key={f.field_id}>
            <button
              type="button"
              onClick={() => onSelect({ kind: 'field', id: f.field_id })}
              className={cn(item(selection?.kind === 'field' && selection.id === f.field_id), 'text-xs text-gray-700')}
            >
              <span className="truncate">{f.label.trim() || 'Untitled field'}</span>
              {problems.has(f.field_id) && (
                <CircleAlert size={13} className="shrink-0 text-red-600" aria-label="Has a problem to fix" />
              )}
            </button>
          </li>
        ))}
      </ul>
    </li>
  );
}

export default function FormOutline({
  doc,
  ...rest
}: {
  doc: FormDoc;
  selection: Selection;
  drop: Drop | null;
  problems: Set<string>;
  onSelect: (s: Selection) => void;
}) {
  return (
    <ol className="p-2 space-y-1">
      {doc.sections.map((s, i) => (
        <Row key={s.section_id} section={s} number={i + 1} {...rest} />
      ))}
    </ol>
  );
}
