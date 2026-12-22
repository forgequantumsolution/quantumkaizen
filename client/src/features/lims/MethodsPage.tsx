import { useEffect, useState } from 'react';
import { App, Button, DatePicker, Drawer, Input, InputNumber, Select, Space, Switch, Table } from 'antd';
import dayjs from 'dayjs';
import { Beaker, Plus, Search, Edit3, Trash2 } from 'lucide-react';
import PageContainer from '@/components/layout/PageContainer';
import { ActiveBadge } from '@/components/ui';
import { useHasPermission } from '@/stores/authStore';
import {
  useMethods, useCreateMethod, useUpdateMethod, useDeleteMethod,
  type TestMethod, type MethodUpsert, type MethodStatus, type MethodValidationStatus,
} from '@/lib/api/lims';
import { Pill, StatusCell, endOfDayIso, startOfDayIso, statusOptions, type StatusMeta } from './resources/shared';
import { formatDate } from '@/lib/utils';

const METHOD_STATUS: Record<MethodStatus, StatusMeta> = {
  DRAFT: { label: 'Draft', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'green' },
  RETIRED: { label: 'Retired', tone: 'gray' },
};
const VALIDATION_STATUS: Record<MethodValidationStatus, StatusMeta> = {
  VALIDATED: { label: 'Validated', tone: 'green' },
  VERIFIED: { label: 'Verified', tone: 'blue' },
  PENDING: { label: 'Validation pending', tone: 'amber' },
};

function ValidationCell({ m }: { m: TestMethod }) {
  if (!m.validation_status && !m.validation_expired && !m.valid_until) return <span className="text-gray-400">—</span>;
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      {m.validation_status && <Pill tone={VALIDATION_STATUS[m.validation_status]?.tone ?? 'gray'}>{VALIDATION_STATUS[m.validation_status]?.label ?? m.validation_status}</Pill>}
      {m.validation_expired
        ? <Pill tone="red">Validation expired</Pill>
        : m.valid_until && <span className="text-[11px] text-gray-500 whitespace-nowrap">until {formatDate(m.valid_until)}</span>}
    </span>
  );
}

export default function MethodsPage() {
  const { modal, message } = App.useApp();
  const canCreate = useHasPermission('method.create');
  const canUpdate = useHasPermission('method.update');
  const canDelete = useHasPermission('method.delete');

  const [search, setSearch] = useState('');
  const { data, isLoading } = useMethods({ search: search || undefined });
  const rows = data?.data ?? [];

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TestMethod | null>(null);
  const deleteMut = useDeleteMethod();

  const onDelete = (m: TestMethod) =>
    modal.confirm({ title: `Remove ${m.code}?`, okText: 'Remove', okButtonProps: { danger: true }, centered: true,
      onOk: async () => { try { await deleteMut.mutateAsync(m.id); message.success('Removed'); } catch { message.error('Failed'); } } });

  return (
    <PageContainer>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Beaker size={22} className="text-gray-500" />Test Methods</h1>
          <p className="text-xs text-gray-500 mt-0.5">Analytical methods referenced by specification parameters and test requests.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none z-10" />
            <Input placeholder="Search code / name / technique…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" style={{ width: 250 }} />
          </div>
          {canCreate && <Button type="primary" icon={<Plus size={14} />} onClick={() => { setEditing(null); setOpen(true); }}>New Method</Button>}
        </div>
      </div>

      <Table<TestMethod>
        size="small" rowKey="id" loading={isLoading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 'max-content' }}
        columns={[
          { title: 'Code', dataIndex: 'code', width: 110, render: (v: string) => <span className="font-mono text-blue-600">{v}</span> },
          { title: 'Name', dataIndex: 'name', width: 240, ellipsis: true },
          { title: 'Ver', dataIndex: 'version', width: 60, render: (v: number | undefined) => (v != null ? `v${v}` : '—') },
          { title: 'Status', width: 110, render: (_: unknown, r) => (r.status ? <StatusCell status={r.status} meta={METHOD_STATUS} /> : '—') },
          { title: 'Validation', width: 230, render: (_: unknown, r) => <ValidationCell m={r} /> },
          { title: 'Technique', dataIndex: 'technique', width: 130, render: (v: string | null) => v ?? '—' },
          { title: 'Pharmacopoeia', dataIndex: 'pharmacopoeia_ref', width: 160, render: (v: string | null) => v ?? '—' },
          { title: 'SOP Ref', dataIndex: 'sop_ref', width: 130, render: (v: string | null) => v ?? '—' },
          { title: 'Unit', dataIndex: 'default_unit', width: 80, render: (v: string | null) => v ?? '—' },
          { title: 'Price', dataIndex: 'price', width: 90, render: (v: number | null) => (v != null ? v : '—') },
          { title: 'Active', dataIndex: 'is_active', width: 90, render: (v: boolean) => <ActiveBadge active={v} /> },
          {
            title: '', width: 90,
            render: (_: unknown, r) => (
              <Space size={4}>
                {canUpdate && <Button size="small" icon={<Edit3 size={12} />} onClick={() => { setEditing(r); setOpen(true); }} />}
                {canDelete && <Button size="small" danger icon={<Trash2 size={12} />} onClick={() => onDelete(r)} />}
              </Space>
            ),
          },
        ]}
      />
      <MethodDrawer open={open} onClose={() => setOpen(false)} method={editing} />
    </PageContainer>
  );
}

function MethodDrawer({ open, onClose, method }: { open: boolean; onClose: () => void; method: TestMethod | null }) {
  const { message } = App.useApp();
  const createMut = useCreateMethod();
  const updateMut = useUpdateMethod(method?.id ?? '');
  const [form, setForm] = useState<MethodUpsert>({ name: '' });

  useEffect(() => {
    if (open) setForm(method ? {
      name: method.name, technique: method.technique, sop_ref: method.sop_ref, document_id: method.document_id,
      description: method.description, default_unit: method.default_unit, price: method.price, is_active: method.is_active,
      status: method.status, version: method.version, pharmacopoeia_ref: method.pharmacopoeia_ref,
      validation_status: method.validation_status, validated_on: method.validated_on, valid_until: method.valid_until,
    } : { name: '', is_active: true, status: 'APPROVED', version: 1, validation_status: null, validated_on: null, valid_until: null });
  }, [open, method]);

  const set = <K extends keyof MethodUpsert>(k: K, v: MethodUpsert[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (!form.name.trim()) return message.error('Name is required');
    if (form.validated_on && form.valid_until && dayjs(form.valid_until).isBefore(dayjs(form.validated_on), 'day')) {
      return message.error('"Valid until" cannot be before the validation date');
    }
    try {
      if (method) { await updateMut.mutateAsync(form); message.success('Updated'); }
      else { await createMut.mutateAsync(form); message.success('Created'); }
      onClose();
    } catch (e) { message.error((e as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message ?? 'Save failed'); }
  };

  return (
    <Drawer title={method ? `Edit ${method.code}` : 'New Method'} open={open} onClose={onClose} width={480} destroyOnClose
      footer={<Space className="flex justify-end"><Button onClick={onClose}>Cancel</Button><Button type="primary" onClick={submit} loading={createMut.isPending || updateMut.isPending}>{method ? 'Save' : 'Create'}</Button></Space>}>
      <div className="space-y-3">
        <F label="Name *"><Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Assay by HPLC" /></F>
        <div className="grid grid-cols-2 gap-3">
          <F label="Technique"><Input value={form.technique ?? ''} onChange={(e) => set('technique', e.target.value)} placeholder="HPLC, GC…" /></F>
          <F label="Default Unit"><Input value={form.default_unit ?? ''} onChange={(e) => set('default_unit', e.target.value)} placeholder="%, ppm, mg…" /></F>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <F label="SOP Ref"><Input value={form.sop_ref ?? ''} onChange={(e) => set('sop_ref', e.target.value)} /></F>
          <F label="Price"><InputNumber value={form.price ?? undefined} onChange={(v) => set('price', v ?? null)} min={0} className="w-full" /></F>
        </div>
        <F label="Description"><Input.TextArea rows={3} value={form.description ?? ''} onChange={(e) => set('description', e.target.value)} /></F>

        <div className="pt-2 border-t border-gray-100">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-2">Method control</div>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <F label="Status">
                <Select className="w-full" value={form.status ?? 'APPROVED'} onChange={(v) => set('status', v)} options={statusOptions(METHOD_STATUS)} />
              </F>
              <F label="Version"><InputNumber className="w-full" min={1} precision={0} value={form.version ?? 1} onChange={(v) => set('version', v ?? 1)} /></F>
            </div>
            <F label="Pharmacopoeia reference"><Input value={form.pharmacopoeia_ref ?? ''} maxLength={150} onChange={(e) => set('pharmacopoeia_ref', e.target.value || null)} placeholder="e.g. IP 2022, 2.4.14" /></F>
            <F label="Validation status">
              <Select className="w-full" allowClear placeholder="Not recorded" value={form.validation_status ?? undefined}
                onChange={(v) => set('validation_status', v ?? null)} options={statusOptions(VALIDATION_STATUS)} />
            </F>
            <div className="grid grid-cols-2 gap-3">
              <F label="Validated on">
                <DatePicker className="w-full" format="DD MMM YYYY" value={form.validated_on ? dayjs(form.validated_on) : null}
                  onChange={(d) => set('validated_on', d ? startOfDayIso(d) : null)} />
              </F>
              <F label="Valid until">
                <DatePicker className="w-full" format="DD MMM YYYY" value={form.valid_until ? dayjs(form.valid_until) : null}
                  onChange={(d) => set('valid_until', d ? endOfDayIso(d) : null)} />
              </F>
            </div>
            {method?.validation_expired && <div className="text-[11px] text-red-600">The validation of this method has expired.</div>}
            <p className="text-[11px] text-gray-500">A test cannot be started on a method that is not approved, or whose validation is pending or past its &quot;valid until&quot; date.</p>
          </div>
        </div>
        <div className="flex items-center gap-2"><Switch checked={form.is_active ?? true} onChange={(v) => set('is_active', v)} /><span className="text-sm text-gray-700">Active</span></div>
      </div>
    </Drawer>
  );
}

function F({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className="block text-[11px] font-medium text-gray-600 mb-1">{label}</label>{children}</div>;
}
