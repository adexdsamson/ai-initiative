/**
 * Plain-language activity timeline for one case.
 *
 * Built from records the case already keeps, so nothing new has to be written when a
 * case moves:
 *   - case fields   (created, decision, redirect, admission)
 *   - case tasks    (opened, completed, approved, sent back, rejected, redirected)
 *   - audit entries (submit / resubmit, reassignments, effort revisions, and which
 *                    section a send-back was about)
 * `buildCaseTimeline` is pure; `loadCaseTimeline` gathers the records.
 */

const CaseTask = require('../models/CaseTask');
const AuditLog = require('../models/AuditLog');
const User = require('../models/User');
const { AUDIT_ACTIONS } = require('../utils/auditActions');
const { SECTION_LABELS } = require('./caseWorkflow');
const { resubmissionChangeDetail } = require('../utils/intakeFieldChanges');
const { logger } = require('../lib/logger');

const TASK_LABELS = {
    SOLUTION_CLEARANCE: 'Solution Clearance review',
    GATE1_REGULATORY: 'Gate 1 regulatory review',
    GATE1_RISK: 'Gate 1 risk review',
    GATE1_STRATEGY: 'Gate 1 strategy review',
    BPO_ASSESSMENT: 'BPO assessment',
    EFFORT_ASSESSMENT: 'Effort assessment',
    FINANCIAL_VALIDATION: 'Financial validation',
    VALUE_VALIDATION: 'Value validation',
    EFFORT_VALIDATION: 'Effort validation',
    CIO_DECISION: 'CIO decision',
    REWORK: 'Requester changes'
};

/**
 * Real-world order when two events cannot be separated by the clock.
 * A later second always wins. Inside one second, a submission is ordered before the task it
 * opens: the task is created first and the audit row is written a moment later, so the raw
 * milliseconds put the submission on top.
 */
const ORDER = { created: 0, submitted: 1, finished: 2, admission: 3, assigned: 4, notified: 5 };

const EMAIL_OUTCOME = {
    sent: 'Email sent',
    failed: 'Email failed',
    disabled: 'Email turned off',
    no_address: 'No email address on file'
};

function timeOf(value) {
    const time = value ? new Date(value).getTime() : 0;
    return Number.isNaN(time) ? 0 : time;
}

/** Creation time, then completion time, then id. The id follows insert order, not the type name. */
function compareTasks(a, b) {
    const opened = timeOf(a.createdAt || a.assignedAt) - timeOf(b.createdAt || b.assignedAt);
    if (opened) return opened;
    const finished = timeOf(a.completedAt) - timeOf(b.completedAt);
    if (finished) return finished;
    return String(a._id || '').localeCompare(String(b._id || ''));
}

function taskLabel(type) {
    if (TASK_LABELS[type]) return TASK_LABELS[type];
    const words = String(type || 'Task').toLowerCase().replace(/_/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
}

function idOf(value) {
    if (!value) return '';
    if (typeof value === 'object' && value._id) return String(value._id);
    return String(value);
}

function nameFromUser(user) {
    if (!user || typeof user !== 'object') return '';
    const full = [user.firstName, user.lastName]
        .map((part) => (typeof part === 'string' ? part.trim() : ''))
        .filter(Boolean)
        .join(' ');
    return full || (user.username || '').trim() || (user.email || '').trim();
}

function clean(text) {
    return typeof text === 'string' ? text.trim() : '';
}

/**
 * @param {object} input
 * @param {object} input.caseDoc  plain case
 * @param {object[]} input.tasks  plain tasks (completedBy / assignee may be populated)
 * @param {object[]} [input.auditEntries] ascending by time, successful entries only
 * @param {Map<string,string>} [input.people] user id -> display name
 * @returns {Array<{ key, at, kind, title, actor, scope, detail }>} newest first
 */
function buildCaseTimeline({ caseDoc, tasks = [], auditEntries = [], people = new Map() }) {
    const events = [];
    tasks = [...tasks].sort(compareTasks);

    const nameOf = (person) => nameFromUser(person) || people.get(idOf(person)) || '';
    const add = ({ at, order, key, kind, title, actor = '', scope = '', detail = '' }) => {
        const when = at ? new Date(at) : null;
        if (!when || Number.isNaN(when.getTime())) return;
        events.push({ at: when, order, key, kind, title, actor, scope, detail });
    };

    const requesterName = nameOf(caseDoc.requester);
    const imported = caseDoc.source === 'bulk-import';

    // --- Case created -------------------------------------------------------
    add({
        at: caseDoc.createdAt,
        order: ORDER.created,
        key: 'created',
        kind: 'created',
        title: imported ? 'Imported from a bulk upload' : 'Draft created',
        actor: imported ? '' : requesterName
    });

    // --- Submitted / resubmitted -------------------------------------------
    const submissions = auditEntries.filter((e) => e.action === AUDIT_ACTIONS.CASE_SUBMITTED);
    if (submissions.length) {
        submissions.forEach((entry, index) => {
            const changes = index === 0 ? '' : resubmissionChangeDetail(entry.metadata);
            // The first audit row is written after the confirmation email, so its clock can
            // sit a second behind the task it opened. The case's submittedAt is the real moment.
            const filedAt = index === 0 ? caseDoc.submittedAt : null;
            const filed = filedAt ? new Date(filedAt) : null;
            const audited = entry.timestamp ? new Date(entry.timestamp) : null;
            const at = filed && audited && !Number.isNaN(filed.getTime()) && filed < audited
                ? filed
                : entry.timestamp;
            add({
                at,
                order: ORDER.submitted,
                key: `submitted:${index}`,
                kind: index === 0 ? 'submitted' : 'resubmitted',
                title: index === 0 ? 'Request submitted' : 'Resubmitted after changes',
                actor: requesterName,
                detail: changes
            });
        });
    } else if (caseDoc.submittedAt && !imported) {
        add({
            at: caseDoc.submittedAt,
            order: ORDER.submitted,
            key: 'submitted:0',
            kind: 'submitted',
            title: 'Request submitted',
            actor: requesterName
        });
    }

    // Which section each send-back was about, keyed by the task that sent it back.
    const reworkByTask = new Map();
    for (const entry of auditEntries) {
        if (entry.action !== AUDIT_ACTIONS.CASE_REWORK_REQUESTED) continue;
        const taskId = idOf(entry.metadata?.taskId);
        if (taskId) reworkByTask.set(taskId, entry.metadata || {});
    }

    // Tasks that were handed to someone else: their original "assigned to" line must not
    // name whoever holds them now.
    const reassignedTaskIds = new Set(
        auditEntries
            .filter((e) => e.action === AUDIT_ACTIONS.CASE_TASK_REASSIGNED)
            .map((e) => idOf(e.metadata?.taskId))
            .filter(Boolean)
    );

    // --- Tasks --------------------------------------------------------------
    for (const task of tasks) {
        // Cancelled tasks are housekeeping (paused or replaced); the replacement shows up itself.
        if (task.status === 'Cancelled') continue;

        const id = idOf(task);
        const label = taskLabel(task.type);
        const assignee = reassignedTaskIds.has(id) ? '' : nameOf(task.assignee);

        // The requester's own rework task: the send-back event already says changes were
        // asked for, so only show it once the requester has actually returned them.
        if (task.type === 'REWORK') {
            if (task.status === 'Completed' && task.outcome === 'Approved' && task.completedAt) {
                add({
                    at: task.completedAt,
                    order: ORDER.finished,
                    key: `${id}:done`,
                    kind: 'resubmitted',
                    title: 'Requester returned the changes',
                    actor: nameOf(task.completedBy) || requesterName,
                    scope: (task.scopedSection && SECTION_LABELS[task.scopedSection]) || task.scopedLabel || '',
                    detail: clean(task.reason)
                });
            }
            continue;
        }

        const reopened = Boolean(task.scopedLabel);
        add({
            // createdAt is when it really opened; resetting the SLA on reassignment moves assignedAt.
            at: task.createdAt || task.assignedAt,
            order: ORDER.assigned,
            key: `${id}:assigned`,
            kind: 'assigned',
            title: reopened
                ? `${label} reopened${assignee ? ` for ${assignee}` : ''}`
                : assignee
                    ? `${label} assigned to ${assignee}`
                    : `${label} opened`,
            scope: reopened ? task.scopedLabel : ''
        });

        if (task.status === 'Open' || !task.completedAt) continue;

        const actor = nameOf(task.completedBy);
        const reason = clean(task.reason);
        const base = { at: task.completedAt, order: ORDER.finished, key: `${id}:done`, actor };

        if (task.status === 'Reworked' || task.outcome === 'Sent back') {
            const section = reworkByTask.get(id)?.scopedSection;
            add({
                ...base,
                kind: 'sent_back',
                title: `${label} sent the request back`,
                scope: (section && SECTION_LABELS[section]) || '',
                detail: reason
            });
        } else if (task.outcome === 'Rejected') {
            add({ ...base, kind: 'rejected', title: 'Request rejected', detail: reason });
        } else if (task.outcome === 'Redirected') {
            const reference = clean(caseDoc.redirect?.solutionReference);
            add({
                ...base,
                kind: 'redirected',
                title: 'Redirected to an existing solution',
                scope: reference ? `Reference: ${reference}` : '',
                detail: reason
            });
        } else if (task.outcome === 'Approved') {
            add({
                ...base,
                kind: 'approved',
                title: task.type === 'CIO_DECISION' ? 'Request approved' : `${label} approved`,
                detail: reason
            });
        } else {
            add({ ...base, kind: 'completed', title: `${label} completed`, detail: reason });
        }
    }

    // --- Reassignments and effort revisions (audit only) --------------------
    for (const entry of auditEntries) {
        const meta = entry.metadata || {};
        const actor = nameOf(entry.actor?.user) || clean(entry.actor?.username) || clean(entry.actor?.email);
        if (entry.action === AUDIT_ACTIONS.CASE_TASK_REASSIGNED) {
            // The user record is preferred; the name written on the audit entry covers a
            // person who can no longer be looked up.
            const assignee =
                people.get(idOf(meta.assigneeUserId))
                || clean(meta.assigneeName)
                || clean(meta.assigneeEmail)
                || 'another reviewer';
            add({
                at: entry.timestamp,
                order: ORDER.assigned,
                key: `reassigned:${idOf(entry._id) || entry.timestamp}`,
                kind: 'reassigned',
                title: `${taskLabel(meta.taskType)} reassigned to ${assignee}`,
                actor,
                scope: [
                    clean(meta.previousAssigneeName) || clean(meta.previousAssigneeEmail)
                        ? `From ${clean(meta.previousAssigneeName) || clean(meta.previousAssigneeEmail)}`
                        : '',
                    meta.resetSla === true ? 'SLA clock restarted' : ''
                ].filter(Boolean).join(' · '),
                detail: clean(meta.reason)
            });
        } else if (entry.action === AUDIT_ACTIONS.CASE_SUSPENDED) {
            add({
                at: entry.timestamp,
                order: ORDER.finished,
                key: `suspended:${idOf(entry._id) || entry.timestamp}`,
                kind: 'suspended',
                title: 'Request suspended',
                actor,
                scope: clean(meta.fromStatus) ? `Paused at: ${clean(meta.fromStatus)}` : ''
            });
        } else if (entry.action === AUDIT_ACTIONS.CASE_RESUMED) {
            add({
                at: entry.timestamp,
                order: ORDER.finished,
                key: `resumed:${idOf(entry._id) || entry.timestamp}`,
                kind: 'resumed',
                title: 'Request resumed',
                actor,
                scope: clean(meta.toStatus) ? `Back to: ${clean(meta.toStatus)}` : ''
            });
        } else if (entry.action === AUDIT_ACTIONS.CASE_NOTIFICATION_SENT) {
            const who = clean(meta.recipientName) || clean(meta.recipientEmail) || 'a recipient';
            const failed = meta.emailStatus !== 'sent';
            // Older rows omit the flag. The in-app notice is written before the email attempt,
            // so a missing flag still means the notice was delivered.
            const inAppDelivered = meta.inAppCreated !== false;
            const outcome = EMAIL_OUTCOME[meta.emailStatus] || 'Email failed';
            add({
                at: entry.timestamp,
                order: ORDER.notified,
                key: `notify:${idOf(entry._id) || entry.timestamp}`,
                kind: failed ? 'notification_failed' : 'notification',
                title: failed
                    ? (inAppDelivered ? `Email to ${who} was not sent` : `Notification to ${who} was not sent`)
                    : `Notification sent to ${who}`,
                scope: clean(meta.subject) || clean(meta.title),
                detail: [
                    failed && inAppDelivered ? 'The in-app notification was still delivered.' : '',
                    outcome,
                    clean(meta.body)
                ].filter(Boolean).join('\n')
            });
        } else if (
            entry.action === AUDIT_ACTIONS.CASE_REWORK_REQUESTED
            && meta.kind === 'effort_revision'
        ) {
            add({
                at: entry.timestamp,
                order: ORDER.finished,
                key: `effort:${idOf(entry._id) || entry.timestamp}`,
                kind: 'reopened',
                title: 'Effort scores reopened for revision',
                actor,
                detail: clean(meta.reason)
            });
        }
    }

    // --- Outcomes recorded on the case itself, for cases without the matching task ---
    const hasDecisionTask = tasks.some(
        (t) => t.type === 'CIO_DECISION' && ['Approved', 'Rejected'].includes(t.outcome) && t.completedAt
    );
    if (caseDoc.decidedAt && !hasDecisionTask) {
        const rejected = caseDoc.status === 'Rejected';
        add({
            at: caseDoc.decidedAt,
            order: ORDER.finished,
            key: 'decision',
            kind: rejected ? 'rejected' : 'approved',
            title: rejected ? 'Request rejected' : 'Request approved',
            detail: clean(caseDoc.decisionReason)
        });
    }

    const hasRedirectTask = tasks.some((t) => t.outcome === 'Redirected' && t.completedAt);
    if (caseDoc.redirect?.redirectedAt && !hasRedirectTask) {
        const reference = clean(caseDoc.redirect.solutionReference);
        add({
            at: caseDoc.redirect.redirectedAt,
            order: ORDER.finished,
            key: 'redirect',
            kind: 'redirected',
            title: 'Redirected to an existing solution',
            actor: nameOf(caseDoc.redirect.redirectedBy),
            scope: reference ? `Reference: ${reference}` : '',
            detail: clean(caseDoc.redirect.reason)
        });
    }

    const admission = caseDoc.admission || {};
    if (admission.admittedAt) {
        add({
            at: admission.admittedAt,
            order: ORDER.admission,
            key: 'admitted',
            kind: 'admitted',
            title: 'Request admitted',
            actor: nameOf(admission.admittedBy),
            scope: admission.rankAtAdmission ? `Rank at admission: ${admission.rankAtAdmission}` : ''
        });
    }
    if (admission.deprioritizedAt) {
        add({
            at: admission.deprioritizedAt,
            order: ORDER.admission,
            key: 'deprioritized',
            kind: 'deprioritized',
            title: 'Request deprioritized',
            actor: nameOf(admission.deprioritizedBy),
            detail: clean(admission.deprioritizeReason)
        });
    }

    // Older first, then flip so the newest event is at the top.
    // A different second always decides it. Within one second, submission stays before the
    // task it opened; every other pair still follows the milliseconds.
    events.forEach((event, index) => {
        event.seq = index;
    });
    events.sort((a, b) => {
        const bySecond = Math.floor(a.at.getTime() / 1000) - Math.floor(b.at.getTime() / 1000);
        if (bySecond) return bySecond;
        const submissionAndTask = (a.order === ORDER.submitted && b.order === ORDER.assigned)
            || (a.order === ORDER.assigned && b.order === ORDER.submitted);
        if (submissionAndTask) return a.order - b.order;
        return a.at.getTime() - b.at.getTime() || a.order - b.order || a.seq - b.seq;
    });
    return events
        .reverse()
        .map(({ at, order, seq, ...event }) => ({ ...event, at: at.toISOString() }));
}

const TIMELINE_AUDIT_ACTIONS = [
    AUDIT_ACTIONS.CASE_SUBMITTED,
    AUDIT_ACTIONS.CASE_REWORK_REQUESTED,
    AUDIT_ACTIONS.CASE_TASK_REASSIGNED,
    AUDIT_ACTIONS.CASE_SUSPENDED,
    AUDIT_ACTIONS.CASE_RESUMED,
    AUDIT_ACTIONS.CASE_NOTIFICATION_SENT
];

/**
 * Gather the records for a case and build its timeline.
 * An audit read that fails only costs the audit-based events; the rest still shows.
 */
async function loadCaseTimeline(caseDoc) {
    const plainCase = typeof caseDoc.toObject === 'function' ? caseDoc.toObject() : caseDoc;
    const organization = plainCase.organization;

    const tasks = await CaseTask.find({ case: plainCase._id, organization })
        .populate('completedBy', 'firstName lastName username email')
        .populate('assignee', 'firstName lastName username email')
        .sort({ assignedAt: 1 })
        .lean();

    let auditEntries = [];
    try {
        auditEntries = await AuditLog.find({
            organization,
            'target.type': 'Case',
            'target.id': String(plainCase._id),
            // A notification that failed to send still belongs on the case history.
            $or: [
                { status: 'success', action: { $in: TIMELINE_AUDIT_ACTIONS } },
                { action: AUDIT_ACTIONS.CASE_NOTIFICATION_SENT }
            ]
        })
            .sort({ timestamp: 1 })
            .limit(500)
            .lean();
    } catch (err) {
        logger.warn({ err: err?.message || err }, 'Case timeline audit lookup failed');
    }

    // Everyone referenced by id rather than populated.
    const ids = new Set();
    const collect = (value) => {
        const id = idOf(value);
        if (id) ids.add(id);
    };
    collect(plainCase.requester);
    collect(plainCase.redirect?.redirectedBy);
    collect(plainCase.admission?.admittedBy);
    collect(plainCase.admission?.deprioritizedBy);
    for (const entry of auditEntries) {
        collect(entry.actor?.user);
        collect(entry.metadata?.assigneeUserId);
    }

    const people = new Map();
    if (ids.size) {
        try {
            const users = await User.find({ _id: { $in: [...ids] } })
                .select('firstName lastName username email')
                .lean();
            for (const user of users) people.set(String(user._id), nameFromUser(user));
        } catch (err) {
            logger.warn({ err: err?.message || err }, 'Case timeline name lookup failed');
        }
    }

    return buildCaseTimeline({ caseDoc: plainCase, tasks, auditEntries, people });
}

module.exports = { buildCaseTimeline, loadCaseTimeline, taskLabel, TASK_LABELS };
