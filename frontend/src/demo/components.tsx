import { useState, type ReactNode } from 'react';
import { BAND_DESCRIPTION, computeScores, formatNgn } from './scoring';
import { EFFORT_DIMENSIONS, FINANCIAL_BANDS, VALUE_DIMENSIONS } from './rubrics';
import { formatDateTime, slaState } from './sla';
import type { Band, CaseTask, DemoCase, AuditEntry } from './types';

export const BandBadge = ({ band, rank }: { band?: Band; rank?: number }) => {
    if (!band) return <span className="v2-badge v2-chip">Not banded</span>;
    return (
        <span className={`v2-badge v2-band v2-band--${band}`} title={BAND_DESCRIPTION[band]}>
            {band}
            {rank ? ` · rank ${rank}` : ''}
        </span>
    );
};

export const SlaBadge = ({ dueAt }: { dueAt: string }) => {
    const sla = slaState(dueAt);
    return <span className={`v2-badge v2-sla--${sla.tone}`}>{sla.label}</span>;
};

export const StatusChip = ({ label }: { label: string }) => <span className="v2-badge v2-chip">{label}</span>;

export const EmptyState = ({ children }: { children: ReactNode }) => <div className="v2-empty">{children}</div>;

export const Note = ({
    tone = 'info',
    children
}: {
    tone?: 'info' | 'warn' | 'stop' | 'ai';
    children: ReactNode;
}) => <div className={`v2-note${tone === 'info' ? '' : ` v2-note--${tone}`}`}>{children}</div>;

/** A 0-5 rubric selector that shows the anchor definition for every option. */
export const RubricPicker = ({
    label,
    weight,
    anchors,
    value,
    onChange,
    disabled
}: {
    label: string;
    weight?: number;
    anchors: string[];
    value: number | undefined;
    onChange: (score: number) => void;
    disabled?: boolean;
}) => (
    <div style={{ marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.5rem' }}>
            <strong style={{ fontSize: '0.9rem' }}>{label}</strong>
            {weight !== undefined && (
                <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                    {Math.round(weight * 100)}% of score
                </span>
            )}
        </div>
        <div className="v2-anchors">
            {anchors.map((anchor, score) => (
                <button
                    type="button"
                    key={score}
                    disabled={disabled}
                    className={`v2-anchor${value === score ? ' is-selected' : ''}`}
                    onClick={() => onChange(score)}
                >
                    <span className="v2-anchor__score">{score}</span>
                    <span>{anchor}</span>
                </button>
            ))}
        </div>
    </div>
);

/** Shows the three scores and how the Priority Score was composed. */
export const ScoreBreakdown = ({ kase }: { kase: DemoCase }) => {
    const { valueScore, effortScore, financialScore, priorityScore } = computeScores(kase);

    return (
        <div>
            <div className="v2-grid v2-grid--4" style={{ marginBottom: '1.25rem' }}>
                <div className="v2-stat">
                    <div className="v2-stat__value">{valueScore?.toFixed(2) ?? '--'}</div>
                    <div className="v2-stat__label">Value score</div>
                </div>
                <div className="v2-stat">
                    <div className="v2-stat__value">{effortScore?.toFixed(2) ?? '--'}</div>
                    <div className="v2-stat__label">Effort score</div>
                </div>
                <div className="v2-stat">
                    <div className="v2-stat__value">{financialScore?.toFixed(2) ?? '--'}</div>
                    <div className="v2-stat__label">Financial score</div>
                </div>
                <div className="v2-stat" style={{ borderColor: 'rgba(155,81,224,0.5)' }}>
                    <div className="v2-stat__value" style={{ color: 'var(--brand-primary)' }}>
                        {priorityScore?.toFixed(2) ?? '--'}
                    </div>
                    <div className="v2-stat__label">Priority score</div>
                </div>
            </div>

            {kase.valueScores && (
                <table className="v2-table" style={{ marginBottom: '1rem' }}>
                    <thead>
                        <tr>
                            <th>Value dimension</th>
                            <th style={{ width: 80 }}>Score</th>
                            <th style={{ width: 90 }}>Weight</th>
                            <th style={{ width: 110 }}>Contribution</th>
                        </tr>
                    </thead>
                    <tbody>
                        {VALUE_DIMENSIONS.map((dim) => (
                            <tr key={dim.key} style={{ cursor: 'default' }}>
                                <td>{dim.label}</td>
                                <td>{kase.valueScores![dim.key]} / 5</td>
                                <td>{Math.round(dim.weight * 100)}%</td>
                                <td>{(kase.valueScores![dim.key] * dim.weight).toFixed(2)}</td>
                            </tr>
                        ))}
                        {EFFORT_DIMENSIONS.map((dim) =>
                            kase.effortScores ? (
                                <tr key={dim.key} style={{ cursor: 'default' }}>
                                    <td>{dim.label}</td>
                                    <td>{kase.effortScores[dim.key]} / 5</td>
                                    <td>{Math.round(dim.weight * 100)}%</td>
                                    <td>{(kase.effortScores[dim.key] * dim.weight).toFixed(2)}</td>
                                </tr>
                            ) : null
                        )}
                    </tbody>
                </table>
            )}

            {priorityScore !== undefined && (
                <Note>
                    <strong>Priority Score</strong> = (Value {valueScore!.toFixed(2)} x 0.50) + ((5 -{' '}
                    {effortScore!.toFixed(2)}) x 0.20) + (Financial {financialScore!.toFixed(2)} x 0.30) ={' '}
                    <strong>{priorityScore.toFixed(2)}</strong>
                    <br />
                    Calculated at full precision, stored to two decimals, under rubric {kase.rubricVersion}.
                </Note>
            )}
        </div>
    );
};

export const FinancialRubricTable = ({ selected }: { selected?: number }) => (
    <table className="v2-table">
        <thead>
            <tr>
                <th style={{ width: 60 }}>Score</th>
                <th>Annual financial impact</th>
                <th style={{ width: 100 }}>Rating</th>
            </tr>
        </thead>
        <tbody>
            {FINANCIAL_BANDS.map((band) => (
                <tr
                    key={band.score}
                    style={{
                        cursor: 'default',
                        background: selected === band.score ? 'rgba(155, 81, 224, 0.12)' : undefined,
                        fontWeight: selected === band.score ? 700 : undefined
                    }}
                >
                    <td>{band.score}</td>
                    <td>{band.label}</td>
                    <td>{band.rating}</td>
                </tr>
            ))}
        </tbody>
    </table>
);

export const CaseTimeline = ({ entries }: { entries: AuditEntry[] }) => {
    if (!entries.length) return <EmptyState>No activity recorded yet.</EmptyState>;
    return (
        <div className="v2-timeline">
            {entries.map((entry) => (
                <div className="v2-timeline__item" key={entry.id}>
                    <div className="v2-timeline__action">{entry.action}</div>
                    <div className="v2-timeline__meta">
                        {entry.actor} · {formatDateTime(entry.at)}
                    </div>
                    {entry.detail && (
                        <div style={{ fontSize: '0.78rem', marginTop: '0.25rem', color: 'var(--text-secondary)' }}>
                            {entry.detail}
                        </div>
                    )}
                    {entry.newValue && (
                        <div style={{ fontSize: '0.76rem', marginTop: '0.2rem' }}>
                            <strong>Result:</strong> {entry.newValue}
                        </div>
                    )}
                </div>
            ))}
        </div>
    );
};

export const CaseSummary = ({ kase }: { kase: DemoCase }) => (
    <dl className="v2-kv">
        <dt>Case ID</dt>
        <dd>
            <strong>{kase.caseId}</strong>
        </dd>
        <dt>Requester</dt>
        <dd>{kase.requester}</dd>
        <dt>Group / Division</dt>
        <dd>{kase.groupDivision}</dd>
        <dt>Project type</dt>
        <dd>{kase.projectType}</dd>
        <dt>Platform</dt>
        <dd>{kase.platform || 'Not stated'}</dd>
        <dt>Approved SWR</dt>
        <dd>{kase.swrReference || 'Not provided'}</dd>
        <dt>Problem statement</dt>
        <dd>{kase.problemStatement}</dd>
        <dt>Who is affected</dt>
        <dd>{kase.whoAffected}</dd>
        <dt>Current handling</dt>
        <dd>{kase.currentHandling}</dd>
        <dt>Expected outcome</dt>
        <dd>{kase.expectedOutcome}</dd>
        <dt>Success measure</dt>
        <dd>{kase.successMeasure}</dd>
        <dt>Estimated annual value</dt>
        <dd>
            {formatNgn(kase.estimatedAnnualValueNgn)}
            {kase.financialBasis ? ` — ${kase.financialBasis}` : ''}
        </dd>
        <dt>Gate 1 answers</dt>
        <dd>
            R1(a) {kase.gate1.r1a} · R1(b) {kase.gate1.r1b} · R2 {kase.gate1.r2}
        </dd>
        <dt>Attachments</dt>
        <dd>
            {kase.attachments.length
                ? kase.attachments.map((a) => `${a.name} (${a.category}, v${a.version})`).join('; ')
                : 'None attached'}
        </dd>
    </dl>
);

/** Action panel with a reason box that can be made mandatory. */
export const DecisionPanel = ({
    title,
    description,
    reasonLabel,
    reasonRequired,
    actions
}: {
    title: string;
    description?: ReactNode;
    reasonLabel?: string;
    reasonRequired?: boolean;
    actions: { label: string; tone?: 'primary' | 'danger'; onClick: (reason: string) => void; requiresReason?: boolean }[];
}) => {
    const [reason, setReason] = useState('');
    const [touched, setTouched] = useState(false);

    return (
        <div className="v2-card">
            <div className="v2-card__head">
                <h3 className="v2-card__title">{title}</h3>
            </div>
            {description}
            <div className={`v2-field${touched && reasonRequired && !reason.trim() ? ' v2-field--error' : ''}`}>
                <label htmlFor="decision-reason">
                    {reasonLabel ?? 'Reason / notes'}
                    {reasonRequired ? ' (required)' : ' (optional)'}
                </label>
                <textarea
                    id="decision-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Recorded on the audit trail against your name."
                />
                {touched && reasonRequired && !reason.trim() && (
                    <div className="v2-error">A reason is required so the decision is defensible later.</div>
                )}
            </div>
            <div className="v2-btn-row">
                {actions.map((action) => (
                    <button
                        key={action.label}
                        type="button"
                        className={`v2-btn${action.tone ? ` v2-btn--${action.tone}` : ''}`}
                        onClick={() => {
                            const needsReason = action.requiresReason ?? reasonRequired;
                            if (needsReason && !reason.trim()) {
                                setTouched(true);
                                return;
                            }
                            action.onClick(reason.trim());
                            setReason('');
                            setTouched(false);
                        }}
                    >
                        {action.label}
                    </button>
                ))}
            </div>
        </div>
    );
};

export const TaskRow = ({ task, kase, onOpen }: { task: CaseTask; kase?: DemoCase; onOpen: () => void }) => (
    <div className="v2-task" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
        <div className="v2-task__main">
            <div className="v2-task__title">{task.scopedLabel ?? kase?.title ?? 'Case'}</div>
            <div className="v2-task__sub">
                {kase?.caseId} · {kase?.groupDivision}
            </div>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <SlaBadge dueAt={task.dueAt} />
            <span className="v2-badge v2-chip">{task.slaHours}h SLA</span>
        </div>
    </div>
);
