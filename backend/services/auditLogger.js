const AuditLog = require('../models/AuditLog');
const Organization = require('../models/Organization');
const { logger } = require('../lib/logger');
const { ACTION_CATEGORY } = require('../utils/auditActions');

/**
 * Records significant application activity to the audit trail.
 *
 * Design guarantees:
 * - Never throws into the request path (fire-and-forget; failures are logged).
 * - Never persists IP addresses or user-agent / device info.
 * - Sanitizes `metadata` to strip sensitive values before saving.
 */

// Keys whose values must never be persisted. Patterns are matched against a normalized
// key (lowercased, alphanumerics only).
//
// Substring patterns are safe because they are distinctive enough not to collide with
// benign words. Short/ambiguous tokens (ip, iv, key, pwd, otp, ssn) use EXACT matching to
// avoid false positives like "descr(ip)tion" or "(iv)" inside "private".
const SENSITIVE_SUBSTRING_PATTERNS = [
    'password',
    'passwd',
    'token',
    'secret',
    'authorization',
    'cookie',
    'apikey',
    'privatekey',
    'ipaddress',
    'remoteaddress',
    'useragent',
    'credential'
];
const SENSITIVE_EXACT_PATTERNS = ['ip', 'iv', 'key', 'pwd', 'otp', 'ssn'];

// Long enough for a full intake answer (form fields allow 20,000). The audit
// screen shortens these; the CSV download reads the stored text.
const MAX_STRING_LENGTH = 20000;
const MAX_DEPTH = 4;

function isSensitiveKey(key) {
    const normalized = String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (SENSITIVE_EXACT_PATTERNS.includes(normalized)) return true;
    return SENSITIVE_SUBSTRING_PATTERNS.some((pattern) => normalized.includes(pattern));
}

/** Recursively removes sensitive keys and caps size/depth. Returns a safe plain object. */
function sanitizeMetadata(value, depth = 0) {
    if (value === null || value === undefined) return value;

    if (typeof value === 'string') {
        return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…` : value;
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
        return value;
    }
    if (value instanceof Date) {
        return value.toISOString();
    }
    if (depth >= MAX_DEPTH) {
        return '[truncated]';
    }
    if (Array.isArray(value)) {
        return value.slice(0, 100).map((item) => sanitizeMetadata(item, depth + 1));
    }
    if (typeof value === 'object') {
        // ObjectId / anything with a custom toString → string form.
        if (typeof value.toHexString === 'function') {
            return value.toString();
        }
        const out = {};
        for (const [key, val] of Object.entries(value)) {
            if (isSensitiveKey(key)) continue;
            out[key] = sanitizeMetadata(val, depth + 1);
        }
        return out;
    }
    return undefined;
}

function resolveActor(req) {
    const user = req?.user || {};
    return {
        user: user.id || null,
        email: user.email || '',
        username: user.username || '',
        isSuperAdmin: user.isSuperAdmin === true
    };
}

/** Actor descriptor for background jobs that act without a signed-in user. */
function systemActor(serviceName) {
    return {
        user: null,
        email: 'system',
        username: String(serviceName || ''),
        isSuperAdmin: false
    };
}

/**
 * Ship every audit event to pino (and Elasticsearch when configured).
 * Failures use warn so they surface in ops views without waiting for HTTP 5xx.
 */
function emitAuditToLogger(doc) {
    const payload = {
        event: 'audit',
        action: doc.action,
        category: doc.category,
        status: doc.status,
        actorEmail: doc.actor?.email || '',
        organizationId: doc.organization || null,
        targetType: doc.target?.type || '',
        targetId: doc.target?.id || '',
        targetLabel: doc.target?.label || '',
        description: doc.description,
        requestId: doc.requestId,
        metadata: doc.metadata
    };
    const suffix = doc.description ? ` — ${doc.description}` : '';
    if (doc.status === 'failure') {
        logger.warn(payload, `Audit failure: ${doc.action}${suffix}`);
    } else {
        logger.info(payload, `Audit: ${doc.action}${suffix}`);
    }
}

function occurredAt(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    return new Date();
}

/**
 * @param {object} params
 * @param {object} [params.req]           Express request (source of actor/org/requestId).
 * @param {string} params.action          Action id from utils/auditActions.
 * @param {string} [params.category]      Category; derived from the action when omitted.
 * @param {'success'|'failure'} [params.status]
 * @param {object} [params.actor]         Explicit actor override (when no req.user, e.g. failed login).
 * @param {string|null} [params.organization]
 * @param {string} [params.organizationName]
 * @param {object} [params.target]        { type, id, label }
 * @param {string} [params.description]
 * @param {object} [params.metadata]
 * @param {object} [params.before]        Snapshot of fields before the mutation.
 * @param {object} [params.after]         Snapshot of fields after the mutation.
 * @param {Date} [params.timestamp]       When the action happened, if the write itself is delayed.
 */
function recordAudit(params = {}) {
    // Build the document synchronously, persist asynchronously (fire-and-forget).
    try {
        const {
            req,
            action,
            category,
            status = 'success',
            actor,
            organization,
            organizationName = '',
            target,
            description = '',
            metadata,
            before,
            after
        } = params;

        if (!action) {
            logger.warn('recordAudit called without an action; skipping');
            return;
        }

        const resolvedActor = actor || resolveActor(req);
        const resolvedOrg = organization !== undefined
            ? organization
            : (req?.organization || null);

        const doc = {
            action,
            category: category || ACTION_CATEGORY[action] || 'other',
            status,
            actor: {
                user: resolvedActor.user || null,
                email: resolvedActor.email || '',
                username: resolvedActor.username || '',
                isSuperAdmin: resolvedActor.isSuperAdmin === true
            },
            organization: resolvedOrg || null,
            organizationName: organizationName || '',
            target: {
                type: target?.type ? String(target.type) : '',
                id: target?.id ? String(target.id) : '',
                label: target?.label ? String(target.label) : ''
            },
            description: String(description || '').slice(0, MAX_STRING_LENGTH),
            metadata: metadata ? sanitizeMetadata(metadata) : {},
            requestId: req?.id ? String(req.id) : '',
            timestamp: occurredAt(params.timestamp)
        };
        if (before !== undefined) {
            doc.before = sanitizeMetadata(before);
        }
        if (after !== undefined) {
            doc.after = sanitizeMetadata(after);
        }

        emitAuditToLogger(doc);

        // Fire-and-forget: do not block the request; log persistence failures.
        // When the org name wasn't supplied (org-scoped events derived from req.organization),
        // resolve it from the DB so the audit view can display it without a join.
        const persist = async () => {
            if (doc.organization && !doc.organizationName) {
                try {
                    const org = await Organization.findById(doc.organization).select('name').lean();
                    if (org?.name) doc.organizationName = org.name;
                } catch {
                    // Non-fatal: fall back to an empty org name.
                }
            }
            await AuditLog.create(doc);
        };
        persist().catch((err) => {
            logger.warn({ err: err?.message || err, action }, 'Failed to write audit log');
        });
    } catch (err) {
        logger.warn({ err: err?.message || err }, 'recordAudit unexpected error');
    }
}

function recordMutationFailure(req, action, error, extra = {}) {
    const httpStatus = Number(error?.status) || extra.httpStatus || 500;
    recordAudit({
        req,
        action,
        status: 'failure',
        target: extra.target,
        description: extra.description || error?.message || 'Request failed',
        metadata: { httpStatus, ...(extra.metadata || {}) }
    });
}

module.exports = {
    recordAudit,
    recordMutationFailure,
    systemActor,
    // Exported for unit testing.
    __internal: { sanitizeMetadata, isSensitiveKey, resolveActor, emitAuditToLogger }
};
