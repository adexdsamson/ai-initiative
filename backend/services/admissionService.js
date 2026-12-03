const Case = require('../models/Case');
const { refreshPortfolioRanks } = require('./portfolioRanking');
const { applyDerivedScores } = require('./scoringEngine');
const { getActiveRubric, rubricStamp } = require('./rubricService');
const { recordAudit } = require('./auditLogger');
const { AUDIT_ACTIONS } = require('../utils/auditActions');
const { notifyUsers } = require('./notificationDispatcher');
const { findUserById } = require('./roleHolderService');
const { logger } = require('../lib/logger');

const QUEUE_STATUSES = ['Approved', 'Deprioritized'];

function admitBlockReason(caseDoc) {
    if (!caseDoc) return 'Case not found';
    if (caseDoc.status === 'Admitted') {
        return 'This request is already admitted';
    }
    if (!QUEUE_STATUSES.includes(caseDoc.status)) {
        return 'Only requests in the prioritisation queue can be admitted';
    }
    return null;
}

function deprioritizeBlockReason(caseDoc, reason) {
    if (!caseDoc) return 'Case not found';
    if (caseDoc.status !== 'Admitted') {
        return 'Only an admitted request can be deprioritized';
    }
    if (!String(reason || '').trim()) {
        return 'A reason is required to deprioritize';
    }
    return null;
}

function requesterId(caseDoc) {
    const requester = caseDoc?.requester;
    if (!requester) return null;
    return requester._id || requester;
}

/** True when any queue case was scored under a rubric other than the active one. */
function queueNeedsReprioritize(activeStamp, cases) {
    if (!activeStamp) return false;
    return (cases || []).some((row) => String(row.rubricVersion || '') !== activeStamp);
}

async function notifyRequester(caseDoc, organizationId, extra) {
    try {
        const requester = await findUserById(requesterId(caseDoc));
        if (!requester) {
            logger.warn({ caseId: caseDoc?.caseId }, 'Admission status notify skipped: requester not found');
            return;
        }
        await notifyUsers({
            organization: organizationId,
            recipients: [requester],
            type: 'CASE_DECIDED',
            caseDoc,
            extra
        });
    } catch (error) {
        logger.warn({ err: error?.message || error }, 'Admission status notify failed');
    }
}

async function admitCase(caseDoc, req) {
    const blocked = admitBlockReason(caseDoc);
    if (blocked) {
        const error = new Error(blocked);
        error.statusCode = caseDoc?.status === 'Admitted' ? 409 : 400;
        throw error;
    }

    const previousStatus = caseDoc.status;
    const rankAtAdmission = caseDoc.globalRank;
    caseDoc.admission = {
        admittedAt: new Date(),
        admittedBy: req.user.id,
        rankAtAdmission,
        priorityScoreAtAdmission: caseDoc.priorityScore,
        bandAtAdmission: caseDoc.band || undefined,
        rubricVersionAtAdmission: caseDoc.rubricVersion
    };
    caseDoc.status = 'Admitted';
    caseDoc.globalRank = undefined;
    await caseDoc.save();
    await Case.updateOne(
        { _id: caseDoc._id, organization: req.organization },
        { $unset: { globalRank: 1 } }
    );
    await refreshPortfolioRanks(req.organization);

    recordAudit({
        req,
        action: AUDIT_ACTIONS.CASE_ADMITTED,
        target: { type: 'Case', id: caseDoc._id, label: caseDoc.caseId },
        description: `Admitted ${caseDoc.caseId}`,
        before: { status: previousStatus, globalRank: rankAtAdmission },
        after: {
            status: 'Admitted',
            admittedAt: caseDoc.admission.admittedAt,
            rankAtAdmission,
            rubricVersion: caseDoc.rubricVersion
        },
        metadata: {
            admittedBy: req.user.id,
            priorityScore: caseDoc.priorityScore,
            band: caseDoc.band
        }
    });

    await notifyRequester(caseDoc, req.organization, { status: 'Admitted' });
    return Case.findById(caseDoc._id);
}

async function deprioritizeCase(caseDoc, req, reason) {
    const safeReason = String(reason || '').trim().slice(0, 4000);
    const blocked = deprioritizeBlockReason(caseDoc, safeReason);
    if (blocked) {
        const error = new Error(blocked);
        error.statusCode = 400;
        throw error;
    }

    caseDoc.admission = {
        ...(caseDoc.admission?.toObject?.() || caseDoc.admission || {}),
        deprioritizedAt: new Date(),
        deprioritizedBy: req.user.id,
        deprioritizeReason: safeReason
    };
    caseDoc.status = 'Deprioritized';
    await caseDoc.save();
    await refreshPortfolioRanks(req.organization);
    const refreshed = await Case.findById(caseDoc._id);

    recordAudit({
        req,
        action: AUDIT_ACTIONS.CASE_DEPRIORITIZED,
        target: { type: 'Case', id: caseDoc._id, label: caseDoc.caseId },
        description: `Deprioritized ${caseDoc.caseId}`,
        before: { status: 'Admitted' },
        after: { status: 'Deprioritized', globalRank: refreshed.globalRank },
        metadata: {
            reason: safeReason,
            previousStatus: 'Admitted',
            newStatus: 'Deprioritized',
            deprioritizedBy: req.user.id,
            deprioritizedAt: caseDoc.admission.deprioritizedAt
        }
    });

    await notifyRequester(refreshed, req.organization, {
        status: 'Deprioritized',
        reason: safeReason
    });
    return refreshed;
}

/**
 * Recompute priority and band for the prioritisation queue using the active rubric.
 * Publishing a formula already creates a new rubric version; this stamps that version
 * onto each recalculated case.
 */
async function reprioritizeQueue(organizationId, req) {
    const rubric = await getActiveRubric(organizationId);
    if (!rubric) {
        const error = new Error('No active prioritisation formula is configured');
        error.statusCode = 400;
        throw error;
    }
    const stamp = rubricStamp(rubric);
    const cases = await Case.find({
        organization: organizationId,
        status: { $in: QUEUE_STATUSES }
    });

    for (const caseDoc of cases) {
        const before = {
            priorityScore: caseDoc.priorityScore,
            band: caseDoc.band,
            rubricVersion: caseDoc.rubricVersion
        };
        applyDerivedScores(caseDoc, rubric);
        caseDoc.rubricVersion = stamp;
        caseDoc.rubricDefinition = rubric._id;
        caseDoc.rubricDefinitionVersion = rubric.version;
        await caseDoc.save();
        recordAudit({
            req,
            action: AUDIT_ACTIONS.CASE_REPRIORITIZED,
            target: { type: 'Case', id: caseDoc._id, label: caseDoc.caseId },
            description: `Reprioritized ${caseDoc.caseId} with ${stamp}`,
            before,
            after: {
                priorityScore: caseDoc.priorityScore,
                band: caseDoc.band,
                rubricVersion: stamp
            },
            metadata: { rubricVersion: stamp }
        });
    }

    await refreshPortfolioRanks(organizationId);
    return { updated: cases.length, rubricVersion: stamp };
}

module.exports = {
    QUEUE_STATUSES,
    admitBlockReason,
    deprioritizeBlockReason,
    queueNeedsReprioritize,
    admitCase,
    deprioritizeCase,
    reprioritizeQueue
};
