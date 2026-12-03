import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../context/AuthContext';
import { useInitiativeDraft } from '../context/InitiativeDraftContext';
import { toSafeObjectId, toSafeUuid } from '../utils/apiPath';
import {
    buildInitialFormState,
    hasInitiativeFieldErrors,
    INITIATIVE_VALIDATION_MESSAGES,
    isInitiativeDraftEmpty,
    validateInitiativeRequiredFields,
    type InitiativeFieldErrors,
    type InitiativeFormState
} from '../types/initiativeForm';
import './InitiativeIntake.css';

interface SubmitterUser {
    firstName?: string;
    lastName?: string;
    username?: string;
    email?: string;
    phone?: string;
    phoneNumber?: string;
    mobile?: string;
    mobileNumber?: string;
}

const normalizeText = (value?: string | null): string => (typeof value === 'string' ? value.trim() : '');

const resolveSubmitterPrefill = (user: SubmitterUser | null | undefined) => {
    const fullName = [normalizeText(user?.firstName), normalizeText(user?.lastName)].filter(Boolean).join(' ').trim();
    const name = fullName || normalizeText(user?.username);
    const email = normalizeText(user?.email);
    const phone =
        normalizeText(user?.phone) ||
        normalizeText(user?.phoneNumber) ||
        normalizeText(user?.mobile) ||
        normalizeText(user?.mobileNumber);

    return { name, email, phone };
};

interface InitiativeIntakeProps {
    activeDepartment: any;
    onCancel: () => void;
    mode?: 'create' | 'edit';
    projectId?: string;
    initialFormData?: Partial<InitiativeFormState> | null;
    initialInitiativeName?: string;
    initialDepartmentId?: string | null;
}

const InitiativeIntake: React.FC<InitiativeIntakeProps> = ({
    activeDepartment,
    onCancel,
    mode = 'create',
    projectId,
    initialFormData,
    initialInitiativeName,
    initialDepartmentId
}) => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { getDraft, saveDraft, clearDraft, hasDraft, draftKey } = useInitiativeDraft();
    const isEditMode = mode === 'edit' && Boolean(projectId);
    const [step, setStep] = useState(1);
    const [analyzing, setAnalyzing] = useState(false);
    const [error, setError] = useState('');
    const [validationError, setValidationError] = useState('');
    const [fieldErrors, setFieldErrors] = useState<InitiativeFieldErrors>({});
    const [draftRestored, setDraftRestored] = useState(false);
    const [analysisJobId, setAnalysisJobId] = useState('');
    const [analysisProgress, setAnalysisProgress] = useState<any>(null);
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const skipDraftSaveRef = useRef(false);
    const hydratedDraftKeyRef = useRef<string | null>(null);
    const submitterPrefill = resolveSubmitterPrefill(user as SubmitterUser | null);
    const initialFormSeed = useMemo(
        () => buildInitialFormState(initialFormData, initialInitiativeName, submitterPrefill),
        [initialFormData, initialInitiativeName, submitterPrefill.email, submitterPrefill.name, submitterPrefill.phone]
    );

    // Form State
    const [form, setForm] = useState<InitiativeFormState>(initialFormSeed);

    const totalSteps = 8;
    const steps = [
        { id: 1, label: 'Basics', icon: '📝' },
        { id: 2, label: 'Problem', icon: '🔥' },
        { id: 3, label: 'Solution', icon: '💡' },
        { id: 4, label: 'Impact', icon: '🎯' },
        { id: 5, label: 'Data', icon: '📊' },
        { id: 6, label: 'Resources', icon: '⏳' },
        { id: 7, label: 'Context', icon: '🧩' },
        { id: 8, label: 'Review', icon: '✅' },
    ];

    const nextStep = () => {
        if (step === 1) {
            const errors = validateInitiativeRequiredFields(form);
            if (hasInitiativeFieldErrors(errors)) {
                setFieldErrors(errors);
                setValidationError(INITIATIVE_VALIDATION_MESSAGES.continueStep);
                return;
            }
        }
        setFieldErrors({});
        setValidationError('');
        setStep(prev => Math.min(prev + 1, totalSteps));
    };
    const prevStep = () => setStep(prev => Math.max(prev - 1, 1));

    const clearFieldError = (field: keyof InitiativeFormState) => {
        setFieldErrors((prev) => {
            if (!prev[field]) return prev;
            const next = { ...prev };
            delete next[field];
            return next;
        });
    };

    const inputErrorStyle = (field: keyof InitiativeFormState): React.CSSProperties | undefined =>
        fieldErrors[field] ? { borderColor: '#f44336', boxShadow: '0 0 0 1px rgba(244, 67, 54, 0.35)' } : undefined;

    const renderFieldError = (field: keyof InitiativeFormState) => (
        fieldErrors[field] ? (
            <small style={{ color: '#f44336', fontSize: '0.8rem', marginTop: '0.25rem', display: 'block' }}>
                {fieldErrors[field]}
            </small>
        ) : null
    );

    useEffect(() => {
        if (analyzing) return;

        const errors = validateInitiativeRequiredFields(form);
        if (hasInitiativeFieldErrors(errors)) return;

        setFieldErrors((prev) => (Object.keys(prev).length > 0 ? {} : prev));
        setValidationError((prev) => (prev ? '' : prev));
    }, [form, analyzing]);

    const departmentIdForDraft = activeDepartment?._id || initialDepartmentId || null;

    const persistDraft = () => {
        if (isEditMode || analyzing || skipDraftSaveRef.current) return;
        if (isInitiativeDraftEmpty(form, submitterPrefill)) {
            clearDraft();
            return;
        }
        saveDraft({ form, step, departmentId: departmentIdForDraft });
    };

    const handleClearDraft = () => {
        if (!window.confirm('Clear your saved draft? This cannot be undone.')) return;
        skipDraftSaveRef.current = true;
        clearDraft();
        hydratedDraftKeyRef.current = draftKey;
        setForm(buildInitialFormState(null, undefined, submitterPrefill));
        setStep(1);
        setDraftRestored(false);
        setError('');
        setValidationError('');
        setFieldErrors({});
        window.setTimeout(() => {
            skipDraftSaveRef.current = false;
        }, 0);
    };

    const stopPolling = () => {
        if (pollRef.current) {
            clearInterval(pollRef.current);
            pollRef.current = null;
        }
    };

    useEffect(() => {
        return () => stopPolling();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        stopPolling();
        setAnalyzing(false);
        setError('');
        setValidationError('');
        setAnalysisJobId('');
        setAnalysisProgress(null);

        if (isEditMode) {
            hydratedDraftKeyRef.current = null;
            setStep(1);
            setForm(initialFormSeed);
            setDraftRestored(false);
            return;
        }

        if (!draftKey) {
            setStep(1);
            setForm(initialFormSeed);
            setDraftRestored(false);
            return;
        }

        if (hydratedDraftKeyRef.current === draftKey) {
            return;
        }

        hydratedDraftKeyRef.current = draftKey;
        const draft = getDraft();
        if (draft) {
            setForm({
                ...draft.form,
                improvements: Array.isArray(draft.form.improvements) ? [...draft.form.improvements] : []
            });
            setStep(Math.min(Math.max(draft.step, 1), totalSteps));
            setDraftRestored(true);
            return;
        }

        setStep(1);
        setForm(initialFormSeed);
        setDraftRestored(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isEditMode, projectId, draftKey, initialFormSeed]);

    useEffect(() => {
        if (!isEditMode) return;
        setForm(initialFormSeed);
    }, [initialFormSeed, isEditMode]);

    useEffect(() => {
        if (isEditMode || analyzing || skipDraftSaveRef.current) return;

        const timer = window.setTimeout(() => {
            persistDraft();
        }, 400);

        return () => window.clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [form, step, isEditMode, analyzing, departmentIdForDraft]);

    useEffect(() => {
        return () => {
            if (isEditMode || analyzing || skipDraftSaveRef.current) return;
            if (isInitiativeDraftEmpty(form, submitterPrefill)) {
                clearDraft();
                return;
            }
            saveDraft({ form, step, departmentId: departmentIdForDraft });
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [form, step, isEditMode, analyzing, departmentIdForDraft]);

    useEffect(() => {
        if (!submitterPrefill.name && !submitterPrefill.email && !submitterPrefill.phone) {
            return;
        }

        setForm((prev) => {
            const next = {
                ...prev,
                submitterName: prev.submitterName || submitterPrefill.name,
                submitterEmail: prev.submitterEmail || submitterPrefill.email,
                submitterPhone: prev.submitterPhone || submitterPrefill.phone
            };

            if (
                next.submitterName === prev.submitterName &&
                next.submitterEmail === prev.submitterEmail &&
                next.submitterPhone === prev.submitterPhone
            ) {
                return prev;
            }

            return next;
        });
    }, [submitterPrefill.email, submitterPrefill.name, submitterPrefill.phone]);

    const startPolling = (jobId: string) => {
        stopPolling();

        const poll = async () => {
            try {
                const safeJobId = toSafeUuid(jobId);
                if (!safeJobId) {
                    stopPolling();
                    setAnalyzing(false);
                    setError('Invalid analysis job.');
                    return;
                }
                const statusRes = await api.get('/projects/analyze-jobs/' + safeJobId);
                const status = statusRes.data || {};
                setAnalysisProgress(status);

                if (status.status === 'completed' && status.projectId) {
                    stopPolling();
                    skipDraftSaveRef.current = true;
                    clearDraft();
                    navigate(`/projects/${status.projectId}`);
                    return;
                }

                if (status.status === 'failed') {
                    stopPolling();
                    setAnalyzing(false);
                    setError(status.error || 'Analysis failed. Please try again.');
                }
            } catch (err: any) {
                stopPolling();
                setAnalyzing(false);
                setError(err.response?.data?.error || 'Failed to read analysis progress.');
            }
        };

        poll();
        pollRef.current = setInterval(poll, 1200);
    };

    const handleSubmit = async () => {
        const validationErrors = validateInitiativeRequiredFields(form);
        if (hasInitiativeFieldErrors(validationErrors)) {
            setFieldErrors(validationErrors);
            setValidationError(INITIATIVE_VALIDATION_MESSAGES.submit);
            if (validationErrors.initiativeName && step !== 1) {
                setStep(1);
            }
            return;
        }

        const trimmedInitiativeName = form.initiativeName.trim();
        setAnalyzing(true);
        setError('');
        setValidationError('');
        setFieldErrors({});
        setAnalysisJobId('');
        setAnalysisProgress(null);
        let payload: any = null;
        try {
            // Build description from form fields for AI analysis
            const description = `
## Initiative Overview
**Submitter:** ${form.submitterName} (${form.submitterTitle})
**Email:** ${form.submitterEmail}
**Phone:** ${form.submitterPhone || '(not provided)'}
**Group Head:** ${form.groupHeadName || '(not provided)'}
**Group Head approval confirmed:** ${form.confirmGroupHeadApproval ? 'Yes' : 'No'}
**HEART Sector Classification:** ${(form.heartSectorClassification || '').replace(/_/g, ' ') || '(not provided)'}

## Problem Statement
${form.problemDescription}

**Who is affected:** ${form.whoAffected}
**Current handling:** ${form.currentHandling}

## Proposed AI Solution
**Direction:** ${form.aiDirection?.replace(/_/g, ' ')}
${form.aiIdea}

## Success Metrics
**Expected improvements:** ${form.improvements.join(', ')}
${form.timeSaved ? `- Time saved: ${form.timeSaved}` : ''}
${form.moneySaved ? `- Money saved: ${form.moneySaved}` : ''}
${form.customerBenefit ? `- Customer benefit: ${form.customerBenefit}` : ''}
${form.errorReduction ? `- Error reduction: ${form.errorReduction}` : ''}
${form.betterDecisions ? `- Better decisions: ${form.betterDecisions}` : ''}

**Success measure:** ${form.successMeasure}

## Data Requirements
${form.dataNeeded}
**Storage:** ${form.dataStorage}
**Involves personal info:** ${form.involvesPersonalInfo}

## Resources & Timeline
**Urgency:** ${form.urgency?.replace(/_/g, ' ')}
**Budget available:** ${form.budgetAvailable}${form.budgetAmount ? ` (${form.budgetAmount})` : ''}
**Team commitment:** ${form.teamTimeCommitment}${form.teamHoursPerWeek ? ` (${form.teamHoursPerWeek} hrs/week)` : ''}

## Additional Context
${form.previousAttempts ? `**Previous attempts:** ${form.previousAttempts}` : ''}
${form.regulations ? `**Regulations:** ${form.regulations}` : ''}
${form.additionalContext ? `**Notes:** ${form.additionalContext}` : ''}
            `.trim();

            const targetDepartmentId = activeDepartment?._id || initialDepartmentId || undefined;
            payload = {
                name: trimmedInitiativeName,
                description,
                department: targetDepartmentId,
                formData: { ...form, initiativeName: trimmedInitiativeName }
            };

            // Use fixed path prefixes only — never assign a fully dynamic request URL.
            let res;
            if (isEditMode && projectId) {
                const safeProjectId = toSafeObjectId(projectId);
                if (!safeProjectId) {
                    throw new Error('Invalid project.');
                }
                res = await api.post('/projects/' + safeProjectId + '/resubmit-async', payload);
            } else {
                res = await api.post('/projects/analyze-async', payload);
            }
            const jobId = res.data?.jobId;
            if (!jobId) {
                throw new Error('No analysis job ID returned.');
            }

            setAnalysisJobId(jobId);
            setAnalysisProgress({
                status: 'running',
                phase: 'queued',
                message: isEditMode ? 'Resubmission queued...' : 'Analysis queued...',
                progressPercent: 0
            });
            startPolling(jobId);
        } catch (err: any) {
            // Backward-compatible fallback if async endpoint is not yet deployed.
            if (err.response?.status === 404) {
                try {
                    const fallbackPayload = payload || {
                        name: trimmedInitiativeName,
                        description: '',
                        department: activeDepartment?._id || initialDepartmentId || undefined,
                        formData: { ...form, initiativeName: trimmedInitiativeName }
                    };
                    let fallbackRes;
                    if (isEditMode && projectId) {
                        const safeProjectId = toSafeObjectId(projectId);
                        if (!safeProjectId) {
                            throw new Error('Invalid project.');
                        }
                        fallbackRes = await api.post('/projects/' + safeProjectId + '/resubmit', fallbackPayload);
                    } else {
                        fallbackRes = await api.post('/projects/analyze', fallbackPayload);
                    }
                    skipDraftSaveRef.current = true;
                    clearDraft();
                    navigate(`/projects/${fallbackRes.data.projectId || fallbackRes.data._id}`);
                    return;
                } catch (fallbackErr: any) {
                    console.error('Fallback analyze failed:', fallbackErr);
                    const fallbackMsg = fallbackErr.response?.data?.error || 'Analysis failed. Please try again.';
                    setError(fallbackMsg);
                    setAnalyzing(false);
                    return;
                }
            }

            console.error('Error analyzing project:', err);
            const errorMsg = err.response?.data?.error || 'Analysis failed. Please try again.';
            setError(errorMsg);
            setAnalyzing(false);
        }
    };

    // Helper for Option Cards
    const OptionCard = ({ selected, onClick, label, icon }: { selected: boolean, onClick: () => void, label: string, icon?: string }) => (
        <div className={`option-card ${selected ? 'selected' : ''}`} onClick={onClick}>
            {icon && <div className="option-icon">{icon}</div>}
            <div className="option-label">{label}</div>
        </div>
    );

    return (
        <div className="intake-container">
            {/* Header */}
            <div className="intake-header">
                <h2 className="intake-title">{isEditMode ? 'Edit and Resubmit Initiative' : 'Start a New AI Initiative'}</h2>
                <div className="intake-subtitle">{isEditMode ? 'Update details and rerun AI evaluation' : 'Let\'s shape the future of banking together'}</div>
            </div>

            {!isEditMode && hasDraft() && !isInitiativeDraftEmpty(form, submitterPrefill) && (
                <div style={{
                    marginBottom: '1rem',
                    padding: '0.85rem 1rem',
                    background: 'rgba(255, 193, 7, 0.1)',
                    border: '1px solid rgba(255, 193, 7, 0.45)',
                    borderRadius: '10px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '1rem',
                    flexWrap: 'wrap'
                }}>
                    <div style={{ fontSize: '0.88rem', lineHeight: 1.5 }}>
                        {draftRestored ? 'Draft restored from your last session.' : 'Draft saved for this session.'}
                        {getDraft()?.updatedAt && (
                            <span style={{ color: 'var(--text-secondary)' }}>
                                {' '}Last updated {new Date(getDraft()!.updatedAt).toLocaleString()}.
                            </span>
                        )}
                        <span style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.2rem' }}>
                            Progress is kept while you stay logged in. It is cleared on logout or when you submit.
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={handleClearDraft}
                        disabled={analyzing}
                        style={{
                            border: '1px solid rgba(244,67,54,0.45)',
                            background: 'rgba(244,67,54,0.12)',
                            color: '#f44336',
                            borderRadius: '8px',
                            padding: '0.45rem 0.75rem',
                            cursor: analyzing ? 'not-allowed' : 'pointer',
                            fontWeight: 600,
                            flexShrink: 0
                        }}
                    >
                        Clear draft
                    </button>
                </div>
            )}

            {/* Steps Progress */}
            <div className="steps-container">
                <div className="steps-progress-bar">
                    <div className="steps-progress-fill" style={{ width: `${((step - 1) / (totalSteps - 1)) * 100}%` }}></div>
                </div>
                {steps.map((s) => (
                    <div
                        key={s.id}
                        className={`step-item ${step === s.id ? 'active' : ''} ${step > s.id ? 'completed' : ''}`}
                        onClick={() => !analyzing && setStep(s.id)}
                        style={{ cursor: analyzing ? 'not-allowed' : 'pointer', opacity: analyzing ? 0.8 : 1 }}
                    >
                        <div className="step-circle">
                            {step > s.id ? '✓' : s.id}
                        </div>
                        <div className="step-label hide-mobile">{s.label}</div>
                    </div>
                ))}
            </div>

            {/* Main Card */}
            <div className="intake-card">
                <div className="step-content">

                    {/* Step 1: Basics */}
                    {step === 1 && (
                        <div>
                            <div className="step-title">
                                <div className="step-icon">📝</div>
                                <div>Basic Information</div>
                            </div>

                            {/* Required for AI rules — shown first so users see Group Head + HEART before anything else */}
                            <div style={{
                                marginBottom: '1.5rem',
                                padding: '1.25rem',
                                background: 'rgba(214, 54, 55, 0.08)',
                                border: '1px solid rgba(214, 54, 55, 0.3)',
                                borderRadius: '12px'
                            }}>
                                <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                                    Required for AI evaluation
                                </div>
                                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem', lineHeight: 1.4 }}>
                                    AI rules will reject initiatives missing these. Complete all three.
                                </p>

                                <div className="form-group">
                                    <label className="form-label">Group Head Name <span style={{ color: '#d63637' }}>*</span></label>
                                    <input
                                        className="form-input"
                                        type="text"
                                        value={form.groupHeadName}
                                        onChange={(e) => {
                                            setForm({ ...form, groupHeadName: e.target.value });
                                            clearFieldError('groupHeadName');
                                        }}
                                        placeholder="e.g. Michael Adeyemi"
                                        style={inputErrorStyle('groupHeadName')}
                                        aria-invalid={Boolean(fieldErrors.groupHeadName)}
                                    />
                                    {renderFieldError('groupHeadName')}
                                </div>

                                <div className="form-group" style={{ marginTop: '1rem' }}>
                                    <label className="form-label">Group Head approval <span style={{ color: '#d63637' }}>*</span></label>
                                    <div style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.75rem',
                                        padding: '0.75rem 1rem',
                                        background: 'rgba(255,255,255,0.04)',
                                        borderRadius: '8px',
                                        border: `1px solid ${fieldErrors.confirmGroupHeadApproval ? '#f44336' : 'var(--glass-border)'}`,
                                        cursor: 'pointer'
                                    }} onClick={() => {
                                        setForm({ ...form, confirmGroupHeadApproval: !form.confirmGroupHeadApproval });
                                        clearFieldError('confirmGroupHeadApproval');
                                    }}>
                                        <input
                                            type="checkbox"
                                            checked={form.confirmGroupHeadApproval}
                                            onChange={e => {
                                                setForm({ ...form, confirmGroupHeadApproval: e.target.checked });
                                                clearFieldError('confirmGroupHeadApproval');
                                            }}
                                            style={{ width: '1.25rem', height: '1.25rem', accentColor: 'var(--sterling-red)', cursor: 'pointer' }}
                                        />
                                        <span>I confirm the Group Head has approved this initiative</span>
                                    </div>
                                    {renderFieldError('confirmGroupHeadApproval')}
                                </div>

                                <div className="form-group" style={{ marginTop: '1rem' }}>
                                    <label className="form-label">HEART Sector Classification <span style={{ color: '#d63637' }}>*</span></label>
                                    <select
                                        className="form-select"
                                        value={form.heartSectorClassification}
                                        onChange={(e: any) => {
                                            setForm({ ...form, heartSectorClassification: e.target.value });
                                            clearFieldError('heartSectorClassification');
                                        }}
                                        style={{ width: '100%', maxWidth: 400, ...inputErrorStyle('heartSectorClassification') }}
                                        aria-invalid={Boolean(fieldErrors.heartSectorClassification)}
                                    >
                                        <option value="">— Select classification —</option>
                                        <option value="direct_heart_impact">Direct HEART Impact</option>
                                        <option value="indirect_heart_impact">Indirect HEART Impact</option>
                                        <option value="heart_adjacent">HEART-Adjacent</option>
                                        <option value="non_heart">Non-HEART</option>
                                    </select>
                                    <small style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.25rem', display: 'block' }}>
                                        HEART: Health, Education, Agriculture, Renewable Energy, Transportation
                                    </small>
                                    {renderFieldError('heartSectorClassification')}
                                </div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Initiative Name <span style={{ color: '#d63637' }}>*</span></label>
                                <input
                                    className="form-input"
                                    type="text"
                                    value={form.initiativeName}
                                    onChange={(e) => {
                                        setForm({ ...form, initiativeName: e.target.value });
                                        clearFieldError('initiativeName');
                                    }}
                                    placeholder="Project Name"
                                    autoFocus
                                    style={inputErrorStyle('initiativeName')}
                                    aria-invalid={Boolean(fieldErrors.initiativeName)}
                                />
                                {renderFieldError('initiativeName')}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
                                <div className="form-group">
                                    <label className="form-label">Your Name</label>
                                    <input className="form-input" type="text" value={form.submitterName} onChange={(e) => setForm({ ...form, submitterName: e.target.value })} placeholder="Full Name" />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Your Title</label>
                                    <input className="form-input" type="text" value={form.submitterTitle} onChange={(e) => setForm({ ...form, submitterTitle: e.target.value })} placeholder="Job Title" />
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
                                <div className="form-group">
                                    <label className="form-label">Your Email</label>
                                    <input className="form-input" type="email" value={form.submitterEmail} onChange={(e) => setForm({ ...form, submitterEmail: e.target.value })} placeholder="name@company.com" />
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Your Phone</label>
                                    <input className="form-input" type="tel" value={form.submitterPhone} onChange={(e) => setForm({ ...form, submitterPhone: e.target.value })} placeholder="+44 7000 000000" />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Step 2: Problem */}
                    {step === 2 && (
                        <div>
                            <div className="step-title">
                                <div className="step-icon">🔥</div>
                                <div>The Problem</div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">What's the challenge?</label>
                                <textarea className="form-textarea" rows={6} value={form.problemDescription} onChange={(e) => setForm({ ...form, problemDescription: e.target.value })} placeholder="Describe the pain point..." autoFocus />
                            </div>

                            <div className="form-group">
                                <label className="form-label">Who is affected?</label>
                                <div className="option-grid">
                                    {[
                                        { value: 'customers', label: 'Customers', icon: '👥' },
                                        { value: 'staff', label: 'Staff', icon: '👔' },
                                        { value: 'operations', label: 'Operations', icon: '⚙️' },
                                        { value: 'all', label: 'Everyone', icon: '🌐' }
                                    ].map(opt => (
                                        <OptionCard
                                            key={opt.value}
                                            selected={form.whoAffected === opt.value}
                                            onClick={() => setForm({ ...form, whoAffected: opt.value as any })}
                                            label={opt.label}
                                            icon={opt.icon}
                                        />
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Step 3: Solution */}
                    {step === 3 && (
                        <div>
                            <div className="step-title">
                                <div className="step-icon">💡</div>
                                <div>The AI Solution</div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">AI Direction</label>
                                <div className="option-grid">
                                    {[
                                        { value: 'automate', label: 'Automation', icon: '🔄' },
                                        { value: 'decisions', label: 'Better Decisions', icon: '📊' },
                                        { value: 'customer_experience', label: 'Customer XP', icon: '💬' },
                                        { value: 'detect_patterns', label: 'Risk/Patterns', icon: '🔍' },
                                        { value: 'not_sure', label: 'Not Sure', icon: '🤔' }
                                    ].map(opt => (
                                        <OptionCard
                                            key={opt.value}
                                            selected={form.aiDirection === opt.value}
                                            onClick={() => setForm({ ...form, aiDirection: opt.value as any })}
                                            label={opt.label}
                                            icon={opt.icon}
                                        />
                                    ))}
                                </div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Your Vision</label>
                                <textarea className="form-textarea" rows={6} value={form.aiIdea} onChange={(e) => setForm({ ...form, aiIdea: e.target.value })} placeholder="How do you see AI solving this?" autoFocus />
                            </div>
                        </div>
                    )}

                    {/* Step 4: Impact */}
                    {step === 4 && (
                        <div>
                            <div className="step-title">
                                <div className="step-icon">🎯</div>
                                <div>Expected Impact</div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Key Improvements</label>
                                <div className="option-grid">
                                    {[
                                        { value: 'time', label: 'Save Time', icon: '⏱️' },
                                        { value: 'money', label: 'Save Money', icon: '💰' },
                                        { value: 'customer', label: 'Serve Customers', icon: '😊' },
                                        { value: 'errors', label: 'Reduce Errors', icon: '✅' },
                                        { value: 'decisions', label: 'Better Decisions', icon: '🧠' }
                                    ].map(opt => (
                                        <OptionCard
                                            key={opt.value}
                                            selected={form.improvements.includes(opt.value)}
                                            onClick={() => {
                                                const newImp = form.improvements.includes(opt.value)
                                                    ? form.improvements.filter(i => i !== opt.value)
                                                    : [...form.improvements, opt.value];
                                                setForm({ ...form, improvements: newImp });
                                            }}
                                            label={opt.label}
                                            icon={opt.icon}
                                        />
                                    ))}
                                </div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Success Measure</label>
                                <textarea className="form-textarea" rows={3} value={form.successMeasure} onChange={(e) => setForm({ ...form, successMeasure: e.target.value })} placeholder="How will we measure success?" />
                            </div>
                        </div>
                    )}

                    {/* Step 5: Data */}
                    {step === 5 && (
                        <div>
                            <div className="step-title">
                                <div className="step-icon">📊</div>
                                <div>Data Requirements</div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">What data is needed?</label>
                                <textarea className="form-textarea" rows={4} value={form.dataNeeded} maxLength={4000} onChange={(e) => setForm({ ...form, dataNeeded: e.target.value })} placeholder="List data sources..." autoFocus />
                            </div>

                            <div className="form-group">
                                <label className="form-label">Where is it stored?</label>
                                <div className="option-grid">
                                    {[
                                        { value: 'excel', label: 'Excel Files', icon: '📑' },
                                        { value: 'banking_system', label: 'Core Banking', icon: '🏦' },
                                        { value: 'customer_files', label: 'Customer Files', icon: '📁' },
                                        { value: 'external', label: 'External', icon: '🌐' }
                                    ].map(opt => (
                                        <OptionCard
                                            key={opt.value}
                                            selected={form.dataStorage === opt.value}
                                            onClick={() => setForm({ ...form, dataStorage: opt.value as any })}
                                            label={opt.label}
                                            icon={opt.icon}
                                        />
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Step 6: Resources */}
                    {step === 6 && (
                        <div>
                            <div className="step-title">
                                <div className="step-icon">⏳</div>
                                <div>Resources & Timeline</div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Urgency</label>
                                <select className="form-select" value={form.urgency} onChange={(e: any) => setForm({ ...form, urgency: e.target.value })}>
                                    <option value="">Select Urgency</option>
                                    <option value="urgent_3months">Urgent (Within 3 months)</option>
                                    <option value="important_6months">Important (Within 6 months)</option>
                                    <option value="can_wait_1year">Flexible (Within 1 year)</option>
                                </select>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Budget Available?</label>
                                <div className="option-grid">
                                    {[
                                        { value: 'yes', label: 'Yes', icon: '✅' },
                                        { value: 'no', label: 'No', icon: '❌' },
                                        { value: 'not_sure', label: 'Not Sure', icon: '❓' }
                                    ].map(opt => (
                                        <OptionCard
                                            key={opt.value}
                                            selected={form.budgetAvailable === opt.value}
                                            onClick={() => setForm({ ...form, budgetAvailable: opt.value as any })}
                                            label={opt.label}
                                            icon={opt.icon}
                                        />
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Step 7: Context */}
                    {step === 7 && (
                        <div>
                            <div className="step-title">
                                <div className="step-icon">🧩</div>
                                <div>Additional Context</div>
                            </div>

                            <div className="form-group">
                                <label className="form-label">Previous Attempts</label>
                                <textarea className="form-textarea" rows={3} value={form.previousAttempts} onChange={(e) => setForm({ ...form, previousAttempts: e.target.value })} placeholder="Have we tried this before?" />
                            </div>

                            <div className="form-group">
                                <label className="form-label">Additional Notes</label>
                                <textarea className="form-textarea" rows={3} value={form.additionalContext} onChange={(e) => setForm({ ...form, additionalContext: e.target.value })} placeholder="Any other details..." />
                            </div>
                        </div>
                    )}

                    {/* Step 8: Review */}
                    {step === 8 && (
                        <div>
                            <div className="step-title">
                                <div className="step-icon">✅</div>
                                <div>Review & Submit</div>
                            </div>

                            <div className="review-grid">
                                <div className="review-item">
                                    <div className="review-label">Initiative Name</div>
                                    <div className="review-value">{form.initiativeName.trim() || '(required)'}</div>
                                </div>
                                <div className="review-item">
                                    <div className="review-label">Submitter</div>
                                    <div className="review-value">{form.submitterName}</div>
                                </div>
                                <div className="review-item">
                                    <div className="review-label">Email</div>
                                    <div className="review-value">{form.submitterEmail || '(not provided)'}</div>
                                </div>
                                <div className="review-item">
                                    <div className="review-label">Phone</div>
                                    <div className="review-value">{form.submitterPhone || '(not provided)'}</div>
                                </div>
                                <div className="review-item">
                                    <div className="review-label">Problem</div>
                                    <div className="review-value" style={{ fontSize: '0.9rem' }}>{form.problemDescription.substring(0, 100)}...</div>
                                </div>
                                <div className="review-item">
                                    <div className="review-label">Proposed Solution</div>
                                    <div className="review-value" style={{ fontSize: '0.9rem' }}>{form.aiIdea.substring(0, 100)}...</div>
                                </div>
                            </div>

                            {/* Required fields — editable on Review; AI rules reject if missing */}
                            <div style={{ marginTop: '1.5rem', padding: '1.25rem', background: 'rgba(214, 54, 55, 0.08)', border: '1px solid rgba(214, 54, 55, 0.3)', borderRadius: '12px' }}>
                                <div style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>Required for AI evaluation</div>
                                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>Complete these — AI rules will reject initiatives if missing.</p>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                    <div className="form-group">
                                        <label className="form-label">Group Head Name <span style={{ color: '#d63637' }}>*</span></label>
                                        <input
                                            className="form-input"
                                            type="text"
                                            value={form.groupHeadName}
                                            onChange={e => {
                                                setForm({ ...form, groupHeadName: e.target.value });
                                                clearFieldError('groupHeadName');
                                            }}
                                            placeholder="e.g. Michael Adeyemi"
                                            style={inputErrorStyle('groupHeadName')}
                                            aria-invalid={Boolean(fieldErrors.groupHeadName)}
                                        />
                                        {renderFieldError('groupHeadName')}
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Group Head approval <span style={{ color: '#d63637' }}>*</span></label>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem 1rem', background: 'rgba(255,255,255,0.04)', borderRadius: '8px', border: `1px solid ${fieldErrors.confirmGroupHeadApproval ? '#f44336' : 'var(--glass-border)'}`, cursor: 'pointer' }} onClick={() => {
                                            setForm({ ...form, confirmGroupHeadApproval: !form.confirmGroupHeadApproval });
                                            clearFieldError('confirmGroupHeadApproval');
                                        }}>
                                            <input type="checkbox" checked={form.confirmGroupHeadApproval} onChange={e => {
                                                setForm({ ...form, confirmGroupHeadApproval: e.target.checked });
                                                clearFieldError('confirmGroupHeadApproval');
                                            }} style={{ width: '1.25rem', height: '1.25rem', accentColor: 'var(--sterling-red)', cursor: 'pointer' }} />
                                            <span>I confirm the Group Head has approved this initiative</span>
                                        </div>
                                        {renderFieldError('confirmGroupHeadApproval')}
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">HEART Sector Classification <span style={{ color: '#d63637' }}>*</span></label>
                                        <select
                                            className="form-select"
                                            value={form.heartSectorClassification}
                                            onChange={e => {
                                                setForm({ ...form, heartSectorClassification: e.target.value as any });
                                                clearFieldError('heartSectorClassification');
                                            }}
                                            style={{ width: '100%', maxWidth: 400, ...inputErrorStyle('heartSectorClassification') }}
                                            aria-invalid={Boolean(fieldErrors.heartSectorClassification)}
                                        >
                                            <option value="">— Select classification —</option>
                                            <option value="direct_heart_impact">Direct HEART Impact</option>
                                            <option value="indirect_heart_impact">Indirect HEART Impact</option>
                                            <option value="heart_adjacent">HEART-Adjacent</option>
                                            <option value="non_heart">Non-HEART</option>
                                        </select>
                                        <small style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.25rem', display: 'block' }}>
                                            HEART: Health, Education, Agriculture, Renewable Energy, Transportation
                                        </small>
                                        {renderFieldError('heartSectorClassification')}
                                    </div>
                                </div>
                            </div>

                            {analyzing && (
                                <div style={{ marginTop: '1.5rem', padding: '1rem', background: 'rgba(33, 150, 243, 0.1)', border: '1px solid rgba(33, 150, 243, 0.4)', borderRadius: '8px' }}>
                                    <div style={{ fontWeight: 700, marginBottom: '0.5rem', color: '#64b5f6' }}>
                                        Agentic Rule Analysis In Progress
                                    </div>
                                    <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '0.65rem' }}>
                                        {analysisProgress?.message || 'Preparing analysis pipeline...'}
                                    </div>
                                    <div style={{ height: '8px', borderRadius: '999px', background: 'rgba(255,255,255,0.12)', overflow: 'hidden', marginBottom: '0.65rem' }}>
                                        <div style={{
                                            height: '100%',
                                            width: `${Number(analysisProgress?.progressPercent || 0)}%`,
                                            background: 'linear-gradient(90deg, #2196f3 0%, #00e676 100%)',
                                            transition: 'width 0.35s ease'
                                        }} />
                                    </div>
                                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                                        <span>Job: {analysisJobId || '...'}</span>
                                        <span>Phase: {analysisProgress?.phase || 'queued'}</span>
                                        {typeof analysisProgress?.completedRules === 'number' && typeof analysisProgress?.totalRules === 'number' && analysisProgress.totalRules > 0 && (
                                            <span>Rules: {analysisProgress.completedRules}/{analysisProgress.totalRules}</span>
                                        )}
                                    </div>
                                    {analysisProgress?.currentRule && (
                                        <div style={{ marginTop: '0.5rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                                            Current: <strong style={{ color: 'var(--text-primary)' }}>{analysisProgress.currentRule}</strong>{' '}
                                            ({analysisProgress.currentRuleStatus || '...'})
                                        </div>
                                    )}
                                </div>
                            )}

                        </div>
                    )}

                </div>

                {(validationError || error) && (
                    <div style={{ margin: '0 1.5rem 1rem', padding: '1rem', background: 'rgba(244, 67, 54, 0.1)', border: '1px solid #f44336', borderRadius: '8px', color: '#f44336' }}>
                        {validationError || error}
                    </div>
                )}

                {/* Footer Navigation */}
                <div className="nav-buttons">
                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <button className="btn-back" onClick={step === 1 ? onCancel : prevStep} disabled={analyzing}>
                            {step === 1 ? 'Cancel' : 'Back'}
                        </button>
                        {!isEditMode && hasDraft() && !isInitiativeDraftEmpty(form, submitterPrefill) && (
                            <button
                                type="button"
                                onClick={handleClearDraft}
                                disabled={analyzing}
                                style={{
                                    border: '1px solid rgba(244,67,54,0.45)',
                                    background: 'transparent',
                                    color: '#f44336',
                                    borderRadius: '8px',
                                    padding: '0.55rem 0.85rem',
                                    cursor: analyzing ? 'not-allowed' : 'pointer',
                                    fontWeight: 600
                                }}
                            >
                                Clear draft
                            </button>
                        )}
                    </div>

                    {step < totalSteps ? (
                        <button className="btn-next" onClick={nextStep} disabled={analyzing}>
                            Next Step →
                        </button>
                    ) : (
                        <button className="btn-next" onClick={handleSubmit} disabled={analyzing} style={{ backgroundColor: '#00E676' }}>
                            {analyzing ? 'Analyzing...' : (isEditMode ? 'Resubmit Initiative ✨' : 'Submit Initiative ✨')}
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
};

export default InitiativeIntake;

