/**
 * Mosaic case analytics aggregations (permission-scoped case arrays in → chart payload out).
 */

const BANDS = ["R1", "R2", "P1", "P2", "P3", "P4"];
const FUNNEL_STAGES = [
  { key: "submitted", label: "Submitted" },
  { key: "solution_clearance", label: "Solution clearance" },
  { key: "gate1_risk", label: "Gate 1 risk" },
  { key: "gate1_strategy", label: "Gate 1 strategy" },
  { key: "gate1_regulatory", label: "Gate 1 regulatory" },
  { key: "bpo_assessment", label: "BPO assessment" },
  { key: "effort_assessment", label: "Effort assessment" },
  { key: "financial_validation", label: "Financial validation" },
  { key: "value_validation", label: "Value validation" },
  { key: "effort_validation", label: "Effort validation" },
  { key: "cio_decision", label: "CIO decision" },
  { key: "ranked", label: "Ranked" },
  { key: "pi_planning", label: "PI planning" },
];

const HISTOGRAM_BINS = 10; // 0.00–5.00
const BELL_MIN_N = 10;
const DETAIL_CAP = 500;

function parseDate(value) {
  if (!value || typeof value !== "string") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function startOfUtcDay(date) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function endOfUtcDay(date) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59, 999),
  );
}

function derivePeriodWindow(period, now = new Date()) {
  const end = endOfUtcDay(now);
  const start = startOfUtcDay(now);

  if (period === "year") {
    start.setUTCFullYear(start.getUTCFullYear() - 1);
    start.setUTCDate(start.getUTCDate() + 1);
    return { from: start, to: end };
  }

  if (period === "quarter") {
    start.setUTCMonth(start.getUTCMonth() - 3);
    start.setUTCDate(start.getUTCDate() + 1);
    return { from: start, to: end };
  }

  start.setUTCMonth(start.getUTCMonth() - 1);
  start.setUTCDate(start.getUTCDate() + 1);
  return { from: start, to: end };
}

function parseAnalyticsFilters(query = {}, options = {}) {
  let from = parseDate(query.from);
  let to = parseDate(query.to);
  const period = ["month", "quarter", "year"].includes(query.period)
    ? query.period
    : "month";
  const useDefaultWindow = options.defaultWindow !== false;
  if (!from && !to && useDefaultWindow) {
    const periodWindow = derivePeriodWindow(period);
    from = periodWindow.from;
    to = periodWindow.to;
  } else {
    if (from) from = startOfUtcDay(from);
    if (to) to = endOfUtcDay(to);
  }
  const str = (key) => {
    const v = typeof query[key] === "string" ? query[key].trim() : "";
    return v || null;
  };
  return {
    from,
    to,
    period,
    groupDivision: str("groupDivision"),
    projectType: str("projectType"),
    platform: str("platform"),
    band: str("band"),
    status: str("status"),
    intakeRoute: str("intakeRoute"),
  };
}

/** Attribute filters + date window (visibility already applied). */
function applyAttributeFilters(cases, filters) {
  return cases.filter((c) => {
    if (filters.groupDivision && c.groupDivision !== filters.groupDivision)
      return false;
    if (filters.projectType && c.projectType !== filters.projectType)
      return false;
    if (filters.platform && c.platform !== filters.platform) return false;
    if (filters.band && c.band !== filters.band) return false;
    if (filters.status && c.status !== filters.status) return false;
    if (filters.intakeRoute && c.intakeRoute !== filters.intakeRoute)
      return false;
    if (filters.from || filters.to) {
      const t = c.submittedAt
        ? new Date(c.submittedAt)
        : c.createdAt
          ? new Date(c.createdAt)
          : null;
      if (!t || Number.isNaN(t.getTime())) return false;
      if (filters.from && t < filters.from) return false;
      if (filters.to && t > filters.to) return false;
    }
    return true;
  });
}

function isApproved(c) {
  return c.status === "Approved";
}

function inPrioritizationQueue(c) {
  return c.status === "Approved" || c.status === "Deprioritized";
}

function inPiPlanning(c) {
  return (
    c.status === "Approved" ||
    c.status === "Admitted" ||
    c.status === "Deprioritized"
  );
}

function gate1Category(c) {
  const g = c.gate1 || {};
  if (g.r1a === "Yes" || g.r1b === "Yes") return "R1";
  if (g.r2 === "Yes") return "R2";
  return "P";
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mean(values) {
  if (!values.length) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function stdDev(values, avg) {
  if (values.length < 2 || avg == null) return null;
  const v =
    values.reduce((acc, x) => acc + (x - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(v);
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function cycleDays(c) {
  if (!c.submittedAt || !c.decidedAt) return null;
  const a = new Date(c.submittedAt).getTime();
  const b = new Date(c.decidedAt).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return (b - a) / (1000 * 60 * 60 * 24);
}

function buildPriorityHistogram(approved) {
  const scores = approved
    .map((c) => num(c.priorityScore))
    .filter((v) => v != null);
  const binWidth = 5 / HISTOGRAM_BINS;
  const bins = [];
  for (let i = 0; i < HISTOGRAM_BINS; i += 1) {
    const from = i * binWidth;
    const to = (i + 1) * binWidth;
    bins.push({
      from: Number(from.toFixed(2)),
      to: Number(to.toFixed(2)),
      mid: Number((from + binWidth / 2).toFixed(2)),
      count: 0,
    });
  }
  for (const s of scores) {
    let idx = Math.floor(s / binWidth);
    if (idx >= HISTOGRAM_BINS) idx = HISTOGRAM_BINS - 1;
    if (idx < 0) idx = 0;
    bins[idx].count += 1;
  }
  const avg = mean(scores);
  const med = median(scores);
  const sd = stdDev(scores, avg);
  let bellCurve = [];
  if (scores.length >= BELL_MIN_N && avg != null && sd != null && sd > 0) {
    bellCurve = bins.map((b) => {
      const x = b.mid;
      const density =
        (1 / (sd * Math.sqrt(2 * Math.PI))) *
        Math.exp(-0.5 * ((x - avg) / sd) ** 2);
      // Scale density to approximate counts in bin width
      return { x, y: Number((density * scores.length * binWidth).toFixed(3)) };
    });
  }
  return {
    bins,
    mean: avg != null ? Number(avg.toFixed(3)) : null,
    median: med != null ? Number(med.toFixed(3)) : null,
    stdDev: sd != null ? Number(sd.toFixed(3)) : null,
    n: scores.length,
    bellCurveEligible: scores.length >= BELL_MIN_N,
    bellCurve,
    bellLabel:
      scores.length >= BELL_MIN_N
        ? "Normal distribution fit (not the actual distribution)"
        : null,
  };
}

function buildScatter(approved) {
  return approved
    .map((c) => {
      const valueScore = num(c.valueScore);
      const effortScore = num(c.effortScore);
      if (valueScore == null || effortScore == null) return null;
      return {
        caseId: c.caseId,
        title: c.title || "",
        valueScore,
        effortScore,
        band: c.band || "",
        gate1Category: gate1Category(c),
        priorityScore: num(c.priorityScore),
      };
    })
    .filter(Boolean);
}

function buildBandDistribution(approved) {
  const counts = Object.fromEntries(BANDS.map((b) => [b, 0]));
  for (const c of approved) {
    if (c.band && counts[c.band] != null) counts[c.band] += 1;
  }
  return BANDS.map((band) => ({ band, count: counts[band] }));
}

function boxForScores(values) {
  if (!values.length) {
    return { min: null, q1: null, median: null, q3: null, max: null, n: 0 };
  }
  const s = [...values].sort((a, b) => a - b);
  return {
    min: s[0],
    q1: percentile(s, 0.25),
    median: percentile(s, 0.5),
    q3: percentile(s, 0.75),
    max: s[s.length - 1],
    n: s.length,
  };
}

function buildScoreBoxByDivision(approved) {
  const byDiv = new Map();
  for (const c of approved) {
    const div = (c.groupDivision || "Unspecified").trim() || "Unspecified";
    if (!byDiv.has(div))
      byDiv.set(div, { priority: [], value: [], effort: [] });
    const bucket = byDiv.get(div);
    const p = num(c.priorityScore);
    const v = num(c.valueScore);
    const e = num(c.effortScore);
    if (p != null) bucket.priority.push(p);
    if (v != null) bucket.value.push(v);
    if (e != null) bucket.effort.push(e);
  }
  return Array.from(byDiv.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([groupDivision, scores]) => ({
      groupDivision,
      priority: boxForScores(scores.priority),
      value: boxForScores(scores.value),
      effort: boxForScores(scores.effort),
    }));
}

function statusAtLeast(c, statuses) {
  return statuses.includes(c.status);
}

function passedFunnelStage(c, stageKey) {
  switch (stageKey) {
    case "submitted":
      return c.status !== "Draft" && c.status !== "Suspended";
    case "solution_clearance":
      return statusAtLeast(c, [
        "Solution Clearance",
        "Gate 1 Validation",
        "Gate 2 Assessment",
        "Gate 2 Validation",
        "CIO Review",
        "Approved",
        "Rejected",
      ]);
    case "gate1_risk":
    case "gate1_strategy":
    case "gate1_regulatory":
      return statusAtLeast(c, [
        "Gate 1 Validation",
        "Gate 2 Assessment",
        "Gate 2 Validation",
        "CIO Review",
        "Approved",
        "Rejected",
      ]);
    case "bpo_assessment":
    case "effort_assessment":
      return statusAtLeast(c, [
        "Gate 2 Assessment",
        "Gate 2 Validation",
        "CIO Review",
        "Approved",
        "Rejected",
      ]);
    case "financial_validation":
      return Boolean(num(c.financialScore) != null || statusAtLeast(c, [
        "Gate 2 Validation",
        "CIO Review",
        "Approved",
        "Rejected",
      ]));
    case "value_validation":
      return Boolean(num(c.valueScore) != null || statusAtLeast(c, [
        "Gate 2 Validation",
        "CIO Review",
        "Approved",
        "Rejected",
      ]));
    case "effort_validation":
      return Boolean(num(c.effortScore) != null || statusAtLeast(c, [
        "Gate 2 Validation",
        "CIO Review",
        "Approved",
        "Rejected",
      ]));
    case "cio_decision":
      return statusAtLeast(c, ["CIO Review", "Approved", "Rejected"]);
    case "ranked":
      return c.status === "Approved" && (c.globalRank != null || c.band);
    case "pi_planning":
      return inPiPlanning(c);
    default:
      return false;
  }
}

function buildFunnel(cases, piPlanningCases = cases) {
  return FUNNEL_STAGES.map((stage) => ({
    key: stage.key,
    label: stage.label,
    count: (stage.key === "pi_planning" ? piPlanningCases : cases).filter((c) =>
      passedFunnelStage(c, stage.key),
    ).length,
  }));
}

function periodKey(date, period) {
  const d = new Date(date);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  if (period === "year") return `${y}`;
  if (period === "quarter") {
    const q = Math.floor((m - 1) / 3) + 1;
    return `${y}-Q${q}`;
  }
  return `${y}-${String(m).padStart(2, "0")}`;
}

function buildTurnaroundSeries(cases, period) {
  const buckets = new Map();
  const ensure = (key) => {
    if (!buckets.has(key)) {
      buckets.set(key, {
        period: key,
        cycleDays: [],
        submissions: 0,
        approvals: 0,
        rejections: 0,
        reworks: 0,
      });
    }
    return buckets.get(key);
  };

  for (const c of cases) {
    if (c.submittedAt) {
      const key = periodKey(c.submittedAt, period);
      ensure(key).submissions += 1;
    }
    if (c.decidedAt && c.status === "Approved") {
      const key = periodKey(c.decidedAt, period);
      const b = ensure(key);
      b.approvals += 1;
      const days = cycleDays(c);
      if (days != null) b.cycleDays.push(days);
    }
    if (c.decidedAt && c.status === "Rejected") {
      const key = periodKey(c.decidedAt, period);
      ensure(key).rejections += 1;
    }
    // Rework proxy: cases that have been sent back still in flow — use status history light: REWORK not on case; count open rework via tasks elsewhere
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((b) => ({
      period: b.period,
      avgCycleDays: b.cycleDays.length
        ? Number(mean(b.cycleDays).toFixed(2))
        : null,
      medianCycleDays: b.cycleDays.length
        ? Number(median(b.cycleDays).toFixed(2))
        : null,
      submissions: b.submissions,
      approvals: b.approvals,
      rejections: b.rejections,
      reworks: b.reworks,
    }));
}

function buildFinancial(approved, groupKey) {
  const map = new Map();
  for (const c of approved) {
    const key =
      groupKey === "band"
        ? c.band || "Unbanded"
        : (c.groupDivision || "Unspecified").trim() || "Unspecified";
    if (!map.has(key)) {
      map.set(key, {
        category: key,
        sumNgn: 0,
        avgNgn: 0,
        sumFinancialScore: 0,
        financialScoreN: 0,
        n: 0,
      });
    }
    const row = map.get(key);
    row.n += 1;
    const ngn = num(c.estimatedAnnualValueNgn) || 0;
    row.sumNgn += ngn;
    const fs = num(c.financialScore);
    if (fs != null) {
      row.sumFinancialScore += fs;
      row.financialScoreN += 1;
    }
  }
  return Array.from(map.values())
    .map((r) => ({
      category: r.category,
      n: r.n,
      sumEstimatedAnnualValueNgn: r.sumNgn,
      avgEstimatedAnnualValueNgn: r.n ? r.sumNgn / r.n : 0,
      avgFinancialScore: r.financialScoreN
        ? r.sumFinancialScore / r.financialScoreN
        : null,
    }))
    .sort(
      (a, b) => b.sumEstimatedAnnualValueNgn - a.sumEstimatedAnnualValueNgn,
    );
}

function buildKpis(cases, tasks, approved) {
  const decided = cases.filter(
    (c) => c.decidedAt && (c.status === "Approved" || c.status === "Rejected"),
  );
  const cycles = decided.map(cycleDays).filter((v) => v != null);
  const priScores = approved
    .map((c) => num(c.priorityScore))
    .filter((v) => v != null);
  const openTasks = (tasks || []).filter((t) => t.status === "Open");
  const overdueTasks = openTasks.filter(
    (t) =>
      t.slaStatus === "overdue" || (t.dueAt && new Date(t.dueAt) < new Date()),
  );

  return {
    totalReceived: cases.filter((c) => c.status !== "Draft" && c.status !== "Suspended").length,
    totalApproved: approved.length,
    avgPriorityScore: priScores.length
      ? Number(mean(priScores).toFixed(3))
      : null,
    avgCycleDays: cycles.length ? Number(mean(cycles).toFixed(2)) : null,
    openTasks: openTasks.length,
    overdueTasks: overdueTasks.length,
    totalRejected: cases.filter((c) => c.status === "Rejected").length,
  };
}

function personName(user) {
  if (!user || typeof user !== "object") return "";
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  return name || user.username || user.email || "";
}

function requestingFunction(caseDoc) {
  const raw = String(caseDoc.groupDivision || "").trim();
  if (/^others?$/i.test(raw)) {
    return String(caseDoc.groupDivisionOther || "").trim() || raw;
  }
  return raw;
}

function buildDetailCases(cases) {
  return cases.slice(0, DETAIL_CAP).map((c) => ({
    caseId: c.caseId,
    title: c.title || "",
    status: c.status,
    band: c.band || "",
    groupDivision: c.groupDivision || "",
    groupDivisionOther: c.groupDivisionOther || "",
    requestingFunction: requestingFunction(c),
    projectType: c.projectType || "",
    platform: c.platform || "",
    projectSponsor: personName(c.requester),
    priorityScore: num(c.priorityScore),
    financialScore: num(c.financialScore),
    valueScore: num(c.valueScore),
    effortScore: num(c.effortScore),
    estimatedAnnualValueNgn: num(c.estimatedAnnualValueNgn),
    submittedAt: c.submittedAt || null,
    decidedAt: c.decidedAt || null,
    globalRank: c.globalRank ?? null,
  }));
}

function buildAvailableRange(cases) {
  const submittedDates = cases
    .map((c) => c.submittedAt || c.createdAt || null)
    .filter(Boolean)
    .map((value) => new Date(value))
    .filter((date) => !Number.isNaN(date.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());

  const decidedDates = cases
    .map((c) => c.decidedAt || null)
    .filter(Boolean)
    .map((value) => new Date(value))
    .filter((date) => !Number.isNaN(date.getTime()))
    .sort((a, b) => a.getTime() - b.getTime());

  return {
    submittedFrom: submittedDates[0]?.toISOString() || null,
    submittedTo: submittedDates[submittedDates.length - 1]?.toISOString() || null,
    decidedFrom: decidedDates[0]?.toISOString() || null,
    decidedTo: decidedDates[decidedDates.length - 1]?.toISOString() || null,
  };
}

function latestIso(values) {
  const dates = values
    .filter(Boolean)
    .map((value) => new Date(value))
    .filter((date) => !Number.isNaN(date.getTime()));

  if (!dates.length) return null;

  dates.sort((a, b) => b.getTime() - a.getTime());
  return dates[0].toISOString();
}

/**
 * @param {object[]} cases — lean case docs already visibility-filtered
 * @param {object[]} tasks — open/related tasks for those cases (optional)
 * @param {object} filters — from parseAnalyticsFilters
 * @param {{ scope: string }} meta
 */
function computeCaseAnalytics(cases, tasks, filters, meta = {}) {
  const mode = meta.mode || "requests";
  const visible = (cases || []).filter((c) => c.status !== "Suspended");
  const filtered = applyAttributeFilters(visible, filters);

  const approvedOnly = filtered.filter(isApproved);
  const queueCases = filtered.filter(inPrioritizationQueue);
  const operationalOnly = filtered.filter(
    (c) => c.status && c.status !== "Draft" && c.status !== "Suspended" && c.status !== "Approved",
  );
  const requestScopeCases = filtered;

  const activeCases =
    mode === "portfolio"
      ? queueCases
      : mode === "queue"
        ? operationalOnly
        : requestScopeCases;

  const caseIds = new Set(activeCases.map((c) => String(c._id || c.caseId)));
  const scopedTasks = (tasks || []).filter(
    (t) => caseIds.has(String(t.case)) || caseIds.has(String(t.caseId)),
  );

  const reworkByPeriod = new Map();
  for (const t of scopedTasks) {
    if (t.type !== "REWORK") continue;
    const when = t.assignedAt || t.createdAt;
    if (!when) continue;
    const key = periodKey(when, filters.period);
    reworkByPeriod.set(key, (reworkByPeriod.get(key) || 0) + 1);
  }

  const turnaroundSeries = buildTurnaroundSeries(
    activeCases,
    filters.period,
  ).map((row) => ({
    ...row,
    reworks: reworkByPeriod.get(row.period) || row.reworks || 0,
  }));

  const portfolioKpiIds = new Set(filtered.map((c) => String(c._id || c.caseId)));
  const portfolioKpiTasks = (tasks || []).filter(
    (t) => portfolioKpiIds.has(String(t.case)) || portfolioKpiIds.has(String(t.caseId)),
  );

  return {
    generatedAt: new Date().toISOString(),
    lastDataChangeAt: latestIso(
      activeCases.map((c) => c.updatedAt || c.decidedAt || c.submittedAt || c.createdAt),
    ),
    scope: meta.scope || "own",
    mode,
    availableRange: buildAvailableRange(cases),
    filters: {
      from: filters.from ? filters.from.toISOString() : null,
      to: filters.to ? filters.to.toISOString() : null,
      period: filters.period,
      groupDivision: filters.groupDivision,
      projectType: filters.projectType,
      platform: filters.platform,
      band: filters.band,
      status: filters.status,
      intakeRoute: filters.intakeRoute,
    },
    kpis: {
      ...buildKpis(
        mode === "portfolio" ? filtered : activeCases,
        mode === "portfolio" ? portfolioKpiTasks : scopedTasks,
        approvedOnly,
      ),
      totalAdmitted: visible.filter((c) => c.status === "Admitted").length,
    },
    priorityHistogram:
      mode === "queue" ? null : buildPriorityHistogram(mode === "portfolio" ? queueCases : approvedOnly),
    valueEffortScatter: mode === "portfolio" ? buildScatter(queueCases) : [],
    bandDistribution:
      mode === "queue" ? [] : buildBandDistribution(mode === "portfolio" ? queueCases : approvedOnly),
    scoreBoxByDivision:
      mode === "portfolio" ? buildScoreBoxByDivision(queueCases) : [],
    funnel:
      mode === "requests"
        ? []
        : buildFunnel(
            activeCases,
            mode === "portfolio" ? filtered.filter(inPiPlanning) : activeCases,
          ),
    turnaroundSeries,
    financialByBand:
      mode === "portfolio" ? buildFinancial(queueCases, "band") : [],
    financialByDivision:
      mode === "portfolio" ? buildFinancial(queueCases, "division") : [],
    detailCases: buildDetailCases(
      mode === "portfolio"
        ? filtered.filter(
            (c) => inPrioritizationQueue(c) || c.status === "Admitted",
          )
        : activeCases,
    ),
  };
}

function toSafeCsvCell(value) {
  const text = value == null ? "" : String(value);
  const escaped = text.replace(/"/g, '""');
  const guarded = /^[\t\r ]*[=+\-@]/.test(escaped) ? `'${escaped}` : escaped;
  return `"${guarded}"`;
}

function buildAnalyticsCsv(detailCases) {
  const headers = [
    "Case ID",
    "Title",
    "Status",
    "Band",
    "Group/Division",
    "Project Type",
    "Platform",
    "Priority Score",
    "Value Score",
    "Effort Score",
    "Estimated Annual Value NGN",
    "Submitted At",
    "Decided At",
    "Global Rank",
  ];
  const lines = [headers.join(",")];
  for (const row of detailCases) {
    lines.push(
      [
        toSafeCsvCell(row.caseId),
        toSafeCsvCell(row.title),
        toSafeCsvCell(row.status),
        toSafeCsvCell(row.band),
        toSafeCsvCell(row.groupDivision),
        toSafeCsvCell(row.projectType),
        toSafeCsvCell(row.platform),
        toSafeCsvCell(row.priorityScore),
        toSafeCsvCell(row.valueScore),
        toSafeCsvCell(row.effortScore),
        toSafeCsvCell(row.estimatedAnnualValueNgn),
        toSafeCsvCell(
          row.submittedAt ? new Date(row.submittedAt).toISOString() : "",
        ),
        toSafeCsvCell(
          row.decidedAt ? new Date(row.decidedAt).toISOString() : "",
        ),
        toSafeCsvCell(row.globalRank),
      ].join(","),
    );
  }
  return lines.join("\n");
}

module.exports = {
  BANDS,
  FUNNEL_STAGES,
  BELL_MIN_N,
  DETAIL_CAP,
  parseAnalyticsFilters,
  applyAttributeFilters,
  computeCaseAnalytics,
  buildAnalyticsCsv,
  toSafeCsvCell,
  mean,
  median,
  stdDev,
  cycleDays,
  buildPriorityHistogram,
  buildBandDistribution,
  buildAvailableRange,
};
