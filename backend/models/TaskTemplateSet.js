const mongoose = require('mongoose');
const { TASK_TYPES } = require('./CaseTask');

const TemplateRowSchema = new mongoose.Schema({
    taskType: { type: String, enum: TASK_TYPES, required: true },
    requiredRoleKey: { type: String, required: true, trim: true, maxlength: 80 },
    slaHours: { type: Number, min: 1, max: 720, default: 24 },
    enabled: { type: Boolean, default: true }
}, { _id: false });

/**
 * Versioned task-type → role / SLA mapping.
 * Config changes affect future task creation only.
 */
const TaskTemplateSetSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        index: true
    },
    version: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ['active', 'archived'], default: 'active', index: true },
    templates: { type: [TemplateRowSchema], required: true },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    publishedAt: { type: Date, default: Date.now },
    changeNote: { type: String, maxlength: 1000, default: '' }
});

TaskTemplateSetSchema.index({ organization: 1, version: 1 }, { unique: true });
TaskTemplateSetSchema.index({ organization: 1, status: 1 });

module.exports = mongoose.model('TaskTemplateSet', TaskTemplateSetSchema);
