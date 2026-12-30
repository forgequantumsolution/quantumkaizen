/** Who approves, and how many of them. Edits apply at once to the draft. */
import { useEffect, useState } from 'react';
import { Select as AntSelect } from 'antd';
import { Input, Select } from '@/components/ui';
import { useRoleDirectory } from '@/features/admin/roles/hooks';
import { useUserDirectory } from '@/features/admin/users/hooks';
import type { ApprovalSequenceStep, EmbeddedApprovalPolicy } from '../builder.types';
import { moveItem } from '../lib/actions';
import { APPROVAL_CHOICES, sequenceOf, summarisePolicy, toChoice, type ApprovalChoice } from '../lib/wording';
import { Field, SortableList, Toggle } from './parts';
import { RoleMultiSelect, UserMultiSelect, useNames } from './pickers';

interface Props {
  value: EmbeddedApprovalPolicy;
  onChange: (next: EmbeddedApprovalPolicy) => void;
  siteId?: string | null;
}

/** Keep the plain lists in step with the order, so both name the same people. */
const withSequence = (p: EmbeddedApprovalPolicy, steps: ApprovalSequenceStep[]): EmbeddedApprovalPolicy => ({
  ...p,
  approvalSequence: steps.map((s, i) => ({ ...s, order: i + 1 })),
  approverRoleIds: [...new Set(steps.flatMap((s) => (s.roleId ? [s.roleId] : [])))],
  approverUserIds: [...new Set(steps.flatMap((s) => (s.userId ? [s.userId] : [])))],
});

export default function ApprovalRuleForm({ value, onChange, siteId }: Props) {
  const names = useNames(siteId);
  const choice = toChoice(value.mode);

  const setChoice = (mode: ApprovalChoice) => {
    if (mode === choice) return;
    if (mode === 'SEQUENTIAL') {
      onChange(
        withSequence({ ...value, mode }, [
          ...value.approverRoleIds.map((roleId, i) => ({ order: i + 1, roleId, label: names.role(roleId) })),
          ...value.approverUserIds.map((userId, i) => ({ order: i + 1, userId, label: names.user(userId) })),
        ]),
      );
      return;
    }
    onChange({
      ...value,
      mode,
      requiredCount: mode === 'QUORUM' ? Math.max(2, value.requiredCount) : 1,
      approvalSequence: undefined,
    });
  };

  return (
    <div className="space-y-3">
      <Field label="How many must approve">
        <Select
          aria-label="How many must approve"
          value={choice}
          onChange={(e) => setChoice(e.target.value as ApprovalChoice)}
          options={APPROVAL_CHOICES.map((c) => ({ value: c.value, label: c.label }))}
        />
        <p className="text-xs text-gray-600 mt-1">{APPROVAL_CHOICES.find((c) => c.value === choice)?.help}</p>
      </Field>

      {choice === 'QUORUM' && (
        <Field label="Approvals needed">
          <Input
            type="number"
            min={1}
            aria-label="Approvals needed"
            value={value.requiredCount}
            onChange={(e) =>
              onChange({ ...value, requiredCount: Math.min(100, Math.max(1, Math.round(Number(e.target.value)) || 1)) })
            }
          />
        </Field>
      )}

      {choice === 'SEQUENTIAL' ? (
        <SequenceEditor value={value} onChange={onChange} siteId={siteId} />
      ) : (
        <>
          <Field label="Roles that approve">
            <RoleMultiSelect
              value={value.approverRoleIds}
              onChange={(approverRoleIds) => onChange({ ...value, approverRoleIds })}
              placeholder="Choose roles"
              label="Roles that approve"
              siteId={siteId}
            />
          </Field>
          <Field label="People who approve">
            <UserMultiSelect
              value={value.approverUserIds}
              onChange={(approverUserIds) => onChange({ ...value, approverUserIds })}
              placeholder="Choose people"
              label="People who approve"
              siteId={siteId}
            />
          </Field>
        </>
      )}

      <p className="text-xs text-gray-800 bg-gold-50 rounded-md px-2.5 py-2" aria-live="polite">
        {summarisePolicy(value, names)}
      </p>

      <HoursInput
        label="Decide within (hours, optional)"
        value={value.approvalSlaHours ?? null}
        onChange={(approvalSlaHours) => onChange({ ...value, approvalSlaHours })}
      />

      <Toggle
        label="The person who raised the ticket may approve it"
        checked={value.allowSelfApproval}
        onChange={(allowSelfApproval) => onChange({ ...value, allowSelfApproval })}
      />
      {choice !== 'ANY' && (
        <Toggle
          label="Each person counts only once"
          checked={value.requireUniqueApprovers}
          onChange={(requireUniqueApprovers) => onChange({ ...value, requireUniqueApprovers })}
        />
      )}
      {!value.isActive && (
        <Toggle
          label="Approval is switched off"
          hint="Switch on to ask for this approval again."
          checked={false}
          onChange={() => onChange({ ...value, isActive: true })}
        />
      )}
    </div>
  );
}

/** Whole hours, or empty for no limit. */
function HoursInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => {
    setText(value == null ? '' : String(value));
  }, [value]);
  const commit = () => {
    const n = Math.round(Number(text));
    const next = text.trim() === '' || !Number.isFinite(n) || n < 1 ? null : Math.min(n, 24 * 365);
    setText(next == null ? '' : String(next));
    if (next !== value) onChange(next);
  };
  return (
    <Field label={label}>
      <Input
        type="number"
        min={1}
        aria-label={label}
        placeholder="No limit"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onPressEnter={commit}
      />
    </Field>
  );
}

function SequenceEditor({ value, onChange, siteId }: Props) {
  const { data: roles } = useRoleDirectory(siteId || undefined);
  const { data: users } = useUserDirectory(siteId || undefined);
  const steps = sequenceOf(value);
  const set = (next: ApprovalSequenceStep[]) => onChange(withSequence(value, next));
  const stepName = (s: ApprovalSequenceStep) =>
    (s.roleId && roles?.items.find((r) => r.id === s.roleId)?.name) ||
    (s.userId && users?.items.find((u) => u.id === s.userId)?.name) ||
    s.label ||
    'Unknown';
  const taken = new Set(steps.map((s) => (s.roleId ? `role:${s.roleId}` : `user:${s.userId}`)));
  const options = [
    {
      label: 'Roles',
      options: (roles?.items ?? []).map((r) => ({ value: `role:${r.id}`, label: r.name })),
    },
    {
      label: 'People',
      options: (users?.items ?? []).map((u) => ({ value: `user:${u.id}`, label: `${u.name} (${u.email})` })),
    },
  ].map((g) => ({ ...g, options: g.options.filter((o) => !taken.has(o.value)) }));

  const addStep = (key: string) => {
    const [type, id] = [key.slice(0, 4), key.slice(5)];
    const step: ApprovalSequenceStep =
      type === 'role'
        ? { order: 0, roleId: id, label: roles?.items.find((r) => r.id === id)?.name }
        : { order: 0, userId: id, label: users?.items.find((u) => u.id === id)?.name };
    set([...steps, step]);
  };

  return (
    <Field label="Approvers, in order">
      <div className="space-y-2">
        <SortableList
          items={steps}
          nameOf={stepName}
          keyOf={(s) => s.roleId ?? s.userId ?? String(s.order)}
          onMove={(a, b) => set(moveItem(steps, a, b))}
          onRemove={(i) => set(steps.filter((_, x) => x !== i))}
        >
          {(s, i) => (
            <span className="text-sm text-gray-900 leading-7">
              {i + 1}. {stepName(s)}
              <span className="text-xs text-gray-500">{s.roleId ? ' (role)' : ''}</span>
            </span>
          )}
        </SortableList>
        <AntSelect
          showSearch
          value={null}
          onChange={(k: string | null) => k && addStep(k)}
          options={options}
          optionFilterProp="label"
          placeholder={steps.length ? 'Add the next approver' : 'Add the first approver'}
          aria-label="Add an approver"
          style={{ width: '100%' }}
        />
      </div>
    </Field>
  );
}
