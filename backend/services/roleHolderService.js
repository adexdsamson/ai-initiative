/**
 * Resolve users who hold a given role key in an organisation (optionally scoped to a department).
 */

const User = require('../models/User');
const UserOrganization = require('../models/UserOrganization');
const { roleMatches } = require('../utils/access');

function membershipHoldsRole(membership, roleKey, departmentId = null) {
    return roleMatches(
        { isAdmin: false, permissions: membership?.permissions || [] },
        [roleKey],
        departmentId
    );
}

async function findRoleHolders(organizationId, roleKey, departmentId = null) {
    if (!roleKey) return [];

    const memberships = await UserOrganization.find({ organization: organizationId })
        .select('user isAdmin permissions')
        .lean();

    const matchedIds = [];
    for (const membership of memberships) {
        // Organisation admin can still act on a task, but a notification goes
        // only to people who actually hold the role. Otherwise a Financial
        // Validator who is also an admin is notified for every task, including
        // Solution Clearance.
        if (membershipHoldsRole(membership, roleKey, departmentId)) {
            matchedIds.push(membership.user);
        }
    }

    if (!matchedIds.length) return [];

    return User.find({ _id: { $in: matchedIds } })
        .select('_id email username firstName lastName')
        .lean();
}

async function findUserById(userId) {
    if (!userId) return null;
    return User.findById(userId).select('_id email username firstName lastName').lean();
}

/**
 * Recipients for a task: named assignee, else all holders of requiredRoleKey.
 * Used for SLA reminders/overdue and rework — not for newly opened unassigned tasks.
 */
async function resolveTaskRecipients(task, caseDoc) {
    if (task.assignee) {
        const user = await findUserById(task.assignee);
        return user ? [user] : [];
    }
    return findRoleHolders(
        task.organization || caseDoc.organization,
        task.requiredRoleKey,
        caseDoc.department || null
    );
}

module.exports = {
    membershipHoldsRole,
    findRoleHolders,
    findUserById,
    resolveTaskRecipients
};
