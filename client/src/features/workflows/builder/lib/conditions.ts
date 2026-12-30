/** Conditions on "Choose a path": `${variable} == 'value'`. */
export type ConditionOp = '==' | '!=' | '>' | '<' | '>=' | '<=';

export interface Condition {
  variable: string;
  op: ConditionOp;
  value: string;
}

export const OPERATORS: { value: ConditionOp; label: string }[] = [
  { value: '==', label: 'is' },
  { value: '!=', label: 'is not' },
  { value: '>', label: 'is more than' },
  { value: '>=', label: 'is at least' },
  { value: '<', label: 'is less than' },
  { value: '<=', label: 'is at most' },
];

/** Names the server can read inside `${…}`. */
export const VARIABLE_KEY = /^[a-zA-Z0-9_]+$/;

const EXPR = /^\s*\$\{([a-zA-Z0-9_.]+)\}\s*(==|!=|>=|<=|>|<)\s*(.*?)\s*$/;

export const isOtherwise = (expr: string | null | undefined): boolean => !expr?.trim();

export const parseCondition = (expr: string | null | undefined): Condition | null => {
  const m = expr?.match(EXPR);
  if (!m) return null;
  const raw = m[3]!;
  const quoted = raw.length >= 2 && /^(['"]).*\1$/.test(raw);
  return { variable: m[1]!, op: m[2] as ConditionOp, value: quoted ? raw.slice(1, -1) : raw };
};

export const formatCondition = (c: Condition): string => {
  // Not trimmed: this runs on every keystroke, and "Batch " may become "Batch 7".
  const v = c.value;
  const isNumber = v !== '' && v === v.trim() && Number.isFinite(Number(v));
  // Comparisons need a number; equality on text is always quoted so a value
  // such as "true" or "10 kg" is not read as something else.
  const bare = isNumber || v === 'true' || v === 'false';
  return `\${${c.variable}} ${c.op} ${bare ? v : `'${v}'`}`;
};

const NUMERIC: ConditionOp[] = ['>', '<', '>=', '<='];

/** What is wrong with a condition, in plain words, or null when it is fine. */
export const conditionProblem = (expr: string): string | null => {
  const c = parseCondition(expr);
  if (!c) return 'the rule is not complete';
  if (!c.value.trim()) return 'the rule has no value';
  if (NUMERIC.includes(c.op) && !Number.isFinite(Number(c.value)))
    return 'more than / less than needs a number';
  return null;
};

const VARIABLE_WORD: Record<string, string> = {
  priority: 'Priority',
  severity: 'Severity',
  classification: 'Classification',
  department: 'Department',
};

export const variableWord = (v: string, labels: Record<string, string> = {}): string =>
  labels[v] ?? VARIABLE_WORD[v] ?? v.replace(/^(customFields|form)\./, '').replace(/_/g, ' ');

export const describeCondition = (
  expr: string | null | undefined,
  labels: Record<string, string> = {},
): string => {
  if (isOtherwise(expr)) return 'Otherwise';
  const c = parseCondition(expr);
  if (!c) return 'Rule not complete';
  const op = OPERATORS.find((o) => o.value === c.op)!.label;
  return `${variableWord(c.variable, labels)} ${op} ${c.value || '…'}`;
};

export const evaluateCondition = (
  expr: string | null | undefined,
  answers: Record<string, string>,
): boolean => {
  if (isOtherwise(expr)) return true;
  const c = parseCondition(expr);
  if (!c) return false;
  const actual = answers[c.variable] ?? '';
  if (c.op === '==') return actual === c.value;
  if (c.op === '!=') return actual !== c.value;
  const a = Number(actual);
  const b = Number(c.value);
  if (actual.trim() === '' || Number.isNaN(a) || Number.isNaN(b)) return false;
  if (c.op === '>') return a > b;
  if (c.op === '<') return a < b;
  if (c.op === '>=') return a >= b;
  return a <= b;
};
