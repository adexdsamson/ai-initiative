const mongoose = require('mongoose');

/**
 * Immutable snapshot of scoring rubrics, weights and financial bands.
 * Cases stamp rubricVersion so historical scores stay reproducible.
 */

const DimensionSchema = new mongoose.Schema({
    key: { type: String, required: true, trim: true, maxlength: 64 },
    label: { type: String, required: true, trim: true, maxlength: 200 },
    weight: { type: Number, required: true, min: 0, max: 1 },
    /** Anchor text for scores 0..5 inclusive (length 6). */
    anchors: [{ type: String, maxlength: 180 }]
}, { _id: false });

const FinancialBandSchema = new mongoose.Schema({
    score: { type: Number, required: true, min: 0, max: 5 },
    rating: { type: String, trim: true, maxlength: 40 },
    label: { type: String, trim: true, maxlength: 200 },
    min: { type: Number, required: true, min: 0 },
    max: { type: Number, required: true, min: 0 },
    guidance: { type: String, trim: true, maxlength: 1000 }
}, { _id: false });

const PriorityWeightsSchema = new mongoose.Schema({
    value: { type: Number, default: 0.5, min: 0, max: 1 },
    effortInverse: { type: Number, default: 0.2, min: 0, max: 1 },
    financial: { type: Number, default: 0.3, min: 0, max: 1 }
}, { _id: false });

const PRIORITY_SOURCES = ['value', 'effort', 'financial'];
const PRIORITY_TRANSFORMS = ['direct', 'inverse'];

/**
 * One addend of the priority formula: a score input, an optional inversion
 * (5 − score, used so lower effort scores rank higher), and its weight.
 */
const PriorityTermSchema = new mongoose.Schema({
    key: { type: String, required: true, trim: true, maxlength: 64 },
    label: { type: String, trim: true, maxlength: 80 },
    source: { type: String, enum: PRIORITY_SOURCES, required: true },
    transform: { type: String, enum: PRIORITY_TRANSFORMS, default: 'direct' },
    weight: { type: Number, required: true, min: 0, max: 1 }
}, { _id: false });

/**
 * Admin-composed priority formula. `priorityWeights` is kept in sync as the
 * flattened legacy view so older readers keep working.
 */
const PriorityFormulaSchema = new mongoose.Schema({
    terms: { type: [PriorityTermSchema], default: [] }
}, { _id: false });

const BandRangeSchema = new mongoose.Schema({
    band: { type: String, enum: ['P1', 'P2', 'P3', 'P4'], required: true },
    min: { type: Number, required: true },
    max: { type: Number, required: true },
    label: { type: String, maxlength: 80 }
}, { _id: false });

const RubricVersionSchema = new mongoose.Schema({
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
    name: { type: String, trim: true, maxlength: 120, default: 'Mosaic v2 scoring rubric' },
    valueDimensions: { type: [DimensionSchema], default: [] },
    effortDimensions: { type: [DimensionSchema], default: [] },
    financialBands: { type: [FinancialBandSchema], default: [] },
    priorityWeights: { type: PriorityWeightsSchema, default: () => ({}) },
    priorityFormula: { type: PriorityFormulaSchema, default: () => ({}) },
    bandRanges: { type: [BandRangeSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    /** Why this version was published. Required by the publish endpoint. */
    changeNote: { type: String, trim: true, maxlength: 1000, default: '' },
    activatedAt: { type: Date },
    createdAt: { type: Date, default: Date.now }
});

RubricVersionSchema.index({ organization: 1, version: 1 }, { unique: true });
RubricVersionSchema.index(
    { organization: 1, status: 1 },
    { unique: true, partialFilterExpression: { status: 'active' } }
);

module.exports = mongoose.model('RubricVersion', RubricVersionSchema);
module.exports.PRIORITY_SOURCES = PRIORITY_SOURCES;
module.exports.PRIORITY_TRANSFORMS = PRIORITY_TRANSFORMS;
