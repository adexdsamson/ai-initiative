import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import { downloadAnalyticsWorkbook } from '../../api/mosaic';
import type { AnalyticsDetailCase, AnalyticsFilters } from '../../api/mosaicTypes';
import { useAuth } from '../../context/AuthContext';
import { formatDay } from '../../design-system/tokens';
import { Button } from '../ui/Button';
import { defaultAnalyticsFilters, derivePeriodWindow } from './analyticsPeriod';
import { Skeleton } from '../ui';
import { Panel, PanelHeader } from '../ui/Panel';
import { AnalyticsFiltersBar } from './AnalyticsFiltersBar';
import { AnalyticsDetailTable } from './AnalyticsDetailTable';
import { KpiCards } from './KpiCards';
import {
  BandDistribution,
  FinancialImpactChart,
  PriorityHistogram,
  ScoreBoxPlot,
  TurnaroundSeries,
  ValueEffortScatter,
  WorkflowFunnel,
} from './charts';
import { useCaseAnalytics } from './useCaseAnalytics';
import { useReferenceData } from '../hooks/useReferenceData';
import { buildFilterOptions, type FilterOption } from '../utils/filterOptions';

export type AnalyticsVariant = 'portfolio' | 'requests' | 'queue';

type Props = {
  variant: AnalyticsVariant;
  mine?: boolean;
};

function AnalyticsUnavailable({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-sunken px-4 py-6 text-center">
      <div className="text-[12px] font-semibold text-fg">{title}</div>
      <div className="mt-1 text-[11px] text-fg-muted">{hint}</div>
    </div>
  );
}

function AnalyticsNoData({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-6 text-center">
      <div className="text-[12px] font-semibold text-fg">{title}</div>
      <div className="mt-1 text-[11px] text-fg-muted">{hint}</div>
    </div>
  );
}

function AnalyticsStateCard({
  available,
  hasData,
  unavailableTitle,
  unavailableHint,
  emptyTitle,
  emptyHint,
  children,
}: {
  available: boolean;
  hasData: boolean;
  unavailableTitle: string;
  unavailableHint: string;
  emptyTitle: string;
  emptyHint: string;
  children: ReactNode;
}) {
  if (!available) {
    return <AnalyticsUnavailable title={unavailableTitle} hint={unavailableHint} />;
  }

  if (!hasData) {
    return <AnalyticsNoData title={emptyTitle} hint={emptyHint} />;
  }

  return <>{children}</>;
}

function optionLabel(options: FilterOption[], value: string) {
  return options.find((option) => option.value === value)?.label ?? value;
}

function periodKey(dateValue: string | null, period: AnalyticsFilters['period']) {
  if (!dateValue) return null;
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  if (period === 'year') return `${year}`;
  if (period === 'quarter') {
    const quarter = Math.floor((month - 1) / 3) + 1;
    return `${year}-Q${quarter}`;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function matchesStage(row: AnalyticsDetailCase, stage: string | null) {
  if (!stage) return true;
  if (stage === 'submitted') return row.status !== 'Draft';
  if (stage === 'solution_clearance') {
    return ['Solution Clearance', 'Gate 1 Validation', 'Gate 2 Assessment', 'Gate 2 Validation', 'CIO Review', 'Approved', 'Rejected'].includes(
      row.status,
    );
  }
  if (['gate1_risk', 'gate1_strategy', 'gate1_regulatory'].includes(stage)) {
    return ['Gate 2 Assessment', 'Gate 2 Validation', 'CIO Review', 'Approved', 'Rejected'].includes(row.status);
  }
  if (['bpo_assessment', 'effort_assessment'].includes(stage)) {
    return ['Gate 2 Assessment', 'Gate 2 Validation', 'CIO Review', 'Approved', 'Rejected'].includes(row.status);
  }
  if (['financial_validation', 'value_validation', 'effort_validation'].includes(stage)) {
    return ['Gate 2 Validation', 'CIO Review', 'Approved', 'Rejected'].includes(row.status);
  }
  if (stage === 'cio_decision') {
    return ['CIO Review', 'Approved', 'Rejected'].includes(row.status);
  }
  if (stage === 'ranked') {
    return row.status === 'Approved' && row.globalRank != null;
  }
  if (stage === 'pi_planning') {
    return row.status === 'Approved' || row.status === 'Admitted' || row.status === 'Deprioritized';
  }
  if (stage === 'approved') {
    return ['Approved'].includes(
      row.status,
    );
  }
  return true;
}

const PERIOD_LABELS: Record<NonNullable<AnalyticsFilters['period']>, string> = {
  month: 'Monthly',
  quarter: 'Quarterly',
  year: 'Yearly',
};

const STAGE_LABELS: Record<string, string> = {
  submitted: 'Submitted',
  solution_clearance: 'Solution clearance',
  gate1_risk: 'Gate 1 risk',
  gate1_strategy: 'Gate 1 strategy',
  gate1_regulatory: 'Gate 1 regulatory',
  bpo_assessment: 'BPO assessment',
  effort_assessment: 'Effort assessment',
  financial_validation: 'Financial validation',
  value_validation: 'Value validation',
  effort_validation: 'Effort validation',
  cio_decision: 'CIO decision',
  ranked: 'Ranked',
  pi_planning: 'PI planning',
  approved: 'Approved',
};

function FilterBadge({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-raised px-2 py-1 text-[11px] font-medium text-fg-muted">
      {label}
      <button
        type="button"
        onClick={onClear}
        aria-label={`Remove ${label}`}
        className="rounded-full text-fg-subtle hover:text-fg"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

export function CaseAnalyticsPanel({ variant, mine }: Props) {
  const { activeOrganization } = useAuth();
  const [filters, setFilters] = useState<AnalyticsFilters>(() =>
    defaultAnalyticsFilters(mine, { dated: variant !== 'portfolio' }),
  );
  const [exporting, setExporting] = useState(false);
  const [boxScore, setBoxScore] = useState<'priority' | 'value' | 'effort'>('priority');
  const [financialMode, setFinancialMode] = useState<'band' | 'division'>('band');
  const [financialMetric, setFinancialMetric] = useState<'value' | 'score'>('value');
  const [selectedPriorityRange, setSelectedPriorityRange] = useState<{ from: number; to: number } | null>(null);
  const [selectedStage, setSelectedStage] = useState<string | null>(null);
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);

  const queryFilters = useMemo(
    () => ({ ...filters, mine: mine || filters.mine }),
    [filters, mine],
  );

  const { data, loading, error, reload } = useCaseAnalytics(
    queryFilters,
    variant,
    Boolean(activeOrganization?._id),
  );

  // Clearing both dates makes the API apply the period window again. Reflect that
  // in the controls so the badges match the query that actually ran.
  useEffect(() => {
    if (variant === 'portfolio') return;
    const appliedFrom = data?.filters.from;
    const appliedTo = data?.filters.to;
    if (!appliedFrom && !appliedTo) return;
    setFilters((current) => {
      if (current.from || current.to) return current;
      return {
        ...current,
        from: appliedFrom || undefined,
        to: appliedTo || undefined,
      };
    });
  }, [data?.filters.from, data?.filters.to, variant]);

  // Complete lists from reference data, plus any value found in the data that is no longer on them.
  // Built from the reference lists rather than only the filtered result, so choosing a division
  // does not make every other division disappear from the dropdown.
  const referenceData = useReferenceData();
  const optionLists = useMemo(() => {
    const rows = data?.detailCases || [];
    return {
      divisions: buildFilterOptions(
        referenceData?.groupDivisions,
        rows.map((row) => row.groupDivision),
      ),
      projectTypes: buildFilterOptions(
        referenceData?.projectTypes,
        rows.map((row) => row.projectType),
      ),
      platforms: buildFilterOptions(
        referenceData?.platforms,
        rows.map((row) => row.platform),
      ),
    };
  }, [data?.detailCases, referenceData]);

  const detailRows = useMemo(() => {
    let rows = data?.detailCases || [];

    if (filters.band) {
      rows = rows.filter((row) => row.band === filters.band);
    }

    if (filters.groupDivision) {
      rows = rows.filter((row) => row.groupDivision === filters.groupDivision);
    }

    if (selectedPriorityRange) {
      rows = rows.filter(
        (row) =>
          typeof row.priorityScore === 'number' &&
          row.priorityScore >= selectedPriorityRange.from &&
          row.priorityScore <= selectedPriorityRange.to,
      );
    }

    if (variant === 'portfolio' && selectedStage !== 'pi_planning' && filters.status !== 'Admitted') {
      rows = rows.filter((row) => row.status !== 'Admitted');
    }

    if (selectedStage) {
      rows = rows.filter((row) => matchesStage(row, selectedStage));
    }

    if (selectedPeriod) {
      rows = rows.filter((row) => {
        const period = filters.period || 'month';
        const submittedPeriod = periodKey(row.submittedAt, period);
        const decidedPeriod = periodKey(row.decidedAt, period);
        return submittedPeriod === selectedPeriod || decidedPeriod === selectedPeriod;
      });
    }

    return rows;
  }, [data?.detailCases, filters.band, filters.groupDivision, filters.period, filters.status, selectedPriorityRange, selectedStage, selectedPeriod, variant]);

  const scopeLabel =
    data?.scope === 'org' ? 'Organization' : data?.scope === 'department' ? 'Department + own' : 'Your cases';

  const histogramSummary = data?.priorityHistogram
    ? [
      { label: 'Sample', value: String(data.priorityHistogram.n) },
      { label: 'Mean', value: data.priorityHistogram.mean != null ? data.priorityHistogram.mean.toFixed(2) : '-' },
      { label: 'Median', value: data.priorityHistogram.median != null ? data.priorityHistogram.median.toFixed(2) : '-' },
      { label: 'Std dev', value: data.priorityHistogram.stdDev != null ? data.priorityHistogram.stdDev.toFixed(2) : '-' },
    ]
    : [];

  const onExport = async () => {
    setExporting(true);
    try {
      // Send the cases the table is showing, so the file's case list reconciles with the screen
      // even after chart drill-downs and the hidden Admitted rows.
      const labels = filterBadges
        .filter((badge) => ['priority', 'stage', 'chart-period'].includes(badge.id))
        .map((badge) => badge.label);
      if (variant === 'portfolio' && selectedStage !== 'pi_planning' && filters.status !== 'Admitted') {
        labels.push('Admitted requests hidden');
      }
      await downloadAnalyticsWorkbook(queryFilters, variant, {
        caseIds: detailRows.map((row) => row.caseId),
        labels,
      });
    } finally {
      setExporting(false);
    }
  };

  const resetFilters = () => {
    setFilters(defaultAnalyticsFilters(mine, { dated: variant !== 'portfolio' }));
    setSelectedPriorityRange(null);
    setSelectedStage(null);
    setSelectedPeriod(null);
  };

  const filterBadges: { id: string; label: string; onClear: () => void }[] = [];
  if (filters.period && filters.period !== 'month') {
    filterBadges.push({
      id: 'period',
      label: PERIOD_LABELS[filters.period],
      onClear: () => {
        const range = derivePeriodWindow('month');
        setFilters((current) => ({
          ...current,
          period: 'month',
          from: range.from,
          to: range.to,
        }));
      },
    });
  }
  if (filters.from) {
    filterBadges.push({
      id: 'from',
      label: `From ${formatDay(filters.from)}`,
      onClear: () => setFilters((current) => ({ ...current, from: undefined })),
    });
  }
  if (filters.to) {
    filterBadges.push({
      id: 'to',
      label: `To ${formatDay(filters.to)}`,
      onClear: () => setFilters((current) => ({ ...current, to: undefined })),
    });
  }
  const attributeBadges: { id: keyof AnalyticsFilters; label: string }[] = [
    filters.groupDivision
      ? { id: 'groupDivision', label: `Division: ${optionLabel(optionLists.divisions, filters.groupDivision)}` }
      : null,
    filters.projectType
      ? { id: 'projectType', label: `Project type: ${optionLabel(optionLists.projectTypes, filters.projectType)}` }
      : null,
    filters.platform
      ? { id: 'platform', label: `Platform: ${optionLabel(optionLists.platforms, filters.platform)}` }
      : null,
    filters.band ? { id: 'band', label: `Band: ${filters.band}` } : null,
    filters.status ? { id: 'status', label: `Status: ${filters.status}` } : null,
    filters.intakeRoute ? { id: 'intakeRoute', label: `Route: ${filters.intakeRoute}` } : null,
  ].filter((badge): badge is { id: keyof AnalyticsFilters; label: string } => Boolean(badge));
  for (const badge of attributeBadges) {
    filterBadges.push({
      id: badge.id,
      label: badge.label,
      onClear: () => setFilters((current) => ({ ...current, [badge.id]: undefined })),
    });
  }
  if (selectedPriorityRange) {
    filterBadges.push({
      id: 'priority',
      label: `Priority ${selectedPriorityRange.from.toFixed(1)}–${selectedPriorityRange.to.toFixed(1)}`,
      onClear: () => setSelectedPriorityRange(null),
    });
  }
  if (selectedStage) {
    filterBadges.push({
      id: 'stage',
      label: `Stage: ${STAGE_LABELS[selectedStage] || selectedStage}`,
      onClear: () => setSelectedStage(null),
    });
  }
  if (selectedPeriod) {
    filterBadges.push({
      id: 'chart-period',
      label: `Period ${selectedPeriod}`,
      onClear: () => setSelectedPeriod(null),
    });
  }

  const showRequestsCharts = variant === 'requests';
  const showQueueCharts = variant === 'queue';
  const showPortfolioCharts = variant === 'portfolio';

  const hasHistogram = Boolean(data?.priorityHistogram);
  const hasBandDistribution = Boolean(data?.bandDistribution?.length);
  const hasScatter = Boolean(data?.valueEffortScatter?.length);
  const hasBoxPlot = Boolean(data?.scoreBoxByDivision?.length);
  const hasFunnel = Boolean(data?.funnel?.length);
  const hasTurnaround = Boolean(data?.turnaroundSeries?.length);
  const hasFinancialBand = Boolean(data?.financialByBand?.length);
  const hasFinancialDivision = Boolean(data?.financialByDivision?.length);
  const hasDetailRows = detailRows.length > 0;

  return (
    <Panel className="mb-4 overflow-hidden">
      <PanelHeader
        title="Analytics"
        meta={
          variant === 'requests' ? (
            data?.generatedAt ? (
              <span className="mt-1 inline-flex items-center rounded-full border border-line bg-raised px-2.5 py-0.5 text-[10.5px] font-medium text-fg-muted">
                Your cases &middot; Last refreshed {new Date(data.generatedAt).toLocaleString()}
              </span>
            ) : (
              <span className="mt-1 inline-flex items-center rounded-full border border-line bg-raised px-2.5 py-0.5 text-[10.5px] font-medium text-fg-muted">
                Permission-scoped charts
              </span>
            )
          ) : variant === 'queue' ? (
            data?.generatedAt ? (
              <span className="mt-1 inline-flex items-center rounded-full border border-line bg-raised px-2.5 py-0.5 text-[10.5px] font-medium text-fg-muted">
                {scopeLabel} &middot; Last refreshed {new Date(data.generatedAt).toLocaleString()}
              </span>
            ) : (
              <span className="mt-1 inline-flex items-center rounded-full border border-line bg-raised px-2.5 py-0.5 text-[10.5px] font-medium text-fg-muted">
                Permission-scoped charts
              </span>
            )
          ) : data?.generatedAt ? (
            `${scopeLabel} - Last refreshed ${new Date(data.generatedAt).toLocaleString()}`
          ) : (
            'Permission-scoped charts over Mosaic cases'
          )
        }
        action={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="soft"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void reload()}
              disabled={loading}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              variant="soft"
              icon={<Download className="h-3.5 w-3.5" />}
              loading={exporting}
              onClick={() => void onExport()}
            >
              Export Excel
            </Button>
          </div>
        }
      />

      <div className={`px-5 pb-5 ${variant === 'requests' || variant === 'queue' ? 'pt-6' : ''}`}>
        {loading && !data ? (
          <Skeleton className="mb-4 h-20 w-full" />
        ) : data ? (
          <KpiCards
            kpis={data.kpis}
            variant={variant === 'requests' ? 'requests' : showQueueCharts ? 'queue' : 'portfolio'}
          />
        ) : null}

        <div className="mb-4 flex flex-wrap items-center gap-2">
          {filterBadges.map((badge) => (
            <FilterBadge key={badge.id} label={badge.label} onClear={badge.onClear} />
          ))}
          <button
            type="button"
            onClick={resetFilters}
            className="ml-auto inline-flex h-7 items-center rounded-full border border-line bg-surface px-2.5 text-[11px] font-medium text-fg-muted hover:bg-raised hover:text-fg"
          >
            Clear filters
          </button>
        </div>

        <AnalyticsFiltersBar
          variant={variant}
          value={filters}
          onChange={setFilters}
          compact={variant === 'queue'}
          divisions={optionLists.divisions}
          projectTypes={optionLists.projectTypes}
          platforms={optionLists.platforms}
        />

        {data && variant === 'portfolio' && (
          <div className="mb-4 rounded-xl border border-line bg-surface px-3 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-fg-muted">
              <span>
                <span className="font-semibold text-fg">Scope:</span> {scopeLabel}
              </span>
              <span>
                <span className="font-semibold text-fg">Last refreshed:</span>{' '}
                {new Date(data.generatedAt).toLocaleString()}
              </span>
              {data.lastDataChangeAt && (
                <span>
                  <span className="font-semibold text-fg">Latest case update:</span>{' '}
                  {new Date(data.lastDataChangeAt).toLocaleString()}
                </span>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger">
            {error}
          </div>
        )}

        {loading && !data ? (
          <Skeleton className="h-64 w-full" />
        ) : data ? (
          <>
            {showPortfolioCharts && (
              <>
                <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                  <AnalyticsStateCard
                    available={data.priorityHistogram !== null}
                    hasData={hasHistogram}
                    unavailableTitle="Priority distribution unavailable"
                    unavailableHint="This analytics mode does not include a priority histogram."
                    emptyTitle="No priority distribution yet"
                    emptyHint="There are no approved cases for the current filter set."
                  >
                    <PriorityHistogram
                      data={data.priorityHistogram}
                      onSelectRange={(range) => setSelectedPriorityRange(range)}
                    />
                  </AnalyticsStateCard>
                  <AnalyticsStateCard
                    available={Array.isArray(data.bandDistribution)}
                    hasData={hasBandDistribution}
                    unavailableTitle="Priority band mix unavailable"
                    unavailableHint="This analytics mode does not include band distribution."
                    emptyTitle="No band distribution yet"
                    emptyHint="No approved cases are available to group by band."
                  >
                    <BandDistribution
                      rows={data.bandDistribution}
                      selectedBand={filters.band}
                      onSelectBand={(band) => setFilters((prev) => ({ ...prev, band }))}
                    />
                  </AnalyticsStateCard>
                </div>

                {hasHistogram && (
                  <div className="mb-4 rounded-xl border border-line bg-surface px-3 py-3">
                    <div className="mb-2 text-[12px] font-semibold text-fg">Priority distribution statistics</div>
                    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                      {histogramSummary.map((item) => (
                        <div key={item.label} className="rounded-lg border border-line bg-raised px-3 py-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">{item.label}</div>
                          <div className="mt-1 text-[15px] font-semibold text-fg">{item.value}</div>
                        </div>
                      ))}
                    </div>
                    {!data.priorityHistogram?.bellCurveEligible && (
                      <div className="mt-2 text-[11px] text-fg-muted">
                        The normal-fit overlay appears once at least 10 approved cases are present in the current filter set.
                      </div>
                    )}
                    {data.priorityHistogram?.bellLabel && (
                      <div className="mt-2 text-[11px] text-fg-muted">{data.priorityHistogram.bellLabel}</div>
                    )}
                  </div>
                )}

                <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                  <AnalyticsStateCard
                    available={Array.isArray(data.valueEffortScatter)}
                    hasData={hasScatter}
                    unavailableTitle="Value vs effort unavailable"
                    unavailableHint="This analytics mode does not include the value-effort scatter plot."
                    emptyTitle="No value-effort points yet"
                    emptyHint="No approved cases are available to compare value and effort."
                  >
                    <ValueEffortScatter points={data.valueEffortScatter} />
                  </AnalyticsStateCard>
                  <AnalyticsStateCard
                    available={Array.isArray(data.funnel)}
                    hasData={hasFunnel}
                    unavailableTitle="Workflow funnel unavailable"
                    unavailableHint="This analytics mode does not include workflow-stage analysis."
                    emptyTitle="No workflow funnel yet"
                    emptyHint="No cases matched the current filters for funnel analysis."
                  >
                    <WorkflowFunnel rows={data.funnel} onSelectStage={(stageKey) => setSelectedStage(stageKey)} />
                  </AnalyticsStateCard>
                </div>

                <AnalyticsStateCard
                  available={Array.isArray(data.turnaroundSeries)}
                  hasData={hasTurnaround}
                  unavailableTitle="Turnaround trend unavailable"
                  unavailableHint="This analytics mode does not include turnaround trends."
                  emptyTitle="No turnaround trend yet"
                  emptyHint="No case timeline data matched the current filters."
                >
                  <div className="mb-4">
                    <TurnaroundSeries rows={data.turnaroundSeries} onSelectPeriod={(period) => setSelectedPeriod(period)} />
                  </div>
                </AnalyticsStateCard>

                <div className="mb-3 flex flex-wrap gap-2">
                  {(['priority', 'value', 'effort'] as const).map((type) => (
                    <button
                      key={type}
                      type="button"
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium capitalize ${boxScore === type
                          ? 'border-brand bg-brand-soft text-brand-ink'
                          : 'border-line text-fg-muted'
                        }`}
                      onClick={() => setBoxScore(type)}
                    >
                      Box: {type}
                    </button>
                  ))}
                  {(['band', 'division'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium capitalize ${financialMode === mode
                          ? 'border-brand bg-brand-soft text-brand-ink'
                          : 'border-line text-fg-muted'
                        }`}
                      onClick={() => setFinancialMode(mode)}
                    >
                      Financial: {mode}
                    </button>
                  ))}
                  {(['value', 'score'] as const).map((metric) => (
                    <button
                      key={metric}
                      type="button"
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium capitalize ${financialMetric === metric
                          ? 'border-brand bg-brand-soft text-brand-ink'
                          : 'border-line text-fg-muted'
                        }`}
                      onClick={() => setFinancialMetric(metric)}
                    >
                      Metric: {metric}
                    </button>
                  ))}
                </div>

                <div className="mb-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                  <AnalyticsStateCard
                    available={Array.isArray(data.scoreBoxByDivision)}
                    hasData={hasBoxPlot}
                    unavailableTitle="Score spread unavailable"
                    unavailableHint="This analytics mode does not include score distribution by division."
                    emptyTitle="No score spread yet"
                    emptyHint="No approved cases are available to compare score spread by division."
                  >
                    <ScoreBoxPlot
                      rows={data.scoreBoxByDivision}
                      scoreType={boxScore}
                      selectedDivision={filters.groupDivision}
                      onSelectDivision={(division) =>
                        setFilters((prev) => ({
                          ...prev,
                          groupDivision: prev.groupDivision === division ? undefined : division || undefined,
                        }))
                      }
                    />
                  </AnalyticsStateCard>
                  <AnalyticsStateCard
                    available={
                      financialMode === 'band'
                        ? Array.isArray(data.financialByBand)
                        : Array.isArray(data.financialByDivision)
                    }
                    hasData={financialMode === 'band' ? hasFinancialBand : hasFinancialDivision}
                    unavailableTitle="Financial contribution unavailable"
                    unavailableHint="This analytics mode does not include financial contribution analysis."
                    emptyTitle="No financial contribution yet"
                    emptyHint="No approved cases are available for the selected financial breakdown."
                  >
                    {financialMode === 'band' ? (
                      <FinancialImpactChart
                        mode="band"
                        metric={financialMetric}
                        rows={data.financialByBand}
                        onSelectCategory={(category) => setFilters((prev) => ({ ...prev, band: category || undefined }))}
                      />
                    ) : (
                      <FinancialImpactChart
                        mode="division"
                        metric={financialMetric}
                        rows={data.financialByDivision}
                        onSelectCategory={(category) =>
                          setFilters((prev) => ({
                            ...prev,
                            groupDivision: prev.groupDivision === category ? undefined : category || undefined,
                          }))
                        }
                      />
                    )}
                  </AnalyticsStateCard>
                </div>
              </>
            )}

            {showQueueCharts && (
              <>
                <AnalyticsStateCard
                  available={Array.isArray(data.turnaroundSeries)}
                  hasData={hasTurnaround}
                  unavailableTitle="Turnaround trend unavailable"
                  unavailableHint="This analytics mode does not include turnaround trends."
                  emptyTitle="No turnaround trend yet"
                  emptyHint="No queue cases matched the current filters."
                >
                  <div className="mb-4">
                    <TurnaroundSeries rows={data.turnaroundSeries} onSelectPeriod={(period) => setSelectedPeriod(period)} />
                  </div>
                </AnalyticsStateCard>
              </>
            )}

            {showRequestsCharts && (
              <AnalyticsStateCard
                available={Array.isArray(data.turnaroundSeries)}
                hasData={hasTurnaround}
                unavailableTitle="Turnaround trend unavailable"
                unavailableHint="This analytics mode does not include turnaround trends."
                emptyTitle="No turnaround trend yet"
                emptyHint="You do not have any submitted or decided requests in the current filter set."
              >
                <div className="mb-4">
                  <TurnaroundSeries rows={data.turnaroundSeries} onSelectPeriod={(period) => setSelectedPeriod(period)} />
                </div>
              </AnalyticsStateCard>
            )}

            {hasDetailRows ? (
              <>
                <div className="mb-2 text-[12px] font-semibold text-fg">Supporting cases</div>
                <AnalyticsDetailTable
                  rows={detailRows}
                  variant={variant === 'portfolio' ? 'portfolio' : 'default'}
                />
              </>
            ) : (
              <AnalyticsNoData
                title="No supporting cases"
                hint="No cases matched the current analytics filters."
              />
            )}
          </>
        ) : null}
      </div>
    </Panel>
  );
}