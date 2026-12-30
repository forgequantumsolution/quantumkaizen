import { useEffect, useState } from 'react';
import { Input, Select, Tabs } from 'antd';
import { ArrowDown, ArrowUp, Copy, Trash2, X } from 'lucide-react';
import { Modal } from '@/components/ui';
import { Button } from '@/components/ui/Button';
import { Field, IconButton, Toggle } from '@/features/workflows/builder/inspector/parts';
import { cn } from '@/lib/utils';
import DependencyEditor, { type ParentField } from '../components/DependencyEditor';
import OptionsEditor from '../components/OptionsEditor';
import TableColumnsEditor from '../components/TableColumnsEditor';
import ValidationEditor from '../components/ValidationEditor';
import FieldRenderer from '../FieldRenderer';
import { fieldIsTable, fieldUsesOptions } from '../fieldCatalog';
import * as F from '../lib/formOps';
import type { FormIssue } from '../lib/formChecks';
import type { ValidationRules } from '../lib/validation';
import type { FieldType } from '../types';
import { offeredTypes, typeLabel } from './FieldPalette';
import FormDetails from './FormDetails';

type Commit = (update: (d: F.FormDoc) => F.FormDoc, key?: string) => void;

const WIDTHS = [
  { value: '25', label: '¼' },
  { value: '33', label: '⅓' },
  { value: '50', label: '½' },
  { value: '66', label: '⅔' },
  { value: '75', label: '¾' },
  { value: '100', label: 'Full' },
];
const TAKES_PLACEHOLDER = new Set(['text', 'textarea', 'number', 'richtext']);

/**
 * A text that other parts of the form refer to by its exact value. It is stored
 * when the user is done, not letter by letter, and only if nobody else has it.
 */
function NameInput({
  label,
  value,
  taken,
  clean = (s) => s,
  onSave,
}: {
  label: string;
  value: string;
  taken: string[];
  clean?: (s: string) => string;
  onSave: (v: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const next = clean(text).trim();
  const problem = !next ? 'This cannot be empty.' : next !== value && taken.includes(next) ? 'This name is already used.' : null;
  const done = () => {
    if (problem) setText(value);
    else if (next !== value) onSave(next);
    else setText(value);
  };
  return (
    <Field label={label}>
      <Input
        aria-label={label}
        value={text}
        status={problem ? 'error' : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={done}
        onPressEnter={done}
      />
      {problem && <span className="mt-1 block text-xs text-red-700">{problem}</span>}
    </Field>
  );
}

const parentsOf = (doc: F.FormDoc, target: NonNullable<F.Selection>): ParentField[] =>
  F.fieldsBefore(doc, target).map(({ section, field }) => ({
    sectionName: section.section_name,
    fieldName: field.name,
    label: field.label,
    type: field.type ?? '',
    options: field.options,
  }));

function Problems({ issues, onRemoveRule }: { issues: FormIssue[]; onRemoveRule: () => void }) {
  if (issues.length === 0) return null;
  return (
    <ul className="mb-4 space-y-1.5">
      {issues.map((i) => (
        <li
          key={i.id}
          className={cn(
            'rounded-lg border px-3 py-2 text-sm',
            i.severity === 'error' ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-900',
          )}
        >
          {i.message}
          {i.brokenRule && (
            <button type="button" className="ml-2 font-medium underline" onClick={onRemoveRule}>
              Remove rule
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function FieldSettings({ doc, id, types, commit, issues }: { doc: F.FormDoc; id: string; types: FieldType[]; commit: Commit; issues: FormIssue[] }) {
  const [tableOpen, setTableOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const at = F.findField(doc, id);
  if (!at) return null;
  const { field, section } = at;
  const set = (patch: Partial<F.Field>, key?: string) => commit((d) => F.updateField(d, id, patch), key && `${key}:${id}`);
  const rows = Array.isArray(field.value) ? field.value.length : 0;
  const offered = offeredTypes(types);
  const current = types.find((t) => t.name === field.type);
  const typeOptions = (current && !offered.includes(current) ? [current, ...offered] : offered).map((t) => ({
    value: t.name,
    label: typeLabel(t),
  }));

  const general = (
    <div className="space-y-4">
      <Field label="Label">
        <Input.TextArea
          aria-label="Label"
          autoSize={{ minRows: 1, maxRows: 5 }}
          value={field.label}
          status={field.label.trim() ? undefined : 'error'}
          onChange={(e) => set({ label: e.target.value.replace(/\n/g, ' ') }, 'label')}
        />
      </Field>
      <Toggle label="Required" checked={!!field.required} onChange={(required) => set({ required })} />
      <Field label="Type">
        <Select
          aria-label="Type"
          className="w-full"
          showSearch
          optionFilterProp="label"
          value={field.type ?? undefined}
          options={typeOptions}
          onChange={(name) => {
            const next = types.find((t) => t.name === name);
            if (next) commit((d) => F.changeFieldType(d, id, next));
          }}
        />
      </Field>
      {fieldUsesOptions(field.type) && (
        <Field label="Options">
          <OptionsEditor value={field.options ?? []} onChange={(options) => set({ options }, 'options')} />
        </Field>
      )}
      {fieldIsTable(field.type) && (
        <Field label="Columns">
          <p className="mb-2 text-sm text-gray-800">
            {field.fields?.map((c) => c.label).join(', ') || 'None yet'}
            {rows > 0 && `. ${rows} ready-made ${rows === 1 ? 'row' : 'rows'}.`}
          </p>
          <Button variant="outline" size="sm" onClick={() => setTableOpen(true)}>
            Edit columns and rows
          </Button>
        </Field>
      )}
      <Field label="Width">
        <div role="group" aria-label="Width" className="grid grid-cols-6 rounded-lg border border-gray-300 overflow-hidden">
          {WIDTHS.map((w) => {
            const on = (field.width ?? '100') === w.value;
            return (
              <button
                key={w.value}
                type="button"
                aria-pressed={on}
                aria-label={w.value === '100' ? 'Full width' : `${w.value}% wide`}
                onClick={() => set({ width: w.value })}
                className={cn(
                  'py-1.5 text-sm border-r border-gray-200 last:border-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold-500',
                  on ? 'bg-gold-100 font-semibold text-gray-900' : 'text-gray-700 hover:bg-gray-50',
                )}
              >
                {w.label}
              </button>
            );
          })}
        </div>
      </Field>
      <Field label="Help text">
        <Input.TextArea
          aria-label="Help text"
          maxLength={1000}
          autoSize={{ minRows: 1, maxRows: 5 }}
          placeholder="Shown under the field"
          value={field.helpText ?? ''}
          onChange={(e) => set({ helpText: e.target.value || null }, 'help')}
        />
      </Field>
      {TAKES_PLACEHOLDER.has(field.type ?? '') && (
        <Field label="Example inside the empty field">
          <Input
            aria-label="Example inside the empty field"
            maxLength={255}
            placeholder="e.g. B-2026-0142"
            value={field.placeholder ?? ''}
            onChange={(e) => set({ placeholder: e.target.value || null }, 'placeholder')}
          />
        </Field>
      )}
      <div>
        <button
          type="button"
          aria-expanded={advanced}
          onClick={() => setAdvanced(!advanced)}
          className="text-xs font-medium text-gray-700 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500"
        >
          {advanced ? 'Hide key' : 'Show key'}
        </button>
        {advanced && (
          <div className="mt-2">
            <NameInput
              label="Key used to store the answer"
              value={field.name}
              taken={section.fields.filter((f) => f !== field).map((f) => f.name)}
              clean={(s) => s.replace(/[^a-zA-Z0-9_]/g, '_')}
              onSave={(name) => set({ name })}
            />
          </div>
        )}
      </div>
      <Modal isOpen={tableOpen} onClose={() => setTableOpen(false)} size="xl" title={`Table: ${field.label || field.name}`} footer={<Button onClick={() => setTableOpen(false)}>Done</Button>}>
        <div className="space-y-6">
          <TableColumnsEditor columns={field.fields ?? []} onChange={(fields) => set({ fields }, 'columns')} />
          {!!field.fields?.length && (
            <section>
              <h4 className="text-sm font-semibold text-gray-900">Ready-made rows</h4>
              <p className="mb-2 text-xs text-gray-600">These are filled in when someone opens the form.</p>
              <FieldRenderer field={field} value={field.value} onChange={(value) => set({ value }, 'rows')} />
            </section>
          )}
        </div>
      </Modal>
    </div>
  );

  const target = { kind: 'field', id } as const;
  return (
    <>
      <Problems issues={issues} onRemoveRule={() => commit((d) => F.removeRule(d, target))} />
      <Tabs
        size="small"
        items={[
          { key: 'general', label: 'General', children: general },
          {
            key: 'rules',
            label: 'Rules',
            children: (
              <ValidationEditor
                type={field.type ?? ''}
                value={(field.validation ?? {}) as ValidationRules}
                onChange={(validation) => set({ validation }, 'rules')}
              />
            ),
          },
          {
            key: 'visibility',
            label: 'Visibility',
            children: (
              <DependencyEditor
                rule={F.ruleOf(field)}
                parents={parentsOf(doc, target)}
                onChange={(dependency) => set({ dependency }, 'visibility')}
              />
            ),
          },
        ]}
      />
    </>
  );
}

function SectionSettings({ doc, id, commit, issues }: { doc: F.FormDoc; id: string; commit: Commit; issues: FormIssue[] }) {
  const at = F.findSection(doc, id);
  if (!at) return null;
  const { section } = at;
  const target = { kind: 'section', id } as const;
  return (
    <div className="space-y-4">
      <Problems issues={issues} onRemoveRule={() => commit((d) => F.removeRule(d, target))} />
      <NameInput
        label="Section name"
        value={section.section_name}
        taken={doc.sections.filter((s) => s !== section).map((s) => s.section_name.trim())}
        onSave={(section_name) => commit((d) => F.updateSection(d, id, { section_name }))}
      />
      <Field label="Description">
        <Input.TextArea
          aria-label="Description"
          maxLength={1000}
          autoSize={{ minRows: 2, maxRows: 6 }}
          placeholder="Shown under the section name"
          value={section.description ?? ''}
          onChange={(e) => commit((d) => F.updateSection(d, id, { description: e.target.value || null }), `desc:${id}`)}
        />
      </Field>
      <div>
        <h3 className="mb-2 text-sm font-semibold text-gray-900">Visibility</h3>
        <DependencyEditor
          scopeLabel="section"
          rule={F.ruleOf(section)}
          parents={parentsOf(doc, target)}
          onChange={(dependency) => commit((d) => F.updateSection(d, id, { dependency }), `visibility:${id}`)}
        />
      </div>
    </div>
  );
}

export type ItemCommand = 'up' | 'down' | 'duplicate' | 'delete';

export default function PropertiesPanel({
  doc,
  noun,
  selection,
  types,
  issues,
  commit,
  onCommand,
  onClose,
}: {
  doc: F.FormDoc;
  noun: string;
  selection: F.Selection;
  types: FieldType[];
  issues: FormIssue[];
  commit: Commit;
  onCommand: (target: NonNullable<F.Selection>, command: ItemCommand) => void;
  onClose: () => void;
}) {
  const mine = issues.filter((i) => i.target && selection && i.target.id === selection.id);
  const heading = !selection ? `About this ${noun}` : selection.kind === 'field' ? 'Field' : 'Section';
  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center gap-0.5 border-b border-gray-200 px-4 py-2 min-h-[45px]">
        <h2 className="flex-1 text-sm font-semibold text-gray-900">{heading}</h2>
        {selection && (
          <>
            <IconButton label="Move up" onClick={() => onCommand(selection, 'up')}>
              <ArrowUp size={15} />
            </IconButton>
            <IconButton label="Move down" onClick={() => onCommand(selection, 'down')}>
              <ArrowDown size={15} />
            </IconButton>
            <IconButton label="Duplicate" onClick={() => onCommand(selection, 'duplicate')}>
              <Copy size={15} />
            </IconButton>
            <IconButton label="Delete" danger onClick={() => onCommand(selection, 'delete')}>
              <Trash2 size={15} />
            </IconButton>
          </>
        )}
        {selection && (
          <IconButton label="Close" onClick={onClose}>
            <X size={16} />
          </IconButton>
        )}
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        {!selection && (
          <FormDetails value={doc} noun={noun} onChange={(patch) => commit((d) => ({ ...d, ...patch }), 'details')} />
        )}
        {selection?.kind === 'field' && (
          <FieldSettings key={selection.id} doc={doc} id={selection.id} types={types} commit={commit} issues={mine} />
        )}
        {selection?.kind === 'section' && (
          <SectionSettings key={selection.id} doc={doc} id={selection.id} commit={commit} issues={mine} />
        )}
      </div>
    </div>
  );
}
