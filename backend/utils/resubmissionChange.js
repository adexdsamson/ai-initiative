const crypto = require('crypto');
const { GATE1_RESUBMISSION_SCOPE } = require('./resubmissionScope');

/**
 * A request sent back for rework has to come back with the disputed section changed.
 *
 * When the send-back happens, the section's content is fingerprinted and kept on the case
 * (`resubmission.baseline`). On resubmit the section is fingerprinted again. If the two match,
 * the requester has changed nothing the reviewer asked about, and the resubmit is stopped.
 *
 * Cases that were already in Resubmission before this was added have no baseline. They cannot be
 * compared, so they are allowed through rather than blocked on a guess.
 */

const SECTION_LABELS = {
    'gate1.r1a': 'Gate 1 R1(a) regulatory claim',
    'gate1.r1b': 'Gate 1 R1(b) operational risk claim',
    'gate1.r2': 'Gate 1 R2 strategic claim',
    'intake.justification': 'business justification'
};

const INTAKE_KEYS = [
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
    return value;
}

/** JSON with sorted keys, so equal content always gives the same text. */
function stable(value) {
    const v = plain(value);
    if (v === undefined || v === null) return 'null';
    if (v instanceof Date) return JSON.stringify(v.toISOString());
    if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
    if (typeof v === 'object') {
        if (typeof v.toHexString === 'function') return JSON.stringify(String(v));
        return `{${Object.keys(v)
            .filter((key) => v[key] !== undefined)
            .sort()
            .map((key) => `${JSON.stringify(key)}:${stable(v[key])}`)
            .join(',')}}`;
    }
    return JSON.stringify(v);
}

/**
 * A replaced or newly uploaded file gets a new storage key, so it reads as a change.
 * Only fields that survive intake sanitising are used, so a file that did not change
 * has the same identity before and after the requester saves.
 */
function attachmentIdentity(attachment) {
    const a = plain(attachment) || {};
    return `${a.storageKey || a.name || ''}|${a.version || 1}`;
}

function evidenceIn(caseDoc, spec) {
    return (caseDoc?.attachments || [])
        .filter((file) => {
            const a = plain(file) || {};
            return a.categoryId ? a.categoryId === spec.categoryId : a.category === spec.categoryLabel;
        })
        .map(attachmentIdentity)
        .sort();
}

/** What the requester can change for the section that was sent back. */
function sectionContent(caseDoc, section) {
    const gate1 = plain(caseDoc?.gate1) || {};
    const spec = GATE1_RESUBMISSION_SCOPE[section];
    if (spec) {
        return {
            answer: gate1[spec.claim] || '',
            implementationDate: spec.claim === 'r1a' ? gate1.r1aImplementationDate || '' : '',
            evidence: evidenceIn(caseDoc, spec)
        };
    }
    if (section === 'intake.justification') {
        const intake = {};
        for (const key of INTAKE_KEYS) intake[key] = caseDoc?.[key] ?? '';
        return {
            intake,
            formData: plain(caseDoc?.formData) || {},
            gate1,
            attachments: (caseDoc?.attachments || []).map(attachmentIdentity).sort()
        };
    }
    return null;
}

/** Fingerprint of the section as it stands now, or '' for a section the requester does not edit. */
function sectionFingerprint(caseDoc, section) {
    const content = sectionContent(caseDoc, section);
    if (!content) return '';
    return crypto.createHash('sha1').update(stable(content)).digest('hex');
}

/**
 * Describes a returned case that has not been amended, or null when it is fine to resubmit.
 * @returns {{ section: string, label: string, message: string, field: string|null } | null}
 */
function unamendedResubmission(caseDoc) {
    if (caseDoc?.status !== 'Resubmission') return null;
    const section = caseDoc.resubmission?.scopedSection || '';
    const baseline = caseDoc.resubmission?.baseline || '';
    if (!section || !baseline) return null;
    if (sectionFingerprint(caseDoc, section) !== baseline) return null;

    const label = SECTION_LABELS[section] || 'sent-back section';
    const spec = GATE1_RESUBMISSION_SCOPE[section];
    return {
        section,
        label,
        field: spec ? section : null,
        message: spec
            ? `The ${label} was sent back but has not been changed. Update the answer or upload new evidence before resubmitting.`
            : `The ${label} was sent back but nothing has been changed. Update the request before resubmitting.`
    };
}

module.exports = {
    sectionFingerprint,
    unamendedResubmission
};
