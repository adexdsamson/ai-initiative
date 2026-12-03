const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const Organization = require('../models/Organization');
const Department = require('../models/Department');
const User = require('../models/User');
const UserOrganization = require('../models/UserOrganization');
const { ensureGovernanceConfigForOrganization } = require('./governanceConfigService');
const { logger } = require('../lib/logger');

const DEFAULT_MEMBER_ROLES = ['Requester'];

const slugFromName = (name) => {
    if (!name || typeof name !== 'string') return '';
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
};

const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

const getDefaultOrgName = () => (process.env.DEFAULT_ORG_NAME || 'Sterling Bank').trim();

/**
 * Ensures the configured default organization exists with governance config and a General department.
 * Slug is always derived from DEFAULT_ORG_NAME (no separate slug env).
 */
async function ensureDefaultOrganization() {
    const name = getDefaultOrgName();
    const slug = slugFromName(name);

    if (!name || !slug) {
        throw new Error('DEFAULT_ORG_NAME must resolve to a non-empty organization name');
    }

    let organization = await Organization.findOne({ slug });
    if (!organization) {
        organization = await Organization.findOne({ name });
    }
    if (!organization) {
        organization = await Organization.create({ name, slug });
        logger.info({ orgId: organization._id, name, slug }, 'Created default organization');
    }

    await ensureGovernanceConfigForOrganization(organization._id);

    let generalDepartment = await Department.findOne({ name: 'General', organization: organization._id });
    if (!generalDepartment) {
        generalDepartment = await Department.create({
            name: 'General',
            description: 'Default department',
            organization: organization._id
        });
        logger.info(
            { orgId: organization._id, departmentId: generalDepartment._id },
            'Created General department for default organization'
        );
    }

    return { organization, generalDepartment };
}

/**
 * Idempotently adds a user to the default organization (or a specific org) with department roles.
 */
async function ensureUserOrganizationMembership(userId, options = {}) {
    const {
        isAdmin = false,
        roles = DEFAULT_MEMBER_ROLES,
        organizationId = null
    } = options;

    let organization;
    let generalDepartment;

    if (organizationId) {
        organization = await Organization.findById(organizationId);
        if (!organization) {
            throw new Error('Organization not found');
        }
        await ensureGovernanceConfigForOrganization(organization._id);
        generalDepartment = await Department.findOne({ name: 'General', organization: organization._id });
        if (!generalDepartment) {
            generalDepartment = await Department.create({
                name: 'General',
                description: 'Default department',
                organization: organization._id
            });
        }
    } else {
        ({ organization, generalDepartment } = await ensureDefaultOrganization());
    }

    const normalizedRoles = Array.isArray(roles) && roles.length > 0 ? roles : DEFAULT_MEMBER_ROLES;

    let membership = await UserOrganization.findOne({
        user: userId,
        organization: organization._id
    });

    if (membership) {
        let changed = false;

        if (isAdmin && !membership.isAdmin) {
            membership.isAdmin = true;
            changed = true;
        }

        const generalDeptId = generalDepartment._id.toString();
        const generalPermission = (membership.permissions || []).find(
            (permission) => String(permission.department) === generalDeptId
        );

        if (generalPermission) {
            const mergedRoles = Array.from(new Set([...(generalPermission.roles || []), ...normalizedRoles]));
            if (mergedRoles.length !== (generalPermission.roles || []).length) {
                generalPermission.roles = mergedRoles;
                changed = true;
            }
        } else {
            membership.permissions = [
                ...(membership.permissions || []),
                { department: generalDepartment._id, roles: normalizedRoles }
            ];
            changed = true;
        }

        if (changed) {
            await membership.save();
        }

        return { membership, created: false, organization, generalDepartment };
    }

    membership = await UserOrganization.create({
        user: userId,
        organization: organization._id,
        isAdmin,
        permissions: [{ department: generalDepartment._id, roles: normalizedRoles }]
    });

    return { membership, created: true, organization, generalDepartment };
}

/**
 * Ensures the user belongs to the default organization (idempotent).
 * Called on every successful login before the session is issued.
 * Does not change roles on an existing membership — pending invites own that path.
 */
async function ensureUserInDefaultOrganization(userId) {
    const { organization, generalDepartment } = await ensureDefaultOrganization();
    const existing = await UserOrganization.findOne({
        user: userId,
        organization: organization._id
    });

    if (existing) {
        return { membership: existing, created: false, organization, generalDepartment };
    }

    const result = await ensureUserOrganizationMembership(userId, {
        isAdmin: false,
        roles: DEFAULT_MEMBER_ROLES
    });

    if (result.created) {
        logger.info(
            { userId, orgId: result.organization._id },
            'Added user to default organization'
        );
    }

    return result;
}

/**
 * Creates or promotes the configured org admin (CLI / ops use only — not exposed via HTTP).
 */
async function ensureOrgAdminUser(overrides = {}) {
    const email = normalizeEmail(overrides.email || process.env.SEED_ADMIN_EMAIL);
    if (!email) {
        throw new Error('SEED_ADMIN_EMAIL is required');
    }

    const password = overrides.password ?? process.env.SEED_ADMIN_PASSWORD ?? null;
    const username = (overrides.username || process.env.SEED_ADMIN_USERNAME || email.split('@')[0] || 'admin').trim();
    const firstName = (overrides.firstName || process.env.SEED_ADMIN_FIRST_NAME || '').trim();
    const lastName = (overrides.lastName || process.env.SEED_ADMIN_LAST_NAME || '').trim();
    const adminRoles = (overrides.roles || process.env.SEED_ADMIN_ROLES || 'ExecutiveApprover')
        .split(',')
        .map((role) => role.trim())
        .filter(Boolean);

    const { organization } = await ensureDefaultOrganization();

    let user = await User.findOne({ email });
    const createdUser = !user;

    if (!user) {
        const passwordToHash = password || crypto.randomBytes(32).toString('hex');
        const hashedPassword = await bcrypt.hash(passwordToHash, 10);
        user = await User.create({
            username,
            firstName,
            lastName,
            email,
            password: hashedPassword,
            isVerified: true
        });
    }

    const { membership, created: createdMembership } = await ensureUserOrganizationMembership(user._id, {
        isAdmin: true,
        roles: adminRoles.length > 0 ? adminRoles : ['ExecutiveApprover']
    });

    if (!membership.isAdmin) {
        membership.isAdmin = true;
        await membership.save();
    }

    return {
        user,
        organization,
        createdUser,
        createdMembership,
        email,
        passwordSet: Boolean(password),
        loginHint: password
            ? 'Sign in with email + SEED_ADMIN_PASSWORD (local password login).'
            : 'Sign in via AD (or set SEED_ADMIN_PASSWORD to enable password login).'
    };
}

const getAdminRoles = () => (process.env.SEED_ADMIN_ROLES || 'ExecutiveApprover')
    .split(',')
    .map((role) => role.trim())
    .filter(Boolean);

const promoteMembershipToAdmin = async (userId, organizationId) => {
    const adminRoles = getAdminRoles();
    const roles = adminRoles.length > 0 ? adminRoles : ['ExecutiveApprover'];

    const { membership, organization, created } = await ensureUserOrganizationMembership(userId, {
        isAdmin: true,
        roles,
        organizationId
    });

    if (!membership.isAdmin) {
        membership.isAdmin = true;
        await membership.save();
    }

    return { organization, membership, membershipCreated: created };
};

const upgradeExistingMembershipToAdmin = async (membership) => {
    const adminRoles = getAdminRoles();
    const roles = adminRoles.length > 0 ? adminRoles : ['ExecutiveApprover'];
    const organization = membership.organization;
    const orgId = organization._id || organization;

    await ensureGovernanceConfigForOrganization(orgId);

    let generalDepartment = await Department.findOne({ name: 'General', organization: orgId });
    if (!generalDepartment) {
        generalDepartment = await Department.create({
            name: 'General',
            description: 'Default department',
            organization: orgId
        });
    }

    let changed = false;

    if (!membership.isAdmin) {
        membership.isAdmin = true;
        changed = true;
    }

    const generalDeptId = generalDepartment._id.toString();
    const generalPermission = (membership.permissions || []).find(
        (permission) => String(permission.department) === generalDeptId
    );

    if (generalPermission) {
        const mergedRoles = Array.from(new Set([...(generalPermission.roles || []), ...roles]));
        if (mergedRoles.length !== (generalPermission.roles || []).length) {
            generalPermission.roles = mergedRoles;
            changed = true;
        }
    } else {
        membership.permissions = [
            ...(membership.permissions || []),
            { department: generalDepartment._id, roles }
        ];
        changed = true;
    }

    if (changed) {
        await membership.save();
    }

    return { organization, membership, membershipCreated: false, updated: changed };
};

/**
 * Promotes an existing user to Global Admin (CLI recovery).
 * @param {string} email
 * @param {{ allOrganizations?: boolean }} [options] — default org only, or upgrade every existing membership when true
 */
async function promoteOrgAdminByEmail(email, options = {}) {
    const { allOrganizations = false } = options;
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
        throw Object.assign(new Error('A valid email is required'), { code: 'EMAIL_REQUIRED' });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
        throw Object.assign(new Error('User not found'), { code: 'USER_NOT_FOUND' });
    }

    if (allOrganizations) {
        const memberships = await UserOrganization.find({ user: user._id })
            .populate('organization', 'name slug');

        if (memberships.length === 0) {
            throw Object.assign(
                new Error('User has no organization memberships to promote'),
                { code: 'NO_MEMBERSHIPS' }
            );
        }

        const results = [];
        for (const membership of memberships) {
            results.push(await upgradeExistingMembershipToAdmin(membership));
        }

        return { user, allOrganizations: true, results };
    }

    const entry = await promoteMembershipToAdmin(user._id, null);

    return {
        user,
        allOrganizations: false,
        organization: entry.organization,
        membership: entry.membership,
        membershipCreated: entry.membershipCreated
    };
}

module.exports = {
    ensureDefaultOrganization,
    ensureOrgAdminUser,
    ensureUserInDefaultOrganization,
    ensureUserOrganizationMembership,
    getDefaultOrgName,
    promoteOrgAdminByEmail,
    slugFromName
};
