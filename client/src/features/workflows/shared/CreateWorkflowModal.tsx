import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { Button, Input, Select, Modal } from '@/components/ui';
import { api } from '@/lib/api';
import { useCreateWorkflow, workflowErrorMessage } from '@/lib/api/workflow';
import { useCreateWorkflowType, useStageStatuses, useWorkflowTypes } from '@/lib/api/workflowLookups';
import { cn } from '@/lib/utils';
import { useAuthStore, useHasPermission } from '@/stores/authStore';
import { serializeFlow } from '../builder/builder.serializer';
import { buildTemplate, TEMPLATES } from '../builder/lib/templates';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export default function CreateWorkflowModal({ isOpen, onClose }: Props) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [typeId, setTypeId] = useState('');
  const [siteId, setSiteId] = useState(''); // '' = Global (all sites)
  const [newTypeOpen, setNewTypeOpen] = useState(false);
  const { data: types = [], isLoading: typesLoading } = useWorkflowTypes();
  const create = useCreateWorkflow();
  const { data: statuses = [] } = useStageStatuses();
  const [templateId, setTemplateId] = useState('blank');
  const [filling, setFilling] = useState(false);
  const busy = create.isPending || filling;

  // Only Super Admin (site.view_all) chooses the owning site; scoped users' new
  // workflows are forced to their own site server-side (workflow-site-ownership).
  const canPickSite = useHasPermission('site.view_all');
  const allowedSites = useAuthStore((s) => s.user?.allowedSites ?? []);

  const reset = () => {
    setName('');
    setTypeId('');
    setSiteId('');
    setNewTypeOpen(false);
    setTemplateId('blank');
  };

  const handleClose = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) return toast.error('Name is required');
    if (!typeId) return toast.error('Type is required');
    try {
      const result = await create.mutateAsync({
        name: name.trim(),
        typeId,
        // Only send siteId when the user may choose it; '' = Global (null).
        // Scoped creators omit it → server forces their own site.
        ...(canPickSite ? { siteId: siteId || null } : {}),
      });
      const template = TEMPLATES.find((t) => t.id === templateId);
      if (template?.stages.length) {
        setFilling(true);
        const g = buildTemplate(template, statuses);
        try {
          await api.post(`/workflows/${result.workflow.id}/draft`, {
            flow_json: serializeFlow(g.nodes, g.edges),
          });
        } catch {
          // The workflow itself exists, so carry on to an empty builder.
          toast.error('The workflow was created, but the template could not be added. Start from an empty page.');
        }
      }
      reset();
      onClose();
      navigate(`/workflows/${result.workflow.id}/builder`);
    } catch (err) {
      toast.error(workflowErrorMessage(err, 'Could not create the workflow'));
    } finally {
      setFilling(false);
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        title="Create workflow"
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={handleClose} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleSubmit}
              isLoading={busy}
              disabled={busy || !name.trim() || !typeId}
            >
              Create and open
            </Button>
          </div>
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset>
            <legend className="text-sm font-medium text-gray-700 mb-1">Start from</legend>
            <div className="grid sm:grid-cols-2 gap-2">
              {TEMPLATES.map((t) => (
                <label
                  key={t.id}
                  className={cn(
                    'flex items-start gap-2.5 rounded-lg border p-3 cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-gold-500',
                    templateId === t.id ? 'border-gold-500 bg-gold-50' : 'border-gray-200 hover:border-gray-400',
                  )}
                >
                  <input
                    type="radio"
                    name="template"
                    className="mt-1"
                    checked={templateId === t.id}
                    onChange={() => setTemplateId(t.id)}
                  />
                  <span>
                    <span className="block text-sm font-medium text-gray-900">{t.name}</span>
                    <span className="block text-xs text-gray-600">
                      {t.summary}
                      {t.stages.length > 0 && ` ${t.stages.length} stages.`}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {templateId !== 'blank' && (
              <p className="text-xs text-gray-600 mt-1.5">
                You choose the approvers yourself before publishing.
              </p>
            )}
          </fieldset>
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1 block">Name</label>
            <Input
              aria-label="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. CAPA Approval"
              autoFocus
              maxLength={200}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-sm font-medium text-gray-700">
                Type <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={() => setNewTypeOpen(true)}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
              >
                <Plus size={12} />
                New type
              </button>
            </div>
            <Select
              aria-label="Type"
              value={typeId}
              onChange={(e) => setTypeId(e.target.value)}
              disabled={typesLoading}
              placeholder="— Select a type —"
              options={types.map((t) => ({ value: t.id, label: t.name }))}
            />
            <p className="text-xs text-gray-500 mt-1">
              Sets the start of the ticket number, such as <code>DOC</code>.
            </p>
          </div>
          {canPickSite && (
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1 block">Site</label>
              <Select
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                options={[
                  { value: '', label: 'All sites' },
                  ...allowedSites.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
                ]}
              />
              <p className="text-xs text-gray-500 mt-1">
                Choose one site to limit the workflow, and the people you can pick, to that site.
              </p>
            </div>
          )}
        </form>
      </Modal>

      <NewWorkflowTypeModal
        isOpen={newTypeOpen}
        onClose={() => setNewTypeOpen(false)}
        onCreated={(t) => {
          setTypeId(t.id);
          setNewTypeOpen(false);
        }}
      />
    </>
  );
}

interface NewTypeProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (type: { id: string; name: string }) => void;
}

function NewWorkflowTypeModal({ isOpen, onClose, onCreated }: NewTypeProps) {
  const [typeName, setTypeName] = useState('');
  const [codePrefix, setCodePrefix] = useState('');
  const [iconName, setIconName] = useState('');
  const createType = useCreateWorkflowType();

  const reset = () => {
    setTypeName('');
    setCodePrefix('');
    setIconName('');
  };

  const handleClose = () => {
    if (createType.isPending) return;
    reset();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = typeName.trim();
    const trimmedPrefix = codePrefix.trim().toUpperCase();
    const trimmedIcon = iconName.trim();
    if (!trimmedName) return toast.error('Name is required');
    try {
      const t = await createType.mutateAsync({
        name: trimmedName,
        ...(trimmedPrefix ? { codePrefix: trimmedPrefix } : {}),
        ...(trimmedIcon ? { iconName: trimmedIcon } : {}),
      });
      toast.success('Type created');
      onCreated({ id: t.id, name: t.name });
      reset();
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data
          ?.error?.message ?? 'Failed to create type';
      toast.error(msg);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="New workflow type"
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={handleClose} disabled={createType.isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            isLoading={createType.isPending}
            disabled={createType.isPending || !typeName.trim()}
          >
            Create
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="text-sm font-medium text-gray-700 mb-1 block">Name</label>
          <Input
            value={typeName}
            onChange={(e) => setTypeName(e.target.value)}
            placeholder="e.g. Document"
            autoFocus
            maxLength={250}
          />
        </div>
        <div>
          <label className="text-sm font-medium text-gray-700 mb-1 block">
            Code prefix <span className="text-gray-400 font-normal">(optional)</span>
          </label>
          <Input
            value={codePrefix}
            onChange={(e) => setCodePrefix(e.target.value.toUpperCase())}
            placeholder="DOC"
            maxLength={20}
            className="font-mono uppercase"
          />
          <p className="text-xs text-gray-500 mt-1">
            Used in ticket IDs like <code>DOC-FQS-001</code>.
          </p>
        </div>
        <div>
          <label className="text-sm font-medium text-gray-700 mb-1 block">
            Icon <span className="text-gray-400 font-normal">(optional)</span>
          </label>
          <Input
            value={iconName}
            onChange={(e) => setIconName(e.target.value)}
            placeholder="e.g. FileText"
            maxLength={100}
          />
        </div>
      </form>
    </Modal>
  );
}
