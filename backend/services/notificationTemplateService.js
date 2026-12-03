const NotificationTemplateSet = require('../models/NotificationTemplateSet');
const { NOTIFICATION_TYPES } = require('../models/Notification');
const { builtinAsEditableRows, applyPlaceholders, PORTAL_LINK_SUFFIX } = require('./notificationCopy');

/** Stored org templates at a lower revision are replaced with the current project-name copy. */
const PROJECT_NAME_COPY_REVISION = 1;
const { sanitizePlainText } = require('../utils/sanitizeInitiativeForm');

function upgradeCaseDecidedTemplate(doc) {
    const row = (doc.templates || []).find((item) => item.type === 'CASE_DECIDED');
    if (!row || typeof row.body !== 'string' || row.body.includes('{{title}}')) return false;
    if (!row.body.includes('{{caseId}}')) return false;
    row.body = row.body.replace('{{caseId}}', '{{caseId}} — {{title}}');
    return true;
}

function upgradeProjectNameCopy(doc) {
    if ((doc.copyRevision || 0) >= PROJECT_NAME_COPY_REVISION) return false;
    const emailEnabled = new Map(
        (doc.templates || []).map((row) => [row.type, row.emailEnabled !== false])
    );
    doc.templates = builtinAsEditableRows(NOTIFICATION_TYPES).map((row) => ({
        ...row,
        emailEnabled: emailEnabled.has(row.type) ? emailEnabled.get(row.type) : row.emailEnabled
    }));
    doc.copyRevision = PROJECT_NAME_COPY_REVISION;
    return true;
}

function upgradePortalLinkTemplates(doc) {
    let changed = false;
    for (const row of doc.templates || []) {
        if (typeof row.body !== 'string' || row.body.includes('{{portalUrl}}')) continue;
        if (row.body.length + PORTAL_LINK_SUFFIX.length > 2000) continue;
        row.body = `${row.body}${PORTAL_LINK_SUFFIX}`;
        changed = true;
    }
    return changed;
}

async function ensureNotificationTemplates(organizationId, userId = null) {
    let doc = await NotificationTemplateSet.findOne({ organization: organizationId });
    if (doc) {
        const renamed = upgradeProjectNameCopy(doc);
        const decided = renamed ? false : upgradeCaseDecidedTemplate(doc);
        const portal = renamed ? false : upgradePortalLinkTemplates(doc);
        if (renamed || decided || portal) {
            await doc.save();
        }
        return doc;
    }
    try {
        doc = await NotificationTemplateSet.create({
            organization: organizationId,
            templates: builtinAsEditableRows(NOTIFICATION_TYPES),
            copyRevision: PROJECT_NAME_COPY_REVISION,
            updatedBy: userId || undefined
        });
    } catch (err) {
        if (err?.code === 11000) {
            return NotificationTemplateSet.findOne({ organization: organizationId });
        }
        throw err;
    }
    return doc;
}

async function getNotificationTemplateMap(organizationId) {
    const doc = await ensureNotificationTemplates(organizationId);
    const map = {};
    (doc.templates || []).forEach((row) => {
        map[row.type] = row;
    });
    return map;
}

function sanitizeTemplatePayload(raw) {
    if (!Array.isArray(raw)) {
        const err = new Error('templates must be an array');
        err.status = 400;
        throw err;
    }
    const defaults = builtinAsEditableRows(NOTIFICATION_TYPES);
    const byType = new Map();
    for (const item of raw) {
        const type = typeof item?.type === 'string' ? item.type.trim() : '';
        if (!NOTIFICATION_TYPES.includes(type)) {
            const err = new Error(`Unknown notification type: ${type}`);
            err.status = 400;
            throw err;
        }
        byType.set(type, {
            type,
            subject: sanitizePlainText(item.subject, 200) || `[Mosaic] ${type}`,
            title: sanitizePlainText(item.title, 200) || type,
            body: sanitizePlainText(item.body, 2000) || '{{caseId}}',
            emailEnabled: item.emailEnabled !== false
        });
    }
    return NOTIFICATION_TYPES.map((type) => byType.get(type) || defaults.find((r) => r.type === type));
}

async function updateNotificationTemplates(organizationId, payload, userId) {
    const doc = await ensureNotificationTemplates(organizationId, userId);
    doc.templates = sanitizeTemplatePayload(payload?.templates);
    doc.updatedBy = userId || doc.updatedBy;
    await doc.save();
    return doc;
}

module.exports = {
    builtinAsEditableRows,
    applyPlaceholders,
    ensureNotificationTemplates,
    getNotificationTemplateMap,
    updateNotificationTemplates,
    sanitizeTemplatePayload,
    upgradeCaseDecidedTemplate,
    upgradePortalLinkTemplates,
    upgradeProjectNameCopy,
    PROJECT_NAME_COPY_REVISION
};
