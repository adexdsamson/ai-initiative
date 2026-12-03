/**
 * Gate 1 send-back lets the requester change only that claim and its evidence.
 * Other intake fields are restored from the stored case before save.
 */

const GATE1_RESUBMISSION_SCOPE = {
    'gate1.r1a': {
        claim: 'r1a',
        categoryId: 'regulatoryEvidence',
        categoryLabel: 'Regulatory directive or audit finding'
    },
    'gate1.r1b': {
        claim: 'r1b',
        categoryId: 'riskEvidence',
        categoryLabel: 'Risk incident or operational-risk finding'
    },
    'gate1.r2': {
        claim: 'r2',
        categoryId: 'strategyEvidence',
        categoryLabel: 'ExCo approval or strategy paper'
    }
};

const LOCKED_INTAKE_KEYS = [
    'title',
    'groupDivision',
    'groupDivisionOther',
    'projectType',
    'platform',
    'platformOther',
    'digitalProduct',
    'swrReference',
    'financialBasis',
    'estimatedAnnualValueNgn'
];

function plain(value) {
    if (value && typeof value.toObject === 'function') return value.toObject();
    return value && typeof value === 'object' ? { ...value } : value;
}

function scopeFor(caseDoc, formDefinition) {
    if (caseDoc?.status !== 'Resubmission') return null;
    const spec = GATE1_RESUBMISSION_SCOPE[caseDoc.resubmission?.scopedSection];
    if (!spec) return null;
    const published = (formDefinition?.documentCategories || []).find(
        (category) => category.categoryId === spec.categoryId
    );
    return {
        ...spec,
        labels: new Set([spec.categoryLabel, published?.label].filter(Boolean))
    };
}

function isGate1ScopedResubmission(caseDoc) {
    return Boolean(GATE1_RESUBMISSION_SCOPE[caseDoc?.resubmission?.scopedSection])
        && caseDoc?.status === 'Resubmission';
}

function attachmentInScope(attachment, scope) {
    if (!attachment || !scope) return false;
    if (attachment.categoryId) return attachment.categoryId === scope.categoryId;
    return scope.labels.has(attachment.category);
}

function cloneAttachment(attachment) {
    const src = plain(attachment) || {};
    return {
        _id: src._id,
        name: src.name,
        category: src.category,
        categoryId: src.categoryId,
        version: src.version,
        storageKey: src.storageKey,
        mimeType: src.mimeType,
        sizeBytes: src.sizeBytes,
        uploadedAt: src.uploadedAt,
        uploadedBy: src.uploadedBy
    };
}

/**
 * @param {object} existing persisted case
 * @param {object} patch sanitized intake patch
 * @param {object|null} formDefinition
 * @returns {object} patch with locked fields restored
 */
function applyResubmissionScope(existing, patch, formDefinition = null) {
    const scope = scopeFor(existing, formDefinition);
    if (!scope || !patch || typeof patch !== 'object') return patch;

    const next = { ...patch };

    for (const key of LOCKED_INTAKE_KEYS) {
        if (!(key in next)) continue;
        const current = existing?.[key];
        next[key] = current == null ? (key === 'estimatedAnnualValueNgn' ? 0 : '') : current;
    }

    if ('formData' in next) {
        next.formData = { ...(plain(existing?.formData) || {}) };
    }

    if ('gate1' in next) {
        const current = plain(existing?.gate1) || {};
        const incoming = next.gate1 || {};
        const gate1 = {
            r1a: current.r1a || '',
            r1b: current.r1b || '',
            r2: current.r2 || '',
            r1aImplementationDate: current.r1aImplementationDate || ''
        };
        gate1[scope.claim] = incoming[scope.claim] || '';
        if (scope.claim === 'r1a') {
            gate1.r1aImplementationDate = gate1.r1a === 'Yes'
                ? (incoming.r1aImplementationDate || '')
                : '';
        }
        next.gate1 = gate1;
    }

    if ('attachments' in next) {
        const stored = Array.isArray(existing?.attachments) ? existing.attachments : [];
        const incoming = Array.isArray(next.attachments) ? next.attachments : [];
        const locked = stored.filter((file) => !attachmentInScope(file, scope)).map(cloneAttachment);
        const editable = incoming.filter((file) => attachmentInScope(file, scope));
        next.attachments = [...locked, ...editable];
    }

    return next;
}

module.exports = {
    GATE1_RESUBMISSION_SCOPE,
    isGate1ScopedResubmission,
    applyResubmissionScope
};
