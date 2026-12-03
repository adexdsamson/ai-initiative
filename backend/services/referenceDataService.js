const ReferenceData = require('../models/ReferenceData');
const { sanitizePlainText } = require('../utils/sanitizeInitiativeForm');

const DEFAULT_SEED = {
    groupDivisions: [
        { value: 'Retail Banking', label: 'Retail Banking', active: true, order: 10 },
        { value: 'Corporate Banking', label: 'Corporate Banking', active: true, order: 20 },
        { value: 'Risk & Compliance', label: 'Risk & Compliance', active: true, order: 30 },
        { value: 'Operations', label: 'Operations', active: true, order: 40 },
        { value: 'Technology', label: 'Technology', active: true, order: 50 },
        { value: 'Not specified', label: 'Not specified', active: true, order: 60 },
        { value: 'Other', label: 'Other', active: true, order: 70 }
    ],
    platforms: [
        { value: 'Agentic AI', label: 'Agentic AI', active: true, order: 10 },
        { value: 'Kusala', label: 'Kusala', active: true, order: 20 },
        { value: 'SEABaaS', label: 'SEABaaS', active: true, order: 30 },
        { value: 'RPA', label: 'RPA', active: true, order: 40 },
        { value: 'OneBank', label: 'OneBank', active: true, order: 50 },
        { value: 'Switch', label: 'Switch', active: true, order: 60 },
        { value: 'SterlingPro', label: 'SterlingPro', active: true, order: 70 },
        { value: 'Banca', label: 'Banca', active: true, order: 80 },
        { value: 'USSD', label: 'USSD', active: true, order: 90 },
        { value: 'The Business Hub', label: 'The Business Hub', active: true, order: 100 },
        { value: 'Debit Card', label: 'Debit Card', active: true, order: 110 },
        { value: 'Credit Card', label: 'Credit Card', active: true, order: 120 },
        { value: 'SnapCash', label: 'SnapCash', active: true, order: 130 },
        { value: 'Gazelle', label: 'Gazelle', active: true, order: 140 },
        { value: 'Retail Credit Portal', label: 'Retail Credit Portal', active: true, order: 150 },
        { value: 'Others', label: 'Others', active: true, order: 160 }
    ],
    digitalProducts: [],
    projectTypes: [
        { value: 'New Solution', label: 'New Solution', active: true, order: 10 },
        { value: 'Enhancement', label: 'Enhancement', active: true, order: 20 },
        { value: 'Automation', label: 'Automation', active: true, order: 30 },
        { value: 'Integration', label: 'Integration', active: true, order: 40 },
        { value: 'Defect', label: 'Defect', active: true, order: 50 }
    ]
};

const DEFAULT_PLATFORM_BLOCK_MESSAGE =
    'Submissions for this platform are not accepted. Choose a different platform or contact an administrator.';

function isOtherChoice(value) {
    const v = String(value || '').trim().toLowerCase();
    return v === 'other' || v === 'others';
}

function sanitizeItems(raw, max = 200) {
    if (!Array.isArray(raw)) return null;
    const out = [];
    const seen = new Set();
    raw.slice(0, max).forEach((item, index) => {
        const src = item && typeof item === 'object' ? item : { value: item };
        const value = sanitizePlainText(src.value ?? src.label, 120);
        if (!value) return;
        const key = value.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        const blocked = src.blocked === true;
        out.push({
            value,
            label: sanitizePlainText(src.label, 120) || value,
            active: src.active !== false,
            order: Number.isFinite(Number(src.order)) ? Number(src.order) : (index + 1) * 10,
            blocked,
            blockMessage: blocked
                ? (sanitizePlainText(src.blockMessage, 400) || DEFAULT_PLATFORM_BLOCK_MESSAGE)
                : ''
        });
    });
    return out.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

function valuesOf(list) {
    return (list || []).map((item) => String(item?.value || '').trim());
}

function appendMissingItems(existing, extras) {
    const have = new Set(valuesOf(existing).map((v) => v.toLowerCase()));
    const next = [...(existing || [])];
    extras.forEach((item) => {
        if (!have.has(String(item.value).toLowerCase())) {
            next.push(item);
        }
    });
    return next;
}

function applyReferenceListUpgrades(doc) {
    let dirty = false;
    const types = valuesOf(doc.projectTypes);
    if (!types.includes('New Solution')) {
        doc.projectTypes = DEFAULT_SEED.projectTypes;
        dirty = true;
    }
    const platforms = valuesOf(doc.platforms);
    if (!platforms.includes('Kusala') || !platforms.includes('Agentic AI')) {
        const previous = doc.platforms || [];
        const byValue = new Map(
            previous.map((item) => [String(item.value || '').toLowerCase(), item]),
        );
        doc.platforms = DEFAULT_SEED.platforms.map((item) => {
            const prev = byValue.get(String(item.value).toLowerCase());
            if (prev?.blocked) {
                return {
                    ...item,
                    blocked: true,
                    blockMessage: prev.blockMessage || DEFAULT_PLATFORM_BLOCK_MESSAGE,
                };
            }
            return item;
        });
        dirty = true;
    }
    const groups = valuesOf(doc.groupDivisions);
    if (!groups.includes('Not specified') || !groups.includes('Other')) {
        doc.groupDivisions = appendMissingItems(doc.groupDivisions, [
            { value: 'Not specified', label: 'Not specified', active: true, order: 60 },
            { value: 'Other', label: 'Other', active: true, order: 70 }
        ]);
        dirty = true;
    }
    return dirty;
}

async function ensureReferenceData(organizationId, userId = null) {
    let doc = await ReferenceData.findOne({ organization: organizationId });
    if (doc) {
        if (applyReferenceListUpgrades(doc)) {
            doc.updatedBy = userId || doc.updatedBy;
            await doc.save();
        }
        return doc;
    }
    try {
        doc = await ReferenceData.create({
            organization: organizationId,
            ...DEFAULT_SEED,
            updatedBy: userId || undefined
        });
    } catch (err) {
        if (err?.code === 11000) {
            return ReferenceData.findOne({ organization: organizationId });
        }
        throw err;
    }
    return doc;
}

async function getReferenceData(organizationId) {
    return ensureReferenceData(organizationId);
}

async function updateReferenceData(organizationId, payload, userId) {
    const doc = await ensureReferenceData(organizationId, userId);
    for (const key of ['groupDivisions', 'platforms', 'digitalProducts', 'projectTypes']) {
        if (payload?.[key] !== undefined) {
            const items = sanitizeItems(payload[key]);
            if (items === null) {
                const err = new Error(`${key} must be an array`);
                err.status = 400;
                throw err;
            }
            doc[key] = items;
            doc.markModified(key);
        }
    }
    doc.updatedBy = userId || doc.updatedBy;
    await doc.save();
    return doc;
}

/** Active values for a list key — used by intake validation. */
function activeValues(doc, listKey) {
    const list = doc?.[listKey] || [];
    return list.filter((i) => i.active).map((i) => i.value);
}

/**
 * If a list is non-empty, value must be in the active set (or empty for drafts).
 * Returns error string or null.
 */
function assertAllowedValue(doc, listKey, value, { required = false } = {}) {
    const allowed = activeValues(doc, listKey);
    if (!allowed.length) return null;
    const v = typeof value === 'string' ? value.trim() : '';
    if (!v) return required ? `${listKey} is required` : null;
    if (!allowed.includes(v)) return `Invalid ${listKey}: must match reference data`;
    return null;
}

function findBlockedItem(list, value, otherValue) {
    const items = list || [];
    const v = typeof value === 'string' ? value.trim() : '';
    if (!v) return null;
    const selected = items.find((item) => item.value === v);
    if (selected?.blocked) return selected;
    if (isOtherChoice(v)) {
        const typed = typeof otherValue === 'string' ? otherValue.trim().toLowerCase() : '';
        if (!typed) return null;
        return items.find((item) => (
            item.blocked
            && (String(item.value || '').toLowerCase() === typed
                || String(item.label || '').toLowerCase() === typed)
        )) || null;
    }
    return null;
}

function assertItemNotBlocked(doc, listKey, value, otherValue) {
    const item = findBlockedItem(doc?.[listKey], value, otherValue);
    if (!item) return null;
    return item.blockMessage || DEFAULT_PLATFORM_BLOCK_MESSAGE;
}

function assertPlatformNotBlocked(doc, value, otherValue) {
    return assertItemNotBlocked(doc, 'platforms', value, otherValue);
}

module.exports = {
    DEFAULT_SEED,
    DEFAULT_PLATFORM_BLOCK_MESSAGE,
    ensureReferenceData,
    getReferenceData,
    updateReferenceData,
    activeValues,
    assertAllowedValue,
    assertPlatformNotBlocked,
    assertItemNotBlocked,
    isOtherChoice,
    sanitizeItems
};
