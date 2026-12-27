// Document types: the master a new document takes its number, review period,
// approver roles, training requirement and template from.
import { useRef, useState } from 'react';
import { App, Button, Input, InputNumber, Modal, Segmented, Select, Spin, Switch, Table } from 'antd';
import { Plus, Upload } from 'lucide-react';
import { useHasPermission } from '@/stores/authStore';
import { useRoleDirectory } from '@/features/admin/roles/hooks';
import { DOC_TYPE_LABELS, type DocumentType } from '@/lib/api/dms';
import { fetchDocType, useDocTypes, useSaveDocType, errorText, type DocTypeBody, type DocTypeConfig } from '../api';
import RichTextEditor from '../RichTextEditor';
import { Card, Empty, Field, PanelState, Tag } from './shared';

const MAX_FILE = 8 * 1024 * 1024;

export default function DocumentTypesPanel() {
  const { message } = App.useApp();
  const canManage = useHasPermission('document.type.manage');
  const { data, isLoading, error, refetch } = useDocTypes(true);
  const rows = data?.items ?? [];
  const [form, setForm] = useState<{ editing?: DocTypeConfig } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  // The list leaves the template out (it can be a large file); read the whole type before editing it.
  const edit = async (t: DocTypeConfig) => {
    setOpening(t.id);
    try { setForm({ editing: await fetchDocType(t.id) }); }
    catch (e) { message.error(errorText(e)); }
    finally { setOpening(null); }
  };
  const newButton = canManage && <Button type="primary" icon={<Plus size={14} />} onClick={() => setForm({})}>New document type</Button>;

  return (
    <>
      <Card title="Document types" sub="A new document takes its number, review period, approvers, training requirement and template from its type." flush actions={newButton}>
        {isLoading || error ? <PanelState loading={isLoading} error={error} onRetry={() => refetch()} /> : rows.length === 0 ? (
          <Empty title="No document types yet" hint="Without a type, documents are numbered DOC-year-number and reviewed every 365 days. Add a type for each kind of controlled document, for example SOP or Specification." action={newButton} />
        ) : (
          <Table<DocTypeConfig>
            size="small" rowKey="id" dataSource={rows} pagination={false} scroll={{ x: 960 }}
            onRow={(t) => (canManage ? { onClick: () => edit(t), style: { cursor: 'pointer' } } : {})}
            columns={[
              { title: 'Code', dataIndex: 'code', width: 110, render: (v: string, t) => <span className="font-mono font-semibold text-gray-900">{v}{opening === t.id && <Spin size="small" className="ml-2" />}</span> },
              { title: 'Name', dataIndex: 'name', ellipsis: true },
              { title: 'Filed under', width: 150, render: (_, t) => DOC_TYPE_LABELS[t.category] ?? t.category },
              { title: 'Numbering', width: 160, render: (_, t) => <span className="font-mono text-[12px]">{t.number_example}</span> },
              { title: 'Review every', width: 120, render: (_, t) => `${t.review_period_days} days` },
              { title: 'Approver roles', width: 200, render: (_, t) => (t.approver_roles.length ? t.approver_roles.map((r) => r.name).join(', ') : 'Any approver') },
              { title: 'Training', width: 100, render: (_, t) => (t.training_required ? <Tag tone="info">Required</Tag> : '—') },
              { title: 'Template', width: 100, render: (_, t) => (t.has_template ? (t.template_content_type === 'FILE' ? 'File' : 'Editor') : '—') },
              { title: 'In use', width: 90, render: (_, t) => (t.is_active ? <Tag tone="good">Yes</Tag> : <Tag tone="neutral">No</Tag>) },
            ]}
          />
        )}
      </Card>
      {form && <TypeForm editing={form.editing} onClose={() => setForm(null)} />}
    </>
  );
}

type TemplateMode = 'NONE' | 'EDITOR' | 'FILE';

function TypeForm({ editing, onClose }: { editing?: DocTypeConfig; onClose: () => void }) {
  const { message } = App.useApp();
  const save = useSaveDocType();
  const { data: roles } = useRoleDirectory();
  const fileInput = useRef<HTMLInputElement>(null);

  const [code, setCode] = useState(editing?.code ?? '');
  const [name, setName] = useState(editing?.name ?? '');
  const [category, setCategory] = useState<DocumentType>(editing?.category ?? 'SOP');
  const [prefix, setPrefix] = useState(editing?.number_prefix ?? '');
  const [perYear, setPerYear] = useState(editing?.number_per_year ?? true);
  const [pad, setPad] = useState(editing?.number_pad ?? 4);
  const [reviewDays, setReviewDays] = useState(editing?.review_period_days ?? 365);
  const [approvers, setApprovers] = useState<string[]>(editing?.approver_role_ids ?? []);
  const [training, setTraining] = useState(editing?.training_required ?? false);
  const [active, setActive] = useState(editing?.is_active ?? true);
  const [description, setDescription] = useState(editing?.description ?? '');
  const [mode, setMode] = useState<TemplateMode>(editing?.template_content_type ?? 'NONE');
  const [html, setHtml] = useState(editing?.template_content ?? '');
  const [file, setFile] = useState<{ name: string; mime: string | null; size: number; data: string } | null>(
    editing?.template_file_data ? { name: editing.template_file_name ?? 'template', mime: editing.template_file_mime ?? null, size: editing.template_file_size ?? 0, data: editing.template_file_data } : null,
  );

  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const year = new Date().getFullYear();
  const example = cleanPrefix ? `${cleanPrefix}-${perYear ? `${year}-` : ''}${'1'.padStart(pad, '0')}` : '—';
  const prefixError = cleanPrefix === 'DOC' ? 'DOC is used by documents without a type. Choose another prefix.' : prefix && !/^[A-Za-z0-9-]+$/.test(prefix.trim()) ? 'Letters, digits and dashes only.' : null;
  const ready = (editing || /^[A-Za-z0-9_-]{2,20}$/.test(code.trim())) && name.trim() && cleanPrefix && !prefixError && (mode !== 'FILE' || file);

  const pick = (f: File) => {
    if (f.size > MAX_FILE) { message.error('The template file must be 8 MB or smaller'); return; }
    const reader = new FileReader();
    reader.onload = () => setFile({ name: f.name, mime: f.type || null, size: f.size, data: reader.result as string });
    reader.readAsDataURL(f);
  };

  const submit = () => {
    const body: DocTypeBody = {
      name: name.trim(), description: description.trim() || null, category, number_prefix: cleanPrefix, number_per_year: perYear, number_pad: pad,
      review_period_days: reviewDays, approver_role_ids: approvers, training_required: training,
      template_content_type: mode === 'NONE' ? null : mode,
      ...(mode === 'EDITOR' ? { template_content: html } : {}),
      ...(mode === 'FILE' && file ? { template_file_name: file.name, template_file_mime: file.mime, template_file_size: file.size, template_file_data: file.data } : {}),
      ...(editing ? { is_active: active } : { code: code.trim().toUpperCase() }),
    };
    save.mutate({ id: editing?.id, body }, {
      onSuccess: () => { message.success(editing ? 'Document type saved' : 'Document type created'); onClose(); },
      onError: (e) => message.error(errorText(e)),
    });
  };

  return (
    <Modal open centered destroyOnHidden width={820} title={editing ? `Document type ${editing.code}` : 'New document type'} okText={editing ? 'Save' : 'Create'}
      okButtonProps={{ disabled: !ready, loading: save.isPending }} onOk={submit} onCancel={onClose}>
      <input ref={fileInput} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} />
      <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-6">
        <Field label="Code" className="md:col-span-1" hint={editing ? 'Cannot be changed.' : undefined}>
          <Input value={code} maxLength={20} disabled={!!editing} placeholder="SOP" onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Field label="Name" className="md:col-span-3"><Input value={name} maxLength={120} placeholder="Standard operating procedure" onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Filed under" className="md:col-span-2">
          <Select className="w-full" value={category} onChange={setCategory} options={Object.entries(DOC_TYPE_LABELS).map(([value, label]) => ({ value, label }))} />
        </Field>

        <Field label="Numbering prefix" className="md:col-span-2" hint={prefixError ?? `Next documents are numbered like ${example}.`}>
          <Input value={prefix} maxLength={12} status={prefixError ? 'error' : undefined} placeholder="SOP" onChange={(e) => setPrefix(e.target.value)} />
        </Field>
        <Field label="Restart numbers each year" className="md:col-span-2" hint="Puts the year in the number.">
          <Switch checked={perYear} onChange={setPerYear} />
        </Field>
        <Field label="Digits" className="md:col-span-2"><InputNumber min={2} max={8} value={pad} onChange={(v) => setPad(v ?? 4)} style={{ width: '100%' }} /></Field>

        <Field label="Periodic review every" className="md:col-span-2">
          <InputNumber min={1} max={3650} value={reviewDays} onChange={(v) => setReviewDays(v ?? 365)} addonAfter="days" style={{ width: '100%' }} />
        </Field>
        <Field label="Approver roles" className="md:col-span-4" hint="Only people in these roles can approve documents of this type. Empty: anyone allowed to approve documents.">
          <Select mode="multiple" allowClear className="w-full" optionFilterProp="label" placeholder="Any approver" value={approvers} onChange={setApprovers}
            options={[...(roles?.items ?? []).map((r) => ({ value: r.id, label: r.name })), ...(editing?.approver_roles ?? []).filter((r) => !(roles?.items ?? []).some((x) => x.id === r.id)).map((r) => ({ value: r.id, label: r.name }))]} />
        </Field>

        <Field label="Training required" className="md:col-span-2" hint="When a version becomes effective, the linked read-and-understood course is assigned to the distribution list.">
          <Switch checked={training} onChange={setTraining} />
        </Field>
        {editing && (
          <Field label="In use" className="md:col-span-2" hint="A type that is not in use cannot be chosen for new documents. Existing documents keep it.">
            <Switch checked={active} onChange={setActive} />
          </Field>
        )}
        <Field label="Description (optional)" className={editing ? 'md:col-span-2' : 'md:col-span-4'}><Input value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} /></Field>

        <Field label="Template" className="md:col-span-6" hint="What a new document of this type starts from. Documents already created are not changed.">
          <Segmented value={mode} onChange={(v) => setMode(v as TemplateMode)} options={[{ value: 'NONE', label: 'No template' }, { value: 'EDITOR', label: 'Written here' }, { value: 'FILE', label: 'Uploaded file' }]} />
          {mode === 'EDITOR' && <div className="mt-2 max-h-[320px] overflow-auto rounded-lg border border-gray-200"><RichTextEditor value={html} onChange={setHtml} editable /></div>}
          {mode === 'FILE' && (
            <div className="mt-2 flex items-center gap-3">
              <Button icon={<Upload size={14} />} onClick={() => fileInput.current?.click()}>{file ? 'Replace file' : 'Choose file'}</Button>
              <span className="text-[13px] text-gray-700">{file ? `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)` : 'PDF or Word, up to 8 MB'}</span>
            </div>
          )}
        </Field>
      </div>
    </Modal>
  );
}
