const mongoose = require('mongoose');

/**
 * Per-organisation sequential counter for human-readable case IDs.
 * Allocate with findOneAndUpdate + $inc so concurrent submits cannot collide.
 */
const CaseCounterSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true
    },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    seq: { type: Number, required: true, min: 0, default: 0 }
});

CaseCounterSchema.index({ organization: 1, year: 1 }, { unique: true });

module.exports = mongoose.model('CaseCounter', CaseCounterSchema);
