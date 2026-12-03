const Invite = require('../models/Invite');
const UserOrganization = require('../models/UserOrganization');
const Department = require('../models/Department');
const Role = require('../models/Role');
const { ensureGovernanceConfigForOrganization } = require('./governanceConfigService');
const { recordAudit } = require('./auditLogger');
const { AUDIT_ACTIONS } = require('../utils/auditActions');
const { logger } = require('../lib/logger');

const DEFAULT_ROLE_KEY = 'Requester';

const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

const getActiveRolesForOrganization = async (organizationId) => {
    await ensureGovernanceConfigForOrganization(organizationId);
    return Role.find({ organization: organizationId, isActive: true }, 'key capabilities').lean();
};

const resolveFallbackRoleKey = (roles) => {
    const requester = roles.find((role) => (role.capabilities || []).includes('projects.submit'));
    if (requester) return requester.key;
    return roles[0]?.key || null;
};

const resolveAssignedRoles = async (organizationId, invite) => {
    const orgRoles = await getActiveRolesForOrganization(organizationId);
    if (orgRoles.length === 0) return [];
    const allowedRoleKeys = new Set(orgRoles.map((role) => role.key));
    const requested = Array.isArray(invite?.roles) && invite.roles.length
        ? invite.roles
        : (invite?.role ? [invite.role] : []);
    const assigned = Array.from(new Set(
        requested
            .map((role) => (typeof role === 'string' ? role.trim() : ''))
            .filter((role) => allowedRoleKeys.has(role))
    ));
    if (assigned.length) return assigned;
    const fallback = resolveFallbackRoleKey(orgRoles);
    return fallback ? [fallback] : [];
};

const resolveInviteDepartment = async (organizationId, departmentId) => {
    if (departmentId) {
        const department = await Department.findOne({ _id: departmentId, organization: organizationId });
        if (department) return department;
    }

    let generalDepartment = await Department.findOne({ name: 'General', organization: organizationId });
    if (!generalDepartment) {
        generalDepartment = await Department.create({
            name: 'General',
            description: 'Default',
            organization: organizationId
        });
    }
    return generalDepartment;
};

const isDefaultOnlyRoles = (roles) => {
    const normalized = (roles || []).map((role) => String(role).trim()).filter(Boolean);
    return normalized.length === 0 || (normalized.length === 1 && normalized[0] === DEFAULT_ROLE_KEY);
};

/**
 * Creates or updates membership from an invite and marks the invite accepted.
 * Replaces leftover default Requester membership so the invited role is authoritative.
 */
const applyInviteToUser = async (user, invite, options = {}) => {
    const organizationId = invite.organization?._id || invite.organization;
    const assignedRoles = await resolveAssignedRoles(organizationId, invite);
    const department = await resolveInviteDepartment(organizationId, invite.department);
    const userId = user._id || user;

    let membership = await UserOrganization.findOne({
        user: userId,
        organization: organizationId
    });

    if (membership) {
        if (invite.isAdmin && !membership.isAdmin) {
            membership.isAdmin = true;
        }

        const departmentId = department._id.toString();
        const nextPermissions = [];
        let appliedToDepartment = false;

        (membership.permissions || []).forEach((permission) => {
            const permissionDepartmentId = String(permission.department);
            if (permissionDepartmentId === departmentId) {
                permission.roles = assignedRoles;
                nextPermissions.push(permission);
                appliedToDepartment = true;
                return;
            }

            // Drop leftover default-org Requester rows when the invite assigns a real role.
            if (
                assignedRoles.some((role) => role !== DEFAULT_ROLE_KEY)
                && isDefaultOnlyRoles(permission.roles)
            ) {
                return;
            }
            nextPermissions.push(permission);
        });

        if (!appliedToDepartment) {
            nextPermissions.push({
                department: department._id,
                roles: assignedRoles
            });
        }

        membership.permissions = nextPermissions;
        await membership.save();
    } else {
        membership = await UserOrganization.create({
            user: userId,
            organization: organizationId,
            isAdmin: invite.isAdmin || false,
            permissions: assignedRoles.length
                ? [{ department: department._id, roles: assignedRoles }]
                : []
        });
    }

    invite.status = 'accepted';
    invite.acceptedAt = new Date();
    await invite.save();

    if (!options.skipAudit) {
        const organizationName = invite.organization?.name || '';
        recordAudit({
            req: options.req,
            actor: {
                user: userId,
                email: user.email || '',
                username: user.username || '',
                isSuperAdmin: user.isSuperAdmin === true
            },
            action: AUDIT_ACTIONS.INVITE_ACCEPTED,
            organization: organizationId,
            organizationName,
            target: { type: 'Organization', id: organizationId, label: organizationName },
            description: `${user.email || 'User'} joined ${organizationName || 'an organization'} via invite`,
            metadata: {
                role: assignedRoles[0] || '',
                roles: assignedRoles,
                isAdmin: invite.isAdmin === true,
                autoAccepted: options.autoAccepted === true
            }
        });
    }

    return { membership, assignedRole: assignedRoles[0] || null, assignedRoles };
};

/**
 * Auto-accepts every pending, unexpired invite for this user's email.
 * Called on login and session bootstrap so invitees never need a second accept step.
 */
const applyPendingInvitesForUser = async (user) => {
    if (!user?._id || !user.email) return [];

    const invites = await Invite.find({
        email: normalizeEmail(user.email),
        status: 'pending',
        expiresAt: { $gt: new Date() }
    })
        .populate('organization', 'name slug')
        .sort({ createdAt: 1 });

    const applied = [];
    for (const invite of invites) {
        try {
            await applyInviteToUser(user, invite, { autoAccepted: true });
            applied.push(invite);
            logger.info(
                { userId: user._id, inviteId: invite._id, roles: invite.roles?.length ? invite.roles : [invite.role] },
                'Auto-applied pending invite'
            );
        } catch (error) {
            logger.error(
                { err: error, userId: user._id, inviteId: invite._id },
                'Failed to auto-apply pending invite'
            );
        }
    }

    return applied;
};

module.exports = {
    applyInviteToUser,
    applyPendingInvitesForUser,
    getActiveRolesForOrganization,
    resolveFallbackRoleKey
};
