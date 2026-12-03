/**
 * Builds a downloadable decision-record PDF for a Case.
 * Covers submission, Gate 1, scores, task timeline and final decision.
 */

const PDFDocument = require('pdfkit');
const { sanitizePlainText } = require('../utils/sanitizeInitiativeForm');
const { isOtherChoice } = require('./referenceDataService');

function text(value, max = 2000) {
    return sanitizePlainText(value == null ? '' : String(value), max) || '—';
}

function writeSection(doc, title) {
    doc.moveDown(0.6);
    doc.fontSize(13).fillColor('#111').text(title, { underline: true });
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor('#222');
}

function writeKv(doc, label, value) {
    doc.font('Helvetica-Bold').text(`${label}: `, { continued: true });
    doc.font('Helvetica').text(text(value));
}

/** Calculated scores are written to two decimal places (3.6 shows as 3.60). */
function twoDecimals(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(2) : value;
}

function personName(user) {
    if (!user || typeof user !== 'object') return '';
    return [user.firstName, user.lastName].filter(Boolean).join(' ').trim()
        || user.username
        || user.email
        || '';
}

/** One line per score a validator changed: the original, who entered it, the new score, who changed it, why. */
function writeScoreAmendments(doc, caseDoc, section) {
    const rows = (Array.isArray(caseDoc.scoreAmendments) ? caseDoc.scoreAmendments : [])
        .map((row) => (row.toObject ? row.toObject() : row))
        .filter((row) => row.section === section);
    rows.forEach((row) => {
        const enteredBy = personName(row.originalBy);
        const changedBy = personName(row.amendedBy);
        writeKv(
            doc,
            `${section === 'value' ? 'Value' : 'Effort'} · ${row.key} changed`,
            `original ${row.originalScore}${enteredBy ? ` (entered by ${enteredBy})` : ''}`
            + ` → ${row.amendedScore}${changedBy ? ` (changed by ${changedBy})` : ''}`
            + `: ${text(row.reason, 500)}`
        );
    });
}

/**
 * @param {object} caseDoc
 * @param {Array} tasks
 * @param {Array} [auditEntries] — optional lean AuditLog rows
 * @returns {Promise<Buffer>}
 */
function buildDecisionRecordPdf(caseDoc, tasks = [], auditEntries = []) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ margin: 50, size: 'A4' });
        const chunks = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        doc.fontSize(18).text('Mosaic — Decision Record', { align: 'left' });
        doc.fontSize(10).fillColor('#555').text(`Generated ${new Date().toISOString()}`);
        doc.fillColor('#222');

        writeSection(doc, 'Case');
        writeKv(doc, 'Case ID', caseDoc.caseId);
        writeKv(doc, 'Title', caseDoc.title);
        writeKv(doc, 'Status', caseDoc.status);
        const groupLabel = isOtherChoice(caseDoc.groupDivision)
            ? (caseDoc.groupDivisionOther || caseDoc.groupDivision)
            : caseDoc.groupDivision;
        const platformLabel = isOtherChoice(caseDoc.platform)
            ? (caseDoc.platformOther || caseDoc.platform)
            : caseDoc.platform;
        writeKv(doc, 'Group / Division', groupLabel);
        writeKv(doc, 'Project type', caseDoc.projectType);
        writeKv(doc, 'Platform', platformLabel);
        writeKv(doc, 'Intake route', caseDoc.intakeRoute || 'standard');
        writeKv(doc, 'Submitted at', caseDoc.submittedAt ? new Date(caseDoc.submittedAt).toISOString() : '');
        writeKv(doc, 'Form version', caseDoc.formVersion);
        writeKv(doc, 'Rubric version', caseDoc.rubricVersion);

        writeSection(doc, 'Business justification');
        writeKv(doc, 'Statement', caseDoc.financialBasis);
        const form = caseDoc.formData || {};
        Object.entries(form).forEach(([key, value]) => {
            if (value == null || value === '') return;
            writeKv(doc, key, value);
        });

        writeSection(doc, 'Financial estimate');
        writeKv(doc, 'Estimated annual NGN', caseDoc.estimatedAnnualValueNgn);
        writeKv(doc, 'BPO narrative', caseDoc.bpoAssessmentNarrative);

        writeSection(doc, 'Gate 1');
        writeKv(doc, 'R1(a)', `${caseDoc.gate1?.r1a || ''} (certified: ${Boolean(caseDoc.gate1Certified?.r1a)})`);
        if (caseDoc.gate1?.r1a === 'Yes' && caseDoc.gate1?.r1aImplementationDate) {
            writeKv(doc, 'R1(a) implementation', caseDoc.gate1.r1aImplementationDate);
        }
        writeKv(doc, 'R1(b)', `${caseDoc.gate1?.r1b || ''} (certified: ${Boolean(caseDoc.gate1Certified?.r1b)})`);
        writeKv(doc, 'R2', `${caseDoc.gate1?.r2 || ''} (certified: ${Boolean(caseDoc.gate1Certified?.r2)})`);

        writeSection(doc, 'Attachments');
        const attachments = Array.isArray(caseDoc.attachments) ? caseDoc.attachments : [];
        if (!attachments.length) {
            doc.text('None');
        } else {
            attachments.forEach((a) => {
                doc.text(`• ${text(a.name, 200)} — ${text(a.category, 120)} (v${a.version || 1})`);
            });
        }

        writeSection(doc, 'Scores');
        writeKv(doc, 'Financial Impact (0-5)', caseDoc.financialScore);
        if (caseDoc.financialScoreAmendment?.amendedScore != null) {
            const amendment = caseDoc.financialScoreAmendment;
            writeKv(doc, 'Financial Impact band-mapped (0-5)', amendment.derivedScore);
            writeKv(doc, 'Financial score amended by validator', text(amendment.reason, 500));
        }
        writeKv(doc, 'Financial certified', caseDoc.financialCertified);
        if (caseDoc.valueScores) {
            const vs = caseDoc.valueScores.toObject?.() || caseDoc.valueScores;
            Object.entries(vs).forEach(([k, v]) => writeKv(doc, `Value · ${k}`, v));
        }
        writeScoreAmendments(doc, caseDoc, 'value');
        writeKv(doc, 'Value score (weighted)', twoDecimals(caseDoc.valueScore));
        writeKv(doc, 'Value certified', caseDoc.valueCertified);
        if (caseDoc.effortScores) {
            const es = caseDoc.effortScores.toObject?.() || caseDoc.effortScores;
            Object.entries(es).forEach(([k, v]) => writeKv(doc, `Effort · ${k}`, v));
        }
        writeScoreAmendments(doc, caseDoc, 'effort');
        writeKv(doc, 'Effort score (weighted)', twoDecimals(caseDoc.effortScore));
        writeKv(doc, 'Effort certified', caseDoc.effortCertified);
        writeKv(doc, 'Priority score', twoDecimals(caseDoc.priorityScore));
        writeKv(doc, 'Band', caseDoc.band);
        writeKv(doc, 'Global rank', caseDoc.globalRank);

        writeSection(doc, 'Task timeline');
        const sortedTasks = [...tasks].sort(
            (a, b) => new Date(a.assignedAt || 0) - new Date(b.assignedAt || 0)
        );
        if (!sortedTasks.length) {
            doc.text('No tasks recorded');
        } else {
            sortedTasks.forEach((t) => {
                doc.text(
                    `• ${t.type} — ${t.status}`
                    + (t.outcome ? ` / ${t.outcome}` : '')
                    + (t.scopedLabel ? ` [${t.scopedLabel}]` : '')
                    + (t.reason ? ` — ${text(t.reason, 300)}` : '')
                );
            });
        }

        if (auditEntries.length) {
            writeSection(doc, 'Audit trail (selected)');
            auditEntries.slice(-40).forEach((entry) => {
                doc.text(
                    `• ${entry.timestamp ? new Date(entry.timestamp).toISOString() : ''} `
                    + `${text(entry.action, 80)} — ${text(entry.description || entry.actor?.email, 200)}`
                );
            });
        }

        writeSection(doc, 'Admission');
        writeKv(doc, 'Admission status', caseDoc.status === 'Admitted' || caseDoc.status === 'Deprioritized' ? caseDoc.status : 'Not admitted');
        writeKv(doc, 'Admitted at', caseDoc.admission?.admittedAt ? new Date(caseDoc.admission.admittedAt).toISOString() : '');
        writeKv(doc, 'Admitted by', personName(caseDoc.admission?.admittedBy));
        writeKv(doc, 'Rank at admission', caseDoc.admission?.rankAtAdmission);
        writeKv(doc, 'Priority at admission', caseDoc.admission?.priorityScoreAtAdmission);
        writeKv(doc, 'Band at admission', caseDoc.admission?.bandAtAdmission);
        writeKv(doc, 'Rubric at admission', caseDoc.admission?.rubricVersionAtAdmission);
        writeKv(doc, 'Deprioritized at', caseDoc.admission?.deprioritizedAt ? new Date(caseDoc.admission.deprioritizedAt).toISOString() : '');
        writeKv(doc, 'Deprioritized by', personName(caseDoc.admission?.deprioritizedBy));
        writeKv(doc, 'Deprioritize reason', caseDoc.admission?.deprioritizeReason);

        writeSection(doc, 'Decision');
        writeKv(doc, 'Final status', caseDoc.status);
        writeKv(doc, 'Decided at', caseDoc.decidedAt ? new Date(caseDoc.decidedAt).toISOString() : '');
        writeKv(doc, 'Decision reason', caseDoc.decisionReason);

        doc.moveDown(1);
        doc.fontSize(8).fillColor('#666').text(
            'This record is generated from the case document, tasks and audit trail. '
            + 'Scores are calculated by the system from certified inputs under the stamped rubric version.',
            { align: 'left' }
        );

        doc.end();
    });
}

module.exports = {
    buildDecisionRecordPdf
};
