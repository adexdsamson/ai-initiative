import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { buildInitialState, nextCaseIdForNewSubmission } from './seed';
import { getPersona } from './personas';
import { computeScores, deriveBand, rankPortfolio } from './scoring';
import { FORM_VERSION, RUBRIC_VERSION } from './rubrics';
import { advanceStatus, createTask, SECTION_LABELS, SECTION_OWNER, syncTasks } from './workflow';
import type { AuditEntry, CaseTask, DemoCase, DemoState, PersonaId, ScopedSection } from './types';

const STORAGE_KEY = 'mosaic-v2-preview';
const STORAGE_VERSION = 'v3';

interface CompleteTaskOptions {
    outcome: CaseTask['outcome'];
    reason?: string;
    action: string;
    detail?: string;
    oldValue?: string;
    newValue?: string;
    mutate?: (kase: DemoCase) => DemoCase;
}

interface DemoContextValue {
    state: DemoState;
    setPersona: (id: PersonaId) => void;
    myOpenTasks: CaseTask[];
    openTaskCountFor: (id: PersonaId) => number;
    getCase: (id: string) => DemoCase | undefined;
    tasksForCase: (id: string) => CaseTask[];
    auditForCase: (id: string) => AuditEntry[];
    submitCase: (draft: Partial<DemoCase>) => string;
    completeTask: (taskId: string, options: CompleteTaskOptions) => void;
    sendBack: (taskId: string, section: ScopedSection, reason: string) => void;
    resolveRework: (taskId: string, mutate: (kase: DemoCase) => DemoCase, note: string) => void;
    decideCase: (taskId: string, decision: 'approve' | 'reject', reason: string) => void;
    reworkDimension: (taskId: string, section: ScopedSection, reason: string) => void;
    reset: () => void;
}

const DemoContext = createContext<DemoContextValue | null>(null);

const loadState = (): DemoState => {
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed.version === STORAGE_VERSION) return parsed.state as DemoState;
        }
    } catch {
        // Ignore and fall back to a fresh seed.
    }
    return buildInitialState();
};

let auditSeq = 1000;
const makeAudit = (
    caseId: string,
    actor: string,
    action: string,
    extra: Partial<AuditEntry> = {}
): AuditEntry => {
    auditSeq += 1;
    return { id: `audit-${auditSeq}`, caseId, at: new Date().toISOString(), actor, action, ...extra };
};

export const DemoProvider = ({ children }: { children: ReactNode }) => {
    const [state, setState] = useState<DemoState>(loadState);

    useEffect(() => {
        try {
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, state }));
        } catch {
            // Storage is best-effort in the preview.
        }
    }, [state]);

    /** Advances every case as far as its own state allows, then opens any missing tasks. */
    const reconcile = useCallback((cases: DemoCase[], tasks: CaseTask[]) => {
        let nextCases = cases;
        for (let pass = 0; pass < 4; pass += 1) {
            nextCases = nextCases.map((kase) => {
                const status = advanceStatus(kase);
                return status === kase.status ? kase : { ...kase, status };
            });
        }

        let nextTasks = tasks;
        nextCases.forEach((kase) => {
            const created = syncTasks(kase, nextTasks);
            if (created.length) nextTasks = [...nextTasks, ...created];
        });

        return { cases: nextCases, tasks: nextTasks };
    }, []);

    const setPersona = useCallback((id: PersonaId) => {
        setState((prev) => ({ ...prev, persona: id }));
    }, []);

    const submitCase = useCallback(
        (draft: Partial<DemoCase>) => {
            const caseId = nextCaseIdForNewSubmission();
            const kase: DemoCase = {
                id: caseId.toLowerCase(),
                caseId,
                status: 'Solution Clearance',
                title: draft.title ?? 'Untitled demand',
                groupDivision: draft.groupDivision ?? '',
                projectType: draft.projectType ?? '',
                platform: draft.platform ?? '',
                digitalProduct: draft.digitalProduct ?? '',
                problemStatement: draft.problemStatement ?? '',
                whoAffected: draft.whoAffected ?? '',
                currentHandling: draft.currentHandling ?? '',
                expectedOutcome: draft.expectedOutcome ?? '',
                successMeasure: draft.successMeasure ?? '',
                swrReference: draft.swrReference ?? '',
                estimatedAnnualValueNgn: draft.estimatedAnnualValueNgn ?? 0,
                financialBasis: draft.financialBasis ?? '',
                gate1: draft.gate1 ?? { r1a: 'No', r1b: 'No', r2: 'No' },
                gate1Certified: { r1a: false, r1b: false, r2: false },
                valueCertified: false,
                effortCertified: false,
                financialCertified: false,
                rubricVersion: RUBRIC_VERSION,
                formVersion: FORM_VERSION,
                requester: getPersona('requester').name,
                submittedAt: new Date().toISOString(),
                attachments: draft.attachments ?? []
            };

            setState((prev) => {
                const reconciled = reconcile([...prev.cases, kase], prev.tasks);
                return {
                    ...prev,
                    ...reconciled,
                    audit: [
                        ...prev.audit,
                        makeAudit(kase.id, kase.requester, 'Case submitted', {
                            detail: `Case ${caseId} created and routed to Solution Clearance`
                        })
                    ]
                };
            });

            return caseId;
        },
        [reconcile]
    );

    const completeTask = useCallback(
        (taskId: string, options: CompleteTaskOptions) => {
            setState((prev) => {
                const task = prev.tasks.find((t) => t.id === taskId);
                if (!task) return prev;

                const actor = getPersona(task.assignedRoleKey).name;
                const tasks = prev.tasks.map((t) =>
                    t.id === taskId
                        ? { ...t, status: 'Completed' as const, completedAt: new Date().toISOString(), outcome: options.outcome, reason: options.reason }
                        : t
                );
                const cases = prev.cases.map((k) => (k.id === task.caseId && options.mutate ? options.mutate(k) : k));
                const reconciled = reconcile(cases, tasks);

                return {
                    ...prev,
                    ...reconciled,
                    audit: [
                        ...prev.audit,
                        makeAudit(task.caseId, actor, options.action, {
                            detail: options.detail ?? options.reason,
                            oldValue: options.oldValue,
                            newValue: options.newValue
                        })
                    ]
                };
            });
        },
        [reconcile]
    );

    /** Sends one section back without disturbing any sibling task. */
    const sendBack = useCallback(
        (taskId: string, section: ScopedSection, reason: string) => {
            setState((prev) => {
                const task = prev.tasks.find((t) => t.id === taskId);
                if (!task) return prev;

                const actor = getPersona(task.assignedRoleKey).name;
                const reworkTask: CaseTask = {
                    ...createTask(task.caseId, 'REWORK'),
                    assignedRoleKey: SECTION_OWNER[section],
                    scopedSection: section,
                    scopedLabel: SECTION_LABELS[section],
                    reason
                };

                const tasks = [
                    ...prev.tasks.map((t) =>
                        t.id === taskId
                            ? { ...t, status: 'Reworked' as const, completedAt: new Date().toISOString(), outcome: 'Sent back' as const, reason }
                            : t
                    ),
                    reworkTask
                ];

                return {
                    ...prev,
                    tasks,
                    audit: [
                        ...prev.audit,
                        makeAudit(task.caseId, actor, `Sent back: ${SECTION_LABELS[section]}`, { detail: reason })
                    ]
                };
            });
        },
        []
    );

    const resolveRework = useCallback(
        (taskId: string, mutate: (kase: DemoCase) => DemoCase, note: string) => {
            setState((prev) => {
                const task = prev.tasks.find((t) => t.id === taskId);
                if (!task) return prev;

                const actor = getPersona(task.assignedRoleKey).name;
                const tasks = prev.tasks.map((t) =>
                    t.id === taskId
                        ? { ...t, status: 'Completed' as const, completedAt: new Date().toISOString(), outcome: 'Approved' as const, reason: note }
                        : t
                );
                const cases = prev.cases.map((k) => (k.id === task.caseId ? mutate(k) : k));
                const reconciled = reconcile(cases, tasks);

                return {
                    ...prev,
                    ...reconciled,
                    audit: [
                        ...prev.audit,
                        makeAudit(task.caseId, actor, `Rework returned: ${task.scopedLabel ?? 'section'}`, { detail: note })
                    ]
                };
            });
        },
        [reconcile]
    );

    const decideCase = useCallback(
        (taskId: string, decision: 'approve' | 'reject', reason: string) => {
            setState((prev) => {
                const task = prev.tasks.find((t) => t.id === taskId);
                if (!task) return prev;

                const target = prev.cases.find((k) => k.id === task.caseId);
                if (!target) return prev;

                const scores = computeScores(target);
                const band = decision === 'approve' ? deriveBand(target, scores.priorityScore ?? 0) : undefined;

                let cases = prev.cases.map((k) =>
                    k.id === task.caseId
                        ? {
                              ...k,
                              status: decision === 'approve' ? ('Approved' as const) : ('Rejected' as const),
                              band,
                              decidedAt: new Date().toISOString()
                          }
                        : k
                );

                // A new approval changes the whole ranked portfolio, not just this case.
                const ranked = rankPortfolio(cases);
                cases = cases.map((k) => {
                    const position = ranked.findIndex((r) => r.id === k.id);
                    return position === -1 ? { ...k, globalRank: undefined } : { ...k, globalRank: position + 1 };
                });

                const tasks = prev.tasks.map((t) =>
                    t.id === taskId
                        ? {
                              ...t,
                              status: 'Completed' as const,
                              completedAt: new Date().toISOString(),
                              outcome: decision === 'approve' ? ('Approved' as const) : ('Rejected' as const),
                              reason
                          }
                        : t
                );

                const decided = cases.find((k) => k.id === task.caseId)!;
                return {
                    ...prev,
                    cases,
                    tasks,
                    audit: [
                        ...prev.audit,
                        makeAudit(
                            task.caseId,
                            getPersona('cio').name,
                            decision === 'approve' ? 'Case approved' : 'Case rejected',
                            {
                                detail: reason,
                                newValue:
                                    decision === 'approve'
                                        ? `Band ${decided.band}, rank ${decided.globalRank}, priority ${scores.priorityScore?.toFixed(2)}`
                                        : undefined
                            }
                        )
                    ]
                };
            });
        },
        []
    );

    /** The CIO reworking exactly one dimension, without restarting the case. */
    const reworkDimension = useCallback(
        (taskId: string, section: ScopedSection, reason: string) => {
            setState((prev) => {
                const task = prev.tasks.find((t) => t.id === taskId);
                if (!task) return prev;

                const reworkTask: CaseTask = {
                    ...createTask(task.caseId, 'REWORK'),
                    assignedRoleKey: SECTION_OWNER[section],
                    scopedSection: section,
                    scopedLabel: SECTION_LABELS[section],
                    reason
                };

                const cases = prev.cases.map((k) =>
                    k.id === task.caseId
                        ? {
                              ...k,
                              status: 'Gate 2 Validation' as const,
                              valueCertified: section.startsWith('scores.value') ? false : k.valueCertified,
                              effortCertified: section.startsWith('scores.effort') ? false : k.effortCertified,
                              financialCertified: section === 'scores.financial' ? false : k.financialCertified
                          }
                        : k
                );

                const tasks = [
                    ...prev.tasks.map((t) =>
                        t.id === taskId
                            ? { ...t, status: 'Reworked' as const, completedAt: new Date().toISOString(), outcome: 'Sent back' as const, reason }
                            : t
                    ),
                    reworkTask
                ];

                return {
                    ...prev,
                    cases,
                    tasks,
                    audit: [
                        ...prev.audit,
                        makeAudit(task.caseId, getPersona('cio').name, `Reworked one dimension: ${SECTION_LABELS[section]}`, {
                            detail: reason
                        })
                    ]
                };
            });
        },
        []
    );

    const reset = useCallback(() => {
        sessionStorage.removeItem(STORAGE_KEY);
        setState(buildInitialState());
    }, []);

    const value = useMemo<DemoContextValue>(
        () => ({
            state,
            setPersona,
            myOpenTasks: state.tasks.filter((t) => t.status === 'Open' && t.assignedRoleKey === state.persona),
            openTaskCountFor: (id: PersonaId) =>
                state.tasks.filter((t) => t.status === 'Open' && t.assignedRoleKey === id).length,
            getCase: (id: string) => state.cases.find((k) => k.id === id),
            tasksForCase: (id: string) => state.tasks.filter((t) => t.caseId === id),
            auditForCase: (id: string) =>
                state.audit.filter((a) => a.caseId === id).sort((a, b) => a.at.localeCompare(b.at)),
            submitCase,
            completeTask,
            sendBack,
            resolveRework,
            decideCase,
            reworkDimension,
            reset
        }),
        [state, setPersona, submitCase, completeTask, sendBack, resolveRework, decideCase, reworkDimension, reset]
    );

    return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
};

export const useDemo = () => {
    const ctx = useContext(DemoContext);
    if (!ctx) throw new Error('useDemo must be used inside DemoProvider');
    return ctx;
};
