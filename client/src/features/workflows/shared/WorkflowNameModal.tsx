/** Rename a workflow, or copy it under a new name. */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { Button, Input, Modal } from '@/components/ui';
import { useDuplicateWorkflow, useUpdateWorkflowDetails, workflowErrorMessage } from '@/lib/api/workflow';

export interface NameModalTarget {
  mode: 'rename' | 'duplicate';
  id: string;
  name: string;
}

export default function WorkflowNameModal({
  target,
  onClose,
}: {
  target: NameModalTarget | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const rename = useUpdateWorkflowDetails();
  const duplicate = useDuplicateWorkflow();
  const [name, setName] = useState('');
  const busy = rename.isPending || duplicate.isPending;
  const copying = target?.mode === 'duplicate';

  useEffect(() => {
    if (target) setName(target.mode === 'duplicate' ? `${target.name} (copy)`.slice(0, 200) : target.name);
  }, [target]);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const next = name.trim();
    if (!target || !next || busy) return;
    try {
      if (copying) {
        const res = await duplicate.mutateAsync({ id: target.id, name: next });
        toast.success('Copy created as a draft');
        onClose();
        navigate(`/workflows/${res.workflow.id}/builder`);
      } else {
        await rename.mutateAsync({ id: target.id, name: next });
        toast.success('Workflow renamed');
        onClose();
      }
    } catch (err) {
      toast.error(workflowErrorMessage(err, copying ? 'Could not copy the workflow' : 'Could not rename the workflow'));
    }
  };

  return (
    <Modal
      isOpen={!!target}
      onClose={busy ? () => undefined : onClose}
      title={copying ? 'Duplicate workflow' : 'Rename workflow'}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} isLoading={busy} disabled={busy || !name.trim()}>
            {copying ? 'Create copy' : 'Rename'}
          </Button>
        </>
      }
    >
      <form onSubmit={submit}>
        <Input
          label="Name"
          aria-label="Name"
          autoFocus
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
          helperText={copying ? 'The copy starts as a draft. The original is not changed.' : undefined}
        />
      </form>
    </Modal>
  );
}
