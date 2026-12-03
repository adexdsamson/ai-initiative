const Case = require('../models/Case');
const { rankPortfolio, applyDerivedScores, deriveBand } = require('./scoringEngine');

/**
 * Recompute band for a case from Gate 1 + priority, then refresh
 * globalRank across Approved and Deprioritized cases still in the prioritisation queue.
 * Admitted cases are excluded; their rank at admission is stored on the case.
 */
async function refreshPortfolioRanks(organizationId, session = null) {
    const query = Case.find({
        organization: organizationId,
        status: { $in: ['Approved', 'Deprioritized'] },
        band: { $ne: null }
    }).select('_id caseId band priorityScore');

    if (session) query.session(session);
    const approved = await query.lean();
    const ordered = rankPortfolio(approved);

    const ops = ordered.map((item, index) => ({
        updateOne: {
            filter: { _id: item._id, organization: organizationId },
            update: { $set: { globalRank: index + 1 } }
        }
    }));

    // Clear rank on any approved doc missing from ordered (should not happen).
    if (ops.length) {
        await Case.bulkWrite(ops, session ? { session } : {});
    }

    return ordered.map((item, index) => ({
        caseId: item.caseId,
        band: item.band,
        priorityScore: item.priorityScore,
        globalRank: index + 1
    }));
}

/**
 * Finalise scores/band on a case about to be approved.
 */
function prepareApprovalScores(caseDoc, rubric) {
    applyDerivedScores(caseDoc, rubric);
    if (caseDoc.priorityScore == null) {
        // Still band from Gate 1 even if discretionary scores incomplete (should not happen at CIO).
        caseDoc.band = deriveBand(caseDoc.gate1, caseDoc.priorityScore ?? 0, rubric);
    }
    return caseDoc;
}

module.exports = {
    refreshPortfolioRanks,
    prepareApprovalScores
};
