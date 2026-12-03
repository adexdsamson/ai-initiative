/**
 * Evidence a viewer may see on a case.
 * Null scope means every attachment. A limited scope always includes the
 * approved SWR, plus any other buckets the viewer's roles allow.
 *
 * On a Solution Clearance task, holding Solution Clearance limits the viewer to
 * the approved SWR. On a Gate 1 task, a Gate 1 role limits the viewer to the
 * SWR and that role's evidence. Admin access and a see-all role do not widen
 * either of those sets. At later stages, the other roles apply again.
 */

const { ensureGate1Config, DEFAULT_CLAIMS } = require('../services/gate1ConfigService');

const GATE1_ROLE_AREA = {
    RegulatoryValidator: 'regulatory',
    RiskValidator: 'risk',
    StrategyValidator: 'strategy'
};

const GATE1_TASK_TYPES = ['GATE1_REGULATORY', 'GATE1_RISK', 'GATE1_STRATEGY'];

const SEE_ALL_ROLES = new Set(['BpoEvaluator', 'EffortEvaluator', 'EffortValidator']);

const DEFAULT_EVIDENCE_LABELS = {
    swr: 'Approved SWR',
    regulatory: 'Regulatory directive or audit finding',
    risk: 'Risk incident or operational-risk finding',
    strategy: 'ExCo approval or strategy paper',
    financial: 'Financial basis'
};

function roleKeysOf(user) {
    const keys = new Set();
    for (const permission of user?.permissions || []) {
        for (const key of permission.roles || []) {
            if (key) keys.add(key);
        }
        if (permission.role) keys.add(permission.role);
    }
    return keys;
}

function categoryBucket(claim, fallbackId, fallbackLabel) {
    const ids = new Set([fallbackId]);
    const labels = new Set([fallbackLabel]);
    if (claim?.evidenceCategoryId) ids.add(String(claim.evidenceCategoryId));
    if (claim?.label) labels.add(String(claim.label));
    return { ids, labels };
}

function matchesBucket(attachment, bucket) {
    const id = typeof attachment?.categoryId === 'string' ? attachment.categoryId : '';
    const label = typeof attachment?.category === 'string' ? attachment.category.trim() : '';
    return Boolean((id && bucket.ids.has(id)) || (label && bucket.labels.has(label)));
}

function buildScope(claims, areas) {
    return {
        areas,
        swr: categoryBucket(null, 'approvedSwr', DEFAULT_EVIDENCE_LABELS.swr),
        regulatory: categoryBucket(
            claims?.r1a || DEFAULT_CLAIMS.r1a,
            DEFAULT_CLAIMS.r1a.evidenceCategoryId,
            DEFAULT_EVIDENCE_LABELS.regulatory
        ),
        risk: categoryBucket(
            claims?.r1b || DEFAULT_CLAIMS.r1b,
            DEFAULT_CLAIMS.r1b.evidenceCategoryId,
            DEFAULT_EVIDENCE_LABELS.risk
        ),
        strategy: categoryBucket(
            claims?.r2 || DEFAULT_CLAIMS.r2,
            DEFAULT_CLAIMS.r2.evidenceCategoryId,
            DEFAULT_EVIDENCE_LABELS.strategy
        ),
        financial: categoryBucket(null, 'financialBasis', DEFAULT_EVIDENCE_LABELS.financial)
    };
}

function gate1AreasOf(roles) {
    const areas = new Set();
    for (const [role, area] of Object.entries(GATE1_ROLE_AREA)) {
        if (roles.has(role)) areas.add(area);
    }
    return areas;
}

function samePerson(user, context) {
    const userId = String(context.userId || user?.id || user?._id || '');
    const requesterId = String(context.requesterId || '');
    return Boolean(userId && requesterId && userId === requesterId);
}

function gate1TaskContext(context) {
    return context.status === 'Gate 1 Validation' || context.gate1TaskOpen === true;
}

function solutionClearanceTaskContext(context) {
    return context.status === 'Solution Clearance' || context.solutionClearanceTaskOpen === true;
}

/**
 * @param {object} user
 * @param {object} [claims]
 * @param {{ status?: string, requesterId?: string, userId?: string, gate1TaskOpen?: boolean, solutionClearanceTaskOpen?: boolean }} [context]
 * @returns {object|null}
 */
function visibilityScope(user, claims = DEFAULT_CLAIMS, context = {}) {
    const roles = roleKeysOf(user);
    if (roles.has('SolutionClearance') && solutionClearanceTaskContext(context)) {
        return buildScope(claims, new Set());
    }
    const gate1Areas = gate1AreasOf(roles);
    if (gate1Areas.size > 0 && gate1TaskContext(context)) {
        return buildScope(claims, gate1Areas);
    }

    if (user?.isAdmin || user?.isSuperAdmin) return null;
    if (roles.has('Cio')) return null;
    if (samePerson(user, context)) return null;
    if ([...SEE_ALL_ROLES].some((role) => roles.has(role))) return null;

    const areas = new Set(gate1Areas);
    if (roles.has('FinancialValidator')) areas.add('financial');
    return buildScope(claims, areas);
}

function attachmentIsVisible(attachment, scope) {
    if (!scope) return true;
    if (matchesBucket(attachment, scope.swr)) return true;
    for (const area of scope.areas) {
        if (matchesBucket(attachment, scope[area])) return true;
    }
    return false;
}

function filterAttachments(attachments, scope) {
    const list = Array.isArray(attachments) ? attachments : [];
    if (!scope) return list;
    return list.filter((attachment) => attachmentIsVisible(attachment, scope));
}

function requesterIdOf(caseDoc) {
    const raw = caseDoc?.requester;
    if (!raw) return '';
    if (typeof raw === 'object') return String(raw._id || '');
    return String(raw);
}

async function caseHasOpenGate1Task(caseDoc) {
    if (!caseDoc?._id || caseDoc.status === 'Gate 1 Validation') return caseDoc?.status === 'Gate 1 Validation';
    const CaseTask = require('../models/CaseTask');
    const open = await CaseTask.exists({
        case: caseDoc._id,
        organization: caseDoc.organization,
        status: 'Open',
        type: { $in: GATE1_TASK_TYPES }
    });
    return Boolean(open);
}

async function caseHasOpenSolutionClearanceTask(caseDoc) {
    if (!caseDoc?._id) return false;
    if (caseDoc.status === 'Solution Clearance') return true;
    const CaseTask = require('../models/CaseTask');
    const open = await CaseTask.exists({
        case: caseDoc._id,
        organization: caseDoc.organization,
        status: 'Open',
        type: 'SOLUTION_CLEARANCE'
    });
    return Boolean(open);
}

async function allowedAttachmentScope(user, caseDoc) {
    let claims = DEFAULT_CLAIMS;
    try {
        const doc = await ensureGate1Config(caseDoc.organization);
        if (doc?.claims) claims = doc.claims;
    } catch {
        claims = DEFAULT_CLAIMS;
    }
    const [gate1TaskOpen, solutionClearanceTaskOpen] = await Promise.all([
        caseHasOpenGate1Task(caseDoc),
        caseHasOpenSolutionClearanceTask(caseDoc)
    ]);
    return visibilityScope(user, claims, {
        status: caseDoc?.status,
        gate1TaskOpen,
        solutionClearanceTaskOpen,
        requesterId: requesterIdOf(caseDoc),
        userId: user?.id || user?._id
    });
}

module.exports = {
    visibilityScope,
    attachmentIsVisible,
    filterAttachments,
    allowedAttachmentScope
};
