/**
 * Promote an existing user to platform Superadmin.
 *
 * Usage:
 *   node scripts/promoteSuperAdmin.js user@company.com
 *   PROMOTE_SUPERADMIN_EMAIL=user@company.com node scripts/promoteSuperAdmin.js
 *
 * Notes:
 * - The user must already exist and be verified (register + verify OTP first).
 * - Superadmin grants full admin access in every org and sole authority to create/remove Global Admins.
 * - Superadmin status can only be revoked directly in the database.
 */

const mongoose = require('mongoose');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const env = process.env.NODE_ENV || 'development';
require('dotenv').config({ path: path.join(__dirname, '..', `.env.${env}`) });

const { promoteSuperAdminByEmail } = require('../utils/superAdmin');

function parseEmail(argv) {
    return (
        argv.find((arg) => !arg.startsWith('--'))
        || process.env.PROMOTE_SUPERADMIN_EMAIL
        || ''
    ).trim();
}

async function run() {
    const email = parseEmail(process.argv.slice(2));

    if (!email) {
        console.error('Usage: node scripts/promoteSuperAdmin.js <email>');
        console.error('   or: PROMOTE_SUPERADMIN_EMAIL=user@company.com node scripts/promoteSuperAdmin.js');
        process.exit(1);
    }
    // Strict allow-list validation: rejects whitespace, CR/LF and control characters.
    if (!/^[^\s@<>"'`\\]+@[^\s@<>"'`\\]+\.[^\s@<>"'`\\]+$/.test(email) || email.length > 254) {
        console.error('A valid email address is required');
        process.exit(1);
    }
    if (!process.env.MONGO_URI) {
        console.error('MONGO_URI is required');
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGO_URI);

    try {
        const result = await promoteSuperAdminByEmail(email);

        // Only fixed status text is printed. User details (email, username) are
        // intentionally never written to the console.
        if (result.alreadySuperAdmin) {
            console.log('Status: already a Superadmin (no changes made)');
        } else {
            console.log('Status: promoted to Superadmin');
            console.log('Next step: log out and back in to refresh the session.');
        }
    } finally {
        await mongoose.connection.close();
    }
}

const FAILURE_MESSAGES = {
    EMAIL_REQUIRED: 'an email address is required',
    USER_NOT_FOUND: 'no user exists with that email (register and verify first)'
};

run().catch((error) => {
    // Only fixed messages are printed; the free-text error message is never logged.
    const known = error && FAILURE_MESSAGES[error.code];
    const errorName = String(error && error.name ? error.name : 'Error').replace(/[^A-Za-z0-9_]/g, '');
    console.error('promoteSuperAdmin failed:', known || errorName || 'Error');
    process.exit(1);
});
