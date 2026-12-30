/** Rules for "Choose a path": one row per path, exactly one "Otherwise". */
import { useMemo } from 'react';
import { useQueries } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Input, Select } from '@/components/ui';
import type { FormDetailResponse, FormFieldDef, FormSectionDef } from '@/features/forms/types';
import { usePriorities, useSeverities } from '@/lib/api/workflowLookups';
import type { StageNodeData } from '../builder.types';
import {
  formatCondition,
  isOtherwise,
  OPERATORS,
  parseCondition,
  VARIABLE_KEY,
  variableWord,
  type Condition,
  type ConditionOp,
} from '../lib/conditions';
import type { Graph } from '../lib/graphOps';
import { moveItem } from '../lib/actions';
import { Field, SortableList } from './parts';

export interface VariableOption {
  value: string;
  label: string;
  group: string;
  choices?: string[];
}

/** Ids of every node that comes before `id`. */
const upstream = (g: Graph, id: string): Set<string> => {
  const seen = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of g.edges)
      if (e.target === cur && !seen.has(e.source)) {
        seen.add(e.source);
        queue.push(e.source);
      }
  }
  return seen;
};

/** What a rule can look at: ticket details, and answers from earlier forms. */
export function useVariables(g: Graph, decisionId: string | null): VariableOption[] {
  const { data: priorities } = usePriorities();
  const { data: severities } = useSeverities();
  const formIds = useMemo(() => {
    if (!decisionId) return [];
    const before = upstream(g, decisionId);
    return [
      ...new Set(
        g.nodes
          .filter((n) => n.type === 'stage' && before.has(n.id))
          .flatMap((n) => ((n.data as StageNodeData).formBindings ?? []).map((b) => b.formId)),
      ),
    ];
  }, [g, decisionId]);
  const forms = useQueries({
    // Same key and result as useFormDetail, so the cache is shared.
    queries: formIds.map((id) => ({
      queryKey: ['form', id],
      queryFn: async () => {
        const r = await api.get(`/forms/form/fields/get/${id}/`);
        return (r.data?.data ?? r.data) as FormDetailResponse;
      },
    })),
  });

  const names = (list: { name: string }[] | undefined) => list?.map((x) => x.name);
  const base: VariableOption[] = [
    { value: 'priority', label: 'Priority', group: 'Ticket', choices: names(priorities) },
    { value: 'severity', label: 'Severity', group: 'Ticket', choices: names(severities) },
    { value: 'classification', label: 'Classification', group: 'Ticket' },
    { value: 'department', label: 'Department', group: 'Ticket' },
  ];
  const seen = new Set<string>();
  const answers = forms.flatMap((q) => {
    const sections = (q.data?.draft_data as { sections?: FormSectionDef[] } | undefined)?.sections ?? [];
    const title = q.data?.form_details?.title ?? 'Form';
    return sections
      .flatMap((s) => s.fields ?? [])
      // Tables hold many answers, and the server cannot read odd field keys.
      .filter((f: FormFieldDef) => !f.fields?.length && VARIABLE_KEY.test(f.name) && !seen.has(f.name) && seen.add(f.name))
      .map((f) => ({
        value: `form.${f.name}`,
        label: f.label || f.name,
        group: `Form: ${title}`,
        choices: f.options?.length ? f.options.map((o) => String(o.value)) : undefined,
      }));
  });
  return [...base, ...answers];
}

export const variableLabels = (options: VariableOption[]): Record<string, string> =>
  Object.fromEntries(options.map((o) => [o.value, o.label]));

const CUSTOM = 'customFields.';

export default function PathEditor({
  graph,
  decisionId,
  onChange,
}: {
  graph: Graph;
  decisionId: string;
  onChange: (update: (g: Graph) => Graph, key?: string) => void;
}) {
  const variables = useVariables(graph, decisionId);
  const paths = graph.edges
    .filter((e) => e.source === decisionId)
    .sort((a, b) => (a.data?.order ?? 0) - (b.data?.order ?? 0));
  const target = (id: string) => graph.nodes.find((n) => n.id === id)?.data.label || 'Unnamed';

  const setCondition = (edgeId: string, condition: string | undefined, key?: string) =>
    onChange(
      (g) => ({
        ...g,
        edges: g.edges.map((e) => {
          if (e.id === edgeId) return { ...e, data: { ...e.data, condition } };
          // Only one path can be "Otherwise": the old one becomes a rule.
          if (condition === undefined && e.source === decisionId && isOtherwise(e.data?.condition))
            return { ...e, data: { ...e.data, condition: "${priority} == ''" } };
          return e;
        }),
      }),
      key,
    );

  const reorder = (from: number, to: number) => {
    const order = new Map(moveItem(paths, from, to).map((e, i) => [e.id, i]));
    onChange((g) => ({
      ...g,
      edges: g.edges.map((e) => (order.has(e.id) ? { ...e, data: { ...e.data, order: order.get(e.id) } } : e)),
    }));
  };

  if (paths.length === 0)
    return <p className="text-sm text-gray-600">Add at least two paths below.</p>;

  return (
    <SortableList
      items={paths}
      keyOf={(e) => e.id}
      nameOf={(e) => `path to ${target(e.target)}`}
      onMove={reorder}
    >
      {(e) => {
        const name = target(e.target);
        const otherwise = isOtherwise(e.data?.condition);
        const c: Condition = parseCondition(e.data?.condition) ?? { variable: 'priority', op: '==', value: '' };
        const set = (patch: Partial<Condition>, key?: string) =>
          setCondition(e.id, formatCondition({ ...c, ...patch }), key);
        const custom = c.variable.startsWith(CUSTOM);
        const known = variables.find((v) => v.value === c.variable);
        return (
          <div className="space-y-2">
            <div className="text-sm font-medium text-gray-900">Go to {name}</div>
            <Select
              aria-label={`When to go to ${name}`}
              value={otherwise ? 'otherwise' : 'rule'}
              onChange={(ev) =>
                setCondition(e.id, ev.target.value === 'otherwise' ? undefined : "${priority} == ''")
              }
              options={[
                { value: 'rule', label: 'When…' },
                { value: 'otherwise', label: 'Otherwise (no rule matches)' },
              ]}
            />
            {!otherwise && (
              <>
                <Select
                  aria-label="What to check"
                  value={custom ? CUSTOM : c.variable}
                  onChange={(ev) => set({ variable: ev.target.value, value: '' })}
                  options={[
                    ...variables.map((v) => ({
                      value: v.value,
                      label: v.group === 'Ticket' ? v.label : `${v.label} (${v.group})`,
                    })),
                    { value: CUSTOM, label: 'Other ticket field…' },
                    ...(!known && !custom
                      ? [{ value: c.variable, label: `${variableWord(c.variable)} (not available here)` }]
                      : []),
                  ]}
                />
                {custom && (
                  <Field label="Field key">
                    <Input
                      aria-label="Field key"
                      value={c.variable.slice(CUSTOM.length)}
                      placeholder="for example batch_number"
                      onChange={(ev) =>
                        set({ variable: CUSTOM + ev.target.value.replace(/[^a-zA-Z0-9_]/g, '') }, `var-${e.id}`)
                      }
                    />
                  </Field>
                )}
                <div className="flex gap-2">
                  <Select
                    aria-label="Comparison"
                    value={c.op}
                    onChange={(ev) => set({ op: ev.target.value as ConditionOp })}
                    options={OPERATORS.map((o) => ({ value: o.value, label: o.label }))}
                  />
                  {known?.choices?.length ? (
                    <Select
                      aria-label="Value"
                      value={c.value}
                      placeholder="Choose"
                      onChange={(ev) => set({ value: ev.target.value })}
                      options={[
                        ...known.choices.map((v) => ({ value: v, label: v })),
                        ...(c.value && !known.choices.includes(c.value) ? [{ value: c.value, label: c.value }] : []),
                      ]}
                    />
                  ) : (
                    <Input
                      aria-label="Value"
                      placeholder="Value"
                      value={c.value}
                      onChange={(ev) => set({ value: ev.target.value }, `val-${e.id}`)}
                    />
                  )}
                </div>
              </>
            )}
          </div>
        );
      }}
    </SortableList>
  );
}
