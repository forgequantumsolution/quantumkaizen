/**
 * What must be right before a form can be published. The server repeats the
 * errors (backend/src/modules/dynamic-form/form.checks.ts): keep them in step.
 */
import { fieldUsesOptions } from '../fieldCatalog';
import { isRuleConfigured, type DependencyRule } from './dependency';
import type { FormDoc, Selection } from './formOps';

export interface FormIssue {
  id: string;
  severity: 'error' | 'warning';
  message: string;
  target: Selection;
  /** The rule that causes it can be removed from the list of problems. */
  brokenRule?: boolean;
}

const RANGES: Array<[string, string, string]> = [
  ['minLength', 'maxLength', 'length'],
  ['min', 'max', 'value'],
  ['minDate', 'maxDate', 'date'],
  ['minTime', 'maxTime', 'time'],
  ['minSelection', 'maxSelection', 'number of selections'],
];

export const checkForm = (doc: FormDoc): FormIssue[] => {
  const issues: FormIssue[] = [];
  const add = (severity: FormIssue['severity'], target: Selection, message: string, brokenRule = false) =>
    issues.push({ id: `${issues.length}`, severity, target, message, ...(brokenRule ? { brokenRule } : {}) });

  if (!doc.title.trim()) add('error', null, 'Give the form a name.');
  if (!doc.sections.some((s) => s.fields.length > 0)) {
    add('error', null, 'Add at least one field.');
    return issues;
  }

  const at = new Map<string, number>();
  const byName = new Map<string, number>();
  const sectionNames = new Set(doc.sections.map((s) => s.section_name));
  let n = 0;
  for (const s of doc.sections)
    for (const f of s.fields) {
      const key = `${s.section_name}\u0000${f.name}`;
      if (!at.has(key)) at.set(key, n);
      if (!byName.has(f.name)) byName.set(f.name, n);
      n += 1;
    }
  const checkRule = (raw: unknown, before: number, target: Selection, what: string) => {
    if (!isRuleConfigured(raw)) return;
    for (const c of (raw as DependencyRule).conditions) {
      const p =
        at.get(`${c.sectionName}\u0000${c.fieldName}`) ??
        (sectionNames.has(c.sectionName) ? undefined : byName.get(c.fieldName));
      if (p === undefined) add('error', target, `The visibility rule of ${what} uses a field that no longer exists.`, true);
      else if (p >= before) add('error', target, `The visibility rule of ${what} uses a field that comes later in the form.`, true);
    }
  };

  const seenSections = new Set<string>();
  n = 0;
  for (const s of doc.sections) {
    const here: Selection = { kind: 'section', id: s.section_id };
    const name = s.section_name.trim();
    if (!name) add('error', here, 'A section has no name.');
    else if (seenSections.has(name)) add('error', here, `Two sections are called "${name}".`);
    seenSections.add(name);
    if (s.fields.length === 0) add('warning', here, `Section "${name}" is empty.`);
    if (s.fields.length > 40) add('warning', here, `Section "${name}" has ${s.fields.length} fields. Consider splitting it.`);
    checkRule(s.dependency, n, here, `section "${name}"`);

    const keys = new Set<string>();
    const labels = new Set<string>();
    for (const f of s.fields) {
      const target: Selection = { kind: 'field', id: f.field_id };
      const fail = (message: string) => add('error', target, message);
      const label = f.label.trim();
      const shown = label || f.name;
      if (!label) fail(`A field in "${name}" has no label.`);
      else if (labels.has(label.toLowerCase())) add('warning', target, `Section "${name}" has two fields called "${label}".`);
      labels.add(label.toLowerCase());
      if (!f.name.trim()) fail(`"${shown}" has no key.`);
      else if (keys.has(f.name)) fail(`Two fields in "${name}" share the key "${f.name}".`);
      keys.add(f.name);
      if (fieldUsesOptions(f.type) && !f.options?.length) fail(`"${shown}" has no options to choose from.`);
      if (f.type === 'password' || f.fields?.some((c) => c.type === 'password')) {
        add('warning', target, `"${shown}" asks for a password. Answers are stored as readable text.`);
      }
      if (f.type === 'signature') {
        // Filling a form cannot capture one yet, so a required one can never be submitted.
        if (f.required) fail(`"${shown}" is a required signature, which cannot be filled in yet.`);
        else add('warning', target, `"${shown}" is a signature, which cannot be filled in yet.`);
      }
      if (f.type === 'table') {
        const columns = f.fields ?? [];
        if (columns.length === 0) fail(`Table "${shown}" has no columns.`);
        const seen = new Set<string>();
        for (const c of columns) {
          if (!c.label.trim()) fail(`A column of table "${shown}" has no label.`);
          if (!c.name.trim()) fail(`Column "${c.label}" of table "${shown}" has no key.`);
          else if (seen.has(c.name)) fail(`Two columns of table "${shown}" share the key "${c.name}".`);
          seen.add(c.name);
          if ((c.type === 'select' || c.type === 'radio') && !c.options?.length) {
            fail(`Column "${c.label}" of table "${shown}" has no options to choose from.`);
          }
        }
      }
      const rules = (f.validation ?? {}) as Record<string, string | number | undefined>;
      for (const [lo, hi, word] of RANGES) {
        const a = rules[lo];
        const b = rules[hi];
        if (a != null && b != null && a > b) fail(`The smallest ${word} of "${shown}" is above the largest.`);
      }
      if (typeof rules.pattern === 'string' && rules.pattern) {
        try {
          new RegExp(rules.pattern);
        } catch {
          fail(`The pattern of "${shown}" is not valid.`);
        }
      }
      checkRule(f.dependency, n, target, `"${shown}"`);
      n += 1;
    }
  }
  return issues;
};
