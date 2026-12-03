const mongoose = require('mongoose');

/**
 * Platform-wide audit trail of significant activity.
 *
 * Distinct from the project-workflow `Audit` model: this captures cross-cutting
 * events (auth, user/role changes, org/dept/rule/policy CRUD, invites, project
 * lifecycle) for the superadmin audit view.
 *
 * Privacy: this model intentionally stores NO IP address and NO user-agent / device
 * fingerprint. `metadata` is sanitized before persistence to strip sensitive values
 * (passwords, tokens, OTPs, secrets, keys). See services/auditLogger.js.
 */
const AuditLogSchema = new mongoose.Schema({
    // Machine-readable event id, e.g. 'auth.login.success', 'rule.deleted'.
    action: { type: String, required: true, trim: true },
    // High-level grouping used for filtering (auth, user, organization, ...).
    category: { type: String, required: true, trim: true },
    // Outcome of the action.
    status: { type: String, enum: ['success', 'failure'], default: 'success' },

    // Snapshot of who performed the action (denormalized so it survives user changes).
    actor: {
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        email: { type: String, default: '' },
        username: { type: String, default: '' },
        isSuperAdmin: { type: Boolean, default: false }
    },

    // Organization the action occurred in. Null for platform-level events (e.g. login
    // before an organization is selected).
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    organizationName: { type: String, default: '' },

    // The resource acted upon.
    target: {
        type: { type: String, default: '' },
        id: { type: String, default: '' },
        label: { type: String, default: '' }
    },

    // Human-readable summary shown in the UI.
    description: { type: String, default: '' },

    // Extra non-sensitive context (sanitized before save).
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },

    // Field-level change snapshots for mutations (sanitized; omitted when unused).
    before: { type: mongoose.Schema.Types.Mixed },
    after: { type: mongoose.Schema.Types.Mixed },

    // Correlation id of the originating request (not sensitive; aids tracing).
    requestId: { type: String, default: '' },

    timestamp: { type: Date, default: Date.now }
});

// Newest-first listing across the platform.
AuditLogSchema.index({ timestamp: -1 });
// Per-record history (e.g. a case's timeline).
AuditLogSchema.index({ organization: 1, 'target.id': 1, timestamp: 1 });
// Org-scoped listing (default view is the active org).
AuditLogSchema.index({ organization: 1, timestamp: -1 });
// Filter by category / action.
AuditLogSchema.index({ category: 1, timestamp: -1 });
AuditLogSchema.index({ action: 1, timestamp: -1 });
// Filter by actor.
AuditLogSchema.index({ 'actor.user': 1, timestamp: -1 });
AuditLogSchema.index({ 'actor.email': 1, timestamp: -1 });

module.exports = mongoose.model('AuditLog', AuditLogSchema);
