const mongoose = require('mongoose');

const ClaimConfigSchema = new mongoose.Schema({
    label: { type: String, required: true, maxlength: 200 },
    helpText: { type: String, maxlength: 2000, default: '' },
    evidenceCategoryId: { type: String, maxlength: 64, default: '' }
}, { _id: false });

/**
 * Gate 1 presentation + behaviour knobs (labels, evidence category ids, R2 skip).
 * Banding logic stays in scoringEngine; this does not invent new claim codes.
 */
const Gate1ConfigSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        unique: true,
        index: true
    },
    claims: {
        r1a: { type: ClaimConfigSchema, required: true },
        r1b: { type: ClaimConfigSchema, required: true },
        r2: { type: ClaimConfigSchema, required: true }
    },
    /** When true, the R2 validation task is skipped if R1(a) or R1(b) is Yes. On by default. */
    skipR2ValidationWhenR1Applies: { type: Boolean, default: true },
    /**
     * TEMPORARY (remove with the catch in gate1ConfigService.ensureGate1Config).
     * Set once an existing config has been switched to the new "skip R2" default, so
     * an admin who later turns the switch off is not overridden again.
     */
    skipR2DefaultAppliedAt: { type: Date, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedAt: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now }
});

Gate1ConfigSchema.pre('save', function stamp(next) {
    this.updatedAt = new Date();
    next();
});

module.exports = mongoose.model('Gate1Config', Gate1ConfigSchema);
