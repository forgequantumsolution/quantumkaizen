import type { ClientRect } from '@dnd-kit/core';
import { describe, expect, it } from 'vitest';
import * as F from '../lib/formOps';
import * as D from './dnd';

const f = (id: string): F.Field => ({ field_id: id, name: id, label: id });
const doc: F.FormDoc = {
  title: 'T', description: null, formTypeId: null,
  sections: [
    { section_id: 'S', section_name: 'S', fields: [f('a'), f('b'), f('c')] },
    { section_id: 'T', section_name: 'T', fields: [] },
  ],
};
const box = (left: number, top: number, width: number, height: number): ClientRect => ({ left, top, width, height, right: left + width, bottom: top + height });
// a is full width; b and c share the next row. T is empty.
const rects = new Map<string, ClientRect>([
  ['section:S', box(0, 0, 400, 200)], ['body:S', box(10, 40, 380, 150)],
  ['field:a', box(10, 40, 380, 50)], ['field:b', box(10, 100, 185, 50)], ['field:c', box(205, 100, 185, 50)],
  ['section:T', box(0, 220, 400, 100)], ['body:T', box(10, 260, 380, 50)],
  ['outline:S', box(500, 0, 100, 40)], ['outline:T', box(500, 40, 100, 40)],
]);
const at = (item: D.DragItem, x: number, y: number) => {
  const d = D.dropAtPointer(doc, item, { x, y }, rects);
  return d && [d.sectionId, d.index, d.line.area, d.line.side];
};
const fresh = { kind: 'new', type: {} as never, label: 'x' } as const;

describe('dropping with the pointer', () => {
  it('goes above or below a full-width field', () => {
    expect(at(fresh, 100, 45)).toEqual(['S', 0, 'field:a', 'top']);
    expect(at(fresh, 100, 85)).toEqual(['S', 1, 'field:a', 'bottom']);
  });
  it('goes left or right of a narrow field', () => {
    expect(at(fresh, 20, 145)).toEqual(['S', 1, 'field:b', 'left']);
    expect(at(fresh, 300, 105)).toEqual(['S', 3, 'field:c', 'right']);
  });
  it('goes into an empty section, and nowhere outside the form', () => {
    expect(at(fresh, 50, 230)).toEqual(['T', 0, 'body:T', 'inside']);
    expect(at(fresh, 450, 100)).toBeNull();
  });
  it('goes to the nearest section from the space between and below them', () => {
    expect(at(fresh, 50, 205)).toEqual(['S', 2, 'field:b', 'bottom']);
    expect(at(fresh, 50, 900)).toEqual(['T', 0, 'body:T', 'inside']);
    expect(at({ kind: 'section', id: 'S' }, 50, 900)).toEqual([null, 1, 'section:T', 'bottom']);
  });
  it('counts places without the field being moved', () => {
    expect(at({ kind: 'field', id: 'a' }, 300, 145)).toEqual(['S', 2, 'field:c', 'right']);
  });
  it('goes to the end of a section in the outline, or of a collapsed one', () => {
    expect(at(fresh, 550, 10)).toEqual(['S', 3, 'outline:S', 'inside']);
    const closed = new Map([['section:S', box(0, 0, 400, 40)]]);
    expect(D.dropAtPointer(doc, fresh, { x: 5, y: 5 }, closed)).toMatchObject({ sectionId: 'S', index: 3 });
  });
  it('places a section before or after another', () => {
    expect(at({ kind: 'section', id: 'S' }, 50, 310)).toEqual([null, 1, 'section:T', 'bottom']);
    expect(at({ kind: 'section', id: 'S' }, 550, 45)).toEqual([null, 0, 'outline:T', 'top']);
  });
});

describe('dropping with the keyboard', () => {
  it('offers every place once, starting from where the field is', () => {
    const item = { kind: 'field', id: 'b' } as const;
    const drops = D.allDrops(doc, item, false);
    expect(drops.map((d) => `${d.sectionId}${d.index}`)).toEqual(['S0', 'S1', 'S2', 'T0']);
    expect(drops.findIndex((d) => D.sameDrop(d, D.currentDrop(doc, item)))).toBe(1);
    expect(D.describeDrop(doc, drops[3])).toBe('section T, position 1');
  });
  it('offers places for sections', () => {
    expect(D.allDrops(doc, { kind: 'section', id: 'S' }, true).map((d) => d.line.area)).toEqual(['outline:T', 'outline:T']);
  });
});
