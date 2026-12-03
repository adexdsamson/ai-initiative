/**
 * Effort Validator score editing.
 * Delete this file and the EFFORT_VALIDATION branch that calls it to remove the feature.
 * Other roles, including organisation admins, cannot use it.
 */

const { roleMatches } = require('./access');

const EFFORT_VALIDATOR_SCORE_EDIT = true;

function effortValidatorMayEditScores(user) {
    if (!EFFORT_VALIDATOR_SCORE_EDIT || !user) return false;
    return roleMatches(
        { isAdmin: false, permissions: user.permissions || [] },
        ['EffortValidator'],
        null
    );
}

module.exports = {
    EFFORT_VALIDATOR_SCORE_EDIT,
    effortValidatorMayEditScores
};
