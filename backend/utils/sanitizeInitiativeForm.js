/**
 * Sanitize initiative form payloads before persistence.
 * Strips HTML/script content and constrains fields to an allowlist + max lengths
 * so stored user input cannot carry injectable markup.
 */

const ALLOWED_FORM_KEYS = new Set([
    'initiativeName',
    'submitterName',
    'submitterTitle',
    'submitterEmail',
    'submitterPhone',
    'groupHeadName',
    'confirmGroupHeadApproval',
    'groupHeadApproval',
    'heartSectorClassification',
    'problemDescription',
    'whoAffected',
    'currentHandling',
    'aiDirection',
    'aiIdea',
    'improvements',
    'timeSaved',
    'moneySaved',
    'customerBenefit',
    'errorReduction',
    'betterDecisions',
    'successMeasure',
    'dataNeeded',
    'dataStorage',
    'involvesPersonalInfo',
    'urgency',
    'budgetAvailable',
    'budgetAmount',
    'teamTimeCommitment',
    'teamHoursPerWeek',
    'previousAttempts',
    'regulations',
    'additionalContext',
    'confirmAccuracy',
    'confirmContactAcknowledgment'
]);

const ENUM_VALUES = {
    heartSectorClassification: new Set(['', 'direct_heart_impact', 'indirect_heart_impact', 'heart_adjacent', 'non_heart']),
    whoAffected: new Set(['', 'customers', 'staff', 'operations', 'all']),
    aiDirection: new Set(['', 'automate', 'decisions', 'customer_experience', 'detect_patterns', 'not_sure']),
    dataStorage: new Set(['', 'excel', 'banking_system', 'paper_files', 'external', 'not_sure']),
    involvesPersonalInfo: new Set(['', 'yes', 'no', 'not_sure']),
    urgency: new Set(['', 'urgent_3months', 'important_6months', 'can_wait_1year', 'nice_to_have']),
    budgetAvailable: new Set(['', 'yes', 'no', 'not_sure']),
    teamTimeCommitment: new Set(['', 'yes', 'limited', 'no'])
};

const DEFAULT_MAX_STRING = 5000;
const FIELD_MAX_LENGTH = {
    initiativeName: 200,
    submitterName: 200,
    submitterTitle: 200,
    submitterEmail: 320,
    submitterPhone: 40,
    groupHeadName: 200,
    problemDescription: 8000,
    currentHandling: 4000,
    aiIdea: 4000,
    timeSaved: 500,
    moneySaved: 500,
    customerBenefit: 2000,
    errorReduction: 2000,
    betterDecisions: 2000,
    successMeasure: 2000,
    dataNeeded: 4000,
    budgetAmount: 100,
    teamHoursPerWeek: 50,
    previousAttempts: 4000,
    regulations: 4000,
    additionalContext: 4000
};

const BOOLEAN_KEYS = new Set([
    'confirmGroupHeadApproval',
    'groupHeadApproval',
    'confirmAccuracy',
    'confirmContactAcknowledgment'
]);

const stripHtmlAndControlChars = (value) => {
    let text = String(value ?? '');
    // Remove null bytes and other C0 controls except tab/newline/carriage return.
    // eslint-disable-next-line no-control-regex
    text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
    // Drop script/style blocks entirely (including their text content).
    text = text.replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    // Strip remaining HTML/XML tags.
    text = text.replace(/<\/?[^>]+>/g, '');
    // Neutralize leftover event-handler / javascript: patterns after tag strip.
    text = text
        .replace(/javascript\s*:/gi, '')
        .replace(/\bon[a-z]+\s*=/gi, '');
    return text.trim();
};

const sanitizeStringField = (key, value) => {
    const cleaned = stripHtmlAndControlChars(value);
    const max = FIELD_MAX_LENGTH[key] || DEFAULT_MAX_STRING;
    return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
};

const sanitizeImprovements = (value) => {
    if (!Array.isArray(value)) return [];
    return value
        .slice(0, 20)
        .map((item) => sanitizeStringField('improvements', item))
        .filter(Boolean);
};

/**
 * @param {unknown} formData
 * @returns {object|null}
 */
const sanitizeInitiativeFormData = (formData) => {
    if (formData == null) return null;
    if (typeof formData !== 'object' || Array.isArray(formData)) {
        const error = new Error('formData must be an object.');
        error.status = 400;
        throw error;
    }

    const out = {};
    for (const [key, value] of Object.entries(formData)) {
        if (!ALLOWED_FORM_KEYS.has(key)) continue;

        if (BOOLEAN_KEYS.has(key)) {
            out[key] = value === true || value === 'true' || value === 1 || value === '1';
            continue;
        }

        if (key === 'improvements') {
            out[key] = sanitizeImprovements(value);
            continue;
        }

        if (ENUM_VALUES[key]) {
            const normalized = sanitizeStringField(key, value);
            out[key] = ENUM_VALUES[key].has(normalized) ? normalized : '';
            continue;
        }

        out[key] = sanitizeStringField(key, value);
    }

    return out;
};

const sanitizePlainText = (value, maxLength = DEFAULT_MAX_STRING) => {
    const cleaned = stripHtmlAndControlChars(value);
    return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
};

module.exports = {
    sanitizeInitiativeFormData,
    sanitizePlainText,
    stripHtmlAndControlChars,
    ALLOWED_FORM_KEYS,
    FIELD_MAX_LENGTH
};
