/**
 * Sanitize Gate 2 score payloads (effort / value dimension overrides).
 */

const { clampScore } = require('../services/scoringEngine');
const { sanitizePlainText } = require('./sanitizeInitiativeForm');

const VALUE_KEYS = [
    'customerImpact',
    'strategicAlignment',
    'riskCompliance',
    'processEfficiency',
    'reachBreadth'
];

const EFFORT_KEYS = ['estimatedEffort', 'deliveryComplexity'];

function sanitizeDimensionMap(raw, allowedKeys) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out = {};
    for (const key of allowedKeys) {
        if (!(key in raw)) continue;
        const score = clampScore(raw[key]);
        if (score === null) return null;
        out[key] = score;
    }
    return out;
}

const SCORE_LABELS = {
    customerImpact: 'Customer impact',
    strategicAlignment: 'Strategic alignment',
    riskCompliance: 'Risk and compliance',
    processEfficiency: 'Process efficiency',
    reachBreadth: 'Reach and breadth',
    estimatedEffort: 'Estimated effort',
    deliveryComplexity: 'Delivery complexity'
};

function scoreLabel(key) {
    return SCORE_LABELS[key] || key;
}

/** The dimensions in `keys` that have no valid 0-5 score in `raw`. */
function unscoredKeys(raw, keys) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    return keys.filter((key) => clampScore(source[key]) === null);
}

/**
 * 400 body that names every dimension left unscored. `issues` carries one entry per dimension
 * (`field` is `<group>.<key>`, e.g. valueScores.customerImpact) so a form can mark each one.
 */
function unscoredResponse(group, keys) {
    const missing = keys.map(scoreLabel).join(', ');
    return {
        error: `Score every dimension from 0 to 5 before submitting. Not scored: ${missing}.`,
        issues: keys.map((key) => ({
            field: `${group}.${key}`,
            message: `${scoreLabel(key)} needs a score from 0 to 5.`
        }))
    };
}

function sanitizeEffortScores(raw) {
    const out = sanitizeDimensionMap(raw, EFFORT_KEYS);
    if (!out) return null;
    for (const key of EFFORT_KEYS) {
        if (out[key] === undefined) return null;
    }
    return out;
}

function sanitizeValueScoreOverrides(raw) {
    return sanitizeDimensionMap(raw, VALUE_KEYS);
}

function sanitizeValueScores(raw) {
    const out = sanitizeDimensionMap(raw, VALUE_KEYS);
    if (!out) return null;
    for (const key of VALUE_KEYS) {
        if (out[key] === undefined) return null;
    }
    return out;
}

function sanitizeAssessmentNarrative(reason) {
    return sanitizePlainText(reason, 4000);
}

/**
 * An annual value in naira: a number or plain digits, 0 or more. Anything else is null,
 * so the caller can refuse it. Negatives, blanks and loose strings such as '0x10', '1e3',
 * ' ' or true are not read as amounts.
 */
function sanitizeNgn(value) {
    let n;
    if (typeof value === 'number') {
        n = value;
    } else if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())) {
        n = Number(value.trim());
    } else {
        return null;
    }
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.min(n, Number.MAX_SAFE_INTEGER);
}

module.exports = {
    VALUE_KEYS,
    EFFORT_KEYS,
    unscoredKeys,
    unscoredResponse,
    sanitizeEffortScores,
    sanitizeValueScoreOverrides,
    sanitizeValueScores,
    sanitizeAssessmentNarrative,
    sanitizeNgn
};
