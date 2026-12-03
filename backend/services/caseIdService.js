const crypto = require('crypto');
const CaseCounter = require('../models/CaseCounter');

/**
 * Allocates MOS-YYYY-##### case IDs per organisation.
 * Uses an atomic $inc so concurrent submits cannot share a sequence number.
 */
async function allocateCaseId(organizationId, at = new Date()) {
    const year = at.getFullYear();
    const counter = await CaseCounter.findOneAndUpdate(
        { organization: organizationId, year },
        { $inc: { seq: 1 } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const seq = String(counter.seq).padStart(5, '0');
    return `MOS-${year}-${seq}`;
}

/**
 * Internal reference for a draft. A draft has no case ID yet: the MOS number is
 * given only when the request is submitted, so saving drafts never uses up
 * numbers. This reference exists only because every case row needs a unique key;
 * it is never shown to users and is replaced at submission.
 */
function newDraftReference() {
    return `DRAFT-${crypto.randomBytes(8).toString('hex')}`;
}

/** True for PENDING / legacy DRAFT-* ids that must be replaced with a MOS id. */
function isProvisionalCaseId(caseId) {
    if (!caseId || typeof caseId !== 'string') return true;
    const id = caseId.trim();
    if (!id || id === 'PENDING') return true;
    return /^DRAFT[-_]/i.test(id);
}

module.exports = { allocateCaseId, isProvisionalCaseId, newDraftReference };
