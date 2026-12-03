const { hasAnyCapability, getDepartmentsForCapabilities } = require('./access');

/**
 * Row-level case visibility for list/analytics (mirrors listCases scoping).
 *
 * @param {object} user — req.user with permissions / roleCatalog / isAdmin
 * @param {string|object} organizationId
 * @param {{ mineOnly?: boolean }} [options]
 * @returns {{ filter: object, scope: 'own'|'department'|'org' }}
 */
function buildCaseVisibilityFilter(user, organizationId, options = {}) {
    const filter = { organization: organizationId };
    const catalog = user?.roleCatalog || {};
    const mineOnly = Boolean(options.mineOnly);

    if (mineOnly) {
        filter.requester = user.id;
        return { filter, scope: 'own' };
    }

    if (user?.isAdmin || user?.isSuperAdmin) {
        return { filter, scope: 'org' };
    }

    const canViewOrgCases = hasAnyCapability(user, ['cases.view'], null, catalog);
    if (!canViewOrgCases) {
        filter.requester = user.id;
        return { filter, scope: 'own' };
    }

    const depts = getDepartmentsForCapabilities(user, ['cases.view'], catalog);
    if (depts.length > 0) {
        filter.$or = [
            { requester: user.id },
            { department: { $in: depts } }
        ];
        return { filter, scope: 'department' };
    }

    filter.requester = user.id;
    return { filter, scope: 'own' };
}

module.exports = { buildCaseVisibilityFilter };
