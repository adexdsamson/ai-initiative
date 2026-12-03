import { useDemo } from '../DemoStore';
import { getPersona, TASK_LABELS } from '../personas';
import { BandBadge, Note, SlaBadge } from '../components';
import { computeScores } from '../scoring';
import type { PersonaId } from '../types';

const FLOW = [
    { stage: 'Request submission', who: 'Requester', parallel: false },
    { stage: 'Solution clearance', who: 'Solution Clearance Validator · 6h', parallel: false },
    { stage: 'Certify R1(a) regulatory claim', who: 'Regulatory Validator', parallel: true },
    { stage: 'Certify R1(b) risk claim', who: 'Operational Risk Validator', parallel: true },
    { stage: 'Certify R2 strategic claim', who: 'Strategy Validator', parallel: true },
    { stage: 'Value & financial assessment', who: 'BPO Evaluator · 24h', parallel: true },
    { stage: 'Cost & effort assessment', who: 'Effort Evaluator · 24h', parallel: true },
    { stage: 'Automated value scoring', who: 'System, from approved inputs', parallel: false },
    { stage: 'Financial validation', who: 'Financial Performance Validator', parallel: true },
    { stage: 'Value score validation', who: 'Value Validator', parallel: true },
    { stage: 'Effort validation', who: 'Effort Validator', parallel: true },
    { stage: 'Final review & approval', who: 'CIO / Technology Delegate', parallel: false },
    { stage: 'Band, global rank & PI Planning', who: 'System', parallel: false }
];

export const Flowboard = ({
    onOpenCase,
    onGoToQueue
}: {
    onOpenCase: (id: string) => void;
    onGoToQueue: (persona: PersonaId) => void;
}) => {
    const { state, tasksForCase } = useDemo();
    const active = state.cases.filter((k) => k.status !== 'Approved' && k.status !== 'Rejected');

    return (
        <div>
            <div className="v2-card">
                <div className="v2-card__head">
                    <div>
                        <h2 className="v2-card__title">How a case moves through Mosaic v2</h2>
                        <p className="v2-hint">
                            Thirteen steps, one governed path. Steps shown with a dashed border run at the same time as
                            their neighbours rather than queuing behind them.
                        </p>
                    </div>
                </div>

                <div className="v2-flow">
                    {FLOW.map((step, index) => (
                        <div className="v2-flow__row" key={step.stage}>
                            <div className={`v2-flow__node${step.parallel ? ' is-parallel' : ''}`}>
                                <strong style={{ fontSize: '0.78rem' }}>
                                    {index + 1}. {step.stage}
                                </strong>
                                <span className="v2-flow__who">{step.who}</span>
                            </div>
                        </div>
                    ))}
                </div>

                <div style={{ marginTop: '1.25rem' }}>
                    <Note>
                        <strong>Try it:</strong> pick a persona in the left rail. The number beside each name is how many
                        tasks are waiting for that person right now, so you can follow a case from one desk to the next.
                    </Note>
                </div>
            </div>

            <div className="v2-card">
                <div className="v2-card__head">
                    <h3 className="v2-card__title">Cases in flight</h3>
                    <span className="v2-badge v2-chip">{active.length} active</span>
                </div>

                {active.map((kase) => {
                    const open = tasksForCase(kase.id).filter((t) => t.status === 'Open');
                    const scores = computeScores(kase);
                    return (
                        <div key={kase.id} style={{ marginBottom: '1.25rem' }}>
                            <div
                                className="v2-task"
                                role="button"
                                tabIndex={0}
                                onClick={() => onOpenCase(kase.id)}
                                onKeyDown={(e) => e.key === 'Enter' && onOpenCase(kase.id)}
                            >
                                <div className="v2-task__main">
                                    <div className="v2-task__title">{kase.title}</div>
                                    <div className="v2-task__sub">
                                        {kase.caseId} · {kase.groupDivision} · {kase.status}
                                        {scores.priorityScore !== undefined
                                            ? ` · priority ${scores.priorityScore.toFixed(2)}`
                                            : ''}
                                    </div>
                                </div>
                                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                                    {kase.gate1.r1a === 'Yes' || kase.gate1.r1b === 'Yes' ? (
                                        <span className="v2-badge v2-band v2-band--R1">Claims R1</span>
                                    ) : kase.gate1.r2 === 'Yes' ? (
                                        <span className="v2-badge v2-band v2-band--R2">Claims R2</span>
                                    ) : (
                                        <span className="v2-badge v2-chip">Discretionary</span>
                                    )}
                                </div>
                            </div>

                            {open.length > 0 && (
                                <div style={{ paddingLeft: '1rem', marginTop: '0.4rem' }}>
                                    {open.map((task) => (
                                        <div
                                            key={task.id}
                                            style={{
                                                display: 'flex',
                                                gap: '0.6rem',
                                                alignItems: 'center',
                                                flexWrap: 'wrap',
                                                fontSize: '0.78rem',
                                                padding: '0.35rem 0',
                                                color: 'var(--text-secondary)'
                                            }}
                                        >
                                            <span>
                                                Waiting on <strong>{getPersona(task.assignedRoleKey).name}</strong> —{' '}
                                                {task.scopedLabel ? `rework: ${task.scopedLabel}` : TASK_LABELS[task.type]}
                                            </span>
                                            <SlaBadge dueAt={task.dueAt} />
                                            <button
                                                type="button"
                                                className="v2-btn"
                                                style={{ padding: '0.2rem 0.6rem', fontSize: '0.72rem' }}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    onGoToQueue(task.assignedRoleKey);
                                                }}
                                            >
                                                Act as {getPersona(task.assignedRoleKey).name.split(' ')[0]}
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            <div className="v2-card">
                <div className="v2-card__head">
                    <h3 className="v2-card__title">Decided cases</h3>
                </div>
                <table className="v2-table">
                    <thead>
                        <tr>
                            <th>Case</th>
                            <th>Status</th>
                            <th style={{ width: 90 }}>Priority</th>
                            <th style={{ width: 140 }}>Band</th>
                        </tr>
                    </thead>
                    <tbody>
                        {state.cases
                            .filter((k) => k.status === 'Approved' || k.status === 'Rejected')
                            .map((kase) => (
                                <tr key={kase.id} onClick={() => onOpenCase(kase.id)}>
                                    <td>
                                        <div style={{ fontWeight: 600 }}>{kase.title}</div>
                                        <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{kase.caseId}</div>
                                    </td>
                                    <td>{kase.status}</td>
                                    <td>{computeScores(kase).priorityScore?.toFixed(2) ?? '--'}</td>
                                    <td>
                                        <BandBadge band={kase.band} rank={kase.globalRank} />
                                    </td>
                                </tr>
                            ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};
