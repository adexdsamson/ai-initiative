const mongoose = require('mongoose');

/**
 * Mosaic v2 Case — replaces Project for new demand.
 * System fields are explicit (rules/scoring reference them by path).
 * Descriptive answers live in formData (versioned form definition later).
 */

const YesNo = { type: String, enum: ['Yes', 'No', ''], default: '' };

const AttachmentSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 255 },
    category: { type: String, required: true, trim: true, maxlength: 120 },
    categoryId: { type: String, trim: true, maxlength: 64 },
    version: { type: Number, min: 1, default: 1 },
    /** Server-owned local path key, e.g. cases/{orgId}/{uuid}.pdf — never a client path */
    storageKey: { type: String, trim: true, maxlength: 512 },
    mimeType: { type: String, trim: true, maxlength: 120 },
    sizeBytes: { type: Number, min: 0 },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    uploadedAt: { type: Date, default: Date.now }
}, { _id: true });

const Gate1Schema = new mongoose.Schema({
    r1a: YesNo,
    r1b: YesNo,
    r2: YesNo,
    r1aImplementationDate: { type: String, trim: true, maxlength: 10, default: '' }
}, { _id: false });

const Gate1CertifiedSchema = new mongoose.Schema({
    r1a: { type: Boolean, default: false },
    r1b: { type: Boolean, default: false },
    r2: { type: Boolean, default: false }
}, { _id: false });

const ValueScoresSchema = new mongoose.Schema({
    customerImpact: { type: Number, min: 0, max: 5 },
    strategicAlignment: { type: Number, min: 0, max: 5 },
    riskCompliance: { type: Number, min: 0, max: 5 },
    processEfficiency: { type: Number, min: 0, max: 5 },
    reachBreadth: { type: Number, min: 0, max: 5 }
}, { _id: false });

const EffortScoresSchema = new mongoose.Schema({
    estimatedEffort: { type: Number, min: 0, max: 5 },
    deliveryComplexity: { type: Number, min: 0, max: 5 }
}, { _id: false });

/** Who first entered a value or effort score. See services/scoreAmendments.js. */
const ScoreEntrySchema = new mongoose.Schema({
    section: { type: String, enum: ['value', 'effort'], required: true },
    key: { type: String, required: true, maxlength: 60 },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date }
}, { _id: false });

/** A validator changed a value or effort score. Keeps the original score and who entered it. */
const ScoreAmendmentSchema = new mongoose.Schema({
    section: { type: String, enum: ['value', 'effort'], required: true },
    key: { type: String, required: true, maxlength: 60 },
    originalScore: { type: Number, min: 0, max: 5 },
    originalBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    originalAt: { type: Date },
    amendedScore: { type: Number, min: 0, max: 5 },
    reason: { type: String, maxlength: 4000 },
    amendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    amendedAt: { type: Date }
}, { _id: false });

const AiProposalSchema = new mongoose.Schema({
    score: { type: Number, min: 0, max: 5 },
    rationale: { type: String, maxlength: 2000 },
    citation: { type: String, maxlength: 500 },
    lowConfidence: { type: Boolean, default: false }
}, { _id: false });

const CASE_STATUSES = [
    'Draft',
    'Resubmission',
    'Suspended',
    'Solution Clearance',
    'Gate 1 Validation',
    'Gate 2 Assessment',
    'Gate 2 Validation',
    'CIO Review',
    'Approved',
    'Admitted',
    'Deprioritized',
    'Rejected',
    /** Closed at Solution Clearance: an existing solution already meets the need. */
    'Redirected'
];

const BANDS = ['R1', 'R2', 'P1', 'P2', 'P3', 'P4'];

const CaseSchema = new mongoose.Schema({
    caseId: {
        type: String,
        required: true,
        trim: true,
        maxlength: 32
    },
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        index: true
    },
    department: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Department',
        default: null,
        index: true
    },
    requester: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true
    },
    status: {
        type: String,
        enum: CASE_STATUSES,
        default: 'Draft',
        index: true
    },

    // --- System fields (routing / scoring / analytics) ---
    title: { type: String, trim: true, maxlength: 200, default: '' },
    groupDivision: { type: String, trim: true, maxlength: 120, default: '' },
    groupDivisionOther: { type: String, trim: true, maxlength: 120, default: '' },
    projectType: { type: String, trim: true, maxlength: 120, default: '' },
    platform: { type: String, trim: true, maxlength: 120, default: '' },
    platformOther: { type: String, trim: true, maxlength: 120, default: '' },
    digitalProduct: { type: String, trim: true, maxlength: 120, default: '' },
    /**
     * Soft routing tag for filtering (never blocks submit).
     * Derived from platform / digitalProduct: standard | seabaas | digital_product
     */
    intakeRoute: {
        type: String,
        enum: ['standard', 'seabaas', 'digital_product'],
        default: 'standard',
        index: true
    },
    swrReference: { type: String, trim: true, maxlength: 80, default: '' },
    estimatedAnnualValueNgn: { type: Number, min: 0, default: 0 },
    financialBasis: { type: String, trim: true, maxlength: 4000, default: '' },
    gate1: { type: Gate1Schema, default: () => ({}) },
    gate1Certified: { type: Gate1CertifiedSchema, default: () => ({}) },

    // --- Descriptive fields (admin-editable form definition later) ---
    formData: { type: Object, default: {} },
    formVersion: { type: String, trim: true, maxlength: 40, default: 'intake-v2.0' },
    formDefinition: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'FormDefinition',
        default: null
    },
    formDefinitionVersion: { type: Number, min: 1 },
    /**
     * Task routing version (TaskTemplateSet.version) this case was submitted under.
     * Every task the case opens, including send-back reopenings, is routed by that
     * version, so publishing new routing only affects cases submitted afterwards.
     */
    taskTemplateVersion: { type: Number, min: 1 },

    attachments: { type: [AttachmentSchema], default: [] },

    // --- Gate 2 scores (approved inputs only once certified) ---
    financialScore: { type: Number, min: 0, max: 5 },
    financialCertified: { type: Boolean, default: false },
    /**
     * Set when the Financial Validator changed the band-mapped financial score. Keeps the score the
     * system proposed beside the one decided, with the reason. Cleared when the amount is re-estimated.
     */
    financialScoreAmendment: {
        derivedScore: { type: Number, min: 0, max: 5 },
        amendedScore: { type: Number, min: 0, max: 5 },
        reason: { type: String, maxlength: 4000 },
        amendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        amendedAt: { type: Date }
    },
    /** Who first entered each value / effort score, and the validator changes made to them. */
    scoreEntries: { type: [ScoreEntrySchema], default: [] },
    scoreAmendments: { type: [ScoreAmendmentSchema], default: [] },
    valueScores: { type: ValueScoresSchema, default: undefined },
    valueCertified: { type: Boolean, default: false },
    effortScores: { type: EffortScoresSchema, default: undefined },
    effortCertified: { type: Boolean, default: false },
    /** While set, Gate 2 stays on that assessment and sibling approvals are left in place. */
    assessmentRework: { type: String, enum: ['', 'financial', 'effort'], default: '' },
    aiProposals: {
        type: {
            customerImpact: AiProposalSchema,
            strategicAlignment: AiProposalSchema,
            riskCompliance: AiProposalSchema,
            processEfficiency: AiProposalSchema,
            reachBreadth: AiProposalSchema
        },
        default: undefined
    },

    valueScore: { type: Number },
    effortScore: { type: Number },
    priorityScore: { type: Number },
    band: { type: String, enum: BANDS },
    globalRank: { type: Number, min: 1 },
    rubricVersion: { type: String, trim: true, maxlength: 40, default: 'rubric-v1' },
    rubricDefinition: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'RubricVersion',
        default: null
    },
    rubricDefinitionVersion: { type: Number, min: 1 },
    bpoAssessmentNarrative: { type: String, maxlength: 4000, default: '' },
    valueProposalSource: { type: String, enum: ['ai', 'heuristic', ''], default: '' },

    /**
     * Send-back that stays a live request. The requester edits intake;
     * Gate 1 tasks stay open. Later stages stay paused until resubmit.
     */
    /** Status to restore when the requester resumes a suspended case. */
    suspendedFrom: { type: String, maxlength: 40, default: '' },

    resubmission: {
        returnTo: { type: String, enum: ['Solution Clearance', 'Gate 1 Validation'] },
        scopedSection: { type: String, maxlength: 80, default: '' },
        reason: { type: String, maxlength: 2000, default: '' },
        /** Fingerprint of the sent-back section at send-back time. A resubmit that matches it changed nothing. */
        baseline: { type: String, maxlength: 64, default: '' },
        /**
         * Intake as it stood when the case was sent back. The requester saves a draft
         * before resubmitting, so the change list is read from this copy.
         */
        intakeBefore: { type: mongoose.Schema.Types.Mixed }
    },

    /** Set when Solution Clearance redirects the request to an existing solution. */
    redirect: {
        solutionReference: { type: String, trim: true, maxlength: 120 },
        reason: { type: String, maxlength: 4000 },
        redirectedAt: { type: Date },
        redirectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
    },

    submittedAt: { type: Date },
    decidedAt: { type: Date },
    decisionReason: { type: String, maxlength: 4000 },

    /**
     * Provenance. `bulk-import` cases are legacy initiatives loaded from the client
     * template; `importRef` is the client's own Request ID (idempotency key) and
     * `importBatch` links back to the upload that created the row.
     */
    source: { type: String, enum: ['intake', 'bulk-import'], default: 'intake', index: true },
    importRef: { type: String, trim: true, maxlength: 120, default: '' },
    importBatch: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'BulkImport',
        default: null,
        index: true
    },

    /**
     * Admission sits after CIO approval. Prioritisation scores stay on the case;
     * this block records who moved it into or out of the admitted queue.
     */
    admission: {
        admittedAt: { type: Date },
        admittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        rankAtAdmission: { type: Number, min: 1 },
        priorityScoreAtAdmission: { type: Number },
        bandAtAdmission: { type: String, enum: BANDS },
        rubricVersionAtAdmission: { type: String, trim: true, maxlength: 40 },
        deprioritizedAt: { type: Date },
        deprioritizedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        deprioritizeReason: { type: String, trim: true, maxlength: 4000 }
    },

    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

CaseSchema.index({ organization: 1, caseId: 1 }, { unique: true });
CaseSchema.index({ organization: 1, status: 1, submittedAt: -1 });
CaseSchema.index({ organization: 1, requester: 1, status: 1 });
CaseSchema.index({ organization: 1, band: 1, priorityScore: -1 });
// Legacy Request IDs are unique per org so a re-upload of the same file is idempotent.
CaseSchema.index(
    { organization: 1, importRef: 1 },
    { unique: true, partialFilterExpression: { importRef: { $type: 'string', $gt: '' } } }
);

CaseSchema.pre('save', function updateTimestamp(next) {
    this.updatedAt = new Date();
    next();
});

module.exports = mongoose.model('Case', CaseSchema);
module.exports.CASE_STATUSES = CASE_STATUSES;
module.exports.BANDS = BANDS;
