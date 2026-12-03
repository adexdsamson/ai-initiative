import { useDemo } from '../DemoStore';
import { BAND_DESCRIPTION, computeScores, formatNgn, rankPortfolio } from '../scoring';
import { BandBadge, EmptyState, Note } from '../components';
import type { Band } from '../types';

const BANDS: Band[] = ['R1', 'R2', 'P1', 'P2', 'P3', 'P4'];

export const Portfolio = ({ onOpenCase }: { onOpenCase: (id: string) => void }) => {
    const { state } = useDemo();
    const ranked = rankPortfolio(state.cases);

    const distribution = BANDS.map((band) => ({
        band,
        count: ranked.filter((k) => k.band === band).length
    }));
    const maxCount = Math.max(1, ...distribution.map((d) => d.count));

    const averagePriority =
        ranked.length > 0
            ? (
                  ranked.reduce((sum, k) => sum + (computeScores(k).priorityScore ?? 0), 0) / ranked.length
              ).toFixed(2)
            : '--';

    const openTasks = state.tasks.filter((t) => t.status === 'Open').length;
    const overdue = state.tasks.filter((t) => t.status === 'Open' && new Date(t.dueAt) < new Date()).length;

    return (
        <div>
            <div className="v2-card">
                <div className="v2-card__head">
                    <div>
                        <h2 className="v2-card__title">Ranked portfolio</h2>
                        <p className="v2-hint">
                            Approved demand only, ranked for PI Planning. Last refreshed just now.
                        </p>
                    </div>
                </div>

                <div className="v2-grid v2-grid--4" style={{ marginBottom: '1.5rem' }}>
                    <div className="v2-stat">
                        <div className="v2-stat__value">{state.cases.length}</div>
                        <div className="v2-stat__label">Total requests</div>
                    </div>
                    <div className="v2-stat">
                        <div className="v2-stat__value">{ranked.length}</div>
                        <div className="v2-stat__label">Approved</div>
                    </div>
                    <div className="v2-stat">
                        <div className="v2-stat__value">{averagePriority}</div>
                        <div className="v2-stat__label">Avg priority score</div>
                    </div>
                    <div className="v2-stat">
                        <div className="v2-stat__value">
                            {openTasks}
                            {overdue > 0 && (
                                <span style={{ fontSize: '0.9rem', color: '#E53E3E' }}> · {overdue} overdue</span>
                            )}
                        </div>
                        <div className="v2-stat__label">Open tasks</div>
                    </div>
                </div>

                <h4 style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-secondary)' }}>
                    Band distribution
                </h4>
                <div style={{ display: 'grid', gap: '0.6rem', marginTop: '0.75rem' }}>
                    {distribution.map((row) => (
                        <div key={row.band} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <span className={`v2-badge v2-band v2-band--${row.band}`} style={{ minWidth: 34, justifyContent: 'center' }}>
                                {row.band}
                            </span>
                            <div className="v2-bar" style={{ flex: 1 }}>
                                <div
                                    className="v2-bar__fill"
                                    style={{ width: `${(row.count / maxCount) * 100}%`, opacity: row.count ? 1 : 0.15 }}
                                />
                            </div>
                            <span style={{ fontSize: '0.8rem', minWidth: 20, textAlign: 'right' }}>{row.count}</span>
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', flex: '0 0 46%' }}>
                                {BAND_DESCRIPTION[row.band]}
                            </span>
                        </div>
                    ))}
                </div>
                <div style={{ marginTop: '1.25rem' }}>
                    <Note>
                        This is a placeholder for the full analytics layer. The delivered build adds the priority-score
                        histogram with distribution overlay, value-versus-effort scatter, workflow funnel and turnaround
                        time-series, all cross-filtering and drillable into this case list.
                    </Note>
                </div>
            </div>

            <div className="v2-card">
                <div className="v2-card__head">
                    <h3 className="v2-card__title">Global ranking</h3>
                </div>
                {ranked.length === 0 ? (
                    <EmptyState>Nothing approved yet. Approve a case as the CIO to populate the portfolio.</EmptyState>
                ) : (
                    <>
                        <Note>
                            R1 and R2 outrank every scored request regardless of Priority Score. Within a band, requests
                            sort by descending Priority Score to give one unique global rank.
                        </Note>
                        <table className="v2-table" style={{ marginTop: '1rem' }}>
                            <thead>
                                <tr>
                                    <th style={{ width: 60 }}>Rank</th>
                                    <th style={{ width: 110 }}>Band</th>
                                    <th>Case</th>
                                    <th>Group / Division</th>
                                    <th style={{ width: 90 }}>Priority</th>
                                    <th style={{ width: 130 }}>Annual value</th>
                                </tr>
                            </thead>
                            <tbody>
                                {ranked.map((kase, index) => (
                                    <tr key={kase.id} onClick={() => onOpenCase(kase.id)}>
                                        <td>
                                            <strong>{index + 1}</strong>
                                        </td>
                                        <td>
                                            <BandBadge band={kase.band} />
                                        </td>
                                        <td>
                                            <div style={{ fontWeight: 600 }}>{kase.title}</div>
                                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                                                {kase.caseId}
                                            </div>
                                        </td>
                                        <td>{kase.groupDivision}</td>
                                        <td>{computeScores(kase).priorityScore?.toFixed(2)}</td>
                                        <td>{formatNgn(kase.estimatedAnnualValueNgn)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </>
                )}
            </div>
        </div>
    );
};
