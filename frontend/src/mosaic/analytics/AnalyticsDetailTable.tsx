import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { AnalyticsDetailCase } from '../../api/mosaicTypes';
import { formatDay, formatScore } from '../../design-system/tokens';

const PAGE_SIZE = 10;

export function AnalyticsDetailTable({
  rows,
  emptyHint = 'No cases match the current filters.',
  variant = 'default',
}: {
  rows: AnalyticsDetailCase[];
  emptyHint?: string;
  variant?: 'default' | 'portfolio';
}) {
  const location = useLocation();
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [rows]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return rows.slice(start, start + PAGE_SIZE);
  }, [currentPage, rows]);

  if (!rows.length) {
    return <p className="px-1 py-3 text-[12.5px] text-fg-muted">{emptyHint}</p>;
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
        <span>
          Showing {((currentPage - 1) * PAGE_SIZE) + 1}-{Math.min(currentPage * PAGE_SIZE, rows.length)} of {rows.length}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={currentPage === 1}
            className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-fg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            Previous
          </button>
          <span className="font-mono">
            {currentPage} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            disabled={currentPage === totalPages}
            className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-fg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            Next
          </button>
        </div>
      </div>

      <div className="max-w-full overflow-x-auto">
        <table className={`${variant === 'portfolio' ? 'w-max min-w-full' : 'min-w-full'} text-left`}>
          <caption className="sr-only">Cases underlying the current analytics filters</caption>
          <thead>
            <tr className="border-b border-line bg-sunken text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">
              {variant === 'portfolio' ? (
                <>
                  <th className="px-3 py-2">Case</th>
                  <th className="px-3 py-2">Request date</th>
                  <th className="px-3 py-2">Rank</th>
                  <th className="px-3 py-2">Band</th>
                  <th className="px-3 py-2">Priority</th>
                  <th className="px-3 py-2">Project type</th>
                  <th className="px-3 py-2">Requesting function</th>
                  <th className="px-3 py-2">Project sponsor</th>
                  <th className="px-3 py-2">Financial score</th>
                  <th className="px-3 py-2">Effort score</th>
                  <th className="px-3 py-2">Value score</th>
                  <th className="px-3 py-2">Status</th>
                </>
              ) : (
                <>
                  <th className="px-3 py-2">Case</th>
                  <th className="px-3 py-2">Request date</th>
                  <th className="px-3 py-2">Global rank</th>
                  <th className="px-3 py-2">Band</th>
                  <th className="px-3 py-2">Priority</th>
                  <th className="px-3 py-2">Status</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {pageRows.map((row) => (
              <tr key={row.caseId} className="hover:bg-raised">
                <td className={`px-3 py-2.5 ${variant === 'portfolio' ? 'whitespace-nowrap' : ''}`}>
                  <Link
                    to={`/cases/${encodeURIComponent(row.caseId)}`}
                    state={{ returnTo: `${location.pathname}${location.search}` }}
                    className="hover:text-brand-ink"
                  >
                    <div className="text-[13px] font-medium text-fg">{row.title || 'Untitled'}</div>
                    <div className="font-mono text-[11px] text-fg-subtle">{row.caseId}</div>
                  </Link>
                </td>
                {variant === 'portfolio' ? (
                  <>
                    <td className="px-3 py-2.5 whitespace-nowrap text-[12px] text-fg-muted">
                      {row.submittedAt ? formatDay(row.submittedAt) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] tnum">{row.globalRank ?? '-'}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px]">{row.band || '-'}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] tnum">
                      {row.priorityScore != null ? formatScore(row.priorityScore) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-fg-muted">{row.projectType || '-'}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-fg-muted">
                      {row.requestingFunction || row.groupDivision || '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-fg-muted">{row.projectSponsor || '-'}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] tnum">
                      {row.financialScore != null ? formatScore(row.financialScore) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] tnum">
                      {row.effortScore != null ? formatScore(row.effortScore) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] tnum">
                      {row.valueScore != null ? formatScore(row.valueScore) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-fg-muted">{row.status}</td>
                  </>
                ) : (
                  <>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-fg-muted">
                      {row.submittedAt ? formatDay(row.submittedAt) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] tnum">
                      {row.globalRank ?? '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px]">{row.band || '-'}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] tnum">
                      {row.priorityScore != null ? formatScore(row.priorityScore) : '-'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-fg-muted">{row.status}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
