/**
 * Drop rules. Every drag, by mouse, touch or keyboard, ends in one `Drop`:
 * a section and a position in it, counted without the thing being dragged.
 * Kept free of React so it can be tested without a browser.
 */
import type { ClientRect } from '@dnd-kit/core';
import type { FieldType } from '../types';
import type { Block } from '../lib/blocks';
import type { FormDoc } from '../lib/formOps';

export type DragItem =
  | { kind: 'new'; type: FieldType; label: string }
  | { kind: 'block'; block: Block }
  | { kind: 'field'; id: string }
  | { kind: 'section'; id: string };

/** Goes between sections, not into one. */
export const isSectionLike = (item: DragItem) =>
  item.kind === 'section' || (item.kind === 'block' && !!item.block.section);

/** Things that can be dropped on. `outline` is a section row in the outline. */
export type DropArea =
  | { kind: 'field'; id: string }
  | { kind: 'section'; id: string }
  | { kind: 'body'; id: string }
  | { kind: 'outline'; id: string };

export const areaKey = (a: DropArea) => `${a.kind}:${a.id}`;

export interface Drop {
  /** Null when a whole section is being moved. */
  sectionId: string | null;
  index: number;
  /** Where the blue line is drawn. */
  line: { area: string; side: 'top' | 'bottom' | 'left' | 'right' | 'inside' };
}

type Rects = { get(key: string): ClientRect | null | undefined };
type Point = { x: number; y: number };

const contains = (r: ClientRect, p: Point) =>
  p.x >= r.left && p.x <= r.left + r.width && p.y >= r.top && p.y <= r.top + r.height;

/** Distance from a point to a box; 0 inside it. */
const distance = (r: ClientRect, p: Point) =>
  Math.hypot(
    Math.max(r.left - p.x, 0, p.x - r.left - r.width),
    Math.max(r.top - p.y, 0, p.y - r.top - r.height),
  );

/** The section card under the pointer or, in the space around the cards, the nearest one. */
const cardAt = (doc: FormDoc, p: Point, rects: Rects): string | null => {
  let best: { id: string; d: number } | null = null;
  for (const s of doc.sections) {
    const r = rects.get(areaKey({ kind: 'section', id: s.section_id }));
    // Beside the form (over the side panels) is not a place to drop.
    if (!r || p.x < r.left || p.x > r.left + r.width) continue;
    const d = distance(r, p);
    if (!best || d < best.d) best = { id: s.section_id, d };
  }
  return best?.id ?? null;
};

const without = <T>(list: T[], skip: (x: T) => boolean) => list.filter((x) => !skip(x));

export const dropAtPointer = (doc: FormDoc, item: DragItem, p: Point, rects: Rects): Drop | null => {
  const cardId = cardAt(doc, p, rects);
  if (isSectionLike(item)) {
    const others = without(doc.sections, (s) => item.kind === 'section' && s.section_id === item.id);
    for (const kind of ['outline', 'section'] as const) {
      for (const [i, s] of others.entries()) {
        const key = areaKey({ kind, id: s.section_id });
        const r = rects.get(key);
        if (!r || (kind === 'section' ? cardId !== s.section_id : !contains(r, p))) continue;
        const after = p.y > r.top + r.height / 2;
        return { sectionId: null, index: after ? i + 1 : i, line: { area: key, side: after ? 'bottom' : 'top' } };
      }
    }
    return null;
  }

  for (const s of doc.sections) {
    const outline = areaKey({ kind: 'outline', id: s.section_id });
    const fields = without(s.fields, (f) => item.kind === 'field' && f.field_id === item.id);
    const outlineRect = rects.get(outline);
    if (outlineRect && contains(outlineRect, p)) {
      return { sectionId: s.section_id, index: fields.length, line: { area: outline, side: 'inside' } };
    }
    const card = rects.get(areaKey({ kind: 'section', id: s.section_id }));
    if (!card || cardId !== s.section_id) continue;
    let best: { i: number; r: ClientRect; d: number } | null = null;
    for (const [i, f] of fields.entries()) {
      const r = rects.get(areaKey({ kind: 'field', id: f.field_id }));
      if (!r) continue;
      const d = distance(r, p);
      if (!best || d < best.d) best = { i, r, d };
    }
    const body = areaKey({ kind: 'body', id: s.section_id });
    if (!best) {
      // Empty, or collapsed so its fields are not on screen: goes to the end.
      const area = rects.get(body) ? body : areaKey({ kind: 'section', id: s.section_id });
      return { sectionId: s.section_id, index: fields.length, line: { area, side: 'inside' } };
    }
    const { i, r } = best;
    // Beside a narrow field: judge left or right. Above or below its row: up or down.
    const width = rects.get(body)?.width ?? card.width;
    const inRow = p.y >= r.top && p.y <= r.top + r.height;
    const sideways = inRow && r.width < width * 0.9;
    const after = sideways ? p.x > r.left + r.width / 2 : p.y > r.top + r.height / 2;
    return {
      sectionId: s.section_id,
      index: after ? i + 1 : i,
      line: {
        area: areaKey({ kind: 'field', id: fields[i].field_id }),
        side: sideways ? (after ? 'right' : 'left') : after ? 'bottom' : 'top',
      },
    };
  }
  return null;
};

/** Every place the item can go, in reading order. The arrow keys step through these. */
export const allDrops = (doc: FormDoc, item: DragItem, outline: boolean): Drop[] => {
  if (isSectionLike(item)) {
    const others = without(doc.sections, (s) => item.kind === 'section' && s.section_id === item.id);
    const area = (i: number) => areaKey({ kind: outline ? 'outline' : 'section', id: others[i].section_id });
    if (others.length === 0) return [];
    return Array.from({ length: others.length + 1 }, (_, i) => ({
      sectionId: null,
      index: i,
      line: i < others.length ? { area: area(i), side: 'top' as const } : { area: area(i - 1), side: 'bottom' as const },
    }));
  }
  return doc.sections.flatMap((s): Drop[] => {
    const fields = without(s.fields, (f) => item.kind === 'field' && f.field_id === item.id);
    const area = (i: number) => areaKey({ kind: 'field', id: fields[i].field_id });
    if (fields.length === 0) {
      return [{ sectionId: s.section_id, index: 0, line: { area: areaKey({ kind: 'body', id: s.section_id }), side: 'inside' as const } }];
    }
    return Array.from({ length: fields.length + 1 }, (_, i) => ({
      sectionId: s.section_id,
      index: i,
      line: i < fields.length ? { area: area(i), side: 'top' as const } : { area: area(i - 1), side: 'bottom' as const },
    }));
  });
};

/** The drop that leaves the item where it is; null for a new field. */
export const currentDrop = (doc: FormDoc, item: DragItem): Pick<Drop, 'sectionId' | 'index'> | null => {
  if (item.kind === 'new' || item.kind === 'block') return null;
  if (item.kind === 'section') {
    return { sectionId: null, index: doc.sections.findIndex((s) => s.section_id === item.id) };
  }
  for (const s of doc.sections) {
    const index = s.fields.findIndex((f) => f.field_id === item.id);
    if (index >= 0) return { sectionId: s.section_id, index };
  }
  return null;
};

export const sameDrop = (a: Pick<Drop, 'sectionId' | 'index'> | null, b: Pick<Drop, 'sectionId' | 'index'> | null) =>
  !!a && !!b && a.sectionId === b.sectionId && a.index === b.index;

/** Read out by screen readers. */
export const describeDrop = (doc: FormDoc, drop: Drop): string => {
  if (!drop.sectionId) return `position ${drop.index + 1} of ${doc.sections.length}`;
  const name = doc.sections.find((s) => s.section_id === drop.sectionId)?.section_name ?? '';
  return `section ${name}, position ${drop.index + 1}`;
};
