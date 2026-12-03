import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Download, Inbox, Plus, Trash2 } from 'lucide-react';
import { downloadMyRequestsWorkbook, listCases, apiErrorMessage } from '../../api/mosaic';
import type { MosaicCase } from '../../api/mosaicTypes';
import { useAuth } from '../../context/AuthContext';
import { formatDay, formatScore } from '../../design-system/tokens';
import type { Band, CaseStatus } from '../../design-system/tokens';
import { CaseAnalyticsPanel } from '../analytics';
import { canSubmitCases, canSeeRequesterAnalytics, getHomePath } from '../roleHome';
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
import { DiscardDraftDialog } from '../components/DiscardDraftDialog';
import type { DiscardableDraft } from '../components/DiscardDraftDialog';

const PAGE_SIZE = 10;

const DECIDED: CaseStatus[] = ['Approved', 'Admitted', 'Deprioritized', 'Rejected', 'Redirected'];

type SortKey = 'title' | 'submittedAt' | 'globalRank';
type SortDir = 'asc' | 'desc';

function requestTime(row: MosaicCase) {
  const raw = row.submittedAt || row.createdAt;
  return raw ? new Date(raw).getTime() : 0;
}

function compareRequests(a: MosaicCase, b: MosaicCase, key: SortKey, dir: SortDir) {
  const sign = dir === 'asc' ? 1 : -1;
  if (key === 'title') {
    return (a.title || 'Untitled draft').localeCompare(b.title || 'Untitled draft', undefined, { sensitivity: 'base' }) * sign;
  }
  if (key === 'globalRank') {
    const ar = typeof a.globalRank === 'number' ? a.globalRank : null;
    const br = typeof b.globalRank === 'number' ? b.globalRank : null;
    if (ar == null && br == null) return 0;
    if (ar == null) return 1;
    if (br == null) return -1;
    return (ar - br) * sign;
  }
  return (requestTime(a) - requestTime(b)) * sign;
}

export default function MyRequestsPage() {
  const { activeOrganization } = useAuth();
  const location = useLocation();
  const [cases, setCases] = useState<MosaicCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [discardTarget, setDiscardTarget] = useState<DiscardableDraft | null>(null);
  const canSeeAnalytics = canSeeRequesterAnalytics(activeOrganization);
  const canSubmit = canSubmitCases(activeOrganization);
  const [activeTab, setActiveTab] = useState<'data' | 'analytics'>('data');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [exporting, setExporting] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('submittedAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const rows = await listCases({ mine: true });
        if (!cancelled) {
          setCases(rows);
          setPage(1);
        }
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load cases'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeOrganization?._id]);

  const orderedCases = useMemo(
    () => [...cases].sort((a, b) => compareRequests(a, b, sortKey, sortDir)),
    [cases, sortKey, sortDir],
  );

  const handleDiscarded = (draft: DiscardableDraft) => {
    setCases((current) => current.filter((row) => row._id !== draft._id));
    setDiscardTarget(null);
    setNotice(`Draft "${draft.title?.trim() || 'Untitled draft'}" was discarded.`);
  };

  const toggleSort = (key: SortKey) => {
    setPage(1);
    if (sortKey === key) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(key);
    setSortDir(key === 'title' || key === 'globalRank' ? 'asc' : 'desc');
  };

  const counts = useMemo(() => {
    const drafts = cases.filter((row) => row.status === 'Draft').length;
    const decided = cases.filter((row) => DECIDED.includes(row.status as CaseStatus)).length;
    return { drafts, decided };
  }, [cases]);

  const filteredCases = useMemo(
    () => orderedCases.filter((row) => caseMatchesQuery(query, row.title, row.caseId)),
    [orderedCases, query],
  );
  const totalPages = Math.max(1, Math.ceil(filteredCases.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleCases = filteredCases.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <Page>
      <PageBanner
        eyebrow="Requester"
        title="My requests"
        description="Everything you have started, from unfinished drafts through to the CIO's decision. Sort the list by request date, global rank, or title."
        icon={<Inbox className="h-4 w-4" strokeWidth={2} />}
        art="requests"
        stats={
          loading || activeTab === 'analytics'
            ? undefined
            : [
                { label: 'Total', value: cases.length },
                {
                  label: 'Drafts',
                  value: counts.drafts,
                  tone: counts.drafts > 0 ? 'warn' : 'default',
                },
                { label: 'Decided', value: counts.decided },
              ]
        }
        action={
          canSubmit ? (
            <Link
              to="/intake"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-[13px] font-medium tracking-header text-brand-fg shadow-e2 transition-[background-color,box-shadow] duration-150 ease-premium hover:bg-brand-hover hover:shadow-glow"
            >
              <Plus className="h-4 w-4" strokeWidth={2.25} />
              New intake
            </Link>
          ) : undefined
        }
      />

      {canSeeAnalytics && (
        <SegmentedTabs
          aria-label="My requests views"
          className="mb-4"
          value={activeTab}
          onChange={(id) => setActiveTab(id as 'data' | 'analytics')}
          tabs={[
            { id: 'data', label: 'Requests', count: cases.length },
            { id: 'analytics', label: 'Analytics' },
          ]}
        />
      )}

      {error && <Alert onDismiss={() => setError('')}>{error}</Alert>}
      {notice && (
        <Alert tone="success" onDismiss={() => setNotice('')}>
          {notice}
        </Alert>
      )}

      {activeTab === 'analytics' && canSeeAnalytics ? (
        <CaseAnalyticsPanel variant="requests" mine />
      ) : (
        <Panel className="overflow-hidden">
          {loading ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-3/4" />
            </div>
          ) : cases.length === 0 ? (
            <EmptyState
              title="No requests yet"
              hint="Start an intake to create a draft, then submit it when you are ready."
              action={
                canSubmit ? (
                  <Link
                    to="/intake"
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-[13px] font-medium tracking-header text-brand-fg shadow-e2 transition-colors duration-150 ease-premium hover:bg-brand-hover"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.25} />
                    Start intake
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <>
              <TableToolbar>
                <TableCount
                  page={currentPage}
                  pageSize={PAGE_SIZE}
                  totalItems={filteredCases.length}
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
                    disabled={exporting || cases.length === 0}
                    onClick={() => {
                      setExporting(true);
                      setError('');
                      downloadMyRequestsWorkbook()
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

              {filteredCases.length === 0 ? (
                <EmptyState
                  title="No matching requests"
                  hint="No request matches that name or ID."
                />
              ) : (
              <>
              <DataTable minWidth={980}>
                <Thead>
                  <Th onSort={() => toggleSort('title')} sortDirection={sortKey === 'title' ? sortDir : null}>
                    Case
                  </Th>
                  <Th onSort={() => toggleSort('submittedAt')} sortDirection={sortKey === 'submittedAt' ? sortDir : null}>
                    Request date
                  </Th>
                  <Th
                    align="right"
                    onSort={() => toggleSort('globalRank')}
                    sortDirection={sortKey === 'globalRank' ? sortDir : null}
                  >
                    Global rank
                  </Th>
                  <Th>Band</Th>
                  <Th align="right">Priority</Th>
                  <Th>Status</Th>
                  {canSubmit && (
                    <Th align="right">
                      <span className="sr-only">Actions</span>
                    </Th>
                  )}
                </Thead>
                <Tbody>
                  {visibleCases.map((row) => {
                    const isDraft = row.status === 'Draft';
                    const href = isDraft ? `/intake/${row._id}` : `/cases/${row.caseId}`;
                    const returnTo = { returnTo: `${location.pathname}${location.search}` };
                    const requestDate = row.submittedAt || row.createdAt;

                    return (
                      <Tr key={row._id} className="group">
                        <Td>
                          <Link
                            to={href}
                            state={returnTo}
                            className="block min-w-0 no-underline hover:no-underline"
                          >
                            <span className="block truncate text-[13px] font-medium tracking-header text-fg group-hover:text-brand-ink dark:group-hover:text-brand">
                              {row.title || 'Untitled draft'}
                            </span>
                            <span className="mt-0.5 block font-mono text-[10.5px] leading-data text-fg-subtle">
                              {/* A draft has no case ID; it is given on submission. */}
                              {isDraft ? 'Draft · no case ID yet' : row.caseId}
                            </span>
                          </Link>
                        </Td>
                        <Td numeric className="whitespace-nowrap text-fg-muted">
                          {requestDate ? formatDay(requestDate) : <Empty />}
                        </Td>
                        <Td align="right" numeric>
                          {typeof row.globalRank === 'number' ? row.globalRank : <Empty />}
                        </Td>
                        <Td>{row.band ? <BandBadge band={row.band as Band} /> : <Empty />}</Td>
                        <Td align="right" numeric>
                          {typeof row.priorityScore === 'number' ? (
                            formatScore(row.priorityScore)
                          ) : (
                            <Empty />
                          )}
                        </Td>
                        <Td>
                          <StatusChip status={row.status as CaseStatus} />
                        </Td>
                        {canSubmit && (
                          <Td align="right">
                            {isDraft && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDiscardTarget({
                                    _id: row._id,
                                    caseId: row.caseId,
                                    title: row.title,
                                  })
                                }
                                aria-label={`Discard draft ${row.title || 'Untitled draft'}`}
                                title="Discard draft"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-fg-subtle transition-colors hover:border-danger/40 hover:bg-danger/10 hover:text-danger"
                              >
                                <Trash2 className="h-4 w-4" strokeWidth={2} />
                              </button>
                            )}
                          </Td>
                        )}
                      </Tr>
                    );
                  })}
                </Tbody>
              </DataTable>

              <Pagination
                page={currentPage}
                totalItems={filteredCases.length}
                pageSize={PAGE_SIZE}
                onPageChange={setPage}
              />
              </>
              )}
            </>
          )}
        </Panel>
      )}

      <DiscardDraftDialog
        draft={discardTarget}
        onClose={() => setDiscardTarget(null)}
        onDiscarded={handleDiscarded}
      />
    </Page>
  );
}

export function RoleHomeRedirect() {
  const { activeOrganization, user } = useAuth();
  return <Navigate to={getHomePath(activeOrganization, user?.isSuperAdmin)} replace />;
}
