import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, FileText, Table as TableIcon } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toBlob, toPng } from 'html-to-image';
import { seriesColor } from '../../design-system/tokens';
import { saveBlobAsFile } from '../../utils/downloadFile';
import { formatMoney, formatNumber } from '../../design-system/tokens';
import type { CaseAnalyticsPayload } from '../../api/mosaicTypes';

const tipStyle = {
  background: 'rgb(var(--raised))',
  border: '1px solid rgb(var(--line))',
  borderRadius: 8,
  fontSize: 12,
};

function CompactTable({
  columns,
  rows,
}: {
  columns: string[];
  rows: Array<Array<string | number | null>>;
}) {
  if (!rows.length) return null;

  return (
    <div className="mt-3 overflow-x-auto rounded-lg border border-line">
      <table className="min-w-full text-left">
        <thead>
          <tr className="border-b border-line bg-sunken text-[10px] font-semibold uppercase tracking-wide text-fg-subtle">
            {columns.map((column) => (
              <th key={column} className="px-3 py-2">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row, rowIndex) => (
            <tr key={`${rowIndex}-${row.join('|')}`} className="text-[11px] text-fg-muted">
              {row.map((value, cellIndex) => (
                <td key={`${rowIndex}-${cellIndex}`} className="px-3 py-2">
                  {value == null || value === '' ? '-' : value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChartShell({
  title,
  subtitle,
  children,
  height = 260,
  autoHeight = false,
  tableColumns,
  tableRows,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  height?: number;
  autoHeight?: boolean;
  tableColumns?: string[];
  tableRows?: Array<Array<string | number | null>>;
}) {
  const exportRef = useRef<HTMLDivElement | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [showTable, setShowTable] = useState(false);

  const chartImageOptions = {
    cacheBust: true,
    pixelRatio: 2,
    backgroundColor: 'rgb(var(--raised))',
  };

  const buildChartImage = async () => {
    if (!exportRef.current) return null;
    return toPng(exportRef.current, chartImageOptions);
  };

  const slug =
    title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'chart';

  const handlePngExport = async () => {
    if (exportingPng || exportingPdf) return;
    setExportingPng(true);
    try {
      if (!exportRef.current) return;
      const imageBlob = await toBlob(exportRef.current, chartImageOptions);
      if (!imageBlob) return;
      saveBlobAsFile(new Blob([imageBlob], { type: 'image/png' }), `${slug}.png`);
    } finally {
      setExportingPng(false);
    }
  };

  const handlePdfExport = async () => {
    if (exportingPng || exportingPdf) return;
    setExportingPdf(true);
    try {
      const dataUrl = await buildChartImage();
      if (!dataUrl) return;
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'pt',
        format: 'a4',
      });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const padding = 24;
      const imageWidth = pageWidth - padding * 2;
      const imageHeight = pageHeight - padding * 2;
      pdf.addImage(dataUrl, 'PNG', padding, padding, imageWidth, imageHeight, undefined, 'FAST');
      pdf.save(`${slug}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="rounded-xl border border-line bg-raised p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1" />
        <div className="flex flex-wrap items-center gap-1.5">
          {tableRows && tableRows.length > 0 && (
            <button
              type="button"
              onClick={() => setShowTable((current) => !current)}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-fg-muted transition-colors duration-150 ease-premium hover:border-line-strong hover:text-fg"
            >
              <TableIcon className="h-3.5 w-3.5" />
              {showTable ? 'Hide table' : 'Table'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handlePngExport()}
            disabled={exportingPng || exportingPdf}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-fg-muted transition-colors duration-150 ease-premium hover:border-line-strong hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exportingPng ? 'Exporting PNG...' : 'PNG'}
          </button>
          <button
            type="button"
            onClick={() => void handlePdfExport()}
            disabled={exportingPng || exportingPdf}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-fg-muted transition-colors duration-150 ease-premium hover:border-line-strong hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5" />
            {exportingPdf ? 'Exporting PDF...' : 'PDF'}
          </button>
        </div>
      </div>
      <div ref={exportRef}>
        <div className="mb-3">
          <div className="text-[13px] font-semibold tracking-header text-fg">{title}</div>
          {subtitle ? <div className="mt-0.5 text-[11.5px] text-fg-muted">{subtitle}</div> : null}
        </div>
        <div style={autoHeight ? { width: '100%' } : { width: '100%', height }}>{children}</div>
      </div>
      {showTable && tableColumns && tableRows ? (
        <CompactTable columns={tableColumns} rows={tableRows} />
      ) : null}
    </div>
  );
}

export function PriorityHistogram({
  data,
  onSelectRange,
}: {
  data: CaseAnalyticsPayload['priorityHistogram'];
  onSelectRange?: (range: { from: number; to: number } | null) => void;
}) {
  if (!data) return null;

  const rows = data.bins.map((bin) => {
    const bell = data.bellCurve.find((point) => Math.abs(point.x - bin.mid) < 0.01);
    return {
      label: `${bin.from.toFixed(1)}-${bin.to.toFixed(1)}`,
      count: bin.count,
      fit: bell?.y ?? null,
      from: bin.from,
      to: bin.to,
    };
  });

  return (
    <ChartShell
      title="Priority score distribution"
      subtitle={
        data.n
          ? `n=${data.n}${data.mean != null ? ` - mean ${data.mean}` : ''}${data.median != null ? ` - median ${data.median}` : ''}${data.stdDev != null ? ` - sd ${data.stdDev}` : ''}${data.bellLabel ? ` - ${data.bellLabel}` : ''}`
          : 'Approved cases only'
      }
      tableColumns={['Range', 'Count', 'Normal fit']}
      tableRows={rows.map((row) => [row.label, row.count, row.fit != null ? formatNumber(row.fit, 3) : '-'])}
    >
      <ResponsiveContainer>
        <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="rgb(var(--chart-grid))" strokeDasharray="3 5" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
          <Tooltip contentStyle={tipStyle} />
          <Bar
            dataKey="count"
            name="Count"
            fill={seriesColor(0)}
            radius={[4, 4, 0, 0]}
            onClick={(row) => onSelectRange?.(row ? { from: row.from, to: row.to } : null)}
          />
          {data.bellCurve.length > 0 && (
            <Line
              type="monotone"
              dataKey="fit"
              name="Normal fit"
              stroke={seriesColor(2)}
              strokeWidth={2}
              dot={false}
              strokeDasharray="4 4"
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}

export function ValueEffortScatter({
  points,
}: {
  points: CaseAnalyticsPayload['valueEffortScatter'];
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const byBand = new Map<string, typeof points>();
  for (const point of points) {
    const key = point.band || point.gate1Category || 'Other';
    if (!byBand.has(key)) byBand.set(key, []);
    byBand.get(key)!.push(point);
  }
  const bands = Array.from(byBand.keys());

  return (
    <ChartShell
      title="Value vs effort"
      subtitle="Approved cases - click a point to open the case"
      height={280}
      tableColumns={['Case ID', 'Title', 'Band', 'Value', 'Effort', 'Priority']}
      tableRows={points.map((point) => [
        point.caseId,
        point.title || '-',
        point.band || point.gate1Category || '-',
        formatNumber(point.valueScore, 2),
        formatNumber(point.effortScore, 2),
        point.priorityScore != null ? formatNumber(point.priorityScore, 2) : '-',
      ])}
    >
      <ResponsiveContainer>
        <ScatterChart margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="rgb(var(--chart-grid))" strokeDasharray="3 5" />
          <XAxis
            type="number"
            dataKey="effortScore"
            name="Effort"
            domain={[0, 5]}
            tick={{ fontSize: 10 }}
            label={{ value: 'Effort', position: 'insideBottom', offset: -2, fontSize: 11 }}
          />
          <YAxis
            type="number"
            dataKey="valueScore"
            name="Value"
            domain={[0, 5]}
            tick={{ fontSize: 10 }}
            label={{ value: 'Value', angle: -90, position: 'insideLeft', fontSize: 11 }}
          />
          <Tooltip
            contentStyle={tipStyle}
            cursor={{ strokeDasharray: '3 3' }}
            formatter={(value: number, name: string) => [formatNumber(value, 2), name]}
            labelFormatter={(_, payload) => {
              const point = payload?.[0]?.payload;
              return point ? `${point.title || point.caseId} (${point.band || '-'})` : '';
            }}
          />
          <Legend />
          {bands.map((band, index) => (
            <Scatter
              key={band}
              name={band}
              data={byBand.get(band)}
              fill={seriesColor(index)}
              onClick={(datum) => {
                const caseId = (datum as { caseId?: string })?.caseId;
                if (caseId) {
                  navigate(`/cases/${encodeURIComponent(caseId)}`, {
                    state: { returnTo: `${location.pathname}${location.search}` },
                  });
                }
              }}
            />
          ))}
        </ScatterChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}

export function BandDistribution({
  rows,
  onSelectBand,
  selectedBand,
}: {
  rows: CaseAnalyticsPayload['bandDistribution'];
  onSelectBand?: (band: string | undefined) => void;
  selectedBand?: string;
}) {
  return (
    <ChartShell
      title="Priority band mix"
      subtitle="Request count by priority band — click a column to filter"
      tableColumns={['Priority band', 'Requests']}
      tableRows={rows.map((row) => [row.band, row.count])}
    >
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
          <CartesianGrid stroke="rgb(var(--chart-grid))" strokeDasharray="3 5" />
          <XAxis
            dataKey="band"
            tick={{ fontSize: 11 }}
            label={{ value: 'Priority band', position: 'insideBottom', offset: -2, fontSize: 11 }}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fontSize: 10 }}
            label={{ value: 'Requests', angle: -90, position: 'insideLeft', fontSize: 11 }}
          />
          <Tooltip contentStyle={tipStyle} />
          <Bar
            dataKey="count"
            name="Requests"
            fill={seriesColor(0)}
            radius={[4, 4, 0, 0]}
            onClick={(row) => {
              const band = (row as { band?: string })?.band;
              if (!onSelectBand || !band) return;
              onSelectBand(selectedBand === band ? undefined : band);
            }}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}

export function WorkflowFunnel({
  rows,
  onSelectStage,
}: {
  rows: CaseAnalyticsPayload['funnel'];
  onSelectStage?: (stageKey: string | null) => void;
}) {
  return (
    <ChartShell
      title="Workflow funnel"
      subtitle="Cases at or past each stage - click a bar to drill into cases"
      tableColumns={['Stage', 'Count']}
      tableRows={rows.map((row) => [row.label, row.count])}
    >
      <ResponsiveContainer>
        <BarChart data={rows} layout="vertical" margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
          <CartesianGrid stroke="rgb(var(--chart-grid))" strokeDasharray="3 5" />
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
          <YAxis type="category" dataKey="label" width={110} tick={{ fontSize: 10 }} />
          <Tooltip contentStyle={tipStyle} />
          <Bar
            dataKey="count"
            name="Cases"
            fill={seriesColor(1)}
            radius={[0, 4, 4, 0]}
            onClick={(row) => onSelectStage?.(row?.key || null)}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}


export function TurnaroundSeries({
  rows,
  onSelectPeriod,
}: {
  rows: CaseAnalyticsPayload['turnaroundSeries'];
  onSelectPeriod?: (period: string | null) => void;
}) {
  return (
    <ChartShell
      title="Decision turnaround"
      subtitle="Average and median cycle days with submission and decision volume - click a bar to drill into the period"
      height={280}
      tableColumns={['Period', 'Avg days', 'Median days', 'Submissions', 'Approvals', 'Rejections', 'Reworks']}
      tableRows={rows.map((row) => [
        row.period,
        row.avgCycleDays != null ? formatNumber(row.avgCycleDays, 2) : '-',
        row.medianCycleDays != null ? formatNumber(row.medianCycleDays, 2) : '-',
        row.submissions,
        row.approvals,
        row.rejections,
        row.reworks,
      ])}
    >
      <ResponsiveContainer>
        <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="rgb(var(--chart-grid))" strokeDasharray="3 5" />
          <XAxis dataKey="period" tick={{ fontSize: 10 }} />
          <YAxis yAxisId="days" tick={{ fontSize: 10 }} />
          <YAxis yAxisId="count" orientation="right" allowDecimals={false} tick={{ fontSize: 10 }} />
          <Tooltip contentStyle={tipStyle} />
          <Legend wrapperStyle={{ fontSize: '10.5px', paddingTop: '8px' }} iconSize={10} />
          <Bar
            yAxisId="count"
            dataKey="submissions"
            name="Submissions"
            fill={seriesColor(3)}
            opacity={0.7}
            onClick={(row) => onSelectPeriod?.(row?.period || null)}
          />
          <Bar
            yAxisId="count"
            dataKey="approvals"
            name="Approvals"
            fill={seriesColor(1)}
            opacity={0.7}
            onClick={(row) => onSelectPeriod?.(row?.period || null)}
          />
          <Bar
            yAxisId="count"
            dataKey="rejections"
            name="Rejections"
            fill={seriesColor(4)}
            opacity={0.55}
            onClick={(row) => onSelectPeriod?.(row?.period || null)}
          />
          <Line
            yAxisId="days"
            type="monotone"
            dataKey="avgCycleDays"
            name="Avg days"
            stroke={seriesColor(0)}
            strokeWidth={2}
            dot={{ r: 3 }}
          />
          <Line
            yAxisId="days"
            type="monotone"
            dataKey="medianCycleDays"
            name="Median days"
            stroke={seriesColor(2)}
            strokeWidth={2}
            strokeDasharray="4 4"
            dot={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}


export function FinancialImpactChart({
  rows,
  mode,
  metric,
  onSelectCategory,
}: {
  rows: CaseAnalyticsPayload['financialByBand'];
  mode: 'band' | 'division';
  metric: 'value' | 'score';
  onSelectCategory?: (category: string | null) => void;
}) {
  const usingValue = metric === 'value';
  return (
    <ChartShell
      title={mode === 'band' ? 'Financial impact by band' : 'Financial impact by division'}
      subtitle={
        usingValue
          ? 'Estimated annual value concentration (NGN) - click a bar to filter'
          : 'Average financial impact score by category - click a bar to filter'
      }
      tableColumns={['Category', 'Cases', 'Sum NGN', 'Avg NGN', 'Avg financial score']}
      tableRows={rows.map((row) => [
        row.category,
        row.n,
        formatMoney(row.sumEstimatedAnnualValueNgn, true),
        formatMoney(row.avgEstimatedAnnualValueNgn, true),
        row.avgFinancialScore != null ? formatNumber(row.avgFinancialScore, 2) : '-',
      ])}
    >
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="rgb(var(--chart-grid))" strokeDasharray="3 5" />
          <XAxis dataKey="category" tick={{ fontSize: 10 }} />
          <YAxis
            tick={{ fontSize: 10 }}
            domain={usingValue ? undefined : [0, 5]}
            tickFormatter={(value) => (usingValue ? formatMoney(Number(value), true) : formatNumber(Number(value), 2))}
          />
          <Tooltip
            contentStyle={tipStyle}
            formatter={(value: number) => [
              usingValue ? formatMoney(value, true) : formatNumber(value, 2),
              usingValue ? 'Est. annual value' : 'Avg financial score',
            ]}
          />
          <Bar
            dataKey={usingValue ? 'sumEstimatedAnnualValueNgn' : 'avgFinancialScore'}
            name={usingValue ? 'NGN' : 'Score'}
            fill={seriesColor(1)}
            radius={[4, 4, 0, 0]}
            onClick={(row) => onSelectCategory?.(row?.category || null)}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartShell>
  );
}

type BoxRow = CaseAnalyticsPayload['scoreBoxByDivision'][number];

export function ScoreBoxPlot({
  rows,
  scoreType,
  selectedDivision,
  onSelectDivision,
}: {
  rows: CaseAnalyticsPayload['scoreBoxByDivision'];
  scoreType: 'priority' | 'value' | 'effort';
  selectedDivision?: string;
  onSelectDivision?: (division: string | null) => void;
}) {
  const data = rows
    .map((row: BoxRow) => {
      const box = row[scoreType];
      if (!box.n || box.median == null) return null;
      const errLow = box.median - (box.min ?? box.median);
      const errHigh = (box.max ?? box.median) - box.median;
      return {
        groupDivision: row.groupDivision,
        median: box.median,
        error: [errLow, errHigh] as [number, number],
        q1: box.q1,
        q3: box.q3,
        min: box.min,
        max: box.max,
        n: box.n,
      };
    })
    .filter(Boolean) as Array<{
    groupDivision: string;
    median: number;
    error: [number, number];
    q1: number | null;
    q3: number | null;
    min: number | null;
    max: number | null;
    n: number;
  }>;

  return (
    <ChartShell
      title={`Score spread by division (${scoreType})`}
      subtitle="Box-and-whisker view of min, Q1, median, Q3 and max - click a row to filter by division"
      height={Math.max(260, data.length * 36)}
      autoHeight
      tableColumns={['Division', 'Median', 'Q1', 'Q3', 'Min', 'Max', 'N']}
      tableRows={data.map((row) => [
        row.groupDivision,
        formatNumber(row.median, 2),
        row.q1 != null ? formatNumber(row.q1, 2) : '-',
        row.q3 != null ? formatNumber(row.q3, 2) : '-',
        row.min != null ? formatNumber(row.min, 2) : '-',
        row.max != null ? formatNumber(row.max, 2) : '-',
        row.n,
      ])}
    >
      <div className="rounded-lg border border-line bg-surface px-3 py-3">
        <div className="mb-2 flex items-center justify-between text-[10px] text-fg-subtle">
          <span>0.0</span>
          <span>1.0</span>
          <span>2.0</span>
          <span>3.0</span>
          <span>4.0</span>
          <span>5.0</span>
        </div>
        <div className="space-y-2">
          {data.map((row) => {
            const min = row.min ?? row.median;
            const q1 = row.q1 ?? row.median;
            const q3 = row.q3 ?? row.median;
            const max = row.max ?? row.median;
            const median = row.median;
            const toPct = (value: number) => `${(Math.max(0, Math.min(5, value)) / 5) * 100}%`;

            return (
              <button
                key={row.groupDivision}
                type="button"
                onClick={() => onSelectDivision?.(row.groupDivision)}
                className={`grid w-full grid-cols-1 gap-3 rounded-lg border px-3 py-2 text-left transition-colors duration-150 ease-premium sm:grid-cols-[minmax(96px,max-content)_1fr] sm:items-center ${
                  selectedDivision === row.groupDivision
                    ? 'border-brand bg-brand-soft'
                    : 'border-line bg-raised hover:border-line-strong'
                }`}
              >
                <div>
                  <div className="text-[12px] font-medium text-fg">{row.groupDivision}</div>
                  <div className="text-[10px] text-fg-subtle">n={row.n}</div>
                </div>
                <div className="relative h-10 min-w-0">
                  <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line" />
                  <div
                    className="absolute top-1/2 h-px -translate-y-1/2 bg-fg-muted"
                    style={{ left: toPct(min), width: `calc(${toPct(max)} - ${toPct(min)})` }}
                  />
                  <div
                    className="absolute top-1/2 h-5 -translate-y-1/2 rounded-sm border border-brand/40 bg-brand-soft"
                    style={{ left: toPct(q1), width: `calc(${toPct(q3)} - ${toPct(q1)})` }}
                  />
                  <div
                    className="absolute top-1/2 h-6 w-0.5 -translate-y-1/2 bg-brand"
                    style={{ left: toPct(median) }}
                  />
                  <div
                    className="absolute top-1/2 h-4 w-px -translate-y-1/2 bg-fg"
                    style={{ left: toPct(min) }}
                  />
                  <div
                    className="absolute top-1/2 h-4 w-px -translate-y-1/2 bg-fg"
                    style={{ left: toPct(max) }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </ChartShell>
  );
}
