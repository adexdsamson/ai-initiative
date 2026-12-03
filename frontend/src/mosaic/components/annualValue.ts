/**
 * The estimated annual value (NGN) a BPO evaluator enters.
 *
 * What was typed is checked as typed. It is never quietly cleaned up: a "-5000" that lost its
 * minus sign would be saved, and shown to the next reviewer, as a positive 5,000.
 */

const NEGATIVE = /[-\u2212\u2013\u2014]/;
const WHOLE_NAIRA = /^\d+$/;
const WITH_COMMAS = /^\d{1,3}(,\d{3})+$/;

/** Why the text is not an acceptable amount, or '' when it is. */
export function annualValueProblem(raw: string): string {
  const text = raw.trim();
  if (!text) return 'Enter the estimated annual value.';
  if (NEGATIVE.test(text)) return 'The amount cannot be negative. Enter 0 or more.';
  if (!WHOLE_NAIRA.test(text) && !WITH_COMMAS.test(text)) {
    return 'Enter a whole number of naira, using digits only.';
  }
  if (!Number.isSafeInteger(Number(text.replace(/,/g, '')))) return 'That amount is too large.';
  return '';
}

/** The amount as a number, or null when the text is not acceptable. */
export function parseAnnualValue(raw: string): number | null {
  if (annualValueProblem(raw)) return null;
  return Number(raw.trim().replace(/,/g, ''));
}
