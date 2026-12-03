/**
 * Segregation of duties: nobody scores, validates or decides their own request.
 * Admins are not exempt — SoD is a hard rule, not a capability.
 */

function idsEqual(a, b) {
    if (a == null || b == null) return false;
    return String(a) === String(b);
}

/**
 * @param {{ id?: string } | null} actor  — typically req.user
 * @param {{ requester?: unknown } | null} caseOrProject
 * @returns {{ allowed: boolean, error?: string }}
 */
function assertNotSelfEvaluation(actor, caseOrProject) {
    const actorId = actor?.id ?? actor?._id;
    const requesterId = caseOrProject?.requester?._id ?? caseOrProject?.requester;

    if (idsEqual(actorId, requesterId)) {
        return {
            allowed: false,
            error: 'Segregation of duties: you cannot evaluate or decide a request you submitted.'
        };
    }
    return { allowed: true };
}

module.exports = {
    assertNotSelfEvaluation,
    idsEqual
};
