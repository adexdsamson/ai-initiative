/**
 * Sanitize v2 case intake before persistence.
 * System fields: fixed allowlist.
 * Descriptive fields: only keys defined on the FormDefinition (stable fieldIds).
 * See backend/docs/MOSAIC_V2_BACKEND_SECURITY.md.
 */

const { sanitizePlainText } = require('./sanitizeInitiativeForm');
const { matchCondition } = require('../services/deterministicRuleEngine');
const { HARD_MAX_LENGTH } = require('../services/formDefinitionService');

const YES_NO = new Set(['Yes', 'No', '']);

const SYSTEM_STRING_MAX = {
    title: 200,
    groupDivision: 120,
    groupDivisionOther: 120,
    projectType: 120,
    platform: 120,
    platformOther: 120,
    digitalProduct: 120,
    swrReference: 80,
    financialBasis: 4000
};

const ATTACHMENT_CATEGORIES_MAX = 120;
const ATTACHMENT_NAME_MAX = 255;
const MAX_ATTACHMENTS = 20;

function cleanString(value, max) {
    const text = sanitizePlainText(value);
    const limit = Math.min(HARD_MAX_LENGTH, max || 5000);
    return text.length > limit ? text.slice(0, limit) : text;
}

function sanitizeGate1(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    for (const key of ['r1a', 'r1b', 'r2']) {
        const v = typeof src[key] === 'string' ? src[key].trim() : '';
        out[key] = YES_NO.has(v) ? v : '';
    }
    const dateRaw = typeof src.r1aImplementationDate === 'string' ? src.r1aImplementationDate.trim() : '';
    out.r1aImplementationDate = out.r1a === 'Yes' && /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : '';
    return out;
}

/**
 * @param {unknown} raw
 * @param {Array} fieldDefs — FormDefinition.fields
 */
function sanitizeFormData(raw, fieldDefs = []) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const byId = new Map((fieldDefs || []).map((f) => [f.fieldId, f]));
    const out = {};

    for (const [key, value] of Object.entries(raw)) {
        const def = byId.get(key);
        if (!def) continue;

        if (def.type === 'boolean') {
            out[key] = value === true || value === 'true' || value === 1 || value === '1';
            continue;
        }

        if (def.type === 'number') {
            const n = Number(value);
            out[key] = Number.isFinite(n)
                ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(-Number.MAX_SAFE_INTEGER, n))
                : null;
            continue;
        }

        if (def.type === 'multiselect') {
            const allowed = new Set(def.options || []);
            const arr = Array.isArray(value) ? value : [];
            out[key] = arr
                .slice(0, 50)
                .map((v) => cleanString(v, 200))
                .filter((v) => allowed.size === 0 || allowed.has(v));
            continue;
        }

        if (def.type === 'select') {
            const cleaned = cleanString(value, def.maxLength || 200);
            const allowed = def.options || [];
            out[key] = allowed.length === 0 || allowed.includes(cleaned) ? cleaned : '';
            continue;
        }

        out[key] = cleanString(value, def.maxLength || 4000);
    }

    return out;
}

function sanitizeAttachments(raw, categoryLabels = null) {
    if (!Array.isArray(raw)) return [];
    const labelSet = categoryLabels ? new Set(categoryLabels) : null;

    return raw.slice(0, MAX_ATTACHMENTS).map((item) => {
        const src = item && typeof item === 'object' ? item : {};
        const category = cleanString(src.category, ATTACHMENT_CATEGORIES_MAX) || 'Supporting document';
        if (labelSet && labelSet.size > 0 && !labelSet.has(category) && category !== 'Financial basis') {
            return null;
        }
        let storageKey;
        if (typeof src.storageKey === 'string') {
            const key = cleanString(src.storageKey, 512);
            // Server-owned local keys only (S3 keys can be allowlisted later).
            if (/^cases\/[a-f0-9]{24}\/[0-9a-f-]{36}\.[a-z0-9]+$/i.test(key)) {
                storageKey = key;
            }
        }
        return {
            name: cleanString(src.name, ATTACHMENT_NAME_MAX) || 'attachment',
            category,
            categoryId: typeof src.categoryId === 'string'
                ? cleanString(src.categoryId, 64)
                : undefined,
            version: Math.max(1, Math.min(999, Number(src.version) || 1)),
            storageKey,
            mimeType: typeof src.mimeType === 'string'
                ? cleanString(src.mimeType, 120)
                : undefined,
            sizeBytes: Number.isFinite(Number(src.sizeBytes)) && Number(src.sizeBytes) >= 0
                ? Math.min(Number(src.sizeBytes), 50 * 1024 * 1024)
                : undefined,
            uploadedAt: src.uploadedAt ? new Date(src.uploadedAt) : new Date()
        };
    }).filter((a) => a && a.name);
}

/**
 * @param {unknown} body
 * @param {object|null} formDefinition
 */
function sanitizeCaseIntake(body, formDefinition = null) {
    const src = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
    const out = {};
    const fields = formDefinition?.fields || [];

    for (const [key, max] of Object.entries(SYSTEM_STRING_MAX)) {
        if (key in src) out[key] = cleanString(src[key], max);
    }

    if ('estimatedAnnualValueNgn' in src) {
        const n = Number(src.estimatedAnnualValueNgn);
        out.estimatedAnnualValueNgn = Number.isFinite(n) && n >= 0
            ? Math.min(n, Number.MAX_SAFE_INTEGER)
            : 0;
    }

    if ('gate1' in src) out.gate1 = sanitizeGate1(src.gate1);

    const categoryLabels = (formDefinition?.documentCategories || []).map((c) => c.label);
    if ('attachments' in src) {
        out.attachments = sanitizeAttachments(
            src.attachments,
            categoryLabels.length ? categoryLabels : null
        );
    }

    const formSrc = { ...(src.formData && typeof src.formData === 'object' ? src.formData : {}) };
    // Allow posting dynamic field answers at the top level by fieldId.
    for (const def of fields) {
        if (def.fieldId in src && !(def.fieldId in formSrc)) {
            formSrc[def.fieldId] = src[def.fieldId];
        }
    }

    if (Object.keys(formSrc).length || fields.length) {
        out.formData = sanitizeFormData(formSrc, fields);
    }

    return out;
}

/**
 * Validate required system fields, form-definition fields, and evidence from rules / categories.
 *
 * @param {object} caseFields
 * @param {object|null} formDefinition
 * @param {{ requiredEvidence?: Array<{ category: string, min: number }> }} [ruleResult]
 * @param {object|null} [referenceData]
 */
function todayCalendarDate() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${now.getFullYear()}-${month}-${day}`;
}

function isPastCalendarDate(value) {
    const text = String(value || '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(text) && text < todayCalendarDate();
}

/**
 * Field-level problems with a case that is about to be submitted.
 *
 * Each issue names the field it belongs to, so the form can highlight it and the
 * message can say what is wrong with it, without the form having to know every
 * field in advance. Keys are namespaced by where the field lives:
 *   title, groupDivision, ...      core intake fields
 *   formData.<fieldId>             a field from the form definition
 *   gate1.<claim>                  a Gate 1 answer or its timeline
 *   evidence.<categoryId>          a required document category
 * Labels for form-definition fields and evidence categories come from the
 * definition itself, so renaming or adding fields needs no change here.
 *
 * @returns {{ field: string, message: string, legacy: string }[]} `legacy` is the
 *   older string form of the same problem, kept for existing callers.
 */
function collectSubmitIssues(caseFields, formDefinition = null, ruleResult = null, referenceData = null) {
    const issues = [];
    const add = (field, message, legacy = field) => issues.push({ field, message, legacy });

    if (!caseFields.title?.trim()) add('title', 'Enter a title.');
    if (!caseFields.groupDivision?.trim()) add('groupDivision', 'Select a group / division.');
    if (!caseFields.projectType?.trim()) add('projectType', 'Select a project type.');
    if (!caseFields.platform?.trim()) add('platform', 'Select a platform.');
    if (!caseFields.financialBasis?.trim()) add('financialBasis', 'Enter the business justification.');

    const { isOtherChoice } = require('../services/referenceDataService');
    if (isOtherChoice(caseFields.groupDivision) && !caseFields.groupDivisionOther?.trim()) {
        add('groupDivisionOther', 'Specify the group / division.');
    }
    if (isOtherChoice(caseFields.platform) && !caseFields.platformOther?.trim()) {
        add('platformOther', 'Specify the platform.');
    }
    if (caseFields.gate1?.r1a === 'Yes' && !String(caseFields.gate1?.r1aImplementationDate || '').trim()) {
        add('gate1.r1aImplementationDate', 'Enter an implementation timeline for Gate 1 R1(a).');
    } else if (caseFields.gate1?.r1a === 'Yes' && isPastCalendarDate(caseFields.gate1.r1aImplementationDate)) {
        add(
            'gate1.r1aImplementationDate',
            'Implementation timeline must be today or a future date.',
            'gate1.r1aImplementationDatePast'
        );
    }

    if (referenceData) {
        const { assertAllowedValue, assertItemNotBlocked } = require('../services/referenceDataService');
        const checks = [
            ['groupDivisions', 'groupDivision', 'group / division', caseFields.groupDivision],
            ['projectTypes', 'projectType', 'project type', caseFields.projectType],
            ['platforms', 'platform', 'platform', caseFields.platform]
        ];
        for (const [listKey, field, noun, value] of checks) {
            const err = assertAllowedValue(referenceData, listKey, value, { required: true });
            if (err) {
                add(field, value ? `Choose a valid ${noun}.` : `Select a ${noun}.`, err);
            }
        }
        const blockedChecks = [
            ['groupDivisions', 'groupDivision', caseFields.groupDivision, caseFields.groupDivisionOther],
            ['projectTypes', 'projectType', caseFields.projectType, null],
            ['platforms', 'platform', caseFields.platform, caseFields.platformOther]
        ];
        for (const [listKey, field, value, otherValue] of blockedChecks) {
            const blocked = assertItemNotBlocked(referenceData, listKey, value, otherValue);
            if (blocked) add(field, blocked, blocked);
        }
    }

    const form = caseFields.formData || {};
    for (const def of formDefinition?.fields || []) {
        if (!def.required) continue;
        const key = `formData.${def.fieldId}`;
        const label = def.label || def.fieldId;
        const value = form[def.fieldId];
        if (def.type === 'boolean') {
            if (value !== true && value !== false) add(key, `${label} is required.`, def.fieldId);
            continue;
        }
        if (def.type === 'number') {
            if (value === null || value === undefined || Number.isNaN(Number(value))) {
                add(key, `${label} is required.`, def.fieldId);
            }
            continue;
        }
        if (def.type === 'multiselect') {
            if (!Array.isArray(value) || value.length === 0) add(key, `${label} is required.`, def.fieldId);
            continue;
        }
        const text = value == null ? '' : String(value).trim();
        if (!text) {
            add(key, `${label} is required.`, def.fieldId);
            continue;
        }
        if (def.minLength && text.length < def.minLength) {
            add(
                key,
                `${label} needs at least ${def.minLength} characters.`,
                `${def.fieldId} (min ${def.minLength} characters)`
            );
        }
    }

    const attachments = Array.isArray(caseFields.attachments) ? caseFields.attachments : [];
    const categories = formDefinition?.documentCategories || [];

    for (const cat of categories) {
        const needed = cat.required
            || (cat.requiredWhen?.operator && matchCondition(caseFields, cat.requiredWhen));
        if (!needed) continue;
        const count = attachments.filter((a) => a.category === cat.label
            || a.categoryId === cat.categoryId).length;
        if (count < 1) {
            add(
                `evidence.${cat.categoryId}`,
                `Upload the required evidence: ${cat.label || cat.categoryId}.`,
                `evidence:${cat.categoryId}`
            );
        }
    }

    for (const req of ruleResult?.requiredEvidence || []) {
        const count = attachments.filter((a) => a.category === req.category).length;
        if (count < (req.min || 1)) {
            const match = categories.find((c) => c.label === req.category);
            add(
                `evidence.${match?.categoryId || req.category}`,
                `Upload the required evidence: ${req.category}.`,
                `evidence:${req.category}`
            );
        }
    }

    // One entry per field: the first problem found for it is the one shown.
    const seen = new Set();
    return issues.filter((issue) => {
        if (seen.has(issue.field)) return false;
        seen.add(issue.field);
        return true;
    });
}

/** Older string form of the submit problems, kept for existing callers and tests. */
function validateCaseForSubmit(caseFields, formDefinition = null, ruleResult = null, referenceData = null) {
    const legacy = collectSubmitIssues(caseFields, formDefinition, ruleResult, referenceData)
        .map((issue) => issue.legacy);
    return [...new Set(legacy)];
}

module.exports = {
    sanitizeCaseIntake,
    validateCaseForSubmit,
    collectSubmitIssues,
    sanitizeFormData,
    sanitizeAttachments,
    sanitizeGate1,
    YES_NO,
    SYSTEM_STRING_MAX
};
