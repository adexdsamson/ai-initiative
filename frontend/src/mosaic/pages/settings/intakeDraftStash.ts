import type { DocumentCategory, FormDefinition, FormField } from '../../../api/mosaicTypes';

/**
 * Hands the intake-field editor's unsaved changes to the form preview page and
 * back again. The preview is a separate page, so without this an admin who
 * opened it would lose every edit they had not published yet.
 *
 * Stored in sessionStorage (per tab, gone when the tab closes) and scoped to an
 * organisation and to the published version the edits started from.
 */
const KEY = 'mosaic.intakeFieldsDraft';

export interface IntakeDraftStash {
  organizationId: string;
  /** Published version the edits were made on top of. */
  baseVersion: number;
  name?: string;
  /** The note typed so far, so a round trip through the preview does not lose it. */
  changeNote?: string;
  fields: FormField[];
  documentCategories: DocumentCategory[];
}

export function writeIntakeDraftStash(stash: IntakeDraftStash): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(stash));
  } catch {
    // Storage can be unavailable (private mode, quota). The preview then shows the
    // published form instead, which is a safe fallback.
  }
}

export function readIntakeDraftStash(organizationId?: string | null): IntakeDraftStash | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IntakeDraftStash>;
    if (
      !parsed
      || !Array.isArray(parsed.fields)
      || !Array.isArray(parsed.documentCategories)
      || typeof parsed.baseVersion !== 'number'
      || !parsed.organizationId
      || parsed.organizationId !== organizationId
    ) {
      return null;
    }
    return parsed as IntakeDraftStash;
  } catch {
    return null;
  }
}

export function clearIntakeDraftStash(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * Turns unsaved editor rows into a definition the intake form can render.
 * New fields have no id until the backend mints one on publish, so they get a
 * temporary, preview-only id here. The stash itself keeps the blank id.
 */
export function stashToFormDefinition(stash: IntakeDraftStash): FormDefinition {
  return {
    version: stash.baseVersion + 1,
    status: 'draft',
    name: stash.name,
    fields: stash.fields.map((field, index) => ({
      ...field,
      fieldId: field.fieldId || `preview_field_${index}`,
      label: field.label || 'Untitled field',
    })),
    documentCategories: stash.documentCategories.map((category, index) => ({
      ...category,
      categoryId: category.categoryId || `preview_category_${index}`,
      label: category.label || 'Untitled category',
    })),
  };
}
