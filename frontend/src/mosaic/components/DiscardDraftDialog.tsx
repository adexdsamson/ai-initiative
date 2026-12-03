import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { apiErrorMessage, deleteDraft } from '../../api/mosaic';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

export interface DiscardableDraft {
  /** Mongo id used by the API. */
  _id: string;
  /** Not shown: a draft has no case ID until it is submitted. */
  caseId?: string;
  title?: string;
}

/**
 * Confirmation for permanently discarding an unsubmitted draft. Shared by the
 * My requests list, the draft's case page and the intake form so the wording and
 * behaviour are identical wherever a requester can discard one.
 *
 * `draft` being set opens the dialog. The body is remounted per draft, so a
 * previous error or busy state never carries over.
 */
export function DiscardDraftDialog({
  draft,
  onClose,
  onDiscarded,
}: {
  draft: DiscardableDraft | null;
  onClose: () => void;
  onDiscarded: (draft: DiscardableDraft) => void;
}) {
  if (!draft) return null;
  return <DiscardDraftDialogBody key={draft._id} draft={draft} onClose={onClose} onDiscarded={onDiscarded} />;
}

function DiscardDraftDialogBody({
  draft,
  onClose,
  onDiscarded,
}: {
  draft: DiscardableDraft;
  onClose: () => void;
  onDiscarded: (draft: DiscardableDraft) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const discard = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await deleteDraft(draft._id);
      onDiscarded(draft);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not discard this draft'));
      setBusy(false);
    }
  };

  const label = draft.title?.trim() || 'Untitled draft';

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Discard this draft?"
      eyebrow="Draft"
      size="sm"
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Keep draft
          </Button>
          <Button variant="destructive" loading={busy} onClick={() => void discard()}>
            Discard draft
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
        <div className="space-y-2 text-[13px] leading-relaxed text-fg-muted">
          <p>
            <span className="font-medium text-fg">{label}</span> and any documents you attached to it
            will be permanently deleted. This cannot be undone.
          </p>
          <p>Only drafts you have not submitted can be discarded.</p>
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
