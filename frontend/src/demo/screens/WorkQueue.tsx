import { useState } from 'react';
import { useDemo } from '../DemoStore';
import { getPersona, TASK_LABELS } from '../personas';
import { EmptyState, Note, SlaBadge } from '../components';
import { TaskPanel } from './TaskPanel';

export const WorkQueue = () => {
    const { state, myOpenTasks, getCase } = useDemo();
    const [openTaskId, setOpenTaskId] = useState<string | null>(null);
    const persona = getPersona(state.persona);

    const activeTask = openTaskId ? state.tasks.find((t) => t.id === openTaskId) : null;
    if (activeTask && activeTask.status === 'Open') {
        return <TaskPanel task={activeTask} onDone={() => setOpenTaskId(null)} />;
    }

    const completed = state.tasks
        .filter((t) => t.assignedRoleKey === state.persona && t.status !== 'Open')
        .slice(-6)
        .reverse();

    return (
        <div>
            <div className="v2-card">
                <div className="v2-card__head">
                    <div>
                        <h2 className="v2-card__title">My work queue</h2>
                        <p className="v2-hint">
                            {persona.name} · {persona.title}
                        </p>
                    </div>
                    <span className="v2-badge v2-chip">
                        {myOpenTasks.length} open task{myOpenTasks.length === 1 ? '' : 's'}
                    </span>
                </div>

                {myOpenTasks.length === 0 ? (
                    <EmptyState>
                        Nothing is waiting on you right now. Switch persona in the left rail to pick up work elsewhere in
                        the flow.
                    </EmptyState>
                ) : (
                    <>
                        <Note>
                            Every task carries its own owner and due date. Deadlines are measured in working hours, so a
                            6-hour SLA assigned late on Friday falls due on Monday morning rather than overnight.
                        </Note>
                        <div style={{ marginTop: '1rem' }}>
                            {myOpenTasks.map((task) => {
                                const kase = getCase(task.caseId);
                                return (
                                    <div
                                        key={task.id}
                                        className="v2-task"
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => setOpenTaskId(task.id)}
                                        onKeyDown={(e) => e.key === 'Enter' && setOpenTaskId(task.id)}
                                    >
                                        <div className="v2-task__main">
                                            <div className="v2-task__title">
                                                {task.scopedLabel ? `Rework: ${task.scopedLabel}` : TASK_LABELS[task.type]}
                                            </div>
                                            <div className="v2-task__sub">
                                                {kase?.caseId} · {kase?.title} · {kase?.groupDivision}
                                            </div>
                                        </div>
                                        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                            <SlaBadge dueAt={task.dueAt} />
                                            <span className="v2-badge v2-chip">{task.slaHours}h SLA</span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </>
                )}
            </div>

            {completed.length > 0 && (
                <div className="v2-card">
                    <div className="v2-card__head">
                        <h3 className="v2-card__title">Recently completed by you</h3>
                    </div>
                    <table className="v2-table">
                        <thead>
                            <tr>
                                <th>Task</th>
                                <th>Case</th>
                                <th style={{ width: 120 }}>Outcome</th>
                                <th>Reason</th>
                            </tr>
                        </thead>
                        <tbody>
                            {completed.map((task) => (
                                <tr key={task.id} style={{ cursor: 'default' }}>
                                    <td>{task.scopedLabel ?? TASK_LABELS[task.type]}</td>
                                    <td>{getCase(task.caseId)?.caseId}</td>
                                    <td>{task.outcome}</td>
                                    <td style={{ color: 'var(--text-secondary)' }}>{task.reason || '--'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
};
