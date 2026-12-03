const ExcelJS = require('exceljs');
const {
    calcValueScore,
    calcEffortScore,
    calcPriorityScore,
    deriveBand
} = require('./scoringEngine');

/**
 * Bulk import of legacy, already-prioritised initiatives from the client template.
 *
 * Each data row becomes one Approved case so it lands in the portfolio/ranking.
 * The client's "Request ID" is the idempotency key (Case.importRef): re-uploading
 * the same file skips rows that already exist for the organisation.
 *
 * Derived totals (Value Score, Cost Score, Priority Score, Gate 1 Category,
 * Priority Band, Overall Rank) in the sheet are IGNORED and recomputed from the
 * raw dimension inputs so the imported cases stay consistent with the live rubric.
 */

/**
 * Column spec. `match(normalizedHeader)` locates the column; `kind` drives both
 * value parsing and the generated template / error report.
 *   text     — free text
 *   ynGate   — Y/N Gate 1 claim (blank → No)
 *   score05  — integer 0–5 dimension score
 */
const TEMPLATE_FIELDS = [
    { key: 'requestId', header: 'Request ID', kind: 'text', required: true, match: (n) => n.startsWith('requestid') },
    { key: 'title', header: 'Request Title', kind: 'text', required: true, match: (n) => n.startsWith('requesttitle') || n === 'title' },
    { key: 'businessJustification', header: 'Business Justification', kind: 'text', required: false, match: (n) => n.includes('businessjustification') || n.includes('justification') },
    { key: 'projectObjective', header: 'Project Objective', kind: 'text', required: false, match: (n) => n.includes('objective') },
    { key: 'requestType', header: 'Request Type', kind: 'text', required: false, match: (n) => n.startsWith('requesttype') },
    { key: 'legacyStatus', header: 'Status', kind: 'text', required: false, match: (n) => n === 'status' },
    { key: 'r1a', header: 'R1(a)', kind: 'ynGate', required: false, match: (n) => n === 'r1a' || n.includes('r1a') },
    { key: 'r1b', header: 'R1(b)', kind: 'ynGate', required: false, match: (n) => n === 'r1b' || n.includes('r1b') },
    { key: 'r2', header: 'Strategic Must-Have (Y/N)', kind: 'ynGate', required: false, match: (n) => n.includes('musthave') || n === 'r2' },
    { key: 'financialImpact', header: 'Financial Impact (0-5)', kind: 'score05', required: true, match: (n) => n.includes('financialimpact') },
    { key: 'customerImpact', header: 'Customer / User Impact (0-5)', kind: 'score05', required: true, match: (n) => n.includes('customer') && n.includes('impact') },
    { key: 'strategicAlignment', header: 'Strategic Alignment (0-5)', kind: 'score05', required: true, match: (n) => n.includes('strategicalignment') },
    { key: 'riskCompliance', header: 'Risk / Compliance Impact (0-5)', kind: 'score05', required: true, match: (n) => n.includes('riskcompliance') && n.includes('impact') },
    { key: 'processEfficiency', header: 'Process Efficiency (0-5)', kind: 'score05', required: true, match: (n) => n.includes('process') && n.includes('efficiency') },
    { key: 'reachBreadth', header: 'Reach / Usage Breadth (0-5)', kind: 'score05', required: true, match: (n) => n.includes('reach') },
    { key: 'estimatedEffort', header: 'Estimated Effort (0-5)', kind: 'score05', required: true, match: (n) => n.includes('estimated') && n.includes('effort') },
    { key: 'deliveryComplexity', header: 'Delivery Complexity (0-5)', kind: 'score05', required: true, match: (n) => n.includes('delivery') && n.includes('complexity') }
];

const VALUE_KEYS = ['customerImpact', 'strategicAlignment', 'riskCompliance', 'processEfficiency', 'reachBreadth'];
const EFFORT_KEYS = ['estimatedEffort', 'deliveryComplexity'];

function normalizeHeader(value) {
    return String(value == null ? '' : value)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

/** Flatten any ExcelJS cell value (rich text, hyperlink, formula result, number) to a trimmed string. */
function cellToString(value) {
    if (value == null) return '';
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'object') {
        if (typeof value.text === 'string') return value.text.trim();
        if (Array.isArray(value.richText)) {
            return value.richText.map((part) => part.text || '').join('').trim();
        }
        if (value.result != null) return cellToString(value.result);
        if (value.hyperlink && value.text) return String(value.text).trim();
        if (value.formula && value.result == null) return '';
    }
    return String(value).trim();
}

function parseYesNo(raw) {
    const v = String(raw || '').trim().toLowerCase();
    if (!v) return { value: 'No', ok: true };
    if (['y', 'yes', 'true', '1'].includes(v)) return { value: 'Yes', ok: true };
    if (['n', 'no', 'false', '0'].includes(v)) return { value: 'No', ok: true };
    return { value: 'No', ok: false };
}

function parseScore(raw) {
    const v = String(raw || '').trim();
    if (!v) return { value: null, ok: false, present: false };
    const num = Number(v);
    if (!Number.isFinite(num)) return { value: null, ok: false, present: true };
    const rounded = Math.round(num);
    if (rounded < 0 || rounded > 5) return { value: null, ok: false, present: true };
    return { value: rounded, ok: true, present: true };
}

/**
 * Read the workbook buffer into a header map and raw data rows.
 * @returns {{ columns: Object<string,number>, missingColumns: string[], rows: Array }}
 */
async function readWorkbook(buffer) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const sheet = (workbook.worksheets || []).find((ws) => ws.rowCount > 0) || workbook.worksheets[0];
    if (!sheet) {
        const err = new Error('The spreadsheet has no worksheets.');
        err.code = 'EMPTY_WORKBOOK';
        throw err;
    }

    // First non-empty row is the header row.
    let headerRowNumber = 0;
    let headerCells = [];
    for (let r = 1; r <= sheet.rowCount; r += 1) {
        const row = sheet.getRow(r);
        const cells = [];
        let hasText = false;
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const text = cellToString(cell.value);
            cells[colNumber] = text;
            if (text) hasText = true;
        });
        if (hasText) {
            headerRowNumber = r;
            headerCells = cells;
            break;
        }
    }
    if (!headerRowNumber) {
        const err = new Error('The spreadsheet is empty.');
        err.code = 'EMPTY_WORKBOOK';
        throw err;
    }

    // Resolve each known field to a column index (first unused match wins).
    const columns = {};
    const usedCols = new Set();
    for (const field of TEMPLATE_FIELDS) {
        for (let c = 1; c < headerCells.length; c += 1) {
            if (usedCols.has(c)) continue;
            const norm = normalizeHeader(headerCells[c]);
            if (!norm) continue;
            if (field.match(norm)) {
                columns[field.key] = c;
                usedCols.add(c);
                break;
            }
        }
    }

    const missingColumns = TEMPLATE_FIELDS
        .filter((field) => field.required && columns[field.key] == null)
        .map((field) => field.header);

    const rows = [];
    if (!missingColumns.length) {
        for (let r = headerRowNumber + 1; r <= sheet.rowCount; r += 1) {
            const row = sheet.getRow(r);
            const raw = {};
            let anyValue = false;
            for (const field of TEMPLATE_FIELDS) {
                const col = columns[field.key];
                const text = col != null ? cellToString(row.getCell(col).value) : '';
                raw[field.key] = text;
                if (text) anyValue = true;
            }
            if (!anyValue) continue; // skip blank rows
            rows.push({ rowNumber: r, raw });
        }
    }

    return { columns, missingColumns, rows };
}

/**
 * Validate and normalise a single raw row.
 * @returns {{ record: object|null, messages: string[], raw: object }}
 */
function parseRow(raw) {
    const messages = [];
    const requestId = String(raw.requestId || '').trim();
    const title = String(raw.title || '').trim();

    if (!requestId) messages.push('Request ID is required.');
    if (!title) messages.push('Request Title is required.');
    if (title.length > 200) messages.push('Request Title must be 200 characters or fewer.');

    const gate1 = {};
    for (const key of ['r1a', 'r1b', 'r2']) {
        const parsed = parseYesNo(raw[key]);
        if (!parsed.ok) {
            const field = TEMPLATE_FIELDS.find((f) => f.key === key);
            messages.push(`${field.header} must be Y or N.`);
        }
        gate1[key] = parsed.value;
    }

    const scores = {};
    for (const field of TEMPLATE_FIELDS.filter((f) => f.kind === 'score05')) {
        const parsed = parseScore(raw[field.key]);
        if (!parsed.ok) {
            messages.push(`${field.header} must be a whole number from 0 to 5.`);
        }
        scores[field.key] = parsed.value;
    }

    if (messages.length) {
        return { record: null, messages, raw };
    }

    const valueScores = VALUE_KEYS.reduce((acc, key) => {
        acc[key] = scores[key];
        return acc;
    }, {});
    const effortScores = EFFORT_KEYS.reduce((acc, key) => {
        acc[key] = scores[key];
        return acc;
    }, {});

    return {
        record: {
            importRef: requestId,
            title,
            projectType: String(raw.requestType || '').trim().slice(0, 120),
            businessJustification: String(raw.businessJustification || '').trim(),
            projectObjective: String(raw.projectObjective || '').trim(),
            legacyStatus: String(raw.legacyStatus || '').trim(),
            gate1: { r1a: gate1.r1a, r1b: gate1.r1b, r2: gate1.r2 },
            valueScores,
            effortScores,
            financialScore: scores.financialImpact
        },
        messages: [],
        raw
    };
}

/**
 * Compute derived totals for a parsed record against the active rubric.
 */
function computeImportScores(record, rubric) {
    const valueScore = calcValueScore(record.valueScores, rubric);
    const effortScore = calcEffortScore(record.effortScores, rubric);
    const financialScore = record.financialScore;
    const priorityScore = calcPriorityScore(valueScore, effortScore, financialScore, rubric);
    const band = deriveBand(record.gate1, priorityScore, rubric);
    return { valueScore, effortScore, financialScore, priorityScore, band };
}

const TEMPLATE_HEADERS = TEMPLATE_FIELDS.map((f) => f.header);

/** Downloadable blank template with only the columns the importer reads. */
async function buildTemplateWorkbook() {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Mosaic';
    const sheet = workbook.addWorksheet('Initiatives');
    sheet.columns = TEMPLATE_FIELDS.map((field) => ({
        header: field.header,
        key: field.key,
        width: field.kind === 'text' ? 32 : 16
    }));
    sheet.getRow(1).font = { bold: true };
    // One illustrative example row.
    sheet.addRow({
        requestId: '113',
        title: 'NIP Outward',
        businessJustification: 'Primary switch in the bank for funds transfer',
        projectObjective: 'Create an instance of NIP outward with encryption.',
        requestType: 'Regulatory Request',
        legacyStatus: 'Testing',
        r1a: 'N',
        r1b: 'Y',
        r2: 'Y',
        financialImpact: 5,
        customerImpact: 5,
        strategicAlignment: 5,
        riskCompliance: 4,
        processEfficiency: 4,
        reachBreadth: 5,
        estimatedEffort: 3,
        deliveryComplexity: 3
    });
    return workbook.xlsx.writeBuffer();
}

/**
 * Re-emit the rows that failed, in the template layout, with an Errors column so
 * the uploader can fix them in place and re-upload (valid rows already imported
 * are skipped by Request ID).
 */
async function buildErrorReportWorkbook(errors = []) {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Mosaic';
    const sheet = workbook.addWorksheet('Errors');
    sheet.columns = [
        ...TEMPLATE_FIELDS.map((field) => ({ header: field.header, key: field.key, width: field.kind === 'text' ? 32 : 16 })),
        { header: 'Errors', key: '__errors', width: 60 }
    ];
    sheet.getRow(1).font = { bold: true };
    for (const entry of errors) {
        const raw = entry.raw || {};
        const row = {};
        for (const field of TEMPLATE_FIELDS) {
            row[field.key] = raw[field.key] != null ? raw[field.key] : '';
        }
        row.__errors = Array.isArray(entry.messages) ? entry.messages.join(' ') : String(entry.messages || '');
        sheet.addRow(row);
    }
    return workbook.xlsx.writeBuffer();
}

module.exports = {
    TEMPLATE_FIELDS,
    TEMPLATE_HEADERS,
    VALUE_KEYS,
    EFFORT_KEYS,
    normalizeHeader,
    cellToString,
    parseYesNo,
    parseScore,
    readWorkbook,
    parseRow,
    computeImportScores,
    buildTemplateWorkbook,
    buildErrorReportWorkbook
};
