const fs = require('fs');
const path = require('path');

const SAFE_ENTRY_NAME_RE = /^[A-Za-z0-9._-]{1,255}$/;

const isSafeEntryName = (name) => (
    typeof name === 'string'
    && SAFE_ENTRY_NAME_RE.test(name)
    && name !== '.'
    && name !== '..'
);

const listEntries = (directory) => {
    try {
        return fs.readdirSync(directory, { withFileTypes: true });
    } catch {
        return [];
    }
};

/**
 * Finds a direct child of a fixed server directory by name.
 *
 * The returned path is built only from the server's own directory listing, never
 * from the requested value, so a caller-supplied name cannot point outside
 * `baseDirectory` or at anything that is not already a plain entry inside it.
 *
 * @param {string} baseDirectory absolute, server-defined directory
 * @param {string} requestedName name to look for (compared, never joined)
 * @param {{ type?: 'file' | 'directory' }} [options]
 * @returns {string | null} absolute path of the matching entry
 */
function findEntryInDirectory(baseDirectory, requestedName, options = {}) {
    if (!isSafeEntryName(requestedName)) return null;
    const wantDirectory = options.type === 'directory';

    const match = listEntries(baseDirectory).find((entry) => (
        entry.name === requestedName
        && isSafeEntryName(entry.name)
        && (wantDirectory ? entry.isDirectory() : entry.isFile())
    ));
    if (!match) return null;

    return path.join(baseDirectory, match.name);
}

module.exports = {
    findEntryInDirectory,
    isSafeEntryName
};
