/**
 * Built-in notification copy (function form) and editable string defaults.
 * Kept separate so template admin and dispatcher do not circular-import.
 */

const PLACEHOLDER_CTX = {
    caseId: '{{caseId}}',
    title: '{{title}}',
    taskType: '{{taskType}}',
    dueAtLabel: '{{dueAtLabel}}',
    reason: '{{reason}}',
    status: '{{status}}',
    scopedLabel: '{{scopedLabel}}',
    portalUrl: '{{portalUrl}}'
};

const PORTAL_LINK_SUFFIX = '\n\nOpen the request prioritisation portal: {{portalUrl}}';

function withPortalLink(text, ctx) {
    const url = ctx?.portalUrl ? String(ctx.portalUrl).trim() : '';
    if (!url || String(text).includes(url)) return text;
    return `${text} Open the request prioritisation portal: ${url}`;
}

/**
 * Every placeholder the dispatcher can substitute, with a sample used by the
 * Settings template editor to render a live preview.
 */
const TEMPLATE_VARIABLES = [
    { key: 'caseId', label: 'Case reference', description: 'Short human reference for the case.', sample: 'MOS-000148' },
    { key: 'title', label: 'Case title', description: 'Title the requester gave the case.', sample: 'Automate reconciliation breaks' },
    { key: 'taskType', label: 'Task type', description: 'Task that triggered the notification.', sample: 'GATE1_RISK' },
    { key: 'dueAtLabel', label: 'Due date', description: 'Formatted SLA due date for the task.', sample: '12 Mar 2026, 17:00' },
    { key: 'reason', label: 'Reason', description: 'Free-text reason given on a decision, rework or reassignment.', sample: 'Financial basis needs a signed estimate' },
    { key: 'status', label: 'Case status', description: 'Workflow status of the case after the event.', sample: 'Approved' },
    { key: 'scopedLabel', label: 'Rework scope', description: 'Section a rework request was scoped to.', sample: 'Financial basis' },
    {
        key: 'portalUrl',
        label: 'Portal link',
        description: 'Opens this case in the request prioritisation portal. Included in default email copy.',
        sample: 'https://portal.example/cases/MOS-000148'
    }
];

/**
 * Variables that actually carry a value for each notification type. Anything
 * outside this list still substitutes, but resolves to an empty string.
 */
const VARIABLES_BY_TYPE = {
    TASK_ASSIGNED: ['caseId', 'title', 'taskType', 'dueAtLabel', 'portalUrl'],
    TASK_REMINDER: ['caseId', 'title', 'taskType', 'dueAtLabel', 'portalUrl'],
    TASK_OVERDUE: ['caseId', 'title', 'taskType', 'dueAtLabel', 'portalUrl'],
    TASK_REASSIGNED: ['caseId', 'title', 'taskType', 'reason', 'portalUrl'],
    CASE_SUBMITTED: ['caseId', 'title', 'portalUrl'],
    CASE_DECIDED: ['caseId', 'title', 'status', 'reason', 'portalUrl'],
    CASE_REWORK: ['caseId', 'title', 'scopedLabel', 'reason', 'portalUrl'],
    CASE_RESUBMISSION: ['caseId', 'title', 'scopedLabel', 'reason', 'portalUrl']
};

function projectName(ctx) {
    const title = String(ctx?.title || '').trim();
    return title || ctx?.caseId || 'Request';
}

function projectLead(ctx) {
    const name = projectName(ctx);
    const caseId = String(ctx?.caseId || '').trim();
    if (!caseId || caseId === name) return name;
    return `${name} (${caseId})`;
}

const BUILTIN_FNS = {
    TASK_ASSIGNED: {
        title: (ctx) => projectName(ctx),
        body: (ctx) => withPortalLink(
            `${projectLead(ctx)} has a new ${ctx.taskType} task. Due ${ctx.dueAtLabel}.`,
            ctx
        ),
        subject: (ctx) => `[Mosaic] ${projectName(ctx)} — new ${ctx.taskType} task`
    },
    TASK_REMINDER: {
        title: (ctx) => projectName(ctx),
        body: (ctx) => withPortalLink(
            `Reminder: ${projectLead(ctx)} — the ${ctx.taskType} task is due ${ctx.dueAtLabel}.`,
            ctx
        ),
        subject: (ctx) => `[Mosaic] Reminder: ${projectName(ctx)}`
    },
    TASK_OVERDUE: {
        title: (ctx) => projectName(ctx),
        body: (ctx) => withPortalLink(
            `Overdue: ${projectLead(ctx)} — the ${ctx.taskType} task was due ${ctx.dueAtLabel}.`,
            ctx
        ),
        subject: (ctx) => `[Mosaic] Overdue: ${projectName(ctx)}`
    },
    TASK_REASSIGNED: {
        title: (ctx) => projectName(ctx),
        body: (ctx) => withPortalLink(
            `${projectLead(ctx)} — the ${ctx.taskType} task was reassigned.${ctx.reason ? ` ${ctx.reason}` : ''}`,
            ctx
        ),
        subject: (ctx) => `[Mosaic] Reassigned: ${projectName(ctx)}`
    },
    CASE_SUBMITTED: {
        title: (ctx) => projectName(ctx),
        body: (ctx) => withPortalLink(`${projectLead(ctx)} was submitted and is now in review.`, ctx),
        subject: (ctx) => `[Mosaic] Submitted: ${projectName(ctx)}`
    },
    CASE_DECIDED: {
        title: (ctx) => projectName(ctx),
        body: (ctx) => {
            const lead = projectLead(ctx);
            if (ctx.status === 'Admitted') {
                return withPortalLink(`${lead} was admitted and moved to Admitted requests.`, ctx);
            }
            if (ctx.status === 'Redirected') {
                return withPortalLink(
                    `${lead} was redirected to an existing solution.${ctx.reason ? ` ${ctx.reason}` : ''}`,
                    ctx
                );
            }
            if (ctx.status === 'Deprioritized') {
                return withPortalLink(
                    `${lead} was deprioritized and returned to the portfolio.${ctx.reason ? ` Reason: ${ctx.reason}` : ''}`,
                    ctx
                );
            }
            return withPortalLink(`${lead} was ${ctx.status}.${ctx.reason ? ` Reason: ${ctx.reason}` : ''}`, ctx);
        },
        subject: (ctx) => `[Mosaic] ${ctx.status}: ${projectName(ctx)}`
    },
    CASE_REWORK: {
        title: (ctx) => projectName(ctx),
        body: (ctx) => withPortalLink(
            `${projectLead(ctx)} needs rework${ctx.scopedLabel ? ` (${ctx.scopedLabel})` : ''}.${ctx.reason ? ` ${ctx.reason}` : ''}`,
            ctx
        ),
        subject: (ctx) => `[Mosaic] Rework: ${projectName(ctx)}`
    },
    CASE_RESUBMISSION: {
        title: (ctx) => projectName(ctx),
        body: (ctx) => withPortalLink(
            `${projectLead(ctx)} was sent back for resubmission.${ctx.scopedLabel ? ` ${ctx.scopedLabel}.` : ''}${ctx.reason ? ` ${ctx.reason}` : ''} Update the intake from the case page and resubmit.`,
            ctx
        ),
        subject: (ctx) => `[Mosaic] Resubmission requested: ${projectName(ctx)}`
    }
};

function builtinAsEditableRows(types) {
    return types.map((type) => {
        const t = BUILTIN_FNS[type];
        if (!t) {
            return {
                type,
                subject: `[Mosaic] ${type}`,
                title: type,
                body: '{{caseId}}',
                emailEnabled: true
            };
        }
        return {
            type,
            subject: t.subject(PLACEHOLDER_CTX),
            title: t.title(PLACEHOLDER_CTX),
            body: t.body(PLACEHOLDER_CTX),
            emailEnabled: true
        };
    });
}

function applyPlaceholders(template, ctx) {
    if (typeof template !== 'string') return '';
    return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
        const v = ctx[key];
        return v == null ? '' : String(v);
    });
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function isHttpUrl(url) {
    return /^https?:\/\//i.test(String(url || '').trim());
}

/**
 * Email HTML for a notification body. The portal URL is a real link when the
 * template includes {{portalUrl}}; otherwise a default link is appended.
 */
function renderNotificationEmailHtml(body, portalUrl) {
    const safeBody = escapeHtml(body || '').replace(/\n/g, '<br/>');
    const url = String(portalUrl || '').trim();
    if (!isHttpUrl(url)) return `<div>${safeBody}</div>`;

    const safeUrl = escapeHtml(url);
    const anchor = `<a href="${safeUrl}" style="color:#0f766e;font-weight:600;">Open the request prioritisation portal</a>`;
    if (safeBody.includes(safeUrl)) {
        const linked = `<a href="${safeUrl}" style="color:#0f766e;font-weight:600;">${safeUrl}</a>`;
        return `<div>${safeBody.split(safeUrl).join(linked)}</div>`;
    }
    return `<div>${safeBody}<br/><br/>${anchor}</div>`;
}

module.exports = {
    BUILTIN_FNS,
    TEMPLATE_VARIABLES,
    VARIABLES_BY_TYPE,
    PORTAL_LINK_SUFFIX,
    builtinAsEditableRows,
    applyPlaceholders,
    withPortalLink,
    renderNotificationEmailHtml
};
