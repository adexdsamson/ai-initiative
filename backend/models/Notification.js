const mongoose = require('mongoose');

const NOTIFICATION_TYPES = [
    'TASK_ASSIGNED',
    'TASK_REMINDER',
    'TASK_OVERDUE',
    'TASK_REASSIGNED',
    'CASE_SUBMITTED',
    'CASE_DECIDED',
    'CASE_REWORK',
    'CASE_RESUBMISSION'
];

const NotificationSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        index: true
    },
    recipient: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    case: { type: mongoose.Schema.Types.ObjectId, ref: 'Case', default: null },
    caseId: { type: String, trim: true, maxlength: 32, default: '' },
    /** Denormalized case title for inbox hierarchy (project name primary). */
    caseTitle: { type: String, trim: true, maxlength: 200, default: '' },
    /** Denormalized task type for secondary line when present. */
    taskType: { type: String, trim: true, maxlength: 80, default: '' },
    task: { type: mongoose.Schema.Types.ObjectId, ref: 'CaseTask', default: null },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, required: true, maxlength: 2000 },
    readAt: { type: Date, default: null },
    emailSentAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now }
});

NotificationSchema.index({ organization: 1, recipient: 1, readAt: 1, createdAt: -1 });
NotificationSchema.index({ organization: 1, recipient: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', NotificationSchema);
module.exports.NOTIFICATION_TYPES = NOTIFICATION_TYPES;
