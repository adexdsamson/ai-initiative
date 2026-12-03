/**
 * The v2 case progression engine.
 *
 * Open tasks are *derived* from case state rather than stored as a pointer to a
 * single current stage. That is what allows several actors to hold work at the
 * same time, and what makes scoped rework safe: reworking one section only
 * reopens the tasks that consumed it.
 */

import { TASK_OWNER, TASK_SLA_HOURS } from './personas';
import { addBusinessHours } from './sla';
import { financialScoreFromNgn } from './scoring';
import type {
    AiProposal,
    CaseStatus,
    CaseTask,
    DemoCase,
    PersonaId,
    ScopedSection,
    TaskType,
    ValueDimensionScores
} from './types';

/**
 * Maps a reworkable section to the task that consumed it. While a rework is
 * outstanding, that task stays closed instead of immediately reopening.
 */
export const SECTION_BLOCKS_TASK: Record<ScopedSection, TaskType> = {
    'gate1.r1a': 'GATE1_REGULATORY',
    'gate1.r1b': 'GATE1_RISK',
    'gate1.r2': 'GATE1_STRATEGY',
    'intake.justification': 'SOLUTION_CLEARANCE',
    'scores.financial': 'FINANCIAL_VALIDATION',
    'scores.value.customerImpact': 'VALUE_VALIDATION',
    'scores.value.strategicAlignment': 'VALUE_VALIDATION',
    'scores.value.riskCompliance': 'VALUE_VALIDATION',
    'scores.value.processEfficiency': 'VALUE_VALIDATION',
    'scores.value.reachBreadth': 'VALUE_VALIDATION',
    'scores.effort.estimatedEffort': 'EFFORT_VALIDATION',
    'scores.effort.deliveryComplexity': 'EFFORT_VALIDATION'
};

/** Who picks up the rework for a given section. */
export const SECTION_OWNER: Record<ScopedSection, PersonaId> = {
    'gate1.r1a': 'requester',
    'gate1.r1b': 'requester',
    'gate1.r2': 'requester',
    'intake.justification': 'requester',
    'scores.financial': 'bpoEvaluator',
    'scores.value.customerImpact': 'valueValidator',
    'scores.value.strategicAlignment': 'valueValidator',
    'scores.value.riskCompliance': 'valueValidator',
    'scores.value.processEfficiency': 'valueValidator',
    'scores.value.reachBreadth': 'valueValidator',
    'scores.effort.estimatedEffort': 'effortEvaluator',
    'scores.effort.deliveryComplexity': 'effortEvaluator'
};

export const SECTION_LABELS: Record<ScopedSection, string> = {
    'gate1.r1a': 'Gate 1 - R1(a) regulatory claim',
    'gate1.r1b': 'Gate 1 - R1(b) operational risk claim',
    'gate1.r2': 'Gate 1 - R2 strategic claim',
    'intake.justification': 'Business justification',
    'scores.financial': 'Financial Impact score',
    'scores.value.customerImpact': 'Value - Customer / User Impact',
    'scores.value.strategicAlignment': 'Value - Strategic Alignment',
    'scores.value.riskCompliance': 'Value - Risk / Compliance Impact',
    'scores.value.processEfficiency': 'Value - Process Efficiency & TAT',
    'scores.value.reachBreadth': 'Value - Reach / Usage Breadth',
    'scores.effort.estimatedEffort': 'Effort - Estimated Effort',
    'scores.effort.deliveryComplexity': 'Effort - Delivery Complexity'
};

/** Which Gate 1 claims still need certifying. R2 is skipped once R1 is confirmed. */
export const pendingGate1Claims = (kase: DemoCase): TaskType[] => {
    const tasks: TaskType[] = [];
    const r1Claimed = kase.gate1.r1a === 'Yes' || kase.gate1.r1b === 'Yes';

    if (kase.gate1.r1a === 'Yes' && !kase.gate1Certified.r1a) tasks.push('GATE1_REGULATORY');
    if (kase.gate1.r1b === 'Yes' && !kase.gate1Certified.r1b) tasks.push('GATE1_RISK');
    // An R2 claim cannot change the band once R1 applies, so no task is created.
    if (kase.gate1.r2 === 'Yes' && !r1Claimed && !kase.gate1Certified.r2) tasks.push('GATE1_STRATEGY');

    return tasks;
};

/** The set of tasks that should be open for a case in its current state. */
export const derivedOpenTasks = (kase: DemoCase): TaskType[] => {
    switch (kase.status) {
        case 'Draft':
            return [];
        case 'Solution Clearance':
            return ['SOLUTION_CLEARANCE'];
        case 'Gate 1 Validation':
            return pendingGate1Claims(kase);
        case 'Gate 2 Assessment': {
            const tasks: TaskType[] = [];
            if (kase.financialScore === undefined) tasks.push('BPO_ASSESSMENT');
            if (!kase.effortScores) tasks.push('EFFORT_ASSESSMENT');
            return tasks;
        }
        case 'Gate 2 Validation': {
            const tasks: TaskType[] = [];
            if (!kase.financialCertified) tasks.push('FINANCIAL_VALIDATION');
            if (kase.valueScores && !kase.valueCertified) tasks.push('VALUE_VALIDATION');
            if (kase.effortScores && !kase.effortCertified) tasks.push('EFFORT_VALIDATION');
            return tasks;
        }
        case 'CIO Review':
            return ['CIO_DECISION'];
        default:
            return [];
    }
};

/** Moves the case to the next stage once everything the stage needed is done. */
export const advanceStatus = (kase: DemoCase): CaseStatus => {
    if (kase.status === 'Solution Clearance') return kase.status;

    if (kase.status === 'Gate 1 Validation' && pendingGate1Claims(kase).length === 0) {
        return 'Gate 2 Assessment';
    }

    if (kase.status === 'Gate 2 Assessment' && kase.financialScore !== undefined && kase.effortScores) {
        return 'Gate 2 Validation';
    }

    if (
        kase.status === 'Gate 2 Validation' &&
        kase.financialCertified &&
        kase.valueCertified &&
        kase.effortCertified
    ) {
        return 'CIO Review';
    }

    return kase.status;
};

let taskCounter = 0;
export const createTask = (caseId: string, type: TaskType, assignedAt: Date = new Date()): CaseTask => {
    taskCounter += 1;
    const slaHours = TASK_SLA_HOURS[type];
    return {
        id: `task-${taskCounter}`,
        caseId,
        type,
        assignedRoleKey: TASK_OWNER[type],
        status: 'Open',
        slaHours,
        assignedAt: assignedAt.toISOString(),
        dueAt: addBusinessHours(assignedAt, slaHours).toISOString()
    };
};

/**
 * Reconciles stored tasks against what the case state says should be open,
 * creating anything missing. Existing open tasks are never disturbed, which is
 * what keeps a mid-review validator from being reset by a sibling's action.
 */
export const syncTasks = (kase: DemoCase, tasks: CaseTask[]): CaseTask[] => {
    const openForCase = tasks.filter((t) => t.caseId === kase.id && t.status === 'Open');

    // Anything with an outstanding rework stays closed until the rework lands.
    const blocked = new Set(
        openForCase
            .filter((t) => t.type === 'REWORK' && t.scopedSection)
            .map((t) => SECTION_BLOCKS_TASK[t.scopedSection!])
    );

    return derivedOpenTasks(kase)
        .filter((type) => !blocked.has(type) && !openForCase.some((t) => t.type === type))
        .map((type) => createTask(kase.id, type));
};

/**
 * A stand-in for the AI value proposal. The real system sends the approved
 * inputs and the versioned rubric to the model and receives this same shape
 * back: a 0-5 score, a rationale, a citation and a confidence flag.
 */
export const proposeValueScores = (kase: DemoCase): Record<keyof ValueDimensionScores, AiProposal> => {
    const enterprise = /enterprise|group-wide|all branches|bank-wide/i.test(
        `${kase.problemStatement} ${kase.whoAffected} ${kase.expectedOutcome}`
    );
    const regulatory = kase.gate1.r1a === 'Yes' || kase.gate1.r1b === 'Yes';
    const strategic = kase.gate1.r2 === 'Yes';
    const financial = financialScoreFromNgn(kase.estimatedAnnualValueNgn);
    const thinEvidence = kase.problemStatement.trim().length < 120;

    const clamp = (n: number) => Math.max(0, Math.min(5, Math.round(n)));

    return {
        customerImpact: {
            score: clamp(enterprise ? 4 : 2 + (financial >= 3 ? 1 : 0)),
            rationale: enterprise
                ? 'Describes impact reaching many departments or the whole staff population.'
                : 'Impact appears contained to one department or a small set of teams.',
            citation: kase.whoAffected || kase.problemStatement.slice(0, 90),
            lowConfidence: thinEvidence
        },
        strategicAlignment: {
            score: clamp(strategic ? 4 : 2),
            rationale: strategic
                ? 'Requester claims a certified ExCo-sanctioned strategic initiative.'
                : 'No approved strategic initiative is cited; alignment inferred from stated outcome only.',
            citation: kase.expectedOutcome || 'No strategic initiative referenced',
            lowConfidence: !strategic
        },
        riskCompliance: {
            score: clamp(regulatory ? 5 : 1),
            rationale: regulatory
                ? 'Certified regulatory or operational-risk claim with supporting evidence attached.'
                : 'No regulatory driver identified in the submission.',
            citation: regulatory ? 'Gate 1 certified claim' : 'No risk or compliance driver stated',
            lowConfidence: false
        },
        processEfficiency: {
            score: clamp(/manual|reconcil|spreadsheet|rekey|paper/i.test(kase.currentHandling) ? 4 : 2),
            rationale: /manual|reconcil|spreadsheet|rekey|paper/i.test(kase.currentHandling)
                ? 'Current handling is described as manual, so automation removes measurable steps.'
                : 'Limited evidence of manual effort being removed.',
            citation: kase.currentHandling || 'Current handling not described',
            lowConfidence: !kase.currentHandling
        },
        reachBreadth: {
            score: clamp(enterprise ? 5 : financial >= 4 ? 4 : 2),
            rationale: enterprise
                ? 'Stated reach extends across the group or multiple entities.'
                : 'Reach appears limited to a department or single business unit.',
            citation: kase.whoAffected || 'Affected population not quantified',
            lowConfidence: thinEvidence
        }
    };
};
