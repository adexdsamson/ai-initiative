/**
 * Derive first/last name from a Sterling-style email local-part
 * (`firstname.lastname@sterling.ng`) and, when present, from an AD login payload.
 *
 * The external `/api/AD/Login` success body is only required to contain
 * `isSuccess` + `value.isSuccessful`. Name fields are not part of that contract,
 * so email parsing is the default source for new AD users.
 */

function titleCaseToken(token) {
    const raw = String(token || '').trim();
    if (!raw) return '';
    return raw
        .split(/([ '-])/)
        .map((piece) => {
            if (!piece || piece === ' ' || piece === "'" || piece === '-') return piece;
            return piece.charAt(0).toUpperCase() + piece.slice(1).toLowerCase();
        })
        .join('');
}

function titleCaseName(value) {
    return String(value || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(titleCaseToken)
        .join(' ');
}

function pickNonEmptyString(...values) {
    for (const value of values) {
        if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return '';
}

/**
 * @param {unknown} email
 * @returns {{ firstName: string, lastName: string }}
 */
function extractNamesFromEmail(email) {
    if (typeof email !== 'string' || !email.includes('@')) {
        return { firstName: '', lastName: '' };
    }

    const localPart = email
        .split('@')[0]
        .split('+')[0]
        .trim()
        .toLowerCase();

    const tokens = localPart
        .split(/[._]+/)
        .map((token) => token.replace(/[^a-z0-9'-]/gi, ''))
        .filter(Boolean);

    if (tokens.length === 0) {
        return { firstName: '', lastName: '' };
    }

    if (tokens.length === 1) {
        return { firstName: titleCaseToken(tokens[0]), lastName: '' };
    }

    return {
        firstName: titleCaseToken(tokens[0]),
        lastName: tokens.slice(1).map(titleCaseToken).join(' ')
    };
}

/**
 * Best-effort read of name fields if an AD provider ever returns them.
 * Expected production payloads do not include these keys.
 *
 * @param {unknown} payload
 * @returns {{ firstName: string, lastName: string }}
 */
function extractNamesFromAdPayload(payload) {
    if (!payload || typeof payload !== 'object') {
        return { firstName: '', lastName: '' };
    }

    const sources = [payload, payload.value, payload.data, payload.user]
        .filter((source) => source && typeof source === 'object');

    for (const source of sources) {
        const firstName = titleCaseName(pickNonEmptyString(
            source.firstName,
            source.FirstName,
            source.givenName,
            source.GivenName,
            source.given_name
        ));
        const lastName = titleCaseName(pickNonEmptyString(
            source.lastName,
            source.LastName,
            source.surname,
            source.Surname,
            source.familyName,
            source.FamilyName,
            source.family_name
        ));

        if (firstName || lastName) {
            return { firstName, lastName };
        }

        const fullName = pickNonEmptyString(
            source.fullName,
            source.FullName,
            source.displayName,
            source.DisplayName,
            source.name,
            source.Name
        );
        if (!fullName) continue;

        const parts = fullName.trim().split(/\s+/).filter(Boolean);
        if (parts.length === 1) {
            return { firstName: titleCaseToken(parts[0]), lastName: '' };
        }
        return {
            firstName: titleCaseToken(parts[0]),
            lastName: parts.slice(1).map(titleCaseToken).join(' ')
        };
    }

    return { firstName: '', lastName: '' };
}

/**
 * Prefer AD payload names when both sides of a name are present; otherwise
 * fill gaps from the email local-part.
 *
 * @param {{ email?: unknown, adPayload?: unknown }} args
 * @returns {{ firstName: string, lastName: string }}
 */
function resolveAdUserNames({ email, adPayload } = {}) {
    const fromAd = extractNamesFromAdPayload(adPayload);
    const fromEmail = extractNamesFromEmail(email);
    return {
        firstName: fromAd.firstName || fromEmail.firstName,
        lastName: fromAd.lastName || fromEmail.lastName
    };
}

module.exports = {
    extractNamesFromAdPayload,
    extractNamesFromEmail,
    resolveAdUserNames,
    titleCaseName
};
