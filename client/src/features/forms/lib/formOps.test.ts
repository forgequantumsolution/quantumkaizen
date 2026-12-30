import { describe, expect, it } from 'vitest';
import type { FieldType } from '../types';
import { checkForm } from './formChecks';
import * as F from './formOps';

const field = (id: string, extra: Partial<F.Field> = {}): F.Field => ({ field_id: id, name: id, label: id.toUpperCase(), type: 'text', ...extra });
const section = (id: string, fields: F.Field[], extra: Partial<F.Section> = {}): F.Section => ({ section_id: id, section_name: id, fields, ...extra });
const form = (...sections: F.Section[]): F.FormDoc => ({ title: 'T', description: null, formTypeId: null, sections });
const when = (sectionName: string, fieldName: string) => ({ enabled: true, mode: 'show', combinator: 'and', conditions: [{ sectionName, fieldName, operator: 'equals', value: 'x' }] });
const order = (d: F.FormDoc) => d.sections.map((s) => `${s.section_name}:${s.fields.map((f) => f.name).join('')}`).join(' ');
const type = (name: string): FieldType => ({ id: `t-${name}`, name, label: name, description: null, data_type: null, is_system: true, config: null });
const messages = (d: F.FormDoc) => checkForm(d).map((i) => i.message);
const abc = () => form(section('S', [field('a'), field('b'), field('c')]), section('T', [field('d')]));

describe('moving fields', () => {
  it('moves within a section, by the place it ends up in', () => {
    expect(order(F.moveField(abc(), 'a', 'S', 2))).toBe('S:bca T:d');
    expect(order(F.moveField(abc(), 'c', 'S', 0))).toBe('S:cab T:d');
    const d = abc();
    expect(F.moveField(d, 'b', 'S', 1)).toBe(d);
    expect(F.moveField(d, 'gone', 'S', 1)).toBe(d);
  });
  it('moves to another section and takes rules about it along', () => {
    const d = form(section('S', [field('a'), field('b')]), section('T', [field('c', { dependency: when('S', 'a') })]));
    const moved = F.moveField(d, 'a', 'T', 0);
    expect(order(moved)).toBe('S:b T:ac');
    expect(moved.sections[1].fields[1].dependency).toMatchObject({ conditions: [{ sectionName: 'T', fieldName: 'a' }] });
    expect(messages(moved)).toEqual([]);
  });
  it('gives the field a new key when the section already has it, in rules too', () => {
    const d = form(section('S', [field('a')]), section('T', [field('x', { name: 'a' }), field('c', { dependency: when('S', 'a') })]));
    const moved = F.moveField(d, 'a', 'T', 1);
    expect(order(moved)).toBe('S: T:aa_2c');
    expect(moved.sections[1].fields[2].dependency).toMatchObject({ conditions: [{ sectionName: 'T', fieldName: 'a_2' }] });
  });
  it('steps across sections with move up and down, and stops at the ends', () => {
    expect(order(F.stepField(abc(), 'c', 1))).toBe('S:ab T:cd');
    expect(order(F.stepField(abc(), 'd', -1))).toBe('S:abcd T:');
    const d = abc();
    expect(F.stepField(d, 'a', -1)).toBe(d);
  });
  it('reports a rule that a move has turned round', () => {
    const d = form(section('S', [field('a'), field('b', { dependency: when('S', 'a') })]));
    const moved = F.moveField(d, 'b', 'S', 0);
    expect(checkForm(moved)).toMatchObject([{ severity: 'error', brokenRule: true, target: { kind: 'field', id: 'b' } }]);
    expect(messages(F.removeRule(moved, { kind: 'field', id: 'b' }))).toEqual([]);
  });
});

describe('adding, copying, removing', () => {
  it('puts a clicked field below the selected one, else at the end', () => {
    expect(F.insertionPoint(abc(), { kind: 'field', id: 'a' })).toEqual({ sectionId: 'S', index: 1 });
    expect(F.insertionPoint(abc(), { kind: 'section', id: 'S' })).toEqual({ sectionId: 'S', index: 3 });
    expect(F.insertionPoint(abc(), null)).toEqual({ sectionId: 'T', index: 1 });
  });
  it('never makes two fields with one key, however often it copies', () => {
    let d = abc();
    for (let i = 0; i < 3; i += 1) d = F.duplicateField(d, 'a')!.doc;
    for (let i = 0; i < 2; i += 1) d = F.insertField(d, 'T', 0, F.createField(d, type('text'), 'Batch no.'));
    const keys = d.sections.flatMap((s) => s.fields.map((f) => f.name));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('gives new choices and tables something to start with', () => {
    expect(F.createField(abc(), type('select'), 'Status').options).toHaveLength(2);
    expect(F.createField(abc(), type('table'), 'Items').fields).toHaveLength(1);
  });
  it('copies a section with rules that point at the copy', () => {
    const d = form(section('S', [field('a'), field('b', { dependency: when('S', 'a') })]));
    const copy = F.duplicateSection(d, 'S')!.doc;
    expect(copy.sections[1].section_name).toBe('S (copy)');
    expect(copy.sections[1].fields[1].dependency).toMatchObject({ conditions: [{ sectionName: 'S (copy)', fieldName: 'a_2' }] });
    expect(messages(copy)).toEqual([]);
  });
  it('drops settings that do not fit a new type but keeps the key', () => {
    const d = form(section('S', [field('a', { type: 'number', validation: { min: 3 }, value: 4 })]));
    const [f] = F.changeFieldType(d, 'a', type('radio')).sections[0].fields;
    expect(f).toMatchObject({ name: 'a', type: 'radio', type_id: 't-radio' });
    expect(f.options).toHaveLength(2);
    expect([f.validation, f.value]).toEqual([undefined, undefined]);
  });
});

describe('sections', () => {
  it('moves, and keeps at least one', () => {
    expect(order(F.moveSection(abc(), 'S', 1))).toBe('T:d S:abc');
    const one = form(section('S', []));
    expect(F.removeSection(one, 'S')).toBe(one);
  });
  it('updates rules when a section or field is renamed', () => {
    const d = form(section('S', [field('a'), field('b', { dependency: when('S', 'a') })]));
    const renamed = F.updateField(F.updateSection(d, 'S', { section_name: 'New' }), 'a', { name: 'z' });
    expect(renamed.sections[0].fields[1].dependency).toMatchObject({ conditions: [{ sectionName: 'New', fieldName: 'z' }] });
  });
});

describe('loading', () => {
  it('drops stored positions, gives missing or repeated ids a new one, and reads text rules', () => {
    const [s] = F.normalise([{ section_name: 'S', position: 4, fields: [field('a', { position: 9, dependency: JSON.stringify(when('S', 'x')) }), field('a', { name: 'b' })] }]);
    expect(s).not.toHaveProperty('position');
    expect(s.fields[0]).not.toHaveProperty('position');
    expect(s.fields[0].dependency).toMatchObject({ enabled: true });
    expect(s.fields[1].field_id).not.toBe('a');
    expect(s.section_id).toBeTruthy();
  });
  it('starts an empty form with one section', () => {
    expect(F.normalise([])).toMatchObject([{ section_name: 'Section 1', fields: [] }]);
  });
});

describe('checkForm', () => {
  it('finds what the server would refuse', () => {
    const d = form(
      section('S', [field('a', { label: ' ' }), field('x', { name: 'a' }), field('b', { type: 'select', options: [] }), field('t', { type: 'table', fields: [] }), field('n', { type: 'number', validation: { min: 0, max: -1 } })]),
      section('S2', [field('c', { dependency: when('S', 'gone') })], { section_name: 'S' }),
    );
    expect(checkForm(d).filter((i) => i.severity === 'error').map((i) => i.message)).toEqual([
      'A field in "S" has no label.',
      'Two fields in "S" share the key "a".',
      '"B" has no options to choose from.',
      'Table "T" has no columns.',
      'The smallest value of "N" is above the largest.',
      'Two sections are called "S".',
      'The visibility rule of "C" uses a field that no longer exists.',
    ]);
  });
  it('only warns about an empty section, repeated labels and passwords', () => {
    const d = form(section('S', [field('a'), field('b', { label: 'a' }), field('p', { type: 'password' })]), section('E', []));
    expect(checkForm(d).every((i) => i.severity === 'warning')).toBe(true);
    expect(checkForm(d)).toHaveLength(3);
  });
});
