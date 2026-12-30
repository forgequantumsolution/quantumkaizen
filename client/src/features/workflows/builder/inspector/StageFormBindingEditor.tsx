/**
 * Canvas-state form binding editor (add or edit).
 *
 * Picks one form via antd Select (backend-searchable form list) and configures
 * its per-form access:
 *   - Fill roles (required ≥1) + fill users — who may enter & submit.
 *   - Fill mode — ANYONE (one shared copy) or EACH (one copy per person).
 *   - View-only roles + users — who may see the form but never fill it.
 *
 * Calls `onSave(binding, editIndex)` — the parent updates
 * `node.data.formBindings` via `onChange`. No POST happens here; the binding
 * (and its access lists) materialise as a `StageFormBinding` row on Publish.
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Select as AntSelect, Spin } from 'antd';
import { Button, Modal, Select } from '@/components/ui';
import type {
  EmbeddedFormBinding,
  FormAccessRef,
  FormFillMode,
} from '../builder.types';
import { useForms } from '@/features/forms/hooks';
import { RoleMultiSelect, UserMultiSelect } from './pickers';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  stageName: string;
  existing: EmbeddedFormBinding[];
  /** The workflow's owning site (null = global). Scopes the form fill/view
   *  role & user pickers to that site (docs/workflow-site-ownership-plan.md). */
  workflowSiteId?: string | null;
  /** When non-null, the editor edits the binding at this index (form locked). */
  editIndex?: number | null;
  onSave: (binding: EmbeddedFormBinding, editIndex?: number | null) => void;
}

interface FormListItem {
  id: string;
  title: string;
  version: number;
  status: string;
}

const toRefs = (ids: string[], labels: Record<string, string>): FormAccessRef[] =>
  ids.map((id) => ({ id, name: labels[id] ?? id }));

export default function StageFormBindingEditor({
  isOpen,
  onClose,
  stageName,
  existing,
  workflowSiteId,
  editIndex = null,
  onSave,
}: Props) {
  const isEdit = editIndex != null;
  const editing = isEdit ? existing[editIndex as number] : undefined;

  const [formId, setFormId] = useState<string | null>(null);
  const [isRequired, setIsRequired] = useState(true);
  const [fillMode, setFillMode] = useState<FormFillMode>('ANYONE');
  const [fillRoleIds, setFillRoleIds] = useState<string[]>([]);
  const [fillUserIds, setFillUserIds] = useState<string[]>([]);
  const [viewRoleIds, setViewRoleIds] = useState<string[]>([]);
  const [viewUserIds, setViewUserIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);

  // Shared id→name maps fed by the pickers, used to denormalise labels on save.
  const [roleLabels, setRoleLabels] = useState<Record<string, string>>({});
  const [userLabels, setUserLabels] = useState<Record<string, string>>({});
  const mergeRoleLabels = (m: Record<string, string>) =>
    setRoleLabels((prev) => ({ ...prev, ...m }));
  const mergeUserLabels = (m: Record<string, string>) =>
    setUserLabels((prev) => ({ ...prev, ...m }));

  const { data, isFetching } = useForms({
    search: debouncedSearch || undefined,
    page_size: 50,
  });
  // Exclude already-attached forms, but keep the one being edited selectable.
  const excludedIds = new Set(
    existing.filter((_, i) => i !== editIndex).map((b) => b.formId),
  );
  const allForms = ((data?.forms ?? []) as unknown as FormListItem[]).filter(
    // A form that was never published has nothing to fill in yet.
    (f) => !excludedIds.has(f.id) && f.status !== 'DRAFT',
  );

  useEffect(() => {
    if (!isOpen) return;
    if (editing) {
      setFormId(editing.formId);
      setIsRequired(editing.isRequired);
      setFillMode(editing.fillMode ?? 'ANYONE');
      setFillRoleIds(editing.fillRoleIds ?? []);
      setFillUserIds(editing.fillUserIds ?? []);
      setViewRoleIds(editing.viewRoleIds ?? []);
      setViewUserIds(editing.viewUserIds ?? []);
      // Seed label maps from the binding's denormalised labels so already-
      // selected items show their names before any search runs.
      const rl: Record<string, string> = {};
      const ul: Record<string, string> = {};
      for (const r of [...(editing.fillRoleLabels ?? []), ...(editing.viewRoleLabels ?? [])])
        rl[r.id] = r.name;
      for (const u of [...(editing.fillUserLabels ?? []), ...(editing.viewUserLabels ?? [])])
        ul[u.id] = u.name;
      setRoleLabels(rl);
      setUserLabels(ul);
    } else {
      setFormId(null);
      setIsRequired(true);
      setFillMode('ANYONE');
      setFillRoleIds([]);
      setFillUserIds([]);
      setViewRoleIds([]);
      setViewUserIds([]);
      setRoleLabels({});
      setUserLabels({});
    }
    setSearch('');
  }, [isOpen, editIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = () => {
    if (!formId) {
      toast.error('Choose a form');
      return;
    }
    if (fillRoleIds.length === 0) {
      toast.error('Choose at least one role that can fill this form');
      return;
    }
    const picked = allForms.find((f) => f.id === formId);
    const formTitle = picked?.title ?? editing?.formTitle;
    const formVersion = picked?.version ?? editing?.formVersion;
    onSave(
      {
        formId,
        isRequired,
        // Order is set by dragging in the list; a new form goes last.
        position: editing?.position ?? existing.length,
        formTitle,
        formVersion,
        fillMode,
        fillRoleIds,
        fillUserIds,
        viewRoleIds,
        viewUserIds,
        fillRoleLabels: toRefs(fillRoleIds, roleLabels),
        fillUserLabels: toRefs(fillUserIds, userLabels),
        viewRoleLabels: toRefs(viewRoleIds, roleLabels),
        viewUserLabels: toRefs(viewUserIds, userLabels),
      },
      editIndex,
    );
    toast.success(isEdit ? 'Form updated' : 'Form added');
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={`${isEdit ? 'Edit form' : 'Add a form'} — ${stageName}`}
    >
      <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
        <div>
          <label className="text-xs font-medium text-gray-700 mb-1 block">Form</label>
          <AntSelect
            allowClear
            showSearch
            disabled={isEdit}
            style={{ width: '100%' }}
            placeholder="Search forms by title…"
            value={formId ?? undefined}
            onChange={(v: string | undefined) => setFormId(v ?? null)}
            onSearch={setSearch}
            onBlur={() => setSearch('')}
            filterOption={false}
            notFoundContent={isFetching ? <Spin size="small" /> : <span>No forms match</span>}
            options={
              isEdit && editing
                ? [
                    {
                      value: editing.formId,
                      label: editing.formTitle
                        ? `${editing.formTitle}${editing.formVersion ? ` (v${editing.formVersion})` : ''}`
                        : editing.formId,
                    },
                  ]
                : allForms.map((f) => ({
                    value: f.id,
                    label: `${f.title} (v${f.version})`,
                  }))
            }
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
          <input
            type="checkbox"
            checked={isRequired}
            onChange={(e) => setIsRequired(e.target.checked)}
          />
          <span>Must be filled before the ticket can move on</span>
        </label>

        {/* ── Fill access ──────────────────────────────────────────────── */}
        <div className="border-t pt-3 space-y-3">
          <h5 className="text-xs font-semibold text-gray-700 uppercase tracking-wide">
            Who can fill
          </h5>
          <div>
            <label className="text-xs font-medium text-gray-700 mb-1 block">
              Roles <span className="text-red-500">*</span>
            </label>
            <RoleMultiSelect
              value={fillRoleIds}
              onChange={setFillRoleIds}
              onLabels={mergeRoleLabels}
              placeholder="Search roles…"
              siteId={workflowSiteId}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-gray-700 mb-1 block">
              People <span className="text-gray-400">(optional)</span>
            </label>
            <UserMultiSelect
              value={fillUserIds}
              onChange={setFillUserIds}
              onLabels={mergeUserLabels}
              placeholder="Search users by name or email…"
              siteId={workflowSiteId}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-gray-700 mb-1 block">Copies</label>
            <Select
              value={fillMode}
              onChange={(e) => setFillMode(e.target.value as FormFillMode)}
              options={[
                { value: 'ANYONE', label: 'One shared copy' },
                { value: 'EACH', label: 'One copy per person' },
              ]}
            />
            <p className="text-[11px] text-gray-500 mt-1">
              {fillMode === 'ANYONE'
                ? 'One shared copy. Any of the people above can fill it.'
                : 'A separate copy for each person (every member of the selected roles, plus named users). The ticket waits until everyone has submitted.'}
            </p>
          </div>
        </div>

        {/* ── View-only access ─────────────────────────────────────────── */}
        <div className="border-t pt-3 space-y-3">
          <h5 className="text-xs font-semibold text-gray-700 uppercase tracking-wide">
            Who can only read it
          </h5>
          <div>
            <label className="text-xs font-medium text-gray-700 mb-1 block">
              Roles <span className="text-gray-400">(optional)</span>
            </label>
            <RoleMultiSelect
              value={viewRoleIds}
              onChange={setViewRoleIds}
              onLabels={mergeRoleLabels}
              placeholder="Search roles…"
              siteId={workflowSiteId}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-gray-700 mb-1 block">
              People <span className="text-gray-400">(optional)</span>
            </label>
            <UserMultiSelect
              value={viewUserIds}
              onChange={setViewUserIds}
              onLabels={mergeUserLabels}
              placeholder="Search users by name or email…"
              siteId={workflowSiteId}
            />
          </div>
          <p className="text-[11px] text-gray-500">
            Can see the form and its responses, but can never fill it. People in neither list
            have no access.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave}>
            {isEdit ? 'Save' : 'Add form'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
