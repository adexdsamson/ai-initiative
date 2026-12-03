const mongoose = require('mongoose');

/**
 * One row per work item on a case. Parallel reviews = multiple Open tasks.
 * Rework cycles append new rows; they never fork the Case document.
 */

const TASK_TYPES = [
    'SOLUTION_CLEARANCE',
    'GATE1_REGULATORY',
    'GATE1_RISK',
    'GATE1_STRATEGY',
    'BPO_ASSESSMENT',
    'EFFORT_ASSESSMENT',
    'FINANCIAL_VALIDATION',
    'VALUE_VALIDATION',
    'EFFORT_VALIDATION',
    'CIO_DECISION',
    'REWORK'
];

const TASK_STATUSES = ['Open', 'Completed', 'Reworked', 'Cancelled'];
const SLA_STATUSES = ['ok', 'due', 'overdue'];

const CaseTaskSchema = new mongoose.Schema({
    case: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Case',
        required: true,
        index: true
    },
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        index: true
    },
    caseId: { type: String, required: true, trim: true, maxlength: 32 },
    type: { type: String, enum: TASK_TYPES, required: true },
    status: { type: String, enum: TASK_STATUSES, default: 'Open', index: true },
    /** Role key that may act on this task (resolved via UserOrganization). */
    requiredRoleKey: { type: String, required: true, trim: true, maxlength: 80 },
    /** Optional named assignee; when null, any holder of requiredRoleKey may claim. */
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    slaHours: { type: Number, min: 1, default: 24 },
    assignedAt: { type: Date, default: Date.now },
    dueAt: { type: Date, required: true },
    /** Derived SLA bucket: ok | due (within reminder lead) | overdue */
    slaStatus: { type: String, enum: SLA_STATUSES, default: 'ok', index: true },
    remindersSent: { type: Number, min: 0, default: 0 },
    lastReminderAt: { type: Date },
    overdueNotifiedAt: { type: Date },
    completedAt: { type: Date },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    outcome: { type: String, enum: ['Approved', 'Sent back', 'Rejected', 'Redirected', null], default: null },
    reason: { type: String, maxlength: 4000 },
    /** Stable path for scoped rework, e.g. gate1.r1a or scores.value.strategicAlignment */
    scopedSection: { type: String, trim: true, maxlength: 120 },
    scopedLabel: { type: String, trim: true, maxlength: 200 },
    createdAt: { type: Date, default: Date.now }
});

CaseTaskSchema.index({ organization: 1, status: 1, requiredRoleKey: 1, dueAt: 1 });
CaseTaskSchema.index({ organization: 1, assignee: 1, status: 1 });
CaseTaskSchema.index({ case: 1, type: 1, status: 1 });
CaseTaskSchema.index({ organization: 1, status: 1, slaStatus: 1, dueAt: 1 });

module.exports = mongoose.model('CaseTask', CaseTaskSchema);
module.exports.TASK_TYPES = TASK_TYPES;
module.exports.TASK_STATUSES = TASK_STATUSES;
module.exports.SLA_STATUSES = SLA_STATUSES;
