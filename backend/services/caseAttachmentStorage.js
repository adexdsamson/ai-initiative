/**
 * Durable storage for Mosaic case attachments.
 *
 * Bytes are stored in MongoDB (CaseAttachmentBlob) so uploads survive server
 * restarts and redeploys. The `storageKey` stays server-owned (never trust a
 * client path) and keeps the historical `cases/<org>/<uuid>.<ext>` shape so the
 * intake sanitiser and existing case documents keep validating.
 *
 * Reads fall back to the legacy on-disk location for any files uploaded before
 * the move to the database.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const CaseAttachmentBlob = require('../models/CaseAttachmentBlob');
const Case = require('../models/Case');
const { logger } = require('../lib/logger');
const { findEntryInDirectory } = require('../utils/safeFileLookup');

const CASES_ROOT = path.resolve(__dirname, '..', 'uploads', 'cases');

const ALLOWED_EXTENSIONS = new Set([
    '.pdf',
    '.csv',
    '.doc',
    '.docx',
    '.xls',
    '.xlsx'
]);

const ALLOWED_MIME_TYPES = new Set([
    'application/pdf',
    'text/csv',
    'application/csv',
    'text/plain', // some browsers send CSV as text/plain
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/octet-stream' // fallback when browser is vague; extension still enforced
]);

const MAX_FILE_BYTES = 15 * 1024 * 1024;

/** Legacy helper — the disk directory is only used to read pre-migration files. */
function ensureCasesRoot() {
    try {
        if (!fs.existsSync(CASES_ROOT)) {
            fs.mkdirSync(CASES_ROOT, { recursive: true });
        }
    } catch {
        /* disk may be read-only in production; DB storage does not need it */
    }
}

function extensionOf(filename = '') {
    return path.extname(String(filename)).toLowerCase();
}

function isAllowedUpload(file) {
    if (!file) return { ok: false, error: 'No file uploaded' };
    const ext = extensionOf(file.originalname);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
        return {
            ok: false,
            error: 'Only PDF, CSV, Word (.doc/.docx), and Excel (.xls/.xlsx) files are allowed'
        };
    }
    const mime = String(file.mimetype || '').toLowerCase();
    if (mime && !ALLOWED_MIME_TYPES.has(mime)) {
        // Extension already allowlisted; reject only clearly wrong MIME families.
        if (mime.startsWith('image/') || mime.startsWith('video/') || mime.startsWith('audio/')) {
            return { ok: false, error: 'File type not allowed' };
        }
    }
    if (file.size > MAX_FILE_BYTES) {
        return { ok: false, error: 'File exceeds 15MB limit' };
    }
    return { ok: true, ext };
}

function isValidStorageKey(storageKey, organizationId) {
    if (typeof storageKey !== 'string' || !storageKey.startsWith('cases/')) return false;
    const parts = storageKey.split('/');
    if (parts.length !== 3 || parts[0] !== 'cases') return false;
    if (organizationId && parts[1] !== String(organizationId)) return false;
    if (!/^[0-9a-f-]{36}\.[a-z0-9]+$/i.test(parts[2])) return false;
    return true;
}

/**
 * Persist a multer in-memory file into MongoDB.
 * @returns {Promise<{ storageKey: string }>}
 */
async function saveUploadedFile(organizationId, file, uploadedBy = null) {
    const check = isAllowedUpload(file);
    if (!check.ok) {
        const err = new Error(check.error);
        err.status = 400;
        throw err;
    }

    const buffer = Buffer.isBuffer(file.buffer) ? file.buffer : null;
    if (!buffer) {
        const err = new Error('Uploaded file payload missing');
        err.status = 400;
        throw err;
    }

    const id = crypto.randomUUID();
    const filename = `${id}${check.ext}`;
    const storageKey = `cases/${organizationId}/${filename}`;

    await CaseAttachmentBlob.create({
        organization: organizationId,
        storageKey,
        uploadedBy: uploadedBy || null,
        name: String(file.originalname || 'attachment').slice(0, 255),
        mimeType: file.mimetype || 'application/octet-stream',
        ext: check.ext,
        size: Number(file.size || buffer.length || 0),
        data: buffer
    });

    return { storageKey };
}

/**
 * Resolve a legacy on-disk file for a storageKey (pre-migration fallback).
 * The path is taken from the server's own directory listing; the key is only
 * compared against it.
 */
function resolveDiskPath(storageKey, organizationId) {
    if (!isValidStorageKey(storageKey, organizationId)) return null;
    const [, orgSegment, fileSegment] = storageKey.split('/');
    const orgDirectory = findEntryInDirectory(CASES_ROOT, orgSegment, { type: 'directory' });
    if (!orgDirectory) return null;
    return findEntryInDirectory(orgDirectory, fileSegment, { type: 'file' });
}

/**
 * Load an attachment's bytes. Reads MongoDB first, then falls back to any legacy
 * on-disk copy.
 * @returns {Promise<{ buffer: Buffer, mimeType: string, ext: string, size: number, name: string } | null>}
 */
async function openAttachment(storageKey, organizationId) {
    if (!isValidStorageKey(storageKey, organizationId)) return null;

    const blob = await CaseAttachmentBlob.findOne({
        storageKey,
        organization: organizationId
    }).lean();

    if (blob && blob.data) {
        const buffer = Buffer.isBuffer(blob.data) ? blob.data : Buffer.from(blob.data.buffer || blob.data);
        return {
            buffer,
            mimeType: blob.mimeType || 'application/octet-stream',
            ext: blob.ext || extensionOf(storageKey),
            size: blob.size || buffer.length,
            name: blob.name || path.basename(storageKey)
        };
    }

    const diskPath = resolveDiskPath(storageKey, organizationId);
    if (diskPath) {
        const buffer = fs.readFileSync(diskPath);
        return {
            buffer,
            mimeType: 'application/octet-stream',
            ext: extensionOf(storageKey),
            size: buffer.length,
            name: path.basename(diskPath)
        };
    }

    return null;
}

/** Remove the stored bytes for a storageKey (DB + any legacy disk copy). */
async function deleteAttachment(storageKey, organizationId) {
    if (!isValidStorageKey(storageKey, organizationId)) return;
    await CaseAttachmentBlob.deleteOne({ storageKey, organization: organizationId });
    const diskPath = resolveDiskPath(storageKey, organizationId);
    if (diskPath) {
        try { fs.unlinkSync(diskPath); } catch { /* ignore */ }
    }
}

/** storageKeys carried on a list of attachment metadata objects. */
function attachmentKeys(attachments) {
    const keys = [];
    for (const attachment of attachments || []) {
        if (typeof attachment?.storageKey === 'string' && attachment.storageKey) {
            keys.push(attachment.storageKey);
        }
    }
    return keys;
}

/** Keys present in `before` but not in `after`. */
function removedAttachmentKeys(before, after) {
    const kept = new Set(attachmentKeys(after));
    return [...new Set(attachmentKeys(before))].filter((key) => !kept.has(key));
}

/** True when any case in the organisation still lists this file. */
async function isAttachmentReferenced(storageKey, organizationId) {
    return Boolean(
        await Case.exists({ organization: organizationId, 'attachments.storageKey': storageKey })
    );
}

/**
 * Remove the stored bytes for the given keys, skipping any file a case still
 * references. The check matters because the key list comes from client input: a
 * request must never be able to delete a file that belongs to another case.
 * Best effort: a failure on one file is logged and does not stop the rest.
 * @returns {Promise<number>} number of files removed
 */
async function deleteUnreferencedAttachments(storageKeys, organizationId) {
    let removed = 0;
    for (const storageKey of new Set(storageKeys || [])) {
        try {
            if (await isAttachmentReferenced(storageKey, organizationId)) continue;
            await deleteAttachment(storageKey, organizationId);
            removed += 1;
        } catch (err) {
            logger.warn(
                { err: err?.message || err, storageKey },
                'Failed to remove attachment bytes'
            );
        }
    }
    return removed;
}

/**
 * Remove the stored bytes for every attachment of cases that have just been
 * deleted, so files are not left orphaned in storage.
 * @param {Array<{ attachments?: Array<{ storageKey?: string }> }>} cases
 * @returns {Promise<number>} number of files removed
 */
async function deleteAttachmentsForCases(cases, organizationId) {
    const keys = (cases || []).flatMap((doc) => attachmentKeys(doc?.attachments));
    return deleteUnreferencedAttachments(keys, organizationId);
}

/**
 * Discard a file the user uploaded but never saved to a case (for example removed
 * from the intake form straight after uploading). Only the uploader can do this,
 * and never for a file a case already lists.
 * @returns {Promise<boolean>} whether bytes were removed
 */
async function discardPendingUpload(storageKey, organizationId, userId) {
    if (!isValidStorageKey(storageKey, organizationId) || !userId) return false;
    const blob = await CaseAttachmentBlob.findOne({ storageKey, organization: organizationId })
        .select('uploadedBy')
        .lean();
    if (!blob || !blob.uploadedBy || String(blob.uploadedBy) !== String(userId)) return false;
    if (await isAttachmentReferenced(storageKey, organizationId)) return false;
    await deleteAttachment(storageKey, organizationId);
    return true;
}

function buildAttachmentMeta({
    file,
    storageKey,
    category,
    categoryId,
    uploadedBy
}) {
    return {
        name: String(file.originalname || 'attachment').slice(0, 255),
        category: category || 'Supporting document',
        categoryId: categoryId || undefined,
        version: 1,
        storageKey,
        mimeType: file.mimetype || undefined,
        sizeBytes: typeof file.size === 'number' ? file.size : undefined,
        uploadedBy: uploadedBy || undefined,
        uploadedAt: new Date()
    };
}

module.exports = {
    CASES_ROOT,
    ALLOWED_EXTENSIONS,
    MAX_FILE_BYTES,
    ensureCasesRoot,
    isAllowedUpload,
    isValidStorageKey,
    saveUploadedFile,
    openAttachment,
    deleteAttachment,
    attachmentKeys,
    removedAttachmentKeys,
    deleteUnreferencedAttachments,
    deleteAttachmentsForCases,
    discardPendingUpload,
    buildAttachmentMeta
};
