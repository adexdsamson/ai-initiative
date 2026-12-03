import { FORM_VERSION, RUBRIC_VERSION } from './rubrics';
import { createTask, derivedOpenTasks, proposeValueScores } from './workflow';
import { financialScoreFromNgn, rankPortfolio } from './scoring';
import type { AuditEntry, CaseTask, DemoCase, DemoState } from './types';

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const iso = (h: number) => hoursAgo(h).toISOString();

let caseCounter = 40;
const nextCaseId = () => {
    caseCounter += 1;
    return `MOS-2026-${String(caseCounter).padStart(5, '0')}`;
};

const baseCase = (over: Partial<DemoCase>): DemoCase => {
    const caseId = over.caseId ?? nextCaseId();
    return {
        id: caseId.toLowerCase(),
        caseId,
        status: 'Solution Clearance',
        title: '',
        groupDivision: 'Retail Banking',
        projectType: 'Process Automation',
        platform: 'Core Banking',
        digitalProduct: '',
        problemStatement: '',
        whoAffected: '',
        currentHandling: '',
        expectedOutcome: '',
        successMeasure: '',
        swrReference: '',
        estimatedAnnualValueNgn: 0,
        financialBasis: '',
        gate1: { r1a: 'No', r1b: 'No', r2: 'No' },
        gate1Certified: { r1a: false, r1b: false, r2: false },
        valueCertified: false,
        effortCertified: false,
        financialCertified: false,
        rubricVersion: RUBRIC_VERSION,
        formVersion: FORM_VERSION,
        requester: 'Amaka Obi',
        attachments: [],
        ...over
    };
};

const attachment = (name: string, category: string, version = 1): DemoCase['attachments'][number] => ({
    id: `${name}-v${version}`,
    name,
    category,
    version,
    uploadedBy: 'Amaka Obi',
    uploadedAt: iso(50)
});

const CASES: DemoCase[] = [
    baseCase({
        caseId: 'MOS-2026-00041',
        title: 'AML transaction monitoring rules uplift',
        status: 'Gate 1 Validation',
        groupDivision: 'Risk & Compliance',
        projectType: 'Regulatory Change',
        problemStatement:
            'The CBN examination in Q1 raised a material finding that our transaction monitoring scenarios do not cover structuring patterns across linked accounts. The current rule set produces a high false-positive rate and misses layered transfers below the reporting threshold.',
        whoAffected: 'Compliance operations, all branches, and the financial crime unit',
        currentHandling: 'Analysts manually review a daily spreadsheet export and re-key escalations into the case system.',
        expectedOutcome: 'Closure of the CBN finding and a measurable reduction in undetected structuring.',
        successMeasure: 'Finding formally closed; false-positive rate reduced by 40%.',
        swrReference: 'SWR-2026-0881',
        estimatedAnnualValueNgn: 1_400_000_000,
        financialBasis: 'Avoidance of regulatory penalty exposure estimated at NGN 1.4bn based on prior sanctions.',
        gate1: { r1a: 'Yes', r1b: 'No', r2: 'Yes' },
        submittedAt: iso(52),
        attachments: [
            attachment('CBN-examination-finding-Q1-2026.pdf', 'Regulatory directive or audit finding'),
            attachment('SWR-2026-0881-approved.pdf', 'Approved SWR')
        ]
    }),
    baseCase({
        caseId: 'MOS-2026-00042',
        title: 'Branch cash reconciliation automation',
        status: 'Gate 2 Assessment',
        groupDivision: 'Operations',
        problemStatement:
            'Branch cash positions are reconciled manually each evening against three separate reports. Reconciliation regularly runs past 9pm and errors are only detected the following day.',
        whoAffected: 'All 380 branches and the central operations team',
        currentHandling: 'Manual spreadsheet reconciliation against printed reports, re-keyed into the ledger.',
        expectedOutcome: 'Same-day automated reconciliation with exception-only review.',
        successMeasure: 'Reconciliation completed by 6pm; breaks reduced by 70%.',
        swrReference: 'SWR-2026-0904',
        estimatedAnnualValueNgn: 320_000_000,
        financialBasis: 'Roughly 240 staff hours per week recovered across the branch network.',
        submittedAt: iso(30),
        attachments: [attachment('SWR-2026-0904-approved.pdf', 'Approved SWR')]
    }),
    baseCase({
        caseId: 'MOS-2026-00043',
        title: 'Customer onboarding document capture',
        status: 'Gate 2 Validation',
        groupDivision: 'Retail Banking',
        projectType: 'Customer Experience',
        problemStatement:
            'Account opening requires customers to submit identity documents in branch. Document quality issues cause 22% of applications to be reworked, and the ExCo-approved Digital First programme depends on remote onboarding.',
        whoAffected: 'Retail customers across the group and all onboarding staff',
        currentHandling: 'Documents scanned in branch and manually validated against the register.',
        expectedOutcome: 'Remote capture with automated quality and identity checks.',
        successMeasure: 'Rework rate below 5%; onboarding TAT under 10 minutes.',
        swrReference: 'SWR-2026-0912',
        estimatedAnnualValueNgn: 640_000_000,
        financialBasis: 'Reduced rework cost plus incremental account acquisition.',
        gate1: { r1a: 'No', r1b: 'No', r2: 'Yes' },
        gate1Certified: { r1a: false, r1b: false, r2: true },
        financialScore: financialScoreFromNgn(640_000_000),
        effortScores: { estimatedEffort: 3, deliveryComplexity: 4 },
        submittedAt: iso(74),
        attachments: [
            attachment('ExCo-digital-first-approval.pdf', 'ExCo approval or strategy paper'),
            attachment('SWR-2026-0912-approved.pdf', 'Approved SWR')
        ]
    }),
    baseCase({
        caseId: 'MOS-2026-00044',
        title: 'Treasury exposure limits dashboard',
        status: 'CIO Review',
        groupDivision: 'Treasury',
        projectType: 'Reporting & Analytics',
        problemStatement:
            'Treasury limit breaches are identified from a end-of-day report, so intraday exposures are invisible to the desk and to risk oversight.',
        whoAffected: 'Treasury desk, market risk, and ALCO members',
        currentHandling: 'End-of-day batch report circulated by email.',
        expectedOutcome: 'Intraday limit visibility with breach alerting.',
        successMeasure: 'Breaches detected within 15 minutes.',
        swrReference: 'SWR-2026-0888',
        estimatedAnnualValueNgn: 210_000_000,
        financialBasis: 'Reduced breach remediation cost and avoided limit-related losses.',
        financialScore: financialScoreFromNgn(210_000_000),
        valueScores: { customerImpact: 2, strategicAlignment: 3, riskCompliance: 3, processEfficiency: 3, reachBreadth: 2 },
        effortScores: { estimatedEffort: 2, deliveryComplexity: 3 },
        valueCertified: true,
        effortCertified: true,
        financialCertified: true,
        submittedAt: iso(96)
    }),
    baseCase({
        caseId: 'MOS-2026-00045',
        title: 'PCI DSS cardholder data segmentation',
        status: 'Approved',
        groupDivision: 'Information Security',
        projectType: 'Regulatory Change',
        problemStatement: 'The PCI DSS assessment requires network segmentation of the cardholder data environment.',
        whoAffected: 'Cards operations and the whole payments estate',
        currentHandling: 'Compensating controls documented but not sustainable.',
        expectedOutcome: 'Certified segmentation ahead of reassessment.',
        successMeasure: 'PCI DSS attestation achieved.',
        estimatedAnnualValueNgn: 900_000_000,
        financialBasis: 'Avoidance of scheme fines and remediation costs.',
        gate1: { r1a: 'Yes', r1b: 'No', r2: 'No' },
        gate1Certified: { r1a: true, r1b: false, r2: false },
        financialScore: 4,
        valueScores: { customerImpact: 2, strategicAlignment: 3, riskCompliance: 5, processEfficiency: 2, reachBreadth: 4 },
        effortScores: { estimatedEffort: 4, deliveryComplexity: 4 },
        valueCertified: true,
        effortCertified: true,
        financialCertified: true,
        band: 'R1',
        submittedAt: iso(400),
        decidedAt: iso(120)
    }),
    baseCase({
        caseId: 'MOS-2026-00046',
        title: 'SME lending decision engine',
        status: 'Approved',
        groupDivision: 'Corporate Banking',
        projectType: 'Process Automation',
        problemStatement: 'SME credit decisions take nine days on average because scoring is spread across three teams.',
        whoAffected: 'SME relationship managers and credit analysts across the group',
        currentHandling: 'Manual spreadsheet scoring passed between teams by email.',
        expectedOutcome: 'Automated decisioning for low-value exposures.',
        successMeasure: 'Decision TAT under 48 hours.',
        estimatedAnnualValueNgn: 1_800_000_000,
        financialBasis: 'Incremental SME book growth plus reduced cost to serve.',
        financialScore: 5,
        valueScores: { customerImpact: 4, strategicAlignment: 4, riskCompliance: 2, processEfficiency: 4, reachBreadth: 4 },
        effortScores: { estimatedEffort: 3, deliveryComplexity: 3 },
        valueCertified: true,
        effortCertified: true,
        financialCertified: true,
        band: 'P1',
        submittedAt: iso(500),
        decidedAt: iso(200)
    }),
    baseCase({
        caseId: 'MOS-2026-00047',
        title: 'Staff expense claim workflow',
        status: 'Approved',
        groupDivision: 'Human Resources',
        problemStatement: 'Expense claims are approved over email with no audit trail.',
        whoAffected: 'One department, roughly 60 staff',
        currentHandling: 'Email approvals with paper receipts.',
        expectedOutcome: 'Digital claim submission and approval.',
        successMeasure: 'All claims traceable.',
        estimatedAnnualValueNgn: 8_000_000,
        financialBasis: 'Small administrative saving.',
        financialScore: 1,
        valueScores: { customerImpact: 1, strategicAlignment: 1, riskCompliance: 1, processEfficiency: 2, reachBreadth: 1 },
        effortScores: { estimatedEffort: 1, deliveryComplexity: 1 },
        valueCertified: true,
        effortCertified: true,
        financialCertified: true,
        band: 'P4',
        submittedAt: iso(600),
        decidedAt: iso(300)
    }),
    baseCase({
        caseId: 'MOS-2026-00048',
        title: 'Collections contact optimisation',
        status: 'Solution Clearance',
        groupDivision: 'Retail Banking',
        problemStatement:
            'Collections contact attempts are scheduled uniformly, so recovery rates lag peers and agents spend time on unproductive calls.',
        whoAffected: 'Collections agents and delinquent retail customers',
        currentHandling: 'Fixed daily call list generated from the ageing report.',
        expectedOutcome: 'Prioritised contact list based on likelihood of recovery.',
        successMeasure: 'Recovery rate up 15%.',
        swrReference: 'SWR-2026-0931',
        estimatedAnnualValueNgn: 450_000_000,
        financialBasis: 'Improved recovery on the delinquent book.',
        submittedAt: iso(9)
    })
];

/** Backdated so the queues show a realistic mix of on-time, due-soon and overdue work. */
const TASK_BACKDATING: Record<string, number> = {
    'mos-2026-00041': 30,
    'mos-2026-00042': 26,
    'mos-2026-00043': 40,
    'mos-2026-00044': 20,
    'mos-2026-00048': 9
};

const buildTasks = (cases: DemoCase[]): CaseTask[] => {
    const tasks: CaseTask[] = [];
    cases.forEach((kase) => {
        const backdate = TASK_BACKDATING[kase.id] ?? 4;
        derivedOpenTasks(kase).forEach((type) => {
            tasks.push(createTask(kase.id, type, hoursAgo(backdate)));
        });
    });
    return tasks;
};

let auditCounter = 0;
const auditEntry = (caseId: string, actor: string, action: string, detail?: string, hours = 40): AuditEntry => {
    auditCounter += 1;
    return { id: `audit-${auditCounter}`, caseId, at: iso(hours), actor, action, detail };
};

const buildAudit = (cases: DemoCase[]): AuditEntry[] => {
    const entries: AuditEntry[] = [];
    cases.forEach((kase) => {
        if (!kase.submittedAt) return;
        const submittedHoursAgo = (Date.now() - new Date(kase.submittedAt).getTime()) / 3_600_000;
        entries.push(
            auditEntry(kase.id, kase.requester, 'Case submitted', `Case ${kase.caseId} created`, submittedHoursAgo)
        );
        if (kase.status !== 'Solution Clearance') {
            entries.push(
                auditEntry(kase.id, 'Tunde Bello', 'Solution clearance approved', 'No existing capability meets the need', submittedHoursAgo - 3)
            );
        }
        if (kase.gate1Certified.r1a) {
            entries.push(auditEntry(kase.id, 'Chidi Okonkwo', 'R1(a) claim certified', 'Regulatory evidence verified', submittedHoursAgo - 8));
        }
        if (kase.gate1Certified.r2) {
            entries.push(auditEntry(kase.id, 'Femi Adeyemi', 'R2 claim certified', 'ExCo approval verified', submittedHoursAgo - 8));
        }
        if (kase.band) {
            entries.push(auditEntry(kase.id, 'Kunle Bakare', 'Case approved', `Band ${kase.band} assigned`, 4));
        }
    });
    return entries;
};

export const buildInitialState = (): DemoState => {
    // The AI proposal *is* the working value score. It only becomes an approved
    // input once the Value Validator certifies or edits it.
    const cases = CASES.map((kase) => {
        if (kase.status !== 'Gate 2 Validation' || kase.aiProposals) return kase;
        const aiProposals = proposeValueScores(kase);
        return {
            ...kase,
            aiProposals,
            valueScores: {
                customerImpact: aiProposals.customerImpact.score,
                strategicAlignment: aiProposals.strategicAlignment.score,
                riskCompliance: aiProposals.riskCompliance.score,
                processEfficiency: aiProposals.processEfficiency.score,
                reachBreadth: aiProposals.reachBreadth.score
            }
        };
    });

    // Cases approved before the preview started still need their portfolio rank.
    const ranked = rankPortfolio(cases);
    const rankedCases = cases.map((kase) => {
        const position = ranked.findIndex((r) => r.id === kase.id);
        return position === -1 ? kase : { ...kase, globalRank: position + 1 };
    });

    return {
        persona: 'requester',
        cases: rankedCases,
        tasks: buildTasks(rankedCases),
        audit: buildAudit(rankedCases),
        referenceData: {
            groupDivisions: [
                'Retail Banking',
                'Corporate Banking',
                'Operations',
                'Risk & Compliance',
                'Treasury',
                'Information Security',
                'Human Resources'
            ],
            projectTypes: [
                'Process Automation',
                'Regulatory Change',
                'Customer Experience',
                'Reporting & Analytics',
                'Infrastructure'
            ],
            platforms: ['Core Banking', 'Payments', 'Data Platform', 'Channels', 'SEABaaS'],
            digitalProducts: ['None', 'Sterling Pro', 'OneBank', 'Specta'],
            documentCategories: [
                'Approved SWR',
                'Business case',
                'Regulatory directive or audit finding',
                'Risk incident or operational-risk finding',
                'ExCo approval or strategy paper',
                'Technical assessment'
            ]
        }
    };
};

export const nextCaseIdForNewSubmission = () => nextCaseId();
