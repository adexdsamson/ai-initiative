const User = require('../models/User');

const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

const loadSuperAdminFlag = async (userId) => {
    if (!userId) return false;
    const user = await User.findById(userId, 'isSuperAdmin').lean();
    return user?.isSuperAdmin === true;
};

const resolveAdminAccess = (membershipIsAdmin, isSuperAdmin) => {
    return isSuperAdmin === true || membershipIsAdmin === true;
};

const promoteSuperAdminByEmail = async (email) => {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
        throw Object.assign(new Error('Email is required'), { code: 'EMAIL_REQUIRED' });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
        throw Object.assign(new Error('User not found'), { code: 'USER_NOT_FOUND' });
    }

    if (user.isSuperAdmin) {
        return { user, alreadySuperAdmin: true };
    }

    user.isSuperAdmin = true;
    await user.save();

    return { user, alreadySuperAdmin: false };
};

module.exports = {
    loadSuperAdminFlag,
    resolveAdminAccess,
    promoteSuperAdminByEmail
};
