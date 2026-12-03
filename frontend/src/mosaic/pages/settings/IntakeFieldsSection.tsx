import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Asterisk, Eye, Paperclip, X } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import {
  apiErrorMessage,
  getActiveFormDefinition,
  getReferenceData,
  publishFormDefinition,
} from '../../../api/mosaic';
import type {
  DocumentCategory,
  FormDefinition,
  FormField,
  ReferenceData,
} from '../../../api/mosaicTypes';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { TextArea, TextInput, TextSelect } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { SaveBar } from '../../ui/SaveBar';
import { Switch } from '../../ui/Switch';
import { SettingsFlash } from './SettingsLayout';
import { SettingsEntityList, SettingsEntityRow, SettingsIntro } from './components/SettingsList';
import { ChangeNoteField } from './components/ChangeNoteField';
import { withChangeNoteBlock } from './components/changeNote';
import { ConditionBuilder } from './components/ConditionBuilder';
import {
  clearIntakeDraftStash,
  readIntakeDraftStash,
  writeIntakeDraftStash,
} from './intakeDraftStash';
import {
  DEFAULT_INTAKE_SECTION,
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  INTAKE_SECTIONS,
  buildConditionFields,
  describeCondition,
} from './constants';

/** Local rows carry a client-only id so unsaved items stay stable while editing. */
type FieldRow = FormField & { uid: string };
type CategoryRow = DocumentCategory & { uid: string };

let uidCounter = 0;
const nextUid = () => `row_${(uidCounter += 1)}`;

const CHOICE_TYPES: FormField['type'][] = ['select', 'multiselect'];
const LENGTH_TYPES: FormField['type'][] = ['text', 'textarea'];

function optionValues(options: FormField['options']): string[] {
  return (options || [])
    .map((o) => (typeof o === 'string' ? o : o.value || o.label))
    .filter(Boolean);
}

function sectionOf(field: FormField): string {
  return field.section || DEFAULT_INTAKE_SECTION;
}

const MAX_FIELD_LENGTH = 20000;

function defaultMaxLength(field: FormField): number {
  return field.type === 'textarea' ? 4000 : 500;
}

/**
 * Problems with a field's character limits, keyed by the input they belong to.
 * Mirrors the backend rule so an impossible range is stopped before publishing.
 */
function lengthBoundsErrors(field: FormField): { min?: string; max?: string } {
  if (!LENGTH_TYPES.includes(field.type)) return {};
  const min = field.minLength ?? 0;
  const max = field.maxLength ?? defaultMaxLength(field);

  if (!Number.isInteger(max) || max < 1 || max > MAX_FIELD_LENGTH) {
    return { max: `Enter a whole number from 1 to ${MAX_FIELD_LENGTH}.` };
  }
  if (!Number.isInteger(min) || min < 0) {
    return { min: 'Enter a whole number, 0 or more.' };
  }
  if (min > max) {
    return { min: `Can't be more than the maximum (${max}).`, max: `Can't be less than the minimum (${min}).` };
  }
  if (min === max) {
    return { min: `Must be less than the maximum (${max}).`, max: `Must be more than the minimum (${min}).` };
  }
  return {};
}

function hasLengthBoundsError(field: FormField): boolean {
  const errors = lengthBoundsErrors(field);
  return Boolean(errors.min || errors.max);
}

export default function IntakeFieldsSection() {
  const navigate = useNavigate();
  const { activeOrganization } = useAuth();
  const organizationId = activeOrganization?._id ?? null;
  const [form, setForm] = useState<FormDefinition | null>(null);
  const [fields, setFields] = useState<FieldRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [reference, setReference] = useState<ReferenceData | null>(null);
  const [baseline, setBaseline] = useState('');
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    // Only the latest run may apply its result. In development React runs this effect twice;
    // without this the second load overwrote the restored edits with the published form,
    // while the first one had already shown the "restored" notice.
    let cancelled = false;
    Promise.all([getActiveFormDefinition(), getReferenceData().catch(() => null)])
      .then(([def, ref]) => {
        if (cancelled) return;
        const nextFields = (def.fields || [])
          .slice()
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
          .map<FieldRow>((f) => ({ ...f, uid: nextUid() }));
        const nextCategories = (def.documentCategories || [])
          .slice()
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
          .map<CategoryRow>((c) => ({ ...c, uid: nextUid() }));

        setForm(def);
        setFields(nextFields);
        setCategories(nextCategories);
        setReference(ref);
        setBaseline(JSON.stringify({ fields: nextFields, categories: nextCategories }));

        // Returning from the preview: put back the edits that were not published yet.
        // Only edits made on top of the version that is still active are restored.
        const stash = readIntakeDraftStash(organizationId);
        clearIntakeDraftStash();
        if (stash && stash.baseVersion === def.version) {
          setFields(stash.fields.map<FieldRow>((f) => ({ ...f, uid: nextUid() })));
          setCategories(stash.documentCategories.map<CategoryRow>((c) => ({ ...c, uid: nextUid() })));
          setChangeNote(stash.changeNote ?? '');
          setMessage('Your unpublished changes were restored.');
        }
      })
      .catch((err) => {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load form'));
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  const dirty = Boolean(form) && JSON.stringify({ fields, categories }) !== baseline;

  const sectionOptions = useMemo(() => {
    const used = fields.map(sectionOf);
    return [...new Set([...INTAKE_SECTIONS, ...used])];
  }, [fields]);

  /** Sections in the order the intake form renders them, with their fields. */
  const grouped = useMemo(() => {
    const order = new Map(sectionOptions.map((s, i) => [s, i]));
    const byIndex = fields.map((field, index) => ({ field, index }));
    return sectionOptions
      .map((section) => ({
        section,
        entries: byIndex.filter(({ field }) => sectionOf(field) === section),
      }))
      .filter((group) => group.entries.length)
      .sort((a, b) => (order.get(a.section) ?? 0) - (order.get(b.section) ?? 0));
  }, [fields, sectionOptions]);

  const conditionFields = useMemo(
    () => buildConditionFields(fields, reference),
    [fields, reference],
  );

  const swapFields = (a: number, b: number) => {
    setFields((prev) => {
      const next = [...prev];
      [next[a], next[b]] = [next[b], next[a]];
      return next;
    });
  };

  const updateField = (uid: string, patch: Partial<FormField>) => {
    setFields((prev) => prev.map((f) => (f.uid === uid ? { ...f, ...patch } : f)));
  };

  const updateCategory = (uid: string, patch: Partial<DocumentCategory>) => {
    setCategories((prev) => prev.map((c) => (c.uid === uid ? { ...c, ...patch } : c)));
  };

  /**
   * The editor rows as the payload the backend publishes. Order is rebuilt from the
   * grouped view so the intake form renders sections and fields exactly as they
   * appear here. The preview uses the same payload, so what an admin previews is
   * what publishing would produce.
   */
  const buildDefinitionPayload = () => {
    const orderByUid = new Map<string, number>();
    grouped.forEach((group, groupIndex) => {
      group.entries.forEach(({ field }, position) => {
        orderByUid.set(field.uid, (groupIndex + 1) * 1000 + (position + 1) * 10);
      });
    });

    return {
      fields: fields.map(({ uid, ...field }) => ({
        ...field,
        // A blank id lets the backend mint a readable one from the label.
        fieldId: field.fieldId || '',
        section: sectionOf(field),
        order: orderByUid.get(uid) ?? 0,
        options: CHOICE_TYPES.includes(field.type) ? optionValues(field.options) : [],
      })),
      documentCategories: categories.map((cat, index) => ({
        categoryId: cat.categoryId || '',
        label: cat.label,
        required: cat.required,
        requiredWhen: cat.requiredWhen,
        order: (index + 1) * 10,
      })),
    };
  };

  /**
   * Opens the preview. Unsaved edits are previewed as they stand (and restored here
   * on return); with no edits the preview opens on the published form.
   */
  const openPreview = () => {
    if (!form) return;
    if (dirty && organizationId) {
      writeIntakeDraftStash({
        organizationId,
        baseVersion: form.version,
        name: form.name,
        changeNote,
        ...buildDefinitionPayload(),
      });
      navigate('/admin/intake-preview?version=draft');
      return;
    }
    clearIntakeDraftStash();
    navigate(`/admin/intake-preview?version=${form.version}`);
  };

  const publish = async () => {
    if (!form) return;
    setBusy(true);
    setError('');
    try {
      const saved = (await publishFormDefinition({
        name: form.name,
        changeNote: changeNote.trim(),
        ...buildDefinitionPayload(),
      })) as FormDefinition;

      const savedFields = (saved.fields || [])
        .slice()
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map<FieldRow>((f) => ({ ...f, uid: nextUid() }));
      const savedCategories = (saved.documentCategories || [])
        .slice()
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map<CategoryRow>((c) => ({ ...c, uid: nextUid() }));

      setForm(saved);
      setFields(savedFields);
      setCategories(savedCategories);
      setBaseline(JSON.stringify({ fields: savedFields, categories: savedCategories }));
      setChangeNote('');
      setMessage(`Published version ${saved.version}`);
    } catch (err) {
      setError(apiErrorMessage(err, 'Publish failed'));
    } finally {
      setBusy(false);
    }
  };

  const activeField = fields.find((f) => f.uid === editingField);
  const activeCategory = categories.find((c) => c.uid === editingCategory);
  const emptyLabels = fields.some((f) => !f.label.trim()) || categories.some((c) => !c.label.trim());
  const badLimitsField = fields.find(hasLengthBoundsError);
  const blockedReason = emptyLabels
    ? 'Every field and category needs a name.'
    : badLimitsField
      ? `"${badLimitsField.label.trim() || 'Untitled field'}" has impossible character limits. Fix the minimum and maximum before publishing.`
      : undefined;

  if (!form) return <p className="text-[13px] text-fg-muted">Loading…</p>;

  return (
    <div className="space-y-4">
      <SettingsFlash message={message} error={error} onClear={() => { setMessage(''); setError(''); }} />
      <SettingsIntro>
        Custom questions and evidence requested on the intake form. The Details step appears only
        after you add a field here. Publishing creates a new version — cases already submitted keep
        rendering against the version they were captured on.
      </SettingsIntro>

      {!fields.length && (
        <SettingsEntityList title="Fields" empty="No questions yet — add the first one below.">
          {null}
        </SettingsEntityList>
      )}

      {grouped.map(({ section, entries }) => (
        <SettingsEntityList
          key={section}
          eyebrow={`Section · ${entries.length} field${entries.length === 1 ? '' : 's'}`}
          title={section}
          empty="No fields in this section."
        >
          {entries.map(({ field, index }, position) => (
            <SettingsEntityRow
              key={field.uid}
              title={field.label || <span className="text-fg-subtle">Untitled field</span>}
              subtitle={field.helpText || undefined}
              badges={
                <>
                  <Chip tone="neutral">{FIELD_TYPE_LABELS[field.type]}</Chip>
                  {field.required && (
                    <Chip tone="brand" icon={<Asterisk className="h-3 w-3" />}>
                      Required
                    </Chip>
                  )}
                  {CHOICE_TYPES.includes(field.type) && (
                    <Chip tone="neutral" mono>
                      {optionValues(field.options).length} options
                    </Chip>
                  )}
                  {hasLengthBoundsError(field) && (
                    <Chip tone="danger" icon={<AlertTriangle className="h-3 w-3" />}>
                      Check limits
                    </Chip>
                  )}
                </>
              }
              onEdit={() => setEditingField(field.uid)}
              onDelete={() => setFields((prev) => prev.filter((f) => f.uid !== field.uid))}
              onMoveUp={
                position > 0 ? () => swapFields(index, entries[position - 1].index) : undefined
              }
              onMoveDown={
                position < entries.length - 1
                  ? () => swapFields(index, entries[position + 1].index)
                  : undefined
              }
            />
          ))}
        </SettingsEntityList>
      ))}

      <div className="flex flex-wrap justify-start gap-2">
        <Button
          onClick={() => {
            const uid = nextUid();
            setFields((prev) => [
              ...prev,
              {
                uid,
                fieldId: '',
                label: '',
                type: 'text',
                required: false,
                section: DEFAULT_INTAKE_SECTION,
              },
            ]);
            setEditingField(uid);
          }}
        >
          Add a field
        </Button>
        <Button icon={<Eye className="h-4 w-4" />} onClick={openPreview}>
          Preview form
        </Button>
      </div>

      <SettingsEntityList
        title="Evidence categories"
        description="Documents a requester can attach. A category can be always required, or required only when a condition is met."
        count={categories.length}
        onAdd={() => {
          const uid = nextUid();
          setCategories((prev) => [
            ...prev,
            { uid, categoryId: '', label: '', required: false },
          ]);
          setEditingCategory(uid);
        }}
        addLabel="Add category"
        empty="No evidence categories — requesters can submit without attachments."
      >
        {categories.map((cat, index) => {
          const condition = describeCondition(cat.requiredWhen, conditionFields);
          return (
            <SettingsEntityRow
              key={cat.uid}
              title={cat.label || <span className="text-fg-subtle">Untitled category</span>}
              subtitle={
                cat.required
                  ? 'Always required before submission.'
                  : condition
                    ? `Required when ${condition.charAt(0).toLowerCase()}${condition.slice(1)}.`
                    : 'Optional.'
              }
              badges={
                cat.required ? (
                  <Chip tone="brand" icon={<Paperclip className="h-3 w-3" />}>
                    Always required
                  </Chip>
                ) : condition ? (
                  <Chip tone="info">Conditional</Chip>
                ) : (
                  <Chip tone="neutral">Optional</Chip>
                )
              }
              onEdit={() => setEditingCategory(cat.uid)}
              onDelete={() => setCategories((prev) => prev.filter((c) => c.uid !== cat.uid))}
              onMoveUp={
                index > 0
                  ? () =>
                      setCategories((prev) => {
                        const next = [...prev];
                        [next[index - 1], next[index]] = [next[index], next[index - 1]];
                        return next;
                      })
                  : undefined
              }
              onMoveDown={
                index < categories.length - 1
                  ? () =>
                      setCategories((prev) => {
                        const next = [...prev];
                        [next[index + 1], next[index]] = [next[index], next[index + 1]];
                        return next;
                      })
                  : undefined
              }
            />
          );
        })}
      </SettingsEntityList>

      <ChangeNoteField visible={dirty} value={changeNote} onChange={setChangeNote} />

      <SaveBar
        dirty={dirty}
        busy={busy}
        onSave={() => void publish()}
        onReset={() => {
          const restored = JSON.parse(baseline) as { fields: FieldRow[]; categories: CategoryRow[] };
          setFields(restored.fields);
          setCategories(restored.categories);
          setChangeNote('');
        }}
        saveLabel="Publish form"
        blocked={withChangeNoteBlock(dirty, changeNote, blockedReason)}
        extra={
          <>
            <span className="font-mono text-[11px] text-fg-subtle">
              publishes v{(form.version ?? 0) + 1}
            </span>
            <Button size="sm" variant="ghost" icon={<Eye className="h-3.5 w-3.5" />} onClick={openPreview}>
              Preview before publishing
            </Button>
          </>
        }
      />

      <Modal
        open={Boolean(activeField)}
        onClose={() => setEditingField(null)}
        title={activeField?.label || 'New field'}
        eyebrow="Intake field"
        size="md"
        footer={
          <Button variant="primary" onClick={() => setEditingField(null)}>
            Done
          </Button>
        }
      >
        {activeField && (
          <div className="space-y-5">
            <TextInput
              label="Question"
              required
              autoFocus
              value={activeField.label}
              placeholder="What is the problem?"
              onChange={(e) => updateField(activeField.uid, { label: e.target.value })}
            />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextSelect
                label="Answer type"
                value={activeField.type}
                onChange={(e) =>
                  updateField(activeField.uid, { type: e.target.value as FormField['type'] })
                }
              >
                {FIELD_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {FIELD_TYPE_LABELS[type]}
                  </option>
                ))}
              </TextSelect>
              <TextSelect
                label="Section"
                hint="Groups the question on the intake form."
                value={sectionOf(activeField)}
                onChange={(e) => updateField(activeField.uid, { section: e.target.value })}
              >
                {sectionOptions.map((section) => (
                  <option key={section} value={section}>
                    {section}
                  </option>
                ))}
              </TextSelect>
            </div>

            <TextArea
              label="Help text"
              hint="Shown under the question. Optional."
              value={activeField.helpText || ''}
              onChange={(e) => updateField(activeField.uid, { helpText: e.target.value })}
            />

            {CHOICE_TYPES.includes(activeField.type) && (
              <OptionsEditor
                options={optionValues(activeField.options)}
                onChange={(options) => updateField(activeField.uid, { options })}
              />
            )}

            {LENGTH_TYPES.includes(activeField.type) && (() => {
              const limitErrors = lengthBoundsErrors(activeField);
              return (
                <div className="grid grid-cols-2 gap-4">
                  <TextInput
                    label="Minimum characters"
                    type="number"
                    min={0}
                    max={MAX_FIELD_LENGTH}
                    mono
                    value={activeField.minLength ?? 0}
                    error={limitErrors.min}
                    onChange={(e) =>
                      updateField(activeField.uid, { minLength: Number(e.target.value) || 0 })
                    }
                  />
                  <TextInput
                    label="Maximum characters"
                    type="number"
                    min={1}
                    max={MAX_FIELD_LENGTH}
                    mono
                    value={activeField.maxLength ?? defaultMaxLength(activeField)}
                    error={limitErrors.max}
                    onChange={(e) =>
                      updateField(activeField.uid, { maxLength: Number(e.target.value) || 1 })
                    }
                  />
                </div>
              );
            })()}

            <Switch
              checked={Boolean(activeField.required)}
              label="Required to submit"
              hint="Requesters cannot submit a case until this question is answered."
              onChange={(required) => updateField(activeField.uid, { required })}
            />
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(activeCategory)}
        onClose={() => setEditingCategory(null)}
        title={activeCategory?.label || 'New evidence category'}
        eyebrow="Evidence category"
        size="lg"
        footer={
          <Button variant="primary" onClick={() => setEditingCategory(null)}>
            Done
          </Button>
        }
      >
        {activeCategory && (
          <div className="space-y-5">
            <TextInput
              label="Category name"
              required
              autoFocus
              value={activeCategory.label}
              placeholder="Regulatory directive or audit finding"
              hint="Shown as the upload slot label on the evidence step."
              onChange={(e) => updateCategory(activeCategory.uid, { label: e.target.value })}
            />
            <Switch
              checked={Boolean(activeCategory.required)}
              label="Always required"
              hint="Every case must attach at least one document in this category."
              onChange={(required) => updateCategory(activeCategory.uid, { required })}
            />
            <div>
              <div className="mb-1.5 text-[13px] font-semibold text-fg-muted">
                Conditionally required
              </div>
              <ConditionBuilder
                fields={conditionFields}
                value={activeCategory.requiredWhen}
                onChange={(requiredWhen) => updateCategory(activeCategory.uid, { requiredWhen })}
                emptyLabel={
                  activeCategory.required
                    ? 'Already always required, so no condition is needed.'
                    : 'Optional for every case. Add a condition to require it only in certain situations.'
                }
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

/** Chip-based option editor: type and press Enter to add, click × to remove. */
function OptionsEditor({
  options,
  onChange,
}: {
  options: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');

  const add = () => {
    const value = draft.trim();
    if (!value || options.includes(value)) return;
    onChange([...options, value]);
    setDraft('');
  };

  return (
    <div>
      <div className="mb-1.5 text-[13px] font-semibold text-fg-muted">Choices</div>
      {options.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {options.map((option) => (
            <span
              key={option}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-[12.5px] text-fg"
            >
              {option}
              <button
                type="button"
                aria-label={`Remove ${option}`}
                onClick={() => onChange(options.filter((o) => o !== option))}
                className="text-fg-subtle transition-colors hover:text-danger"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <TextInput
            aria-label="New choice"
            placeholder="Add a choice and press Enter"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              add();
            }}
          />
        </div>
        <Button className="shrink-0" onClick={add} disabled={!draft.trim()}>
          Add
        </Button>
      </div>
    </div>
  );
}
