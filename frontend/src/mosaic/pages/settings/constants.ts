import type {
  FieldCondition,
  FormField,
  NotificationTemplateVariable,
  PriorityTerm,
  PriorityTermSource,
  PriorityTermTransform,
  ReferenceData,
} from '../../../api/mosaicTypes';

/**
 * Curated intake sections. Admins pick from these rather than typing free text,
 * so the intake page groups fields into a predictable set of headings.
 * Values already saved on a form are merged in at render time.
 */
export const INTAKE_SECTIONS = [
  'Problem & justification',
  'Solution & scope',
  'Impact & benefits',
  'Delivery & dependencies',
  'Details',
] as const;

export const DEFAULT_INTAKE_SECTION = 'Details';

export const FIELD_TYPE_LABELS: Record<FormField['type'], string> = {
  text: 'Short text',
  textarea: 'Long text',
  number: 'Number',
  select: 'Single choice',
  multiselect: 'Multiple choice',
  boolean: 'Yes / No',
  date: 'Date',
};

export const FIELD_TYPES = Object.keys(FIELD_TYPE_LABELS) as FormField['type'][];

/** How a condition's right-hand side should be captured. */
export type ValueMode = 'none' | 'single' | 'list' | 'number';

/**
 * Operator choices presented to admins. `id` exists because "is set" and
 * "is empty" are both the backend `exists` operator, distinguished by value.
 */
export interface OperatorOption {
  id: string;
  operator: 'eq' | 'neq' | 'in' | 'nin' | 'exists' | 'gt' | 'gte' | 'lt' | 'lte';
  label: string;
  valueMode: ValueMode;
  /** Fixed value written alongside the operator (used by exists). */
  fixedValue?: boolean;
}

export const OPERATOR_OPTIONS: Record<string, OperatorOption> = {
  eq: { id: 'eq', operator: 'eq', label: 'is', valueMode: 'single' },
  neq: { id: 'neq', operator: 'neq', label: 'is not', valueMode: 'single' },
  in: { id: 'in', operator: 'in', label: 'is any of', valueMode: 'list' },
  nin: { id: 'nin', operator: 'nin', label: 'is none of', valueMode: 'list' },
  gt: { id: 'gt', operator: 'gt', label: 'is greater than', valueMode: 'number' },
  gte: { id: 'gte', operator: 'gte', label: 'is at least', valueMode: 'number' },
  lt: { id: 'lt', operator: 'lt', label: 'is less than', valueMode: 'number' },
  lte: { id: 'lte', operator: 'lte', label: 'is at most', valueMode: 'number' },
  isSet: { id: 'isSet', operator: 'exists', label: 'is answered', valueMode: 'none', fixedValue: true },
  isEmpty: { id: 'isEmpty', operator: 'exists', label: 'is blank', valueMode: 'none', fixedValue: false },
};

const TEXT_OPERATORS = ['eq', 'neq', 'isSet', 'isEmpty'];
const CHOICE_OPERATORS = ['eq', 'neq', 'in', 'nin', 'isSet', 'isEmpty'];
const NUMBER_OPERATORS = ['eq', 'neq', 'gte', 'gt', 'lte', 'lt', 'isSet', 'isEmpty'];

/** A path the condition builder can reference, mirroring the backend allowlist. */
export interface ConditionField {
  /** Dotted path stored on the condition, e.g. `gate1.r1a`. */
  path: string;
  label: string;
  group: string;
  operatorIds: string[];
  options?: string[];
}

const YES_NO = ['Yes', 'No'];

/**
 * System case fields the backend accepts in a condition. Kept in sync with
 * `deterministicRuleEngine.SYSTEM_FIELD_PATHS`; `status` is deliberately omitted
 * because evidence rules are evaluated before a case has moved on.
 */
function systemConditionFields(reference?: ReferenceData | null): ConditionField[] {
  const values = (items?: ReferenceData['platforms']) =>
    (items || []).filter((i) => i.active !== false).map((i) => i.value);

  return [
    { path: 'gate1.r1a', label: 'Gate 1 — R1(a) regulatory', group: 'Gate 1', operatorIds: CHOICE_OPERATORS, options: YES_NO },
    { path: 'gate1.r1b', label: 'Gate 1 — R1(b) risk', group: 'Gate 1', operatorIds: CHOICE_OPERATORS, options: YES_NO },
    { path: 'gate1.r2', label: 'Gate 1 — R2 strategy', group: 'Gate 1', operatorIds: CHOICE_OPERATORS, options: YES_NO },
    { path: 'groupDivision', label: 'Group / division', group: 'Case basics', operatorIds: CHOICE_OPERATORS, options: values(reference?.groupDivisions) },
    { path: 'projectType', label: 'Project type', group: 'Case basics', operatorIds: CHOICE_OPERATORS, options: values(reference?.projectTypes) },
    { path: 'platform', label: 'Platform', group: 'Case basics', operatorIds: CHOICE_OPERATORS, options: values(reference?.platforms) },
    { path: 'title', label: 'Case title', group: 'Case basics', operatorIds: TEXT_OPERATORS },
    { path: 'estimatedAnnualValueNgn', label: 'Estimated annual value (NGN)', group: 'Financial', operatorIds: NUMBER_OPERATORS },
    { path: 'financialBasis', label: 'Business justification', group: 'Case basics', operatorIds: TEXT_OPERATORS },
  ];
}

function operatorIdsForFieldType(type: FormField['type']): string[] {
  if (type === 'number' || type === 'date') return NUMBER_OPERATORS;
  if (type === 'select' || type === 'multiselect' || type === 'boolean') return CHOICE_OPERATORS;
  return TEXT_OPERATORS;
}

function optionsForField(field: FormField): string[] | undefined {
  if (field.type === 'boolean') return YES_NO;
  if (field.type !== 'select' && field.type !== 'multiselect') return undefined;
  return (field.options || [])
    .map((o) => (typeof o === 'string' ? o : o.value || o.label))
    .filter(Boolean);
}

/**
 * Full catalog of referenceable fields: system case fields plus every custom
 * intake field on the form currently being edited.
 */
export function buildConditionFields(
  formFields: FormField[],
  reference?: ReferenceData | null,
): ConditionField[] {
  const custom = formFields
    .filter((field) => field.fieldId)
    .map<ConditionField>((field) => ({
      path: `formData.${field.fieldId}`,
      label: field.label || field.fieldId,
      group: 'Intake fields',
      operatorIds: operatorIdsForFieldType(field.type),
      options: optionsForField(field),
    }));

  return [...systemConditionFields(reference), ...custom];
}

/** Resolves the operator option that matches a stored condition. */
export function operatorOptionFor(operator?: string, value?: unknown): OperatorOption | undefined {
  if (operator === 'exists') {
    return value === false ? OPERATOR_OPTIONS.isEmpty : OPERATOR_OPTIONS.isSet;
  }
  return Object.values(OPERATOR_OPTIONS).find((o) => o.operator === operator && !o.fixedValue);
}

export function conditionValueList(value: FieldCondition['value']): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (value === undefined || value === null || value === '') return [];
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Plain-English rendering of a condition, used both inside the builder and for
 * the collapsed row summaries. Returns null when the condition is incomplete.
 */
export function describeCondition(
  condition: FieldCondition | undefined,
  fields: ConditionField[],
): string | null {
  if (!condition?.operator) return null;
  const label = fields.find((f) => f.path === condition.field)?.label || condition.field;
  const operator = operatorOptionFor(condition.operator, condition.value);
  if (!operator) return null;

  if (operator.valueMode === 'none') return `${label} ${operator.label}`;
  if (operator.valueMode === 'list') {
    const list = conditionValueList(condition.value);
    return list.length ? `${label} ${operator.label} ${list.join(' / ')}` : null;
  }
  const { value } = condition;
  if (value === '' || value === undefined || value === null) return null;
  return `${label} ${operator.label} ${String(value)}`;
}

/** A score input that a weighted formula term can read. */
export interface FormulaSource {
  id: PriorityTermSource;
  label: string;
  description: string;
}

/** Stable identity for a term, so the same input cannot be added twice. */
export function termKey(source: PriorityTermSource, transform: PriorityTermTransform): string {
  if (source === 'effort' && transform === 'inverse') return 'effortInverse';
  return transform === 'inverse' ? `${source}Inverse` : source;
}

/** Renders a formula as `(Value × 0.50) + ((5 − Effort) × 0.20)`. */
export function describeFormula(
  terms: PriorityTerm[],
  sources: FormulaSource[],
  scoreMax = 5,
): string {
  if (!terms.length) return 'No terms — priority cannot be calculated.';
  return terms
    .map((term) => {
      const label = sources.find((s) => s.id === term.source)?.label || term.source;
      const operand = term.transform === 'inverse' ? `(${scoreMax} − ${label})` : label;
      return `(${operand} × ${term.weight.toFixed(2)})`;
    })
    .join(' + ');
}

export function weightTotal(terms: PriorityTerm[]): number {
  return terms.reduce((sum, term) => sum + (Number(term.weight) || 0), 0);
}

/**
 * Substitutes `{{token}}` placeholders with sample data so admins see a rendered
 * message instead of guessing what a variable produces.
 */
export function renderTemplatePreview(
  template: string,
  variables: NotificationTemplateVariable[],
): string {
  const samples = new Map(variables.map((v) => [v.key, v.sample]));
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => samples.get(key) ?? match);
}
