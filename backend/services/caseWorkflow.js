const CaseTask = require('../models/CaseTask');
const { addBusinessHours, DEFAULT_CALENDAR } = require('./businessCalendar');
const { getCalendarForOrg, computeSlaStatus } = require('./businessCalendarService');
const { DEFAULT_TASK_TEMPLATES } = require('./taskTemplates');
const { getTemplateMapForCase, pinTaskTemplateVersion } = require('./taskTemplateService');
const { ensureGate1Config } = require('./gate1ConfigService');
const { findRoleHolders, resolveTaskRecipients } = require('./roleHolderService');
const { notifyUsers } = require('./notificationDispatcher');
const { logger } = require('../lib/logger');
const { sectionFingerprint } = require('../utils/resubmissionChange');
const { intakeSnapshot } = require('../utils/intakeFieldChanges');

/**
 * Case progression through Gate 1 / Gate 2 / CIO.
 * Open tasks are derived from case state; rework blocks the consumed task type.
 */

const SECTION_BLOCKS_TASK = {
    'gate1.r1a': 'GATE1_REGULATORY',
    'gate1.r1b': 'GATE1_RISK',
    'gate1.r2': 'GATE1_STRATEGY',
    'intake.justification': 'SOLUTION_CLEARANCE',
    'scores.financial': 'FINANCIAL_VALIDATION',
    'scores.value.customerImpact': 'VALUE_VALIDATION',
    'scores.value.strategicAlignment': 'VALUE_VALIDATION',
    'scores.value.riskCompliance': 'VALUE_VALIDATION',
    'scores.value.processEfficiency': 'VALUE_VALIDATION',
    'scores.value.reachBreadth': 'VALUE_VALIDATION',
    'scores.effort.estimatedEffort': 'EFFORT_VALIDATION',
    'scores.effort.deliveryComplexity': 'EFFORT_VALIDATION',
    // Effort Validator send-back has no dimension picker, so it returns both scores.
    'scores.effort': 'EFFORT_VALIDATION'
};

const SECTION_OWNER = {
    'gate1.r1a': 'Requester',
    'gate1.r1b': 'Requester',
    'gate1.r2': 'Requester',
    'intake.justification': 'Requester',
    'scores.financial': 'BpoEvaluator',
    'scores.value.customerImpact': 'ValueValidator',
    'scores.value.strategicAlignment': 'ValueValidator',
    'scores.value.riskCompliance': 'ValueValidator',
    'scores.value.processEfficiency': 'ValueValidator',
    'scores.value.reachBreadth': 'ValueValidator',
    'scores.effort.estimatedEffort': 'EffortEvaluator',
    'scores.effort.deliveryComplexity': 'EffortEvaluator',
    'scores.effort': 'EffortEvaluator'
};

/**
 * Producer work to reopen when a scoped section is sent back.
 * `resubmission` = requester edits intake. Other Gate 1 tasks stay open.
 * The Gate 1 claim that was sent back stays closed until the requester resubmits.
 * `task` = reopen that task type for the last completer (not a generic REWORK row).
 */
const SECTION_REOPEN = {
    'intake.justification': { kind: 'resubmission', returnTo: 'Solution Clearance' },
    'gate1.r1a': { kind: 'resubmission', returnTo: 'Gate 1 Validation' },
    'gate1.r1b': { kind: 'resubmission', returnTo: 'Gate 1 Validation' },
    'gate1.r2': { kind: 'resubmission', returnTo: 'Gate 1 Validation' },
    'scores.financial': { kind: 'task', type: 'BPO_ASSESSMENT' },
    'scores.effort.estimatedEffort': { kind: 'task', type: 'EFFORT_ASSESSMENT' },
    'scores.effort.deliveryComplexity': { kind: 'task', type: 'EFFORT_ASSESSMENT' },
    'scores.effort': { kind: 'task', type: 'EFFORT_ASSESSMENT' },
    'scores.value.customerImpact': { kind: 'task', type: 'VALUE_VALIDATION' },
    'scores.value.strategicAlignment': { kind: 'task', type: 'VALUE_VALIDATION' },
    'scores.value.riskCompliance': { kind: 'task', type: 'VALUE_VALIDATION' },
    'scores.value.processEfficiency': { kind: 'task', type: 'VALUE_VALIDATION' },
    'scores.value.reachBreadth': { kind: 'task', type: 'VALUE_VALIDATION' }
};

const SECTION_LABELS = {
    'gate1.r1a': 'Gate 1 - R1(a) regulatory claim',
    'gate1.r1b': 'Gate 1 - R1(b) operational risk claim',
    'gate1.r2': 'Gate 1 - R2 strategic claim',
    'intake.justification': 'Business justification',
    'scores.financial': 'Financial Impact score',
    'scores.value.customerImpact': 'Value - Customer / User Impact',
    'scores.value.strategicAlignment': 'Value - Strategic Alignment',
    'scores.value.riskCompliance': 'Value - Risk / Compliance Impact',
    'scores.value.processEfficiency': 'Value - Process Efficiency & TAT',
    'scores.value.reachBreadth': 'Value - Reach / Usage Breadth',
    'scores.effort.estimatedEffort': 'Effort - Estimated Effort',
    'scores.effort.deliveryComplexity': 'Effort - Delivery Complexity',
    'scores.effort': 'Effort scores'
};

/** Gates this case's routing version turns off. They pass without a task. */
function isSkipped(options, type) {
    return Array.isArray(options?.skippedTaskTypes) && options.skippedTaskTypes.includes(type);
}

function pendingGate1TaskTypes(caseDoc, options = {}) {
    const skipR2WhenR1 = options.skipR2ValidationWhenR1Applies === true;
    const tasks = [];
    const r1Claimed = caseDoc.gate1?.r1a === 'Yes' || caseDoc.gate1?.r1b === 'Yes';
    if (caseDoc.gate1?.r1a === 'Yes' && !caseDoc.gate1Certified?.r1a) tasks.push('GATE1_REGULATORY');
    if (caseDoc.gate1?.r1b === 'Yes' && !caseDoc.gate1Certified?.r1b) tasks.push('GATE1_RISK');
    // R2 opens alongside R1 only if an admin has turned the skip off.
    if (caseDoc.gate1?.r2 === 'Yes' && !(skipR2WhenR1 && r1Claimed) && !caseDoc.gate1Certified?.r2) {
        tasks.push('GATE1_STRATEGY');
    }
    return tasks.filter((type) => !isSkipped(options, type));
}

/** A mapped score of 0 does not need Financial Performance Validator review. */
function financialValidationRequired(caseDoc) {
    const score = Number(caseDoc?.financialScore);
    return !Number.isFinite(score) || score !== 0;
}

/** Gate 1 task held closed while the requester edits the claim that was sent back. */
function gate1TaskPausedForResubmission(caseDoc) {
    if (caseDoc?.status !== 'Resubmission') return '';
    const section = caseDoc.resubmission?.scopedSection || '';
    if (!section.startsWith('gate1.')) return '';
    return SECTION_BLOCKS_TASK[section] || '';
}

function derivedOpenTaskTypes(caseDoc, options = {}) {
    return derivedOpenTaskTypesBeforeSkips(caseDoc, options).filter((type) => !isSkipped(options, type));
}

function derivedOpenTaskTypesBeforeSkips(caseDoc, options = {}) {
    switch (caseDoc.status) {
        case 'Solution Clearance':
            return ['SOLUTION_CLEARANCE'];
        case 'Resubmission': {
            // Other Gate 1 claims stay actionable. The claim just sent back waits for resubmit.
            const paused = gate1TaskPausedForResubmission(caseDoc);
            return pendingGate1TaskTypes(caseDoc, options).filter((type) => type !== paused);
        }
        case 'Gate 1 Validation':
            return pendingGate1TaskTypes(caseDoc, options);
        case 'Gate 2 Assessment': {
            const tasks = [];
            if (
                caseDoc.financialScore === undefined
                || caseDoc.financialScore === null
                || caseDoc.assessmentRework === 'financial'
            ) {
                tasks.push('BPO_ASSESSMENT');
            }
            if (!caseDoc.effortScores || caseDoc.assessmentRework === 'effort') {
                tasks.push('EFFORT_ASSESSMENT');
            }
            return tasks;
        }
        case 'Gate 2 Validation': {
            const tasks = [];
            if (!caseDoc.financialCertified && financialValidationRequired(caseDoc)) {
                tasks.push('FINANCIAL_VALIDATION');
            }
            if (caseDoc.valueScores && !caseDoc.valueCertified) tasks.push('VALUE_VALIDATION');
            if (caseDoc.effortScores && !caseDoc.effortCertified) tasks.push('EFFORT_VALIDATION');
            return tasks;
        }
        case 'CIO Review':
            return ['CIO_DECISION'];
        default:
            return [];
    }
}

function advanceStatus(caseDoc, options = {}) {
    if (caseDoc.status === 'Suspended') return caseDoc.status;
    if (caseDoc.status === 'Resubmission') return caseDoc.status;
    if (caseDoc.status === 'Solution Clearance') return caseDoc.status;

    if (caseDoc.status === 'Gate 1 Validation' && pendingGate1TaskTypes(caseDoc, options).length === 0) {
        return 'Gate 2 Assessment';
    }

    if (
        caseDoc.status === 'Gate 2 Assessment'
        && !caseDoc.assessmentRework
        && caseDoc.financialScore !== undefined
        && caseDoc.financialScore !== null
        && caseDoc.effortScores
    ) {
        return 'Gate 2 Validation';
    }

    if (
        caseDoc.status === 'Gate 2 Validation'
        && (
            caseDoc.financialCertified
            || !financialValidationRequired(caseDoc)
            || isSkipped(options, 'FINANCIAL_VALIDATION')
        )
        && (caseDoc.valueCertified || isSkipped(options, 'VALUE_VALIDATION'))
        && (caseDoc.effortCertified || isSkipped(options, 'EFFORT_VALIDATION'))
    ) {
        return 'CIO Review';
    }

    return caseDoc.status;
}

/**
 * Settings that shape how a case moves. Given the case, this also lists the gates
 * its routing version turns off (and pins that version if the case has none).
 * A skipped gate that has a task open right now is not skipped: that task was
 * reopened on purpose, for example by a send-back, and must be finished.
 */
async function loadWorkflowOptions(organizationId, caseDoc = null) {
    // Matches the Gate 1 default: R2 is skipped when R1 applies, unless an admin turns it off.
    const options = { skipR2ValidationWhenR1Applies: true, skippedTaskTypes: [] };
    try {
        const gate1 = await ensureGate1Config(organizationId);
        options.skipR2ValidationWhenR1Applies = gate1.skipR2ValidationWhenR1Applies === true;
    } catch (err) {
        logger.warn({ err: err?.message || err }, 'Falling back to default Gate 1 options');
    }
    if (!caseDoc) return options;
    try {
        const { version, pinned, skipped } = await getTemplateMapForCase(organizationId, caseDoc);
        if (!pinned) await pinTaskTemplateVersion(caseDoc, version);
        if (skipped.length) {
            const open = await CaseTask.find({
                case: caseDoc._id,
                organization: organizationId,
                status: 'Open'
            });
            const openTypes = new Set((open || []).map((task) => task.type));
            options.skippedTaskTypes = skipped.filter((type) => !openTypes.has(type));
        }
    } catch (err) {
        logger.warn({ err: err?.message || err }, 'Could not read skipped steps; none are skipped');
    }
    return options;
}

async function notifyTaskOpened(caseDoc, task, notificationType = 'TASK_ASSIGNED') {
    try {
        // Newly opened tasks are unassigned by default: email every holder of the
        // required role. Named-assignee routing is only used for rework.
        const recipients = notificationType === 'TASK_ASSIGNED'
            ? await findRoleHolders(
                task.organization || caseDoc.organization,
                task.requiredRoleKey
            )
            : await resolveTaskRecipients(task, caseDoc);
        await notifyUsers({
            organization: caseDoc.organization,
            recipients,
            type: notificationType,
            caseDoc,
            task
        });
    } catch (err) {
        logger.warn({ err: err?.message || err, taskId: task?._id }, 'Task open notification failed');
    }
}

async function createTask(caseDoc, type, extras = {}) {
    let template = DEFAULT_TASK_TEMPLATES[type] || { requiredRoleKey: 'Requester', slaHours: 24 };
    try {
        // Routed by the version the case was submitted under, not whatever is active now.
        const { map, version, pinned } = await getTemplateMapForCase(caseDoc.organization, caseDoc);
        if (map[type]) template = map[type];
        if (!pinned) await pinTaskTemplateVersion(caseDoc, version);
    } catch (err) {
        logger.warn({ err: err?.message || err }, 'Falling back to default task templates');
    }

    const assignedAt = new Date();
    let calendar = DEFAULT_CALENDAR;
    try {
        calendar = await getCalendarForOrg(caseDoc.organization);
    } catch (err) {
        logger.warn({ err: err?.message || err }, 'Falling back to default business calendar');
    }

    const slaHours = extras.slaHours || template.slaHours || 24;
    const dueAt = addBusinessHours(assignedAt, slaHours, calendar);
    const slaStatus = computeSlaStatus(dueAt, assignedAt, calendar.reminderLeadHours);

    const task = await CaseTask.create({
        case: caseDoc._id,
        organization: caseDoc.organization,
        caseId: caseDoc.caseId,
        type,
        status: 'Open',
        requiredRoleKey: extras.requiredRoleKey || template.requiredRoleKey,
        assignee: extras.assignee || null,
        slaHours,
        assignedAt,
        dueAt,
        slaStatus,
        remindersSent: 0,
        scopedSection: extras.scopedSection,
        scopedLabel: extras.scopedLabel,
        reason: extras.reason
    });

    const notifyType = type === 'REWORK' ? 'CASE_REWORK' : 'TASK_ASSIGNED';
    setImmediate(() => {
        notifyTaskOpened(caseDoc, task, notifyType);
    });

    return task;
}

/**
 * Opens any missing tasks for the case's current status.
 * Outstanding REWORK tasks block the task type they feed.
 */
async function syncOpenTasks(caseDoc, options = null) {
    if (!options) options = await loadWorkflowOptions(caseDoc.organization, caseDoc);
    const pausedGate1 = gate1TaskPausedForResubmission(caseDoc);
    if (pausedGate1) {
        await CaseTask.updateMany(
            {
                case: caseDoc._id,
                organization: caseDoc.organization,
                type: pausedGate1,
                status: 'Open'
            },
            { $set: { status: 'Cancelled', completedAt: new Date() } }
        );
    }

    if (!financialValidationRequired(caseDoc)) {
        await CaseTask.updateMany(
            {
                case: caseDoc._id,
                organization: caseDoc.organization,
                type: 'FINANCIAL_VALIDATION',
                status: 'Open'
            },
            { $set: { status: 'Cancelled', completedAt: new Date() } }
        );
    }

    const open = await CaseTask.find({
        case: caseDoc._id,
        organization: caseDoc.organization,
        status: 'Open'
    });

    const blocked = new Set(
        open
            .filter((t) => t.type === 'REWORK' && t.scopedSection)
            .map((t) => SECTION_BLOCKS_TASK[t.scopedSection])
            .filter(Boolean)
    );

    const wanted = derivedOpenTaskTypes(caseDoc, options).filter((type) => !blocked.has(type));
    const created = [];

    for (const type of wanted) {
        if (open.some((t) => t.type === type)) continue;
        created.push(await createTask(caseDoc, type));
    }

    return created;
}

const PAUSED_DURING_RESUBMISSION = [
    'BPO_ASSESSMENT',
    'EFFORT_ASSESSMENT',
    'FINANCIAL_VALIDATION',
    'VALUE_VALIDATION',
    'EFFORT_VALIDATION',
    'CIO_DECISION'
];

/** Cancel Gate 2 and CIO tasks so they wait until the requester resubmits. */
async function pauseDownstreamTasks(caseDoc) {
    await CaseTask.updateMany(
        {
            case: caseDoc._id,
            organization: caseDoc.organization,
            status: 'Open',
            type: { $in: PAUSED_DURING_RESUBMISSION }
        },
        { $set: { status: 'Cancelled', completedAt: new Date() } }
    );
}

async function cancelOpenTasks(caseDoc, { exceptTaskIds = [], types = null } = {}) {
    const except = new Set(exceptTaskIds.map(String));
    const onlyTypes = Array.isArray(types) ? new Set(types) : null;
    const open = await CaseTask.find({
        case: caseDoc._id,
        organization: caseDoc.organization,
        status: 'Open'
    });
    const cancelled = [];
    for (const t of open) {
        if (except.has(String(t._id))) continue;
        if (onlyTypes && !onlyTypes.has(t.type)) continue;
        t.status = 'Cancelled';
        t.completedAt = new Date();
        await t.save();
        cancelled.push(t);
    }
    return cancelled;
}

async function findLastCompleter(caseDoc, taskType) {
    const last = await CaseTask.findOne({
        case: caseDoc._id,
        organization: caseDoc.organization,
        type: taskType,
        status: 'Completed',
        completedBy: { $ne: null }
    }).sort({ completedAt: -1 });
    return last?.completedBy || null;
}

/**
 * Invalidate case fields for a scoped send-back / CIO rework and set status
 * so the producer work can be redone. Downstream certifications are reversed.
 */
function applyScopedReworkState(caseDoc, scopedSection) {
    const reopen = SECTION_REOPEN[scopedSection];
    if (!reopen) {
        const err = new Error(`Unsupported scopedSection: ${scopedSection}`);
        err.status = 400;
        throw err;
    }

    caseDoc.set('decidedAt', undefined);
    caseDoc.decisionReason = undefined;
    caseDoc.set('globalRank', undefined);

    if (reopen.kind === 'resubmission') {
        // Stay a live request. Uncertify only the Gate 1 claim that was sent back.
        if (scopedSection.startsWith('gate1.')) {
            const key = scopedSection.split('.')[1];
            const current = caseDoc.gate1Certified?.toObject?.() || caseDoc.gate1Certified || {};
            caseDoc.gate1Certified = {
                r1a: false,
                r1b: false,
                r2: false,
                ...current,
                [key]: false
            };
        }
        caseDoc.resubmission = {
            returnTo: reopen.returnTo,
            scopedSection,
            reason: '',
            // What the section looks like now. Resubmitting it unchanged is stopped.
            baseline: sectionFingerprint(caseDoc, scopedSection),
            // Field values now, before the requester's draft save replaces them.
            intakeBefore: intakeSnapshot(caseDoc)
        };
        caseDoc.status = 'Resubmission';
        return reopen;
    }

    if (scopedSection === 'scores.financial') {
        // Only the annual-value estimate goes back to BPO. Value scores and the
        // other Gate 2 approvals stay as they were.
        caseDoc.set('financialScore', undefined);
        caseDoc.set('financialScoreAmendment', undefined);
        caseDoc.financialCertified = false;
        caseDoc.assessmentRework = 'financial';
        caseDoc.set('priorityScore', undefined);
        caseDoc.set('band', undefined);
        caseDoc.set('globalRank', undefined);
        caseDoc.set('decidedAt', undefined);
        caseDoc.decisionReason = undefined;
        caseDoc.status = 'Gate 2 Assessment';
        return reopen;
    }

    if (scopedSection === 'scores.effort' || scopedSection.startsWith('scores.effort.')) {
        // Scores stay so the assessor can revise them. BPO and the other approvals stay.
        caseDoc.effortCertified = false;
        caseDoc.assessmentRework = 'effort';
        caseDoc.set('effortScore', undefined);
        caseDoc.set('priorityScore', undefined);
        caseDoc.set('band', undefined);
        caseDoc.set('globalRank', undefined);
        caseDoc.set('decidedAt', undefined);
        caseDoc.decisionReason = undefined;
        caseDoc.status = 'Gate 2 Assessment';
        return reopen;
    }

    if (scopedSection.startsWith('scores.value.')) {
        caseDoc.valueCertified = false;
        caseDoc.set('priorityScore', undefined);
        caseDoc.set('band', undefined);
        caseDoc.set('globalRank', undefined);
        caseDoc.set('decidedAt', undefined);
        caseDoc.decisionReason = undefined;
        caseDoc.status = 'Gate 2 Validation';
        return reopen;
    }

    return reopen;
}

/**
 * Send-back / CIO rework: reverse downstream state and reopen the producer task.
 * Early send-back uses Resubmission. The acting Gate 1 task stays closed until resubmit.
 */
async function openScopedRework(caseDoc, scopedSection, { reason } = {}) {
    const reopen = applyScopedReworkState(caseDoc, scopedSection);

    if (reopen.kind === 'resubmission') {
        if (caseDoc.resubmission) caseDoc.resubmission.reason = reason || '';
        await pauseDownstreamTasks(caseDoc);
        await caseDoc.save();
        const created = await syncOpenTasks(caseDoc);
        try {
            const { findUserById } = require('./roleHolderService');
            const requesterId = caseDoc.requester?._id || caseDoc.requester;
            const requester = await findUserById(requesterId);
            if (requester) {
                await notifyUsers({
                    organization: caseDoc.organization,
                    recipients: [requester],
                    type: 'CASE_RESUBMISSION',
                    caseDoc,
                    extra: {
                        reason,
                        scopedSection,
                        scopedLabel: SECTION_LABELS[scopedSection]
                    }
                });
            }
        } catch (err) {
            logger.warn({ err: err?.message || err }, 'Resubmission notify failed');
        }
        return { caseDoc, reopenedTask: null, kind: 'resubmission', createdTasks: created };
    }

    await cancelOpenTasks(caseDoc, { types: ['CIO_DECISION', reopen.type] });
    await caseDoc.save();

    const assignee = await findLastCompleter(caseDoc, reopen.type);
    const reopenedTask = await createTask(caseDoc, reopen.type, {
        assignee: assignee || null,
        scopedSection,
        scopedLabel: SECTION_LABELS[scopedSection],
        reason
    });

    // Ensure parallel assessment siblings still appear when needed.
    const created = await syncOpenTasks(caseDoc);
    return {
        caseDoc,
        reopenedTask,
        kind: 'task',
        createdTasks: created.filter((t) => String(t._id) !== String(reopenedTask._id))
    };
}

const EFFORT_REVISABLE_STATUSES = new Set(['Gate 2 Validation', 'CIO Review']);

/**
 * Why an Effort Validator cannot pull certified effort scores back.
 * Empty string means the revision is allowed.
 */
function effortRevisionBlockReason(caseDoc) {
    if (!caseDoc?.effortScores) return 'No effort scores to revise';
    if (!caseDoc.effortCertified) return 'Effort scores are not certified';
    if (caseDoc.decidedAt || caseDoc.status === 'Approved' || caseDoc.status === 'Rejected') {
        return 'Effort scores cannot be revised after the CIO decision';
    }
    if (!EFFORT_REVISABLE_STATUSES.has(caseDoc.status)) {
        return 'Effort scores can be revised only during Gate 2 validation or CIO review';
    }
    return '';
}

/**
 * Uncertify effort and drop the CIO step that sits on top of it.
 * The entered scores stay so the validator can change them.
 * Financial and value certifications stay; they are parallel, not later approvals.
 */
function applyEffortRevisionState(caseDoc) {
    const block = effortRevisionBlockReason(caseDoc);
    if (block) {
        const err = new Error(block);
        err.status = 400;
        throw err;
    }
    const withdrewCio = caseDoc.status === 'CIO Review';
    caseDoc.effortCertified = false;
    caseDoc.set('effortScore', undefined);
    caseDoc.set('priorityScore', undefined);
    caseDoc.set('band', undefined);
    caseDoc.set('globalRank', undefined);
    caseDoc.set('decidedAt', undefined);
    caseDoc.decisionReason = undefined;
    caseDoc.status = 'Gate 2 Validation';
    return { withdrewCio };
}

/**
 * Reopen effort validation for the acting Effort Validator and cancel an open CIO decision.
 */
async function reopenEffortValidation(caseDoc, { actorId, reason } = {}) {
    const block = effortRevisionBlockReason(caseDoc);
    if (block) {
        const err = new Error(block);
        err.status = 400;
        throw err;
    }

    const open = await CaseTask.find({
        case: caseDoc._id,
        organization: caseDoc.organization,
        status: 'Open'
    });
    if (open.some((task) => task.type === 'EFFORT_VALIDATION')) {
        const err = new Error('Effort validation is already open');
        err.status = 400;
        throw err;
    }

    const { withdrewCio } = applyEffortRevisionState(caseDoc);

    for (const task of open) {
        if (task.type !== 'CIO_DECISION') continue;
        task.status = 'Cancelled';
        task.completedAt = new Date();
        task.reason = reason || task.reason;
        await task.save();
    }

    await caseDoc.save();

    const reopenedTask = await createTask(caseDoc, 'EFFORT_VALIDATION', {
        assignee: actorId || null,
        reason
    });
    const created = await syncOpenTasks(caseDoc);

    if (withdrewCio) {
        setImmediate(async () => {
            try {
                const holders = await findRoleHolders(caseDoc.organization, 'Cio');
                const recipients = holders.filter((user) => String(user._id) !== String(actorId));
                if (!recipients.length) return;
                await notifyUsers({
                    organization: caseDoc.organization,
                    recipients,
                    type: 'CASE_REWORK',
                    caseDoc,
                    extra: {
                        reason,
                        scopedLabel: 'Effort scores reopened before the CIO decision'
                    }
                });
            } catch (err) {
                logger.warn({ err: err?.message || err }, 'Effort revision CIO notify failed');
            }
        });
    }

    return {
        caseDoc,
        reopenedTask,
        createdTasks: created.filter((task) => String(task._id) !== String(reopenedTask._id)),
        withdrewCio
    };
}

async function hasApprovedSolutionClearance(caseDoc) {
    const prior = await CaseTask.exists({
        case: caseDoc._id,
        organization: caseDoc.organization,
        type: 'SOLUTION_CLEARANCE',
        status: 'Completed',
        outcome: 'Approved'
    });
    return Boolean(prior);
}

/**
 * Requester finished editing a Resubmission.
 * A prior Solution Clearance approval is kept. Otherwise a clearance send-back returns there.
 * Gate 1 work that is still open, or was sent back, is opened before Gate 2.
 */
async function resumeAfterResubmission(caseDoc) {
    const section = caseDoc.resubmission?.scopedSection || '';
    const requested = caseDoc.resubmission?.returnTo || 'Gate 1 Validation';
    const alreadyCleared = await hasApprovedSolutionClearance(caseDoc);
    const options = await loadWorkflowOptions(caseDoc.organization, caseDoc);
    const clearanceSkipped = isSkipped(options, 'SOLUTION_CLEARANCE');
    const target = alreadyCleared || clearanceSkipped ? 'Gate 1 Validation' : requested;
    caseDoc.set('resubmission', undefined);
    caseDoc.status = target;

    if (target === 'Gate 1 Validation' && section.startsWith('gate1.')) {
        const key = section.split('.')[1];
        const current = caseDoc.gate1Certified?.toObject?.() || caseDoc.gate1Certified || {};
        caseDoc.gate1Certified = {
            r1a: false,
            r1b: false,
            r2: false,
            ...current,
            [key]: false
        };
    }

    await caseDoc.save();

    if (target === 'Solution Clearance') {
        const openClearance = await CaseTask.findOne({
            case: caseDoc._id,
            organization: caseDoc.organization,
            type: 'SOLUTION_CLEARANCE',
            status: 'Open'
        });
        if (!openClearance) await createTask(caseDoc, 'SOLUTION_CLEARANCE');
        return caseDoc;
    }

    await reconcileCase(caseDoc);
    return caseDoc;
}

/**
 * First step after a request is submitted. Normally it waits for Solution
 * Clearance; when that gate is turned off it goes straight on to Gate 1.
 */
async function startCaseWorkflow(caseDoc) {
    const options = await loadWorkflowOptions(caseDoc.organization, caseDoc);
    if (isSkipped(options, 'SOLUTION_CLEARANCE')) {
        caseDoc.status = 'Gate 1 Validation';
        await reconcileCase(caseDoc);
        return;
    }
    caseDoc.status = 'Solution Clearance';
    await caseDoc.save();
    await createTask(caseDoc, 'SOLUTION_CLEARANCE');
}

async function reconcileCase(caseDoc) {
    const options = await loadWorkflowOptions(caseDoc.organization, caseDoc);
    for (let i = 0; i < 4; i += 1) {
        const next = advanceStatus(caseDoc, options);
        if (next === caseDoc.status) break;
        caseDoc.status = next;
    }
    await caseDoc.save();
    const created = await syncOpenTasks(caseDoc, options);
    return { caseDoc, created };
}

module.exports = {
    SECTION_BLOCKS_TASK,
    SECTION_OWNER,
    SECTION_LABELS,
    SECTION_REOPEN,
    financialValidationRequired,
    pendingGate1TaskTypes,
    derivedOpenTaskTypes,
    advanceStatus,
    createTask,
    syncOpenTasks,
    cancelOpenTasks,
    findLastCompleter,
    applyScopedReworkState,
    openScopedRework,
    resumeAfterResubmission,
    effortRevisionBlockReason,
    applyEffortRevisionState,
    reopenEffortValidation,
    reconcileCase,
    startCaseWorkflow,
    notifyTaskOpened,
    loadWorkflowOptions
};
