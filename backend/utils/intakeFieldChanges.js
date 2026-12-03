/**
 * Field-level diff of a request at resubmission.
 *
 * The audit log stores the result (before, after, and metadata.changes). The case
 * timeline reads that same audit entry, so the two stay in step.
 */

const INTAKE_FIELDS = [
    ['title', 'Title'],
    ['groupDivision', 'Group / division'],
    ['groupDivisionOther', 'Specify group / division'],
    ['projectType', 'Project type'],
    ['platform', 'Platform'],
    ['platformOther', 'Specify platform'],
    ['digitalProduct', 'Digital product'],
    ['swrReference', 'SWR reference'],
    ['financialBasis', 'Business justification'],
    ['estimatedAnnualValueNgn', 'Estimated annual value (NGN)']
];

const GATE1_FIELDS = [
    ['r1a', 'Gate 1 R1(a)'],
    ['r1aImplementationDate', 'Implementation timeline'],
    ['r1b', 'Gate 1 R1(b)'],
    ['r2', 'Gate 1 R2']
];

function plain(value) {
    if (value && typeof value.toObject === 'function') return value.toObject();
    return value;
}

function humanize(key) {
    const spaced = String(key || '')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .trim();
    return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : 'Evidence';
}

/** YYYY-MM-DD is how the date field is stored; the timeline shows the same day a person would write. */
function present(value) {
    if (value === undefined || value === null || value === '') return '';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
    if (Array.isArray(value)) {
        return value.map((item) => present(item)).filter(Boolean).join(', ');
    }
    const text = String(value).trim();
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    return text;
}

function same(left, right) {
    return present(left) === present(right);
}

function pushChange(out, label, before, after) {
    const was = present(before);
    const now = present(after);
    if (!label || was === now) return;
    out.push({ label, before: was, after: now });
}

/**
 * The intake to compare a resubmit against. Prefer the copy taken at send-back:
 * saving the draft writes the edits onto the case before submit reads it.
 */
function resubmissionBaseline(caseDoc) {
    const stored = caseDoc?.resubmission?.intakeBefore;
    if (stored && typeof stored === 'object') return stored;
    return intakeSnapshot(caseDoc);
}

/** Comparable copy of the intake, taken before the resubmit overwrites the case. */
function intakeSnapshot(caseDoc) {
    const gate1 = plain(caseDoc?.gate1) || {};
    const formData = plain(caseDoc?.formData) || {};
    const snapshot = { gate1: {}, formData: { ...formData }, attachments: [] };
    for (const [key] of INTAKE_FIELDS) snapshot[key] = caseDoc?.[key] ?? '';
    for (const [key] of GATE1_FIELDS) snapshot.gate1[key] = gate1[key] ?? '';
    snapshot.attachments = (caseDoc?.attachments || []).map((file) => {
        const src = plain(file) || {};
        return {
            name: src.name || '',
            category: src.category || '',
            categoryId: src.categoryId || '',
            storageKey: src.storageKey || '',
            version: src.version || 1
        };
    });
    return snapshot;
}

function categoryLabel(file, categories) {
    const match = (categories || []).find((category) => category?.categoryId && category.categoryId === file.categoryId);
    if (match?.label) return match.label;
    if (file.category && file.category !== file.categoryId) return file.category;
    return humanize(file.categoryId || file.category || 'Evidence');
}

function fileSignature(files) {
    return files
        .map((file) => `${file.storageKey || ''}|${file.name || ''}|${file.version || 1}`)
        .sort()
        .join('\n');
}

function fileNames(files) {
    return files
        .map((file) => file.name || 'File')
        .sort((a, b) => a.localeCompare(b))
        .join(', ');
}

function collectEvidence(out, beforeFiles, afterFiles, categories) {
    const groups = new Map();
    const add = (file, side) => {
        const label = categoryLabel(file, categories);
        const group = groups.get(label) || { before: [], after: [] };
        group[side].push(file);
        groups.set(label, group);
    };
    for (const file of beforeFiles || []) add(file, 'before');
    for (const file of afterFiles || []) add(file, 'after');

    for (const [label, group] of groups) {
        if (fileSignature(group.before) === fileSignature(group.after)) continue;
        let after = fileNames(group.after);
        if (after && after === fileNames(group.before)) after = `${after} (replaced)`;
        pushChange(out, label, fileNames(group.before), after);
    }
}

/**
 * @param {object} before snapshot from intakeSnapshot
 * @param {object} after snapshot from intakeSnapshot
 * @param {object} [formDefinition]
 * @returns {{label: string, before: string, after: string}[]}
 */
function describeIntakeChanges(before, after, formDefinition = null) {
    const changes = [];
    const prior = before || {};
    const next = after || {};

    for (const [key, label] of INTAKE_FIELDS) {
        pushChange(changes, label, prior[key], next[key]);
    }
    const priorGate = prior.gate1 || {};
    const nextGate = next.gate1 || {};
    for (const [key, label] of GATE1_FIELDS) {
        pushChange(changes, label, priorGate[key], nextGate[key]);
    }

    const fields = Array.isArray(formDefinition?.fields) ? formDefinition.fields : [];
    const labels = new Map(fields.map((field) => [field.fieldId, field.label || humanize(field.fieldId)]));
    const priorData = prior.formData || {};
    const nextData = next.formData || {};
    const orderedIds = [
        ...fields.map((field) => field.fieldId).filter(Boolean),
        ...Object.keys({ ...priorData, ...nextData }).filter((id) => !labels.has(id)).sort()
    ];
    const seen = new Set();
    for (const fieldId of orderedIds) {
        if (!fieldId || seen.has(fieldId)) continue;
        seen.add(fieldId);
        if (same(priorData[fieldId], nextData[fieldId])) continue;
        pushChange(changes, labels.get(fieldId) || humanize(fieldId), priorData[fieldId], nextData[fieldId]);
    }

    const categories = formDefinition?.documentCategories || [];
    collectEvidence(changes, prior.attachments, next.attachments, categories);
    return changes;
}

/** Text for the audit row: one line per changed field, old value then new value. */
function formatIntakeChangeAudit(changes) {
    const list = Array.isArray(changes) ? changes : [];
    const side = (name) => list.map((change) => `${change.label}: ${change[name] || '—'}`).join('\n');
    const summary = list
        .map((change) => `${change.label}: ${change.before || '—'} → ${change.after || '—'}`)
        .join('; ');
    return {
        description: summary ? `Resubmitted after changes. ${summary}` : 'Resubmitted after changes',
        before: side('before'),
        after: side('after')
    };
}

/** The timeline line for one resubmit audit entry. Empty when that entry recorded no fields. */
function resubmissionChangeDetail(metadata) {
    const changes = Array.isArray(metadata?.changes) ? metadata.changes : [];
    return changes
        .map((change) => {
            const label = typeof change?.label === 'string' ? change.label.trim() : '';
            if (!label) return '';
            const before = typeof change.before === 'string' ? change.before.trim() : '';
            const after = typeof change.after === 'string' ? change.after.trim() : '';
            return `${label}: ${before || '—'} → ${after || '—'}`;
        })
        .filter(Boolean)
        .join('\n');
}

module.exports = {
    intakeSnapshot,
    resubmissionBaseline,
    describeIntakeChanges,
    formatIntakeChangeAudit,
    resubmissionChangeDetail
};
