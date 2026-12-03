/**
 * "Export what I am looking at": the browser tells the server which cases are on screen (after
 * search, filters and chart drill-downs) so the file matches the table exactly.
 *
 * The selection only ever narrows. The server still loads cases through its own organisation,
 * permission and filter checks first, then keeps those whose ID is listed, so a crafted list
 * cannot add a case the caller could not already export.
 */

const MAX_SELECTED_CASES = 1000;
const MAX_VIEW_LABELS = 12;
const MAX_LABEL_LENGTH = 160;
const CASE_ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;

/** @returns {string[] | null} null when the request carries no selection (export everything allowed). */
function parseCaseIdSelection(body) {
    if (!body || !Array.isArray(body.caseIds)) return null;
    const ids = new Set();
    for (const raw of body.caseIds) {
        if (typeof raw !== 'string') continue;
        const id = raw.trim();
        if (CASE_ID_SHAPE.test(id)) ids.add(id);
        if (ids.size >= MAX_SELECTED_CASES) break;
    }
    return [...ids];
}

/** Short descriptions of the on-screen narrowing, written into the workbook for the reader. */
function parseViewLabels(body) {
    if (!body || !Array.isArray(body.viewLabels)) return [];
    return body.viewLabels
        .filter((label) => typeof label === 'string')
        .map((label) => label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_LENGTH))
        .filter(Boolean)
        .slice(0, MAX_VIEW_LABELS);
}

module.exports = { parseCaseIdSelection, parseViewLabels, MAX_SELECTED_CASES };
