import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Download, Files } from 'lucide-react';
import { apiErrorMessage, downloadAllRequestsWorkbook, listAllCases } from '../../api/mosaic';
import type { MosaicCase } from '../../api/mosaicTypes';
import { useAuth } from '../../context/AuthContext';
import { formatDay, formatScore } from '../../design-system/tokens';
import { formatRequesterName } from '../../utils/userDisplay';
import type { Band, CaseStatus } from '../../design-system/tokens';
import { canImportInitiatives } from '../roleHome';
import { BandBadge, StatusChip } from '../ui/Chip';
import {
  Alert,
  DataTable,
  Empty,
  EmptyState,
  Page,
  PageBanner,
  Pagination,
  SegmentedTabs,
  Skeleton,
  Tbody,
  Td,
  Th,
  Thead,
  TableCount,
  TableToolbar,
  Tr,
} from '../ui';
import { Panel } from '../ui/Panel';
import { CaseListSearch, caseMatchesQuery } from '../components/CaseListSearch';
import BulkImportPanel from './BulkImportPanel';

const PAGE_SIZE = 10;
const DECIDED: CaseStatus[] = ['Approved', 'Admitted', 'Deprioritized', 'Rejected', 'Redirected'];

type SortKey = 'title' | 'submittedAt' | 'globalRank' | 'priorityScore' | 'status';
type SortDir = 'asc' | 'desc';

function requestTime(row: MosaicCase) {
  const raw = row.submittedAt || row.createdAt;
  return raw ? new Date(raw).getTime() : 0;
}

function requestingFunction(row: MosaicCase) {
  const raw = String(row.groupDivision || '').trim();
  if (/^others?$/i.test(raw)) return row.groupDivisionOther || raw || '—';
  return raw || '—';
}

function compareRows(a: MosaicCase, b: MosaicCase, key: SortKey, dir: SortDir) {
  const sign = dir === 'asc' ? 1 : -1;
  if (key === 'title') {
    return (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base' }) * sign;
  }
  if (key === 'status') {
    return String(a.status || '').localeCompare(String(b.status || '')) * sign;
  }
  if (key === 'globalRank' || key === 'priorityScore') {
    const av = typeof a[key] === 'number' ? a[key] : null;
    const bv = typeof b[key] === 'number' ? b[key] : null;
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    return (av - bv) * sign;
  }
  return (requestTime(a) - requestTime(b)) * sign;
}

export default function AllRequestsPage() {
  const { activeOrganization } = useAuth();
  const location = useLocation();
  const canImport = canImportInitiatives(activeOrganization);
  const [rows, setRows] = useState<MosaicCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('submittedAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [activeTab, setActiveTab] = useState<'requests' | 'import'>('requests');

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const next = await listAllCases();
      setRows(next);
      setPage(1);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to load requests'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [activeOrganization?._id, reload]);

  const toggleSort = (key: SortKey) => {
    setPage(1);
    if (sortKey === key) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(key);
    setSortDir(key === 'title' || key === 'status' || key === 'globalRank' ? 'asc' : 'desc');
  };

  const counts = useMemo(() => {
    const decided = rows.filter((row) => DECIDED.includes(row.status as CaseStatus)).length;
    return {
      inReview: rows.length - decided,
      approved: rows.filter((row) => row.status === 'Approved').length,
      rejected: rows.filter((row) => row.status === 'Rejected').length,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const matched = rows.filter((row) => caseMatchesQuery(query, row.title, row.caseId));
    return [...matched].sort((a, b) => compareRows(a, b, sortKey, sortDir));
  }, [rows, query, sortKey, sortDir]);
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleRows = filteredRows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const direction = (key: SortKey): SortDir | null => (sortKey === key ? sortDir : null);

  return (
    <Page>
      <PageBanner
        eyebrow="Organisation"
        title="All requests"
        description="Every request submitted on the platform, across requesters and stages. Drafts stay on My requests."
        icon={<Files className="h-4 w-4" strokeWidth={2} />}
        art="requests"
        stats={
          loading
            ? undefined
            : [
                { label: 'Submitted', value: rows.length },
                { label: 'In review', value: counts.inReview },
                { label: 'Approved', value: counts.approved },
                { label: 'Rejected', value: counts.rejected },
              ]
        }
      />

      {canImport && (
        <SegmentedTabs
          aria-label="All requests views"
          className="mb-4"
          value={activeTab}
          onChange={(id) => setActiveTab(id as 'requests' | 'import')}
          tabs={[
            { id: 'requests', label: 'Requests', count: rows.length },
            { id: 'import', label: 'Bulk import' },
          ]}
        />
      )}

      {error && <Alert onDismiss={() => setError('')}>{error}</Alert>}

      {canImport && activeTab === 'import' ? (
        <BulkImportPanel onImported={() => void reload()} />
      ) : (
      <Panel className="overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No submitted requests"
            hint="Requests appear here after they leave draft and are submitted."
          />
        ) : (
          <>
            <TableToolbar>
              <TableCount
                page={currentPage}
                pageSize={PAGE_SIZE}
                totalItems={filteredRows.length}
                noun="requests"
              />
              <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                <CaseListSearch
                  value={query}
                  onChange={(value) => {
                    setQuery(value);
                    setPage(1);
                  }}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-fg outline-none placeholder:text-fg-subtle focus:border-brand sm:max-w-md"
                />
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => {
                    setExporting(true);
                    setError('');
                    downloadAllRequestsWorkbook()
                      .catch((err) => setError(apiErrorMessage(err, 'Failed to export requests')))
                      .finally(() => setExporting(false));
                  }}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-medium text-fg hover:border-line-strong disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={2} />
                  {exporting ? 'Exporting…' : 'Export Excel'}
                </button>
              </div>
            </TableToolbar>
            {filteredRows.length === 0 ? (
              <EmptyState title="No matching requests" hint="No request matches that name or ID." />
            ) : (
              <>
                <DataTable minWidth={1280}>
                  <Thead>
                    <Th onSort={() => toggleSort('title')} sortDirection={direction('title')}>Case</Th>
                    <Th onSort={() => toggleSort('submittedAt')} sortDirection={direction('submittedAt')}>Request date</Th>
                    <Th align="right" onSort={() => toggleSort('globalRank')} sortDirection={direction('globalRank')}>Rank</Th>
                    <Th>Band</Th>
                    <Th align="right" onSort={() => toggleSort('priorityScore')} sortDirection={direction('priorityScore')}>Priority</Th>
                    <Th>Project type</Th>
                    <Th>Requesting function</Th>
                    <Th>Project sponsor</Th>
                    <Th align="right">Financial score</Th>
                    <Th align="right">Effort score</Th>
                    <Th align="right">Value score</Th>
                    <Th onSort={() => toggleSort('status')} sortDirection={direction('status')}>Status</Th>
                  </Thead>
                  <Tbody>
                    {visibleRows.map((row) => (
                      <Tr key={row._id} className="group">
                        <Td>
                          <Link
                            to={`/cases/${row.caseId}`}
                            state={{ returnTo: `${location.pathname}${location.search}` }}
                            className="block min-w-0 no-underline hover:no-underline"
                          >
                            <span className="block truncate text-[13px] font-medium tracking-header text-fg group-hover:text-brand-ink dark:group-hover:text-brand">
                              {row.title || 'Untitled'}
                            </span>
                            <span className="mt-0.5 block font-mono text-[10.5px] leading-data text-fg-subtle">
                              {row.caseId}
                            </span>
                          </Link>
                        </Td>
                        <Td numeric className="whitespace-nowrap text-fg-muted">
                          {(row.submittedAt || row.createdAt) ? formatDay(row.submittedAt || row.createdAt || '') : <Empty />}
                        </Td>
                        <Td align="right" numeric>{typeof row.globalRank === 'number' ? row.globalRank : <Empty />}</Td>
                        <Td>{row.band ? <BandBadge band={row.band as Band} /> : <Empty />}</Td>
                        <Td align="right" numeric>
                          {typeof row.priorityScore === 'number' ? formatScore(row.priorityScore) : <Empty />}
                        </Td>
                        <Td className="text-fg-muted">{row.projectType || <Empty />}</Td>
                        <Td className="text-fg-muted">{requestingFunction(row)}</Td>
                        <Td>{formatRequesterName(row.requester)}</Td>
                        <Td align="right" numeric>
                          {typeof row.financialScore === 'number' ? formatScore(row.financialScore) : <Empty />}
                        </Td>
                        <Td align="right" numeric>
                          {typeof row.effortScore === 'number' ? formatScore(row.effortScore) : <Empty />}
                        </Td>
                        <Td align="right" numeric>
                          {typeof row.valueScore === 'number' ? formatScore(row.valueScore) : <Empty />}
                        </Td>
                        <Td><StatusChip status={row.status as CaseStatus} /></Td>
                      </Tr>
                    ))}
                  </Tbody>
                </DataTable>
                <Pagination page={currentPage} totalItems={filteredRows.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
              </>
            )}
          </>
        )}
      </Panel>
      )}
    </Page>
  );
}
