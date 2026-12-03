import { useDemo } from '../DemoStore';
import { getPersona, TASK_LABELS } from '../personas';
import { formatDateTime } from '../sla';
import { BandBadge, CaseSummary, CaseTimeline, EmptyState, Note, ScoreBreakdown, SlaBadge } from '../components';

export const CaseView = ({ caseId, onBack }: { caseId: string; onBack: () => void }) => {
    const { getCase, tasksForCase, auditForCase } = useDemo();
    const kase = getCase(caseId);

    if (!kase) return <EmptyState>Case not found.</EmptyState>;

    const tasks = tasksForCase(caseId);
    const open = tasks.filter((t) => t.status === 'Open');
    const done = tasks.filter((t) => t.status !== 'Open');

    return (
        <div>
            <div className="v2-card">
                <div className="v2-card__head">
                    <div>
                        <h2 className="v2-card__title">{kase.title}</h2>
                        <p className="v2-hint">
                            {kase.caseId} · submitted {kase.submittedAt ? formatDateTime(kase.submittedAt) : 'not yet'}
                        </p>
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span className="v2-badge v2-chip">{kase.status}</span>
                        <BandBadge band={kase.band} rank={kase.globalRank} />
                        <button type="button" className="v2-btn" onClick={onBack}>
                            Back
                        </button>
                    </div>
                </div>
                <CaseSummary kase={kase} />
            </div>

            <div className="v2-card">
                <div className="v2-card__head">
                    <h3 className="v2-card__title">Scores</h3>
                    <span className="v2-badge v2-chip">Rubric {kase.rubricVersion}</span>
                </div>
                {kase.valueScores || kase.effortScores || kase.financialScore !== undefined ? (
                    <ScoreBreakdown kase={kase} />
                ) : (
                    <EmptyState>Scoring has not started. This case is still at {kase.status}.</EmptyState>
                )}
            </div>

            <div className="v2-card">
                <div className="v2-card__head">
                    <h3 className="v2-card__title">Work in flight</h3>
                </div>
                {open.length === 0 ? (
                    <EmptyState>No open tasks on this case.</EmptyState>
                ) : (
                    <>
                        {open.length > 1 && (
                            <Note>
                                {open.length} people hold work on this case at the same time. None of them blocks the
                                others.
                            </Note>
                        )}
                        <div style={{ marginTop: open.length > 1 ? '1rem' : 0 }}>
                            {open.map((task) => (
                                <div className="v2-task" key={task.id} style={{ cursor: 'default' }}>
                                    <div className="v2-task__main">
                                        <div className="v2-task__title">
                                            {task.scopedLabel ? `Rework: ${task.scopedLabel}` : TASK_LABELS[task.type]}
                                        </div>
                                        <div className="v2-task__sub">
                                            Assigned to {getPersona(task.assignedRoleKey).name}
                                        </div>
                                    </div>
                                    <SlaBadge dueAt={task.dueAt} />
                                </div>
                            ))}
                        </div>
                    </>
                )}
            </div>

            {done.length > 0 && (
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Completed tasks</h3>
                    </div>
                    <table className="v2-table">
                        <thead>
                            <tr>
                                <th>Task</th>
                                <th>Actor</th>
                                <th style={{ width: 110 }}>Outcome</th>
                                <th>Reason</th>
                            </tr>
                        </thead>
                        <tbody>
                            {done.map((task) => (
                                <tr key={task.id} style={{ cursor: 'default' }}>
                                    <td>{task.scopedLabel ?? TASK_LABELS[task.type]}</td>
                                    <td>{getPersona(task.assignedRoleKey).name}</td>
                                    <td>{task.outcome}</td>
                                    <td style={{ color: 'var(--text-secondary)' }}>{task.reason || '--'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            <div className="v2-card">
                <div className="v2-card__head">
                    <h3 className="v2-card__title">Audit trail</h3>
                    <span className="v2-badge v2-chip">Append-only</span>
                </div>
                <CaseTimeline entries={auditForCase(caseId)} />
            </div>
        </div>
    );
};
