/**
 * Dual-channel notifications: persist in-app rows and optionally email.
 * Org NotificationTemplateSet overrides built-in copy when present.
 */

const Notification = require('../models/Notification');
const EmailService = require('./EmailService');
const { sanitizePlainText } = require('../utils/sanitizeInitiativeForm');
const { BUILTIN_FNS, applyPlaceholders, renderNotificationEmailHtml } = require('./notificationCopy');
const { getNotificationTemplateMap } = require('./notificationTemplateService');
const { recordAudit } = require('./auditLogger');
const { AUDIT_ACTIONS } = require('../utils/auditActions');
const { logger } = require('../lib/logger');

const EMAIL_OUTCOME = {
    sent: 'Email sent',
    failed: 'Email failed',
    disabled: 'Email turned off',
    no_address: 'No email address on file'
};

/** Task notifications the requester cannot act on (self-evaluation is blocked). */
const TASK_NOTIFICATION_TYPES = new Set([
    'TASK_ASSIGNED',
    'TASK_REMINDER',
    'TASK_OVERDUE',
    'TASK_REASSIGNED'
]);

function formatDue(dueAt) {
    if (!dueAt) return 'TBD';
    try {
        return new Date(dueAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    } catch {
        return 'TBD';
    }
}

function portalBaseUrl() {
    return (process.env.FRONTEND_URL).replace(/\/$/, '');
}

function buildPortalUrl(caseDoc, task) {
    const base = portalBaseUrl();
    const caseId = caseDoc?.caseId ? String(caseDoc.caseId).trim() : '';
    if (!caseId) return `${base}/`;
    const path = `${base}/cases/${encodeURIComponent(caseId)}`;
    const taskId = task?._id ? String(task._id) : '';
    return taskId ? `${path}?task=${encodeURIComponent(taskId)}` : path;
}

const TASK_TYPE_LABELS = {
    SOLUTION_CLEARANCE: 'Solution clearance',
    GATE1_REGULATORY: 'Gate 1 regulatory',
    GATE1_RISK: 'Gate 1 risk',
    GATE1_STRATEGY: 'Gate 1 strategy',
    BPO_ASSESSMENT: 'BPO assessment',
    EFFORT_ASSESSMENT: 'Effort assessment',
    FINANCIAL_VALIDATION: 'Financial validation',
    VALUE_VALIDATION: 'Value validation',
    EFFORT_VALIDATION: 'Effort validation',
    CIO_DECISION: 'CIO decision',
    REWORK: 'Rework'
};

function taskTypeLabel(value) {
    const raw = sanitizePlainText(value, 80) || 'Task';
    return TASK_TYPE_LABELS[raw] || raw.replace(/_/g, ' ');
}

function buildContext(payload = {}) {
    return {
        caseId: sanitizePlainText(payload.caseId, 32) || 'case',
        title: sanitizePlainText(payload.title, 200) || '',
        taskType: taskTypeLabel(payload.taskType),
        dueAtLabel: formatDue(payload.dueAt),
        reason: sanitizePlainText(payload.reason, 500) || '',
        status: sanitizePlainText(payload.status, 40) || '',
        scopedLabel: sanitizePlainText(payload.scopedLabel, 200) || '',
        portalUrl: sanitizePlainText(payload.portalUrl, 500) || ''
    };
}

function requesterIdFromCase(caseDoc) {
    const requester = caseDoc?.requester;
    return String(requester?._id || requester || '');
}

function recipientUserId(user) {
    return String(user?._id || user?.id || '');
}

/**
 * Requesters must still get submit / rework / decision mail, but not
 * evaluation-task noise on cases they created.
 */
function filterTaskRecipients(type, recipients, caseDoc) {
    if (!Array.isArray(recipients) || recipients.length === 0) return [];
    if (!TASK_NOTIFICATION_TYPES.has(type)) return recipients;
    const requesterId = requesterIdFromCase(caseDoc);
    if (!requesterId) return recipients;
    return recipients.filter((user) => recipientUserId(user) !== requesterId);
}

function recipientName(user) {
    const name = [user?.firstName, user?.lastName]
        .map((part) => (typeof part === 'string' ? part.trim() : ''))
        .filter(Boolean)
        .join(' ');
    return name || (user?.username || '').trim() || (user?.email || '').trim() || 'a recipient';
}

/**
 * One audit row per recipient. The case timeline reads the same row.
 * Success means the email was delivered. A failed send, a missing address,
 * or email turned off is a failure, even when the in-app notice was created.
 */
function notificationAudit({ organization, caseDoc, task, type, recipient, copy, emailStatus, inAppCreated = false }) {
    const name = recipientName(recipient);
    const email = typeof recipient?.email === 'string' ? recipient.email.trim() : '';
    const who = email && email !== name ? `${name} (${email})` : name;
    const outcome = EMAIL_OUTCOME[emailStatus] || 'Email failed';
    const subject = copy?.subject || copy?.title || type || 'Notification';
    const failed = emailStatus !== 'sent';
    const inAppNote = failed && inAppCreated ? ' The in-app notification was still delivered.' : '';
    const caseId = caseDoc?.caseId ? String(caseDoc.caseId) : '';
    return {
        action: AUDIT_ACTIONS.CASE_NOTIFICATION_SENT,
        status: failed ? 'failure' : 'success',
        organization: organization || caseDoc?.organization || null,
        target: {
            type: 'Case',
            id: caseDoc?._id || '',
            label: caseId
        },
        description: `Notification to ${who}. ${subject}. ${outcome}.${inAppNote}`,
        metadata: {
            caseId,
            notificationType: type || '',
            recipientName: name,
            recipientEmail: email,
            recipientUserId: recipientUserId(recipient),
            subject,
            title: copy?.title || '',
            body: copy?.body || '',
            emailStatus: emailStatus || '',
            inAppCreated: Boolean(inAppCreated),
            taskType: task?.type || ''
        }
    };
}

function writeNotificationAudit(payload) {
    if (!payload?.caseDoc?._id && !payload?.caseDoc?.caseId) return;
    recordAudit(notificationAudit(payload));
}

function resolveCopy(type, ctx, orgRow) {
    if (orgRow) {
        return {
            title: sanitizePlainText(applyPlaceholders(orgRow.title, ctx), 200),
            body: sanitizePlainText(applyPlaceholders(orgRow.body, ctx), 2000),
            subject: sanitizePlainText(applyPlaceholders(orgRow.subject, ctx), 200),
            emailEnabled: orgRow.emailEnabled !== false
        };
    }
    const builtin = BUILTIN_FNS[type];
    if (!builtin) return null;
    return {
        title: sanitizePlainText(builtin.title(ctx), 200),
        body: sanitizePlainText(builtin.body(ctx), 2000),
        subject: sanitizePlainText(builtin.subject(ctx), 200),
        emailEnabled: true
    };
}

/**
 * @param {object} opts
 */
async function notifyUsers(opts) {
    const {
        organization,
        recipients,
        type,
        caseDoc,
        task,
        extra = {},
        sendEmail = true
    } = opts;

    const deliverTo = filterTaskRecipients(type, recipients, caseDoc);
    if (deliverTo.length === 0) return [];

    let orgMap = {};
    try {
        orgMap = await getNotificationTemplateMap(organization);
    } catch (err) {
        logger.warn({ err: err?.message || err }, 'Failed to load notification templates; using builtins');
    }

    const ctx = buildContext({
        caseId: caseDoc?.caseId || extra.caseId,
        title: caseDoc?.title || extra.title,
        taskType: task?.type || extra.taskType,
        dueAt: task?.dueAt || extra.dueAt,
        reason: extra.reason,
        status: caseDoc?.status || extra.status,
        scopedLabel: task?.scopedLabel || extra.scopedLabel,
        portalUrl: extra.portalUrl || buildPortalUrl(caseDoc, task)
    });

    const copy = resolveCopy(type, ctx, orgMap[type]);
    if (!copy) {
        logger.warn({ type }, 'Unknown notification type');
        return [];
    }

    const created = [];

    for (const recipient of deliverTo) {
        if (!recipient?._id) continue;
        try {
            const doc = await Notification.create({
                organization,
                recipient: recipient._id,
                case: caseDoc?._id || null,
                caseId: ctx.caseId,
                caseTitle: ctx.title || '',
                taskType: ctx.taskType || '',
                task: task?._id || null,
                type,
                title: copy.title,
                body: copy.body
            });

            // Read by callers that report delivery back to the user (not stored).
            doc.emailStatus = !(sendEmail && copy.emailEnabled)
                ? 'disabled'
                : !recipient.email
                    ? 'no_address'
                    : 'failed';
            if (sendEmail && copy.emailEnabled && recipient.email) {
                try {
                    await EmailService.sendTransactional({
                        to: recipient.email,
                        subject: copy.subject,
                        htmlBody: renderNotificationEmailHtml(copy.body, ctx.portalUrl)
                    });
                    doc.emailStatus = 'sent';
                    doc.emailSentAt = new Date();
                    await doc.save();
                } catch (emailErr) {
                    logger.warn({ err: emailErr?.message || emailErr, to: recipient.email }, 'Notification email failed');
                }
            }
            created.push(doc);
            writeNotificationAudit({
                organization,
                caseDoc,
                task,
                type,
                recipient,
                copy,
                emailStatus: doc.emailStatus,
                inAppCreated: true
            });
        } catch (err) {
            logger.error({ err: err?.message || err, type, recipient: recipient._id }, 'Failed to create notification');
            writeNotificationAudit({
                organization,
                caseDoc,
                task,
                type,
                recipient,
                copy,
                emailStatus: 'failed',
                inAppCreated: false
            });
        }
    }

    return created;
}

module.exports = {
    notifyUsers,
    notificationAudit,
    TEMPLATES: BUILTIN_FNS,
    buildContext,
    buildPortalUrl,
    filterTaskRecipients,
    TASK_NOTIFICATION_TYPES
};
