/**
 * Domain types for the Mosaic v2 stakeholder preview.
 *
 * This module is a self-contained prototype. It shares no code with the live
 * v1 workflow and makes no network calls -- all state lives in memory.
 */

export type PersonaId =
    | 'requester'
    | 'solutionClearance'
    | 'regulatoryValidator'
    | 'riskValidator'
    | 'strategyValidator'
    | 'bpoEvaluator'
    | 'effortEvaluator'
    | 'financialValidator'
    | 'valueValidator'
    | 'effortValidator'
    | 'cio';

export interface Persona {
    id: PersonaId;
    name: string;
    title: string;
    group: 'Requesting' | 'Gate 1' | 'Gate 2' | 'Decision';
    blurb: string;
}

export type TaskType =
    | 'SOLUTION_CLEARANCE'
    | 'GATE1_REGULATORY'
    | 'GATE1_RISK'
    | 'GATE1_STRATEGY'
    | 'BPO_ASSESSMENT'
    | 'EFFORT_ASSESSMENT'
    | 'FINANCIAL_VALIDATION'
    | 'VALUE_VALIDATION'
    | 'EFFORT_VALIDATION'
    | 'CIO_DECISION'
    | 'REWORK';

export type TaskStatus = 'Open' | 'Completed' | 'Reworked' | 'Cancelled';

export type CaseStatus =
    | 'Draft'
    | 'Solution Clearance'
    | 'Gate 1 Validation'
    | 'Gate 2 Assessment'
    | 'Gate 2 Validation'
    | 'CIO Review'
    | 'Approved'
    | 'Rejected';

export type Band = 'R1' | 'R2' | 'P1' | 'P2' | 'P3' | 'P4';

export type YesNo = 'Yes' | 'No' | '';

/** Stable identifiers for every reworkable part of a case. */
export type ScopedSection =
    | 'gate1.r1a'
    | 'gate1.r1b'
    | 'gate1.r2'
    | 'intake.justification'
    | 'scores.financial'
    | 'scores.value.customerImpact'
    | 'scores.value.strategicAlignment'
    | 'scores.value.riskCompliance'
    | 'scores.value.processEfficiency'
    | 'scores.value.reachBreadth'
    | 'scores.effort.estimatedEffort'
    | 'scores.effort.deliveryComplexity';

export interface CaseTask {
    id: string;
    caseId: string;
    type: TaskType;
    assignedRoleKey: PersonaId;
    status: TaskStatus;
    /** Hours of *business* time allowed, per the PRD defaults. */
    slaHours: number;
    assignedAt: string;
    dueAt: string;
    completedAt?: string;
    outcome?: 'Approved' | 'Sent back' | 'Rejected';
    reason?: string;
    /** Set when this task exists to rework one specific part of the case. */
    scopedSection?: ScopedSection;
    /** Label shown on rework tasks so the owner knows what to fix. */
    scopedLabel?: string;
}

export interface AuditEntry {
    id: string;
    caseId: string;
    at: string;
    actor: string;
    action: string;
    detail?: string;
    oldValue?: string;
    newValue?: string;
}

export interface ValueDimensionScores {
    customerImpact: number;
    strategicAlignment: number;
    riskCompliance: number;
    processEfficiency: number;
    reachBreadth: number;
}

export interface EffortDimensionScores {
    estimatedEffort: number;
    deliveryComplexity: number;
}

/** An AI proposal for a single value dimension, awaiting human certification. */
export interface AiProposal {
    score: number;
    rationale: string;
    citation: string;
    lowConfidence: boolean;
}

export interface Attachment {
    id: string;
    name: string;
    category: string;
    version: number;
    uploadedBy: string;
    uploadedAt: string;
}

export interface DemoCase {
    id: string;
    caseId: string;
    status: CaseStatus;

    // --- Intake: system fields the engine references by path ---
    title: string;
    groupDivision: string;
    projectType: string;
    platform: string;
    digitalProduct: string;

    // --- Intake: descriptive fields (configurable in the real build) ---
    problemStatement: string;
    whoAffected: string;
    currentHandling: string;
    expectedOutcome: string;
    successMeasure: string;
    swrReference: string;

    // --- Financial ---
    estimatedAnnualValueNgn: number;
    financialBasis: string;

    // --- Gate 1 ---
    gate1: { r1a: YesNo; r1b: YesNo; r2: YesNo };
    gate1Certified: { r1a: boolean; r1b: boolean; r2: boolean };

    // --- Gate 2 ---
    aiProposals?: Record<keyof ValueDimensionScores, AiProposal>;
    valueScores?: ValueDimensionScores;
    valueCertified: boolean;
    effortScores?: EffortDimensionScores;
    effortCertified: boolean;
    financialScore?: number;
    financialCertified: boolean;

    // --- Outcome ---
    band?: Band;
    globalRank?: number;
    rubricVersion: string;
    formVersion: string;

    requester: string;
    submittedAt?: string;
    decidedAt?: string;
    attachments: Attachment[];
}

export interface DemoState {
    persona: PersonaId;
    cases: DemoCase[];
    tasks: CaseTask[];
    audit: AuditEntry[];
    /** Reference data the PRD lists as a go-live dependency. */
    referenceData: {
        groupDivisions: string[];
        projectTypes: string[];
        platforms: string[];
        digitalProducts: string[];
        documentCategories: string[];
    };
}
