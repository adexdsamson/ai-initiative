import { useDemo } from '../DemoStore';
import { getPersona } from '../personas';
import { computeScores } from '../scoring';
import { formatDateTime } from '../sla';
import { BandBadge, EmptyState, Note } from '../components';

export const MyRequests = ({ onOpenCase }: { onOpenCase: (id: string) => void }) => {
    const { state, tasksForCase } = useDemo();
    const me = getPersona('requester').name;
    const mine = state.cases.filter((k) => k.requester === me);

    if (!mine.length) return <EmptyState>You have not submitted anything yet.</EmptyState>;

    return (
        <div>
            <div className="v2-card">
                <div className="v2-card__head">
                    <div>
                        <h2 className="v2-card__title">My requests</h2>
                        <p className="v2-hint">Live status for everything you have submitted, without chasing anyone.</p>
                    </div>
                </div>

                <table className="v2-table">
                    <thead>
                        <tr>
                            <th>Case</th>
                            <th>Title</th>
                            <th>Status</th>
                            <th style={{ width: 100 }}>Priority</th>
                            <th style={{ width: 130 }}>Band</th>
                            <th style={{ width: 140 }}>Submitted</th>
                        </tr>
                    </thead>
                    <tbody>
                        {mine.map((kase) => {
                            const scores = computeScores(kase);
                            return (
                                <tr key={kase.id} onClick={() => onOpenCase(kase.id)}>
                                    <td>
                                        <strong>{kase.caseId}</strong>
                                    </td>
                                    <td>{kase.title}</td>
                                    <td>{kase.status}</td>
                                    <td>{scores.priorityScore?.toFixed(2) ?? '--'}</td>
                                    <td>
                                        <BandBadge band={kase.band} rank={kase.globalRank} />
                                    </td>
                                    <td style={{ color: 'var(--text-secondary)' }}>
                                        {kase.submittedAt ? formatDateTime(kase.submittedAt) : '--'}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {mine.map((kase) => {
                const reworks = tasksForCase(kase.id).filter((t) => t.status === 'Open' && t.type === 'REWORK');
                if (!reworks.length) return null;
                return (
                    <div className="v2-card" key={`rework-${kase.id}`}>
                        <div className="v2-card__head">
                            <h3 className="v2-card__title">Action needed on {kase.caseId}</h3>
                        </div>
                        {reworks.map((task) => (
                            <Note tone="warn" key={task.id}>
                                <strong>{task.scopedLabel}</strong> was sent back to you.
                                <br />
                                Reason given: {task.reason}
                                <br />
                                <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                                    Only this section needs fixing. Everything else you submitted is preserved.
                                </span>
                            </Note>
                        ))}
                    </div>
                );
            })}
        </div>
    );
};
