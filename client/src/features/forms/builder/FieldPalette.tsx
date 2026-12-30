import { useMemo, useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { Search, Type } from 'lucide-react';
import { Input } from 'antd';
import { FIELD_CATALOG, GROUP_LABELS, type FieldGroup } from '../fieldCatalog';
import { BLOCKS, type Block } from '../lib/blocks';
import type { FieldType } from '../types';
import type { DragItem } from './dnd';

/** Plain names, so nobody has to know what a "radio group" is. */
const LABELS: Record<string, string> = {
  text: 'Short text',
  textarea: 'Long text',
  multi_text: 'List of texts',
  radio: 'Pick one',
  checkbox: 'Pick several',
  select: 'Dropdown',
  switch: 'Yes / no switch',
  compliance: 'Compliance result',
  date_range: 'Date range',
  time_range: 'Time range',
  file: 'File',
  image: 'Photo or image',
  range: 'Number range',
  richtext: 'Long note',
};
export const typeLabel = (t: Pick<FieldType, 'name' | 'label'>) =>
  LABELS[t.name] ?? FIELD_CATALOG[t.name]?.defaultLabel ?? t.label;

/**
 * Not offered for new fields. Password answers are stored as readable text, and
 * filling a form cannot capture a signature yet.
 */
const RETIRED = new Set(['password', 'signature']);
const ORDER = Object.keys(FIELD_CATALOG);
const rank = (t: FieldType) => (ORDER.includes(t.name) ? ORDER.indexOf(t.name) : ORDER.length);
export const offeredTypes = (types: FieldType[]) =>
  types.filter((t) => !RETIRED.has(t.name)).sort((a, b) => rank(a) - rank(b));

function PaletteItem({ type, onAdd }: { type: FieldType; onAdd: (t: FieldType) => void }) {
  const label = typeLabel(type);
  const { setNodeRef, listeners, attributes } = useDraggable({
    id: `drag-new:${type.id}`,
    data: { kind: 'new', type, label } satisfies DragItem,
    attributes: { roleDescription: 'draggable field type' },
  });
  const Icon = FIELD_CATALOG[type.name]?.icon ?? Type;
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => onAdd(type)}
      title={`Add ${label}`}
      className="w-full flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-left text-sm text-gray-800 cursor-grab hover:border-gold-500 hover:bg-gold-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
    >
      <Icon size={15} className="shrink-0 text-gray-600" aria-hidden />
      <span className="truncate">{label}</span>
    </button>
  );
}

function BlockItem({ block, onAdd }: { block: Block; onAdd: (b: Block) => void }) {
  const { setNodeRef, listeners, attributes } = useDraggable({
    id: `drag-block:${block.id}`,
    data: { kind: 'block', block } satisfies DragItem,
    attributes: { roleDescription: 'draggable block' },
  });
  const Icon = block.icon;
  return (
    <button
      type="button"
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => onAdd(block)}
      title={`Add ${block.label}`}
      className="w-full flex items-start gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-left cursor-grab hover:border-gold-500 hover:bg-gold-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
    >
      <Icon size={15} className="mt-0.5 shrink-0 text-gray-600" aria-hidden />
      <span className="min-w-0">
        <span className="block text-sm text-gray-800">{block.label}</span>
        <span className="block text-xs text-gray-600">{block.hint}</span>
      </span>
    </button>
  );
}

export default function FieldPalette({
  types,
  onAdd,
  onAddBlock,
}: {
  types: FieldType[];
  onAdd: (t: FieldType) => void;
  onAddBlock: (b: Block) => void;
}) {
  const [search, setSearch] = useState('');
  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out = new Map<FieldGroup, FieldType[]>();
    for (const t of offeredTypes(types)) {
      if (q && !`${typeLabel(t)} ${t.label} ${t.name}`.toLowerCase().includes(q)) continue;
      const g = FIELD_CATALOG[t.name]?.group ?? 'advanced';
      out.set(g, [...(out.get(g) ?? []), t]);
    }
    return (Object.keys(GROUP_LABELS) as FieldGroup[]).filter((g) => out.has(g)).map((g) => [g, out.get(g)!] as const);
  }, [types, search]);

  const q = search.trim().toLowerCase();
  const blocks = BLOCKS.filter((b) => `${b.label} ${b.hint}`.toLowerCase().includes(q));

  return (
    <div className="p-3">
      <Input
        allowClear
        prefix={<Search size={14} className="text-gray-500" />}
        placeholder="Search field types"
        aria-label="Search field types"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <p className="mt-2 text-xs text-gray-600">Drag onto the form, or click to add below the selected field.</p>
      {blocks.length > 0 && (
        <section className="mt-4">
          <h3 className="mb-1.5 text-xs font-semibold text-gray-700">Ready-made for pharma</h3>
          <div className="space-y-1.5">
            {blocks.map((b) => (
              <BlockItem key={b.id} block={b} onAdd={onAddBlock} />
            ))}
          </div>
        </section>
      )}
      {groups.map(([g, list]) => (
        <section key={g} className="mt-4">
          <h3 className="mb-1.5 text-xs font-semibold text-gray-700">{GROUP_LABELS[g]}</h3>
          <div className="space-y-1.5">
            {list.map((t) => (
              <PaletteItem key={t.id} type={t} onAdd={onAdd} />
            ))}
          </div>
        </section>
      ))}
      {groups.length === 0 && blocks.length === 0 && <p className="mt-4 text-sm text-gray-600">Nothing matches.</p>}
    </div>
  );
}
