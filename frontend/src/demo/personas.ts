import type { Persona, PersonaId, TaskType } from './types';

export const PERSONAS: Persona[] = [
    {
        id: 'requester',
        name: 'Amaka Obi',
        title: 'Requester / Business Sponsor',
        group: 'Requesting',
        blurb: 'Submits demand, attaches evidence and tracks live status.'
    },
    {
        id: 'solutionClearance',
        name: 'Tunde Bello',
        title: 'Solution Clearance Validator',
        group: 'Gate 1',
        blurb: 'Confirms no existing solution already meets the need.'
    },
    {
        id: 'regulatoryValidator',
        name: 'Chidi Okonkwo',
        title: 'Regulatory / Compliance Validator',
        group: 'Gate 1',
        blurb: 'Certifies the R1(a) regulatory claim only. Cannot see or edit other sections.'
    },
    {
        id: 'riskValidator',
        name: 'Ngozi Eze',
        title: 'Operational Risk Validator',
        group: 'Gate 1',
        blurb: 'Certifies the R1(b) operational risk claim only.'
    },
    {
        id: 'strategyValidator',
        name: 'Femi Adeyemi',
        title: 'Strategy Validator',
        group: 'Gate 1',
        blurb: 'Certifies the R2 ExCo strategic initiative claim only.'
    },
    {
        id: 'bpoEvaluator',
        name: 'Halima Yusuf',
        title: 'BPO / Value Evaluator',
        group: 'Gate 2',
        blurb: 'Assesses business value and sets the Financial Impact score.'
    },
    {
        id: 'effortEvaluator',
        name: 'Emeka Nwosu',
        title: 'Effort Evaluator',
        group: 'Gate 2',
        blurb: 'Scores estimated effort and delivery complexity on the 0-5 rubric.'
    },
    {
        id: 'financialValidator',
        name: 'Bola Ade',
        title: 'Financial Performance Validator',
        group: 'Gate 2',
        blurb: 'Validates financial assumptions and the expected Naira value.'
    },
    {
        id: 'valueValidator',
        name: 'Ifeoma Chukwu',
        title: 'Value Validator',
        group: 'Gate 2',
        blurb: 'Certifies the system-generated value score, or edits it with a reason.'
    },
    {
        id: 'effortValidator',
        name: 'Sade Lawal',
        title: 'Effort Validator',
        group: 'Gate 2',
        blurb: 'Validates the cost and effort assessment.'
    },
    {
        id: 'cio',
        name: 'Kunle Bakare',
        title: 'CIO / Technology Delegate',
        group: 'Decision',
        blurb: 'One consolidated view. Approves, reworks a single dimension, or rejects.'
    }
];

export const getPersona = (id: PersonaId): Persona => PERSONAS.find((p) => p.id === id)!;

export const TASK_LABELS: Record<TaskType, string> = {
    SOLUTION_CLEARANCE: 'Solution Clearance Review',
    GATE1_REGULATORY: 'Certify R1(a) regulatory claim',
    GATE1_RISK: 'Certify R1(b) operational risk claim',
    GATE1_STRATEGY: 'Certify R2 strategic claim',
    BPO_ASSESSMENT: 'Value & Financial Impact Assessment',
    EFFORT_ASSESSMENT: 'Cost & Effort Assessment',
    FINANCIAL_VALIDATION: 'Financial Impact Validation',
    VALUE_VALIDATION: 'Value Score Validation',
    EFFORT_VALIDATION: 'Cost & Effort Validation',
    CIO_DECISION: 'Final Review & Approval',
    REWORK: 'Rework requested'
};

/** Default SLAs from the PRD: 6 hours Solution Clearance, 24 hours BPO/Effort. */
export const TASK_SLA_HOURS: Record<TaskType, number> = {
    SOLUTION_CLEARANCE: 6,
    GATE1_REGULATORY: 24,
    GATE1_RISK: 24,
    GATE1_STRATEGY: 24,
    BPO_ASSESSMENT: 24,
    EFFORT_ASSESSMENT: 24,
    FINANCIAL_VALIDATION: 24,
    VALUE_VALIDATION: 24,
    EFFORT_VALIDATION: 24,
    CIO_DECISION: 48,
    REWORK: 24
};

export const TASK_OWNER: Record<TaskType, PersonaId> = {
    SOLUTION_CLEARANCE: 'solutionClearance',
    GATE1_REGULATORY: 'regulatoryValidator',
    GATE1_RISK: 'riskValidator',
    GATE1_STRATEGY: 'strategyValidator',
    BPO_ASSESSMENT: 'bpoEvaluator',
    EFFORT_ASSESSMENT: 'effortEvaluator',
    FINANCIAL_VALIDATION: 'financialValidator',
    VALUE_VALIDATION: 'valueValidator',
    EFFORT_VALIDATION: 'effortValidator',
    CIO_DECISION: 'cio',
    REWORK: 'requester'
};
