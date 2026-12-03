import { useState } from 'react';
import { apiErrorMessage, reopenEffortValidation } from '../../api/mosaic';
import { Button } from '../ui/Button';

/**
 * Lets an Effort Validator take certified effort scores back before the CIO decides.
 * Confirming withdraws an open CIO review and reopens effort validation.
 */
export function EffortRevision({
  caseId,
  inCioReview,
  onRevised,
}: {
  caseId: string;
  inCioReview: boolean;
  onRevised: (taskId: string) => void | Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await reopenEffortValidation(caseId);
      const taskId = result.task?._id;
      if (!taskId) throw new Error('Effort validation was not reopened');
      await onRevised(taskId);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not reopen effort validation'));
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 border-t border-line/80 pt-3">
      {editing ? (
        <div className="space-y-3">
          <p className="text-[12px] leading-data text-fg-muted">
            This reopens effort validation so you can change the scores.
            {inCioReview
              ? ' The case leaves the CIO desk until you submit the revision.'
              : ' Later review waits until you submit the revision.'}
          </p>
          {error ? <p className="text-[12px] text-danger">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              onClick={() => void submit()}
            >
              Revise scores
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setError('');
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] leading-data text-fg-muted">
            You can change these scores until the CIO decides.
          </p>
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            Revise scores
          </Button>
        </div>
      )}
    </div>
  );
}
