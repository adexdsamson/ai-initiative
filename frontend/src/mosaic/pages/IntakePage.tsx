import { useEffect, useMemo, useRef, useState, Fragment } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Eye, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  apiErrorMessage,
  discardPendingAttachment,
  getActiveFormDefinition,
  getActiveRubric,
  getBusinessCalendar,
  getCase,
  getFormDefinitionByVersion,
  getGate1Config,
  getReferenceData,
  isIntakeFrozen,
  listFormDefinitions,
  saveDraft,
  submitCase,
  uploadCaseAttachment,
} from '../../api/mosaic';
import type {
  BusinessCalendar,
  CaseAttachment,
  CaseIntakePayload,
  DocumentCategory,
  FormDefinition,
  FormField,
  Gate1Config,
  MosaicCase,
  ReferenceData,
  ReferenceItem,
} from '../../api/mosaicTypes';
import { useUnsavedFormGuard } from '../../hooks/useUnsavedFormGuard';
import { Alert, Button, Page, PageHeader } from '../ui';
import { FieldLabel, TextArea, TextInput, TextSelect } from '../ui/Field';
import { Panel, PanelHeader } from '../ui/Panel';
import { Chip } from '../ui/Chip';
import {
  ACCEPT_CASE_FILES,
  AttachmentRow,
} from '../components/AttachmentRow';
import { DiscardDraftDialog } from '../components/DiscardDraftDialog';
import { canManageMosaicAdmin } from '../roleHome';
import {
  readIntakeDraftStash,
  stashToFormDefinition,
} from './settings/intakeDraftStash';
import {
  DEFAULT_BLOCK_MESSAGE,
  INTAKE_TEXT_LIMITS,
  ISSUE_STEP_LABEL,
  ISSUE_STEP_ORDER,
  categoryIsRequired,
  collectIntakeIssues,
  customIntakeFields,
  fieldLimit,
  findBlockedItem,
  firstStepWithIssue,
  isOtherChoice,
  issuesFromApiData,
  issuesForSteps,
  sortIssues,
  stepForIssueKey,
  todayDateInput,
} from './intakeIssues';
import type { IntakeIssue, IntakeStepId } from './intakeIssues';

const FINANCIAL_BASIS_CATEGORY_ID = 'financialBasis';
const FINANCIAL_BASIS_CATEGORY = 'Financial basis';

const MAX_ATTACHMENTS = 20;
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;
const ATTACHMENT_EXT = /\.(pdf|csv|doc|docx|xls|xlsx)$/i;

function clampText(value: string, max: number) {
  return value.length > max ? value.slice(0, max) : value;
}

function attachmentProblem(file: File): string | null {
  if (!ATTACHMENT_EXT.test(file.name || '')) {
    return 'Only PDF, CSV, Word (.doc/.docx), and Excel (.xls/.xlsx) files are allowed.';
  }
  if (!file.size) return 'The selected file is empty.';
  if (file.size > MAX_ATTACHMENT_BYTES) return 'File exceeds the 15MB limit.';
  return null;
}

const STEPS = [
  { id: 'basics', label: 'Basics' },
  { id: 'descriptive', label: 'Details' },
  { id: 'gate1', label: 'Gate 1' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'review', label: 'Review' },
] as const;

type StepId = (typeof STEPS)[number]['id'];

const GATE1_RESUBMISSION_LOCK = {
  'gate1.r1a': {
    claim: 'r1a',
    categoryId: 'regulatoryEvidence',
    focus: 'the regulatory answer, its implementation timeline, and the regulatory evidence',
  },
  'gate1.r1b': {
    claim: 'r1b',
    categoryId: 'riskEvidence',
    focus: 'the risk answer and the risk evidence',
  },
  'gate1.r2': {
    claim: 'r2',
    categoryId: 'strategyEvidence',
    focus: 'the strategy answer and the strategy evidence',
  },
} as const;

type Gate1ResubmissionLock =
  (typeof GATE1_RESUBMISSION_LOCK)[keyof typeof GATE1_RESUBMISSION_LOCK];

function gate1ResubmissionLock(section?: string): Gate1ResubmissionLock | null {
  if (!section || !(section in GATE1_RESUBMISSION_LOCK)) return null;
  return GATE1_RESUBMISSION_LOCK[section as keyof typeof GATE1_RESUBMISSION_LOCK];
}

function attachmentInLock(
  attachment: CaseAttachment,
  lock: Gate1ResubmissionLock,
  categories: DocumentCategory[],
) {
  if (attachment.categoryId) return attachment.categoryId === lock.categoryId;
  const category = categories.find((item) => item.categoryId === lock.categoryId);
  return Boolean(category && attachment.category === category.label);
}

const emptyForm: CaseIntakePayload = {
  title: '',
  groupDivision: '',
  groupDivisionOther: '',
  projectType: '',
  platform: '',
  platformOther: '',
  digitalProduct: '',
  swrReference: '',
  financialBasis: '',
  estimatedAnnualValueNgn: 0,
  gate1: { r1a: '', r1b: '', r2: '', r1aImplementationDate: '' },
  formData: {},
  attachments: [],
};

function optionLabel(item: ReferenceItem) {
  return item.blocked ? `${item.label} (blocked)` : item.label;
}

function blockedError(item: ReferenceItem | null) {
  if (!item) return undefined;
  return item.blockMessage || DEFAULT_BLOCK_MESSAGE;
}

function displayGroupDivision(form: CaseIntakePayload) {
  if (isOtherChoice(form.groupDivision)) return form.groupDivisionOther || 'Other';
  return form.groupDivision || '';
}

function displayPlatform(form: CaseIntakePayload) {
  if (isOtherChoice(form.platform)) return form.platformOther || 'Others';
  return form.platform || '';
}

function optionValue(option: string | { value: string; label: string }) {
  return typeof option === 'string' ? option : option.value;
}

function optionText(option: string | { value: string; label: string }) {
  return typeof option === 'string' ? option : option.label;
}

function displayCustomFieldValue(field: FormField, value: unknown) {
  if (field.type === 'boolean') {
    if (value === true || value === 'true') return 'Yes';
    if (value === false || value === 'false') return 'No';
    return '';
  }
  if (field.type === 'multiselect') {
    const selected = Array.isArray(value) ? value.map(String).filter(Boolean) : [];
    if (!selected.length) return '';
    return selected
      .map((item) => {
        const match = (field.options || []).find((option) => optionValue(option) === item);
        return match ? optionText(match) : item;
      })
      .join(', ');
  }
  if (value == null || value === '') return '';
  if (field.type === 'select') {
    const text = String(value);
    const match = (field.options || []).find((option) => optionValue(option) === text);
    return match ? optionText(match) : text;
  }
  return String(value);
}

function activeOptions(items: ReferenceData['groupDivisions'] = []) {
  return items.filter((i) => i.active !== false).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/**
 * The requester intake form. With `preview` it becomes a read-only walkthrough for
 * administrators: the same form, rendered from a chosen form version (or from
 * unpublished edits), where nothing is loaded, saved, uploaded or submitted.
 */
export default function IntakePage({ preview = false }: { preview?: boolean }) {
  const { draftId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeOrganization } = useAuth();
  const organizationId = activeOrganization?._id ?? null;
  const isAdmin = canManageMosaicAdmin(activeOrganization);
  const previewSource = searchParams.get('version') || 'active';
  const [previewVersions, setPreviewVersions] = useState<FormDefinition[]>([]);
  const [hasUnpublishedDraft, setHasUnpublishedDraft] = useState(false);
  const [previewNotice, setPreviewNotice] = useState('');
  const previewLoadedOnce = useRef(false);
  const [step, setStep] = useState<StepId>('basics');
  const [form, setForm] = useState<CaseIntakePayload>(emptyForm);
  const [savedId, setSavedId] = useState<string | undefined>(draftId);
  const [draftCaseId, setDraftCaseId] = useState<string>('');
  // Status of the saved case being edited; empty until a draft has been loaded or saved.
  const [caseStatus, setCaseStatus] = useState<string>('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [formDef, setFormDef] = useState<FormDefinition | null>(null);
  // Version of the form currently published for new requests. An existing draft
  // keeps the version it was created under, which can be older than this.
  const [activeFormVersion, setActiveFormVersion] = useState<number | null>(null);
  const [rubricVersion, setRubricVersion] = useState<number | null>(null);
  const [reference, setReference] = useState<ReferenceData | null>(null);
  const [gate1, setGate1] = useState<Gate1Config | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  // Every field the last validation flagged. They stay highlighted until each is fixed.
  const [issues, setIssues] = useState<IntakeIssue[]>([]);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [evidenceCategoryId, setEvidenceCategoryId] = useState('');
  const [resubmission, setResubmission] = useState<MosaicCase['resubmission']>();
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [calendar, setCalendar] = useState<BusinessCalendar | null>(null);
  const [dirty, setDirty] = useState(false);
  const evidenceFileRef = useRef<HTMLInputElement>(null);
  const actionLock = useRef(false);

  useUnsavedFormGuard({
    enabled: dirty && !saving && !preview,
    message: 'You have unsaved changes on this intake form.',
  });

  useEffect(() => {
    if (!dirty || preview) return undefined;
    const onClick = (event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      const anchor = (event.target as HTMLElement | null)?.closest('a');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#')) return;
      if (!window.confirm('You have unsaved changes on this intake form. Leave this page?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [dirty, preview]);

  // Preview: load the shared reference data once, then whichever form version was chosen.
  useEffect(() => {
    if (!preview) return undefined;
    let cancelled = false;
    (async () => {
      // Only the first load blanks the page; switching versions swaps the form in place.
      if (!previewLoadedOnce.current) setLoading(true);
      try {
        const [active, ref, g1, rubric, versions] = await Promise.all([
          getActiveFormDefinition(),
          getReferenceData(),
          getGate1Config(),
          getActiveRubric().catch(() => null),
          listFormDefinitions().catch(() => [] as FormDefinition[]),
        ]);
        if (cancelled) return;

        const stash = readIntakeDraftStash(organizationId);
        setHasUnpublishedDraft(Boolean(stash));
        setReference(ref);
        setGate1(g1);
        setRubricVersion(rubric?.version ?? null);
        setActiveFormVersion(active.version);
        setPreviewVersions(
          (Array.isArray(versions) ? versions : []).slice().sort((a, b) => b.version - a.version),
        );

        let chosen: FormDefinition | null = null;
        if (previewSource === 'draft') {
          chosen = stash ? stashToFormDefinition(stash) : null;
          if (!chosen) {
            setError('There are no unpublished changes to preview. Showing the active form instead.');
          }
        } else if (previewSource !== 'active') {
          const wanted = Number(previewSource);
          if (Number.isInteger(wanted) && wanted >= 1) {
            chosen = wanted === active.version ? active : await getFormDefinitionByVersion(wanted);
          }
          if (cancelled) return;
          if (!chosen) setError('That form version could not be found. Showing the active form instead.');
        }
        const def = chosen ?? active;
        setFormDef(def);
        setEvidenceCategoryId((prev) => {
          const categories = def.documentCategories || [];
          return categories.some((c) => c.categoryId === prev) ? prev : categories[0]?.categoryId ?? '';
        });
        previewLoadedOnce.current = true;
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load the form preview'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [preview, previewSource, organizationId]);

  useEffect(() => {
    if (preview) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [fd, ref, g1, cal, rubric] = await Promise.all([
          getActiveFormDefinition(),
          getReferenceData(),
          getGate1Config(),
          getBusinessCalendar(),
          // The rubric label is informational; never block intake if it fails to load.
          getActiveRubric().catch(() => null),
        ]);
        if (cancelled) return;
        setFormDef(fd);
        setActiveFormVersion(fd.version);
        setRubricVersion(rubric?.version ?? null);
        setReference(ref);
        setGate1(g1);
        setCalendar(cal);
        const cats = fd.documentCategories || [];
        if (cats.length) setEvidenceCategoryId(cats[0].categoryId);

        if (draftId) {
          const detail = await getCase(draftId);
          if (detail.case.status !== 'Draft' && detail.case.status !== 'Resubmission') {
            navigate(`/cases/${detail.case.caseId}`, { replace: true });
            return;
          }
          // Use the form version this draft was created under, not the active one.
          if (detail.formDefinition) {
            setFormDef(detail.formDefinition);
            const pinnedCategories = detail.formDefinition.documentCategories || [];
            setEvidenceCategoryId(pinnedCategories[0]?.categoryId ?? '');
          }
          setSavedId(detail.case._id);
          // A draft has no case ID yet; only a returned request already has one.
          setDraftCaseId(detail.case.status === 'Draft' ? '' : detail.case.caseId);
          setCaseStatus(detail.case.status);
          const lock = detail.case.status === 'Resubmission'
            ? gate1ResubmissionLock(detail.case.resubmission?.scopedSection)
            : null;
          setResubmission(detail.case.status === 'Resubmission' ? detail.case.resubmission : undefined);
          if (lock) {
            setStep('gate1');
            setEvidenceCategoryId(lock.categoryId);
          }
          setForm({
            title: detail.case.title,
            groupDivision: detail.case.groupDivision,
            groupDivisionOther: detail.case.groupDivisionOther || '',
            projectType: detail.case.projectType,
            platform: detail.case.platform,
            platformOther: detail.case.platformOther || '',
            digitalProduct: '',
            swrReference: '',
            financialBasis: detail.case.financialBasis,
            estimatedAnnualValueNgn: 0,
            gate1: {
              r1a: detail.case.gate1?.r1a || '',
              r1b: detail.case.gate1?.r1b || '',
              r2: detail.case.gate1?.r2 || '',
              r1aImplementationDate: detail.case.gate1?.r1aImplementationDate || '',
            },
            formData: detail.case.formData || {},
            attachments: detail.case.attachments || [],
            department: typeof detail.case.department === 'string' ? detail.case.department : null,
          });
          setDirty(false);
        }
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, 'Failed to load intake configuration'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [draftId, navigate, preview]);

  useEffect(() => {
    const refreshGuards = () => {
      void Promise.all([getReferenceData(), getBusinessCalendar()])
        .then(([ref, cal]) => {
          setReference(ref);
          setCalendar(cal);
        })
        .catch(() => undefined);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshGuards();
    };
    window.addEventListener('focus', refreshGuards);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', refreshGuards);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const customFields = useMemo(() => customIntakeFields(formDef), [formDef]);
  const resubmissionLock = useMemo(
    () => gate1ResubmissionLock(resubmission?.scopedSection),
    [resubmission?.scopedSection],
  );
  const lockedElsewhere = Boolean(resubmissionLock);
  const visibleSteps = useMemo(
    () => (customFields.length ? STEPS : STEPS.filter((s) => s.id !== 'descriptive')),
    [customFields.length],
  );

  useEffect(() => {
    if (step === 'descriptive' && customFields.length === 0) {
      setStep('basics');
    }
  }, [step, customFields.length]);

  const fieldsBySection = useMemo(() => {
    const fields = [...customFields].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const map = new Map<string, FormField[]>();
    fields.forEach((f) => {
      const key = f.section || 'General';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(f);
    });
    return map;
  }, [customFields]);

  const requiredEvidence = useMemo(() => {
    return (formDef?.documentCategories || [])
      .filter((c) => categoryIsRequired(c, form))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [formDef, form]);

  const derivedIntakeRoute = useMemo(() => {
    return (form.platform || '').trim().toLowerCase() === 'seabaas' ? 'seabaas' as const : 'standard' as const;
  }, [form.platform]);

  const issueFor = (key: string) => issues.find((issue) => issue.key === key)?.message;

  const clearIssues = (matches: (key: string) => boolean) => {
    setIssues((prev) => (prev.some((issue) => matches(issue.key)) ? prev.filter((issue) => !matches(issue.key)) : prev));
  };

  /** Highlights every flagged field, lists them in the pop-up and opens the first step that has one. */
  const reportIssues = (list: IntakeIssue[]) => {
    const sorted = sortIssues(list);
    setIssues(sorted);
    setIssuesOpen(true);
    setError('');
    setSuccess('');
    const first = firstStepWithIssue(sorted);
    if (first) setStep(first);
  };

  const setField = <K extends keyof CaseIntakePayload>(key: K, value: CaseIntakePayload[K]) => {
    setDirty(true);
    clearIssues((issueKey) => (key === 'gate1' ? issueKey.startsWith('gate1.') : issueKey === key));
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const setFormDataField = (fieldId: string, value: unknown) => {
    setDirty(true);
    clearIssues((issueKey) => issueKey === `formData.${fieldId}`);
    setForm((prev) => ({
      ...prev,
      formData: { ...(prev.formData || {}), [fieldId]: value },
    }));
  };

  const blockForwardTo = (targetIndex: number) => {
    // A preview is for looking around: every step is reachable without filling in the last.
    if (preview) return false;
    const stepsToCheck = visibleSteps
      .slice(0, targetIndex)
      .map((item) => item.id)
      .filter(
        (id): id is IntakeStepId =>
          id !== 'review' && !(resubmissionLock && (id === 'basics' || id === 'descriptive')),
      );
    const found = issuesForSteps(collectIntakeIssues(form, formDef, reference), stepsToCheck);
    if (found.length) {
      reportIssues(found);
      return true;
    }
    return false;
  };

  const financialBasisFiles = (form.attachments || []).filter(
    (a) =>
      a.categoryId === FINANCIAL_BASIS_CATEGORY_ID || a.category === FINANCIAL_BASIS_CATEGORY,
  );
  const evidenceFiles = (form.attachments || []).filter(
    (a) =>
      a.categoryId !== FINANCIAL_BASIS_CATEGORY_ID && a.category !== FINANCIAL_BASIS_CATEGORY,
  );

  const clearEvidencePicker = () => {
    if (evidenceFileRef.current) evidenceFileRef.current.value = '';
  };

  const uploadEvidenceFile = async (file: File | null) => {
    if (!file) return;
    if (preview) {
      setPreviewNotice('Preview only: files are not uploaded.');
      clearEvidencePicker();
      return;
    }
    const rejectFile = (message: string) => {
      setError(message);
      setSuccess('');
      clearEvidencePicker();
    };
    const fileError = attachmentProblem(file);
    if (fileError) {
      rejectFile(fileError);
      return;
    }
    if ((form.attachments || []).length >= MAX_ATTACHMENTS) {
      rejectFile(`You can attach up to ${MAX_ATTACHMENTS} files.`);
      return;
    }
    const cat = (formDef?.documentCategories || []).find((c) => c.categoryId === evidenceCategoryId);
    if (!cat) {
      rejectFile('Choose an evidence category before uploading.');
      return;
    }
    if (resubmissionLock && cat.categoryId !== resubmissionLock.categoryId) {
      rejectFile('This resubmission only allows evidence for the sent-back Gate 1 claim.');
      return;
    }
    const duplicate = (form.attachments || []).some(
      (item) => item.name === file.name && (item.categoryId === cat.categoryId || item.category === cat.label),
    );
    if (duplicate) {
      rejectFile('This file is already attached in that category.');
      return;
    }
    setUploadingEvidence(true);
    setError('');
    try {
      const attachment = await uploadCaseAttachment(file, {
        category: cat.label,
        categoryId: cat.categoryId,
      });
      setDirty(true);
      clearIssues((key) => key.startsWith('evidence.'));
      setForm((prev) => ({
        ...prev,
        attachments: [...(prev.attachments || []), attachment],
      }));
    } catch (err) {
      setError(apiErrorMessage(err, 'Evidence upload failed'));
    } finally {
      setUploadingEvidence(false);
      clearEvidencePicker();
    }
  };

  const removeEvidence = (indexInEvidence: number) => {
    const target = evidenceFiles[indexInEvidence];
    if (!target) return;
    void discardPendingAttachment(target.storageKey);
    setDirty(true);
    setForm((prev) => ({
      ...prev,
      attachments: (prev.attachments || []).filter((a) => a !== target),
    }));
  };

  const removeFinancialFile = () => {
    (form.attachments || [])
      .filter(
        (a) =>
          a.categoryId === FINANCIAL_BASIS_CATEGORY_ID || a.category === FINANCIAL_BASIS_CATEGORY,
      )
      .forEach((a) => void discardPendingAttachment(a.storageKey));
    setDirty(true);
    setForm((prev) => ({
      ...prev,
      attachments: (prev.attachments || []).filter(
        (a) =>
          a.categoryId !== FINANCIAL_BASIS_CATEGORY_ID && a.category !== FINANCIAL_BASIS_CATEGORY,
      ),
    }));
  };

  const handleSaveDraft = async () => {
    if (preview) {
      setPreviewNotice('Preview only: nothing is saved.');
      return;
    }
    if (actionLock.current) return;
    actionLock.current = true;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const saved = await saveDraft(form, savedId);
      setSavedId(saved._id);
      setDraftCaseId(saved.status === 'Draft' ? '' : saved.caseId);
      if (saved.attachments) {
        setForm((prev) => ({ ...prev, attachments: saved.attachments || [] }));
      }
      setDirty(false);
      setSuccess(
        saved.status === 'Draft'
          ? 'Draft saved. A case ID is given when you submit.'
          : `Saved as ${saved.caseId}`,
      );
      if (!draftId) navigate(`/intake/${saved._id}`, { replace: true });
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to save draft'));
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (preview) {
      // Nothing is sent. Showing what is still missing lets an admin see the
      // required-field rules the way a requester would meet them.
      const missing = collectIntakeIssues(form, formDef, reference);
      setPreviewNotice(
        missing.length
          ? `Preview only: nothing is submitted. A requester would still need to fix: ${missing.map((issue) => issue.message).join(' ')}`
          : 'Preview only: nothing is submitted. A requester could submit this case.',
      );
      return;
    }
    if (actionLock.current) return;
    actionLock.current = true;
    setSaving(true);
    setError('');
    setSuccess('');
    let latestCalendar = calendar;
    let latestReference = reference;
    try {
      const [ref, cal] = await Promise.all([getReferenceData(), getBusinessCalendar()]);
      latestReference = ref;
      latestCalendar = cal;
      setReference(ref);
      setCalendar(cal);
    } catch {
      // Keep the values loaded with the form if a refresh fails; backend still enforces.
    }
    if (isIntakeFrozen(latestCalendar)) {
      setError(
        `Intake is frozen from ${latestCalendar?.freezeFrom} to ${latestCalendar?.freezeTo}. You can save a draft, but cases cannot be submitted until the freeze ends.`,
      );
      actionLock.current = false;
      setSaving(false);
      return;
    }
    const localIssues = collectIntakeIssues(form, formDef, latestReference);
    if (localIssues.length) {
      reportIssues(localIssues);
      actionLock.current = false;
      setSaving(false);
      return;
    }
    setIssues([]);
    setIssuesOpen(false);
    try {
      let draftMongoId = savedId;
      if (draftMongoId) {
        await saveDraft(form, draftMongoId);
      } else {
        const saved = await saveDraft(form);
        draftMongoId = saved._id;
        setSavedId(saved._id);
      }
      const submitted = await submitCase({ ...form, draftId: draftMongoId });
      setDirty(false);
      // The case page shows the confirmation, including whether the email went out.
      navigate(`/cases/${submitted.caseId}`, {
        state: { submitted: { caseId: submitted.caseId, receipt: submitted.receipt ?? null } },
      });
    } catch (err) {
      // The server names every affected field itself, so a renamed or new field needs no change here.
      const serverIssues = issuesFromApiData(
        (err as { response?: { data?: unknown } })?.response?.data,
      );
      if (serverIssues) reportIssues(serverIssues);
      else setError(apiErrorMessage(err, 'Failed to submit case'));
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  };

  // Only a saved, never-submitted draft can be discarded; a returned case keeps its history.
  const canDiscardDraft =
    !preview && Boolean(savedId) && !resubmission && (caseStatus === '' || caseStatus === 'Draft');

  const showIssueList = issuesOpen && issues.length > 0 && !error && !success;

  const stepIndex = visibleSteps.findIndex((s) => s.id === step);
  const intakeFrozen = isIntakeFrozen(calendar);

  const freezeLabel =
    calendar?.freezeFrom && calendar?.freezeTo
      ? `${new Date(`${calendar.freezeFrom}T00:00:00`).toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })} – ${new Date(`${calendar.freezeTo}T00:00:00`).toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })}`
      : '';

  if (loading) {
    return (
      <Page narrow>
        <PageHeader title="Intake" subtitle="Loading form definition…" />
      </Page>
    );
  }

  return (
    <Page narrow>
      <PageHeader
        eyebrow={preview ? 'Admin preview' : draftCaseId || 'Intake'}
        title={preview ? 'Intake form preview' : draftId ? 'Edit request' : 'New initiative case'}
        subtitle={
          preview
            ? 'Walk through the form as a requester sees it. Nothing here is saved, uploaded or submitted.'
            : resubmissionLock
              ? `Update ${resubmissionLock.focus}, then submit. The rest of the request stays as submitted.`
              : 'Complete all steps, attach required evidence, then submit from Review.'
        }
        action={
          <>
            {formDef && (
              <span title={preview ? 'The intake form version being previewed.' : 'The intake form version this request is created and validated under.'}>
                <Chip mono>{formDef.status === 'draft' ? 'Unpublished form' : `Form v${formDef.version}`}</Chip>
              </span>
            )}
            {rubricVersion != null && (
              <span title="The scoring rubric currently published. Scores are calculated under the rubric active when the BPO assessment is completed.">
                <Chip mono>Rubric v{rubricVersion} (current)</Chip>
              </span>
            )}
            {preview && (
              <Button variant="secondary" onClick={() => navigate('/admin/settings/intake')}>
                Back to form settings
              </Button>
            )}
            {!preview && isAdmin && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Eye className="h-3.5 w-3.5" />}
                onClick={() =>
                  navigate(`/admin/intake-preview?version=${formDef?.version ?? 'active'}`)
                }
              >
                Preview form versions
              </Button>
            )}
          </>
        }
      />

      {preview && formDef && (
        <Panel className="mb-4">
          <div className="space-y-3 p-4">
            <TextSelect
              label="Form version"
              hint="Choose an older version to see what the form looked like before it was changed."
              value={formDef.status === 'draft' ? 'draft' : String(formDef.version)}
              onChange={(e) => {
                setPreviewNotice('');
                setSearchParams({ version: e.target.value }, { replace: true });
              }}
            >
              {hasUnpublishedDraft && (
                <option value="draft">Unpublished changes (not yet published)</option>
              )}
              {previewVersions.map((v) => (
                <option key={v.version} value={String(v.version)}>
                  {`v${v.version} · ${v.status === 'active' ? 'Active' : 'Archived'}${
                    v.activatedAt ? ` · ${new Date(v.activatedAt).toLocaleDateString()}` : ''
                  }`}
                </option>
              ))}
            </TextSelect>
            <Alert tone="info" className="mb-0">
              Preview only: nothing you enter is saved, uploaded or submitted.{' '}
              {formDef.status === 'draft'
                ? `You are viewing your unpublished changes. Publishing them creates v${formDef.version}.`
                : activeFormVersion != null && formDef.version < activeFormVersion
                  ? `You are viewing v${formDef.version}, an older version. New requests use v${activeFormVersion}; requests already created under v${formDef.version} keep it.`
                  : `You are viewing the active form (v${formDef.version}).`}
            </Alert>
          </div>
        </Panel>
      )}

      {!preview && formDef && activeFormVersion != null && formDef.version < activeFormVersion && (
        <Alert tone="info" className="mb-4">
          This request uses intake form v{formDef.version}, the version it was created with. A newer
          form (v{activeFormVersion}) has since been published, but it applies only to new requests.
        </Alert>
      )}

      {resubmissionLock && (
        <Alert tone="warn" className="mb-4">
          This request was sent back. You can change {resubmissionLock.focus}. Every other field stays as submitted.
          {resubmission?.reason ? ` Reason: ${resubmission.reason}` : ''}
          {' '}Change the answer or upload new evidence before you resubmit. A claim that is sent back unchanged is refused.
        </Alert>
      )}

      {resubmission && !resubmissionLock && (
        <Alert tone="warn" className="mb-4">
          This request was sent back for its business justification.
          {resubmission.reason ? ` Reason: ${resubmission.reason}` : ''}
          {' '}Update the request before you resubmit. It is refused if nothing has changed.
        </Alert>
      )}
      {intakeFrozen && (
        <Alert tone="warn" className="mb-4">
          Intake is frozen {freezeLabel ? `(${freezeLabel})` : 'for this organisation'}. You can save
          a draft, but new cases cannot be submitted until the freeze ends.
        </Alert>
      )}

      <Panel className="mb-4 overflow-hidden">
        {/* Progress Indicator Header */}
        <div className="border-b border-line bg-surface px-6 pt-6 pb-10">
          <div className="flex w-full items-center relative">
            
            {/* Step 0 (Empty starting circle) */}
            <div className="relative flex flex-col items-center justify-center w-9 flex-shrink-0 z-10">
              <div className="h-9 w-9 flex items-center justify-center">
                <div className="h-3.5 w-3.5 rounded-full bg-brand shadow-sm" />
              </div>
            </div>

            {/* Line connecting Step 0 to Step 1 (shorter length, vertically centered with h-9 circles) */}
            <div className="flex-[0.5] relative h-[3px] z-0 flex items-center">
  <div className={`absolute -left-[1.125rem] right-0 h-[3px] transition-colors duration-500 ease-in-out ${stepIndex >= 0 ? 'bg-brand' : 'bg-line'}`} />
</div>

            {/* Steps 1 to 5 */}
            {visibleSteps.map((s, i) => {
              const isCompleted = i < stepIndex;
              const isCurrent = i === stepIndex;

              return (
                <Fragment key={s.id}>
                  {/* Line between the numbered steps */}
                  {i > 0 && (
                    <div className="flex-1 relative h-[3px] z-0 flex items-center">
                      <div className={`absolute left-0 right-0 h-[3px] transition-colors duration-500 ease-in-out ${isCompleted || isCurrent ? 'bg-brand' : 'bg-line'}`} />
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (i > stepIndex && blockForwardTo(i)) return;
                      setError('');
                      setStep(s.id);
                    }}
                    className="relative z-10 flex flex-col items-center group outline-none focus:outline-none w-9 flex-shrink-0"
                  >
                    <span
                      className={`grid h-9 w-9 place-items-center rounded-full font-mono text-[13px] font-semibold transition-all duration-300 z-10 ${
                        isCompleted || isCurrent
                          ? 'bg-brand text-brand-fg shadow-md border-none'
                          : 'bg-surface border-2 border-line text-fg-subtle group-hover:border-fg-muted group-hover:text-fg'
                      } ${isCurrent ? 'ring-4 ring-brand/20' : ''}`}
                    >
                      {i + 1}
                    </span>
                    <span className={`absolute top-12 text-[12px] font-medium tracking-header whitespace-nowrap transition-colors duration-300 ${
                      isCompleted || isCurrent ? 'text-fg' : 'text-fg-subtle'
                    }`}>
                      {s.label}
                    </span>
                  </button>
                </Fragment>
              );
            })}
          </div>
        </div>

        {/* Main Form Content */}
        <div className="bg-surface px-6 py-6">
          <div className="space-y-6">

            {step === 'basics' && (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {lockedElsewhere && (
                  <p className="md:col-span-2 text-[12.5px] text-fg-muted">
                    This section is locked for this resubmission.
                  </p>
                )}
                <div className="md:col-span-2">
                  <TextInput
                    label="Title"
                    required
                    disabled={lockedElsewhere}
                    placeholder="Enter initiative title"
                    error={issueFor('title')}
                    value={form.title || ''}
                    maxLength={INTAKE_TEXT_LIMITS.title}
                    showCount
                    onChange={(e) => setField('title', clampText(e.target.value, INTAKE_TEXT_LIMITS.title))}
                  />
                </div>
                <div>
                  <TextSelect
                    label="Group / division"
                    required
                    disabled={lockedElsewhere}
                    value={form.groupDivision || ''}
                    onChange={(e) => setField('groupDivision', e.target.value)}
                    error={
                      blockedError(
                        findBlockedItem(
                          reference?.groupDivisions,
                          form.groupDivision,
                          form.groupDivisionOther,
                        ),
                      ) ?? issueFor('groupDivision')
                    }
                  >
                    <option value="">Select…</option>
                    {activeOptions(reference?.groupDivisions).map((o) => (
                      <option key={o.value} value={o.value}>
                        {optionLabel(o)}
                      </option>
                    ))}
                  </TextSelect>
                  {isOtherChoice(form.groupDivision) && (
                    <div className="mt-3">
                      <TextInput
                        label="Specify group / division"
                        required
                        disabled={lockedElsewhere}
                        placeholder="Enter the group or division"
                        error={issueFor('groupDivisionOther')}
                        value={form.groupDivisionOther || ''}
                        maxLength={INTAKE_TEXT_LIMITS.groupDivisionOther}
                        showCount
                        onChange={(e) => setField('groupDivisionOther', clampText(e.target.value, INTAKE_TEXT_LIMITS.groupDivisionOther))}
                      />
                    </div>
                  )}
                </div>
                <TextSelect
                  label="Project type"
                  required
                  disabled={lockedElsewhere}
                  value={form.projectType || ''}
                  onChange={(e) => setField('projectType', e.target.value)}
                  error={
                    blockedError(findBlockedItem(reference?.projectTypes, form.projectType))
                    ?? issueFor('projectType')
                  }
                >
                  <option value="">Select…</option>
                  {activeOptions(reference?.projectTypes).map((o) => (
                    <option key={o.value} value={o.value}>
                      {optionLabel(o)}
                    </option>
                  ))}
                </TextSelect>
                <div>
                  <TextSelect
                    label="Platform"
                    required
                    disabled={lockedElsewhere}
                    value={form.platform || ''}
                    onChange={(e) => setField('platform', e.target.value)}
                    error={
                      blockedError(
                        findBlockedItem(
                          reference?.platforms,
                          form.platform,
                          form.platformOther,
                        ),
                      ) ?? issueFor('platform')
                    }
                  >
                    <option value="">Select…</option>
                    {activeOptions(reference?.platforms).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </TextSelect>
                  {isOtherChoice(form.platform) && (
                    <div className="mt-3">
                      <TextInput
                        label="Specify platform"
                        required
                        disabled={lockedElsewhere}
                        placeholder="Enter the platform"
                        error={issueFor('platformOther')}
                        value={form.platformOther || ''}
                        maxLength={INTAKE_TEXT_LIMITS.platformOther}
                        showCount
                        onChange={(e) => setField('platformOther', clampText(e.target.value, INTAKE_TEXT_LIMITS.platformOther))}
                      />
                    </div>
                  )}
                </div>
                {derivedIntakeRoute !== 'standard' && (
                  <div className="md:col-span-2">
                    <Chip tone="info">Intake route tag: SEABaaS</Chip>
                  </div>
                )}
                <div className="md:col-span-2 space-y-3">
                  <TextArea
                    label="Business justification"
                    required
                    disabled={lockedElsewhere}
                    placeholder="Describe the business justification, expected benefit, and how this request should be evaluated"
                    value={form.financialBasis || ''}
                    error={issueFor('financialBasis')}
                    maxLength={INTAKE_TEXT_LIMITS.financialBasis}
                    showCount
                    onChange={(e) => setField('financialBasis', clampText(e.target.value, INTAKE_TEXT_LIMITS.financialBasis))}
                  />
                  {/*
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={financialFileRef}
                      type="file"
                      accept={ACCEPT_CASE_FILES}
                      className="hidden"
                      onChange={(e) => uploadFinancialFile(e.target.files?.[0] || null)}
                    />
                    <Button
                      variant="soft"
                      size="sm"
                      loading={uploadingFinancial}
                      icon={<Upload className="h-3.5 w-3.5" />}
                      onClick={() => financialFileRef.current?.click()}
                    >
                      Upload supporting file
                    </Button>
                    <span className="text-[11px] text-fg-subtle">PDF, CSV, Word, or Excel · max 15MB</span>
                  </div>
                  */}
                  {financialBasisFiles.map((a) => (
                    <AttachmentRow
                      key={a.storageKey || a.name}
                      attachment={a}
                      onRemove={lockedElsewhere ? undefined : removeFinancialFile}
                    />
                  ))}
                </div>
              </div>
            )}

            {step === 'descriptive' && (
              <div className="space-y-6">
                {lockedElsewhere && (
                  <p className="text-[12.5px] text-fg-muted">
                    This section is locked for this resubmission.
                  </p>
                )}
                {[...fieldsBySection.entries()].map(([section, fields]) => (
                  <div key={section}>
                    <div className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                      {section}
                    </div>
                    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                      {fields.map((field) => (
                        <DynamicField
                          key={field.fieldId}
                          field={field}
                          disabled={lockedElsewhere}
                          error={issueFor(`formData.${field.fieldId}`)}
                          value={(form.formData || {})[field.fieldId]}
                          onChange={(v) => setFormDataField(field.fieldId, v)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
                {!formDef?.fields?.length && (
                  <p className="text-[13px] text-fg-muted">No descriptive fields published yet.</p>
                )}
              </div>
            )}

            {step === 'gate1' && gate1 && (
              <div className="space-y-5">
                <p className="text-[12.5px] leading-data text-fg-muted">
                  Answering Yes on a claim may require matching evidence on the next step.
                </p>
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {(['r1a', 'r1b', 'r2'] as const).map((key) => {
                    const value = form.gate1?.[key] || '';
                    const claimLocked = Boolean(resubmissionLock && resubmissionLock.claim !== key);
                    return (
                      <div key={key} className={`rounded-xl border bg-sunken px-5 py-5 flex flex-col ${issueFor(`gate1.${key}`) ? 'border-danger/60' : 'border-line'} ${key === 'r2' ? 'md:col-span-2' : ''} ${claimLocked ? 'opacity-60' : ''}`}>
                        <div className="mb-4 flex-grow">
                          <div className="text-[13px] font-semibold text-fg mb-1.5">
                            {gate1.claims[key].label}
                          </div>
                          <div className="text-[12px] text-fg-muted leading-relaxed">
                            {gate1.claims[key].helpText}
                          </div>
                          {resubmissionLock && (
                            <div className="mt-2 text-[12px] font-medium text-fg-muted">
                              {claimLocked ? 'Locked' : 'You can change this answer.'}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 mt-auto pt-2">
                          <button
                            type="button"
                            disabled={claimLocked}
                            onClick={() =>
                              setField('gate1', {
                                ...(form.gate1 || {}),
                                [key]: 'Yes',
                              })
                            }
                            className={`px-5 py-1.5 rounded-full text-[13px] font-medium transition-colors duration-200 disabled:cursor-not-allowed ${
                              value === 'Yes'
                                ? 'bg-brand text-brand-fg shadow-sm'
                                : 'bg-surface border border-line text-fg hover:bg-raised'
                            }`}
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            disabled={claimLocked}
                            onClick={() =>
                              setField('gate1', {
                                ...(form.gate1 || {}),
                                [key]: 'No',
                                ...(key === 'r1a' ? { r1aImplementationDate: '' } : {}),
                              })
                            }
                            className={`px-5 py-1.5 rounded-full text-[13px] font-medium transition-colors duration-200 disabled:cursor-not-allowed ${
                              value === 'No'
                                ? 'bg-brand text-brand-fg shadow-sm'
                                : 'bg-surface border border-line text-fg hover:bg-raised'
                            }`}
                          >
                            No
                          </button>
                        </div>
                        {issueFor(`gate1.${key}`) && (
                          <p className="mt-3 text-[11.5px] leading-data text-danger">{issueFor(`gate1.${key}`)}</p>
                        )}
                        {key === 'r1a' && value === 'Yes' && (
                          <div className="mt-4">
                            <TextInput
                              type="date"
                              label="Implementation timeline"
                              required
                              disabled={claimLocked}
                              min={todayDateInput()}
                              max="9999-12-31"
                              error={
                                form.gate1?.r1aImplementationDate
                                && form.gate1.r1aImplementationDate < todayDateInput()
                                  ? 'Choose today or a future date.'
                                  : issueFor('gate1.r1aImplementationDate')
                              }
                              value={form.gate1?.r1aImplementationDate || ''}
                              onChange={(e) =>
                                setField('gate1', {
                                  ...(form.gate1 || {}),
                                  r1a: 'Yes',
                                  r1aImplementationDate: e.target.value,
                                })
                              }
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {step === 'evidence' && (
              <div className="space-y-4">
                <p className="text-[12.5px] leading-data text-fg-muted">
                  {resubmissionLock
                    ? 'You can add or remove evidence for the sent-back claim. Other files stay as submitted.'
                    : 'Upload required evidence by category. Accepted types: PDF, CSV, Word (.doc/.docx), Excel (.xls/.xlsx). Preview PDF and CSV in the browser; download others to open.'}
                </p>

                {requiredEvidence.length > 0 && (
                  <div className="rounded-xl border border-warn/30 bg-warn-soft px-4 py-3">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-warn">
                      Required for submit
                    </div>
                    <ul className="space-y-1 text-[12.5px] text-fg">
                      {requiredEvidence.map((cat) => {
                        const have = evidenceFiles.some(
                          (a) => a.categoryId === cat.categoryId || a.category === cat.label,
                        );
                        return (
                          <li
                            key={cat.categoryId}
                            className={`flex items-center gap-2 ${
                              issueFor(`evidence.${cat.categoryId}`) ? 'font-medium text-danger' : ''
                            }`}
                          >
                            <Chip tone={have ? 'success' : issueFor(`evidence.${cat.categoryId}`) ? 'danger' : 'warn'} mono>
                              {have ? 'ok' : 'needed'}
                            </Chip>
                            {cat.label}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto]">
                  <TextSelect
                    label="Category"
                    disabled={Boolean(resubmissionLock)}
                    value={evidenceCategoryId}
                    onChange={(e) => setEvidenceCategoryId(e.target.value)}
                  >
                    <option value="">Select category…</option>
                    {(formDef?.documentCategories || [])
                      .filter((c) => !resubmissionLock || c.categoryId === resubmissionLock.categoryId)
                      .map((c) => (
                      <option key={c.categoryId} value={c.categoryId}>
                        {c.label}
                        {categoryIsRequired(c, form) ? ' *' : ''}
                      </option>
                    ))}
                  </TextSelect>
                  <div className="flex items-end">
                    <input
                      ref={evidenceFileRef}
                      type="file"
                      accept={ACCEPT_CASE_FILES}
                      className="hidden"
                      onChange={(e) => uploadEvidenceFile(e.target.files?.[0] || null)}
                    />
                    <Button
                      variant="soft"
                      icon={<Upload className="h-4 w-4" />}
                      loading={uploadingEvidence}
                      onClick={() => {
                        if (preview) {
                          setPreviewNotice('Preview only: files are not uploaded.');
                          return;
                        }
                        if (!evidenceCategoryId) {
                          setError('Choose an evidence category before uploading.');
                          return;
                        }
                        evidenceFileRef.current?.click();
                      }}
                    >
                      Upload file
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  {evidenceFiles.length === 0 ? (
                    <p className="text-[13px] text-fg-subtle">No evidence attached yet.</p>
                  ) : (
                    evidenceFiles.map((a, index) => {
                      const canRemove = !resubmissionLock
                        || attachmentInLock(a, resubmissionLock, formDef?.documentCategories || []);
                      return (
                      <AttachmentRow
                        key={`${a.storageKey || a.name}-${index}`}
                        attachment={a}
                        onRemove={canRemove ? () => removeEvidence(index) : undefined}
                      />
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {step === 'review' && (
              <div className="space-y-3">
                <PanelHeader title={form.title || 'Untitled'} eyebrow="Ready to submit" />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <ReviewRow label="Division" value={displayGroupDivision(form)} />
                  <ReviewRow label="Type" value={form.projectType} />
                  <ReviewRow label="Platform" value={displayPlatform(form)} />
                  {derivedIntakeRoute !== 'standard' && (
                    <ReviewRow label="Intake route" value="SEABaaS" />
                  )}
                  {[...customFields]
                    .filter((field) => field.type !== 'textarea')
                    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                    .map((field) => (
                      <ReviewRow
                        key={field.fieldId}
                        label={field.label}
                        value={displayCustomFieldValue(field, (form.formData || {})[field.fieldId])}
                      />
                    ))}
                  <ReviewRow label="Gate 1 R1a" value={form.gate1?.r1a} />
                  {form.gate1?.r1a === 'Yes' && (
                    <ReviewRow label="Implementation timeline" value={form.gate1?.r1aImplementationDate} />
                  )}
                  <ReviewRow label="Gate 1 R1b" value={form.gate1?.r1b} />
                  <ReviewRow label="Gate 1 R2" value={form.gate1?.r2} />
                  <ReviewRow
                    label="Evidence"
                    value={`${(form.attachments || []).length} document(s)`}
                  />
                  <ReviewRow label="Business justification" value={form.financialBasis} wide />
                  {[...customFields]
                    .filter((field) => field.type === 'textarea')
                    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                    .map((field) => (
                      <ReviewRow
                        key={field.fieldId}
                        label={field.label}
                        value={displayCustomFieldValue(field, (form.formData || {})[field.fieldId])}
                        wide
                      />
                    ))}
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Chip tone="info">Form v{formDef?.version ?? '—'}</Chip>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-line bg-sunken/60 px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="ghost"
              disabled={stepIndex <= 0}
              onClick={() => setStep(visibleSteps[Math.max(0, stepIndex - 1)].id)}
            >
              Back
            </Button>
            <div className="flex flex-wrap gap-2">
              {canDiscardDraft && (
                <Button
                  variant="destructive"
                  disabled={saving}
                  icon={<Trash2 className="h-4 w-4" />}
                  onClick={() => setDiscardOpen(true)}
                >
                  Discard draft
                </Button>
              )}
              <Button loading={saving} onClick={handleSaveDraft}>
                Save draft
              </Button>
              {step !== 'review' ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    if (blockForwardTo(stepIndex + 1)) return;
                    setError('');
                    setStep(visibleSteps[Math.min(visibleSteps.length - 1, stepIndex + 1)].id);
                  }}
                >
                  Continue
                </Button>
              ) : (
                <Button
                  variant="primary"
                  loading={saving}
                  disabled={intakeFrozen}
                  onClick={handleSubmit}
                >
                  Submit case
                </Button>
              )}
            </div>
          </div>
        </div>
      </Panel>

      {preview && previewNotice && (
        <Alert tone="info" onDismiss={() => setPreviewNotice('')}>
          {previewNotice}
        </Alert>
      )}

      <div className="text-center">
        {preview ? (
          <Link to="/admin/settings/intake" className="text-[13px] text-fg-muted hover:text-brand-ink">
            Back to form settings
          </Link>
        ) : (
          <Link to="/requests" className="text-[13px] text-fg-muted hover:text-brand-ink">
            Back to my requests
          </Link>
        )}
      </div>

      {/* Toast Notification for Success/Error */}
      {(error || success || showIssueList) && (
        <div className="fixed top-6 right-6 z-[100] w-[calc(100%-3rem)] max-w-sm animate-in slide-in-from-top-4 fade-in duration-300">
          <div className="relative w-full rounded-2xl bg-surface p-5 shadow-2xl border border-line">
            <button
              onClick={() => { setError(''); setSuccess(''); setIssuesOpen(false); }}
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full text-xl leading-none text-fg-muted hover:bg-raised hover:text-fg transition-colors focus:outline-none"
              aria-label="Close"
            >
              ×
            </button>
            
            <div className="flex flex-col items-start text-left pr-8">
              {success ? (
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand text-brand-fg mb-4 text-lg font-bold shadow-sm">
                  ✓
                </div>
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-danger text-white mb-4 text-lg font-bold shadow-sm">
                  !
                </div>
              )}
              
              <h3 className="text-lg font-bold text-fg mb-1">
                {success
                  ? 'Success'
                  : showIssueList
                    ? `${issues.length} field${issues.length === 1 ? '' : 's'} need${issues.length === 1 ? 's' : ''} attention`
                    : 'Something went wrong'}
              </h3>

              {showIssueList ? (
                <div className="w-full">
                  <p className="mb-3 text-[13px] leading-relaxed text-fg-subtle">
                    Fix these before continuing. They are highlighted on the form.
                  </p>
                  <div className="max-h-72 space-y-3 overflow-auto pr-1">
                    {ISSUE_STEP_ORDER.map((stepId) => {
                      const inStep = issuesForSteps(issues, [stepId]);
                      if (!inStep.length) return null;
                      return (
                        <div key={stepId}>
                          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
                            {ISSUE_STEP_LABEL[stepId]}
                          </div>
                          <ul className="space-y-1">
                            {inStep.map((issue) => (
                              <li key={issue.key}>
                                <button
                                  type="button"
                                  onClick={() => setStep(stepForIssueKey(issue.key))}
                                  className="w-full rounded-lg px-2 py-1 text-left text-[13px] leading-relaxed text-danger hover:bg-danger/10"
                                >
                                  {issue.message}
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-[13px] text-fg-subtle leading-relaxed whitespace-pre-wrap">
                  {success || error}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <DiscardDraftDialog
        draft={
          discardOpen && savedId
            ? { _id: savedId, caseId: draftCaseId, title: form.title }
            : null
        }
        onClose={() => setDiscardOpen(false)}
        onDiscarded={() => {
          // Files uploaded in this session but never saved are not part of the deleted
          // draft; discard them too. Already-deleted files are ignored by the server.
          (form.attachments || []).forEach((a) => void discardPendingAttachment(a.storageKey));
          // The draft is gone, so there is nothing left to warn about as unsaved.
          setDirty(false);
          setDiscardOpen(false);
          navigate('/requests', { replace: true });
        }}
      />
    </Page>
  );
}

function ReviewRow({
  label,
  value,
  wide,
}: {
  label: string;
  value?: string | number | null;
  wide?: boolean;
}) {
  const text = value == null || value === '' ? '—' : String(value);
  return (
    <div className={`rounded-xl border border-line bg-sunken px-3 py-2 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="text-[10.5px] font-semibold uppercase tracking-wide text-fg-subtle">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap text-[13px] text-fg">{text}</dd>
    </div>
  );
}

function DynamicField({
  field,
  value,
  onChange,
  disabled,
  error,
}: {
  field: FormField;
  value: unknown;
  onChange: (v: unknown) => void;
  disabled?: boolean;
  /** Set when validation flagged this field. */
  error?: string;
}) {
  const text = String(value ?? '');
  const limit = fieldLimit(field);
  const tooShort = Boolean(field.minLength && text.trim().length > 0 && text.trim().length < field.minLength);
  const hintParts = [
    field.helpText,
    field.minLength ? `Minimum ${field.minLength} characters` : null,
  ].filter(Boolean);

  const common = {
    label: field.label,
    required: field.required,
    disabled,
    hint: hintParts.join(' · ') || undefined,
    error: error ?? (tooShort ? `Needs at least ${field.minLength} characters` : undefined),
  };

  if (field.type === 'textarea') {
    return (
      <div className="md:col-span-2">
        <TextArea
          {...common}
          value={text}
          maxLength={limit}
          showCount
          onChange={(e) => onChange(clampText(e.target.value, limit))}
          placeholder={`Enter ${field.label.toLowerCase()}`}
        />
      </div>
    );
  }
  if (field.type === 'number') {
    return (
      <TextInput
        {...common}
        type="number"
        mono
        min={Number.MIN_SAFE_INTEGER}
        max={Number.MAX_SAFE_INTEGER}
        step="any"
        value={value === undefined || value === null ? '' : String(value)}
        onWheel={(e) => e.currentTarget.blur()}
        onChange={(e) => {
          if (e.target.value === '') {
            onChange('');
            return;
          }
          const next = Number(e.target.value);
          if (!Number.isFinite(next)) return;
          onChange(Math.min(Number.MAX_SAFE_INTEGER, Math.max(Number.MIN_SAFE_INTEGER, next)));
        }}
        placeholder="0"
      />
    );
  }
  if (field.type === 'multiselect') {
    const selected = Array.isArray(value) ? value.map(String) : [];
    return (
      <div className="min-w-0">
        <FieldLabel required={field.required}>{field.label}</FieldLabel>
        <div
          className={`max-h-48 space-y-2 overflow-auto rounded-xl border bg-surface px-3 py-3 ${
            common.error ? 'border-danger/60' : 'border-line-strong'
          }`}
        >
          {(field.options || []).length === 0 && (
            <p className="text-[12.5px] text-fg-subtle">No options configured.</p>
          )}
          {(field.options || []).map((option) => {
            const optionVal = optionValue(option);
            const checked = selected.includes(optionVal);
            return (
              <label key={optionVal} className="flex items-start gap-2 text-[13px] text-fg">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={checked}
                  disabled={disabled || (!checked && selected.length >= 20)}
                  onChange={() => {
                    const next = checked
                      ? selected.filter((item) => item !== optionVal)
                      : [...selected, optionVal].slice(0, 20);
                    onChange(next);
                  }}
                />
                <span>{optionText(option)}</span>
              </label>
            );
          })}
        </div>
        <p className={`min-h-[20px] pt-1.5 text-[11.5px] leading-data ${common.error ? 'text-danger' : 'text-fg-subtle'}`}>
          {common.error || common.hint || `${selected.length}/20 selected`}
        </p>
      </div>
    );
  }
  if (field.type === 'boolean') {
    return (
      <TextSelect
        {...common}
        value={value === true ? 'true' : value === false ? 'false' : ''}
        onChange={(e) =>
          onChange(e.target.value === '' ? '' : e.target.value === 'true')
        }
      >
        <option value="">Select…</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </TextSelect>
    );
  }
  if (field.type === 'select') {
    return (
      <TextSelect
        {...common}
        value={text}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Select…</option>
        {(field.options || []).map((o) => {
          const value = typeof o === 'string' ? o : o.value;
          const label = typeof o === 'string' ? o : o.label;
          return (
            <option key={value} value={value}>
              {label}
            </option>
          );
        })}
      </TextSelect>
    );
  }
  return (
    <TextInput
      {...common}
      type={field.type === 'date' ? 'date' : 'text'}
      value={text}
      max={field.type === 'date' ? '9999-12-31' : undefined}
      maxLength={field.type === 'date' ? undefined : limit}
      showCount={field.type !== 'date'}
      onChange={(e) => onChange(field.type === 'date' ? e.target.value : clampText(e.target.value, limit))}
      placeholder={field.type === 'date' ? undefined : `Enter ${field.label.toLowerCase()}`}
    />
  );
}
