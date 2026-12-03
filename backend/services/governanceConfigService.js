const Role = require('../models/Role');
const WorkflowPolicy = require('../models/WorkflowPolicy');
const Rule = require('../models/Rule');
const { ensureDefaultFormDefinition } = require('./formDefinitionService');
const { ensureDefaultRubric } = require('./rubricService');
const { buildDefaultDeterministicRules, DEPRECATED_INTAKE_BLOCK_RULE_NAMES } = require('./deterministicRuleEngine');

/**
 * System roles seeded per organisation.
 * v1 roles remain so existing Project review routes keep working during cutover.
 * v2 roles power the Case / CaseTask workflow.
 */
const DEFAULT_ROLE_DEFINITIONS = [
    {
        key: 'Requester',
        name: 'Requester',
        description: 'Can submit initiatives and Mosaic v2 cases.',
        capabilities: ['projects.submit', 'cases.submit', 'cases.view.own']
    },
    {
        key: 'CenterOfExcellence',
        name: 'Center of Excellence',
        description: 'Performs tiered Center of Excellence review.',
        capabilities: ['projects.review.coe', 'dashboard.review', 'scoring.manage']
    },
    {
        key: 'GovernanceApprover',
        name: 'Governance Approver',
        description: 'Performs governance review and manages business rules.',
        capabilities: [
            'projects.review.governance',
            'rules.manage',
            'projects.override',
            'dashboard.review',
            'scoring.manage'
        ]
    },
    {
        key: 'ExecutiveApprover',
        name: 'Executive Approver',
        description: 'Performs final executive approvals and can manage system rules.',
        capabilities: [
            'projects.review.executive',
            'projects.review.governance',
            'rules.manage',
            'rules.manage.system',
            'projects.override',
            'dashboard.review',
            'scoring.manage'
        ]
    },
    // --- Mosaic v2 ---
    {
        key: 'SolutionClearance',
        name: 'Solution Clearance Validator',
        description: 'Confirms no existing solution already meets the need.',
        capabilities: ['cases.task.solution_clearance', 'cases.view', 'cases.admitted.view']
    },
    {
        key: 'RegulatoryValidator',
        name: 'Regulatory / Compliance Validator',
        description: 'Certifies Gate 1 R1(a) regulatory claims.',
        capabilities: ['cases.task.gate1.regulatory', 'cases.view', 'cases.admitted.view']
    },
    {
        key: 'RiskValidator',
        name: 'Operational Risk Validator',
        description: 'Certifies Gate 1 R1(b) operational risk claims.',
        capabilities: ['cases.task.gate1.risk', 'cases.view', 'cases.admitted.view']
    },
    {
        key: 'StrategyValidator',
        name: 'Strategy Validator',
        description: 'Certifies Gate 1 R2 strategic claims.',
        capabilities: ['cases.task.gate1.strategy', 'cases.view', 'cases.admitted.view']
    },
    {
        key: 'BpoEvaluator',
        name: 'BPO / Value Evaluator',
        description: 'Assesses business value and sets Financial Impact score.',
        capabilities: ['cases.task.bpo', 'cases.view', 'cases.admitted.view']
    },
    {
        key: 'EffortEvaluator',
        name: 'Effort Evaluator',
        description: 'Scores estimated effort and delivery complexity.',
        capabilities: ['cases.task.effort', 'cases.view', 'cases.admitted.view', 'cases.admitted.admit', 'cases.admitted.deprioritize', 'cases.portfolio.reprioritize']
    },
    {
        key: 'FinancialValidator',
        name: 'Financial Performance Validator',
        description: 'Validates financial assumptions and Naira value.',
        capabilities: ['cases.task.financial', 'cases.view', 'cases.admitted.view']
    },
    {
        key: 'ValueValidator',
        name: 'Value Validator',
        description: 'Certifies or corrects the system-generated value score.',
        capabilities: ['cases.task.value', 'cases.view', 'cases.admitted.view']
    },
    {
        key: 'EffortValidator',
        name: 'Effort Validator',
        description: 'Validates the cost and effort assessment.',
        capabilities: ['cases.task.effort_validation', 'cases.view', 'cases.admitted.view']
    },
    {
        key: 'Cio',
        name: 'CIO / Technology Delegate',
        description: 'Final consolidated approval, scoped rework, or rejection.',
        capabilities: ['cases.decide', 'cases.view', 'dashboard.review', 'cases.admitted.view', 'cases.view.all']
    }
];

const DEFAULT_SCORING_WEIGHTS = {
    strategicAlignment: 25,
    regulatoryRisk: 25,
    businessImpact: 20,
    implementationComplexity: 15,
    timeToValue: 10,
    resourceRequirements: 5
};

const DEFAULT_WORKFLOW_TIERS = [
    {
        tier: 1,
        label: 'Tier 1',
        minPriorityScore: 1.0,
        maxPriorityScore: 2.5,
        stages: [
            {
                stageKey: 'CenterOfExcellence',
                label: 'Center of Excellence Review',
                requiredRoleKeys: ['CenterOfExcellence'],
                minApprovals: 1,
                onReject: 'REJECT',
                pendingStatusLabel: 'Pending Center of Excellence',
                approvedStatusLabel: 'Approved',
                rejectedStatusLabel: 'Center of Excellence Rejected'
            }
        ]
    },
    {
        tier: 2,
        label: 'Tier 2',
        minPriorityScore: 2.6,
        maxPriorityScore: 3.5,
        stages: [
            {
                stageKey: 'CenterOfExcellence',
                label: 'Center of Excellence Review',
                requiredRoleKeys: ['CenterOfExcellence'],
                minApprovals: 1,
                onReject: 'REJECT',
                pendingStatusLabel: 'Pending Center of Excellence',
                approvedStatusLabel: 'Center of Excellence Approved',
                rejectedStatusLabel: 'Center of Excellence Rejected'
            },
            {
                stageKey: 'Governance',
                label: 'Governance Committee',
                requiredRoleKeys: ['GovernanceApprover', 'ExecutiveApprover'],
                minApprovals: 1,
                onReject: 'REJECT',
                pendingStatusLabel: 'Pending Governance',
                approvedStatusLabel: 'Governance Approved',
                rejectedStatusLabel: 'Governance Rejected'
            }
        ]
    },
    {
        tier: 3,
        label: 'Tier 3',
        minPriorityScore: 3.6,
        maxPriorityScore: 5.0,
        stages: [
            {
                stageKey: 'CenterOfExcellence',
                label: 'Center of Excellence Review',
                requiredRoleKeys: ['CenterOfExcellence'],
                minApprovals: 1,
                onReject: 'REJECT',
                pendingStatusLabel: 'Pending Center of Excellence',
                approvedStatusLabel: 'Center of Excellence Approved',
                rejectedStatusLabel: 'Center of Excellence Rejected'
            },
            {
                stageKey: 'Governance',
                label: 'Governance Committee',
                requiredRoleKeys: ['GovernanceApprover', 'ExecutiveApprover'],
                minApprovals: 1,
                onReject: 'ESCALATE_TO_NEXT',
                pendingStatusLabel: 'Pending Governance',
                approvedStatusLabel: 'Governance Approved',
                rejectedStatusLabel: 'Governance Rejected'
            },
            {
                stageKey: 'Executive',
                label: 'Executive Approval',
                requiredRoleKeys: ['ExecutiveApprover'],
                minApprovals: 1,
                onReject: 'REJECT',
                pendingStatusLabel: 'Pending Executive',
                approvedStatusLabel: 'Executive Approved',
                rejectedStatusLabel: 'Executive Rejected'
            }
        ]
    }
];

const DEFAULT_WORKFLOW_POLICY = {
    name: 'System Default Workflow Policy',
    description: 'Default tier routing and reviewer requirements for initiative approvals.',
    aiGate: {
        rejectBelow: 1.5,
        enhancedOversightMax: 2.0
    },
    escalation: {
        forcedTierOnEscalation: 3
    },
    scoringWeights: DEFAULT_SCORING_WEIGHTS,
    departmentScoringWeights: [],
    tiers: DEFAULT_WORKFLOW_TIERS
};

const deepClone = (value) => JSON.parse(JSON.stringify(value));

const normalizeRoleKey = (value) => {
    const text = String(value || '').trim();
    if (!text) return '';
    const split = text
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[^a-zA-Z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    if (split.length === 0) return '';

    return split
        .map(token => token.charAt(0).toUpperCase() + token.slice(1))
        .join('');
};

const buildDefaultWorkflowPolicyPayload = () => deepClone(DEFAULT_WORKFLOW_POLICY);

const seededAdmissionOrgs = new Set();

function isDuplicateKeyError(error) {
    return error?.code === 11000 || error?.name === 'VersionError';
}

async function upsertSystemRolesForOrganization(organizationId) {
    for (const roleDefinition of DEFAULT_ROLE_DEFINITIONS) {
        let existing = await Role.findOne({ organization: organizationId, key: roleDefinition.key });
        if (!existing) {
            try {
                await Role.create({
                    organization: organizationId,
                    key: roleDefinition.key,
                    name: roleDefinition.name,
                    description: roleDefinition.description,
                    capabilities: roleDefinition.capabilities,
                    isSystem: true,
                    isActive: true,
                admissionCapsSeeded: true,
                allRequestsSeeded: roleDefinition.key === 'Cio'
            });
                continue;
            } catch (error) {
                if (!isDuplicateKeyError(error)) throw error;
                existing = await Role.findOne({ organization: organizationId, key: roleDefinition.key });
                if (!existing) throw error;
            }
        }

        existing.name = roleDefinition.name;
        existing.description = roleDefinition.description;
        existing.isSystem = true;
        existing.isActive = true;
        if (!existing.admissionCapsSeeded) {
            const admissionCaps = roleDefinition.capabilities.filter((cap) => cap.startsWith('cases.admitted.') || cap === 'cases.portfolio.reprioritize');
            existing.capabilities = Array.from(new Set([...(existing.capabilities || []), ...admissionCaps]));
            existing.admissionCapsSeeded = true;
        }
        if (roleDefinition.key === 'Cio' && !existing.allRequestsSeeded) {
            existing.capabilities = Array.from(new Set([...(existing.capabilities || []), 'cases.view.all']));
            existing.allRequestsSeeded = true;
        }
        try {
            await existing.save();
        } catch (error) {
            if (!isDuplicateKeyError(error)) throw error;
        }
    }

    return Role.find({ organization: organizationId }).sort({ isSystem: -1, name: 1 });
}

/** Merge admission permissions onto existing orgs once per process, without resetting later edits. */
async function ensureAdmissionCapabilities(organizationId) {
    const key = String(organizationId || '');
    if (!key || seededAdmissionOrgs.has(key)) return;
    const marker = await Role.findOne({ organization: organizationId, key: 'EffortEvaluator' })
        .select('admissionCapsSeeded')
        .lean();
    if (!marker?.admissionCapsSeeded) {
        await upsertSystemRolesForOrganization(organizationId);
    }
    seededAdmissionOrgs.add(key);
}

async function ensureWorkflowPolicyForOrganization(organizationId, options = {}) {
    const { forceSync = false } = options;
    const payload = buildDefaultWorkflowPolicyPayload();

    let workflowPolicy = await WorkflowPolicy.findOne({ organization: organizationId });

    if (!workflowPolicy) {
        workflowPolicy = await WorkflowPolicy.create({
            organization: organizationId,
            isSystem: true,
            ...payload
        });
        return workflowPolicy;
    }

    if (forceSync) {
        const preserveIsActive = workflowPolicy.isActive;
        workflowPolicy.name = payload.name;
        workflowPolicy.description = payload.description;
        workflowPolicy.aiGate = payload.aiGate;
        workflowPolicy.escalation = payload.escalation;
        workflowPolicy.scoringWeights = payload.scoringWeights;
        workflowPolicy.departmentScoringWeights = payload.departmentScoringWeights;
        workflowPolicy.tiers = payload.tiers;
        workflowPolicy.isSystem = true;
        workflowPolicy.isActive = preserveIsActive;
        await workflowPolicy.save();
    }

    return workflowPolicy;
}

async function ensureDeterministicIntakeRules(organizationId) {
    // Soft-disable legacy SEABaaS / Digital Product hard blocks (now intakeRoute tags).
    if (DEPRECATED_INTAKE_BLOCK_RULE_NAMES.length) {
        await Rule.updateMany(
            {
                organization: organizationId,
                isSystem: true,
                name: { $in: DEPRECATED_INTAKE_BLOCK_RULE_NAMES }
            },
            {
                $set: {
                    isActive: false,
                    description:
                        'Deprecated: intake routing is a case field (intakeRoute), not a submission block.'
                }
            }
        );
    }

    const seeds = buildDefaultDeterministicRules(organizationId);
    for (const seed of seeds) {
        const existing = await Rule.findOne({
            organization: organizationId,
            isSystem: true,
            evaluation: 'DETERMINISTIC',
            name: seed.name
        });
        if (existing) {
            // Keep admin toggles (isActive) but refresh condition/effects if structure changed.
            existing.condition = seed.condition;
            existing.effects = seed.effects;
            existing.criteria = seed.criteria;
            existing.description = seed.description;
            existing.category = seed.category;
            existing.embeddingStatus = { state: 'disabled' };
            await existing.save();
            continue;
        }
        await Rule.create({
            ...seed,
            embeddingStatus: { state: 'disabled' }
        });
    }
}

const governanceEnsureQueue = new Map();

async function runGovernanceEnsure(organizationId, options = {}) {
    const { forcePolicySync = false } = options;
    // Always upsert system role rows so newly added v2 roles appear on existing orgs
    // without deleting admin-created custom roles.
    const roles = await upsertSystemRolesForOrganization(organizationId);
    const workflowPolicy = await ensureWorkflowPolicyForOrganization(organizationId, { forceSync: forcePolicySync });
    await ensureDefaultFormDefinition(organizationId);
    await ensureDefaultRubric(organizationId);
    await ensureDeterministicIntakeRules(organizationId);
    return { roles, workflowPolicy };
}

async function ensureGovernanceConfigForOrganization(organizationId, options = {}) {
    const key = String(organizationId || '');
    if (!key) return runGovernanceEnsure(organizationId, options);

    // The users page requests roles, departments, and workflow together. Each one
    // used to seed the org at the same time and the losing write failed the request,
    // which the client treated as "no roles configured".
    const previous = governanceEnsureQueue.get(key) || Promise.resolve();
    const run = previous
        .catch(() => {})
        .then(() => runGovernanceEnsure(organizationId, options));
    governanceEnsureQueue.set(key, run);
    try {
        return await run;
    } finally {
        if (governanceEnsureQueue.get(key) === run) governanceEnsureQueue.delete(key);
    }
}

async function getWorkflowPolicyForOrganization(organizationId) {
    let workflowPolicy = await WorkflowPolicy.findOne({ organization: organizationId, isActive: true });
    if (!workflowPolicy) {
        const ensured = await ensureGovernanceConfigForOrganization(organizationId);
        workflowPolicy = ensured.workflowPolicy;
    }

    return workflowPolicy;
}

const buildRuleEffectsFromCategory = (category) => {
    const normalized = String(category || '').trim().toUpperCase();
    if (normalized === 'ESCALATION') {
        return [{ type: 'SET_TIER', params: { tier: 3, source: 'ESCALATION_RULE' } }];
    }
    return [];
};

module.exports = {
    DEFAULT_ROLE_DEFINITIONS,
    DEFAULT_WORKFLOW_TIERS,
    DEFAULT_WORKFLOW_POLICY,
    DEFAULT_SCORING_WEIGHTS,
    normalizeRoleKey,
    buildDefaultWorkflowPolicyPayload,
    upsertSystemRolesForOrganization,
    ensureWorkflowPolicyForOrganization,
    ensureGovernanceConfigForOrganization,
    ensureAdmissionCapabilities,
    getWorkflowPolicyForOrganization,
    buildRuleEffectsFromCategory,
    ensureDeterministicIntakeRules
};
