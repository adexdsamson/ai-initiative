const mongoose = require('mongoose');

const EFFECT_TYPES = [
    'SET_TIER',
    'ROUTE_TO_STAGE',
    'SET_FLAG',
    'BLOCK_SUBMISSION',
    'REQUIRE_EVIDENCE',
    'CREATE_TASK',
    'SET_BAND'
];

const RuleSchema = new mongoose.Schema({
    name: { type: String, required: true, maxlength: 120 },
    description: { type: String, maxlength: 2000 },
    /**
     * AI-mode prose prompt. Optional when evaluation is DETERMINISTIC
     * (kept for admin readability / search).
     */
    criteria: { type: String, maxlength: 4000, default: '' },
    weight: { type: Number, min: 1, max: 10, default: 1 },
    isMandatory: { type: Boolean, default: false },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', required: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
    isActive: { type: Boolean, default: true },
    isSystem: { type: Boolean, default: false },
    isHidden: { type: Boolean, default: false },
    category: { type: String },
    /** AI = LLM prose eval (advisory). DETERMINISTIC = structured condition (may gate). */
    evaluation: {
        type: String,
        enum: ['AI', 'DETERMINISTIC'],
        default: 'AI'
    },
    condition: {
        field: { type: String, trim: true, maxlength: 120 },
        operator: {
            type: String,
            enum: ['eq', 'neq', 'in', 'nin', 'exists', 'gt', 'gte', 'lt', 'lte', ''],
            default: ''
        },
        value: { type: mongoose.Schema.Types.Mixed }
    },
    effects: [{
        type: {
            type: String,
            enum: EFFECT_TYPES
        },
        params: { type: mongoose.Schema.Types.Mixed, default: {} }
    }],
    embeddingStatus: {
        state: {
            type: String,
            enum: ['pending', 'indexed', 'failed', 'disabled'],
            default: 'pending'
        },
        indexedAt: { type: Date, default: null },
        lastAttemptAt: { type: Date, default: null },
        source: { type: String, default: '' },
        error: { type: String, default: '' }
    },
    systemRuleId: { type: Number },
    createdAt: { type: Date, default: Date.now }
});

// Deterministic rules do not need embeddings.
RuleSchema.pre('validate', function disableEmbeddingForDeterministic(next) {
    if (this.evaluation === 'DETERMINISTIC') {
        if (!this.embeddingStatus) this.embeddingStatus = {};
        this.embeddingStatus.state = 'disabled';
        if (!this.criteria) this.criteria = this.name || 'Deterministic rule';
    }
    next();
});

module.exports = mongoose.model('Rule', RuleSchema);
module.exports.EFFECT_TYPES = EFFECT_TYPES;
