import { useEffect, useState } from 'react';
import { Button, Modal, Textarea } from '@/components/ui';
import type { FormIssue } from '../lib/formChecks';

const REASON_MIN = 5;

export default function PublishDialog({
  isOpen,
  noun,
  version,
  nextVersion,
  published,
  used,
  warnings,
  busy,
  onClose,
  onPublish,
}: {
  isOpen: boolean;
  noun: string;
  version: number;
  nextVersion: number;
  published: boolean;
  used: boolean;
  warnings: FormIssue[];
  busy: boolean;
  onClose: () => void;
  onPublish: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (isOpen) setReason('');
  }, [isOpen]);
  const short = published && reason.trim().length < REASON_MIN;
  return (
    <Modal
      isOpen={isOpen}
      onClose={busy ? () => undefined : onClose}
      title={`Publish this ${noun}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Keep editing
          </Button>
          <Button onClick={() => onPublish(reason.trim())} isLoading={busy} disabled={busy || short}>
            {used ? `Publish version ${nextVersion}` : 'Publish'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-gray-800">
        <p>
          {used
            ? `Records already use version ${version}, so it stays as it is. Your changes become version ${nextVersion}.`
            : published
              ? `Nobody has used this ${noun} yet, so version ${version} is updated.`
              : `People can fill in this ${noun} once it is published.`}
        </p>
        {warnings.length > 0 && (
          <section>
            <h4 className="font-semibold text-gray-900">Worth checking</h4>
            <ul className="mt-1 list-disc pl-5 text-amber-800 space-y-0.5">
              {warnings.map((w) => (
                <li key={w.id}>{w.message}</li>
              ))}
            </ul>
          </section>
        )}
        {published && (
          <Textarea
            label="Reason for this change"
            required
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Added cleaning agent batch number as per SOP-QA-014"
          />
        )}
      </div>
    </Modal>
  );
}
