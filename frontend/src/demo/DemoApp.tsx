import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DemoProvider, useDemo } from './DemoStore';
import { PERSONAS, getPersona } from './personas';
import { useTheme } from '../context/ThemeContext';
import { Flowboard } from './screens/Flowboard';
import { IntakeWizard } from './screens/IntakeWizard';
import { MyRequests } from './screens/MyRequests';
import { WorkQueue } from './screens/WorkQueue';
import { Portfolio } from './screens/Portfolio';
import { CaseView } from './screens/CaseView';
import { Note } from './components';
import type { PersonaId } from './types';
import './demo.css';

type Tab = 'flow' | 'submit' | 'requests' | 'queue' | 'portfolio';

const initials = (name: string) =>
    name
        .split(' ')
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

const PersonaRail = ({ onPick }: { onPick: (id: PersonaId) => void }) => {
    const { state, openTaskCountFor } = useDemo();
    const groups = ['Requesting', 'Gate 1', 'Gate 2', 'Decision'] as const;

    return (
        <aside className="v2-rail">
            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                Viewing as
            </div>
            {groups.map((group) => (
                <div key={group}>
                    <div className="v2-rail__group">{group}</div>
                    {PERSONAS.filter((p) => p.group === group).map((persona) => {
                        const count = openTaskCountFor(persona.id);
                        return (
                            <button
                                key={persona.id}
                                type="button"
                                className={`v2-persona${state.persona === persona.id ? ' is-active' : ''}`}
                                onClick={() => onPick(persona.id)}
                                title={persona.blurb}
                            >
                                <span className="v2-persona__avatar">{initials(persona.name)}</span>
                                <span className="v2-persona__meta">
                                    {persona.name}
                                    <span className="v2-persona__title">{persona.title}</span>
                                </span>
                                <span className={`v2-count${count === 0 ? ' is-zero' : ''}`}>{count}</span>
                            </button>
                        );
                    })}
                </div>
            ))}
        </aside>
    );
};

const DemoBody = () => {
    const { state, setPersona, myOpenTasks, reset } = useDemo();
    const { theme, toggleTheme } = useTheme();
    const [tab, setTab] = useState<Tab>('flow');
    const [openCaseId, setOpenCaseId] = useState<string | null>(null);
    const [flash, setFlash] = useState<string | null>(null);

    const persona = getPersona(state.persona);
    const isRequester = state.persona === 'requester';

    useEffect(() => {
        if (!flash) return;
        const timer = setTimeout(() => setFlash(null), 9000);
        return () => clearTimeout(timer);
    }, [flash]);

    const pickPersona = (id: PersonaId) => {
        setPersona(id);
        setOpenCaseId(null);
        setTab(id === 'requester' ? 'requests' : 'queue');
    };

    const openCase = (id: string) => setOpenCaseId(id);

    const tabs: { id: Tab; label: string; hidden?: boolean }[] = [
        { id: 'flow', label: 'Flow overview' },
        { id: 'submit', label: 'New request', hidden: !isRequester },
        { id: 'requests', label: 'My requests', hidden: !isRequester },
        { id: 'queue', label: `My work queue (${myOpenTasks.length})`, hidden: isRequester },
        { id: 'portfolio', label: 'Ranked portfolio' }
    ];

    return (
        <div className="v2">
            <div className="v2-banner">
                <div>
                    <div className="v2-banner__label">Mosaic v2 · clickable preview</div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                        Sample data only. Nothing here touches the live system, and no data is saved to a server.
                    </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button type="button" className="v2-btn" onClick={toggleTheme}>
                        {theme === 'dark' ? 'Light mode' : 'Dark mode'}
                    </button>
                    <button type="button" className="v2-btn" onClick={reset}>
                        Reset demo
                    </button>
                    <Link to="/" className="v2-btn" style={{ textDecoration: 'none' }}>
                        Exit preview
                    </Link>
                </div>
            </div>

            <div className="v2-shell">
                <PersonaRail onPick={pickPersona} />

                <main>
                    <div style={{ marginBottom: '1rem' }}>
                        <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>{persona.name}</h1>
                        <p className="v2-hint" style={{ marginTop: '0.15rem' }}>
                            {persona.title} — {persona.blurb}
                        </p>
                    </div>

                    {flash && (
                        <div style={{ marginBottom: '1rem' }}>
                            <Note>{flash}</Note>
                        </div>
                    )}

                    {!openCaseId && (
                        <div className="v2-tabs">
                            {tabs
                                .filter((t) => !t.hidden)
                                .map((t) => (
                                    <button
                                        key={t.id}
                                        type="button"
                                        className={`v2-tab${tab === t.id ? ' is-active' : ''}`}
                                        onClick={() => setTab(t.id)}
                                    >
                                        {t.label}
                                    </button>
                                ))}
                        </div>
                    )}

                    {openCaseId ? (
                        <CaseView caseId={openCaseId} onBack={() => setOpenCaseId(null)} />
                    ) : (
                        <>
                            {tab === 'flow' && <Flowboard onOpenCase={openCase} onGoToQueue={pickPersona} />}
                            {tab === 'submit' && isRequester && (
                                <IntakeWizard
                                    onSubmitted={(caseId) => {
                                        setFlash(
                                            `Request received. Your case ID is ${caseId}. It has been routed to Solution Clearance with a 6-hour SLA, and you can track it under My requests.`
                                        );
                                        setTab('requests');
                                    }}
                                />
                            )}
                            {tab === 'requests' && isRequester && <MyRequests onOpenCase={openCase} />}
                            {tab === 'queue' && !isRequester && <WorkQueue />}
                            {tab === 'portfolio' && <Portfolio onOpenCase={openCase} />}
                        </>
                    )}
                </main>
            </div>
        </div>
    );
};

export const DemoApp = () => (
    <DemoProvider>
        <DemoBody />
    </DemoProvider>
);

export default DemoApp;
