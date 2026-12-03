import { useState } from 'react';
import { useDemo } from '../DemoStore';
import { getPersona, TASK_LABELS } from '../personas';
import { EFFORT_DIMENSIONS, GATE1_QUESTIONS, VALUE_DIMENSIONS } from '../rubrics';
import { computeScores, financialScoreFromNgn, formatNgn } from '../scoring';
import { proposeValueScores, SECTION_LABELS } from '../workflow';
import {
    CaseSummary,
    CaseTimeline,
    DecisionPanel,
    FinancialRubricTable,
    Note,
    RubricPicker,
    ScoreBreakdown,
    SlaBadge
} from '../components';
import type { CaseTask, DemoCase, EffortDimensionScores, ScopedSection, ValueDimensionScores } from '../types';

const scoresFromProposals = (kase: DemoCase): ValueDimensionScores => {
    const proposals = kase.aiProposals ?? proposeValueScores(kase);
    return {
        customerImpact: proposals.customerImpact.score,
        strategicAlignment: proposals.strategicAlignment.score,
        riskCompliance: proposals.riskCompliance.score,
        processEfficiency: proposals.processEfficiency.score,
        reachBreadth: proposals.reachBreadth.score
    };
};

const SodNotice = ({ kase }: { kase: DemoCase }) => {
    const { state } = useDemo();
    const me = getPersona(state.persona);
    const isSelf = me.name === kase.requester;
    return (
        <Note tone={isSelf ? 'stop' : 'info'}>
            <strong>Segregation of duties:</strong>{' '}
            {isSelf
                ? `${me.name} raised this request and is therefore blocked from evaluating it.`
                : `${me.name} did not raise this request (${kase.requester}), so evaluation is permitted.`}
        </Note>
    );
};

export const TaskPanel = ({ task, onDone }: { task: CaseTask; onDone: () => void }) => {
    const { getCase, completeTask, sendBack, resolveRework, decideCase, reworkDimension, auditForCase } = useDemo();
    const kase = getCase(task.caseId);

    const [effort, setEffort] = useState<Partial<EffortDimensionScores>>({});
    const [valueEdits, setValueEdits] = useState<Partial<ValueDimensionScores>>({});
    const [editingValue, setEditingValue] = useState(false);
    const [reworkSection, setReworkSection] = useState<ScopedSection | ''>('');
    const [gate1Answer, setGate1Answer] = useState<'Yes' | 'No'>('Yes');

    if (!kase) return <Note tone="stop">Case not found.</Note>;

    const scores = computeScores(kase);

    const header = (
        <div className="v2-card">
            <div className="v2-card__head">
                <div>
                    <h2 className="v2-card__title">{TASK_LABELS[task.type]}</h2>
                    <p className="v2-hint">
                        {kase.caseId} · {kase.title}
                    </p>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <SlaBadge dueAt={task.dueAt} />
                    <span className="v2-badge v2-chip">{task.slaHours}h SLA</span>
                    <button type="button" className="v2-btn" onClick={onDone}>
                        Back to queue
                    </button>
                </div>
            </div>
            {task.reason && (
                <Note tone="warn">
                    <strong>Sent back with this reason:</strong> {task.reason}
                </Note>
            )}
        </div>
    );

    // --- Gate 1 claim certification: scoped to one question only -------------
    if (task.type === 'GATE1_REGULATORY' || task.type === 'GATE1_RISK' || task.type === 'GATE1_STRATEGY') {
        const key = task.type === 'GATE1_REGULATORY' ? 'r1a' : task.type === 'GATE1_RISK' ? 'r1b' : 'r2';
        const question = GATE1_QUESTIONS.find((q) => q.key === key)!;
        const section = `gate1.${key}` as ScopedSection;
        const evidence = kase.attachments.filter((a) => a.category === question.evidenceCategory);

        return (
            <div>
                {header}
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">{question.label}</h3>
                    </div>
                    <Note>
                        You are seeing only the claim in your domain. Every other section of this case is hidden from
                        you and cannot be edited by you — a scoped action with full context.
                    </Note>
                    <div style={{ marginTop: '1.25rem' }}>
                        <dl className="v2-kv">
                            <dt>Question</dt>
                            <dd>{question.question}</dd>
                            <dt>Requester answered</dt>
                            <dd>
                                <strong>{kase.gate1[key]}</strong>
                            </dd>
                            <dt>Supporting evidence</dt>
                            <dd>
                                {evidence.length
                                    ? evidence.map((a) => `${a.name} (v${a.version})`).join(', ')
                                    : 'No evidence attached in this category'}
                            </dd>
                            <dt>Context: problem statement</dt>
                            <dd>{kase.problemStatement}</dd>
                        </dl>
                    </div>
                </div>
                <DecisionPanel
                    title="Certify this claim"
                    reasonLabel="Certification note"
                    actions={[
                        {
                            label: 'Certify claim',
                            tone: 'primary',
                            onClick: (reason) => {
                                completeTask(task.id, {
                                    outcome: 'Approved',
                                    reason,
                                    action: `${question.label} certified`,
                                    mutate: (c) => ({ ...c, gate1Certified: { ...c.gate1Certified, [key]: true } })
                                });
                                onDone();
                            }
                        },
                        {
                            label: 'Send back this question only',
                            tone: 'danger',
                            requiresReason: true,
                            onClick: (reason) => {
                                sendBack(task.id, section, reason);
                                onDone();
                            }
                        }
                    ]}
                />
            </div>
        );
    }

    // --- Solution Clearance --------------------------------------------------
    if (task.type === 'SOLUTION_CLEARANCE') {
        return (
            <div>
                {header}
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Case detail</h3>
                    </div>
                    <Note>
                        Confirm no existing solution or capability already meets this need before deeper work starts.
                        This is the 6-hour triage step.
                    </Note>
                    <div style={{ marginTop: '1.25rem' }}>
                        <CaseSummary kase={kase} />
                    </div>
                </div>
                <DecisionPanel
                    title="Solution clearance decision"
                    actions={[
                        {
                            label: 'Clear for assessment',
                            tone: 'primary',
                            onClick: (reason) => {
                                completeTask(task.id, {
                                    outcome: 'Approved',
                                    reason,
                                    action: 'Solution clearance approved',
                                    mutate: (c) => ({ ...c, status: 'Gate 1 Validation' })
                                });
                                onDone();
                            }
                        },
                        {
                            label: 'Send back to requester',
                            tone: 'danger',
                            requiresReason: true,
                            onClick: (reason) => {
                                sendBack(task.id, 'intake.justification', reason);
                                onDone();
                            }
                        }
                    ]}
                />
            </div>
        );
    }

    // --- BPO assessment: value narrative + financial score --------------------
    if (task.type === 'BPO_ASSESSMENT') {
        const derived = financialScoreFromNgn(kase.estimatedAnnualValueNgn);
        return (
            <div>
                {header}
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Value & Financial Impact Assessment</h3>
                    </div>
                    <SodNotice kase={kase} />
                    <div style={{ marginTop: '1.25rem' }}>
                        <CaseSummary kase={kase} />
                    </div>
                </div>
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Financial Impact score</h3>
                    </div>
                    <p className="v2-hint" style={{ marginBottom: '1rem' }}>
                        The requester estimated <strong>{formatNgn(kase.estimatedAnnualValueNgn)}</strong> per year, which
                        maps to score <strong>{derived}</strong>. Basis given: {kase.financialBasis || 'none provided'}.
                    </p>
                    <FinancialRubricTable selected={derived} />
                </div>
                <DecisionPanel
                    title="Submit assessment"
                    description={
                        <Note tone="ai">
                            On submission the system proposes the five value dimension scores from the approved inputs,
                            using rubric {kase.rubricVersion}. Those proposals then go to the Value Validator to certify
                            or correct.
                        </Note>
                    }
                    reasonLabel="Assessment narrative"
                    actions={[
                        {
                            label: 'Submit assessment',
                            tone: 'primary',
                            onClick: (reason) => {
                                completeTask(task.id, {
                                    outcome: 'Approved',
                                    reason,
                                    action: 'Value & financial assessment submitted',
                                    newValue: `Financial Impact score ${derived}`,
                                    mutate: (c) => {
                                        const withFinancial = { ...c, financialScore: derived };
                                        const proposals = proposeValueScores(withFinancial);
                                        return {
                                            ...withFinancial,
                                            aiProposals: proposals,
                                            valueScores: scoresFromProposals({ ...withFinancial, aiProposals: proposals })
                                        };
                                    }
                                });
                                onDone();
                            }
                        }
                    ]}
                />
            </div>
        );
    }

    // --- Effort assessment ---------------------------------------------------
    if (task.type === 'EFFORT_ASSESSMENT') {
        const complete = effort.estimatedEffort !== undefined && effort.deliveryComplexity !== undefined;
        return (
            <div>
                {header}
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Cost & Effort Assessment</h3>
                    </div>
                    <SodNotice kase={kase} />
                    <p className="v2-hint" style={{ margin: '1rem 0' }}>
                        {kase.problemStatement}
                    </p>
                    {EFFORT_DIMENSIONS.map((dim) => (
                        <RubricPicker
                            key={dim.key}
                            label={dim.label}
                            weight={dim.weight}
                            anchors={dim.anchors}
                            value={effort[dim.key]}
                            onChange={(score) => setEffort((prev) => ({ ...prev, [dim.key]: score }))}
                        />
                    ))}
                    {complete && (
                        <Note>
                            Effort Score = ({effort.estimatedEffort} x 0.60) + ({effort.deliveryComplexity} x 0.40) ={' '}
                            <strong>{(effort.estimatedEffort! * 0.6 + effort.deliveryComplexity! * 0.4).toFixed(2)}</strong>
                        </Note>
                    )}
                </div>
                <DecisionPanel
                    title="Submit effort assessment"
                    reasonLabel="Technical notes"
                    actions={[
                        {
                            label: complete ? 'Submit scores' : 'Score both dimensions to continue',
                            tone: 'primary',
                            onClick: (reason) => {
                                if (!complete) return;
                                completeTask(task.id, {
                                    outcome: 'Approved',
                                    reason,
                                    action: 'Effort assessment submitted',
                                    newValue: `Effort ${effort.estimatedEffort}, complexity ${effort.deliveryComplexity}`,
                                    mutate: (c) => ({ ...c, effortScores: effort as EffortDimensionScores })
                                });
                                onDone();
                            }
                        }
                    ]}
                />
            </div>
        );
    }

    // --- Financial validation ------------------------------------------------
    if (task.type === 'FINANCIAL_VALIDATION') {
        return (
            <div>
                {header}
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Financial Impact Validation</h3>
                    </div>
                    <dl className="v2-kv">
                        <dt>Estimated annual value</dt>
                        <dd>{formatNgn(kase.estimatedAnnualValueNgn)}</dd>
                        <dt>Basis</dt>
                        <dd>{kase.financialBasis || 'Not provided'}</dd>
                        <dt>Financial Impact score</dt>
                        <dd>
                            <strong>{kase.financialScore} / 5</strong>
                        </dd>
                    </dl>
                    <div style={{ marginTop: '1rem' }}>
                        <FinancialRubricTable selected={kase.financialScore} />
                    </div>
                </div>
                <DecisionPanel
                    title="Validate the financial assumptions"
                    actions={[
                        {
                            label: 'Approve score',
                            tone: 'primary',
                            onClick: (reason) => {
                                completeTask(task.id, {
                                    outcome: 'Approved',
                                    reason,
                                    action: 'Financial Impact score validated',
                                    mutate: (c) => ({ ...c, financialCertified: true })
                                });
                                onDone();
                            }
                        },
                        {
                            label: 'Send back for rework',
                            tone: 'danger',
                            requiresReason: true,
                            onClick: (reason) => {
                                sendBack(task.id, 'scores.financial', reason);
                                onDone();
                            }
                        }
                    ]}
                />
            </div>
        );
    }

    // --- Value validation: certify or edit the AI proposal --------------------
    if (task.type === 'VALUE_VALIDATION') {
        const proposals = kase.aiProposals ?? proposeValueScores(kase);
        const current = { ...scoresFromProposals(kase), ...valueEdits } as ValueDimensionScores;
        const changed = VALUE_DIMENSIONS.filter((d) => current[d.key] !== proposals[d.key].score);

        return (
            <div>
                {header}
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">System-generated value score</h3>
                        <button type="button" className="v2-btn" onClick={() => setEditingValue((v) => !v)}>
                            {editingValue ? 'Stop editing' : 'Edit scores'}
                        </button>
                    </div>
                    <Note tone="ai">
                        Scores below were proposed by the system from the approved inputs under rubric{' '}
                        {kase.rubricVersion}. They are not final until you certify them. Any edit requires a reason and
                        is recorded against your name.
                    </Note>

                    <div style={{ marginTop: '1.25rem' }}>
                        {VALUE_DIMENSIONS.map((dim) => {
                            const proposal = proposals[dim.key];
                            return (
                                <div key={dim.key} style={{ marginBottom: '1.5rem' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '1rem' }}>
                                        <strong style={{ fontSize: '0.9rem' }}>{dim.label}</strong>
                                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                            {Math.round(dim.weight * 100)}% of value score
                                        </span>
                                    </div>
                                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', margin: '0.5rem 0' }}>
                                        <span className="v2-anchor__score" style={{ flex: '0 0 32px', width: 32, height: 32, fontSize: '0.95rem' }}>
                                            {current[dim.key]}
                                        </span>
                                        <div style={{ flex: 1 }}>
                                            <div style={{ fontSize: '0.82rem' }}>{dim.anchors[current[dim.key]]}</div>
                                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                                                {proposal.rationale}
                                            </div>
                                            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem', fontStyle: 'italic' }}>
                                                Cited: “{proposal.citation}”
                                            </div>
                                        </div>
                                        {proposal.lowConfidence && (
                                            <span className="v2-badge v2-sla--due">Low confidence</span>
                                        )}
                                    </div>
                                    {editingValue && (
                                        <RubricPicker
                                            label="Override score"
                                            anchors={dim.anchors}
                                            value={current[dim.key]}
                                            onChange={(score) => setValueEdits((prev) => ({ ...prev, [dim.key]: score }))}
                                        />
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {changed.length > 0 && (
                        <Note tone="warn">
                            You have changed {changed.length} dimension{changed.length === 1 ? '' : 's'}:{' '}
                            {changed.map((d) => d.label).join(', ')}. A reason is mandatory.
                        </Note>
                    )}
                </div>

                <DecisionPanel
                    title={changed.length ? 'Certify with your corrections' : 'Certify the value score'}
                    reasonRequired={changed.length > 0}
                    reasonLabel={changed.length ? 'Reason for the change' : 'Certification note'}
                    actions={[
                        {
                            label: changed.length ? 'Save changes and certify' : 'Certify score',
                            tone: 'primary',
                            onClick: (reason) => {
                                completeTask(task.id, {
                                    outcome: 'Approved',
                                    reason,
                                    action: changed.length ? 'Value score edited and certified' : 'Value score certified',
                                    oldValue: changed.length
                                        ? changed.map((d) => `${d.label} ${proposals[d.key].score}`).join(', ')
                                        : undefined,
                                    newValue: changed.length
                                        ? changed.map((d) => `${d.label} ${current[d.key]}`).join(', ')
                                        : undefined,
                                    mutate: (c) => ({ ...c, valueScores: current, valueCertified: true })
                                });
                                onDone();
                            }
                        }
                    ]}
                />
            </div>
        );
    }

    // --- Effort validation ---------------------------------------------------
    if (task.type === 'EFFORT_VALIDATION') {
        return (
            <div>
                {header}
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Cost & Effort Validation</h3>
                    </div>
                    <table className="v2-table">
                        <thead>
                            <tr>
                                <th>Dimension</th>
                                <th style={{ width: 80 }}>Score</th>
                                <th>Definition selected</th>
                            </tr>
                        </thead>
                        <tbody>
                            {EFFORT_DIMENSIONS.map((dim) => (
                                <tr key={dim.key} style={{ cursor: 'default' }}>
                                    <td>{dim.label}</td>
                                    <td>{kase.effortScores?.[dim.key]} / 5</td>
                                    <td>{dim.anchors[kase.effortScores?.[dim.key] ?? 0]}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <div style={{ marginTop: '1rem' }}>
                        <Note>Effort Score: <strong>{scores.effortScore?.toFixed(2)}</strong></Note>
                    </div>
                </div>
                <DecisionPanel
                    title="Validate the effort assessment"
                    actions={[
                        {
                            label: 'Approve effort score',
                            tone: 'primary',
                            onClick: (reason) => {
                                completeTask(task.id, {
                                    outcome: 'Approved',
                                    reason,
                                    action: 'Effort score validated',
                                    mutate: (c) => ({ ...c, effortCertified: true })
                                });
                                onDone();
                            }
                        },
                        {
                            label: 'Send back to evaluator',
                            tone: 'danger',
                            requiresReason: true,
                            onClick: (reason) => {
                                sendBack(task.id, 'scores.effort.estimatedEffort', reason);
                                onDone();
                            }
                        }
                    ]}
                />
            </div>
        );
    }

    // --- CIO consolidated decision -------------------------------------------
    if (task.type === 'CIO_DECISION') {
        const projectedBand =
            kase.gate1.r1a === 'Yes' || kase.gate1.r1b === 'Yes'
                ? 'R1'
                : kase.gate1.r2 === 'Yes'
                  ? 'R2'
                  : scores.band;

        return (
            <div>
                {header}
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Consolidated review</h3>
                    </div>
                    <Note>
                        Everything needed for the decision is on this page: case data, all three scores, the full history
                        and the band this will receive on approval. No hunting across systems.
                    </Note>
                    <div style={{ marginTop: '1.25rem' }}>
                        <CaseSummary kase={kase} />
                    </div>
                </div>

                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Scores</h3>
                        <span className={`v2-badge v2-band v2-band--${projectedBand}`}>Will band as {projectedBand}</span>
                    </div>
                    <ScoreBreakdown kase={kase} />
                    {(kase.gate1.r1a === 'Yes' || kase.gate1.r1b === 'Yes' || kase.gate1.r2 === 'Yes') && (
                        <div style={{ marginTop: '1rem' }}>
                            <Note tone="warn">
                                A certified Gate 1 claim applies, so this case bands as <strong>{projectedBand}</strong>{' '}
                                regardless of its Priority Score. The score only sets its rank within that band.
                            </Note>
                        </div>
                    )}
                </div>

                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">History</h3>
                    </div>
                    <CaseTimeline entries={auditForCase(kase.id)} />
                </div>

                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Rework a single dimension</h3>
                    </div>
                    <p className="v2-hint" style={{ marginBottom: '0.75rem' }}>
                        Sends one score back to its owner. The rest of the case, and every other completed task, is left
                        exactly as it is.
                    </p>
                    <div className="v2-field">
                        <label htmlFor="rework-section">Dimension to rework</label>
                        <select
                            id="rework-section"
                            value={reworkSection}
                            onChange={(e) => setReworkSection(e.target.value as ScopedSection)}
                        >
                            <option value="">Select a dimension...</option>
                            {(
                                [
                                    'scores.financial',
                                    'scores.value.customerImpact',
                                    'scores.value.strategicAlignment',
                                    'scores.value.riskCompliance',
                                    'scores.value.processEfficiency',
                                    'scores.value.reachBreadth',
                                    'scores.effort.estimatedEffort',
                                    'scores.effort.deliveryComplexity'
                                ] as ScopedSection[]
                            ).map((section) => (
                                <option key={section} value={section}>
                                    {SECTION_LABELS[section]}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <DecisionPanel
                    title="Final decision"
                    reasonRequired
                    reasonLabel="Decision reason"
                    actions={[
                        {
                            label: 'Approve for PI Planning',
                            tone: 'primary',
                            onClick: (reason) => {
                                decideCase(task.id, 'approve', reason);
                                onDone();
                            }
                        },
                        {
                            label: reworkSection ? 'Rework selected dimension' : 'Select a dimension first',
                            onClick: (reason) => {
                                if (!reworkSection) return;
                                reworkDimension(task.id, reworkSection, reason);
                                onDone();
                            }
                        },
                        {
                            label: 'Reject',
                            tone: 'danger',
                            onClick: (reason) => {
                                decideCase(task.id, 'reject', reason);
                                onDone();
                            }
                        }
                    ]}
                />
            </div>
        );
    }

    // --- Scoped rework -------------------------------------------------------
    if (task.type === 'REWORK') {
        const section = task.scopedSection!;
        const isGate1 = section.startsWith('gate1.');
        const isValue = section.startsWith('scores.value.');
        const isEffort = section.startsWith('scores.effort.');
        const gateKey = isGate1 ? (section.split('.')[1] as 'r1a' | 'r1b' | 'r2') : null;
        const valueKey = isValue ? (section.split('.')[2] as keyof ValueDimensionScores) : null;
        const effortKey = isEffort ? (section.split('.')[2] as keyof EffortDimensionScores) : null;

        return (
            <div>
                {header}
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Rework: {task.scopedLabel}</h3>
                    </div>
                    <Note tone="warn">
                        Only this section is editable. Everything else on the case keeps its current values, and no other
                        reviewer has been reset.
                    </Note>

                    <div style={{ marginTop: '1.25rem' }}>
                        {gateKey && (
                            <>
                                <p className="v2-hint">{GATE1_QUESTIONS.find((q) => q.key === gateKey)?.question}</p>
                                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                                    {(['Yes', 'No'] as const).map((answer) => (
                                        <button
                                            key={answer}
                                            type="button"
                                            className={`v2-btn${gate1Answer === answer ? ' v2-btn--primary' : ''}`}
                                            onClick={() => setGate1Answer(answer)}
                                        >
                                            {answer}
                                        </button>
                                    ))}
                                </div>
                            </>
                        )}
                        {valueKey && (
                            <RubricPicker
                                label={VALUE_DIMENSIONS.find((d) => d.key === valueKey)!.label}
                                anchors={VALUE_DIMENSIONS.find((d) => d.key === valueKey)!.anchors}
                                value={valueEdits[valueKey] ?? kase.valueScores?.[valueKey]}
                                onChange={(score) => setValueEdits((prev) => ({ ...prev, [valueKey]: score }))}
                            />
                        )}
                        {effortKey && (
                            <RubricPicker
                                label={EFFORT_DIMENSIONS.find((d) => d.key === effortKey)!.label}
                                anchors={EFFORT_DIMENSIONS.find((d) => d.key === effortKey)!.anchors}
                                value={effort[effortKey] ?? kase.effortScores?.[effortKey]}
                                onChange={(score) => setEffort((prev) => ({ ...prev, [effortKey]: score }))}
                            />
                        )}
                        {section === 'intake.justification' && (
                            <p className="v2-hint">
                                In the live build the intake form reopens here with only the justification fields
                                editable and every other answer preserved.
                            </p>
                        )}
                        {section === 'scores.financial' && (
                            <p className="v2-hint">
                                Revisit the Naira estimate and its basis. The 0-5 score is re-derived from the band.
                            </p>
                        )}
                    </div>
                </div>

                <DecisionPanel
                    title="Return the rework"
                    reasonRequired
                    reasonLabel="What changed"
                    actions={[
                        {
                            label: 'Return for review',
                            tone: 'primary',
                            onClick: (note) => {
                                resolveRework(
                                    task.id,
                                    (c) => {
                                        if (gateKey) {
                                            return {
                                                ...c,
                                                gate1: { ...c.gate1, [gateKey]: gate1Answer },
                                                gate1Certified: { ...c.gate1Certified, [gateKey]: false }
                                            };
                                        }
                                        if (valueKey && valueEdits[valueKey] !== undefined) {
                                            return {
                                                ...c,
                                                valueScores: { ...c.valueScores!, [valueKey]: valueEdits[valueKey]! },
                                                valueCertified: false
                                            };
                                        }
                                        if (effortKey && effort[effortKey] !== undefined) {
                                            return {
                                                ...c,
                                                effortScores: { ...c.effortScores!, [effortKey]: effort[effortKey]! },
                                                effortCertified: false
                                            };
                                        }
                                        return c;
                                    },
                                    note
                                );
                                onDone();
                            }
                        }
                    ]}
                />
            </div>
        );
    }

    return <Note tone="stop">No panel is defined for this task type.</Note>;
};
