/**
 * Every change the builder can make to a form, as plain functions: they take a
 * form and return a new one, or the same one when nothing changed. Order in the
 * arrays is the order of the form.
 */
import type { FormContent } from '../hooks';
import type { FieldType, FormFieldDef, FormSectionDef } from '../types';
import { fieldIsTable, fieldUsesOptions } from '../fieldCatalog';
import { emptyRule, isRuleConfigured, parseRule, remapDependencies } from './dependency';

export type { FormContent };
export type Field = FormFieldDef & { field_id: string };
export type Section = Omit<FormSectionDef, 'fields'> & { section_id: string; fields: Field[] };
export type FormDoc = Omit<FormContent, 'sections'> & { sections: Section[] };
export type Selection = { kind: 'field' | 'section'; id: string } | null;

let counter = 0;
export const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const slug = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** `base`, or `base_2`, `base_3`… : the first one not taken. */
export const unique = (base: string, taken: Iterable<string>, join = '_'): string => {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}${join}${n}`)) n += 1;
  return `${base}${join}${n}`;
};

/** Keys are kept unique in the whole form, so moving a field rarely needs a new one. */
const allKeys = (doc: FormDoc) => doc.sections.flatMap((s) => s.fields.map((f) => f.name));
const sectionNames = (doc: FormDoc) => doc.sections.map((s) => s.section_name);

const defaultOptions = () => [
  { label: 'Option 1', value: 'option_1' },
  { label: 'Option 2', value: 'option_2' },
];
const defaultColumn = (): FormFieldDef => ({
  field_id: newId('c'),
  name: 'column_1',
  label: 'Column 1',
  type: 'text',
  required: false,
});

// ── Reading ────────────────────────────────────────────────────────────────

export const findField = (doc: FormDoc, id: string) => {
  for (const [sectionIndex, section] of doc.sections.entries()) {
    const index = section.fields.findIndex((f) => f.field_id === id);
    if (index >= 0) return { field: section.fields[index], section, sectionIndex, index };
  }
  return null;
};

export const findSection = (doc: FormDoc, id: string) => {
  const index = doc.sections.findIndex((s) => s.section_id === id);
  return index >= 0 ? { section: doc.sections[index], index } : null;
};

/** Fields a visibility rule may use: only those that come before the target. */
export const fieldsBefore = (doc: FormDoc, target: NonNullable<Selection>) => {
  const out: Array<{ section: Section; field: Field }> = [];
  for (const section of doc.sections) {
    if (target.kind === 'section' && section.section_id === target.id) return out;
    for (const field of section.fields) {
      if (target.kind === 'field' && field.field_id === target.id) return out;
      out.push({ section, field });
    }
  }
  return out;
};

// ── Loading ────────────────────────────────────────────────────────────────

/** Makes stored forms safe to edit: every item has its own id, rules are objects. */
export const normalise = (sections: FormSectionDef[]): Section[] => {
  const seen = new Set<string>();
  const id = (given: string | undefined, prefix: string) => {
    const use = given && !seen.has(given) ? given : newId(prefix);
    seen.add(use);
    return use;
  };
  const list = sections.map(({ position: _p, ...s }) => ({
    ...s,
    section_id: id(s.section_id, 's'),
    dependency: parseRule(s.dependency) ?? null,
    fields: (s.fields ?? []).map(({ position: _q, ...f }) => ({
      ...f,
      type: f.type ?? undefined,
      field_id: id(f.field_id, 'f'),
      dependency: parseRule(f.dependency) ?? null,
    })),
  }));
  return list.length ? list : [newSection('Section 1')];
};

const newSection = (section_name: string): Section => ({
  section_id: newId('s'),
  section_name,
  dependency: null,
  fields: [],
});

// ── Fields ─────────────────────────────────────────────────────────────────

const mapSection = (doc: FormDoc, id: string, fn: (s: Section) => Section): FormDoc => ({
  ...doc,
  sections: doc.sections.map((s) => (s.section_id === id ? fn(s) : s)),
});

const insertAt = <T>(list: T[], index: number, item: T): T[] => {
  const next = [...list];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
  return next;
};

export const createField = (doc: FormDoc, type: FieldType, label: string): Field => ({
  field_id: newId('f'),
  name: unique(slug(label) || 'field', allKeys(doc)),
  label,
  type: type.name,
  type_id: type.id,
  required: false,
  width: '100',
  ...(fieldUsesOptions(type.name) ? { options: defaultOptions() } : {}),
  ...(fieldIsTable(type.name) ? { fields: [defaultColumn()] } : {}),
});

export const insertField = (doc: FormDoc, sectionId: string, index: number, field: Field): FormDoc =>
  mapSection(doc, sectionId, (s) => ({ ...s, fields: insertAt(s.fields, index, field) }));

/** Where a clicked field type goes: below the selection, else at the end. */
export const insertionPoint = (doc: FormDoc, sel: Selection): { sectionId: string; index: number } => {
  if (sel?.kind === 'field') {
    const at = findField(doc, sel.id);
    if (at) return { sectionId: at.section.section_id, index: at.index + 1 };
  }
  const section = (sel?.kind === 'section' && findSection(doc, sel.id)?.section) || doc.sections[doc.sections.length - 1];
  return { sectionId: section.section_id, index: section.fields.length };
};

/** `index` is the position in the target section once the field has been taken out. */
export const moveField = (doc: FormDoc, fieldId: string, toSectionId: string, index: number): FormDoc => {
  const from = findField(doc, fieldId);
  const to = findSection(doc, toSectionId)?.section;
  if (!from || !to) return doc;
  if (from.section === to) {
    if (index === from.index) return doc;
    return mapSection(doc, to.section_id, (s) => ({
      ...s,
      fields: insertAt(s.fields.filter((f) => f !== from.field), index, from.field),
    }));
  }
  const name = unique(from.field.name, to.fields.map((f) => f.name));
  const moved = { ...from.field, name };
  const sections = doc.sections.map((s) => {
    if (s === from.section) return { ...s, fields: s.fields.filter((f) => f !== from.field) };
    if (s === to) return { ...s, fields: insertAt(s.fields, index, moved) };
    return s;
  });
  return {
    ...doc,
    sections: remapDependencies(sections, (c) =>
      c.sectionName === from.section.section_name && c.fieldName === from.field.name
        ? { sectionName: to.section_name, fieldName: name }
        : null,
    ),
  };
};

/** One step in reading order; crosses into the next or previous section at the ends. */
export const stepField = (doc: FormDoc, fieldId: string, dir: -1 | 1): FormDoc => {
  const at = findField(doc, fieldId);
  if (!at) return doc;
  const index = at.index + dir;
  if (index >= 0 && index < at.section.fields.length) {
    return moveField(doc, fieldId, at.section.section_id, index);
  }
  const next = doc.sections[at.sectionIndex + dir];
  return next ? moveField(doc, fieldId, next.section_id, dir === 1 ? 0 : next.fields.length) : doc;
};

export const updateField = (doc: FormDoc, fieldId: string, patch: Partial<FormFieldDef>): FormDoc => {
  const at = findField(doc, fieldId);
  if (!at) return doc;
  const next = mapSection(doc, at.section.section_id, (s) => ({
    ...s,
    fields: s.fields.map((f) => (f === at.field ? { ...f, ...patch, field_id: f.field_id } : f)),
  }));
  if (patch.name === undefined || patch.name === at.field.name) return next;
  return {
    ...next,
    sections: remapDependencies(next.sections, (c) =>
      c.sectionName === at.section.section_name && c.fieldName === at.field.name
        ? { fieldName: patch.name }
        : null,
    ),
  };
};

/** Drops what only made sense for the old type; keeps the key, so rules still work. */
export const changeFieldType = (doc: FormDoc, fieldId: string, type: FieldType): FormDoc => {
  const at = findField(doc, fieldId);
  if (!at || at.field.type === type.name) return doc;
  const options = fieldUsesOptions(type.name);
  return updateField(doc, fieldId, {
    type: type.name,
    type_id: type.id,
    type_name: undefined,
    options: options ? (at.field.options?.length ? at.field.options : defaultOptions()) : undefined,
    fields: fieldIsTable(type.name) ? [defaultColumn()] : undefined,
    validation: undefined,
    value: undefined,
  } as Partial<FormFieldDef>);
};

export const duplicateField = (doc: FormDoc, fieldId: string): { doc: FormDoc; id: string } | null => {
  const at = findField(doc, fieldId);
  if (!at) return null;
  const copy: Field = {
    ...structuredClone(at.field),
    field_id: newId('f'),
    name: unique(at.field.name, allKeys(doc)),
    label: `${at.field.label} (copy)`,
  };
  return { doc: insertField(doc, at.section.section_id, at.index + 1, copy), id: copy.field_id };
};

export const removeField = (doc: FormDoc, fieldId: string): FormDoc => {
  const at = findField(doc, fieldId);
  return at
    ? mapSection(doc, at.section.section_id, (s) => ({ ...s, fields: s.fields.filter((f) => f !== at.field) }))
    : doc;
};

// ── Sections ───────────────────────────────────────────────────────────────

export const addSection = (doc: FormDoc, index = doc.sections.length): { doc: FormDoc; id: string } => {
  const section = newSection(unique(`Section ${doc.sections.length + 1}`, sectionNames(doc), ' '));
  return { doc: { ...doc, sections: insertAt(doc.sections, index, section) }, id: section.section_id };
};

/** `index` is the position once the section has been taken out. */
export const moveSection = (doc: FormDoc, sectionId: string, index: number): FormDoc => {
  const at = findSection(doc, sectionId);
  if (!at || index === at.index || index < 0 || index >= doc.sections.length) return doc;
  return { ...doc, sections: insertAt(doc.sections.filter((s) => s !== at.section), index, at.section) };
};

export const updateSection = (doc: FormDoc, sectionId: string, patch: Partial<Omit<FormSectionDef, 'fields'>>): FormDoc => {
  const at = findSection(doc, sectionId);
  if (!at) return doc;
  const next = mapSection(doc, sectionId, (s) => ({ ...s, ...patch, section_id: s.section_id }));
  const old = at.section.section_name;
  if (patch.section_name === undefined || patch.section_name === old) return next;
  return {
    ...next,
    sections: remapDependencies(next.sections, (c) =>
      c.sectionName === old ? { sectionName: patch.section_name } : null,
    ),
  };
};

/** The copy's own rules point at the copied fields, not back at the original. */
export const duplicateSection = (doc: FormDoc, sectionId: string): { doc: FormDoc; id: string } | null => {
  const at = findSection(doc, sectionId);
  if (!at) return null;
  const old = at.section.section_name;
  const name = unique(`${old} (copy)`, sectionNames(doc), ' ');
  const taken = allKeys(doc);
  const renamed = new Map<string, string>();
  const fields = at.section.fields.map((f) => {
    const key = unique(f.name, taken);
    taken.push(key);
    renamed.set(f.name, key);
    return { ...structuredClone(f), field_id: newId('f'), name: key };
  });
  const [copy] = remapDependencies([{ ...at.section, section_id: newId('s'), section_name: name, fields }], (c) =>
    c.sectionName === old && renamed.has(c.fieldName)
      ? { sectionName: name, fieldName: renamed.get(c.fieldName) }
      : null,
  );
  return { doc: { ...doc, sections: insertAt(doc.sections, at.index + 1, copy) }, id: copy.section_id };
};

export const removeSection = (doc: FormDoc, sectionId: string): FormDoc => {
  const at = findSection(doc, sectionId);
  if (!at || doc.sections.length <= 1) return doc;
  return { ...doc, sections: doc.sections.filter((s) => s !== at.section) };
};

export const removeRule = (doc: FormDoc, target: NonNullable<Selection>): FormDoc =>
  target.kind === 'field'
    ? updateField(doc, target.id, { dependency: null })
    : updateSection(doc, target.id, { dependency: null });

export const ruleOf = (item: { dependency?: unknown }) =>
  isRuleConfigured(item.dependency) || (item.dependency && typeof item.dependency === 'object')
    ? (item.dependency as ReturnType<typeof emptyRule>)
    : emptyRule();

/** What is sent to the server; also what autosave compares. */
export const toContent = (doc: FormDoc): FormContent => ({
  title: doc.title.trim(),
  description: doc.description?.trim() || null,
  formTypeId: doc.formTypeId,
  sections: doc.sections,
});
