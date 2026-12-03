const mongoose = require('mongoose');

const RefItemSchema = new mongoose.Schema({
    value: { type: String, required: true, trim: true, maxlength: 120 },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    blocked: { type: Boolean, default: false },
    blockMessage: { type: String, trim: true, maxlength: 400, default: '' }
}, { _id: false });

/**
 * Org-scoped reference lists for system intake fields.
 * Empty list = free text allowed; non-empty = submit must match an active value.
 */
const ReferenceDataSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        unique: true,
        index: true
    },
    groupDivisions: { type: [RefItemSchema], default: [] },
    platforms: { type: [RefItemSchema], default: [] },
    digitalProducts: { type: [RefItemSchema], default: [] },
    projectTypes: { type: [RefItemSchema], default: [] },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

ReferenceDataSchema.pre('save', function stamp(next) {
    this.updatedAt = new Date();
    next();
});

module.exports = mongoose.model('ReferenceData', ReferenceDataSchema);
