import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, ScrollText } from 'lucide-react';
import api from '../api';
import { saveBlobAsFile } from '../utils/downloadFile';
import { useAuth } from '../context/AuthContext';
import {
  Alert,
  Button,
  Chip,
  DataTable,
  Empty,
  EmptyState,
  Page,
  PageBanner,
  Pagination,
  Skeleton,
  TableCount,
  TableToolbar,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from '../mosaic/ui';
import { Panel } from '../mosaic/ui/Panel';
import { TextInput, TextSelect } from '../mosaic/ui/Field';

interface AuditActionOption {
  value: string;
  label: string;
}
interface AuditCategoryOption {
  value: string;
  label: string;
  actions: AuditActionOption[];
}
interface AuditOrganizationOption {
  _id: string;
  name: string;
  slug?: string;
}
interface AuditMeta {
  categories: AuditCategoryOption[];
  statuses: AuditActionOption[];
  organizations: AuditOrganizationOption[];
}

interface AuditLogItem {
  _id: string;
  action: string;
  category: string;
  status: 'success' | 'failure';
  actor?: { email?: string; username?: string; isSuperAdmin?: boolean };
  organization?: string | null;
  organizationName?: string;
  target?: { type?: string; id?: string; label?: string };
  description?: string;
  metadata?: Record<string, unknown>;
  // Configuration changes store readable text; older entries store a small object.
  before?: unknown;
  after?: unknown;
  timestamp: string;
}

interface AuditListResponse {
  items: AuditLogItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const ALL_ORGS = 'all';
const PAGE_SIZE = 25;

interface Filters {
  organizationId: string;
  category: string;
  action: string;
  status: string;
  actorEmail: string;
  search: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS = (organizationId: string): Filters => ({
  organizationId,
  category: '',
  action: '',
  status: '',
  actorEmail: '',
  search: '',
  from: '',
  to: '',
});

const formatTimestamp = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

const formatAuditValue = (value: unknown): string => {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};

/** On-screen cap for one changed value. The CSV download still has the full text. */
const AUDIT_PREVIEW_LIMIT = 140;

function shortenAuditText(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const flat = line.replace(/\s+/g, ' ').trim();
      if (flat.length <= AUDIT_PREVIEW_LIMIT) return flat;
      return `${flat.slice(0, AUDIT_PREVIEW_LIMIT).trimEnd()} (...)`;
    })
    .join('\n');
}

/**
 * Cell text clamped to two lines. Each long value is already shortened with (...).
 * A click opens the rest of the shortened lines; the download keeps the full text.
 */
function ExpandableText({ text, mono = false }: { text: string; mono?: boolean }) {
  const [open, setOpen] = useState(false);
  if (!text) return <Empty />;
  return (
    <button
      type="button"
      onClick={() => setOpen((prev) => !prev)}
      aria-expanded={open}
      title={open ? 'Click to collapse' : 'Click to show the rest'}
      className={`block w-full cursor-pointer break-words text-left ${
        mono ? 'font-mono text-[12px] text-fg-muted' : ''
      } ${open ? 'whitespace-pre-wrap' : 'line-clamp-2'}`}
    >
      {text}
    </button>
  );
}

export default function AuditTrail() {
  const { activeOrganization, user } = useAuth();
  const isSuperAdmin = user?.isSuperAdmin === true;
  const currentOrgId = activeOrganization?._id || '';

  const defaultOrgId = (): string => {
    if (!isSuperAdmin) return currentOrgId;
    return currentOrgId || ALL_ORGS;
  };

  const [meta, setMeta] = useState<AuditMeta | null>(null);
  const [filters, setFilters] = useState<Filters>(() => EMPTY_FILTERS(defaultOrgId()));
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [defaultApplied, setDefaultApplied] = useState(false);

  const actionLabelById = useMemo(() => {
    const map = new Map<string, string>();
    meta?.categories.forEach((cat) => {
      cat.actions.forEach((action) => map.set(action.value, action.label));
    });
    return map;
  }, [meta]);

  const categoryLabelById = useMemo(() => {
    const map = new Map<string, string>();
    meta?.categories.forEach((cat) => map.set(cat.value, cat.label));
    return map;
  }, [meta]);

  const orgNameById = useMemo(() => {
    const map = new Map<string, string>();
    meta?.organizations.forEach((org) => map.set(org._id, org.name));
    return map;
  }, [meta]);

  const actionsForCategory = useMemo(() => {
    if (!meta) return [] as AuditActionOption[];
    if (!filters.category) return meta.categories.flatMap((cat) => cat.actions);
    return meta.categories.find((cat) => cat.value === filters.category)?.actions || [];
  }, [meta, filters.category]);

  useEffect(() => {
    let cancelled = false;
    api
      .get<AuditMeta>('/audit-logs/meta')
      .then((res) => {
        if (cancelled) return;
        setMeta(res.data);
        setFilters((prev) => {
          if (!isSuperAdmin) {
            if (prev.organizationId === currentOrgId) return prev;
            return { ...prev, organizationId: currentOrgId };
          }
          if (defaultApplied) return prev;
          const exists = currentOrgId && res.data.organizations.some((org) => org._id === currentOrgId);
          return { ...prev, organizationId: exists ? currentOrgId : ALL_ORGS };
        });
        setDefaultApplied(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.response?.data?.error || 'Failed to load audit filters');
      });
    return () => {
      cancelled = true;
    };
  }, [activeOrganization?._id, currentOrgId, defaultApplied, isSuperAdmin]);

  const buildParams = useCallback(
    (forPage: number) => {
      const params: Record<string, string | number> = { page: forPage, limit: PAGE_SIZE };
      if (filters.organizationId) params.organizationId = filters.organizationId;
      if (filters.category) params.category = filters.category;
      if (filters.action) params.action = filters.action;
      if (filters.status) params.status = filters.status;
      if (filters.actorEmail.trim()) params.actorEmail = filters.actorEmail.trim();
      if (filters.search.trim()) params.search = filters.search.trim();
      if (filters.from) params.from = filters.from;
      if (filters.to) params.to = filters.to;
      return params;
    },
    [filters],
  );

  const fetchLogs = useCallback(
    (forPage: number) => {
      setLoading(true);
      setError('');
      api
        .get<AuditListResponse>('/audit-logs', { params: buildParams(forPage) })
        .then((res) => {
          setData(res.data);
          setPage(res.data.page);
        })
        .catch((err) => {
          setError(err?.response?.data?.error || 'Failed to load audit logs');
        })
        .finally(() => setLoading(false));
    },
    [buildParams],
  );

  useEffect(() => {
    if (!defaultApplied) return;
    fetchLogs(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, defaultApplied]);

  const updateFilter = (key: keyof Filters, value: string) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'category') next.action = '';
      return next;
    });
  };

  const resetFilters = () => {
    const scoped =
      isSuperAdmin && currentOrgId && meta?.organizations.some((o) => o._id === currentOrgId)
        ? currentOrgId
        : defaultOrgId();
    setFilters(EMPTY_FILTERS(isSuperAdmin ? scoped : currentOrgId));
  };

  const handleDownloadCsv = async () => {
    setDownloading(true);
    setError('');
    try {
      const response = await api.get('/audit-logs/export.csv', {
        params: buildParams(1),
        responseType: 'blob',
      });
      const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8' });
      saveBlobAsFile(blob, `audit-trail-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch {
      setError('Failed to export CSV');
    } finally {
      setDownloading(false);
    }
  };

  const items = data?.items || [];
  const total = data?.total || 0;

  return (
    <Page>
      <PageBanner
        eyebrow={isSuperAdmin ? 'Platform' : 'Organisation'}
        title="Audit trail"
        description={
          isSuperAdmin
            ? 'Significant activity across the platform. Sensitive details (passwords, tokens, IP addresses) are never recorded.'
            : 'Significant activity in this organisation. Sensitive details (passwords, tokens, IP addresses) are never recorded.'
        }
        icon={<ScrollText className="h-4 w-4" strokeWidth={2} />}
        art="audit"
        stats={
          defaultApplied && !loading
            ? [{ label: 'Matching records', value: total }]
            : undefined
        }
        action={
          <Button
            size="sm"
            variant="secondary"
            loading={downloading}
            disabled={loading}
            icon={<Download className="h-3.5 w-3.5" strokeWidth={2.25} />}
            onClick={() => void handleDownloadCsv()}
          >
            Download CSV
          </Button>
        }
      />

      <Panel className="mb-5 overflow-hidden">
        <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {isSuperAdmin ? (
            <TextSelect
              label="Organization"
              value={filters.organizationId}
              onChange={(e) => updateFilter('organizationId', e.target.value)}
            >
              <option value={ALL_ORGS}>All organizations</option>
              {meta?.organizations.map((org) => (
                <option key={org._id} value={org._id}>
                  {org.name}
                </option>
              ))}
            </TextSelect>
          ) : null}
          <TextSelect
            label="Category"
            value={filters.category}
            onChange={(e) => updateFilter('category', e.target.value)}
          >
            <option value="">All categories</option>
            {meta?.categories.map((cat) => (
              <option key={cat.value} value={cat.value}>
                {cat.label}
              </option>
            ))}
          </TextSelect>
          <TextSelect
            label="Action"
            value={filters.action}
            onChange={(e) => updateFilter('action', e.target.value)}
          >
            <option value="">All actions</option>
            {actionsForCategory.map((action) => (
              <option key={action.value} value={action.value}>
                {action.label}
              </option>
            ))}
          </TextSelect>
          <TextSelect
            label="Status"
            value={filters.status}
            onChange={(e) => updateFilter('status', e.target.value)}
          >
            <option value="">All statuses</option>
            {meta?.statuses.map((status) => (
              <option key={status.value} value={status.value}>
                {status.label}
              </option>
            ))}
          </TextSelect>
          <TextInput
            label="Actor email"
            type="text"
            placeholder="name@example.com"
            value={filters.actorEmail}
            onChange={(e) => updateFilter('actorEmail', e.target.value)}
          />
          <TextInput
            label="Search"
            type="text"
            placeholder="Description, target…"
            value={filters.search}
            onChange={(e) => updateFilter('search', e.target.value)}
          />
          <TextInput
            label="From"
            type="date"
            value={filters.from}
            onChange={(e) => updateFilter('from', e.target.value)}
          />
          <TextInput
            label="To"
            type="date"
            value={filters.to}
            onChange={(e) => updateFilter('to', e.target.value)}
          />
        </div>
        <div className="flex justify-end border-t border-line px-5 py-3">
          <Button size="sm" variant="ghost" onClick={resetFilters}>
            Reset filters
          </Button>
        </div>
      </Panel>

      {error && (
        <Alert onDismiss={() => setError('')} className="mb-5">
          {error}
        </Alert>
      )}

      <Panel className="overflow-hidden">
        {loading && !data ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-3/4" />
          </div>
        ) : !loading && items.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="h-4 w-4" strokeWidth={2} />}
            title="No matching records"
            hint="Widen the filters or clear the date range to see more of the trail."
          />
        ) : (
          <>
            <TableToolbar>
              <TableCount page={page} pageSize={PAGE_SIZE} totalItems={total} noun="records" />
            </TableToolbar>
            <DataTable minWidth={isSuperAdmin ? 1100 : 960}>
              <Thead>
                <Th>Time</Th>
                <Th>Category</Th>
                <Th>Action</Th>
                <Th>Status</Th>
                <Th>Actor</Th>
                {isSuperAdmin ? <Th>Organization</Th> : null}
                <Th>Description</Th>
                <Th>Before</Th>
                <Th>After</Th>
              </Thead>
              <Tbody>
                {items.map((item) => (
                  <Tr key={item._id}>
                    <Td numeric className="whitespace-nowrap text-fg-muted">
                      {formatTimestamp(item.timestamp)}
                    </Td>
                    <Td>{categoryLabelById.get(item.category) || item.category}</Td>
                    <Td>{actionLabelById.get(item.action) || item.action}</Td>
                    <Td>
                      <Chip
                        tone={item.status === 'failure' ? 'danger' : 'success'}
                        className="capitalize"
                      >
                        {item.status}
                      </Chip>
                    </Td>
                    <Td className="text-fg-muted">
                      {item.actor?.email || item.actor?.username || <Empty />}
                    </Td>
                    {isSuperAdmin ? (
                      <Td className="text-fg-muted">
                        {item.organizationName ||
                          (item.organization ? orgNameById.get(item.organization) : '') || (
                            <Empty />
                          )}
                      </Td>
                    ) : null}
                    <Td className="max-w-[280px]">
                      <ExpandableText text={shortenAuditText(item.description || '')} />
                    </Td>
                    <Td className="max-w-[240px]">
                      <ExpandableText text={shortenAuditText(formatAuditValue(item.before))} mono />
                    </Td>
                    <Td className="max-w-[240px]">
                      <ExpandableText text={shortenAuditText(formatAuditValue(item.after))} mono />
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </DataTable>
            <Pagination
              page={page}
              totalItems={total}
              pageSize={PAGE_SIZE}
              onPageChange={(next) => fetchLogs(next)}
            />
          </>
        )}
      </Panel>
    </Page>
  );
}
