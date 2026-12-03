const mongoose = require('mongoose');

/**
 * Audit + handle for a bulk initiative upload. One document per processed file.
 * Imported cases carry `importBatch` back to this record so a batch can be
 * reviewed or deleted wholesale when a file was compiled incorrectly.
 */
const BulkImportSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        index: true
    },
    uploadedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    fileName: { type: String, trim: true, maxlength: 255, default: '' },
    totalRows: { type: Number, min: 0, default: 0 },
    created: { type: Number, min: 0, default: 0 },
    skipped: { type: Number, min: 0, default: 0 },
    failed: { type: Number, min: 0, default: 0 },
    createdAt: { type: Date, default: Date.now }
});

BulkImportSchema.index({ organization: 1, createdAt: -1 });

module.exports = mongoose.model('BulkImport', BulkImportSchema);
