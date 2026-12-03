/**
 * Rubric definitions transcribed from the Mosaic v2 PRD.
 *
 * In the real build these live in a versioned RubricVersion record so admins can
 * edit the wording without a release, and every score records the version used.
 */

import type { EffortDimensionScores, ValueDimensionScores } from './types';

export const RUBRIC_VERSION = 'rubric-v2.0';
export const FORM_VERSION = 'intake-v2.0';

export interface RubricDimension<K extends string> {
    key: K;
    label: string;
    weight: number;
    anchors: string[];
}

export const VALUE_DIMENSIONS: RubricDimension<keyof ValueDimensionScores>[] = [
    {
        key: 'customerImpact',
        label: 'Customer / User Impact',
        weight: 0.2,
        anchors: [
            'No user-facing change.',
            'Very small group with minor convenience.',
            'One team or small function; some improvement to ease of work.',
            'Full department or several teams; clear usability and productivity gains.',
            'Many departments or large staff populations.',
            'Enterprise-wide, transformative change.'
        ]
    },
    {
        key: 'strategicAlignment',
        label: 'Strategic Alignment',
        weight: 0.25,
        anchors: [
            'No link to any strategic initiative.',
            'Very weak or indirect link.',
            'Supports a secondary or departmental initiative.',
            'Clearly mapped to one important strategic initiative.',
            'Strongly supports multiple strategic initiatives.',
            'Critical enabler for a flagship, group-defining strategy.'
        ]
    },
    {
        key: 'riskCompliance',
        label: 'Risk / Compliance Impact',
        weight: 0.25,
        anchors: [
            'No impact on risk or compliance.',
            'Minor hygiene improvement.',
            'Addresses a minor risk or small audit issue.',
            'Materially reduces a significant risk or closes a notable audit finding.',
            'Strong reduction across multiple findings or severe risk areas.',
            'Critical risk reduction preventing major fines, sanctions or catastrophic incidents.'
        ]
    },
    {
        key: 'processEfficiency',
        label: 'Process Efficiency & TAT Improvement',
        weight: 0.15,
        anchors: [
            'No process improvement.',
            'Small time saving for a few individuals.',
            'Some manual steps removed for one team.',
            'Streamlines a full process with clear TAT and error reduction.',
            'Major automation across units.',
            'Step-change efficiency; large-scale automation with significant FTE or cost avoidance.'
        ]
    },
    {
        key: 'reachBreadth',
        label: 'Reach / Usage Breadth',
        weight: 0.15,
        anchors: [
            'Benefit local to a single individual.',
            'Small working group only.',
            'One team or small department.',
            'One major department or several teams.',
            'Cross-department or multi-entity impact.',
            'Enterprise- or group-wide impact across many locations and subsidiaries.'
        ]
    }
];

export const EFFORT_DIMENSIONS: RubricDimension<keyof EffortDimensionScores>[] = [
    {
        key: 'estimatedEffort',
        label: 'Estimated Effort',
        weight: 0.6,
        anchors: [
            'Negligible - absorbed into business as usual.',
            'Days of work for one person.',
            'A few sprints for a small team.',
            'One quarter for a full squad.',
            'Two or more quarters, multiple squads.',
            'Multi-year programme scale.'
        ]
    },
    {
        key: 'deliveryComplexity',
        label: 'Delivery Complexity',
        weight: 0.4,
        anchors: [
            'Self-contained, no integrations.',
            'One simple integration, well understood.',
            'A few integrations with modern systems.',
            'Legacy system integration required.',
            'Multiple legacy integrations plus vendor dependency.',
            'Deep legacy rework with critical third-party dependency.'
        ]
    }
];

export interface FinancialBandDefinition {
    score: number;
    rating: string;
    label: string;
    min: number;
    max: number;
    guidance: string;
}

const M = 1_000_000;
const B = 1_000_000_000;

export const FINANCIAL_BANDS: FinancialBandDefinition[] = [
    {
        score: 0,
        rating: 'None',
        label: 'NGN 0 or no credible estimate',
        min: 0,
        max: 0,
        guidance: 'No measurable financial impact, or the benefit cannot be explained in Naira terms.'
    },
    {
        score: 1,
        rating: 'Very Low',
        label: 'Above NGN 0 to NGN 10 million',
        min: 1,
        max: 10 * M,
        guidance: 'Minor cost savings, limited revenue uplift, or small loss reduction.'
    },
    {
        score: 2,
        rating: 'Low',
        label: 'Above NGN 10 million to NGN 100 million',
        min: 10 * M + 1,
        max: 100 * M,
        guidance: 'A clear but limited benefit, usually affecting a small product, process, team or segment.'
    },
    {
        score: 3,
        rating: 'Medium',
        label: 'Above NGN 100 million to NGN 500 million',
        min: 100 * M + 1,
        max: 500 * M,
        guidance: 'Meaningful annual value for one business unit, product or process.'
    },
    {
        score: 4,
        rating: 'High',
        label: 'Above NGN 500 million to NGN 1 billion',
        min: 500 * M + 1,
        max: B,
        guidance: 'Significant value across a major product, business unit, process or multiple teams.'
    },
    {
        score: 5,
        rating: 'Very High',
        label: 'Above NGN 1 billion',
        min: B + 1,
        max: Number.MAX_SAFE_INTEGER,
        guidance: 'Enterprise-level value, or avoidance of a major loss, regulatory fine, fraud exposure or revenue leakage.'
    }
];

export const GATE1_QUESTIONS = [
    {
        key: 'r1a' as const,
        label: 'R1(a) - Risk & Compliance Must-Do',
        question: 'Is this required by a regulator, or does it address a material audit finding?',
        evidenceCategory: 'Regulatory directive or audit finding',
        validator: 'regulatoryValidator' as const
    },
    {
        key: 'r1b' as const,
        label: 'R1(b) - Operational Risk Must-Do',
        question: 'Is this required to remediate a major risk incident or material audit / operational-risk finding?',
        evidenceCategory: 'Risk incident or operational-risk finding',
        validator: 'riskValidator' as const
    },
    {
        key: 'r2' as const,
        label: 'R2 - Strategic Must-Have',
        question: 'Is this required to deliver an already-approved, ExCo-sanctioned strategic initiative?',
        evidenceCategory: 'ExCo approval or strategy paper',
        validator: 'strategyValidator' as const
    }
];
