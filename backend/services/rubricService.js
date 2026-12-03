const RubricVersion = require('../models/RubricVersion');
const { sanitizePlainText } = require('../utils/sanitizeInitiativeForm');

const ANCHOR_COUNT = 6;
const ANCHOR_MAX = 180;

const M = 1_000_000;
const B = 1_000_000_000;

const DEFAULT_VALUE_DIMENSIONS = [
    {
        key: 'customerImpact',
        label: 'Customer / User Impact',
        weight: 0.2,
        anchors: [
            'No user-facing change.',
            'Very small group with minor convenience.',
            'One team or small function; some improvement to ease of work.',
            'Full department or several teams; clear usability and productivity gains.',
            'Many departments or large staff populations.',
            'Enterprise-wide, transformative change.'
        ]
    },
    {
        key: 'strategicAlignment',
        label: 'Strategic Alignment',
        weight: 0.25,
        anchors: [
            'No link to any strategic initiative.',
            'Very weak or indirect link.',
            'Supports a secondary or departmental initiative.',
            'Clearly mapped to one important strategic initiative.',
            'Strongly supports multiple strategic initiatives.',
            'Critical enabler for a flagship, group-defining strategy.'
        ]
    },
    {
        key: 'riskCompliance',
        label: 'Risk / Compliance Impact',
        weight: 0.25,
        anchors: [
            'No impact on risk or compliance.',
            'Minor hygiene improvement.',
            'Addresses a minor risk or small audit issue.',
            'Materially reduces a significant risk or closes a notable audit finding.',
            'Strong reduction across multiple findings or severe risk areas.',
            'Critical risk reduction preventing major fines, sanctions or catastrophic incidents.'
        ]
    },
    {
        key: 'processEfficiency',
        label: 'Process Efficiency & TAT Improvement',
        weight: 0.15,
        anchors: [
            'No process improvement.',
            'Small time saving for a few individuals.',
            'Some manual steps removed for one team.',
            'Streamlines a full process with clear TAT and error reduction.',
            'Major automation across units.',
            'Step-change efficiency; large-scale automation with significant FTE or cost avoidance.'
        ]
    },
    {
        key: 'reachBreadth',
        label: 'Reach / Usage Breadth',
        weight: 0.15,
        anchors: [
            'Benefit local to a single individual.',
            'Small working group only.',
            'One team or small department.',
            'One major department or several teams.',
            'Cross-department or multi-entity impact.',
            'Enterprise- or group-wide impact across many locations and subsidiaries.'
        ]
    }
];

const DEFAULT_EFFORT_DIMENSIONS = [
    {
        key: 'estimatedEffort',
        label: 'Estimated Effort',
        weight: 0.6,
        anchors: [
            'Negligible - absorbed into business as usual.',
            'Days of work for one person.',
            'A few sprints for a small team.',
            'One quarter for a full squad.',
            'Two or more quarters, multiple squads.',
            'Multi-year programme scale.'
        ]
    },
    {
        key: 'deliveryComplexity',
        label: 'Delivery Complexity',
        weight: 0.4,
        anchors: [
            'Self-contained, no integrations.',
            'One simple integration, well understood.',
            'A few integrations with modern systems.',
            'Legacy system integration required.',
            'Multiple legacy integrations plus vendor dependency.',
            'Deep legacy rework with critical third-party dependency.'
        ]
    }
];

const DEFAULT_FINANCIAL_BANDS = [
    { score: 0, rating: 'None', label: 'NGN 0 or no credible estimate', min: 0, max: 0, guidance: 'No measurable financial impact.' },
    { score: 1, rating: 'Very Low', label: 'Above NGN 0 to NGN 10 million', min: 1, max: 10 * M, guidance: 'Minor cost savings or small loss reduction.' },
    { score: 2, rating: 'Low', label: 'Above NGN 10 million to NGN 100 million', min: 10 * M + 1, max: 100 * M, guidance: 'Clear but limited benefit.' },
    { score: 3, rating: 'Medium', label: 'Above NGN 100 million to NGN 500 million', min: 100 * M + 1, max: 500 * M, guidance: 'Meaningful annual value for one business unit.' },
    { score: 4, rating: 'High', label: 'Above NGN 500 million to NGN 1 billion', min: 500 * M + 1, max: B, guidance: 'Significant value across a major product or unit.' },
    { score: 5, rating: 'Very High', label: 'Above NGN 1 billion', min: B + 1, max: Number.MAX_SAFE_INTEGER, guidance: 'Enterprise-level value or major loss avoidance.' }
];

const DEFAULT_BAND_RANGES = [
    { band: 'P1', min: 3.75, max: 5.0, label: 'Very High Priority' },
    { band: 'P2', min: 2.5, max: 3.74, label: 'High Priority' },
    { band: 'P3', min: 1.25, max: 2.49, label: 'Medium Priority' },
    { band: 'P4', min: 0.0, max: 1.24, label: 'Low Priority' }
];

const DEFAULT_PRIORITY_WEIGHTS = { value: 0.5, effortInverse: 0.2, financial: 0.3 };

const PRIORITY_SOURCES = ['value', 'effort', 'financial'];
const PRIORITY_TRANSFORMS = ['direct', 'inverse'];
const MAX_PRIORITY_TERMS = 8;

const PRIORITY_SOURCE_LABELS = {
    value: 'Value',
    effort: 'Effort',
    financial: 'Financial impact'
};

/** Canonical PRD formula, expressed as composable terms. */
const DEFAULT_PRIORITY_FORMULA = {
    terms: [
        { key: 'value', label: 'Value', source: 'value', transform: 'direct', weight: 0.5 },
        { key: 'effortInverse', label: 'Effort (inverse)', source: 'effort', transform: 'inverse', weight: 0.2 },
        { key: 'financial', label: 'Financial impact', source: 'financial', transform: 'direct', weight: 0.3 }
    ]
};

function termKey(source, transform) {
    if (source === 'effort' && transform === 'inverse') return 'effortInverse';
    return transform === 'inverse' ? `${source}Inverse` : source;
}

function termLabel(source, transform) {
    const base = PRIORITY_SOURCE_LABELS[source] || source;
    return transform === 'inverse' ? `${base} (inverse)` : base;
}

/** Builds the canonical three-term formula from the flattened legacy weights. */
function priorityFormulaFromWeights(raw) {
    const weights = raw && typeof raw === 'object' ? raw : {};
    const pick = (value, fallback) => {
        const num = Number(value);
        if (!Number.isFinite(num) || num < 0 || num > 1) return fallback;
        return num;
    };
    return {
        terms: [
            { key: 'value', label: termLabel('value', 'direct'), source: 'value', transform: 'direct', weight: pick(weights.value, DEFAULT_PRIORITY_WEIGHTS.value) },
            { key: 'effortInverse', label: termLabel('effort', 'inverse'), source: 'effort', transform: 'inverse', weight: pick(weights.effortInverse, DEFAULT_PRIORITY_WEIGHTS.effortInverse) },
            { key: 'financial', label: termLabel('financial', 'direct'), source: 'financial', transform: 'direct', weight: pick(weights.financial, DEFAULT_PRIORITY_WEIGHTS.financial) }
        ]
    };
}

/** Returns null when the payload holds no usable term, so callers can fall back. */
function sanitizePriorityFormula(raw) {
    const terms = Array.isArray(raw?.terms) ? raw.terms : null;
    if (!terms) return null;

    const out = [];
    const seen = new Set();
    for (const term of terms.slice(0, MAX_PRIORITY_TERMS)) {
        const source = PRIORITY_SOURCES.includes(term?.source) ? term.source : null;
        const weight = Number(term?.weight);
        if (!source || !Number.isFinite(weight) || weight < 0 || weight > 1) continue;

        const transform = PRIORITY_TRANSFORMS.includes(term?.transform) ? term.transform : 'direct';
        const key = termKey(source, transform);
        if (seen.has(key)) continue;
        seen.add(key);

        out.push({
            key,
            label: sanitizePlainText(term?.label, 80) || termLabel(source, transform),
            source,
            transform,
            weight
        });
    }
    return out.length ? { terms: out } : null;
}

/**
 * Flattens a formula back onto `priorityWeights` so consumers that only read the
 * legacy shape (and the scoring engine's fallback path) stay consistent.
 */
function priorityWeightsFromFormula(formula) {
    const totals = { value: 0, effortInverse: 0, financial: 0 };
    for (const term of formula?.terms || []) {
        const key = termKey(term.source, term.transform);
        if (key in totals) totals[key] += Number(term.weight) || 0;
    }
    return {
        value: Math.min(1, totals.value),
        effortInverse: Math.min(1, totals.effortInverse),
        financial: Math.min(1, totals.financial)
    };
}

/**
 * Keeps the fixed value and effort dimensions, and stores the 0–5 guide text
 * the task tooltips show. Each line is capped so a tooltip cannot grow without limit.
 */
function sanitizeDimensions(raw, defaults) {
    const incoming = Array.isArray(raw) ? raw : [];
    const byKey = new Map(
        incoming
            .filter((dimension) => dimension && typeof dimension.key === 'string')
            .map((dimension) => [dimension.key, dimension])
    );

    return defaults.map((base) => {
        const src = byKey.get(base.key) || {};
        const weight = Number(src.weight);
        const provided = Array.isArray(src.anchors) ? src.anchors : null;
        const anchors = [];
        for (let score = 0; score < ANCHOR_COUNT; score += 1) {
            const rawText = provided ? provided[score] : base.anchors[score];
            anchors.push(sanitizePlainText(rawText == null ? base.anchors[score] : rawText, ANCHOR_MAX));
        }
        return {
            key: base.key,
            label: sanitizePlainText(src.label, 200) || base.label,
            weight: Number.isFinite(weight) && weight >= 0 && weight <= 1 ? weight : base.weight,
            anchors
        };
    });
}

function buildDefaultRubricPayload() {
    return {
        name: 'Mosaic v2 scoring rubric',
        valueDimensions: DEFAULT_VALUE_DIMENSIONS,
        effortDimensions: DEFAULT_EFFORT_DIMENSIONS,
        financialBands: DEFAULT_FINANCIAL_BANDS,
        priorityWeights: DEFAULT_PRIORITY_WEIGHTS,
        priorityFormula: DEFAULT_PRIORITY_FORMULA,
        bandRanges: DEFAULT_BAND_RANGES
    };
}

async function getActiveRubric(organizationId) {
    return RubricVersion.findOne({ organization: organizationId, status: 'active' }).lean();
}

async function getRubricByVersion(organizationId, version) {
    return RubricVersion.findOne({ organization: organizationId, version: Number(version) }).lean();
}

async function ensureDefaultRubric(organizationId, createdBy = null) {
    const existing = await getActiveRubric(organizationId);
    if (existing) return existing;

    const payload = buildDefaultRubricPayload();
    const created = await RubricVersion.create({
        organization: organizationId,
        version: 1,
        status: 'active',
        ...payload,
        createdBy,
        activatedAt: new Date()
    });
    return created.toObject();
}

/**
 * Human-readable stamp stored on Case.rubricVersion, e.g. rubric-v3.
 */
function rubricStamp(rubric) {
    return `rubric-v${rubric.version}`;
}

/**
 * Records the rubric a case is scored under, once. A case that already carries a
 * version keeps it: a later BPO redo or send-back must not move it to a newer
 * rubric. Only the explicit queue reprioritisation changes it, and it is audited.
 * @returns {boolean} true when the case was stamped now
 */
function applyRubricStamp(caseDoc, rubric) {
    if (!caseDoc || !rubric || caseDoc.rubricDefinitionVersion) return false;
    caseDoc.rubricDefinition = rubric._id;
    caseDoc.rubricDefinitionVersion = rubric.version;
    caseDoc.rubricVersion = rubricStamp(rubric);
    return true;
}

/**
 * Which rubric version a case was scored under, for display.
 * `rubricVersion` defaults to "rubric-v1" on every new case, so it only counts
 * once the case has scores; before that the case has no scoring version yet.
 * @returns {{ version: number|null, activeVersion: number|null, isCurrent: boolean|null }}
 */
function describeCaseRubric(caseDoc, activeRubric = null) {
    const activeVersion = Number(activeRubric?.version) || null;
    let version = Number(caseDoc?.rubricDefinitionVersion) || null;
    if (!version) {
        const scored = caseDoc?.financialScore != null || caseDoc?.priorityScore != null;
        const match = scored ? /^rubric-v(\d+)$/.exec(String(caseDoc?.rubricVersion || '')) : null;
        version = match ? Number(match[1]) : null;
    }
    return {
        version,
        activeVersion,
        isCurrent: version && activeVersion ? version === activeVersion : null
    };
}

async function listRubrics(organizationId) {
    return RubricVersion.find({ organization: organizationId })
        .sort({ version: -1 })
        .select('version status name activatedAt createdAt')
        .lean();
}

function badRequest(message) {
    const err = new Error(message);
    err.status = 400;
    return err;
}

/**
 * A band whose minimum is above its maximum can never match a score, so it is
 * rejected rather than published. `describe` names the band in the error.
 */
function assertBandBounds(bands, describe, { allowNegative = false } = {}) {
    if (!Array.isArray(bands)) return;
    for (const band of bands) {
        const name = describe(band);
        const min = Number(band?.min);
        const max = Number(band?.max);
        if (!Number.isFinite(min) || !Number.isFinite(max)) {
            throw badRequest(`${name}: minimum and maximum must both be numbers.`);
        }
        if (!allowNegative && (min < 0 || max < 0)) {
            throw badRequest(`${name}: minimum and maximum cannot be negative.`);
        }
        if (min > max) {
            throw badRequest(`${name}: minimum (${min}) cannot be greater than maximum (${max}).`);
        }
    }
}

/**
 * Two bands overlap when some value falls inside both. Scoring takes the first band that
 * matches, so an overlap makes the band a case gets depend on list order. Ranges are inclusive,
 * so bands that only touch (one ends where the next starts) overlap too.
 * Gaps between bands are allowed. Run after `assertBandBounds`, which has checked the numbers.
 */
function assertNoBandOverlap(bands, describe) {
    if (!Array.isArray(bands)) return;
    const sorted = bands
        .map((band) => ({ name: describe(band), min: Number(band?.min), max: Number(band?.max) }))
        .sort((a, b) => a.min - b.min || a.max - b.max);
    for (let i = 1; i < sorted.length; i += 1) {
        const prev = sorted[i - 1];
        const next = sorted[i];
        if (next.min <= prev.max) {
            throw badRequest(
                `${next.name} (${next.min} to ${next.max}) overlaps ${prev.name} (${prev.min} to ${prev.max}). `
                + 'Change the ranges so no value falls in two bands.'
            );
        }
    }
}

const PRIORITY_SCORE_TOP = 5;
const NGN_NO_UPPER_LIMIT = Number.MAX_SAFE_INTEGER;

/**
 * Bands must cover the whole scale: nothing left uncovered at the bottom, between bands, or at
 * the top. A value in a gap would silently get a default band or score. Priority scores have two
 * decimals, so the next band starts 0.01 above the previous one ends. Naira bands are whole
 * numbers, so the next band starts 1 above. Run after the overlap check.
 *
 * @param {Array} bands
 * @param {(band: object) => string} describe
 * @param {{ step: number, top: number, topLabel: string, whole: boolean }} spec
 */
function assertBandCoverage(bands, describe, { step, top, topLabel, whole }) {
    if (!Array.isArray(bands) || !bands.length) return;
    const unit = whole ? 1 : 100;
    const rows = bands
        .map((band) => ({ name: describe(band), min: Number(band.min), max: Number(band.max) }))
        .sort((a, b) => a.min - b.min);

    rows.forEach((row) => {
        const ok = whole
            ? Number.isInteger(row.min) && Number.isInteger(row.max)
            : Math.abs(row.min * unit - Math.round(row.min * unit)) < 1e-6
                && Math.abs(row.max * unit - Math.round(row.max * unit)) < 1e-6;
        if (!ok) {
            throw badRequest(
                `${row.name}: use ${whole ? 'whole numbers' : 'at most two decimal places'} for the range.`
            );
        }
    });

    if (rows[0].min !== 0) {
        throw badRequest(`${rows[0].name} is the lowest band, so it must start at 0 (it starts at ${rows[0].min}).`);
    }
    for (let i = 1; i < rows.length; i += 1) {
        const prev = rows[i - 1];
        const next = rows[i];
        const expected = whole ? prev.max + step : Math.round((prev.max + step) * 100) / 100;
        if (next.min !== expected) {
            throw badRequest(
                `There is a gap between ${prev.name} (ends at ${prev.max}) and ${next.name} (starts at ${next.min}). `
                + `${next.name} must start at ${expected} so no ${whole ? 'amount' : 'score'} is left without a band.`
            );
        }
    }
    const last = rows[rows.length - 1];
    if (whole ? last.max < top : last.max !== top) {
        throw badRequest(
            whole
                ? `${last.name} is the highest band, so it must have ${topLabel} (it ends at ${last.max}).`
                : `${last.name} is the highest band, so it must end at ${topLabel} (it ends at ${last.max}).`
        );
    }
}

function assertRubricBandsValid(payload) {
    const describePriority = (band) => `Priority band ${band?.band || ''}`.trim();
    const describeFinancial = (band) => `Financial band ${band?.rating || `score ${band?.score ?? ''}`}`.trim();
    assertBandBounds(payload?.bandRanges, describePriority);
    assertBandBounds(payload?.financialBands, describeFinancial);
    assertNoBandOverlap(payload?.bandRanges, describePriority);
    assertNoBandOverlap(payload?.financialBands, describeFinancial);
    assertBandCoverage(payload?.bandRanges, describePriority, {
        step: 0.01, top: PRIORITY_SCORE_TOP, topLabel: String(PRIORITY_SCORE_TOP), whole: false
    });
    assertBandCoverage(payload?.financialBands, describeFinancial, {
        step: 1, top: NGN_NO_UPPER_LIMIT, topLabel: 'no upper limit', whole: true
    });
}

/** Weights are two-decimal values, so anything within half a hundredth of 1 is a total of 1.00. */
const WEIGHT_TOTAL_TOLERANCE = 0.005;

function weightTotal(items) {
    return items.reduce((sum, item) => sum + (Number(item.weight) || 0), 0);
}

function assertWeightsInRange(rawItems, describe) {
    if (!Array.isArray(rawItems)) return;
    for (const item of rawItems) {
        if (!item || item.weight === undefined) continue;
        const weight = Number(item.weight);
        if (item.weight === null || item.weight === '' || !Number.isFinite(weight) || weight < 0 || weight > 1) {
            throw badRequest(`${describe(item)}: weight must be a number from 0 to 1.`);
        }
    }
}

function assertWeightsTotalOne(items, name) {
    const total = weightTotal(items);
    if (Math.abs(total - 1) > WEIGHT_TOTAL_TOLERANCE) {
        throw badRequest(`${name} weights total ${total.toFixed(2)}; they must total 1.00.`);
    }
}

/**
 * Scores are weighted sums, not averages: weights that total 1.05 push a
 * 5-out-of-5 case to 5.25, off the 0 to 5 scale every band is defined on. So the
 * value weights, the effort weights and the priority formula weights must each
 * total 1.00, and a weight that is out of range is rejected instead of being
 * quietly swapped for the default.
 */
function assertRubricWeightsValid(payload) {
    const base = buildDefaultRubricPayload();
    const groups = [
        { key: 'valueDimensions', name: 'Value dimension', defaults: base.valueDimensions },
        { key: 'effortDimensions', name: 'Effort dimension', defaults: base.effortDimensions }
    ];
    for (const { key, name, defaults } of groups) {
        assertWeightsInRange(payload?.[key], (dim) => `${name} "${dim?.label || dim?.key || ''}"`.trim());
        assertWeightsTotalOne(sanitizeDimensions(payload?.[key], defaults), name);
    }

    const rawTerms = payload?.priorityFormula?.terms;
    if (Array.isArray(rawTerms)) {
        if (!rawTerms.length) throw badRequest('The priority formula needs at least one term.');
        assertWeightsInRange(rawTerms, (term) => `Priority term "${term?.label || term?.source || ''}"`.trim());
    }
    const formula = sanitizePriorityFormula(payload?.priorityFormula)
        || priorityFormulaFromWeights(payload?.priorityWeights || base.priorityWeights);
    assertWeightsTotalOne(formula.terms, 'Priority formula');
}

async function publishRubric(organizationId, payload, userId) {
    // Validate before anything is written so a bad band or weight cannot archive the active rubric.
    assertRubricBandsValid(payload);
    assertRubricWeightsValid(payload);

    const prev = await RubricVersion.findOne({ organization: organizationId, status: 'active' });
    const base = buildDefaultRubricPayload();

    const valueDimensions = sanitizeDimensions(payload?.valueDimensions, base.valueDimensions);
    const effortDimensions = sanitizeDimensions(payload?.effortDimensions, base.effortDimensions);

    // A caller may send either the composed formula or just the legacy weights;
    // whichever arrives is treated as the source of truth and the other derived.
    const priorityFormula = sanitizePriorityFormula(payload?.priorityFormula)
        || priorityFormulaFromWeights(payload?.priorityWeights || base.priorityWeights);
    const priorityWeights = priorityWeightsFromFormula(priorityFormula);

    const nextVersion = prev ? prev.version + 1 : 1;
    if (prev) {
        prev.status = 'archived';
        await prev.save();
    }

    return RubricVersion.create({
        organization: organizationId,
        version: nextVersion,
        status: 'active',
        name: sanitizePlainText(payload?.name, 120) || base.name,
        valueDimensions,
        effortDimensions,
        financialBands: Array.isArray(payload?.financialBands) && payload.financialBands.length
            ? payload.financialBands
            : base.financialBands,
        priorityWeights,
        priorityFormula,
        bandRanges: Array.isArray(payload?.bandRanges) && payload.bandRanges.length
            ? payload.bandRanges
            : base.bandRanges,
        createdBy: userId || null,
        changeNote: sanitizePlainText(payload?.changeNote, 1000),
        activatedAt: new Date()
    });
}

module.exports = {
    DEFAULT_VALUE_DIMENSIONS,
    DEFAULT_EFFORT_DIMENSIONS,
    DEFAULT_FINANCIAL_BANDS,
    DEFAULT_BAND_RANGES,
    DEFAULT_PRIORITY_WEIGHTS,
    DEFAULT_PRIORITY_FORMULA,
    ANCHOR_MAX,
    sanitizeDimensions,
    assertRubricWeightsValid,
    PRIORITY_SOURCES,
    PRIORITY_TRANSFORMS,
    sanitizePriorityFormula,
    priorityFormulaFromWeights,
    priorityWeightsFromFormula,
    buildDefaultRubricPayload,
    getActiveRubric,
    getRubricByVersion,
    ensureDefaultRubric,
    rubricStamp,
    applyRubricStamp,
    describeCaseRubric,
    listRubrics,
    assertRubricBandsValid,
    publishRubric
};
