import type {
  CaseIntakePayload,
  DocumentCategory,
  FormDefinition,
  FormField,
  ReferenceData,
  ReferenceItem,
} from '../../api/mosaicTypes';

/**
 * Field-level validation for the intake form.
 *
 * Every problem is an `IntakeIssue`: the key of the field it belongs to, and a
 * message that names it. The same shape comes back from the server on submit, so
 * the form highlights fields and lists problems the same way for both.
 *
 * Keys are namespaced by where the field lives, so nothing here needs to know the
 * fields an admin has configured:
 *   title, groupDivision, ...   the fixed intake fields
 *   formData.<fieldId>          any field from the form definition
 *   gate1.<claim>               a Gate 1 answer (r1a, r1b, r2) or r1aImplementationDate
 *   evidence.<categoryId>       a required document category
 * Labels for form-definition fields and evidence categories are read from the
 * definition itself, so renamed or new fields work without changes.
 */
export interface IntakeIssue {
  key: string;
  message: string;
}

export type IntakeStepId = 'basics' | 'descriptive' | 'gate1' | 'evidence';

/** Order the steps appear in, used to sort issues and pick the first step to show. */
export const ISSUE_STEP_ORDER: IntakeStepId[] = ['basics', 'descriptive', 'gate1', 'evidence'];

export const ISSUE_STEP_LABEL: Record<IntakeStepId, string> = {
  basics: 'Basics',
  descriptive: 'Details',
  gate1: 'Gate 1',
  evidence: 'Evidence',
};

export function stepForIssueKey(key: string): IntakeStepId {
  if (key.startsWith('formData.')) return 'descriptive';
  if (key.startsWith('gate1.')) return 'gate1';
  if (key.startsWith('evidence.')) return 'evidence';
  return 'basics';
}

export function sortIssues(issues: IntakeIssue[]): IntakeIssue[] {
  return [...issues].sort(
    (a, b) =>
      ISSUE_STEP_ORDER.indexOf(stepForIssueKey(a.key)) - ISSUE_STEP_ORDER.indexOf(stepForIssueKey(b.key)),
  );
}

export const INTAKE_TEXT_LIMITS = {
  title: 200,
  groupDivisionOther: 120,
  platformOther: 120,
  financialBasis: 4000,
} as const;

/** Fields the form always shows itself, so a form definition never renders them twice. */
export const SEEDED_DETAILS_FIELD_IDS = new Set([
  'problemStatement',
  'whoAffected',
  'currentHandling',
  'expectedOutcome',
  'successMeasure',
]);

export const DEFAULT_BLOCK_MESSAGE =
  'Submissions for this option are not accepted. Choose a different value or contact an administrator.';

export function fieldLimit(field: FormField) {
  if (field.maxLength && field.maxLength > 0) return field.maxLength;
  return field.type === 'textarea' ? 4000 : 500;
}

export function isOtherChoice(value?: string) {
  const v = String(value || '').trim().toLowerCase();
  return v === 'other' || v === 'others';
}

export function findBlockedItem(
  items: ReferenceItem[] | undefined,
  value?: string,
  otherText?: string,
): ReferenceItem | null {
  const list = items || [];
  const selected = list.find((item) => item.value === value);
  if (selected?.blocked) return selected;
  if (isOtherChoice(value) && otherText?.trim()) {
    const typed = otherText.trim().toLowerCase();
    return list.find((item) => (
      item.blocked
      && (item.value.toLowerCase() === typed || item.label.toLowerCase() === typed)
    )) || null;
  }
  return null;
}

export function todayDateInput() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function customIntakeFields(formDef: FormDefinition | null) {
  return (formDef?.fields || []).filter((field) => !SEEDED_DETAILS_FIELD_IDS.has(field.fieldId));
}

function readPath(fields: CaseIntakePayload, path: string): unknown {
  const parts = path.split('.');
  let cur: unknown = fields;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function categoryIsRequired(cat: DocumentCategory, form: CaseIntakePayload): boolean {
  if (cat.required) return true;
  const when = cat.requiredWhen;
  if (!when?.field) return false;
  const actual = readPath(form, when.field);
  const op = when.operator || 'eq';
  if (op === 'eq') return String(actual ?? '') === String(when.value ?? '');
  return false;
}

/** Every problem with the form as it stands, across all steps. */
export function collectIntakeIssues(
  form: CaseIntakePayload,
  formDef: FormDefinition | null,
  reference?: ReferenceData | null,
): IntakeIssue[] {
  const issues: IntakeIssue[] = [];
  const add = (key: string, message: string) => {
    // One message per field: the first problem found is the one shown.
    if (!issues.some((issue) => issue.key === key)) issues.push({ key, message });
  };

  // Basics
  const title = form.title || '';
  if (!title.trim()) add('title', 'Enter a title.');
  else if (title.length > INTAKE_TEXT_LIMITS.title) {
    add('title', `Title must be ${INTAKE_TEXT_LIMITS.title} characters or fewer.`);
  }

  if (!form.groupDivision?.trim()) add('groupDivision', 'Select a group / division.');
  if (isOtherChoice(form.groupDivision)) {
    const other = form.groupDivisionOther || '';
    if (!other.trim()) add('groupDivisionOther', 'Specify the group / division.');
    else if (other.length > INTAKE_TEXT_LIMITS.groupDivisionOther) {
      add(
        'groupDivisionOther',
        `Group / division must be ${INTAKE_TEXT_LIMITS.groupDivisionOther} characters or fewer.`,
      );
    }
  }

  if (!form.projectType?.trim()) add('projectType', 'Select a project type.');
  if (!form.platform?.trim()) add('platform', 'Select a platform.');
  if (isOtherChoice(form.platform)) {
    const other = form.platformOther || '';
    if (!other.trim()) add('platformOther', 'Specify the platform.');
    else if (other.length > INTAKE_TEXT_LIMITS.platformOther) {
      add('platformOther', `Platform must be ${INTAKE_TEXT_LIMITS.platformOther} characters or fewer.`);
    }
  }

  const statement = form.financialBasis || '';
  if (!statement.trim()) add('financialBasis', 'Enter the business justification.');
  else if (statement.length > INTAKE_TEXT_LIMITS.financialBasis) {
    add(
      'financialBasis',
      `Business justification must be ${INTAKE_TEXT_LIMITS.financialBasis} characters or fewer.`,
    );
  }

  const blockedGroup = findBlockedItem(reference?.groupDivisions, form.groupDivision, form.groupDivisionOther);
  if (blockedGroup) add('groupDivision', blockedGroup.blockMessage || DEFAULT_BLOCK_MESSAGE);
  const blockedProject = findBlockedItem(reference?.projectTypes, form.projectType);
  if (blockedProject) add('projectType', blockedProject.blockMessage || DEFAULT_BLOCK_MESSAGE);
  const blockedPlatform = findBlockedItem(reference?.platforms, form.platform, form.platformOther);
  if (blockedPlatform) add('platform', blockedPlatform.blockMessage || DEFAULT_BLOCK_MESSAGE);

  // Details: whatever the form definition currently holds.
  const data = form.formData || {};
  for (const def of customIntakeFields(formDef)) {
    const key = `formData.${def.fieldId}`;
    const value = data[def.fieldId];

    if (def.type === 'number') {
      if (value === '' || value == null) {
        if (def.required) add(key, `${def.label} is required.`);
      } else if (!Number.isFinite(Number(value))) {
        add(key, `${def.label} must be a number.`);
      }
      continue;
    }
    if (def.type === 'boolean') {
      if (def.required && value !== true && value !== false) add(key, `${def.label} is required.`);
      continue;
    }
    if (def.type === 'multiselect') {
      const selected = Array.isArray(value) ? value.filter(Boolean) : [];
      if (def.required && selected.length === 0) add(key, `${def.label} is required.`);
      continue;
    }
    if (def.type === 'select' || def.type === 'date') {
      if (def.required && !String(value ?? '').trim()) add(key, `${def.label} is required.`);
      continue;
    }
    const text = value == null ? '' : String(value);
    if (text.length > fieldLimit(def)) {
      add(key, `${def.label} must be ${fieldLimit(def)} characters or fewer.`);
      continue;
    }
    const trimmed = text.trim();
    if (def.required && !trimmed) {
      add(key, `${def.label} is required.`);
    } else if (def.minLength && trimmed.length < def.minLength && (def.required || trimmed.length > 0)) {
      add(key, `${def.label} needs at least ${def.minLength} characters.`);
    }
  }

  // Gate 1
  const claimNames = { r1a: 'R1(a)', r1b: 'R1(b)', r2: 'R2' } as const;
  for (const claim of ['r1a', 'r1b', 'r2'] as const) {
    const answer = form.gate1?.[claim];
    if (answer !== 'Yes' && answer !== 'No') {
      add(`gate1.${claim}`, `Answer Yes or No for Gate 1 ${claimNames[claim]}.`);
    }
  }
  if (form.gate1?.r1a === 'Yes') {
    const date = form.gate1.r1aImplementationDate?.trim();
    if (!date) add('gate1.r1aImplementationDate', 'Enter an implementation timeline for Gate 1 R1(a).');
    else if (date < todayDateInput()) {
      add('gate1.r1aImplementationDate', 'Implementation timeline must be today or a future date.');
    }
  }

  // Evidence
  const attachments = form.attachments || [];
  for (const cat of formDef?.documentCategories || []) {
    if (!categoryIsRequired(cat, form)) continue;
    const count = attachments.filter(
      (item) => item.categoryId === cat.categoryId || item.category === cat.label,
    ).length;
    if (count < 1) add(`evidence.${cat.categoryId}`, `Upload the required evidence: ${cat.label}.`);
  }

  return sortIssues(issues);
}

/**
 * The issues a failed submission returned, or null when the response has none
 * (for example a server error), so the caller can show its generic message.
 */
export function issuesFromApiData(data: unknown): IntakeIssue[] | null {
  const raw = (data as { issues?: unknown } | null | undefined)?.issues;
  if (!Array.isArray(raw)) return null;
  const issues = raw
    .map((item) => {
      const entry = item as { field?: unknown; message?: unknown };
      return typeof entry?.field === 'string' && typeof entry?.message === 'string'
        ? { key: entry.field, message: entry.message }
        : null;
    })
    .filter((item): item is IntakeIssue => item !== null);
  return issues.length ? sortIssues(issues) : null;
}

/** Issues belonging to the given steps, in step order. */
export function issuesForSteps(issues: IntakeIssue[], steps: IntakeStepId[]): IntakeIssue[] {
  return issues.filter((issue) => steps.includes(stepForIssueKey(issue.key)));
}

/** The first step that has an issue, so the form can open on it. */
export function firstStepWithIssue(issues: IntakeIssue[]): IntakeStepId | null {
  return issues.length ? stepForIssueKey(sortIssues(issues)[0].key) : null;
}
