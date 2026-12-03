import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Download, ListChecks } from 'lucide-react';
import {
  apiErrorMessage,
  deprioritizeCase,
  downloadAdmittedWorkbook,
  getReferenceData,
  listAdmitted,
} from '../../api/mosaic';
import type { MosaicCase, ReferenceItem } from '../../api/mosaicTypes';
import { useAuth } from '../../context/AuthContext';
import { formatDay, formatScore } from '../../design-system/tokens';
import type { Band, CaseStatus } from '../../design-system/tokens';
import { formatRequesterName } from '../../utils/userDisplay';
import { canDeprioritizeCases } from '../roleHome';
import { BandBadge, StatusChip } from '../ui/Chip';
import {
  Alert,
  DataTable,
  Empty,
  EmptyState,
  Page,
  PageBanner,
  Pagination,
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
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { CaseListSearch, caseMatchesQuery } from '../components/CaseListSearch';

const PAGE_SIZE = 10;

export default function AdmittedRequestsPage() {
  const { activeOrganization } = useAuth();
  const location = useLocation();
  const canDeprioritize = canDeprioritizeCases(activeOrganization);
  const [rows, setRows] = useState<MosaicCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [division, setDivision] = useState('');
  const [divisionOptions, setDivisionOptions] = useState<ReferenceItem[]>([]);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const admitted = await listAdmitted();
    setRows(admitted);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const admitted = await listAdmitted();
        if (!cancelled) {
          setRows(admitted);
          setPage(1);
        }
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load admitted requests'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeOrganization?._id]);

  useEffect(() => {
    let cancelled = false;
    getReferenceData()
      .then((data) => {
        if (!cancelled) setDivisionOptions(data.groupDivisions || []);
      })
      .catch(() => {
        if (!cancelled) setDivisionOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeOrganization?._id]);

  const divisionChoices = useMemo(() => {
    const choices = new Map<string, string>();
    for (const item of divisionOptions) {
      if (item.active === false || !item.value) continue;
      choices.set(item.value, item.label || item.value);
    }
    for (const row of rows) {
      const value = String(row.groupDivision || '').trim();
      if (value && !choices.has(value)) choices.set(value, value);
    }
    return Array.from(choices.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  }, [divisionOptions, rows]);

  const filteredRows = useMemo(
    () =>
      rows.filter((row) => {
        if (!caseMatchesQuery(query, row.title, row.caseId)) return false;
        if (!division) return true;
        return row.groupDivision === division;
      }),
    [rows, query, division],
  );
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleRows = filteredRows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const submitDeprioritize = async () => {
    if (!reasonFor || !reason.trim()) return;
    setBusy(true);
    setError('');
    try {
      await deprioritizeCase(reasonFor, reason.trim());
      setReasonFor(null);
      setReason('');
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to deprioritize request'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <PageBanner
        eyebrow="After prioritisation"
        title="Admitted requests"
        description="Requests admitted after CIO approval and prioritisation. Deprioritising one returns it to the portfolio with its scores kept."
        icon={<ListChecks className="h-4 w-4" strokeWidth={2} />}
        art="portfolio"
        stats={loading ? undefined : [{ label: 'Admitted', value: rows.length }]}
      />

      {error && <Alert onDismiss={() => setError('')}>{error}</Alert>}

      <Panel className="overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No admitted requests"
            hint="Admitted requests leave the portfolio and appear here."
          />
        ) : (
          <>
            <TableToolbar>
              <TableCount
                page={currentPage}
                pageSize={PAGE_SIZE}
                totalItems={filteredRows.length}
                noun="admitted requests"
              />
              <CaseListSearch
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  setPage(1);
                }}
              />
              <label className="grid gap-0.5">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">
                  Group / division
                </span>
                <select
                  value={division}
                  onChange={(event) => {
                    setDivision(event.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-fg"
                >
                  <option value="">All</option>
                  {divisionChoices.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={exporting}
                onClick={() => {
                  setExporting(true);
                  downloadAdmittedWorkbook()
                    .catch((err) => setError(apiErrorMessage(err, 'Failed to export')))
                    .finally(() => setExporting(false));
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[12px] font-medium text-fg-muted hover:border-line-strong hover:text-fg disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting ? 'Exporting…' : 'Export Excel'}
              </button>
            </TableToolbar>
            {filteredRows.length === 0 ? (
              <EmptyState
                title="No matching requests"
                hint="No admitted request matches that name, ID, or group / division."
              />
            ) : (
              <>
                <DataTable minWidth={1100}>
                  <Thead>
                    <Th>Case</Th>
                    <Th>Request date</Th>
                    <Th align="right">Rank at admission</Th>
                    <Th>Band</Th>
                    <Th align="right">Priority</Th>
                    <Th>Project sponsor</Th>
                    <Th>Admitted</Th>
                    <Th>Status</Th>
                    {canDeprioritize && <Th className="w-px">Actions</Th>}
                  </Thead>
                  <Tbody>
                    {visibleRows.map((row) => (
                      <Tr key={row._id}>
                        <Td>
                          <Link
                            to={`/cases/${row.caseId}`}
                            state={{ returnTo: `${location.pathname}${location.search}` }}
                            className="block min-w-0 no-underline hover:no-underline"
                          >
                            <span className="block truncate text-[13px] font-medium text-fg">{row.title}</span>
                            <span className="mt-0.5 block font-mono text-[10.5px] text-fg-subtle">{row.caseId}</span>
                          </Link>
                        </Td>
                        <Td numeric className="whitespace-nowrap text-fg-muted">
                          {row.submittedAt ? formatDay(row.submittedAt) : <Empty />}
                        </Td>
                        <Td align="right" numeric>
                          {row.admission?.rankAtAdmission ?? <Empty />}
                        </Td>
                        <Td>{row.band ? <BandBadge band={row.band as Band} /> : <Empty />}</Td>
                        <Td align="right" numeric>
                          {typeof row.priorityScore === 'number' ? formatScore(row.priorityScore) : <Empty />}
                        </Td>
                        <Td>{formatRequesterName(row.requester)}</Td>
                        <Td className="text-fg-muted">
                          <div>{formatRequesterName(row.admission?.admittedBy, '—')}</div>
                          <div className="text-[11px]">
                            {row.admission?.admittedAt ? formatDay(row.admission.admittedAt) : ''}
                          </div>
                        </Td>
                        <Td>
                          <StatusChip status={row.status as CaseStatus} />
                        </Td>
                        {canDeprioritize && (
                          <Td>
                            <button
                              type="button"
                              onClick={() => {
                                setReasonFor(row.caseId);
                                setReason('');
                              }}
                              className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-fg hover:border-line-strong"
                            >
                              Deprioritize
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

      <Modal
        open={Boolean(reasonFor)}
        onClose={() => {
          if (!busy) setReasonFor(null);
        }}
        size="sm"
        title={`Deprioritize ${reasonFor || ''}`}
        description="This returns the request to the portfolio as Deprioritized and keeps its scores. A reason is required."
        footer={
          <>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReasonFor(null)}>
              Cancel
            </Button>
            <Button size="sm" disabled={busy || !reason.trim()} onClick={() => void submitDeprioritize()}>
              {busy ? 'Saving…' : 'Confirm deprioritize'}
            </Button>
          </>
        }
      >
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={4}
          className="w-full rounded-xl border border-line bg-raised px-3 py-2 text-[13px] text-fg outline-none focus:border-brand"
          placeholder="Reason for deprioritisation"
        />
      </Modal>
    </Page>
  );
}
