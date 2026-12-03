const mongoose = require('mongoose');

/**
 * Retention policy for drafts, notifications and (optionally) decided cases.
 * null / 0 days = keep indefinitely for that bucket.
 */
const RetentionPolicySchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        unique: true,
        index: true
    },
    draftRetentionDays: { type: Number, min: 0, max: 3650, default: 90 },
    notificationRetentionDays: { type: Number, min: 0, max: 3650, default: 180 },
    /** Only applies when purgeDecidedCases is true. */
    decidedCaseRetentionDays: { type: Number, min: 0, max: 3650, default: 0 },
    purgeDecidedCases: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    lastRunAt: { type: Date },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedAt: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now }
});

RetentionPolicySchema.pre('save', function stamp(next) {
    this.updatedAt = new Date();
    next();
});

module.exports = mongoose.model('RetentionPolicy', RetentionPolicySchema);
