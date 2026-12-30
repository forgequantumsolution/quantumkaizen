/**
 * Decision layer — evaluates the condition on a path out of a decision step.
 *
 * The expression language is one comparison:
 *   ${variable} == 'value'      also != > < >= <=
 *   ${variable}                 (true when the variable has a value)
 *
 * Variables:
 *   priority, severity, classification, department   the ticket's own fields, by name
 *   customFields.<key>                               the ticket's custom fields
 *   form.<fieldName>                                 the latest submitted answer to that form field
 *
 * An expression that cannot be read is FALSE. It used to be true, which sent
 * the ticket silently down a misconfigured path; now it falls to the path
 * marked "otherwise", or stops with an error when there is none.
 */
export interface ConditionVars {
  priority?: string | null;
  severity?: string | null;
  classification?: string | null;
  department?: string | null;
  customFields?: Record<string, unknown> | null;
  form?: Record<string, unknown> | null;
}

const EXPR_RE = /^\s*\$\{([^}]+)\}\s*(?:(==|!=|>=|<=|>|<)\s*(.+?))?\s*$/s;

const TOP_LEVEL = ['priority', 'severity', 'classification', 'department'] as const;

const resolveVar = (path: string, vars: ConditionVars): unknown => {
  if ((TOP_LEVEL as readonly string[]).includes(path)) return vars[path as (typeof TOP_LEVEL)[number]] ?? null;
  const dot = path.indexOf('.');
  if (dot === -1) return undefined;
  const root = path.slice(0, dot);
  const rest = path.slice(dot + 1);
  const source = root === 'customFields' ? vars.customFields : root === 'form' ? vars.form : null;
  if (!source) return undefined;
  // A key may itself contain a dot, so the whole remainder is tried first.
  if (rest in source) return source[rest];
  let cur: unknown = source;
  for (const seg of rest.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
};

const parseLiteral = (raw: string): unknown => {
  const t = raw.trim();
  if (t.length >= 2 && ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"')))) return t.slice(1, -1);
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t === 'null') return null;
  const n = Number(t);
  return Number.isNaN(n) ? t : n;
};

/** Forms store numbers as text, so "10" and 10 must compare as numbers. */
const toNumber = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

const sameValue = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a)) return a.some((x) => sameValue(x, b)); // multi-select: "contains"
  if (a === null || a === undefined || a === '') return b === null || b === '';
  if (b === null || b === undefined) return false;
  const [na, nb] = [toNumber(a), toNumber(b)];
  if (na !== null && nb !== null) return na === nb;
  if (typeof a === 'object' && 'value' in (a as object)) return sameValue((a as { value: unknown }).value, b);
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
};

export const hasCondition = (expr: string | null | undefined): boolean => !!expr && expr.trim() !== '';

/** Can the expression be read at all? Used when a workflow is published. */
export const isReadableCondition = (expr: string): boolean => {
  const m = EXPR_RE.exec(expr);
  if (!m) return false;
  const path = m[1]!.trim();
  return (TOP_LEVEL as readonly string[]).includes(path) || /^(customFields|form)\..+/.test(path);
};

export const evaluateCondition = (expr: string | null | undefined, vars: ConditionVars): boolean => {
  if (!hasCondition(expr)) return true;
  const m = EXPR_RE.exec(expr!);
  if (!m) return false;
  const value = resolveVar(m[1]!.trim(), vars);
  const op = m[2];
  if (!op) return Array.isArray(value) ? value.length > 0 : Boolean(value);

  const rhs = parseLiteral(m[3] ?? '');
  if (op === '==') return sameValue(value, rhs);
  if (op === '!=') return !sameValue(value, rhs);
  const [l, r] = [toNumber(value), toNumber(rhs)];
  if (l === null || r === null) return false;
  if (op === '>') return l > r;
  if (op === '<') return l < r;
  if (op === '>=') return l >= r;
  return l <= r;
};
