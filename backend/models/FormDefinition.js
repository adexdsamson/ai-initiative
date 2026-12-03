const mongoose = require('mongoose');

/**
 * Versioned intake form definition per organisation.
 *
 * System fields (gate1, platform, financial estimate, etc.) live on Case.
 * Descriptive fields and document categories are defined here so admins can
 * add/rename/reorder without a release. Cases stamp formVersion so historical
 * submissions still render after a publish.
 *
 * fieldId / categoryId are stable forever; labels may change.
 */

const FIELD_TYPES = [
    'text',
    'textarea',
    'number',
    'select',
    'multiselect',
    'boolean',
    'date'
];

/**
 * Mirrors the subset of deterministicRuleEngine.ALLOWED_OPERATORS that admins can
 * pick in Settings, plus '' for "no condition".
 */
const CONDITION_OPERATORS = [
    'eq',
    'neq',
    'in',
    'nin',
    'exists',
    'gt',
    'gte',
    'lt',
    'lte',
    ''
];

const FormFieldSchema = new mongoose.Schema({
    fieldId: {
        type: String,
        required: true,
        trim: true,
        maxlength: 64,
        match: /^[a-z][a-zA-Z0-9_]{1,63}$/
    },
    label: { type: String, required: true, trim: true, maxlength: 200 },
    type: { type: String, enum: FIELD_TYPES, required: true },
    required: { type: Boolean, default: false },
    maxLength: { type: Number, min: 1, max: 20000, default: 4000 },
    options: [{ type: String, trim: true, maxlength: 200 }],
    helpText: { type: String, trim: true, maxlength: 1000, default: '' },
    section: { type: String, trim: true, maxlength: 80, default: 'Details' },
    order: { type: Number, default: 0 },
    minLength: { type: Number, min: 0, max: 20000, default: 0 }
}, { _id: false });

const DocumentCategorySchema = new mongoose.Schema({
    categoryId: {
        type: String,
        required: true,
        trim: true,
        maxlength: 64,
        match: /^[a-z][a-zA-Z0-9_]{1,63}$/
    },
    label: { type: String, required: true, trim: true, maxlength: 200 },
    /** Always required on submit when true. */
    required: { type: Boolean, default: false },
    /**
     * Optional conditional requirement, e.g. gate1.r1a === Yes.
     * Evaluated by the deterministic rule engine / submit validator.
     */
    requiredWhen: {
        field: { type: String, trim: true, maxlength: 120 },
        operator: {
            type: String,
            enum: CONDITION_OPERATORS,
            default: ''
        },
        value: { type: mongoose.Schema.Types.Mixed }
    },
    order: { type: Number, default: 0 }
}, { _id: false });

const FormDefinitionSchema = new mongoose.Schema({
    organization: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Organization',
        required: true,
        index: true
    },
    version: { type: Number, required: true, min: 1 },
    status: {
        type: String,
        enum: ['draft', 'active', 'archived'],
        default: 'draft',
        index: true
    },
    name: { type: String, trim: true, maxlength: 120, default: 'Case intake' },
    fields: { type: [FormFieldSchema], default: [] },
    documentCategories: { type: [DocumentCategorySchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    /** Why this version was published. Required by the publish endpoint. */
    changeNote: { type: String, trim: true, maxlength: 1000, default: '' },
    /**
     * TEMPORARY (remove with applyJustificationLabelOnce in formDefinitionService).
     * Set once an existing form has been checked for the old seeded "problem statement"
     * label, so a later edit is not overwritten.
     */
    justificationLabelAppliedAt: { type: Date, default: null },
    activatedAt: { type: Date },
    createdAt: { type: Date, default: Date.now }
});

FormDefinitionSchema.index({ organization: 1, version: 1 }, { unique: true });
FormDefinitionSchema.index(
    { organization: 1, status: 1 },
    { unique: true, partialFilterExpression: { status: 'active' } }
);

module.exports = mongoose.model('FormDefinition', FormDefinitionSchema);
module.exports.FIELD_TYPES = FIELD_TYPES;
module.exports.CONDITION_OPERATORS = CONDITION_OPERATORS;