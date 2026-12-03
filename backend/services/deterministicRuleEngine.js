/**
 * Deterministic rule evaluation for intake gating and Gate 1 evidence/tasks.
 * AI-mode rules are ignored here — they must not block or route.
 */

const ALLOWED_OPERATORS = new Set(['eq', 'neq', 'in', 'nin', 'exists', 'gt', 'gte', 'lt', 'lte']);

const SYSTEM_FIELD_PATHS = new Set([
    'title',
    'groupDivision',
    'projectType',
    'platform',
    'digitalProduct',
    'swrReference',
    'estimatedAnnualValueNgn',
    'financialBasis',
    'gate1.r1a',
    'gate1.r1b',
    'gate1.r2',
    'status'
]);

const EFFECT_TYPES = new Set([
    'BLOCK_SUBMISSION',
    'REQUIRE_EVIDENCE',
    'CREATE_TASK',
    'SET_BAND',
    'SET_FLAG',
    'SET_TIER',
    'ROUTE_TO_STAGE'
]);

const TASK_TYPE_ALLOWLIST = new Set([
    'SOLUTION_CLEARANCE',
    'GATE1_REGULATORY',
    'GATE1_RISK',
    'GATE1_STRATEGY',
    'BPO_ASSESSMENT',
    'EFFORT_ASSESSMENT',
    'FINANCIAL_VALIDATION',
    'VALUE_VALIDATION',
    'EFFORT_VALIDATION',
    'CIO_DECISION',
    'REWORK'
]);

function isSafePath(path) {
    if (typeof path !== 'string' || path.length === 0 || path.length > 120) return false;
    if (path.includes('..') || path.includes('__proto__') || path.includes('constructor')) return false;
    if (SYSTEM_FIELD_PATHS.has(path)) return true;
    if (/^formData\.[a-z][a-zA-Z0-9_]{1,63}$/.test(path)) return true;
    if (/^gate1\.(r1a|r1b|r2)$/.test(path)) return true;
    return false;
}

function readPath(caseFields, path) {
    if (!isSafePath(path)) return undefined;
    if (path.startsWith('formData.')) {
        const key = path.slice('formData.'.length);
        return caseFields?.formData?.[key];
    }
    if (path.startsWith('gate1.')) {
        const key = path.slice('gate1.'.length);
        return caseFields?.gate1?.[key];
    }
    return caseFields?.[path];
}

function matchCondition(caseFields, condition) {
    if (!condition || typeof condition !== 'object') return false;
    const { field, operator, value } = condition;
    if (!isSafePath(field) || !ALLOWED_OPERATORS.has(operator)) return false;

    let actual = readPath(caseFields, field);
    if (actual === undefined || actual === null) actual = '';

    switch (operator) {
        case 'exists':
            return value ? actual !== undefined && actual !== null && actual !== ''
                : actual === undefined || actual === null || actual === '';
        case 'eq':
            return actual === value;
        case 'neq':
            return actual !== value;
        case 'in':
            return Array.isArray(value) && value.includes(actual);
        case 'nin':
            return Array.isArray(value) && !value.includes(actual);
        case 'gt':
            return Number(actual) > Number(value);
        case 'gte':
            return Number(actual) >= Number(value);
        case 'lt':
            return Number(actual) < Number(value);
        case 'lte':
            return Number(actual) <= Number(value);
        default:
            return false;
    }
}

/**
 * @param {object} caseFields — plain case-like object
 * @param {Array} rules — Rule docs (or lean objects)
 * @returns {{
 *   blocked: boolean,
 *   blockMessage: string|null,
 *   requiredEvidence: Array<{ category: string, min: number, ruleName: string }>,
 *   tasksToCreate: Array<{ taskType: string, roleKey?: string, ruleName: string }>
 * }}
 */
function evaluateDeterministicRules(caseFields, rules = []) {
    const result = {
        blocked: false,
        blockMessage: null,
        requiredEvidence: [],
        tasksToCreate: []
    };

    for (const rule of rules) {
        if (!rule || rule.isActive === false) continue;
        if (String(rule.evaluation || 'AI').toUpperCase() !== 'DETERMINISTIC') continue;
        if (!matchCondition(caseFields, rule.condition)) continue;

        const effects = Array.isArray(rule.effects) ? rule.effects : [];
        for (const effect of effects) {
            const type = String(effect?.type || '');
            if (!EFFECT_TYPES.has(type)) continue;
            const params = effect.params && typeof effect.params === 'object' ? effect.params : {};

            if (type === 'BLOCK_SUBMISSION') {
                result.blocked = true;
                const msg = typeof params.message === 'string' ? params.message.slice(0, 500) : '';
                result.blockMessage = msg || `Blocked by rule: ${rule.name || 'unnamed'}`;
            }

            if (type === 'REQUIRE_EVIDENCE') {
                const category = typeof params.category === 'string' ? params.category.slice(0, 120) : '';
                if (category) {
                    result.requiredEvidence.push({
                        category,
                        min: Math.max(1, Number(params.min) || 1),
                        ruleName: rule.name || ''
                    });
                }
            }

            if (type === 'CREATE_TASK') {
                const taskType = String(params.taskType || '');
                if (TASK_TYPE_ALLOWLIST.has(taskType)) {
                    result.tasksToCreate.push({
                        taskType,
                        roleKey: typeof params.roleKey === 'string' ? params.roleKey.slice(0, 80) : undefined,
                        ruleName: rule.name || ''
                    });
                }
            }
        }
    }

    return result;
}

/**
 * Seed payloads for Gate 1 evidence rules.
 * Digital Product is a soft `intakeRoute` tag on the case (see deriveIntakeRoute),
 * not a BLOCK_SUBMISSION seed.
 * criteria is a short description for admin UI; evaluation is DETERMINISTIC.
 */
function buildDefaultDeterministicRules(organizationId) {
    return [
        {
            name: 'R1(a) requires regulatory evidence',
            description: 'Gate 1 R1(a) Yes requires regulatory evidence and a validator task.',
            criteria: 'gate1.r1a is Yes',
            evaluation: 'DETERMINISTIC',
            condition: { field: 'gate1.r1a', operator: 'eq', value: 'Yes' },
            category: 'GATE',
            isMandatory: true,
            isSystem: true,
            isActive: true,
            organization: organizationId,
            effects: [
                {
                    type: 'REQUIRE_EVIDENCE',
                    params: { category: 'Regulatory directive or audit finding', min: 1 }
                },
                {
                    type: 'CREATE_TASK',
                    params: { taskType: 'GATE1_REGULATORY', roleKey: 'RegulatoryValidator' }
                }
            ]
        },
        {
            name: 'R1(b) requires risk evidence',
            description: 'Gate 1 R1(b) Yes requires risk evidence and a validator task.',
            criteria: 'gate1.r1b is Yes',
            evaluation: 'DETERMINISTIC',
            condition: { field: 'gate1.r1b', operator: 'eq', value: 'Yes' },
            category: 'GATE',
            isMandatory: true,
            isSystem: true,
            isActive: true,
            organization: organizationId,
            effects: [
                {
                    type: 'REQUIRE_EVIDENCE',
                    params: { category: 'Risk incident or operational-risk finding', min: 1 }
                },
                {
                    type: 'CREATE_TASK',
                    params: { taskType: 'GATE1_RISK', roleKey: 'RiskValidator' }
                }
            ]
        },
        {
            name: 'R2 requires strategy evidence',
            description: 'Gate 1 R2 Yes requires ExCo evidence; task created only when no R1 applies (enforced in workflow).',
            criteria: 'gate1.r2 is Yes',
            evaluation: 'DETERMINISTIC',
            condition: { field: 'gate1.r2', operator: 'eq', value: 'Yes' },
            category: 'GATE',
            isMandatory: true,
            isSystem: true,
            isActive: true,
            organization: organizationId,
            effects: [
                {
                    type: 'REQUIRE_EVIDENCE',
                    params: { category: 'ExCo approval or strategy paper', min: 1 }
                },
                {
                    type: 'CREATE_TASK',
                    params: { taskType: 'GATE1_STRATEGY', roleKey: 'StrategyValidator' }
                }
            ]
        }
    ];
}

/**
 * Soft intake routing tag for filtering — never blocks submission.
 * SEABaaS is now a platform value after digital-product consolidation.
 * @returns {'standard'|'seabaas'|'digital_product'}
 */
function deriveIntakeRoute(caseFields = {}) {
    const platform = String(caseFields.platform || '').trim().toLowerCase();
    if (platform === 'seabaas') return 'seabaas';
    return 'standard';
}

const INTAKE_ROUTE_LABELS = {
    standard: 'Standard',
    seabaas: 'SEABaaS',
    digital_product: 'Digital product'
};

/** Legacy system rule names that used to hard-block intake. */
const DEPRECATED_INTAKE_BLOCK_RULE_NAMES = [
    'SEABaaS platform block',
    'Named Digital Product block'
];

module.exports = {
    ALLOWED_OPERATORS,
    SYSTEM_FIELD_PATHS,
    EFFECT_TYPES,
    TASK_TYPE_ALLOWLIST,
    INTAKE_ROUTE_LABELS,
    DEPRECATED_INTAKE_BLOCK_RULE_NAMES,
    isSafePath,
    readPath,
    matchCondition,
    evaluateDeterministicRules,
    deriveIntakeRoute,
    buildDefaultDeterministicRules
};
