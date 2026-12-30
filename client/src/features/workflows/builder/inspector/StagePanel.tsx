/** Side panel for one stage: Steps, People, Forms, Time. */
import { useState } from 'react';
import { App, Dropdown, Select as AntSelect } from 'antd';
import { ArrowLeftRight, Pencil } from 'lucide-react';
import { Button, Input, Textarea } from '@/components/ui';
import { useUserDirectory } from '@/features/admin/users/hooks';
import { useWorkflowCapabilities } from '@/lib/api/workflow';
import type { WorkflowStageStatus } from '@/lib/api/workflowLookups';
import { cn } from '@/lib/utils';
import type { StageNodeData } from '../builder.types';
import * as A from '../lib/actions';
import { BEHAVIOR_HELP, formatHours } from '../lib/wording';
import ApprovalRuleForm from './ApprovalRuleForm';
import ChildTriggerEditor from './ChildTriggerEditor';
import SlaPolicyEditor from './SlaPolicyEditor';
import StageFormBindingEditor from './StageFormBindingEditor';
import { AddButton, Block, IconButton, SortableList, Toggle } from './parts';
import { RoleMultiSelect, UserMultiSelect, useNames } from './pickers';

export type StageTab = 'steps' | 'people' | 'forms' | 'time';

interface Props {
  workflowId: string;
  siteId: string | null;
  data: StageNodeData;
  stageStatuses: WorkflowStageStatus[];
  /** `key` groups quick edits of one field into a single undo step. */
  onChange: (next: StageNodeData, key?: string) => void;
  onMakeStart: () => void;
  connections: React.ReactNode;
  tab: StageTab;
  onTabChange: (t: StageTab) => void;
}

const TABS: { id: StageTab; label: string }[] = [
  { id: 'steps', label: 'Steps' },
  { id: 'people', label: 'People' },
  { id: 'forms', label: 'Forms' },
  { id: 'time', label: 'Time' },
];

export default function StagePanel(props: Props) {
  const { data, tab, onTabChange } = props;
  const counts: Partial<Record<StageTab, number>> = {
    steps: A.actionRefs(data).length,
    forms: (data.formBindings ?? []).length,
  };
  return (
    <div>
      <div role="tablist" aria-label="Stage settings" className="flex border-b border-gray-200 -mx-4 px-2">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            id={`stage-tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls="stage-tabpanel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => onTabChange(t.id)}
            onKeyDown={(e) => {
              const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
              if (!step) return;
              const next = TABS[(i + step + TABS.length) % TABS.length]!;
              onTabChange(next.id);
              document.getElementById(`stage-tab-${next.id}`)?.focus();
            }}
            className={cn(
              'flex-1 px-1 py-2.5 text-sm font-medium border-b-2 -mb-px focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold-500',
              tab === t.id ? 'border-gold-500 text-gray-900' : 'border-transparent text-gray-600 hover:text-gray-900',
            )}
          >
            {t.label}
            {counts[t.id] ? <span className="ml-1 text-xs text-gray-500">{counts[t.id]}</span> : null}
          </button>
        ))}
      </div>
      <div id="stage-tabpanel" role="tabpanel" aria-labelledby={`stage-tab-${tab}`}>
        {tab === 'steps' && <StepsTab {...props} />}
        {tab === 'people' && <PeopleTab {...props} />}
        {tab === 'forms' && <FormsTab {...props} />}
        {tab === 'time' && <TimeTab {...props} />}
      </div>
    </div>
  );
}

// ─── Steps ───────────────────────────────────────────────────────────────────

function StepsTab({ data, stageStatuses, onChange, onMakeStart, connections }: Props) {
  const free = A.unusedStatuses(data, stageStatuses);

  const group = (kind: A.ActionKind, title: string, hint: string) => {
    const refs = A.actionRefs(data).filter((r) => r.kind === kind);
    const other: A.ActionKind = kind === 'primary' ? 'secondary' : 'primary';
    return (
      <Block title={title} hint={hint}>
        <SortableList
          items={refs}
          nameOf={(r) => r.action.stage_status_name ?? 'action'}
          keyOf={(r) => r.action.stage_status_id}
          onMove={(from, to) => onChange(A.moveAction(data, { kind, index: from }, { kind, index: to }))}
          onRemove={(i) => onChange(A.removeAction(data, kind, i))}
        >
          {(r) => (
            <div className="flex items-start gap-1">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gray-900">{r.action.stage_status_name ?? 'Action'}</div>
                <div className="text-xs text-gray-600">
                  {r.action.behavior ? BEHAVIOR_HELP[r.action.behavior] : ''}
                </div>
              </div>
              <IconButton
                label={kind === 'primary' ? 'Move to "More actions"' : 'Move to main buttons'}
                onClick={() =>
                  onChange(A.moveAction(data, { kind, index: r.index }, { kind: other, index: Infinity }))
                }
              >
                <ArrowLeftRight size={13} />
              </IconButton>
            </div>
          )}
        </SortableList>
        <Dropdown
          trigger={['click']}
          disabled={free.length === 0}
          menu={{
            items: free.map((s) => ({
              key: s.id,
              label: (
                <span>
                  <span className="block text-sm">{s.name}</span>
                  <span className="block text-xs text-gray-500">{BEHAVIOR_HELP[s.behavior]}</span>
                </span>
              ),
            })),
            onClick: ({ key }) => {
              const s = free.find((x) => x.id === key);
              if (s) onChange(A.addAction(data, kind, s));
            },
          }}
        >
          <span className="block">
            <AddButton label={free.length ? 'Add action' : 'Every action is already used'} disabled={!free.length} />
          </span>
        </Dropdown>
      </Block>
    );
  };

  return (
    <>
      <section className="py-4 border-b border-gray-100 space-y-3">
        <Input
          label="Stage name"
          aria-label="Stage name"
          value={data.label}
          maxLength={100}
          onChange={(e) => onChange({ ...data, label: e.target.value }, 'label')}
        />
        <Textarea
          label="What happens here (optional)"
          aria-label="What happens here"
          value={data.additional_data?.description ?? ''}
          maxLength={500}
          autoSize={{ minRows: 2, maxRows: 5 }}
          onChange={(e) =>
            onChange(
              { ...data, additional_data: { ...data.additional_data, description: e.target.value || undefined } },
              'description',
            )
          }
        />
        <Toggle
          label="Tickets start here"
          hint={data.is_initial_stage ? 'To change this, pick another stage as the start.' : undefined}
          checked={!!data.is_initial_stage}
          disabled={!!data.is_initial_stage}
          onChange={onMakeStart}
        />
      </section>
      {group('primary', 'Main buttons', 'Shown first to the person working on the ticket.')}
      {group('secondary', 'More actions', 'Less common choices, such as Hold or Return.')}
      <Block title="What comes next">{connections}</Block>
    </>
  );
}

// ─── People ──────────────────────────────────────────────────────────────────

function PeopleTab({ data, siteId, onChange }: Props) {
  const names = useNames(siteId);
  const { data: users } = useUserDirectory(siteId || undefined);
  const refs = A.actionRefs(data);
  const shared = A.stagePolicy(data);
  const [open, setOpen] = useState<string | null>(null);
  const owner = data.additional_data?.defaultAssigneeId;
  const ownerName = data.additional_data?.defaultAssigneeName;
  const people = (users?.items ?? []).map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }));

  return (
    <>
      <Block title="Who owns the work" hint="Tickets reaching this stage are given to this person.">
        <AntSelect
          allowClear
          showSearch
          aria-label="Default owner"
          placeholder="Nobody by default"
          style={{ width: '100%' }}
          value={owner ?? undefined}
          optionFilterProp="label"
          options={
            owner && !people.some((p) => p.value === owner)
              ? [...people, { value: owner, label: ownerName ?? 'Person no longer available' }]
              : people
          }
          onChange={(id?: string) =>
            onChange({
              ...data,
              additional_data: {
                ...data.additional_data,
                defaultAssigneeId: id,
                defaultAssigneeName: id ? names.user(id) : undefined,
              },
            })
          }
        />
      </Block>

      {refs.length === 0 && <p className="py-4 text-sm text-gray-600">Add an action under Steps first.</p>}

      {refs.length > 0 && (
        <Block title="Approval" hint="Choose which actions need someone to approve them.">
          {refs.map((r) => {
            const name = r.action.stage_status_name ?? 'Action';
            const own = A.hasOwnPolicy(data, r);
            const p = A.policyAt(data, r.kind, r.index);
            return (
              <div key={r.action.stage_status_id} className="rounded-lg border border-gray-200 px-2 py-1">
                <Toggle
                  label={`"${name}" needs approval`}
                  checked={!!p}
                  onChange={(on) => onChange(A.setNeedsApproval(data, r, on))}
                />
                {p && (refs.filter((x) => A.policyAt(data, x.kind, x.index)).length > 1 || own) && (
                  <label className="flex items-center gap-2 px-1 pb-1.5 text-xs text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={own}
                      onChange={(e) =>
                        onChange(e.target.checked ? A.setOwnPolicy(data, r, p) : A.followStagePolicy(data, r))
                      }
                    />
                    Use different approvers for this action
                  </label>
                )}
                {p && own && (
                  <div className="border-t border-gray-100 px-1 py-2.5">
                    <ApprovalRuleForm
                      value={p}
                      siteId={siteId}
                      onChange={(next) => onChange(A.setOwnPolicy(data, r, next))}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </Block>
      )}

      {shared && (
        <Block title="Approvers for this stage" hint="Used by every action above, except those with their own approvers.">
          <ApprovalRuleForm
            value={shared}
            siteId={siteId}
            onChange={(next) => onChange(A.setStagePolicy(data, next))}
          />
        </Block>
      )}

      {refs.length > 0 && (
        <Block title="Who can use each action" hint="Leave empty to allow anyone who can move tickets.">
          {refs.map((r) => {
            const id = r.action.stage_status_id;
            const roles = r.action.roles_id ?? [];
            const staff = r.action.employees_id ?? [];
            const who = [...roles.map((x) => names.role(x) ?? 'a role'), ...staff.map((x) => names.user(x) ?? 'a person')];
            const expanded = open === id;
            const name = r.action.stage_status_name ?? 'Action';
            return (
              <div key={id} className="rounded-lg border border-gray-200 px-3 py-2">
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-gray-900">{name}</div>
                    <div className="text-xs text-gray-600">{who.length ? who.join(', ') : 'Anyone who can move tickets'}</div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={expanded}
                    aria-label={`${expanded ? 'Close' : 'Change'} who can use ${name}`}
                    onClick={() => setOpen(expanded ? null : id)}
                  >
                    {expanded ? 'Done' : 'Change'}
                  </Button>
                </div>
                {expanded && (
                  <div className="space-y-2 pt-2 pb-1">
                    <RoleMultiSelect
                      value={roles}
                      onChange={(roles_id) => onChange(A.updateAction(data, r.kind, r.index, { roles_id }))}
                      placeholder="Roles"
                      label={`Roles that can use ${name}`}
                      siteId={siteId}
                    />
                    <UserMultiSelect
                      value={staff}
                      onChange={(employees_id) => onChange(A.updateAction(data, r.kind, r.index, { employees_id }))}
                      placeholder="People"
                      label={`People who can use ${name}`}
                      siteId={siteId}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </Block>
      )}
    </>
  );
}

// ─── Forms ───────────────────────────────────────────────────────────────────

const access = (roles: { name: string }[] = [], people: { name: string }[] = [], none: string) =>
  [...roles, ...people].map((x) => x.name).join(', ') || none;

function FormsTab({ workflowId, siteId, data, onChange }: Props) {
  const [formEdit, setFormEdit] = useState<number | 'new' | null>(null);
  const [childEdit, setChildEdit] = useState<number | 'new' | null>(null);
  const forms = [...(data.formBindings ?? [])].sort((a, b) => a.position - b.position);
  const children = data.childTriggers ?? [];
  const setForms = (next: typeof forms) =>
    onChange({ ...data, formBindings: next.map((f, i) => ({ ...f, position: i })) });
  const setChildren = (next: typeof children) =>
    onChange({ ...data, childTriggers: next.map((c, i) => ({ ...c, order: i })) });

  return (
    <>
      <Block title="Forms" hint="Shown to people in this order.">
        <SortableList
          items={forms}
          nameOf={(f) => f.formTitle ?? 'form'}
          keyOf={(f) => f.formId}
          onMove={(a, b) => setForms(A.moveItem(forms, a, b))}
          onRemove={(i) => setForms(forms.filter((_, x) => x !== i))}
        >
          {(f, i) => (
            <div className="flex items-start gap-1">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gray-900 break-words">{f.formTitle ?? 'Form'}</div>
                <div className="text-xs text-gray-600">
                  {f.isRequired ? 'Required' : 'Optional'}
                  {f.fillMode === 'EACH' ? ' · one copy per person' : ''}
                </div>
                <div className="text-xs text-gray-600">Filled by {access(f.fillRoleLabels, f.fillUserLabels, 'anyone')}</div>
              </div>
              <IconButton label={`Edit ${f.formTitle ?? 'form'}`} onClick={() => setFormEdit(i)}>
                <Pencil size={13} />
              </IconButton>
            </div>
          )}
        </SortableList>
        <AddButton label="Add a form" onClick={() => setFormEdit('new')} />
      </Block>

      <Block title="Child tickets" hint="Linked tickets people can raise from this stage.">
        <SortableList
          items={children}
          nameOf={(c) => c.childWorkflowName ?? 'child ticket'}
          keyOf={(c) => c.childWorkflowId}
          onMove={(a, b) => setChildren(A.moveItem(children, a, b))}
          onRemove={(i) => setChildren(children.filter((_, x) => x !== i))}
        >
          {(c, i) => (
            <div className="flex items-start gap-1">
              <div className="flex-1 min-w-0">
                <div className="text-sm font-medium text-gray-900 break-words">{c.childWorkflowName ?? 'Workflow'}</div>
                <div className="text-xs text-gray-600">
                  {c.allowMultiple ? 'Several allowed' : 'Only one'}
                  {c.isBlocking ? ' · must be closed before the ticket moves on' : ''}
                </div>
              </div>
              <IconButton label={`Edit ${c.childWorkflowName ?? 'child ticket'}`} onClick={() => setChildEdit(i)}>
                <Pencil size={13} />
              </IconButton>
            </div>
          )}
        </SortableList>
        <AddButton label="Allow a child ticket" onClick={() => setChildEdit('new')} />
      </Block>

      <StageFormBindingEditor
        isOpen={formEdit !== null}
        onClose={() => setFormEdit(null)}
        stageName={data.label}
        existing={forms}
        workflowSiteId={siteId}
        editIndex={typeof formEdit === 'number' ? formEdit : null}
        onSave={(b, i) => setForms(i == null ? [...forms, b] : forms.map((f, x) => (x === i ? b : f)))}
      />
      <ChildTriggerEditor
        isOpen={childEdit !== null}
        onClose={() => setChildEdit(null)}
        stageName={data.label}
        currentWorkflowId={workflowId}
        existing={children}
        editIndex={typeof childEdit === 'number' ? childEdit : null}
        onSave={(t, i) => setChildren(i == null ? [...children, t] : children.map((c, x) => (x === i ? t : c)))}
      />
    </>
  );
}

// ─── Time ────────────────────────────────────────────────────────────────────

function TimeTab({ data, onChange }: Props) {
  const { modal } = App.useApp();
  const { data: capabilities } = useWorkflowCapabilities();
  const [editing, setEditing] = useState(false);
  const sla = data.sla ?? null;

  return (
    <>
      <Block title="Time limit" hint="A ticket is overdue when it stays here longer than this.">
        {sla ? (
          <div className="rounded-lg border border-gray-200 p-3">
            <div className="text-sm font-medium text-gray-900">{formatHours(sla.duration / 3600)}</div>
            <ul className="text-xs text-gray-600 mt-1 space-y-0.5">
              <li>{sla.calendarId ? 'Counts working hours only' : 'Counts every hour'}</li>
              {sla.pauseOnHold && <li>Pauses while the ticket is on hold</li>}
              {sla.pauseOnExtensionPending && <li>Pauses while an extension is being decided</li>}
              {sla.thresholds.map((t) => (
                <li key={`${t.name}-${t.percentage}`}>
                  {t.name}: at {t.percentage}% of the time
                </li>
              ))}
            </ul>
            <div className="flex gap-2 mt-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  modal.confirm({
                    title: 'Remove the time limit?',
                    content: `Tickets at "${data.label}" will never be overdue. You can undo this.`,
                    okText: 'Remove',
                    centered: true,
                    onOk: () => onChange({ ...data, sla: null }),
                  })
                }
              >
                Remove
              </Button>
            </div>
          </div>
        ) : (
          <AddButton label="Set a time limit" onClick={() => setEditing(true)} />
        )}
      </Block>
      {capabilities?.email && (
        <Block title="E-mail">
          <Toggle
            label="E-mail people when a ticket arrives here"
            checked={!!data.email_notification}
            onChange={(email_notification) => onChange({ ...data, email_notification })}
          />
        </Block>
      )}
      <SlaPolicyEditor
        isOpen={editing}
        onClose={() => setEditing(false)}
        stageName={data.label}
        value={sla}
        onSave={(next) => onChange({ ...data, sla: next })}
      />
    </>
  );
}

