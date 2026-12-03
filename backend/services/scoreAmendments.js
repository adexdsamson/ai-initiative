/**
 * Keeps the original score beside a validator's change.
 *
 * Two lists live on the case:
 *  - `scoreEntries`: who first entered each score (one row per section + dimension).
 *  - `scoreAmendments`: one row per dimension a validator changed. It holds the original score
 *    and who entered it, the new score, the reason, and who changed it.
 *
 * The original stays the first entered score, even if the dimension is changed again later.
 * When the assessor enters the score again (a send-back and redo), the old amendment no longer
 * applies and is dropped. If a validator changes a score back to the original, it is not an
 * amendment any more. Every change is also in the audit log.
 */

const SECTIONS = ['value', 'effort'];

function plain(item) {
    if (!item) return null;
    return item.toObject ? item.toObject() : { ...item };
}

function plainList(list) {
    return Array.isArray(list) ? list.map(plain).filter(Boolean) : [];
}

function sameSlot(row, section, key) {
    return row.section === section && row.key === key;
}

/** The assessor has entered these scores. Drops any amendment on them and notes who entered them. */
function recordScoresEntered(caseDoc, section, keys, actorId, now = new Date()) {
    if (!SECTIONS.includes(section) || !Array.isArray(keys) || !keys.length) return;
    const touched = new Set(keys);
    const entries = plainList(caseDoc.scoreEntries).filter(
        (row) => !(row.section === section && touched.has(row.key))
    );
    keys.forEach((key) => entries.push({ section, key, by: actorId || null, at: now }));
    caseDoc.scoreEntries = entries;
    caseDoc.scoreAmendments = plainList(caseDoc.scoreAmendments).filter(
        (row) => !(row.section === section && touched.has(row.key))
    );
}

/**
 * A validator changed some scores.
 * @param {object} caseDoc
 * @param {'value'|'effort'} section
 * @param {Array<{ key: string, before: number, after: number }>} changes
 * @param {{ reason: string, actorId?: unknown, now?: Date }} meta
 */
function recordScoreAmendments(caseDoc, section, changes, { reason, actorId = null, now = new Date() }) {
    if (!SECTIONS.includes(section) || !Array.isArray(changes) || !changes.length) return;
    const entries = plainList(caseDoc.scoreEntries);
    let amendments = plainList(caseDoc.scoreAmendments);

    changes.forEach(({ key, before, after }) => {
        const existing = amendments.find((row) => sameSlot(row, section, key));
        const entered = entries.find((row) => sameSlot(row, section, key));
        const original = existing
            ? {
                originalScore: existing.originalScore,
                originalBy: existing.originalBy || null,
                originalAt: existing.originalAt || null
            }
            : {
                originalScore: before,
                originalBy: entered?.by || null,
                originalAt: entered?.at || null
            };

        amendments = amendments.filter((row) => !sameSlot(row, section, key));
        if (after === original.originalScore) return; // changed back, so nothing is amended
        amendments.push({
            section,
            key,
            ...original,
            amendedScore: after,
            reason,
            amendedBy: actorId || null,
            amendedAt: now
        });
    });

    caseDoc.scoreAmendments = amendments;
}

module.exports = { recordScoresEntered, recordScoreAmendments, SECTIONS };
