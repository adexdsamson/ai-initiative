import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Trash2, Upload } from 'lucide-react';
import {
  apiErrorMessage,
  deleteImportBatch,
  downloadImportErrorReport,
  downloadImportTemplate,
  importInitiatives,
  listImportBatches,
  type ImportBatch,
  type ImportResult,
} from '../../api/mosaic';
import { formatDay } from '../../design-system/tokens';
import { Alert, Button } from '../ui';
import { Panel } from '../ui/Panel';

function extractMissingColumns(err: unknown): string[] {
  if (err && typeof err === 'object' && 'response' in err) {
    const data = (err as { response?: { data?: { missingColumns?: string[] } } }).response?.data;
    if (Array.isArray(data?.missingColumns)) return data.missingColumns;
  }
  return [];
}

export default function BulkImportPanel({ onImported }: { onImported?: () => void }) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [error, setError] = useState('');
  const [missingColumns, setMissingColumns] = useState<string[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [deletingId, setDeletingId] = useState('');

  const refreshBatches = async () => {
    setLoadingBatches(true);
    try {
      setBatches(await listImportBatches());
    } catch {
      /* non-fatal; the panel still works without the history */
    } finally {
      setLoadingBatches(false);
    }
  };

  useEffect(() => {
    void refreshBatches();
  }, []);

  const pickFile = (next: File | null) => {
    setResult(null);
    setError('');
    setMissingColumns([]);
    if (next && !next.name.toLowerCase().endsWith('.xlsx')) {
      setError('Please choose an .xlsx spreadsheet.');
      setFile(null);
      return;
    }
    setFile(next);
  };

  const handleUpload = async () => {
    if (!file) return;
    setUploading(true);
    setError('');
    setMissingColumns([]);
    try {
      const outcome = await importInitiatives(file);
      setResult(outcome);
      if (outcome.created > 0) onImported?.();
      await refreshBatches();
      // Keep the file so the user can re-upload after fixing; clear the native input.
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      const missing = extractMissingColumns(err);
      if (missing.length) setMissingColumns(missing);
      setError(apiErrorMessage(err, 'Failed to import initiatives'));
    } finally {
      setUploading(false);
    }
  };

  const handleTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      await downloadImportTemplate();
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to download template'));
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleErrorReport = async () => {
    if (!result?.errors?.length) return;
    try {
      await downloadImportErrorReport(result.errors);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to download error rows'));
    }
  };

  const handleDeleteBatch = async (batch: ImportBatch) => {
    if (
      !window.confirm(
        `Delete all ${batch.remaining} initiative(s) imported from "${batch.fileName || 'this upload'}"? This cannot be undone.`,
      )
    ) {
      return;
    }
    setDeletingId(batch._id);
    setError('');
    try {
      await deleteImportBatch(batch._id);
      await refreshBatches();
      onImported?.();
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to delete import'));
    } finally {
      setDeletingId('');
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <Alert onDismiss={() => setError('')}>
          {error}
          {missingColumns.length > 0 && (
            <div className="mt-1 text-[12px]">
              Missing columns: {missingColumns.join(', ')}
            </div>
          )}
        </Alert>
      )}

      <Panel className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[14px] font-semibold tracking-header text-fg">Upload existing initiatives</h2>
            <p className="mt-1 max-w-[70ch] text-[12.5px] leading-relaxed text-fg-muted">
              Import legacy, already-scored initiatives from the client spreadsheet. Each valid row becomes an
              approved request in the portfolio. Rows are matched on <strong>Request ID</strong>, so re-uploading the
              same file will not create duplicates — fix the error rows and upload again.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={<Download className="h-3.5 w-3.5" strokeWidth={2} />}
            loading={downloadingTemplate}
            onClick={handleTemplate}
          >
            Download template
          </Button>
        </div>

        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pickFile(e.dataTransfer.files?.[0] ?? null);
          }}
          className={`mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition-colors ${
            dragging ? 'border-brand bg-brand-soft' : 'border-line hover:border-line-strong'
          }`}
        >
          <FileSpreadsheet className="h-6 w-6 text-fg-subtle" strokeWidth={1.75} />
          {file ? (
            <div className="text-[13px] font-medium text-fg">{file.name}</div>
          ) : (
            <div className="text-[13px] text-fg-muted">
              Drop an .xlsx file here, or <span className="text-brand">browse</span>
            </div>
          )}
          <div className="text-[11px] text-fg-subtle">Maximum 10 MB</div>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx"
          className="hidden"
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
        />

        <div className="mt-4 flex items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            icon={<Upload className="h-3.5 w-3.5" strokeWidth={2} />}
            loading={uploading}
            disabled={!file}
            onClick={handleUpload}
          >
            Import initiatives
          </Button>
          {file && !uploading && (
            <button
              type="button"
              className="text-[12px] text-fg-subtle hover:text-fg"
              onClick={() => pickFile(null)}
            >
              Clear
            </button>
          )}
        </div>

        {result && (
          <div className="mt-4 rounded-xl border border-line bg-raised/40 p-4">
            <div className="flex items-center gap-2 text-[13px] font-semibold text-fg">
              {result.failed > 0 ? (
                <AlertTriangle className="h-4 w-4 text-warn" strokeWidth={2} />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-success" strokeWidth={2} />
              )}
              Import finished
            </div>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[12.5px]">
              <span className="text-fg-muted">
                Rows read: <strong className="text-fg">{result.totalRows}</strong>
              </span>
              <span className="text-fg-muted">
                Created: <strong className="text-success">{result.created}</strong>
              </span>
              <span className="text-fg-muted">
                Skipped (already imported): <strong className="text-fg">{result.skipped}</strong>
              </span>
              <span className="text-fg-muted">
                Errors: <strong className={result.failed ? 'text-danger' : 'text-fg'}>{result.failed}</strong>
              </span>
            </div>

            {result.errors.length > 0 && (
              <div className="mt-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="text-[12px] font-medium text-fg">
                    {result.errors.length} row(s) need attention
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Download className="h-3.5 w-3.5" strokeWidth={2} />}
                    onClick={handleErrorReport}
                  >
                    Download error rows
                  </Button>
                </div>
                <div className="max-h-64 overflow-auto rounded-lg border border-line">
                  <table className="min-w-full text-left text-[12px]">
                    <thead className="bg-raised text-fg-subtle">
                      <tr>
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">Request ID</th>
                        <th className="px-3 py-2 font-medium">Title</th>
                        <th className="px-3 py-2 font-medium">Problem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.errors.slice(0, 100).map((row) => (
                        <tr key={`${row.row}-${row.importRef}`} className="border-t border-line">
                          <td className="px-3 py-2 text-fg-muted">{row.row}</td>
                          <td className="px-3 py-2 font-mono text-fg-muted">{row.importRef || '—'}</td>
                          <td className="px-3 py-2 text-fg">{row.title || '—'}</td>
                          <td className="px-3 py-2 text-danger">{row.messages.join(' ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {result.errors.length > 100 && (
                  <div className="mt-1 text-[11px] text-fg-subtle">
                    Showing the first 100. Download the error rows for the full list.
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Panel>

      <Panel className="p-5">
        <h2 className="text-[14px] font-semibold tracking-header text-fg">Past uploads</h2>
        <p className="mt-1 text-[12.5px] text-fg-muted">
          Delete a whole upload to remove every initiative it created — useful if a file was compiled incorrectly.
        </p>
        <div className="mt-3 overflow-hidden rounded-lg border border-line">
          <table className="min-w-full text-left text-[12.5px]">
            <thead className="bg-raised text-fg-subtle">
              <tr>
                <th className="px-3 py-2 font-medium">File</th>
                <th className="px-3 py-2 font-medium">When</th>
                <th className="px-3 py-2 font-medium">By</th>
                <th className="px-3 py-2 text-right font-medium">Remaining</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {loadingBatches ? (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-fg-subtle">
                    Loading…
                  </td>
                </tr>
              ) : batches.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-center text-fg-subtle">
                    No uploads yet.
                  </td>
                </tr>
              ) : (
                batches.map((batch) => (
                  <tr key={batch._id} className="border-t border-line">
                    <td className="px-3 py-2 text-fg">{batch.fileName || 'Untitled upload'}</td>
                    <td className="px-3 py-2 text-fg-muted">{batch.createdAt ? formatDay(batch.createdAt) : '—'}</td>
                    <td className="px-3 py-2 text-fg-muted">{batch.uploadedBy || '—'}</td>
                    <td className="px-3 py-2 text-right text-fg-muted">{batch.remaining}</td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        variant="destructive"
                        size="sm"
                        icon={<Trash2 className="h-3.5 w-3.5" strokeWidth={2} />}
                        loading={deletingId === batch._id}
                        disabled={batch.remaining === 0}
                        onClick={() => handleDeleteBatch(batch)}
                      >
                        Delete
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
