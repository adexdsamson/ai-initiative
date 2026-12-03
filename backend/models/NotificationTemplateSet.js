const mongoose = require('mongoose');
const { NOTIFICATION_TYPES } = require('./Notification');

const TemplateBodySchema = new mongoose.Schema({
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    subject: { type: String, required: true, maxlength: 200 },
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, required: true, maxlength: 2000 },
    emailEnabled: { type: Boolean, default: true }
}, { _id: false });

const NotificationTemplateSetSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        unique: true,
        index: true
    },
    templates: { type: [TemplateBodySchema], default: [] },
    /** Bumped when built-in copy is rewritten so existing orgs pick it up once. */
    copyRevision: { type: Number, default: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedAt: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now }
});

NotificationTemplateSetSchema.pre('save', function stamp(next) {
    this.updatedAt = new Date();
    next();
});

module.exports = mongoose.model('NotificationTemplateSet', NotificationTemplateSetSchema);
