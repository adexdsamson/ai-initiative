const crypto = require('crypto');
const FormDefinition = require('../models/FormDefinition');
const { CONDITION_OPERATORS, FIELD_TYPES } = require('../models/FormDefinition');
const { isSafePath } = require('./deterministicRuleEngine');
const { sanitizePlainText } = require('../utils/sanitizeInitiativeForm');

const LIST_OPERATORS = new Set(['in', 'nin']);
const NUMERIC_OPERATORS = new Set(['gt', 'gte', 'lt', 'lte']);

/**
 * Original seeded details fields. New orgs start with no details fields.
 * These ids are stripped from existing forms so the Details step stays hidden
 * until an admin publishes custom fields.
 */
const SEEDED_INTAKE_FIELD_IDS = [
    'problemStatement',
    'whoAffected',
    'currentHandling',
    'expectedOutcome',
    'successMeasure'
];

const SEEDED_INTAKE_FIELDS = [
    {
        fieldId: 'problemStatement',
        label: 'Business justification',
        type: 'textarea',
        required: true,
        minLength: 40,
        maxLength: 8000,
        section: 'Problem & justification',
        order: 10,
        helpText: 'Describe the problem and its business consequence.'
    },
    {
        fieldId: 'whoAffected',
        label: 'Who is affected?',
        type: 'text',
        required: true,
        maxLength: 2000,
        section: 'Problem & justification',
        order: 20
    },
    {
        fieldId: 'currentHandling',
        label: 'How is it handled today?',
        type: 'textarea',
        required: false,
        maxLength: 4000,
        section: 'Problem & justification',
        order: 30
    },
    {
        fieldId: 'expectedOutcome',
        label: 'Expected outcome',
        type: 'textarea',
        required: true,
        maxLength: 4000,
        section: 'Problem & justification',
        order: 40
    },
    {
        fieldId: 'successMeasure',
        label: 'How will success be measured?',
        type: 'textarea',
        required: true,
        maxLength: 2000,
        section: 'Problem & justification',
        order: 50
    }
];

const DEFAULT_FIELDS = [];

const DEFAULT_DOCUMENT_CATEGORIES = [
    {
        categoryId: 'approvedSwr',
        label: 'Approved SWR',
        required: false,
        order: 10
    },
    {
        categoryId: 'businessCase',
        label: 'Business case',
        required: false,
        order: 20
    },
    {
        categoryId: 'regulatoryEvidence',
        label: 'Regulatory directive or audit finding',
        required: false,
        requiredWhen: { field: 'gate1.r1a', operator: 'eq', value: 'Yes' },
        order: 30
    },
    {
        categoryId: 'riskEvidence',
        label: 'Risk incident or operational-risk finding',
        required: false,
        requiredWhen: { field: 'gate1.r1b', operator: 'eq', value: 'Yes' },
        order: 40
    },
    {
        categoryId: 'strategyEvidence',
        label: 'ExCo approval or strategy paper',
        required: false,
        requiredWhen: { field: 'gate1.r2', operator: 'eq', value: 'Yes' },
        order: 50
    },
    {
        categoryId: 'technicalAssessment',
        label: 'Technical assessment',
        required: false,
        order: 60
    }
];

const FIELD_ID_RE = /^[a-z][a-zA-Z0-9_]{1,63}$/;
const HARD_MAX_LENGTH = 20000;
const MAX_FIELDS = 80;
const MAX_CATEGORIES = 40;
const MAX_OPTIONS = 50;

function newFieldId(label) {
    const base = String(label || 'field')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40) || 'field';
    const suffix = crypto.randomBytes(3).toString('hex');
    const id = `${base}_${suffix}`.replace(/^[^a-z]/, 'f');
    return FIELD_ID_RE.test(id) ? id : `fld_${suffix}`;
}

const DEFAULT_MAX_LENGTH = { text: 500, textarea: 4000 };

function badRequest(message) {
    const err = new Error(message);
    err.status = 400;
    return err;
}

/** Undefined when the admin left the value unset, otherwise the number as sent. */
function optionalNumber(value) {
    if (value === undefined || value === null || value === '') return undefined;
    return Number(value);
}

/**
 * Rejects impossible character limits instead of quietly "fixing" them. The minimum must be
 * below the maximum: equal limits are refused too.
 * `sanitizeFieldInput` clamps minLength down to maxLength, so without this check
 * a field with a minimum of 600 and a maximum of 500 publishes with a minimum of
 * 500 and the admin is never told. Only text and textarea fields expose limits.
 */
function assertFieldLengthBounds(raw) {
    if (!raw || typeof raw !== 'object') return;
    const type = FIELD_TYPES.includes(raw.type) ? raw.type : 'text';
    if (type !== 'text' && type !== 'textarea') return;

    const name = sanitizePlainText(raw.label, 200) || 'Untitled field';
    const max = optionalNumber(raw.maxLength);
    const min = optionalNumber(raw.minLength);

    if (max !== undefined && (!Number.isInteger(max) || max < 1 || max > HARD_MAX_LENGTH)) {
        throw badRequest(
            `"${name}": maximum characters must be a whole number from 1 to ${HARD_MAX_LENGTH}.`
        );
    }
    if (min !== undefined && (!Number.isInteger(min) || min < 0)) {
        throw badRequest(`"${name}": minimum characters must be a whole number, 0 or more.`);
    }

    const effectiveMax = max ?? DEFAULT_MAX_LENGTH[type];
    const effectiveMin = min ?? 0;
    if (effectiveMin > effectiveMax) {
        throw badRequest(
            `"${name}": minimum characters (${effectiveMin}) cannot be greater than maximum characters (${effectiveMax}).`
        );
    }
    if (effectiveMin === effectiveMax) {
        throw badRequest(
            `"${name}": minimum and maximum characters cannot be the same (${effectiveMax}). Make the maximum larger than the minimum.`
        );
    }
}

function sanitizeFieldInput(raw, { generateId = false } = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    let fieldId = typeof src.fieldId === 'string' ? src.fieldId.trim() : '';
    if (!FIELD_ID_RE.test(fieldId)) {
        if (!generateId) return null;
        fieldId = newFieldId(src.label);
    }

    const type = ['text', 'textarea', 'number', 'select', 'multiselect', 'boolean', 'date']
        .includes(src.type) ? src.type : 'text';

    const maxLength = Math.min(
        HARD_MAX_LENGTH,
        Math.max(1, Number(src.maxLength) || (type === 'textarea' ? 4000 : 500))
    );
    const minLength = Math.min(maxLength, Math.max(0, Number(src.minLength) || 0));

    const options = Array.isArray(src.options)
        ? src.options
            .slice(0, MAX_OPTIONS)
            .map((o) => {
                if (typeof o === 'string') return sanitizePlainText(o, 200);
                if (o && typeof o === 'object') {
                    return sanitizePlainText(o.value || o.label, 200);
                }
                return '';
            })
            .filter(Boolean)
        : [];

    return {
        fieldId,
        label: sanitizePlainText(src.label, 200) || fieldId,
        type,
        required: src.required === true,
        maxLength,
        minLength,
        options: (type === 'select' || type === 'multiselect') ? options : [],
        helpText: sanitizePlainText(src.helpText, 1000),
        section: sanitizePlainText(src.section, 80) || 'Details',
        order: Number.isFinite(Number(src.order)) ? Number(src.order) : 0
    };
}

/**
 * Normalises a `requiredWhen` condition coming from the Settings condition builder.
 * Returns undefined when the condition is incomplete so the category simply falls
 * back to its unconditional `required` flag.
 */
function sanitizeConditionInput(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const operator = CONDITION_OPERATORS.includes(src.operator) ? src.operator : '';
    if (!operator) return undefined;

    const field = sanitizePlainText(src.field, 120);
    if (!isSafePath(field)) return undefined;

    let value = src.value;
    if (LIST_OPERATORS.has(operator)) {
        const list = Array.isArray(value) ? value : String(value ?? '').split(',');
        value = list
            .slice(0, 20)
            .map((v) => (typeof v === 'string' ? sanitizePlainText(v, 200) : v))
            .filter((v) => v !== '' && v !== null && v !== undefined);
        if (!value.length) return undefined;
    } else if (NUMERIC_OPERATORS.has(operator)) {
        value = Number(value);
        if (!Number.isFinite(value)) return undefined;
    } else if (operator === 'exists') {
        value = value !== false && value !== 'false';
    } else {
        value = typeof value === 'string' ? sanitizePlainText(value, 200) : value;
        if (value === '' || value === null || value === undefined) return undefined;
    }

    return { field, operator, value };
}

function sanitizeCategoryInput(raw, { generateId = false } = {}) {
    const src = raw && typeof raw === 'object' ? raw : {};
    let categoryId = typeof src.categoryId === 'string' ? src.categoryId.trim() : '';
    if (!FIELD_ID_RE.test(categoryId)) {
        if (!generateId) return null;
        categoryId = newFieldId(src.label || 'category');
    }

    return {
        categoryId,
        label: sanitizePlainText(src.label, 200) || categoryId,
        required: src.required === true,
        requiredWhen: sanitizeConditionInput(src.requiredWhen),
        order: Number.isFinite(Number(src.order)) ? Number(src.order) : 0
    };
}

async function getActiveFormDefinition(organizationId) {
    return FormDefinition.findOne({ organization: organizationId, status: 'active' }).lean();
}

async function getFormDefinitionByVersion(organizationId, version) {
    return FormDefinition.findOne({ organization: organizationId, version: Number(version) }).lean();
}

async function relaxSeededSwrRequirement(existing) {
    if (!existing || existing.version !== 1) return existing;
    const cats = existing.documentCategories || [];
    const swr = cats.find((cat) => cat.categoryId === 'approvedSwr');
    if (!swr || swr.required !== true) return existing;

    await FormDefinition.updateOne(
        { _id: existing._id, version: 1, status: 'active' },
        { $set: { 'documentCategories.$[cat].required': false } },
        { arrayFilters: [{ 'cat.categoryId': 'approvedSwr' }] }
    );
    swr.required = false;
    return existing;
}

async function stripSeededIntakeFields(existing) {
    const fields = existing.fields || [];
    const next = fields.filter((field) => !SEEDED_INTAKE_FIELD_IDS.includes(field.fieldId));
    if (next.length === fields.length) return existing;
    await FormDefinition.updateOne(
        { _id: existing._id, status: 'active' },
        { $set: { fields: next } }
    );
    existing.fields = next;
    return existing;
}

/** What the built-in justification question is called now. */
const JUSTIFICATION_LABEL = 'Business justification';

/**
 * Labels the original seed used for that question. An unedited form still has one of these.
 * Compared case-insensitively.
 */
const OLD_JUSTIFICATION_LABELS = new Set(['what is the problem?', 'problem statement']);

/** Original label of every other seeded field, used to tell an untouched form from one an admin edited. */
const ORIGINAL_SEEDED_LABELS = {
    whoAffected: 'who is affected?',
    currentHandling: 'how is it handled today?',
    expectedOutcome: 'expected outcome',
    successMeasure: 'how will success be measured?'
};

function normalizedLabel(value) {
    return String(value || '').trim().toLowerCase();
}

/**
 * Version 1, never given a change note, and every field still one of the original seeds
 * with its original wording. An empty field list counts: the seed questions were already removed.
 */
function isUntouchedSeedForm(doc) {
    if (!doc || Number(doc.version) !== 1) return false;
    if (String(doc.changeNote || '').trim()) return false;
    const fields = Array.isArray(doc.fields) ? doc.fields : [];
    return fields.every((field) => {
        const id = field?.fieldId;
        if (id === 'problemStatement') return OLD_JUSTIFICATION_LABELS.has(normalizedLabel(field.label));
        const original = ORIGINAL_SEEDED_LABELS[id];
        return Boolean(original) && normalizedLabel(field.label) === original;
    });
}

/**
 * TEMPORARY: the justification question is "Business justification". Forms saved from the
 * original seed still say "What is the problem?" or "Problem statement". The first time an
 * unedited one is loaded, that label is rewritten, once. A form an admin has republished
 * or retitled is left as they saved it. Remove this function, its call in
 * ensureDefaultFormDefinition, and `justificationLabelAppliedAt` when every organisation
 * has loaded the form once.
 */
async function applyJustificationLabelOnce(existing) {
    if (!existing || existing.justificationLabelAppliedAt) return existing;

    const fields = (existing.fields || []).map((field) => ({ ...field }));
    let changed = false;
    if (isUntouchedSeedForm(existing)) {
        for (const field of fields) {
            if (field.fieldId === 'problemStatement' && OLD_JUSTIFICATION_LABELS.has(normalizedLabel(field.label))) {
                field.label = JUSTIFICATION_LABEL;
                changed = true;
            }
        }
    }

    const appliedAt = new Date();
    const $set = { justificationLabelAppliedAt: appliedAt };
    if (changed) $set.fields = fields;
    const result = await FormDefinition.updateOne(
        { _id: existing._id, justificationLabelAppliedAt: null },
        { $set }
    );
    // Another load won the race. Leave this copy as it was read.
    if (result && result.matchedCount === 0) return existing;

    existing.justificationLabelAppliedAt = appliedAt;
    if (changed) existing.fields = fields;
    return existing;
}

async function ensureDefaultFormDefinition(organizationId, createdBy = null) {
    const existing = await getActiveFormDefinition(organizationId);
    if (existing) {
        await applyJustificationLabelOnce(existing);
        await relaxSeededSwrRequirement(existing);
        return stripSeededIntakeFields(existing);
    }

    const created = await FormDefinition.create({
        organization: organizationId,
        version: 1,
        status: 'active',
        name: 'Case intake',
        fields: DEFAULT_FIELDS,
        documentCategories: DEFAULT_DOCUMENT_CATEGORIES,
        createdBy,
        // A new form never carried the old label; nothing for the catch to rewrite.
        justificationLabelAppliedAt: new Date(),
        activatedAt: new Date()
    });
    return created.toObject();
}

/**
 * The form definition a case must be read, validated and saved against.
 *
 * A draft or case is pinned to the version it was created under
 * (`formDefinitionVersion`), so publishing a newer form never changes the
 * fields or required evidence of work already in progress. Only a case with
 * no pin, or whose pinned version no longer exists, falls back to the active form.
 */
async function resolveFormDefinitionForCase(organizationId, caseDoc, userId = null) {
    const version = Number(caseDoc?.formDefinitionVersion);
    if (Number.isInteger(version) && version >= 1) {
        const pinned = await getFormDefinitionByVersion(organizationId, version);
        if (pinned) return pinned;
    }
    return ensureDefaultFormDefinition(organizationId, userId);
}

/**
 * Publishes a new active version from a payload.
 * Previous active version is archived. fieldIds already on the prior version
 * keep their ids; new fields get generated ids when missing.
 */
async function publishFormDefinition(organizationId, payload, userId) {
    const rawFields = Array.isArray(payload?.fields) ? payload.fields.slice(0, MAX_FIELDS) : [];

    // Validate every field before any database access, so a bad field can never
    // archive the active version or publish a half-applied one.
    for (const raw of rawFields) assertFieldLengthBounds(raw);

    const prev = await FormDefinition.findOne({ organization: organizationId, status: 'active' });
    const prevFieldsById = new Map((prev?.fields || []).map((f) => [f.fieldId, f]));

    const fields = [];
    const seen = new Set();
    for (const raw of rawFields) {
        const existingId = typeof raw?.fieldId === 'string' && FIELD_ID_RE.test(raw.fieldId.trim())
            ? raw.fieldId.trim()
            : null;
        const sanitized = sanitizeFieldInput(raw, { generateId: !existingId || !prevFieldsById.has(existingId) });
        if (!sanitized) continue;
        // Preserve id if it already existed on the prior version or is newly supplied valid.
        if (existingId) sanitized.fieldId = existingId;
        if (seen.has(sanitized.fieldId)) continue;
        seen.add(sanitized.fieldId);
        fields.push(sanitized);
    }

    const rawCats = Array.isArray(payload?.documentCategories)
        ? payload.documentCategories.slice(0, MAX_CATEGORIES)
        : [];
    const documentCategories = [];
    const seenCat = new Set();
    for (const raw of rawCats) {
        const existingId = typeof raw?.categoryId === 'string' && FIELD_ID_RE.test(raw.categoryId.trim())
            ? raw.categoryId.trim()
            : null;
        const sanitized = sanitizeCategoryInput(raw, { generateId: !existingId });
        if (!sanitized) continue;
        if (existingId) sanitized.categoryId = existingId;
        if (seenCat.has(sanitized.categoryId)) continue;
        seenCat.add(sanitized.categoryId);
        documentCategories.push(sanitized);
    }

    const nextVersion = prev ? prev.version + 1 : 1;

    if (prev) {
        prev.status = 'archived';
        await prev.save();
    }

    const created = await FormDefinition.create({
        organization: organizationId,
        version: nextVersion,
        status: 'active',
        name: sanitizePlainText(payload?.name, 120) || 'Case intake',
        fields,
        documentCategories,
        createdBy: userId || null,
        changeNote: sanitizePlainText(payload?.changeNote, 1000),
        activatedAt: new Date()
    });

    return created;
}

async function listFormDefinitions(organizationId) {
    return FormDefinition.find({ organization: organizationId })
        .sort({ version: -1 })
        .select('version status name activatedAt createdAt fields.documentCategories')
        .lean();
}

module.exports = {
    DEFAULT_FIELDS,
    SEEDED_INTAKE_FIELDS,
    SEEDED_INTAKE_FIELD_IDS,
    DEFAULT_DOCUMENT_CATEGORIES,
    FIELD_ID_RE,
    HARD_MAX_LENGTH,
    CONDITION_OPERATORS,
    LIST_OPERATORS,
    NUMERIC_OPERATORS,
    newFieldId,
    sanitizeFieldInput,
    assertFieldLengthBounds,
    sanitizeConditionInput,
    sanitizeCategoryInput,
    getActiveFormDefinition,
    getFormDefinitionByVersion,
    JUSTIFICATION_LABEL,
    isUntouchedSeedForm,
    applyJustificationLabelOnce,
    ensureDefaultFormDefinition,
    resolveFormDefinitionForCase,
    publishFormDefinition,
    listFormDefinitions
};
