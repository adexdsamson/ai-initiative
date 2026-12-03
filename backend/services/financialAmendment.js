const { clampScore, financialScoreFromNgn } = require('./scoringEngine');

/**
 * The Financial Validator can change the financial score, with a reason.
 *
 * The system maps the estimated annual value to a 0-5 band when the BPO assessment is done.
 * That mapped score is what the validator reviews. If they disagree with it they set the score
 * they believe is right and say why. The band-mapped score is kept next to it
 * (`financialScoreAmendment.derivedScore`), so what the system proposed and what was decided
 * are both on the record.
 *
 * The amendment is cleared whenever the amount is re-estimated, because the new amount gets a
 * fresh band-mapped score.
 */

function badScore() {
    const message = 'Financial score must be a whole number from 0 to 5.';
    return { error: { error: message, issues: [{ field: 'financialScore', message }] } };
}

function reasonRequired() {
    const message = 'A reason is required when changing the financial score.';
    return { error: { error: message, issues: [{ field: 'reason', message }] } };
}

/**
 * Applies a requested score to the case, or reports why it cannot be applied.
 * Nothing changes on the case when an `error` is returned.
 *
 * @param {object} caseDoc
 * @param {{ requested: unknown, reason?: string, rubric?: object, actorId?: unknown, now?: Date }} input
 * @returns {{ changed: false } | { changed: true, from: number, to: number, derived: number } | { error: object }}
 */
function applyFinancialAmendment(caseDoc, { requested, reason = '', rubric = null, actorId = null, now = new Date() }) {
    if (requested === undefined || requested === null || requested === '') return { changed: false };

    const score = clampScore(requested);
    if (score === null) return badScore();

    const current = caseDoc.financialScore;
    if (score === current) return { changed: false };
    if (!reason) return reasonRequired();

    const derived = financialScoreFromNgn(caseDoc.estimatedAnnualValueNgn, rubric);
    caseDoc.financialScore = score;
    if (score === derived) {
        // Back on the band-mapped score: nothing is amended.
        caseDoc.set('financialScoreAmendment', undefined);
    } else {
        caseDoc.financialScoreAmendment = {
            derivedScore: derived,
            amendedScore: score,
            reason,
            amendedBy: actorId,
            amendedAt: now
        };
    }
    return { changed: true, from: current, to: score, derived };
}

module.exports = { applyFinancialAmendment };
