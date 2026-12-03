const ExcelJS = require("exceljs");

const MODE_LABELS = {
  portfolio: "Portfolio",
  queue: "Work Queue",
  requests: "My Requests",
};

const SCOPE_LABELS = {
  org: "Organization",
  department: "Department + own",
  own: "Own cases",
};

const KPI_LABELS = {
  totalReceived: "Total submissions",
  totalApproved: "Total approved",
  totalRejected: "Total rejected",
  avgPriorityScore: "Average priority score",
  avgCycleDays: "Average cycle days",
  openTasks: "Open tasks",
  overdueTasks: "Overdue tasks",
};

function addSectionTitle(sheet, title) {
  const row = sheet.addRow([title]);
  row.font = { bold: true, size: 12 };
  return row;
}

function styleHeaderRow(row) {
  row.font = { bold: true };
  row.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFEFF3F8" },
  };
}

function autosizeColumns(sheet) {
  sheet.columns.forEach((column) => {
    let maxLength = 10;
    column.eachCell?.({ includeEmpty: true }, (cell) => {
      const value = cell.value == null ? "" : String(cell.value);
      maxLength = Math.max(maxLength, Math.min(40, value.length + 2));
    });
    column.width = maxLength;
  });
}

function applyNumericFormat(sheet, key, format) {
  const column = sheet.getColumn(key);
  column.numFmt = format;
}

function applyTableStyling(sheet) {
  if (!sheet.rowCount) return;
  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

function toIso(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function toSafeSheetName(name) {
  return String(name).replace(/[:\\/?*\[\]]/g, " ").slice(0, 31);
}

function formatValue(value) {
  if (value == null) return "";
  if (typeof value === "number") return value;
  return String(value);
}

function formatScope(scope) {
  return SCOPE_LABELS[scope] || scope || "";
}

function formatMode(mode) {
  return MODE_LABELS[mode] || mode || "Analytics";
}

function formatReportWindow(filters = {}) {
  if (filters.from || filters.to) {
    const from = filters.from ? toIso(filters.from).slice(0, 10) : "Open";
    const to = filters.to ? toIso(filters.to).slice(0, 10) : "Open";
    return `${from} to ${to}`;
  }
  return "All available dates";
}

function buildAppliedContext(payload) {
  return [
    ["Data View", formatMode(payload.mode)],
    ["Scope Applied", formatScope(payload.scope)],
    ["Generated At", payload.generatedAt || ""],
    ["Latest data change", payload.lastDataChangeAt || ""],
    ["Reporting Period", payload.filters?.period || ""],
    ["Date Range", formatReportWindow(payload.filters)],
    ["Included Records", (payload.detailCases || []).length],
  ];
}

function buildAppliedFilterRows(filters = {}, viewSelections = []) {
  const fields = [
    ["From", filters.from ? toIso(filters.from).slice(0, 10) : "All"],
    ["To", filters.to ? toIso(filters.to).slice(0, 10) : "All"],
    ["Division", filters.groupDivision || "All"],
    ["Project type", filters.projectType || "All"],
    ["Platform", filters.platform || "All"],
    ["Band", filters.band || "All"],
    ["Status", filters.status || "All"],
    ["Intake route", filters.intakeRoute || "All"],
  ];

  if (viewSelections.length) {
    // Narrowing done on screen (chart drill-downs and the like), so the file explains itself.
    fields.push(["On-screen selection", viewSelections.join("; ")]);
  }

  return fields;
}

function addOverviewSheet(workbook, payload) {
  const sheet = workbook.addWorksheet("Overview");
  addSectionTitle(sheet, `${formatMode(payload.mode)} Analytics Export`);
  sheet.addRow([]);
  addSectionTitle(sheet, "Report Context");
  const contextHeader = sheet.addRow(["Field", "Value"]);
  styleHeaderRow(contextHeader);
  buildAppliedContext(payload).forEach((row) => sheet.addRow(row));
  sheet.addRow([]);

  addSectionTitle(sheet, "Summary Metrics");
  const kpiHeader = sheet.addRow(["Metric", "Value"]);
  styleHeaderRow(kpiHeader);
  Object.entries(payload.kpis || {}).forEach(([key, value]) => {
    sheet.addRow([KPI_LABELS[key] || key, formatValue(value)]);
  });
  sheet.addRow([]);

  addSectionTitle(sheet, "Applied Filters");
  const filterHeader = sheet.addRow(["Filter", "Value"]);
  styleHeaderRow(filterHeader);
  buildAppliedFilterRows(payload.filters, payload.viewSelections || []).forEach((row) => sheet.addRow(row));

  applyTableStyling(sheet);
  autosizeColumns(sheet);
  return sheet;
}

function addNoDataRow(sheet, message) {
  sheet.addRow([message]);
  autosizeColumns(sheet);
}

function addTableWorksheet(workbook, name, columns, rows, emptyMessage = "No data available") {
  const sheet = workbook.addWorksheet(toSafeSheetName(name));
  sheet.columns = columns;

  if (rows.length) {
    rows.forEach((row) => sheet.addRow(row));
    applyTableStyling(sheet);
    sheet.autoFilter = {
      from: "A1",
      to: `${String.fromCharCode(64 + columns.length)}1`,
    };
    styleHeaderRow(sheet.getRow(1));
  } else {
    addNoDataRow(sheet, emptyMessage);
  }

  autosizeColumns(sheet);
  return sheet;
}

function buildCaseRows(detailCases = []) {
  return detailCases.map((row) => ({
    ...row,
    submittedAt: toIso(row.submittedAt),
    decidedAt: toIso(row.decidedAt),
  }));
}

function buildStatusSummaryRows(detailCases = []) {
  const counts = new Map();
  detailCases.forEach((row) => {
    const key = row.status || "Unspecified";
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  return Array.from(counts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([status, count]) => ({ status, count }));
}

function buildPriorityRows(histogram) {
  if (!histogram) return [];
  return histogram.bins.map((bin) => {
    const bell = histogram.bellCurve.find((point) => Math.abs(point.x - bin.mid) < 0.01);
    return {
      range: `${bin.from.toFixed(1)}-${bin.to.toFixed(1)}`,
      from: bin.from,
      to: bin.to,
      midpoint: bin.mid,
      count: bin.count,
      normalFit: bell?.y ?? null,
    };
  });
}

function buildScoreSpreadRows(scoreBoxByDivision = []) {
  return scoreBoxByDivision.flatMap((row) =>
    ["priority", "value", "effort"].map((metric) => ({
      groupDivision: row.groupDivision,
      metric,
      n: row[metric]?.n ?? 0,
      min: row[metric]?.min ?? null,
      q1: row[metric]?.q1 ?? null,
      median: row[metric]?.median ?? null,
      q3: row[metric]?.q3 ?? null,
      max: row[metric]?.max ?? null,
    })),
  );
}

function addCasesSheet(workbook, payload) {
  const portfolio = payload.mode === "portfolio";
  const name = portfolio
    ? "Portfolio Cases"
    : payload.mode === "queue"
      ? "Queue Cases"
      : "My Requests";

  const columns = portfolio
    ? [
        { header: "Project Title/ID", key: "projectTitleId", width: 42 },
        { header: "Request Date", key: "submittedAt", width: 16 },
        { header: "Global Rank", key: "globalRank", width: 14 },
        { header: "Priority Band", key: "band", width: 14 },
        { header: "Priority Score", key: "priorityScore", width: 14 },
        { header: "Project Type", key: "projectType", width: 18 },
        { header: "Requesting Function", key: "requestingFunction", width: 24 },
        { header: "Project Sponsor", key: "projectSponsor", width: 24 },
        { header: "Financial Score", key: "financialScore", width: 16 },
        { header: "Effort Score", key: "effortScore", width: 14 },
        { header: "Value Score", key: "valueScore", width: 14 },
        { header: "Request Status", key: "status", width: 18 },
      ]
    : [
        { header: "Case ID", key: "caseId", width: 18 },
        { header: "Title", key: "title", width: 36 },
        { header: "Status", key: "status", width: 18 },
        { header: "Band", key: "band", width: 10 },
        { header: "Group/Division", key: "groupDivision", width: 22 },
        { header: "Project Type", key: "projectType", width: 18 },
        { header: "Platform", key: "platform", width: 18 },
        { header: "Priority Score", key: "priorityScore", width: 14 },
        { header: "Value Score", key: "valueScore", width: 14 },
        { header: "Effort Score", key: "effortScore", width: 14 },
        { header: "Estimated Annual Value NGN", key: "estimatedAnnualValueNgn", width: 24 },
        { header: "Submitted At", key: "submittedAt", width: 22 },
        { header: "Decided At", key: "decidedAt", width: 22 },
        { header: "Global Rank", key: "globalRank", width: 12 },
      ];

  const rows = buildCaseRows(payload.detailCases || []).map((row) => (
    portfolio
      ? {
          ...row,
          projectTitleId: [row.title, row.caseId].filter(Boolean).join(" · "),
          submittedAt: row.submittedAt ? String(row.submittedAt).slice(0, 10) : "",
        }
      : row
  ));

  const sheet = addTableWorksheet(
    workbook,
    name,
    columns,
    rows,
    "No cases matched the selected analytics view.",
  );

  applyNumericFormat(sheet, "priorityScore", "0.00");
  applyNumericFormat(sheet, "valueScore", "0.00");
  applyNumericFormat(sheet, "effortScore", "0.00");
  if (portfolio) {
    applyNumericFormat(sheet, "financialScore", "0.00");
  } else {
    applyNumericFormat(sheet, "estimatedAnnualValueNgn", "#,##0");
  }

  return sheet;
}

function addPortfolioSheets(workbook, payload) {
  addTableWorksheet(
    workbook,
    "Priority Distribution",
    [
      { header: "Score Range", key: "range", width: 16 },
      { header: "From", key: "from", width: 12 },
      { header: "To", key: "to", width: 12 },
      { header: "Midpoint", key: "midpoint", width: 12 },
      { header: "Count", key: "count", width: 10 },
      { header: "Normal Fit", key: "normalFit", width: 12 },
    ],
    buildPriorityRows(payload.priorityHistogram),
    "Priority distribution is unavailable for this export.",
  );

  addTableWorksheet(
    workbook,
    "Band Mix",
    [
      { header: "Band", key: "band", width: 12 },
      { header: "Count", key: "count", width: 12 },
    ],
    payload.bandDistribution || [],
    "No approved cases were available for band analysis.",
  );

  addTableWorksheet(
    workbook,
    "Value vs Effort",
    [
      { header: "Case ID", key: "caseId", width: 18 },
      { header: "Title", key: "title", width: 32 },
      { header: "Band", key: "band", width: 12 },
      { header: "Gate Category", key: "gate1Category", width: 14 },
      { header: "Priority Score", key: "priorityScore", width: 14 },
      { header: "Value Score", key: "valueScore", width: 14 },
      { header: "Effort Score", key: "effortScore", width: 14 },
    ],
    payload.valueEffortScatter || [],
    "No approved cases were available for value-effort analysis.",
  );

  addTableWorksheet(
    workbook,
    "Workflow Funnel",
    [
      { header: "Stage Key", key: "key", width: 16 },
      { header: "Stage", key: "label", width: 24 },
      { header: "Count", key: "count", width: 10 },
    ],
    payload.funnel || [],
    "Workflow funnel data is unavailable for this export.",
  );

  addTableWorksheet(
    workbook,
    "Turnaround Trends",
    [
      { header: "Period", key: "period", width: 16 },
      { header: "Avg Cycle Days", key: "avgCycleDays", width: 16 },
      { header: "Median Cycle Days", key: "medianCycleDays", width: 18 },
      { header: "Submissions", key: "submissions", width: 14 },
      { header: "Approvals", key: "approvals", width: 12 },
      { header: "Rejections", key: "rejections", width: 12 },
      { header: "Reworks", key: "reworks", width: 10 },
    ],
    payload.turnaroundSeries || [],
    "No turnaround trend data matched this export.",
  );

  addTableWorksheet(
    workbook,
    "Financial by Band",
    [
      { header: "Band", key: "category", width: 16 },
      { header: "Cases", key: "n", width: 12 },
      { header: "Sum Annual Value NGN", key: "sumEstimatedAnnualValueNgn", width: 20 },
      { header: "Avg Annual Value NGN", key: "avgEstimatedAnnualValueNgn", width: 20 },
      { header: "Avg Financial Score", key: "avgFinancialScore", width: 18 },
    ],
    payload.financialByBand || [],
    "No financial impact data was available by band.",
  );

  addTableWorksheet(
    workbook,
    "Financial by Division",
    [
      { header: "Division", key: "category", width: 20 },
      { header: "Cases", key: "n", width: 12 },
      { header: "Sum Annual Value NGN", key: "sumEstimatedAnnualValueNgn", width: 20 },
      { header: "Avg Annual Value NGN", key: "avgEstimatedAnnualValueNgn", width: 20 },
      { header: "Avg Financial Score", key: "avgFinancialScore", width: 18 },
    ],
    payload.financialByDivision || [],
    "No financial impact data was available by division.",
  );

  addTableWorksheet(
    workbook,
    "Score Spread",
    [
      { header: "Division", key: "groupDivision", width: 20 },
      { header: "Metric", key: "metric", width: 12 },
      { header: "N", key: "n", width: 8 },
      { header: "Min", key: "min", width: 10 },
      { header: "Q1", key: "q1", width: 10 },
      { header: "Median", key: "median", width: 10 },
      { header: "Q3", key: "q3", width: 10 },
      { header: "Max", key: "max", width: 10 },
    ],
    buildScoreSpreadRows(payload.scoreBoxByDivision || []),
    "No score spread data was available by division.",
  );
}

function addQueueSheets(workbook, payload) {
  addTableWorksheet(
    workbook,
    "Queue Status Summary",
    [
      { header: "Status", key: "status", width: 20 },
      { header: "Count", key: "count", width: 12 },
    ],
    buildStatusSummaryRows(payload.detailCases || []),
    "No queue cases matched the export filters.",
  );

  addTableWorksheet(
    workbook,
    "Workflow Funnel",
    [
      { header: "Stage Key", key: "key", width: 16 },
      { header: "Stage", key: "label", width: 24 },
      { header: "Count", key: "count", width: 10 },
    ],
    payload.funnel || [],
    "Workflow funnel data is unavailable for this export.",
  );

  addTableWorksheet(
    workbook,
    "Turnaround Trends",
    [
      { header: "Period", key: "period", width: 16 },
      { header: "Avg Cycle Days", key: "avgCycleDays", width: 16 },
      { header: "Median Cycle Days", key: "medianCycleDays", width: 18 },
      { header: "Submissions", key: "submissions", width: 14 },
      { header: "Approvals", key: "approvals", width: 12 },
      { header: "Rejections", key: "rejections", width: 12 },
      { header: "Reworks", key: "reworks", width: 10 },
    ],
    payload.turnaroundSeries || [],
    "No turnaround trend data matched this export.",
  );
}

function addRequestSheets(workbook, payload) {
  addTableWorksheet(
    workbook,
    "Request Status Summary",
    [
      { header: "Status", key: "status", width: 20 },
      { header: "Count", key: "count", width: 12 },
    ],
    buildStatusSummaryRows(payload.detailCases || []),
    "No requests matched the export filters.",
  );

  addTableWorksheet(
    workbook,
    "Turnaround Trends",
    [
      { header: "Period", key: "period", width: 16 },
      { header: "Avg Cycle Days", key: "avgCycleDays", width: 16 },
      { header: "Median Cycle Days", key: "medianCycleDays", width: 18 },
      { header: "Submissions", key: "submissions", width: 14 },
      { header: "Approvals", key: "approvals", width: 12 },
      { header: "Rejections", key: "rejections", width: 12 },
      { header: "Reworks", key: "reworks", width: 10 },
    ],
    payload.turnaroundSeries || [],
    "No turnaround trend data matched this export.",
  );
}

async function buildAnalyticsWorkbook(payload) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Mosaic";
  workbook.created = new Date();
  workbook.modified = new Date();

  addOverviewSheet(workbook, payload);
  addCasesSheet(workbook, payload);

  if (payload.mode === "portfolio") {
    addPortfolioSheets(workbook, payload);
  } else if (payload.mode === "queue") {
    addQueueSheets(workbook, payload);
  } else {
    addRequestSheets(workbook, payload);
  }

  return workbook.xlsx.writeBuffer();
}

module.exports = { buildAnalyticsWorkbook };
