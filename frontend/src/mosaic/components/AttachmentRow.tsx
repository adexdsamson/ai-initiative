import { useEffect, useState } from 'react';
import DOMPurify from 'dompurify';
import { Download, Eye, FileText, X } from 'lucide-react';
import type { CaseAttachment } from '../../api/mosaicTypes';
import {
  apiErrorMessage,
  fetchCaseAttachmentBlob,
  fetchCaseAttachmentPreviewHtml,
  fetchPendingAttachmentBlob,
  fetchPendingAttachmentPreviewHtml,
} from '../../api/mosaic';
import { Button } from '../ui/Button';
import { saveBlobAsFile } from '../../utils/downloadFile';
import { cn } from '../utils/cn';

export const ACCEPT_CASE_FILES =
  '.pdf,.csv,.doc,.docx,.xls,.xlsx,application/pdf,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function formatFileSize(bytes?: number) {
  if (bytes == null || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function canInlinePreview(attachment: Pick<CaseAttachment, 'name' | 'mimeType'>) {
  const mime = (attachment.mimeType || '').toLowerCase();
  const name = (attachment.name || '').toLowerCase();
  if (mime.includes('pdf') || name.endsWith('.pdf')) return 'pdf';
  if (mime.includes('csv') || name.endsWith('.csv') || mime === 'text/plain') return 'csv';
  if (mime.includes('wordprocessingml') || name.endsWith('.docx')) return 'docx';
  if (mime.includes('spreadsheetml') || name.endsWith('.xlsx')) return 'xlsx';
  return null;
}

function sanitizePreviewHtml(raw: string): string {
  return DOMPurify.sanitize(raw, {
    WHOLE_DOCUMENT: true,
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'link', 'meta', 'form', 'input', 'img', 'svg', 'math'],
    FORBID_ATTR: ['href', 'src', 'srcset', 'action', 'formaction', 'xlink:href'],
  });
}

/** Accepts only object URLs minted by this page (blob:<own-origin>/...). */
function toLocalObjectUrl(candidate: string | null): string | null {
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    const expectedPrefix = `blob:${window.location.origin}/`;
    if (parsed.protocol !== 'blob:' || !candidate.startsWith(expectedPrefix)) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

async function loadBlob(opts: {
  caseId?: string;
  attachment: CaseAttachment;
}): Promise<Blob> {
  if (opts.caseId && opts.attachment._id) {
    return fetchCaseAttachmentBlob(opts.caseId, opts.attachment._id, 'inline');
  }
  if (opts.attachment.storageKey) {
    return fetchPendingAttachmentBlob(opts.attachment.storageKey, 'inline');
  }
  throw new Error('File is not available for preview yet');
}

async function loadOfficePreview(opts: {
  caseId?: string;
  attachment: CaseAttachment;
}): Promise<string> {
  if (opts.caseId && opts.attachment._id) {
    return fetchCaseAttachmentPreviewHtml(opts.caseId, opts.attachment._id);
  }
  if (opts.attachment.storageKey) {
    return fetchPendingAttachmentPreviewHtml(opts.attachment.storageKey);
  }
  throw new Error('File is not available for preview yet');
}

export function AttachmentPreviewModal({
  caseId,
  attachment,
  onClose,
}: {
  caseId?: string;
  attachment: CaseAttachment;
  onClose: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const kind = canInlinePreview(attachment);

  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        if (!kind) {
          setError('In-browser preview is available for PDF, CSV, Word (.docx), and Excel (.xlsx). Download to open this file.');
          return;
        }
        if (kind === 'docx' || kind === 'xlsx') {
          const previewHtml = await loadOfficePreview({ caseId, attachment });
          if (!cancelled) setHtml(sanitizePreviewHtml(previewHtml));
          return;
        }
        const raw = await loadBlob({ caseId, attachment });
        if (cancelled) return;
        if ((raw.type || '').includes('json')) {
          throw new Error('File is not available for preview');
        }
        const blob =
          kind === 'pdf' && raw.type !== 'application/pdf'
            ? new Blob([await raw.arrayBuffer()], { type: 'application/pdf' })
            : kind === 'csv' && !raw.type.startsWith('text/')
              ? new Blob([await raw.arrayBuffer()], { type: 'text/csv' })
              : raw;
        if (cancelled) return;
        if (kind === 'csv') {
          setText(await blob.text());
        } else {
          const objectUrl = URL.createObjectURL(blob);
          revoked = objectUrl;
          setUrl(toLocalObjectUrl(objectUrl));
        }
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load preview'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [caseId, attachment, kind]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-fg/40 p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-e3">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-fg">{attachment.name}</div>
            <div className="text-[10.5px] text-fg-subtle">
              {attachment.category}
              {attachment.sizeBytes != null ? ` · ${formatFileSize(attachment.sizeBytes)}` : ''}
            </div>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-fg-subtle hover:bg-sunken"
            onClick={onClose}
            aria-label="Close preview"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-[280px] flex-1 overflow-auto bg-sunken p-3">
          {loading && <p className="p-6 text-[13px] text-fg-subtle">Loading preview…</p>}
          {error && !loading && (
            <p className="p-6 text-[13px] text-fg-muted">{error}</p>
          )}
          {kind === 'pdf' && url && (
            <iframe title="PDF preview" src={url} className="h-[70vh] w-full rounded-lg bg-white" />
          )}
          {kind === 'csv' && text != null && (
            <pre className="overflow-auto rounded-lg border border-line bg-surface p-4 font-mono text-[11.5px] leading-data text-fg">
              {text.slice(0, 80_000)}
              {text.length > 80_000 ? '\n… (truncated)' : ''}
            </pre>
          )}
          {(kind === 'docx' || kind === 'xlsx') && html && (
            <iframe
              title="Document preview"
              sandbox=""
              srcDoc={html}
              className="h-[70vh] w-full rounded-lg bg-white"
            />
          )}
        </div>
      </div>
    </div>
  );
}

export function AttachmentRow({
  caseId,
  attachment,
  onRemove,
  className,
}: {
  caseId?: string;
  attachment: CaseAttachment;
  onRemove?: () => void;
  className?: string;
}) {
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const previewable = Boolean(canInlinePreview(attachment));
  const canDownload = Boolean(caseId && attachment._id) || Boolean(attachment.storageKey);

  const handleDownload = async () => {
    setBusy(true);
    setError('');
    try {
      let blob: Blob;
      if (caseId && attachment._id) {
        blob = await fetchCaseAttachmentBlob(caseId, attachment._id, 'attachment');
      } else if (attachment.storageKey) {
        blob = await fetchPendingAttachmentBlob(attachment.storageKey, 'attachment');
      } else {
        throw new Error('File not stored yet');
      }
      saveBlobAsFile(blob, attachment.name || 'download');
    } catch (err) {
      setError(apiErrorMessage(err, 'Download failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3',
          className,
        )}
      >
        <div className="flex min-w-0 items-start gap-3">
          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-fg-subtle" />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-fg">{attachment.name}</div>
            <div className="text-[10.5px] text-fg-subtle">
              {attachment.category}
              {attachment.sizeBytes != null ? ` · ${formatFileSize(attachment.sizeBytes)}` : ''}
              {!attachment.storageKey && !attachment._id ? ' · pending upload' : ''}
            </div>
            {error && <div className="mt-1 text-[11px] text-danger">{error}</div>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {previewable && canDownload && (
            <Button
              variant="ghost"
              size="sm"
              icon={<Eye className="h-3.5 w-3.5" />}
              onClick={() => setPreview(true)}
            >
              Preview
            </Button>
          )}
          {canDownload && (
            <Button
              variant="soft"
              size="sm"
              loading={busy}
              icon={<Download className="h-3.5 w-3.5" />}
              onClick={handleDownload}
            >
              Download
            </Button>
          )}
          {onRemove && (
            <Button variant="ghost" size="sm" onClick={onRemove}>
              Remove
            </Button>
          )}
        </div>
      </div>
      {preview && (
        <AttachmentPreviewModal
          caseId={caseId}
          attachment={attachment}
          onClose={() => setPreview(false)}
        />
      )}
    </>
  );
}
