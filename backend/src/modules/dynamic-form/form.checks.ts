/**
 * What must be right before a form can be published. The builder runs the same
 * checks while the user works (client/src/features/forms/lib/formChecks.ts);
 * the server repeats them because the screen can be bypassed.
 */
interface CheckField {
  name: string;
  label: string;
  type?: string | null;
  type_name?: string | null;
  required?: boolean;
  options?: unknown;
  validation?: unknown;
  dependency?: unknown;
  fields?: CheckField[];
}

interface CheckSection {
  section_name: string;
  dependency?: unknown;
  fields: CheckField[];
}

export interface FormIssue {
  section: string;
  field: string | null;
  message: string;
}

const CHOICE = new Set(['checkbox', 'radio', 'select']);
const RANGES: Array<[string, string, string]> = [
  ['minLength', 'maxLength', 'length'],
  ['min', 'max', 'value'],
  ['minDate', 'maxDate', 'date'],
  ['minTime', 'maxTime', 'time'],
  ['minSelection', 'maxSelection', 'number of selections'],
];

const parse = (raw: unknown): unknown => {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/** Conditions of a rule that is switched on. */
const activeConditions = (raw: unknown): Array<{ sectionName: string; fieldName: string }> => {
  const rule = parse(raw) as { enabled?: boolean; conditions?: unknown } | null;
  if (!rule || typeof rule !== 'object' || !rule.enabled || !Array.isArray(rule.conditions)) return [];
  return rule.conditions as Array<{ sectionName: string; fieldName: string }>;
};

const hasOptions = (f: CheckField) => Array.isArray(f.options) && f.options.length > 0;

export const checkForm = (sections: CheckSection[]): FormIssue[] => {
  const issues: FormIssue[] = [];
  const add = (section: string, field: string | null, message: string) =>
    issues.push({ section, field, message });

  if (!sections.some((s) => s.fields.length > 0)) {
    add(sections[0]?.section_name ?? '', null, 'Add at least one field.');
    return issues;
  }

  // Reading order: a rule may only look at fields that come before it.
  const at = new Map<string, number>();
  const sectionNames = new Set(sections.map((s) => s.section_name));
  const byName = new Map<string, number>();
  let n = 0;
  for (const s of sections)
    for (const f of s.fields) {
      const key = `${s.section_name}\u0000${f.name}`;
      if (!at.has(key)) at.set(key, n);
      if (!byName.has(f.name)) byName.set(f.name, n);
      n += 1;
    }
  const positionOf = (c: { sectionName: string; fieldName: string }) =>
    at.get(`${c.sectionName}\u0000${c.fieldName}`) ??
    // Filling a form tolerates a rule that names a renamed section; so do we.
    (sectionNames.has(c.sectionName) ? undefined : byName.get(c.fieldName));

  const checkRule = (raw: unknown, before: number, section: string, field: string | null, what: string) => {
    for (const c of activeConditions(raw)) {
      const p = positionOf(c);
      if (p === undefined) add(section, field, `The visibility rule of ${what} uses a field that no longer exists.`);
      else if (p >= before) add(section, field, `The visibility rule of ${what} uses a field that comes later in the form.`);
    }
  };

  const seenSections = new Set<string>();
  n = 0;
  for (const s of sections) {
    const name = s.section_name.trim();
    if (!name) add(s.section_name, null, 'A section has no name.');
    else if (seenSections.has(name)) add(s.section_name, null, `Two sections are called "${name}".`);
    seenSections.add(name);
    checkRule(s.dependency, n, s.section_name, null, `section "${name}"`);

    const seenFields = new Set<string>();
    for (const f of s.fields) {
      const label = f.label.trim();
      const shown = label || f.name;
      const type = f.type ?? f.type_name ?? '';
      const fail = (message: string) => add(s.section_name, f.name, message);
      if (!label) fail(`A field in "${name}" has no label.`);
      if (!f.name.trim()) fail(`"${shown}" has no key.`);
      else if (seenFields.has(f.name)) fail(`Two fields in "${name}" share the key "${f.name}".`);
      seenFields.add(f.name);
      if (CHOICE.has(type) && !hasOptions(f)) fail(`"${shown}" has no options to choose from.`);
      // Filling a form cannot capture one yet, so it could never be submitted.
      if (type === 'signature' && f.required) fail(`"${shown}" is a required signature, which cannot be filled in yet.`);
      if (type === 'table') {
        const columns = f.fields ?? [];
        if (columns.length === 0) fail(`Table "${shown}" has no columns.`);
        const seenColumns = new Set<string>();
        for (const c of columns) {
          if (!c.label.trim()) fail(`A column of table "${shown}" has no label.`);
          if (!c.name.trim()) fail(`Column "${c.label}" of table "${shown}" has no key.`);
          else if (seenColumns.has(c.name)) fail(`Two columns of table "${shown}" share the key "${c.name}".`);
          seenColumns.add(c.name);
          // A column checkbox is a single tick, so it needs no options.
          if ((c.type === 'select' || c.type === 'radio') && !hasOptions(c)) {
            fail(`Column "${c.label}" of table "${shown}" has no options to choose from.`);
          }
        }
      }
      const rules = (parse(f.validation) ?? {}) as Record<string, string | number | undefined>;
      for (const [lo, hi, word] of RANGES) {
        const a = rules[lo];
        const b = rules[hi];
        if (a !== undefined && a !== null && b !== undefined && b !== null && a > b) {
          fail(`The smallest ${word} of "${shown}" is above the largest.`);
        }
      }
      if (typeof rules.pattern === 'string' && rules.pattern) {
        try {
          new RegExp(rules.pattern);
        } catch {
          fail(`The pattern of "${shown}" is not valid.`);
        }
      }
      checkRule(f.dependency, n, s.section_name, f.name, `"${shown}"`);
      n += 1;
    }
  }
  return issues;
};
