const mongoose = require('mongoose');

/**
 * Durable storage for case attachment bytes. Files live in MongoDB (not on the
 * server disk) so they survive restarts and redeploys. Keyed by the server-owned
 * storageKey carried on Case.attachments[].storageKey.
 *
 * Files are capped at 15 MB (see caseAttachmentStorage.MAX_FILE_BYTES), well
 * under the 16 MB BSON document limit, so a single Buffer field is sufficient.
 */
const CaseAttachmentBlobSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        index: true
    },
    storageKey: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },
    /** Who uploaded the file. Lets an uploader discard a file that was never saved to a case. */
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    name: { type: String, default: '' },
    mimeType: { type: String, default: 'application/octet-stream' },
    ext: { type: String, default: '' },
    size: { type: Number, default: 0 },
    data: { type: Buffer, required: true },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('CaseAttachmentBlob', CaseAttachmentBlobSchema);
