import type { EffortScores, ValueScores } from '../../api/mosaicTypes';

/**
 * Score entry for the assessment and validation tasks.
 *
 * A dimension starts empty. It only gets a value when the evaluator picks one, or when the case
 * already holds a score the evaluator is revising or approving. Nothing is pre-set to a midpoint,
 * so a task cannot be submitted without every required dimension actually being scored.
 */

export const VALUE_KEYS = [
  'customerImpact',
  'strategicAlignment',
  'riskCompliance',
  'processEfficiency',
  'reachBreadth',
] as const;

export const EFFORT_KEYS = ['estimatedEffort', 'deliveryComplexity'] as const;

type ValueKey = (typeof VALUE_KEYS)[number];
/** The single dimension a score rework (`scores.value.x` / `scores.effort.x`) is about. */
export function disputedDimension(scopedSection?: string | null): string | null {
  const parts = String(scopedSection || '').split('.');
  return parts[0] === 'scores' && (parts[1] === 'value' || parts[1] === 'effort') && parts[2]
    ? parts[2]
    : null;
}

type Proposals = Partial<Record<ValueKey, { score?: number }>> | undefined;

/** Starting value scores: what the case holds, else the proposal, else empty. */
export function initialValueScores(
  held: ValueScores | undefined | null,
  proposals: Proposals,
  reworkSection?: string | null,
): ValueScores {
  const disputed = disputedDimension(reworkSection);
  const out: ValueScores = {};
  for (const key of VALUE_KEYS) {
    // A send-back / CIO rework blanks this dimension so it has to be scored again on purpose.
    if (key === disputed) continue;
    const value = held?.[key] ?? proposals?.[key]?.score;
    if (typeof value === 'number') out[key] = value;
  }
  return out;
}

/**
 * Starting effort scores: what the case holds, else empty.
 * Estimated effort and delivery complexity share one task card, so an effort rework
 * (either dimension) starts both empty. Value dimensions stay one at a time.
 */
export function initialEffortScores(
  held: EffortScores | undefined | null,
  reworkSection?: string | null,
): EffortScores {
  // scores.effort is the Effort Validator send-back: both scores on the card start empty.
  // scores.effort.<dimension> is a CIO pick: only that score starts empty.
  if (reworkSection === 'scores.effort') return {};
  const disputed = disputedDimension(reworkSection);
  const out: EffortScores = {};
  for (const key of EFFORT_KEYS) {
    if (key === disputed) continue;
    const value = held?.[key];
    if (typeof value === 'number') out[key] = value;
  }
  return out;
}

/** The dimensions this task requires that have no score yet. Empty means it can be submitted. */
export function unscoredDimensions(input: {
  taskType: string;
  scopedSection?: string | null;
  financialOnlyRework?: boolean;
  allowEffortScoreEdit?: boolean;
  valueScores: ValueScores;
  effortScores: EffortScores;
}): string[] {
  const missingValue = VALUE_KEYS.filter((key) => input.valueScores[key] === undefined);
  const missingEffort = EFFORT_KEYS.filter((key) => input.effortScores[key] === undefined);
  switch (input.taskType) {
    case 'BPO_ASSESSMENT':
      // A financial-only rework leaves the value scores as they were.
      return input.financialOnlyRework ? [] : missingValue;
    case 'VALUE_VALIDATION':
      return missingValue;
    case 'EFFORT_ASSESSMENT':
      return missingEffort;
    case 'EFFORT_VALIDATION':
      return input.allowEffortScoreEdit ? missingEffort : [];
    case 'REWORK': {
      const disputed = disputedDimension(input.scopedSection);
      if (!disputed) return [];
      if (input.scopedSection === 'scores.effort') {
        return EFFORT_KEYS.filter((key) => input.effortScores[key] === undefined);
      }
      const scores: Record<string, number | undefined> = input.scopedSection?.startsWith('scores.value.')
        ? { ...input.valueScores }
        : { ...input.effortScores };
      return scores[disputed] === undefined ? [disputed] : [];
    }
    default:
      return [];
  }
}
