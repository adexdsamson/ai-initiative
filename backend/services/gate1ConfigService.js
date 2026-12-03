const Gate1Config = require('../models/Gate1Config');
const { sanitizePlainText } = require('../utils/sanitizeInitiativeForm');
const { logger } = require('../lib/logger');

const DEFAULT_CLAIMS = {
    r1a: {
        label: 'R1(a) — Regulatory / audit mandate',
        helpText: 'Is this driven by a regulatory directive or material audit finding?',
        evidenceCategoryId: 'regulatoryEvidence'
    },
    r1b: {
        label: 'R1(b) — Operational risk',
        helpText: 'Is this required to remediate a material operational-risk incident or finding?',
        evidenceCategoryId: 'riskEvidence'
    },
    r2: {
        label: 'R2 — Strategic / ExCo priority',
        helpText: 'Is this an ExCo-approved or flagship strategic initiative?',
        evidenceCategoryId: 'strategyEvidence'
    }
};

function sanitizeClaim(raw, fallback) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
        label: sanitizePlainText(src.label, 200) || fallback.label,
        helpText: sanitizePlainText(src.helpText, 2000) || fallback.helpText,
        evidenceCategoryId: sanitizePlainText(src.evidenceCategoryId, 64) || fallback.evidenceCategoryId
    };
}

/**
 * TEMPORARY: "Skip R2 validation when an R1 claim applies" now defaults to on. Configs
 * saved before that default existed hold the old stored `false`, so the first time one
 * is loaded it is switched to `true`, once. Remove this function and its call in
 * ensureGate1Config (and the `skipR2DefaultAppliedAt` field) when the default alone is
 * enough.
 */
async function applyR2SkipDefaultOnce(doc) {
    if (!doc || doc.skipR2DefaultAppliedAt) return doc;
    // Atomic, so concurrent loads cannot flip it twice; only unmarked configs match.
    const updated = await Gate1Config.findOneAndUpdate(
        { _id: doc._id, skipR2DefaultAppliedAt: null },
        { $set: { skipR2ValidationWhenR1Applies: true, skipR2DefaultAppliedAt: new Date() } },
        { new: true }
    );
    if (updated) {
        logger.info(
            { organization: String(doc.organization), was: doc.skipR2ValidationWhenR1Applies },
            'Gate 1 config switched to the skip-R2-when-R1 default'
        );
        return updated;
    }
    return (await Gate1Config.findOne({ _id: doc._id })) || doc;
}

async function ensureGate1Config(organizationId, userId = null) {
    let doc = await Gate1Config.findOne({ organization: organizationId });
    if (doc) return applyR2SkipDefaultOnce(doc);
    try {
        doc = await Gate1Config.create({
            organization: organizationId,
            claims: DEFAULT_CLAIMS,
            skipR2ValidationWhenR1Applies: true,
            // A new config already has the default; nothing for the catch to apply.
            skipR2DefaultAppliedAt: new Date(),
            updatedBy: userId || undefined
        });
    } catch (err) {
        if (err?.code === 11000) {
            return Gate1Config.findOne({ organization: organizationId });
        }
        throw err;
    }
    return doc;
}

async function updateGate1Config(organizationId, payload, userId) {
    const doc = await ensureGate1Config(organizationId, userId);
    if (payload?.claims) {
        doc.claims = {
            r1a: sanitizeClaim(payload.claims.r1a, DEFAULT_CLAIMS.r1a),
            r1b: sanitizeClaim(payload.claims.r1b, DEFAULT_CLAIMS.r1b),
            r2: sanitizeClaim(payload.claims.r2, DEFAULT_CLAIMS.r2)
        };
    }
    if (payload?.skipR2ValidationWhenR1Applies !== undefined) {
        doc.skipR2ValidationWhenR1Applies = Boolean(payload.skipR2ValidationWhenR1Applies);
    }
    doc.updatedBy = userId || doc.updatedBy;
    await doc.save();
    return doc;
}

module.exports = {
    DEFAULT_CLAIMS,
    ensureGate1Config,
    updateGate1Config,
    sanitizeClaim
};
