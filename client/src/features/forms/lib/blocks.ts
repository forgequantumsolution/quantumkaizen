/** Ready-made groups of fields for pharma forms. Once added they are ordinary fields. */
import { BadgeCheck, ClipboardCheck } from 'lucide-react';
import type { ElementType } from 'react';
import type { FieldType, FormFieldDef } from '../types';
import type { DependencyRule } from './dependency';
import { insertField, newId, slug, unique, type Field, type FormDoc, type Section, type Selection } from './formOps';

type BlockField = Pick<FormFieldDef, 'label' | 'required' | 'width' | 'options' | 'helpText' | 'placeholder'> & {
  type: string;
  /** Shown when any of these fields of the block (by label) has this answer. */
  shownWhenAny?: { labels: string[]; value: string };
};

export interface Block {
  id: string;
  label: string;
  hint: string;
  icon: ElementType;
  /** Set for a block that is a section of its own; others go inside a section. */
  section?: { name: string; description: string };
  fields: BlockField[];
}

const YES_NO = [
  { label: 'Yes', value: 'yes' },
  { label: 'No', value: 'no' },
];
const YES_NO_NA = [...YES_NO, { label: 'NA', value: 'na' }];

const person = (who: string): BlockField[] => [
  { type: 'text', label: `${who} by`, width: '50', required: true, placeholder: 'Name and employee ID' },
  { type: 'date', label: `${who} on`, width: '25', required: true },
  { type: 'time', label: `${who} at`, width: '25', required: true },
];
const doneAndChecked = [...person('Done'), ...person('Checked')];

const CHECKS = [
  'Previous product, containers and labels are removed',
  'Previous batch documents are removed',
  'Equipment is clean and has a valid status label',
  'Area is clean and waste bins are empty',
  'Temperature, humidity and pressure difference are within limits',
  'Balances and instruments are within their calibration date',
  'Only the materials and labels for the next batch are on the line',
];
const CLEARED = 'Is the line cleared for use?';

export const BLOCKS: Block[] = [
  {
    id: 'line-clearance',
    label: 'Line clearance',
    hint: 'A section with batch details, seven checks and sign-off',
    icon: ClipboardCheck,
    section: { name: 'Line clearance', description: 'Complete before starting the next batch.' },
    fields: [
      { type: 'text', label: 'Area or line', width: '50', required: true, placeholder: 'e.g. Packing line 2' },
      { type: 'text', label: 'Equipment ID', width: '50', placeholder: 'e.g. PKG-BLS-002' },
      { type: 'text', label: 'Previous product', width: '50', required: true },
      { type: 'text', label: 'Previous batch no.', width: '50', required: true },
      { type: 'text', label: 'Next product', width: '50', required: true },
      { type: 'text', label: 'Next batch no.', width: '50', required: true },
      ...CHECKS.map((label): BlockField => ({ type: 'radio', label, width: '100', required: true, options: YES_NO_NA })),
      { type: 'radio', label: CLEARED, width: '100', required: true, options: YES_NO },
      {
        type: 'textarea',
        label: 'What was wrong and what was done',
        width: '100',
        required: true,
        helpText: 'Needed because an answer above is "No".',
        shownWhenAny: { labels: [...CHECKS, CLEARED], value: 'no' },
      },
      ...doneAndChecked,
    ],
  },
  {
    id: 'done-checked',
    label: 'Done by / checked by',
    hint: 'Name, date and time for two people',
    icon: BadgeCheck,
    fields: doneAndChecked,
  },
];

const build = (doc: FormDoc, block: Block, types: FieldType[], sectionName: string): Field[] => {
  const taken = doc.sections.flatMap((s) => s.fields.map((f) => f.name));
  const keys = new Map<string, string>();
  return block.fields.map(({ shownWhenAny, ...f }) => {
    // Long questions make long keys; the start is enough to recognise them.
    const name = unique(slug(f.label).slice(0, 40).replace(/_$/, ''), taken);
    taken.push(name);
    keys.set(f.label, name);
    const rule: DependencyRule | null = shownWhenAny
      ? {
          enabled: true,
          mode: 'show',
          combinator: 'or',
          conditions: shownWhenAny.labels.map((l) => ({
            sectionName,
            fieldName: keys.get(l)!,
            operator: 'equals',
            value: shownWhenAny.value,
          })),
        }
      : null;
    return {
      ...f,
      ...(f.options ? { options: f.options.map((o) => ({ ...o })) } : {}),
      field_id: newId('f'),
      name,
      type_id: types.find((t) => t.name === f.type)?.id,
      dependency: rule,
    };
  });
};

/** A new form starts with one blank section; a section block takes its place. */
const isUntouched = (s: Section) =>
  s.fields.length === 0 && !s.description && !s.dependency && /^Section \d+$/.test(s.section_name);

/** `at.index` counts sections for a section block, and fields of `at.sectionId` for others. */
export const insertBlock = (
  doc: FormDoc,
  block: Block,
  types: FieldType[],
  at: { sectionId: string | null; index: number },
): { doc: FormDoc; selection: NonNullable<Selection> } | null => {
  if (block.section) {
    const name = unique(block.section.name, doc.sections.map((s) => s.section_name), ' ');
    const section: Section = {
      section_id: newId('s'),
      section_name: name,
      description: block.section.description,
      dependency: null,
      fields: build(doc, block, types, name),
    };
    const sections = [...doc.sections];
    if (sections.length === 1 && isUntouched(sections[0])) sections.splice(0, 1, section);
    else sections.splice(at.index, 0, section);
    return { doc: { ...doc, sections }, selection: { kind: 'section', id: section.section_id } };
  }
  const target = doc.sections.find((s) => s.section_id === at.sectionId);
  if (!target) return null;
  const fields = build(doc, block, types, target.section_name);
  const next = fields.reduce((d, f, i) => insertField(d, target.section_id, at.index + i, f), doc);
  return { doc: next, selection: { kind: 'field', id: fields[0].field_id } };
};
