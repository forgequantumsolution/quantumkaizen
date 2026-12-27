import { RemoteSelect } from '@/components/record/RecordParts';

/** A person picked from the user list. Works as an antd form control (value / onChange). */
export default function PersonSelect({ value, onChange, initialLabel, placeholder = 'Search by name', disabled }: {
  value?: string | null; onChange?: (v: string | null) => void; initialLabel?: string | null; placeholder?: string; disabled?: boolean;
}) {
  return (
    <RemoteSelect
      url="/inspections/lookups/users" value={value ?? null} initialLabel={initialLabel} placeholder={placeholder} disabled={disabled}
      label={(u) => [u.name, (u as { department?: string | null }).department].filter(Boolean).join(' · ')}
      onChange={(id) => onChange?.(id)}
    />
  );
}
