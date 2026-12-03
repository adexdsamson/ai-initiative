/**
 * Matching for the "reassign task" picker: who can take a task, filtered by what the
 * admin has typed so far.
 */

const MAX_RESULTS = 10;
const MAX_QUERY_LENGTH = 100;

function displayName(user) {
    const full = [user?.firstName, user?.lastName]
        .map((part) => (typeof part === 'string' ? part.trim() : ''))
        .filter(Boolean)
        .join(' ');
    return full || String(user?.username || '').trim();
}

/** "Name (email)" for audit text; just the email when there is no name, empty when unknown. */
function personLabel(user) {
    if (!user) return '';
    const name = displayName(user);
    const email = String(user.email || '').trim();
    if (name && email) return `${name} (${email})`;
    return name || email;
}

/**
 * @param {object[]} holders  role holders ({ _id, email, username, firstName, lastName })
 * @param {object} options
 * @param {string} [options.query]       text typed by the admin (name or email, any part)
 * @param {string[]} [options.excludeIds] people who must not be offered (requester, current assignee)
 * @returns {{ id: string, name: string, email: string }[]} best matches first, capped
 */
function searchAssignees(holders, { query = '', excludeIds = [] } = {}) {
    const needle = String(query || '').trim().toLowerCase().slice(0, MAX_QUERY_LENGTH);
    const excluded = new Set(excludeIds.filter(Boolean).map(String));

    return (holders || [])
        // Reassigning is by email, so someone without one cannot be chosen.
        .filter((user) => user?.email && !excluded.has(String(user._id)))
        .map((user) => {
            const email = String(user.email).trim();
            const name = displayName(user);
            const emailLower = email.toLowerCase();
            const nameLower = name.toLowerCase();

            let rank = 0; // no query: everyone, alphabetically
            if (needle) {
                if (emailLower.startsWith(needle) || nameLower.startsWith(needle)) rank = 1;
                else if (nameLower.split(/\s+/).some((word) => word.startsWith(needle))) rank = 2;
                else if (emailLower.includes(needle) || nameLower.includes(needle)) rank = 3;
                else rank = -1;
            }
            return { id: String(user._id), name, email, rank };
        })
        .filter((entry) => entry.rank >= 0)
        .sort((a, b) => a.rank - b.rank || (a.name || a.email).localeCompare(b.name || b.email))
        .slice(0, MAX_RESULTS)
        .map(({ rank, ...entry }) => entry);
}

module.exports = { searchAssignees, displayName, personLabel, MAX_RESULTS, MAX_QUERY_LENGTH };
