import { memo } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Dropdown, type MenuProps } from 'antd';
import { ChevronDown, ChevronRight, CircleAlert, Eye, GripVertical, MoreHorizontal, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isRuleConfigured } from '../lib/dependency';
import type { FormDoc, Section, Selection } from '../lib/formOps';
import CanvasField, { DropLine, type FieldActions } from './CanvasField';
import { areaKey, type DragItem, type Drop } from './dnd';

export interface SectionActions {
  select: (id: string) => void;
  toggle: (id: string) => void;
  menu: (id: string) => NonNullable<MenuProps['items']>;
  onMenu: (id: string, key: string) => void;
}

const SectionCard = memo(function SectionCard({
  section,
  number,
  selection,
  collapsed,
  drag,
  drop,
  problems,
  fieldActions,
  actions,
}: {
  section: Section;
  number: number;
  selection: Selection;
  collapsed: boolean;
  drag: DragItem | null;
  /** Only set when the line belongs to this section or one of its fields. */
  drop: Drop | null;
  problems: Set<string>;
  fieldActions: FieldActions;
  actions: SectionActions;
}) {
  const id = section.section_id;
  const cardKey = areaKey({ kind: 'section', id });
  const bodyKey = areaKey({ kind: 'body', id });
  const card = useDroppable({ id: cardKey });
  const body = useDroppable({ id: bodyKey });
  const handle = useDraggable({
    id: `drag-section:${id}`,
    data: { kind: 'section', id } satisfies DragItem,
    attributes: { roleDescription: 'draggable section' },
  });
  const selected = selection?.kind === 'section' && selection.id === id;
  const name = section.section_name.trim() || 'Untitled section';
  const inside = drop?.line.side === 'inside' && (drop.line.area === bodyKey || drop.line.area === cardKey);
  const btn =
    'shrink-0 w-7 h-7 flex items-center justify-center rounded text-gray-500 hover:text-gray-900 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500';

  return (
    <section
      ref={card.setNodeRef}
      id={`canvas-${id}`}
      aria-label={`Section ${number}: ${name}`}
      className={cn(
        'relative rounded-xl border bg-gray-50',
        selected ? 'border-gold-500 ring-1 ring-gold-500' : 'border-gray-200',
        inside && 'border-blue-600 ring-1 ring-blue-600',
        drag?.kind === 'section' && drag.id === id && 'opacity-40',
      )}
    >
      {drop?.line.area === cardKey && <DropLine side={drop.line.side} />}
      <header className="flex items-center gap-1 px-2 py-2">
        <button
          type="button"
          ref={handle.setNodeRef}
          {...handle.attributes}
          {...handle.listeners}
          aria-label={`Move section ${name}`}
          className={cn(btn, 'cursor-grab active:cursor-grabbing touch-none')}
        >
          <GripVertical size={16} />
        </button>
        <button
          type="button"
          aria-pressed={selected}
          onClick={() => actions.select(id)}
          className="min-w-0 flex-1 text-left rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
        >
          <span className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-gray-600 tabular-nums">{number}</span>
            <span className="text-base font-semibold text-gray-900 truncate">{name}</span>
            {collapsed && (
              <span className="text-xs text-gray-600 shrink-0">
                {section.fields.length} {section.fields.length === 1 ? 'field' : 'fields'}
              </span>
            )}
          </span>
          {section.description && <span className="block text-xs text-gray-600 truncate">{section.description}</span>}
        </button>
        {isRuleConfigured(section.dependency) && <Eye size={15} className="text-gray-600" aria-label="Has a visibility rule" />}
        {problems.has(id) && <CircleAlert size={15} className="text-red-600" aria-label="Has a problem to fix" />}
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Open ${name}` : `Collapse ${name}`}
          onClick={() => actions.toggle(id)}
          className={btn}
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
        </button>
        <Dropdown
          trigger={['click']}
          placement="bottomRight"
          destroyOnHidden
          menu={{ items: actions.menu(id), onClick: ({ key }) => actions.onMenu(id, key) }}
        >
          <button type="button" aria-label={`Options for section ${name}`} className={btn}>
            <MoreHorizontal size={16} />
          </button>
        </Dropdown>
      </header>
      {!collapsed && (
        <div ref={body.setNodeRef} className="grid grid-cols-12 gap-3 px-3 pb-4 pt-1">
          {section.fields.map((f) => (
            <CanvasField
              key={f.field_id}
              field={f}
              selected={selection?.kind === 'field' && selection.id === f.field_id}
              dragging={drag?.kind === 'field' && drag.id === f.field_id}
              line={drop?.line.area === areaKey({ kind: 'field', id: f.field_id }) ? drop.line.side : null}
              problem={problems.has(f.field_id)}
              actions={fieldActions}
            />
          ))}
          {section.fields.length === 0 && (
            <p
              className={cn(
                'col-span-12 rounded-lg border-2 border-dashed py-8 text-center text-sm',
                inside ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-gray-300 text-gray-600',
              )}
            >
              {inside ? 'Drop here' : 'Drag a field here, or click one on the left'}
            </p>
          )}
        </div>
      )}
    </section>
  );
});

export default function Canvas({
  doc,
  selection,
  collapsed,
  drag,
  drop,
  problems,
  fieldActions,
  sectionActions,
  onAddSection,
}: {
  doc: FormDoc;
  selection: Selection;
  collapsed: Set<string>;
  drag: DragItem | null;
  drop: Drop | null;
  problems: Set<string>;
  fieldActions: FieldActions;
  sectionActions: SectionActions;
  onAddSection: () => void;
}) {
  const mine = (s: Section) =>
    !!drop &&
    (drop.line.area === areaKey({ kind: 'section', id: s.section_id }) ||
      (drop.sectionId === s.section_id && !drop.line.area.startsWith('outline:')));
  const own = (s: Section) =>
    !!selection && (selection.id === s.section_id || s.fields.some((f) => f.field_id === selection.id));
  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 pb-24">
      {doc.sections.map((s, i) => (
        <SectionCard
          key={s.section_id}
          section={s}
          number={i + 1}
          selection={own(s) ? selection : null}
          collapsed={collapsed.has(s.section_id)}
          drag={drag}
          drop={mine(s) ? drop : null}
          problems={problems}
          fieldActions={fieldActions}
          actions={sectionActions}
        />
      ))}
      <button
        type="button"
        onClick={onAddSection}
        className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-gray-400 py-3 text-sm font-medium text-gray-700 hover:border-gold-500 hover:bg-gold-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
      >
        <Plus size={15} /> Add section
      </button>
    </div>
  );
}
