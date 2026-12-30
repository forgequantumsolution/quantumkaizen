/** Raises a child ticket from a step that is set up to offer one. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Button, Input, Modal, Textarea } from '@/components/ui';
import { apiError } from '@/components/record/recordApi';
import { useSpawnChild, type StageChildTrigger } from '@/lib/api/ticket';

export default function RaiseChildModal({ ticketId, trigger, onClose }: { ticketId: string; trigger: StageChildTrigger; onClose: () => void }) {
  const navigate = useNavigate();
  const spawn = useSpawnChild(ticketId);
  const [title, setTitle] = useState(trigger.child_workflow_name);
  const [description, setDescription] = useState('');

  const submit = async () => {
    try {
      const res = await spawn.mutateAsync({
        childWorkflowId: trigger.child_workflow_id, parentStageId: trigger.parent_stage_id,
        title: title.trim(), description: description.trim() || undefined,
      });
      toast.success(`${trigger.child_workflow_name} raised`);
      onClose();
      if (res?.ticketId) navigate(`/tickets/${res.ticketId}`);
    } catch (e) {
      toast.error(apiError(e, 'The child ticket could not be raised.'));
    }
  };

  return (
    <Modal
      isOpen onClose={onClose} title={`Raise ${trigger.child_workflow_name}`} size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={spawn.isPending}>Cancel</Button>
          <Button variant="primary" onClick={submit} isLoading={spawn.isPending} disabled={spawn.isPending || !title.trim()}>Raise</Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-gray-700">
          The new ticket is linked to this one.{trigger.is_blocking && ' This ticket cannot move on until the new one is closed.'}
        </p>
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={250} />
        <Textarea label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={5000} />
      </div>
    </Modal>
  );
}
