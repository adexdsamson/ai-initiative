const { sanitizePlainText } = require('./sanitizeInitiativeForm');

const MIN_CHANGE_NOTE_LENGTH = 3;
const MAX_CHANGE_NOTE_LENGTH = 1000;

/**
 * Every change to organisation configuration (intake form, scoring, SLAs,
 * calendar, lists, templates, retention) must say why it was made, so the audit
 * trail explains the change as well as recording it.
 *
 * Returns the cleaned note, or throws a 400 the controllers pass straight back.
 * Enforced at the HTTP layer so seeding and internal callers are unaffected.
 */
function requireChangeNote(body) {
    const note = sanitizePlainText(body?.changeNote, MAX_CHANGE_NOTE_LENGTH).trim();
    if (note.length < MIN_CHANGE_NOTE_LENGTH) {
        const err = new Error('A change note is required: briefly say what changed and why.');
        err.status = 400;
        throw err;
    }
    return note;
}

module.exports = { requireChangeNote, MIN_CHANGE_NOTE_LENGTH, MAX_CHANGE_NOTE_LENGTH };
