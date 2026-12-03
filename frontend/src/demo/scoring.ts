/**
 * The v2 scoring, banding and ranking engine.
 *
 * These are the real PRD formulas, so the numbers shown in the preview are the
 * numbers the production system will produce.
 */

import { EFFORT_DIMENSIONS, FINANCIAL_BANDS, VALUE_DIMENSIONS } from './rubrics';
import type { Band, DemoCase, EffortDimensionScores, ValueDimensionScores } from './types';

/** Scores are calculated at full precision and stored to two decimal places. */
const round2 = (n: number) => Math.round(n * 100) / 100;

export const calcValueScore = (scores: ValueDimensionScores): number =>
    round2(VALUE_DIMENSIONS.reduce((total, dim) => total + scores[dim.key] * dim.weight, 0));

export const calcEffortScore = (scores: EffortDimensionScores): number =>
    round2(EFFORT_DIMENSIONS.reduce((total, dim) => total + scores[dim.key] * dim.weight, 0));

/** Priority Score = (Value x 0.50) + ((5 - Effort) x 0.20) + (Financial x 0.30) */
export const calcPriorityScore = (value: number, effort: number, financial: number): number =>
    round2(value * 0.5 + (5 - effort) * 0.2 + financial * 0.3);

/** Derives the 0-5 Financial Impact score from an estimated annual Naira value. */
export const financialScoreFromNgn = (ngn: number): number => {
    const match = FINANCIAL_BANDS.find((band) => ngn >= band.min && ngn <= band.max);
    return match ? match.score : 0;
};

export const BAND_RANGES: { band: Band; min: number; max: number; label: string }[] = [
    { band: 'P1', min: 3.75, max: 5.0, label: 'Very High Priority' },
    { band: 'P2', min: 2.5, max: 3.74, label: 'High Priority' },
    { band: 'P3', min: 1.25, max: 2.49, label: 'Medium Priority' },
    { band: 'P4', min: 0.0, max: 1.24, label: 'Low Priority' }
];

export const BAND_PRECEDENCE: Record<Band, number> = { R1: 1, R2: 2, P1: 3, P2: 4, P3: 5, P4: 6 };

export const BAND_DESCRIPTION: Record<Band, string> = {
    R1: 'Risk & Compliance - R1(a) or R1(b) is Yes',
    R2: 'Strategic Initiatives - R2 is Yes and no R1 condition applies',
    P1: 'Very High Priority: 3.75 - 5.00',
    P2: 'High Priority: 2.50 - 3.74',
    P3: 'Medium Priority: 1.25 - 2.49',
    P4: 'Low Priority: 0.00 - 1.24'
};

/**
 * Gate 1 always wins. A confirmed R1 or R2 claim outranks every scored request
 * regardless of how high that request's Priority Score is.
 */
export const deriveBand = (kase: DemoCase, priorityScore: number): Band => {
    if (kase.gate1.r1a === 'Yes' || kase.gate1.r1b === 'Yes') return 'R1';
    if (kase.gate1.r2 === 'Yes') return 'R2';
    const match = BAND_RANGES.find((range) => priorityScore >= range.min && priorityScore <= range.max);
    return match ? match.band : 'P4';
};

export interface CaseScores {
    valueScore?: number;
    effortScore?: number;
    financialScore?: number;
    priorityScore?: number;
    band?: Band;
}

/** Computes whatever is currently computable from the case's approved inputs. */
export const computeScores = (kase: DemoCase): CaseScores => {
    const valueScore = kase.valueScores ? calcValueScore(kase.valueScores) : undefined;
    const effortScore = kase.effortScores ? calcEffortScore(kase.effortScores) : undefined;
    const financialScore = kase.financialScore;

    if (valueScore === undefined || effortScore === undefined || financialScore === undefined) {
        return { valueScore, effortScore, financialScore };
    }

    const priorityScore = calcPriorityScore(valueScore, effortScore, financialScore);
    return { valueScore, effortScore, financialScore, priorityScore, band: deriveBand(kase, priorityScore) };
};

/**
 * Produces a single unique global rank: band precedence first, then descending
 * Priority Score, then case ID as the tie-break.
 */
export const rankPortfolio = (cases: DemoCase[]): DemoCase[] => {
    const approved = cases.filter((c) => c.status === 'Approved' && c.band);
    return [...approved].sort((a, b) => {
        const precedence = BAND_PRECEDENCE[a.band!] - BAND_PRECEDENCE[b.band!];
        if (precedence !== 0) return precedence;
        const scoreA = computeScores(a).priorityScore ?? 0;
        const scoreB = computeScores(b).priorityScore ?? 0;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.caseId.localeCompare(b.caseId);
    });
};

export const formatNgn = (value: number): string => {
    if (!value) return 'NGN 0';
    if (value >= 1_000_000_000) return `NGN ${(value / 1_000_000_000).toFixed(2)}bn`;
    if (value >= 1_000_000) return `NGN ${(value / 1_000_000).toFixed(0)}m`;
    return `NGN ${value.toLocaleString()}`;
};
