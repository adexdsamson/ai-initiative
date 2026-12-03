/**
 * Rules for score bands (priority and financial). Mirrors the backend checks so a problem is
 * shown while the admin is typing, not after a failed publish:
 *  - each range is valid,
 *  - no two bands overlap (ranges include both ends, so touching bands overlap),
 *  - together the bands cover the whole scale with no gap.
 */

export interface Range {
  min: number;
  max: number;
}

/** Why a min/max pair cannot be published, or undefined when it is fine. */
export function rangeError(min: number, max: number): string | undefined {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return 'minimum and maximum must both be numbers.';
  if (min < 0 || max < 0) return 'minimum and maximum cannot be negative.';
  if (min > max) return `minimum (${min}) cannot be greater than maximum (${max}).`;
  return undefined;
}

/**
 * The first other band that shares a value with the one at `index`, or undefined.
 * Rows with an invalid range are skipped here; `rangeError` reports those.
 */
export function overlappingBand<T extends Range>(rows: T[], index: number): T | undefined {
  const row = rows[index];
  if (!row || rangeError(row.min, row.max)) return undefined;
  return rows.find(
    (other, i) =>
      i !== index && !rangeError(other.min, other.max) && row.min <= other.max && other.min <= row.max,
  );
}

export function overlapMessage<T extends Range>(
  rows: T[],
  index: number,
  name: (row: T) => string,
): string | undefined {
  const other = overlappingBand(rows, index);
  if (!other) return undefined;
  return `Overlaps ${name(other)} (${other.min} to ${other.max}). No value can be in two bands.`;
}

export interface CoverageSpec<T> {
  /** Naira bands are whole numbers; priority scores have two decimals. */
  whole: boolean;
  /** The highest value the top band must reach. */
  top: number;
  topLabel: string;
  name: (row: T) => string;
}

export interface CoverageIssue {
  /** Rows the problem is about, so the editor can show it on either of them. */
  rows: number[];
  message: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function hasAllowedPrecision(value: number, whole: boolean): boolean {
  return whole ? Number.isInteger(value) : Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

/**
 * Problems with how the bands cover the scale: a bad start, a gap, a bad end.
 * Empty when ranges are invalid or overlap, since those are reported first.
 */
export function coverageIssues<T extends Range>(rows: T[], spec: CoverageSpec<T>): CoverageIssue[] {
  if (!rows.length) return [];
  if (rows.some((row) => rangeError(row.min, row.max))) return [];
  if (rows.some((_, i) => overlappingBand(rows, i))) return [];

  const issues: CoverageIssue[] = [];
  const sorted = rows.map((row, index) => ({ row, index })).sort((a, b) => a.row.min - b.row.min);

  sorted.forEach(({ row, index }) => {
    if (!hasAllowedPrecision(row.min, spec.whole) || !hasAllowedPrecision(row.max, spec.whole)) {
      issues.push({
        rows: [index],
        message: `${spec.name(row)}: use ${spec.whole ? 'whole numbers' : 'at most two decimal places'}.`,
      });
    }
  });
  if (issues.length) return issues;

  const first = sorted[0];
  if (first.row.min !== 0) {
    issues.push({
      rows: [first.index],
      message: `${spec.name(first.row)} is the lowest band, so it must start at 0 (it starts at ${first.row.min}).`,
    });
  }
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    const expected = spec.whole ? prev.row.max + 1 : round2(prev.row.max + 0.01);
    if (next.row.min !== expected) {
      issues.push({
        rows: [prev.index, next.index],
        message:
          `Gap between ${spec.name(prev.row)} (ends at ${prev.row.max}) and ${spec.name(next.row)} ` +
          `(starts at ${next.row.min}). ${spec.name(next.row)} must start at ${expected}.`,
      });
    }
  }
  const last = sorted[sorted.length - 1];
  if (spec.whole ? last.row.max < spec.top : last.row.max !== spec.top) {
    issues.push({
      rows: [last.index],
      message: `${spec.name(last.row)} is the highest band, so it must end at ${spec.topLabel} (it ends at ${last.row.max}).`,
    });
  }
  return issues;
}

/** Priority scores run 0 to 5. */
export const PRIORITY_COVERAGE = { whole: false, top: 5, topLabel: '5' } as const;

/** Naira bands are whole numbers and the top band has no upper limit. */
export const FINANCIAL_COVERAGE = {
  whole: true,
  top: Number.MAX_SAFE_INTEGER,
  topLabel: 'no upper limit',
} as const;

/** Stored as the largest safe whole number; the editor shows it as "No upper limit". */
export const NO_UPPER_LIMIT = Number.MAX_SAFE_INTEGER;

/** The band with the highest minimum, which is the one that must have no upper limit. */
export function topBandIndex<T extends Range>(rows: T[]): number {
  let top = -1;
  rows.forEach((row, i) => {
    if (top < 0 || row.min > rows[top].min) top = i;
  });
  return top;
}

/** The same bands with the top one set to "no upper limit", so nobody has to type that number. */
export function withUnlimitedTop<T extends Range>(rows: T[]): T[] {
  const top = topBandIndex(rows);
  if (top < 0 || rows[top].max === NO_UPPER_LIMIT) return rows;
  return rows.map((row, i) => (i === top ? { ...row, max: NO_UPPER_LIMIT } : row));
}
