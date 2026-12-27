// Distribution and effectivity of one document: who it goes to (departments,
// roles, sites, people), the control settings it took from its type, and a
// version that is approved and waiting for its effective date.
import { useEffect, useState } from 'react';
import { App, Button, InputNumber, Select, Switch } from 'antd';
import { CalendarClock, Send } from 'lucide-react';
import { useHasPermission } from '@/stores/authStore';
import { useUserDirectory } from '@/features/admin/users/hooks';
import { useRoleDirectory } from '@/features/admin/roles/hooks';
import { useDepartments } from '@/features/admin/departments/hooks';
import { useSites } from '@/lib/api/sites';
import {
  useCancelScheduled, useDistribute, useDocumentControl, useSetDistribution, useUpdateControlSettings, errorText, TARGET_LABELS,
  type DistributionTargetType,
} from '../api';
import { Card, Field, PanelState, ReasonDialog, Tag, day } from './shared';

const TYPES: DistributionTargetType[] = ['DEPARTMENT', 'ROLE', 'SITE', 'USER'];
type Picked = Record<DistributionTargetType, string[]>;
const NONE: Picked = { DEPARTMENT: [], ROLE: [], SITE: [], USER: [] };

export default function DistributionPanel({ documentId, isEffective }: { documentId: string; isEffective: boolean }) {
  const { message, modal } = App.useApp();
  const canManage = useHasPermission('document.distribute');
  const canApprove = useHasPermission('document.approve');
  const { data: c, isLoading, error, refetch } = useDocumentControl(documentId);
  const save = useSetDistribution(documentId);
  const distribute = useDistribute(documentId);
  const settings = useUpdateControlSettings(documentId);
  const cancel = useCancelScheduled(documentId);

  const { data: people } = useUserDirectory();
  const { data: roles } = useRoleDirectory();
  const { data: depts } = useDepartments({ pageSize: 200 });
  const { data: sites } = useSites();
  const options: Record<DistributionTargetType, { value: string; label: string }[]> = {
    DEPARTMENT: (depts?.items ?? []).map((d) => ({ value: d.id, label: d.name })),
    ROLE: (roles?.items ?? []).map((r) => ({ value: r.id, label: r.name })),
    SITE: (sites?.items ?? []).map((s) => ({ value: s.id, label: s.name })),
    USER: (people?.items ?? []).map((u) => ({ value: u.id, label: u.name })),
  };

  // The saved list, edited locally until "Save list".
  const [picked, setPicked] = useState<Picked>(NONE);
  const [dirty, setDirty] = useState(false);
  const [reviewDays, setReviewDays] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);
  useEffect(() => {
    if (!c) return;
    const next: Picked = { DEPARTMENT: [], ROLE: [], SITE: [], USER: [] };
    c.distribution.forEach((d) => next[d.type].push(d.target_id));
    setPicked(next);
    setDirty(false);
    setReviewDays(c.review_period_days);
  }, [c]);

  if (isLoading || error || !c) return <Card><PanelState loading={isLoading} error={error} onRetry={() => refetch()} /></Card>;

  // An entry that the pickers cannot name (outside the caller's site, or removed) still shows by its saved name.
  const named = (t: DistributionTargetType) => {
    const known = new Set(options[t].map((o) => o.value));
    return [...options[t], ...c.distribution.filter((d) => d.type === t && !known.has(d.target_id)).map((d) => ({ value: d.target_id, label: d.name }))];
  };
  const saveList = () =>
    save.mutate({ targets: TYPES.flatMap((t) => picked[t].map((id) => ({ type: t, id }))) }, {
      onSuccess: () => message.success('Distribution list saved'),
      onError: (e) => message.error(errorText(e)),
    });
  const assignNow = () =>
    modal.confirm({
      title: 'Assign reading to the distribution list?',
      content: `Read and understood is assigned to the ${c.recipient_count} ${c.recipient_count === 1 ? 'person' : 'people'} on the list for the version in force${c.training_required ? ', with the linked training course' : ''}. People who already have it are skipped.`,
      okText: 'Assign', centered: true,
      onOk: () => distribute.mutateAsync().then(
        (r) => { message.success(`${r.reads_assigned} reading assignments and ${r.training_assigned} training assignments created${r.training_note ? `. ${r.training_note}.` : ''}`, 8); },
        (e) => { message.error(errorText(e)); },
      ),
    });
  const total = TYPES.reduce((n, t) => n + picked[t].length, 0);

  return (
    <>
      {c.scheduled && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <CalendarClock size={16} className="shrink-0" />
          <span className="min-w-0 flex-1">
            Version <b>{c.scheduled.version_label}</b> is approved and becomes effective on <b>{day(c.scheduled.effective_at)}</b>
            {c.scheduled.scheduled_by ? ` (approved by ${c.scheduled.scheduled_by})` : ''}. Until then the current version stays in force. On that date the earlier version is superseded, its controlled copies are recalled and reading is assigned to the distribution list.
          </span>
          {canApprove && <Button size="small" danger onClick={() => setCancelling(true)}>Cancel effective date</Button>}
        </div>
      )}

      <Card title="Control settings" sub={c.document_type ? `From the document type ${c.document_type.name} (${c.document_type.code}).` : 'This document was created without a document type.'}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field label="Periodic review every" hint="Used when the document becomes effective or is reviewed.">
            <div className="flex items-center gap-2">
              <InputNumber min={1} max={3650} value={reviewDays} disabled={!canManage} onChange={(v) => setReviewDays(v)} addonAfter="days" style={{ width: 150 }} placeholder="365" />
              {canManage && reviewDays !== null && reviewDays !== c.review_period_days && (
                <Button size="small" loading={settings.isPending} onClick={() => settings.mutate({ review_period_days: reviewDays }, { onSuccess: () => message.success('Review period saved'), onError: (e) => message.error(errorText(e)) })}>Save</Button>
              )}
            </div>
          </Field>
          <Field label="Training required" hint={c.training_required ? (c.training_courses_linked ? `${c.training_courses_linked} published read-and-understood course linked: assigned with the reading.` : 'No published read-and-understood course is linked to this document yet, so only the reading is assigned.') : 'Only read and understood is assigned.'}>
            <Switch checked={c.training_required} disabled={!canManage} loading={settings.isPending}
              onChange={(v) => settings.mutate({ training_required: v }, { onSuccess: () => message.success(v ? 'Training is now required' : 'Training is no longer required'), onError: (e) => message.error(errorText(e)) })} />
          </Field>
          <Field label="Approver roles" hint="Set on the document type.">
            <div className="flex flex-wrap gap-1">{c.approver_roles.length ? c.approver_roles.map((r) => <Tag key={r.id} tone="neutral">{r.name}</Tag>) : <span className="text-sm text-gray-600">Anyone allowed to approve documents</span>}</div>
          </Field>
        </div>
      </Card>

      <Card
        title="Distribution list"
        sub={`${c.recipient_count} active ${c.recipient_count === 1 ? 'person' : 'people'} on the saved list. Reading is assigned to them each time a version becomes effective.`}
        actions={canManage && <>
          <Button disabled={!dirty} loading={save.isPending} type={dirty ? 'primary' : 'default'} onClick={saveList}>Save list</Button>
          <Button icon={<Send size={14} />} disabled={!isEffective || dirty || c.recipient_count === 0} loading={distribute.isPending}
            title={!isEffective ? 'Available once the document is effective' : dirty ? 'Save the list first' : c.recipient_count === 0 ? 'The list has no active people' : undefined} onClick={assignNow}>
            Assign reading now
          </Button>
        </>}
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {TYPES.map((t) => (
            <Field key={t} label={`${TARGET_LABELS[t]}${t === 'USER' ? ' (named people)' : 's'}`}>
              <Select mode="multiple" allowClear className="w-full" optionFilterProp="label" disabled={!canManage} placeholder={canManage ? `Add ${TARGET_LABELS[t].toLowerCase()}` : 'None'} value={picked[t]} options={named(t)}
                onChange={(v: string[]) => { setPicked({ ...picked, [t]: v }); setDirty(true); }} />
            </Field>
          ))}
        </div>
        {total === 0 && <p className="mt-3 text-[13px] text-gray-600">Nobody is on the list yet. {canManage ? 'Add a department, role, site or person, then save.' : ''}</p>}
      </Card>

      {cancelling && c.scheduled && (
        <ReasonDialog title="Cancel the effective date" okText="Cancel effective date" danger busy={cancel.isPending} onClose={() => setCancelling(false)}
          intro={<>Version <b>{c.scheduled.version_label}</b> goes back to draft and has to be submitted and approved again. The version in force is not affected.</>}
          onOk={(reason) => cancel.mutate({ reason }, { onSuccess: () => { message.success('Effective date cancelled: the version is a draft again'); setCancelling(false); }, onError: (e) => message.error(errorText(e)) })} />
      )}
    </>
  );
}
