/** Role and people pickers, limited to the workflow's site. */
import { useEffect, useMemo, useState } from 'react';
import { Select as AntSelect, Spin } from 'antd';
import { useRoleDirectory } from '@/features/admin/roles/hooks';
import { useUserDirectory } from '@/features/admin/users/hooks';
import type { NameLookup } from '../lib/wording';

/** Role/user id → name, for summaries. */
export function useNames(siteId?: string | null): NameLookup {
  const { data: roles } = useRoleDirectory(siteId || undefined);
  const { data: users } = useUserDirectory(siteId || undefined);
  return useMemo(() => {
    const r = new Map((roles?.items ?? []).map((x) => [x.id, x.name]));
    const u = new Map((users?.items ?? []).map((x) => [x.id, x.name]));
    return { role: (id) => r.get(id), user: (id) => u.get(id) };
  }, [roles, users]);
}

// ─── Reusable role / user multiselects ─────────────────────────────────────
// Both report resolved id→name labels up so the parent can denormalise them
// onto the binding (mirrors formTitle) for display without a later lookup.

export function RoleMultiSelect({
  value,
  onChange,
  onLabels,
  placeholder,
  siteId,
  label,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  onLabels?: (map: Record<string, string>) => void;
  placeholder: string;
  siteId?: string | null;
  /** Read out by screen readers. */
  label?: string;
}) {
  // Site-scoped role directory (workflow-site-ownership Phase D/E). Bounded set →
  // AntSelect filters client-side.
  const { data, isFetching } = useRoleDirectory(siteId || undefined);
  const roles = data?.items ?? [];
  const [cache, setCache] = useState<Record<string, string>>({});

  useEffect(() => {
    if (roles.length === 0) return;
    const map: Record<string, string> = {};
    for (const r of roles) map[r.id] = r.name;
    setCache((prev) => ({ ...prev, ...map }));
    onLabels?.(map);
  }, [roles]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = useMemo(
    () => [
      ...roles.map((r) => ({ value: r.id, label: r.name })),
      ...value
        .filter((id) => !roles.some((r) => r.id === id))
        .map((id) => ({ value: id, label: cache[id] ?? 'Loading…' })),
    ],
    [roles, value, cache],
  );

  return (
    <AntSelect
      mode="multiple"
      allowClear
      showSearch
      style={{ width: '100%' }}
      placeholder={placeholder}
      aria-label={label ?? placeholder}
      value={value}
      onChange={(vals: string[]) => onChange(vals)}
      optionFilterProp="label"
      notFoundContent={isFetching ? <Spin size="small" /> : <span>No roles match</span>}
      options={options}
      maxTagCount="responsive"
    />
  );
}

export function UserMultiSelect({
  value,
  onChange,
  onLabels,
  placeholder,
  siteId,
  label,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  onLabels?: (map: Record<string, string>) => void;
  placeholder: string;
  siteId?: string | null;
  /** Read out by screen readers. */
  label?: string;
}) {
  // Site-scoped people directory (workflow-site-ownership Phase D/E).
  const { data, isFetching } = useUserDirectory(siteId || undefined);
  const users = data?.items ?? [];
  const [cache, setCache] = useState<Record<string, string>>({});

  useEffect(() => {
    if (users.length === 0) return;
    const map: Record<string, string> = {};
    for (const u of users) map[u.id] = `${u.name} (${u.email})`;
    setCache((prev) => ({ ...prev, ...map }));
    onLabels?.(map);
  }, [users]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = useMemo(
    () => [
      ...users.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` })),
      ...value
        .filter((id) => !users.some((u) => u.id === id))
        .map((id) => ({ value: id, label: cache[id] ?? 'Loading…' })),
    ],
    [users, value, cache],
  );

  return (
    <AntSelect
      mode="multiple"
      allowClear
      showSearch
      style={{ width: '100%' }}
      placeholder={placeholder}
      aria-label={label ?? placeholder}
      value={value}
      onChange={(vals: string[]) => onChange(vals)}
      optionFilterProp="label"
      notFoundContent={isFetching ? <Spin size="small" /> : <span>No users match</span>}
      options={options}
      maxTagCount="responsive"
    />
  );
}
