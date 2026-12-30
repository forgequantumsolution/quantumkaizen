import { describe, expect, it } from 'vitest';
import type { FieldType } from '../types';
import { allDrops, dropAtPointer } from '../builder/dnd';
import { BLOCKS, insertBlock } from './blocks';
import { evaluateVisibility } from './dependency';
import { checkForm } from './formChecks';
import type { Field, FormDoc } from './formOps';

const types = ['text', 'date', 'time', 'radio', 'textarea'].map((name): FieldType => ({ id: `t-${name}`, name, label: name, description: null, data_type: null, is_system: true, config: null }));
const [line, sign] = BLOCKS;
const doc = (...names: string[]): FormDoc => ({ title: 'T', description: null, formTypeId: null, sections: names.map((n) => ({ section_id: n, section_name: n, fields: [] })) });

describe('ready-made blocks', () => {
  it('can be published as they are, even when added twice', () => {
    let d = insertBlock(doc('Section 1'), line, types, { sectionId: null, index: 1 })!.doc;
    d = insertBlock(d, line, types, { sectionId: null, index: 1 })!.doc;
    d = insertBlock(d, sign, types, { sectionId: d.sections[0].section_id, index: 2 })!.doc;
    expect(checkForm(d).filter((i) => i.severity === 'error')).toEqual([]);
    expect(d.sections.map((s) => s.section_name)).toEqual(['Line clearance', 'Line clearance 2']);
    const keys = d.sections.flatMap((s) => s.fields.map((f) => f.name));
    expect(new Set(keys).size).toBe(keys.length);
    expect(d.sections.flatMap((s) => s.fields).every((f) => f.type_id === `t-${f.type}`)).toBe(true);
  });
  it('takes the place of the blank first section, but of nothing else', () => {
    expect(insertBlock(doc('Section 1'), line, types, { sectionId: null, index: 1 })!.doc.sections).toHaveLength(1);
    expect(insertBlock(doc('Batch'), line, types, { sectionId: null, index: 0 })!.doc.sections.map((s) => s.section_name)).toEqual(['Line clearance', 'Batch']);
  });
  it('asks what was wrong only when something is answered No, in the copy too', () => {
    const one = insertBlock(doc('Section 1'), line, types, { sectionId: null, index: 1 })!.doc;
    const two = insertBlock(one, line, types, { sectionId: null, index: 1 })!.doc;
    for (const s of two.sections) {
      const why = s.fields.find((f) => f.type === 'textarea')!;
      const checks = s.fields.filter((f) => f.type === 'radio') as Field[];
      const visible = (no: string | null) =>
        evaluateVisibility(why.dependency, (sec, f) => (sec === s.section_name && f === no ? 'no' : 'yes'));
      expect(visible(null)).toBe(false);
      expect(checks.every((c) => visible(c.name))).toBe(true);
    }
  });
  it('goes between sections when it is one, else into them', () => {
    expect(allDrops(doc('A', 'B'), { kind: 'block', block: line }, false).map((d) => [d.sectionId, d.index])).toEqual([[null, 0], [null, 1], [null, 2]]);
    expect(allDrops(doc('A', 'B'), { kind: 'block', block: sign }, false).map((d) => d.sectionId)).toEqual(['A', 'B']);
    const r = { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 };
    expect(dropAtPointer(doc('A'), { kind: 'block', block: line }, { x: 5, y: 90 }, new Map([['section:A', r]]))).toMatchObject({ sectionId: null, index: 1 });
  });
});
