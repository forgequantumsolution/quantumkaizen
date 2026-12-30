/** Name, type and description of the form itself. Used to start one and to edit it. */
import { useState } from 'react';
import { Input, Select } from 'antd';
import { Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/Button';
import { Field } from '@/features/workflows/builder/inspector/parts';
import { useAuthStore } from '@/stores/authStore';
import { useCreateFormType, useFormTypes } from '../hooks';

export interface Details {
  title: string;
  description: string | null;
  formTypeId: string | null;
}

export default function FormDetails({
  value,
  noun,
  onChange,
  autoFocus,
}: {
  value: Details;
  noun: string;
  onChange: (patch: Partial<Details>) => void;
  autoFocus?: boolean;
}) {
  const { data: types = [] } = useFormTypes();
  const createType = useCreateFormType();
  const canAddType = useAuthStore((s) => s.hasPermission)('form_type.create');
  const [newType, setNewType] = useState('');

  const addType = async () => {
    const name = newType.trim();
    if (!name) return;
    try {
      const created = await createType.mutateAsync({ name });
      onChange({ formTypeId: created.id });
      setNewType('');
    } catch (err) {
      const e = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(e.response?.data?.error?.message ?? 'Could not add this type');
    }
  };

  return (
    <div className="space-y-4">
      <Field label="Name">
        <Input
          aria-label="Name"
          autoFocus={autoFocus}
          maxLength={255}
          value={value.title}
          placeholder={noun === 'checklist' ? 'e.g. Line clearance checklist' : 'e.g. Batch deviation report'}
          status={value.title.trim() ? undefined : 'warning'}
          onChange={(e) => onChange({ title: e.target.value })}
        />
      </Field>
      <Field label="Type">
        <Select
          aria-label="Type"
          allowClear
          showSearch
          optionFilterProp="label"
          className="w-full"
          placeholder="Choose a type (optional)"
          value={value.formTypeId ?? undefined}
          onChange={(v) => onChange({ formTypeId: v ?? null })}
          options={types
            .filter((t) => t.is_active !== false || t.id === value.formTypeId)
            .map((t) => ({ value: t.id, label: t.name }))}
          popupRender={(menu) => (
            <>
              {menu}
              {canAddType && (
                <div className="flex gap-2 border-t border-gray-100 p-2" onMouseDown={(e) => e.stopPropagation()}>
                  <Input
                    size="small"
                    aria-label="New type"
                    placeholder="New type"
                    value={newType}
                    onChange={(e) => setNewType(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') void addType();
                    }}
                  />
                  <Button size="sm" variant="outline" icon={<Plus size={13} />} isLoading={createType.isPending} onClick={() => void addType()}>
                    Add
                  </Button>
                </div>
              )}
            </>
          )}
        />
      </Field>
      <Field label="Description">
        <Input.TextArea
          aria-label="Description"
          maxLength={2000}
          autoSize={{ minRows: 2, maxRows: 6 }}
          value={value.description ?? ''}
          onChange={(e) => onChange({ description: e.target.value || null })}
        />
      </Field>
    </div>
  );
}
