import { useMemo, useState } from 'react';
import { useDemo } from '../DemoStore';
import { GATE1_QUESTIONS } from '../rubrics';
import { financialScoreFromNgn, formatNgn } from '../scoring';
import { FinancialRubricTable, Note } from '../components';
import type { DemoCase, YesNo } from '../types';

const STEPS = [
    'Request basics',
    'Problem & justification',
    'Financial impact',
    'Gate 1 classification',
    'Evidence',
    'Review & submit'
];

type Draft = Pick<
    DemoCase,
    | 'title'
    | 'groupDivision'
    | 'projectType'
    | 'platform'
    | 'digitalProduct'
    | 'problemStatement'
    | 'whoAffected'
    | 'currentHandling'
    | 'expectedOutcome'
    | 'successMeasure'
    | 'swrReference'
    | 'estimatedAnnualValueNgn'
    | 'financialBasis'
    | 'gate1'
>;

const EMPTY: Draft = {
    title: '',
    groupDivision: '',
    projectType: '',
    platform: '',
    digitalProduct: 'None',
    problemStatement: '',
    whoAffected: '',
    currentHandling: '',
    expectedOutcome: '',
    successMeasure: '',
    swrReference: '',
    estimatedAnnualValueNgn: 0,
    financialBasis: '',
    gate1: { r1a: 'No', r1b: 'No', r2: 'No' }
};

const DRAFT_KEY = 'mosaic-v2-preview-draft';

const loadDraft = (): Draft => {
    try {
        const raw = sessionStorage.getItem(DRAFT_KEY);
        if (raw) return { ...EMPTY, ...JSON.parse(raw) };
    } catch {
        /* fall through */
    }
    return EMPTY;
};

export const IntakeWizard = ({ onSubmitted }: { onSubmitted: (caseId: string) => void }) => {
    const { state, submitCase } = useDemo();
    const [step, setStep] = useState(0);
    const [draft, setDraft] = useState<Draft>(loadDraft);
    const [evidence, setEvidence] = useState<Record<string, boolean>>({});
    const [savedAt, setSavedAt] = useState<string | null>(null);
    const [showErrors, setShowErrors] = useState(false);

    const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((prev) => ({ ...prev, [key]: value }));

    /**
     * Soft intake routing tag. Platform / Digital Product selection tags the case
     * for filtering — it does not block submission in Mosaic.
     */
    const intakeRouteNote = useMemo(() => {
        if (draft.platform === 'SEABaaS') {
            return 'Tagged SEABaaS route (metadata only). You can still submit through Mosaic.';
        }
        if (draft.digitalProduct && draft.digitalProduct !== 'None') {
            return `Tagged Digital product route (${draft.digitalProduct}). You can still submit through Mosaic.`;
        }
        return null;
    }, [draft.platform, draft.digitalProduct]);

    const claimedGates = GATE1_QUESTIONS.filter((q) => draft.gate1[q.key] === 'Yes');

    /** Mirrors REQUIRE_EVIDENCE: each Yes claim demands its own document before submit. */
    const missing = useMemo(() => {
        const errors: string[] = [];
        if (!draft.title.trim()) errors.push('Request title');
        if (!draft.groupDivision) errors.push('Group / Division');
        if (!draft.projectType) errors.push('Project type');
        if (!draft.platform) errors.push('Platform');
        if (draft.problemStatement.trim().length < 40) errors.push('Problem statement (at least 40 characters)');
        if (!draft.whoAffected.trim()) errors.push('Who is affected');
        if (!draft.expectedOutcome.trim()) errors.push('Expected outcome');
        if (!draft.successMeasure.trim()) errors.push('Success measure');
        if (!draft.swrReference.trim()) errors.push('Approved SWR reference');
        if (!draft.financialBasis.trim()) errors.push('Basis for the financial estimate');
        claimedGates.forEach((q) => {
            if (!evidence[q.key]) errors.push(`Evidence for ${q.label}: ${q.evidenceCategory}`);
        });
        return errors;
    }, [draft, claimedGates, evidence]);

    const financialScore = financialScoreFromNgn(draft.estimatedAnnualValueNgn);

    const saveDraft = () => {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
        setSavedAt(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    };

    const submit = () => {
        if (missing.length) {
            setShowErrors(true);
            setStep(5);
            return;
        }
        const attachments = claimedGates.map((q) => ({
            id: `${q.key}-evidence`,
            name: `${q.key}-evidence.pdf`,
            category: q.evidenceCategory,
            version: 1,
            uploadedBy: 'Amaka Obi',
            uploadedAt: new Date().toISOString()
        }));
        const caseId = submitCase({ ...draft, attachments });
        sessionStorage.removeItem(DRAFT_KEY);
        setDraft(EMPTY);
        setEvidence({});
        setStep(0);
        onSubmitted(caseId);
    };

    return (
        <div>
            <div className="v2-steps">
                {STEPS.map((label, index) => (
                    <button
                        key={label}
                        type="button"
                        className={`v2-step${index === step ? ' is-active' : index < step ? ' is-done' : ''}`}
                        onClick={() => setStep(index)}
                    >
                        <span className="v2-step__index">Step {index + 1}</span>
                        {label}
                    </button>
                ))}
            </div>

            <div className="v2-card">
                {step === 0 && (
                    <>
                        <div className="v2-card__head">
                            <h3 className="v2-card__title">Request basics</h3>
                        </div>
                        <div className="v2-field">
                            <label htmlFor="title">Request title</label>
                            <input id="title" value={draft.title} onChange={(e) => set('title', e.target.value)} placeholder="Short name for this demand" />
                        </div>
                        <div className="v2-grid v2-grid--2">
                            <div className="v2-field">
                                <label htmlFor="group">Group / Division</label>
                                <select id="group" value={draft.groupDivision} onChange={(e) => set('groupDivision', e.target.value)}>
                                    <option value="">Select...</option>
                                    {state.referenceData.groupDivisions.map((g) => (
                                        <option key={g} value={g}>{g}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="v2-field">
                                <label htmlFor="ptype">Project type</label>
                                <select id="ptype" value={draft.projectType} onChange={(e) => set('projectType', e.target.value)}>
                                    <option value="">Select...</option>
                                    {state.referenceData.projectTypes.map((t) => (
                                        <option key={t} value={t}>{t}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="v2-field">
                                <label htmlFor="platform">Platform</label>
                                <select id="platform" value={draft.platform} onChange={(e) => set('platform', e.target.value)}>
                                    <option value="">Select...</option>
                                    {state.referenceData.platforms.map((p) => (
                                        <option key={p} value={p}>{p}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="v2-field">
                                <label htmlFor="dproduct">Named Digital Product</label>
                                <select id="dproduct" value={draft.digitalProduct} onChange={(e) => set('digitalProduct', e.target.value)}>
                                    {state.referenceData.digitalProducts.map((p) => (
                                        <option key={p} value={p}>{p}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        {intakeRouteNote ? (
                            <Note>
                                <strong>Route tag</strong>
                                <br />
                                {intakeRouteNote}
                            </Note>
                        ) : (
                            <Note>
                                Platform and Digital Product tag the case intake route for filtering (SEABaaS,
                                Digital product, or standard). They do not block submission.
                            </Note>
                        )}
                    </>
                )}

                {step === 1 && (
                    <>
                        <div className="v2-card__head">
                            <h3 className="v2-card__title">Problem & justification</h3>
                        </div>
                        <div className="v2-field">
                            <label htmlFor="problem">What is the problem?</label>
                            <textarea id="problem" value={draft.problemStatement} onChange={(e) => set('problemStatement', e.target.value)} placeholder="Describe the problem and its business consequence." />
                            <div className="v2-hint">{draft.problemStatement.length} characters. At least 40 required.</div>
                        </div>
                        <div className="v2-field">
                            <label htmlFor="who">Who is affected?</label>
                            <input id="who" value={draft.whoAffected} onChange={(e) => set('whoAffected', e.target.value)} placeholder="Teams, departments or customer segments" />
                        </div>
                        <div className="v2-field">
                            <label htmlFor="current">How is it handled today?</label>
                            <textarea id="current" value={draft.currentHandling} onChange={(e) => set('currentHandling', e.target.value)} />
                        </div>
                        <div className="v2-grid v2-grid--2">
                            <div className="v2-field">
                                <label htmlFor="outcome">Expected outcome</label>
                                <textarea id="outcome" value={draft.expectedOutcome} onChange={(e) => set('expectedOutcome', e.target.value)} />
                            </div>
                            <div className="v2-field">
                                <label htmlFor="measure">How will success be measured?</label>
                                <textarea id="measure" value={draft.successMeasure} onChange={(e) => set('successMeasure', e.target.value)} />
                            </div>
                        </div>
                    </>
                )}

                {step === 2 && (
                    <>
                        <div className="v2-card__head">
                            <h3 className="v2-card__title">Financial impact</h3>
                        </div>
                        <div className="v2-field">
                            <label htmlFor="ngn">Estimated annual financial impact (NGN)</label>
                            <input
                                id="ngn"
                                type="number"
                                min={0}
                                step={1_000_000}
                                value={draft.estimatedAnnualValueNgn || ''}
                                onChange={(e) => set('estimatedAnnualValueNgn', Number(e.target.value) || 0)}
                                placeholder="e.g. 250000000"
                            />
                            <div className="v2-hint">
                                {formatNgn(draft.estimatedAnnualValueNgn)} maps to Financial Impact score{' '}
                                <strong>{financialScore}</strong>. The score is derived from the band, never typed in by hand.
                            </div>
                        </div>
                        <div className="v2-field">
                            <label htmlFor="basis">Basis for the estimate</label>
                            <textarea id="basis" value={draft.financialBasis} onChange={(e) => set('financialBasis', e.target.value)} placeholder="Explain how the Naira value was arrived at." />
                        </div>
                        <FinancialRubricTable selected={financialScore} />
                    </>
                )}

                {step === 3 && (
                    <>
                        <div className="v2-card__head">
                            <h3 className="v2-card__title">Gate 1 classification</h3>
                        </div>
                        <Note tone="warn">
                            Answering Yes places this request in the highest-precedence band, ahead of every scored
                            request. Each Yes must be backed by evidence and is certified by a specialist before it counts.
                        </Note>
                        <div style={{ marginTop: '1.25rem' }}>
                            {GATE1_QUESTIONS.map((q) => (
                                <div key={q.key} style={{ marginBottom: '1.5rem' }}>
                                    <strong style={{ fontSize: '0.9rem' }}>{q.label}</strong>
                                    <p className="v2-hint" style={{ marginBottom: '0.6rem' }}>{q.question}</p>
                                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                                        {(['Yes', 'No'] as YesNo[]).map((answer) => (
                                            <button
                                                key={answer}
                                                type="button"
                                                className={`v2-btn${draft.gate1[q.key] === answer ? ' v2-btn--primary' : ''}`}
                                                onClick={() => set('gate1', { ...draft.gate1, [q.key]: answer })}
                                            >
                                                {answer}
                                            </button>
                                        ))}
                                    </div>
                                    {draft.gate1[q.key] === 'Yes' && (
                                        <div style={{ marginTop: '0.75rem' }}>
                                            <Note tone="warn">
                                                Evidence required: <strong>{q.evidenceCategory}</strong>
                                                <div style={{ marginTop: '0.5rem' }}>
                                                    <button
                                                        type="button"
                                                        className={`v2-btn${evidence[q.key] ? '' : ' v2-btn--primary'}`}
                                                        onClick={() => setEvidence((prev) => ({ ...prev, [q.key]: !prev[q.key] }))}
                                                    >
                                                        {evidence[q.key] ? 'Attached ✓ (click to remove)' : 'Attach evidence'}
                                                    </button>
                                                </div>
                                            </Note>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                        {draft.gate1.r1a === 'Yes' || draft.gate1.r1b === 'Yes' ? (
                            <Note>
                                This will be classified <strong>R1</strong>. Because an R1 condition applies, no R2
                                validation task is created — the R2 answer is still recorded for reporting.
                            </Note>
                        ) : draft.gate1.r2 === 'Yes' ? (
                            <Note>
                                This will be classified <strong>R2</strong> once the strategy claim is certified.
                            </Note>
                        ) : (
                            <Note>
                                No Gate 1 claim. This is discretionary demand and its band will come from the Priority
                                Score (P1 to P4).
                            </Note>
                        )}
                    </>
                )}

                {step === 4 && (
                    <>
                        <div className="v2-card__head">
                            <h3 className="v2-card__title">Evidence</h3>
                        </div>
                        <div className="v2-field">
                            <label htmlFor="swr">Approved SWR reference</label>
                            <input id="swr" value={draft.swrReference} onChange={(e) => set('swrReference', e.target.value)} placeholder="SWR-2026-0000" />
                        </div>
                        <p className="v2-hint">Document categories available in this organisation:</p>
                        <ul style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.8 }}>
                            {state.referenceData.documentCategories.map((c) => (
                                <li key={c}>{c}</li>
                            ))}
                        </ul>
                        <Note>
                            Attachments are versioned. If evidence is replaced during rework, the earlier version is
                            retained rather than overwritten.
                        </Note>
                    </>
                )}

                {step === 5 && (
                    <>
                        <div className="v2-card__head">
                            <h3 className="v2-card__title">Review & submit</h3>
                        </div>
                        {intakeRouteNote && (
                            <Note>
                                <strong>Route tag</strong>
                                <br />
                                {intakeRouteNote}
                            </Note>
                        )}
                        {missing.length > 0 ? (
                            <Note tone={showErrors ? 'stop' : 'warn'}>
                                <strong>{missing.length} item{missing.length === 1 ? '' : 's'} still needed:</strong>
                                <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem' }}>
                                    {missing.map((m) => (
                                        <li key={m}>{m}</li>
                                    ))}
                                </ul>
                            </Note>
                        ) : (
                            <Note>Everything mandatory is complete. Submitting will generate a case ID and route the request to Solution Clearance.</Note>
                        )}

                        <div style={{ marginTop: '1.25rem' }}>
                            <dl className="v2-kv">
                                <dt>Title</dt>
                                <dd>{draft.title || '--'}</dd>
                                <dt>Group / Division</dt>
                                <dd>{draft.groupDivision || '--'}</dd>
                                <dt>Platform</dt>
                                <dd>{draft.platform || '--'}</dd>
                                <dt>Financial impact</dt>
                                <dd>
                                    {formatNgn(draft.estimatedAnnualValueNgn)} (score {financialScore})
                                </dd>
                                <dt>Gate 1</dt>
                                <dd>
                                    R1(a) {draft.gate1.r1a} · R1(b) {draft.gate1.r1b} · R2 {draft.gate1.r2}
                                </dd>
                            </dl>
                        </div>
                    </>
                )}

                <div className="v2-btn-row">
                    <button type="button" className="v2-btn" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
                        Back
                    </button>
                    {step < STEPS.length - 1 && (
                        <button
                            type="button"
                            className="v2-btn v2-btn--primary"
                            onClick={() => setStep((s) => s + 1)}
                        >
                            Continue
                        </button>
                    )}
                    {step === STEPS.length - 1 && (
                        <button type="button" className="v2-btn v2-btn--primary" onClick={submit}>
                            Submit request
                        </button>
                    )}
                    <button type="button" className="v2-btn" onClick={saveDraft}>
                        Save draft
                    </button>
                    {savedAt && (
                        <span style={{ alignSelf: 'center', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            Draft saved at {savedAt}. In the real build this is stored server-side against a case ID, so it
                            resumes on any device.
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
};
