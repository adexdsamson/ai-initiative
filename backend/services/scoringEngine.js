/**
 * Deterministic scoring / banding / ranking per Mosaic v2 PRD.
 * Pure functions only — no I/O, no formatters.
 * Optional `rubric` overlays org-published weights and bands from Settings.
 */

const VALUE_WEIGHTS = {
    customerImpact: 0.2,
    strategicAlignment: 0.25,
    riskCompliance: 0.25,
    processEfficiency: 0.15,
    reachBreadth: 0.15
};

const EFFORT_WEIGHTS = {
    estimatedEffort: 0.6,
    deliveryComplexity: 0.4
};

const M = 1_000_000;
const B = 1_000_000_000;

/** Inclusive NGN bands → 0-5 Financial Impact score. */
const FINANCIAL_BANDS = [
    { score: 0, min: 0, max: 0 },
    { score: 1, min: 1, max: 10 * M },
    { score: 2, min: 10 * M + 1, max: 100 * M },
    { score: 3, min: 100 * M + 1, max: 500 * M },
    { score: 4, min: 500 * M + 1, max: B },
    { score: 5, min: B + 1, max: Number.MAX_SAFE_INTEGER }
];

const BAND_RANGES = [
    { band: 'P1', min: 3.75, max: 5.0 },
    { band: 'P2', min: 2.5, max: 3.74 },
    { band: 'P3', min: 1.25, max: 2.49 },
    { band: 'P4', min: 0.0, max: 1.24 }
];

const BAND_PRECEDENCE = { R1: 1, R2: 2, P1: 3, P2: 4, P3: 5, P4: 6 };

/** Every dimension score is anchored on a 0–5 scale, so inversion is 5 − score. */
const SCORE_MAX = 5;

const PRIORITY_SOURCES = new Set(['value', 'effort', 'financial']);

const DEFAULT_PRIORITY_TERMS = [
    { key: 'value', label: 'Value', source: 'value', transform: 'direct', weight: 0.5 },
    { key: 'effortInverse', label: 'Effort (inverse)', source: 'effort', transform: 'inverse', weight: 0.2 },
    { key: 'financial', label: 'Financial impact', source: 'financial', transform: 'direct', weight: 0.3 }
];

// Half-up to two decimals. The epsilon stops values like 1.005 rounding down from float error.
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * A dimension score: a whole number 0 to 5, or null. A missing score is null, never 0:
 * null, blank text and booleans are not scores, even though Number() would turn them into 0 or 1.
 */
const clampScore = (n) => {
    if (n === null || n === undefined || typeof n === 'boolean') return null;
    if (typeof n === 'string' && n.trim() === '') return null;
    const num = Number(n);
    if (!Number.isFinite(num)) return null;
    const rounded = Math.round(num);
    if (rounded < 0 || rounded > 5) return null;
    return rounded;
};

function weightMapFromDimensions(dimensions, fallback) {
    const map = { ...fallback };
    if (!Array.isArray(dimensions) || !dimensions.length) return map;
    for (const dim of dimensions) {
        const key = typeof dim?.key === 'string' ? dim.key : '';
        const weight = Number(dim?.weight);
        if (key && Number.isFinite(weight)) map[key] = weight;
    }
    return map;
}

function calcWeightedScore(scores, weights) {
    if (!scores) return null;
    let total = 0;
    for (const [key, weight] of Object.entries(weights)) {
        const s = clampScore(scores[key]);
        if (s === null) return null;
        total += s * weight;
    }
    return round2(total);
}

function calcValueScore(scores, rubric) {
    return calcWeightedScore(scores, weightMapFromDimensions(rubric?.valueDimensions, VALUE_WEIGHTS));
}

function calcEffortScore(scores, rubric) {
    return calcWeightedScore(scores, weightMapFromDimensions(rubric?.effortDimensions, EFFORT_WEIGHTS));
}

/**
 * Resolve the priority formula terms for a rubric.
 *
 * Precedence: admin-composed `priorityFormula.terms` → legacy `priorityWeights`
 * → PRD defaults. Older rubrics carry only `priorityWeights`, so the flattened
 * form has to stay a first-class input rather than a migration step.
 */
function priorityTermsFromRubric(rubric) {
    const terms = rubric?.priorityFormula?.terms;
    if (Array.isArray(terms) && terms.length) {
        const usable = terms.filter(
            (term) => PRIORITY_SOURCES.has(term?.source) && Number.isFinite(Number(term?.weight)),
        );
        if (usable.length) return usable;
    }

    const pw = rubric?.priorityWeights;
    const weight = (raw, fallback) => (Number.isFinite(Number(raw)) ? Number(raw) : fallback);
    if (pw && typeof pw === 'object') {
        return [
            { source: 'value', transform: 'direct', weight: weight(pw.value, 0.5) },
            { source: 'effort', transform: 'inverse', weight: weight(pw.effortInverse, 0.2) },
            { source: 'financial', transform: 'direct', weight: weight(pw.financial, 0.3) }
        ];
    }
    return DEFAULT_PRIORITY_TERMS;
}

/**
 * Priority = Σ (term score × term weight), where an `inverse` term contributes
 * (5 − score) so low effort ranks high. Defaults to
 * (Value × 0.50) + ((5 − Effort) × 0.20) + (Financial × 0.30).
 */
function calcPriorityScore(value, effort, financial, rubric) {
    const inputs = {
        value: Number(value),
        effort: Number(effort),
        financial: Number(financial)
    };
    if (!Object.values(inputs).every(Number.isFinite)) return null;

    let total = 0;
    for (const term of priorityTermsFromRubric(rubric)) {
        const score = inputs[term.source];
        if (!Number.isFinite(score)) continue;
        const contribution = term.transform === 'inverse' ? SCORE_MAX - score : score;
        total += contribution * Number(term.weight);
    }
    return round2(total);
}

function financialScoreFromNgn(ngn, rubric) {
    const value = Number(ngn);
    if (!Number.isFinite(value) || value < 0) return 0;
    const bands = Array.isArray(rubric?.financialBands) && rubric.financialBands.length
        ? rubric.financialBands
        : FINANCIAL_BANDS;
    const match = bands.find((band) => value >= Number(band.min) && value <= Number(band.max));
    if (match) return Number(match.score);
    // Bands are whole naira, so a fractional amount (10,000,000.50) can sit between two of them.
    // It belongs to the band below it, not to score 0.
    const below = bands
        .filter((band) => value >= Number(band.min))
        .sort((a, b) => Number(b.min) - Number(a.min))[0];
    return below ? Number(below.score) : 0;
}

/**
 * Gate 1 claims override score-derived bands.
 * @param {{ r1a?: string, r1b?: string, r2?: string }} gate1
 * @param {number} priorityScore
 * @param {{ bandRanges?: Array<{ band: string, min: number, max: number }> }} [rubric]
 */
function deriveBand(gate1, priorityScore, rubric) {
    if (gate1?.r1a === 'Yes' || gate1?.r1b === 'Yes') return 'R1';
    if (gate1?.r2 === 'Yes') return 'R2';
    const score = Number(priorityScore);
    if (!Number.isFinite(score)) return 'P4';
    const ranges = Array.isArray(rubric?.bandRanges) && rubric.bandRanges.length
        ? rubric.bandRanges
        : BAND_RANGES;
    const match = ranges.find((range) => score >= Number(range.min) && score <= Number(range.max));
    return match ? match.band : 'P4';
}

/**
 * Recompute derived totals from approved inputs already on the case document.
 * Does not mutate; returns a plain patch object.
 */
function computeDerivedScores(caseDoc, rubric) {
    const valueScore = caseDoc.valueScores ? calcValueScore(caseDoc.valueScores, rubric) : undefined;
    const effortScore = caseDoc.effortScores ? calcEffortScore(caseDoc.effortScores, rubric) : undefined;
    const financialScore = caseDoc.financialScore;

    if (valueScore == null || effortScore == null || financialScore == null) {
        return { valueScore, effortScore, financialScore };
    }

    const priorityScore = calcPriorityScore(valueScore, effortScore, financialScore, rubric);
    const band = deriveBand(caseDoc.gate1, priorityScore, rubric);
    return { valueScore, effortScore, financialScore, priorityScore, band };
}

/** Mutates caseDoc with whatever derived totals are currently computable. */
function applyDerivedScores(caseDoc, rubric) {
    const derived = computeDerivedScores(caseDoc, rubric);
    if (derived.valueScore != null) caseDoc.valueScore = derived.valueScore;
    if (derived.effortScore != null) caseDoc.effortScore = derived.effortScore;
    if (derived.priorityScore != null) {
        caseDoc.priorityScore = derived.priorityScore;
        caseDoc.band = derived.band;
    }
    return derived;
}

/**
 * Sort approved cases into a unique global rank order.
 * @param {Array<{ caseId: string, band?: string, priorityScore?: number }>} cases
 */
function rankPortfolio(cases) {
    return [...cases].sort((a, b) => {
        const pa = BAND_PRECEDENCE[a.band] ?? 99;
        const pb = BAND_PRECEDENCE[b.band] ?? 99;
        if (pa !== pb) return pa - pb;
        const sa = Number(a.priorityScore) || 0;
        const sb = Number(b.priorityScore) || 0;
        if (sb !== sa) return sb - sa;
        return String(a.caseId).localeCompare(String(b.caseId));
    });
}

module.exports = {
    VALUE_WEIGHTS,
    EFFORT_WEIGHTS,
    FINANCIAL_BANDS,
    BAND_RANGES,
    BAND_PRECEDENCE,
    SCORE_MAX,
    DEFAULT_PRIORITY_TERMS,
    round2,
    clampScore,
    calcValueScore,
    calcEffortScore,
    priorityTermsFromRubric,
    calcPriorityScore,
    financialScoreFromNgn,
    deriveBand,
    computeDerivedScores,
    applyDerivedScores,
    rankPortfolio
};
