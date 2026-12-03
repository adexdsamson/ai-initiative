import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CheckCircle2, Download, LayoutDashboard, RefreshCw, Trophy, X } from 'lucide-react';
import { admitCase, apiErrorMessage, downloadPortfolioWorkbook, listPortfolio, reprioritizePortfolio } from '../../api/mosaic';
import type { MosaicCase } from '../../api/mosaicTypes';
import { useAuth } from '../../context/AuthContext';
import { formatDay, formatScore } from '../../design-system/tokens';
import { formatRequesterName } from '../../utils/userDisplay';
import type { Band, CaseStatus } from '../../design-system/tokens';
import { CaseAnalyticsPanel } from '../analytics';
import { canAdmitCases, canReprioritizePortfolio, canSeePortfolioAnalytics } from '../roleHome';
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
import { useReferenceData } from '../hooks/useReferenceData';
import { buildFilterOptions } from '../utils/filterOptions';
import type { FilterOption } from '../utils/filterOptions';

const PAGE_SIZE = 10;

type AdmittedNotice = { caseId: string; title: string };

function requestingFunction(row: MosaicCase) {
  const raw = String(row.groupDivision || '').trim();
  if (/^others?$/i.test(raw)) return row.groupDivisionOther || raw || '—';
  return raw || '—';
}

/** Compact labelled dropdown for the ranking toolbar. Counts show how many cases each choice leaves. */
function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-[11.5px]">
      <span className="font-medium text-fg-subtle">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 w-auto max-w-[14rem] rounded-lg border border-line bg-surface py-0 pl-2.5 pr-7 text-[11.5px] font-medium text-fg outline-none transition-colors duration-150 ease-premium hover:border-line-strong focus:border-brand"
      >
        <option value="">All</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label} ({option.count})
          </option>
        ))}
      </select>
    </label>
  );
}

export default function PortfolioPage() {
  const { activeOrganization } = useAuth();
  const location = useLocation();
  const [rows, setRows] = useState<MosaicCase[]>([]);
  const [rubricChanged, setRubricChanged] = useState(false);
  const [admittedNotices, setAdmittedNotices] = useState<AdmittedNotice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [reprioritizing, setReprioritizing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const canSeeAnalytics = canSeePortfolioAnalytics(activeOrganization);
  const canAdmit = canAdmitCases(activeOrganization);
  const canReprioritize = canReprioritizePortfolio(activeOrganization);
  const [activeTab, setActiveTab] = useState<'data' | 'analytics'>('data');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [divisionChoice, setDivisionChoice] = useState('');
  const [platformChoice, setPlatformChoice] = useState('');
  const [typeChoice, setTypeChoice] = useState('');
  const referenceData = useReferenceData();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const result = await listPortfolio();
        if (!cancelled) {
          setRows(result.portfolio);
          setRubricChanged(result.rubricChanged);
          setPage(1);
        }
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load portfolio'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeOrganization?._id]);

  // Only values that have approved cases behind them, so no choice leads to an empty table.
  const divisionOptions = useMemo(
    () =>
      buildFilterOptions(
        referenceData?.groupDivisions,
        rows.map((row) => row.groupDivision),
        { onlyObserved: true },
      ),
    [rows, referenceData],
  );
  const platformOptions = useMemo(
    () =>
      buildFilterOptions(
        referenceData?.platforms,
        rows.map((row) => row.platform),
        { onlyObserved: true },
      ),
    [rows, referenceData],
  );
  const typeOptions = useMemo(
    () =>
      buildFilterOptions(
        referenceData?.projectTypes,
        rows.map((row) => row.projectType),
        { onlyObserved: true },
      ),
    [rows, referenceData],
  );

  // A choice that has dropped out of the list (e.g. after the queue changed) falls back to "All".
  const valid = (options: FilterOption[], choice: string) =>
    options.some((option) => option.value === choice) ? choice : '';
  const division = valid(divisionOptions, divisionChoice);
  const platform = valid(platformOptions, platformChoice);
  const projectType = valid(typeOptions, typeChoice);
  const filtersActive = Boolean(division || platform || projectType);

  const filteredRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          (!division || row.groupDivision === division) &&
          (!platform || row.platform === platform) &&
          (!projectType || row.projectType === projectType) &&
          caseMatchesQuery(query, row.title, row.caseId),
      ),
    [rows, query, division, platform, projectType],
  );
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleRows = filteredRows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <Page>
      <PageBanner
        eyebrow="Approved"
        title="Portfolio"
        description="Prioritised requests after CIO approval. Admitting a request moves it out of this queue. Deprioritized requests stay here, with their scores, until they are admitted again."
        icon={<LayoutDashboard className="h-4 w-4" strokeWidth={2} />}
        art="portfolio"
      />

      {canSeeAnalytics && (
        <SegmentedTabs
          aria-label="Portfolio views"
          className="mb-4"
          value={activeTab}
          onChange={(id) => setActiveTab(id as 'data' | 'analytics')}
          tabs={[
            { id: 'data', label: 'Ranking', count: rows.length },
            { id: 'analytics', label: 'Analytics' },
          ]}
        />
      )}

      {error && <Alert onDismiss={() => setError('')}>{error}</Alert>}

      {activeTab === 'analytics' && canSeeAnalytics ? (
        <CaseAnalyticsPanel variant="portfolio" />
      ) : (
        <Panel className="overflow-hidden">
          {admittedNotices.length > 0 && (
            <div className="divide-y divide-line border-b border-line">
              {admittedNotices.map((notice) => (
                <div
                  key={notice.caseId}
                  className="relative flex items-start gap-3 py-3.5 pl-5 pr-3 before:absolute before:inset-y-2.5 before:left-0 before:w-[3px] before:rounded-r-full before:bg-success"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" strokeWidth={2} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold tracking-header text-fg">{notice.title}</div>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-fg-muted">
                      {notice.caseId} was admitted and removed from this queue.
                    </p>
                    <Link to="/admitted" className="mt-1 inline-block text-[12px] font-medium text-brand-ink dark:text-brand">
                      View admitted requests
                    </Link>
                  </div>
                  <button
                    type="button"
                    aria-label={`Dismiss notice for ${notice.caseId}`}
                    onClick={() => setAdmittedNotices((current) => current.filter((item) => item.caseId !== notice.caseId))}
                    className="shrink-0 rounded-md p-1 text-fg-subtle hover:bg-raised hover:text-fg"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2.25} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {loading ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              title="No approved cases yet"
              hint="Once the CIO approves a case it lands here with a global rank and its contribution to the portfolio."
              icon={<Trophy className="h-5 w-5" strokeWidth={2} />}
            />
          ) : (
            <>
              <TableToolbar>
                <TableCount
                  page={currentPage}
                  pageSize={PAGE_SIZE}
                  totalItems={filteredRows.length}
                  noun="approved cases"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <FilterSelect
                    label="Group / Division"
                    value={division}
                    options={divisionOptions}
                    onChange={(value) => {
                      setDivisionChoice(value);
                      setPage(1);
                    }}
                  />
                  <FilterSelect
                    label="Platform"
                    value={platform}
                    options={platformOptions}
                    onChange={(value) => {
                      setPlatformChoice(value);
                      setPage(1);
                    }}
                  />
                  <FilterSelect
                    label="Project type"
                    value={projectType}
                    options={typeOptions}
                    onChange={(value) => {
                      setTypeChoice(value);
                      setPage(1);
                    }}
                  />
                  {filtersActive && (
                    <button
                      type="button"
                      onClick={() => {
                        setDivisionChoice('');
                        setPlatformChoice('');
                        setTypeChoice('');
                        setPage(1);
                      }}
                      className="inline-flex h-8 items-center rounded-lg px-2 text-[11.5px] font-medium text-brand-ink hover:underline dark:text-brand"
                    >
                      Clear filters
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  disabled={exporting || filteredRows.length === 0}
                  title={filteredRows.length === 0 ? 'No cases to export' : undefined}
                  onClick={() => {
                    setExporting(true);
                    setError('');
                    // The file holds exactly the cases listed here (search and filters included).
                    const narrowed = filtersActive || query.trim() !== '';
                    downloadPortfolioWorkbook(
                      {
                        groupDivision: division || undefined,
                        platform: platform || undefined,
                        projectType: projectType || undefined,
                      },
                      narrowed ? filteredRows.map((row) => row.caseId) : undefined,
                    )
                      .catch((err) => setError(apiErrorMessage(err, 'Failed to export portfolio')))
                      .finally(() => setExporting(false));
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[12px] font-medium text-fg-muted hover:border-line-strong hover:text-fg disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {exporting ? 'Exporting…' : 'Export Excel'}
                </button>
                <CaseListSearch
                  value={query}
                  onChange={(value) => {
                    setQuery(value);
                    setPage(1);
                  }}
                />
                {canReprioritize && rubricChanged && (
                  <button
                    type="button"
                    disabled={reprioritizing}
                    onClick={() => {
                      const ok = window.confirm(
                        'Recalculate priority scores and bands for this queue using the current prioritisation formula? Each case will be stamped with that rubric version.',
                      );
                      if (!ok) return;
                      setReprioritizing(true);
                      setError('');
                      reprioritizePortfolio()
                        .then(() => listPortfolio())
                        .then((result) => {
                          setRows(result.portfolio);
                          setRubricChanged(result.rubricChanged);
                        })
                        .catch((err) => setError(apiErrorMessage(err, 'Failed to reprioritize')))
                        .finally(() => setReprioritizing(false));
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[12px] font-medium text-fg-muted hover:border-line-strong hover:text-fg disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${reprioritizing ? 'animate-spin' : ''}`} strokeWidth={2} />
                    {reprioritizing ? 'Reprioritizing…' : 'Reprioritize'}
                  </button>
                )}
              </TableToolbar>
              {filteredRows.length === 0 ? (
                <EmptyState
                  title="No matching cases"
                  hint={
                    filtersActive
                      ? 'No approved case matches the search and filters. Clear them to see the whole ranking.'
                      : 'No approved case matches that name or ID.'
                  }
                />
              ) : (
              <>

              <DataTable minWidth={1280}>
                <Thead>
                  <Th>Case</Th>
                  <Th>Request date</Th>
                  <Th align="right">Rank</Th>
                  <Th>Band</Th>
                  <Th align="right">Priority</Th>
                  <Th>Project type</Th>
                  <Th>Requesting function</Th>
                  <Th>Project sponsor</Th>
                  <Th align="right">Financial score</Th>
                  <Th align="right">Effort score</Th>
                  <Th align="right">Value score</Th>
                  <Th>Status</Th>
                  {canAdmit && <Th className="w-px">Actions</Th>}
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
                            {row.title}
                          </span>
                          <span className="mt-0.5 block font-mono text-[10.5px] leading-data text-fg-subtle">
                            {row.caseId}
                          </span>
                        </Link>
                      </Td>
                      <Td numeric className="whitespace-nowrap text-fg-muted">
                        {row.submittedAt ? formatDay(row.submittedAt) : <Empty />}
                      </Td>
                      <Td align="right" numeric className="font-semibold text-fg-subtle">
                        {row.globalRank ?? <Empty />}
                      </Td>
                      <Td>{row.band ? <BandBadge band={row.band as Band} /> : <Empty />}</Td>
                      <Td align="right" numeric className="text-[13px] font-semibold">
                        {typeof row.priorityScore === 'number' ? (
                          formatScore(row.priorityScore)
                        ) : (
                          <Empty />
                        )}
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
                      <Td>
                        <StatusChip status={row.status as CaseStatus} />
                      </Td>
                      {canAdmit && (
                        <Td className="w-px">
                          <button
                            type="button"
                            disabled={busyId === row.caseId}
                            onClick={() => {
                              const ok = window.confirm(
                                `Admit ${row.caseId}? It will leave the prioritisation queue and move to Admitted requests.`,
                              );
                              if (!ok) return;
                              setBusyId(row.caseId);
                              setError('');
                              admitCase(row.caseId)
                                .then(() => {
                                  setAdmittedNotices((current) => [
                                    { caseId: row.caseId, title: row.title || row.caseId },
                                    ...current.filter((item) => item.caseId !== row.caseId),
                                  ]);
                                  return listPortfolio();
                                })
                                .then((result) => {
                                  setRows(result.portfolio);
                                  setRubricChanged(result.rubricChanged);
                                })
                                .catch((err) => setError(apiErrorMessage(err, 'Failed to admit request')))
                                .finally(() => setBusyId(''));
                            }}
                            className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-fg hover:border-line-strong disabled:opacity-60"
                          >
                            {busyId === row.caseId ? 'Admitting…' : 'Admit'}
                          </button>
                        </Td>
                      )}
                    </Tr>
                  ))}
                </Tbody>
              </DataTable>

              <Pagination
                page={currentPage}
                totalItems={filteredRows.length}
                pageSize={PAGE_SIZE}
                onPageChange={setPage}
              />
              </>
              )}
            </>
          )}
        </Panel>
      )}
    </Page>
  );
}
