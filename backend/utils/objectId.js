/**
 * Reject non-ObjectId path/body params before they reach Mongo queries.
 * Prefer a strict 24-hex check over mongoose.Types.ObjectId.isValid alone
 * (that helper also accepts any 12-byte string).
 */

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

function isValidObjectId(value) {
    return typeof value === 'string' && OBJECT_ID_RE.test(value);
}

function requireValidObjectId(value, label = 'id') {
    if (!isValidObjectId(value)) {
        const err = new Error(`Invalid ${label}`);
        err.status = 400;
        throw err;
    }
    return value;
}

module.exports = {
    isValidObjectId,
    requireValidObjectId
};
