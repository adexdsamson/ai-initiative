const RetentionPolicy = require('../models/RetentionPolicy');
const Case = require('../models/Case');
const Notification = require('../models/Notification');
const { logger } = require('../lib/logger');
const { deleteAttachmentsForCases } = require('./caseAttachmentStorage');
const { recordAudit, systemActor } = require('./auditLogger');
const { AUDIT_ACTIONS } = require('../utils/auditActions');

const RETENTION_JOB_NAME = 'retention-scheduler';

async function ensureRetentionPolicy(organizationId, userId = null) {
    let doc = await RetentionPolicy.findOne({ organization: organizationId });
    if (doc) return doc;
    try {
        doc = await RetentionPolicy.create({
            organization: organizationId,
            updatedBy: userId || undefined
        });
    } catch (err) {
        if (err?.code === 11000) {
            return RetentionPolicy.findOne({ organization: organizationId });
        }
        throw err;
    }
    return doc;
}

function clampDays(value, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.min(3650, Math.round(n));
}

async function updateRetentionPolicy(organizationId, payload, userId) {
    const doc = await ensureRetentionPolicy(organizationId, userId);
    if (payload?.draftRetentionDays !== undefined) {
        doc.draftRetentionDays = clampDays(payload.draftRetentionDays, doc.draftRetentionDays);
    }
    if (payload?.notificationRetentionDays !== undefined) {
        doc.notificationRetentionDays = clampDays(
            payload.notificationRetentionDays,
            doc.notificationRetentionDays
        );
    }
    if (payload?.decidedCaseRetentionDays !== undefined) {
        doc.decidedCaseRetentionDays = clampDays(
            payload.decidedCaseRetentionDays,
            doc.decidedCaseRetentionDays
        );
    }
    if (payload?.purgeDecidedCases !== undefined) {
        doc.purgeDecidedCases = Boolean(payload.purgeDecidedCases);
    }
    if (payload?.enabled !== undefined) {
        doc.enabled = Boolean(payload.enabled);
    }
    doc.updatedBy = userId || doc.updatedBy;
    await doc.save();
    return doc;
}

function cutoff(days) {
    if (!days || days <= 0) return null;
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

/**
 * Delete the cases matching `filter` and the files uploaded to them, so retention
 * does not leave attachment bytes orphaned in storage.
 * @returns {Promise<number>} number of cases deleted
 */
async function deleteCasesWithAttachments(organizationId, filter) {
    const matched = await Case.find({ organization: organizationId, ...filter })
        .select('_id attachments.storageKey')
        .lean();
    if (!matched.length) return 0;

    const ids = matched.map((doc) => doc._id);
    const r = await Case.deleteMany({
        organization: organizationId,
        ...filter,
        _id: { $in: ids }
    });

    // A case touched after the lookup no longer matches the filter and survives;
    // keep its files.
    const survivors = await Case.find({ _id: { $in: ids } }).select('_id').lean();
    const survivorIds = new Set(survivors.map((doc) => String(doc._id)));
    const deleted = matched.filter((doc) => !survivorIds.has(String(doc._id)));
    await deleteAttachmentsForCases(deleted, organizationId);

    return r.deletedCount || 0;
}

/**
 * Apply retention for one organisation. Safe to call from Agenda.
 */
async function applyRetentionForOrg(policy) {
    if (!policy?.enabled) return { skipped: true };

    const result = { draftsDeleted: 0, notificationsDeleted: 0, casesDeleted: 0 };
    const draftCut = cutoff(policy.draftRetentionDays);
    if (draftCut) {
        result.draftsDeleted = await deleteCasesWithAttachments(policy.organization, {
            status: 'Draft',
            updatedAt: { $lt: draftCut }
        });
    }

    const notifCut = cutoff(policy.notificationRetentionDays);
    if (notifCut) {
        const r = await Notification.deleteMany({
            organization: policy.organization,
            createdAt: { $lt: notifCut },
            readAt: { $ne: null }
        });
        result.notificationsDeleted = r.deletedCount || 0;
    }

    if (policy.purgeDecidedCases) {
        const caseCut = cutoff(policy.decidedCaseRetentionDays);
        if (caseCut) {
            result.casesDeleted = await deleteCasesWithAttachments(policy.organization, {
                status: { $in: ['Approved', 'Rejected'] },
                decidedAt: { $lt: caseCut }
            });
        }
    }

    policy.lastRunAt = new Date();
    await policy.save();
    return result;
}

async function runRetentionSweep() {
    const policies = await RetentionPolicy.find({ enabled: true }).limit(500);
    const summary = { orgs: 0, draftsDeleted: 0, notificationsDeleted: 0, casesDeleted: 0 };
    for (const policy of policies) {
        try {
            const r = await applyRetentionForOrg(policy);
            if (r.skipped) continue;
            summary.orgs += 1;
            summary.draftsDeleted += r.draftsDeleted;
            summary.notificationsDeleted += r.notificationsDeleted;
            summary.casesDeleted += r.casesDeleted;
            const deleted = (r.draftsDeleted || 0) + (r.notificationsDeleted || 0) + (r.casesDeleted || 0);
            if (deleted > 0) {
                recordAudit({
                    action: AUDIT_ACTIONS.RETENTION_RUN,
                    organization: policy.organization,
                    actor: systemActor(RETENTION_JOB_NAME),
                    target: { type: 'RetentionPolicy', id: policy._id, label: 'scheduled-retention-run' },
                    metadata: r
                });
            }
        } catch (err) {
            logger.error({ err: err?.message || err, org: policy.organization }, 'Retention sweep org failed');
            recordAudit({
                action: AUDIT_ACTIONS.RETENTION_RUN,
                status: 'failure',
                organization: policy.organization,
                actor: systemActor(RETENTION_JOB_NAME),
                description: err?.message || 'Retention sweep org failed',
                metadata: { org: String(policy.organization || '') }
            });
        }
    }
    logger.info({ event: 'retention_sweep', ...summary }, 'Retention sweep completed');
    return summary;
}

module.exports = {
    ensureRetentionPolicy,
    updateRetentionPolicy,
    applyRetentionForOrg,
    runRetentionSweep
};
