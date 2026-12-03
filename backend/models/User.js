const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    firstName: { type: String, trim: true, default: '' },
    lastName: { type: String, trim: true, default: '' },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },

    // DEPRECATED — org membership now lives in UserOrganization model
    // Kept temporarily for backward compatibility during migration
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    isAdmin: { type: Boolean, default: false },
    permissions: [{
        department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department' },
        roles: [{ type: String, trim: true }]
    }],

    isSuperAdmin: { type: Boolean, default: false },

    isVerified: { type: Boolean, default: false },
    isDisabled: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },
    previousLoginAt: { type: Date, default: null },
    otp: {
        code: String,
        expiresAt: Date
    },
    resetOtp: {
        code: String,
        expiresAt: Date
    },
    passwordChangedAt: { type: Date },
    createdAt: { type: Date, default: Date.now }
});

const HIDDEN_JSON_FIELDS = ['password', 'otp', 'resetOtp'];
UserSchema.set('toJSON', {
    transform(_doc, ret) {
        for (const field of HIDDEN_JSON_FIELDS) delete ret[field];
        return ret;
    }
});

module.exports = mongoose.model('User', UserSchema);
