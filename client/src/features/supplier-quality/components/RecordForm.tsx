// One small form dialog for the simple records of a supplier (site, contact,
// material, certificate, agreement), driven by a list of fields, so each of
// those does not carry its own copy of the same modal.
import { useState, type ReactNode } from 'react';
import { Input, Modal, Select, Switch } from 'antd';
import { errorText } from '../api';
import { Labelled } from './shared';

export interface FieldDef {
  name: string; label: string;
  type?: 'text' | 'textarea' | 'date' | 'email' | 'select' | 'switch';
  options?: { value: string; label: string }[];
  required?: boolean; wide?: boolean; hint?: string; max?: number; placeholder?: string;
  /** Shown only when this returns true for the current values. */
  when?: (v: Values) => boolean;
}
export type Values = Record<string, string | boolean | undefined | null>;

/** Empty strings become null and dates stay as yyyy-mm-dd, which the server reads. */
const clean = (fields: FieldDef[], v: Values) =>
  Object.fromEntries(fields.filter((f) => !f.when || f.when(v)).map((f) => {
    const x = v[f.name];
    return [f.name, typeof x === 'string' ? x.trim() || null : x ?? (f.type === 'switch' ? false : null)];
  }));

export default function RecordForm({ title, okText = 'Save', fields, initial, busy, error, intro, onSubmit, onClose }: {
  title: string; okText?: string; fields: FieldDef[]; initial: Values; busy: boolean; error?: unknown; intro?: ReactNode;
  onSubmit: (body: Record<string, unknown>) => void; onClose: () => void;
}) {
  const [v, setV] = useState<Values>(initial);
  const set = (k: string, value: string | boolean | undefined) => setV((p) => ({ ...p, [k]: value }));
  const shown = fields.filter((f) => !f.when || f.when(v));
  const ready = shown.every((f) => !f.required || (typeof v[f.name] === 'string' ? (v[f.name] as string).trim().length > 0 : v[f.name] != null));
  return (
    <Modal open width={640} title={title} okText={okText} onCancel={onClose} onOk={() => onSubmit(clean(fields, v))} okButtonProps={{ disabled: !ready, loading: busy }} destroyOnHidden maskClosable={false}>
      {intro && <p className="pt-1 text-sm text-gray-700">{intro}</p>}
      <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
        {shown.map((f) => {
          const value = v[f.name];
          const text = typeof value === 'string' ? value : '';
          return (
            <Labelled key={f.name} label={f.required ? f.label : `${f.label} (optional)`} hint={f.hint} className={f.wide || f.type === 'textarea' ? 'sm:col-span-2' : undefined}>
              {f.type === 'select' ? <Select className="w-full" allowClear={!f.required} showSearch optionFilterProp="label" placeholder={f.placeholder} value={text || undefined} onChange={(x) => set(f.name, x)} options={f.options} />
                : f.type === 'switch' ? <Switch checked={!!value} onChange={(x) => set(f.name, x)} />
                : f.type === 'textarea' ? <Input.TextArea rows={2} maxLength={f.max ?? 2000} placeholder={f.placeholder} value={text} onChange={(e) => set(f.name, e.target.value)} />
                : <Input type={f.type === 'date' ? 'date' : f.type === 'email' ? 'email' : 'text'} maxLength={f.max ?? 200} placeholder={f.placeholder} value={text} onChange={(e) => set(f.name, e.target.value)} />}
            </Labelled>
          );
        })}
        {error ? <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800 sm:col-span-2">{errorText(error)}</p> : null}
      </div>
    </Modal>
  );
}
