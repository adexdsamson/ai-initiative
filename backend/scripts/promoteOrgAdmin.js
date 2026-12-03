/**
 * Restore Global Admin for an existing user by email.
 *
 * Usage:
 *   node scripts/promoteOrgAdmin.js user@company.com
 *   node scripts/promoteOrgAdmin.js --all-orgs user@company.com
 *   PROMOTE_ADMIN_EMAIL=user@company.com PROMOTE_ALL_ORGS=true node scripts/promoteOrgAdmin.js
 *
 * Flags:
 *   --all-orgs   Upgrade Global Admin on every organization the user already belongs to (no new memberships)
 */

const mongoose = require('mongoose');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const env = process.env.NODE_ENV || 'development';
require('dotenv').config({ path: path.join(__dirname, '..', `.env.${env}`) });

const { promoteOrgAdminByEmail } = require('../services/defaultOrganizationService');

/**
 * Neutralize data before writing it to logs.
 * Replaces CR/LF and other control characters so values cannot forge extra log lines.
 */
function sanitizeForLog(value) {
    return String(value === undefined || value === null ? '' : value)
        .replace(/\r\n/g, ' ')
        .replace(/\n/g, ' ')
        .replace(/\r/g, ' ')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001F\u007F]/g, ' ');
}

function parseArgs(argv) {
    const allOrganizations = argv.includes('--all-orgs')
        || String(process.env.PROMOTE_ALL_ORGS || '').trim().toLowerCase() === 'true';
    const email = argv.find((arg) => !arg.startsWith('--'))
        || process.env.PROMOTE_ADMIN_EMAIL
        || '';

    return { email: email.trim(), allOrganizations };
}

async function run() {
    const { email, allOrganizations } = parseArgs(process.argv.slice(2));

    if (!email) {
        console.error('Usage: node scripts/promoteOrgAdmin.js [--all-orgs] <email>');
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
        const result = await promoteOrgAdminByEmail(email, { allOrganizations });

        // Only fixed text, yes/no flags and counts are printed. User and organization
        // details (email, names) are intentionally never written to the console.
        console.log('User promoted to Global Admin.');
        console.log('Scope:', allOrganizations ? 'all existing memberships' : 'default organization only');

        if (result.allOrganizations) {
            const entries = Array.isArray(result.results) ? result.results : [];
            const upgradedCount = entries.filter((entry) => entry.updated === true).length;
            console.log('Organizations processed:', entries.length);
            console.log('Organizations upgraded to Global Admin:', upgradedCount);
            console.log('Organizations already Global Admin:', entries.length - upgradedCount);
            return;
        }

        console.log('Default organization updated.');
        console.log('Membership created:', result.membershipCreated === true ? 'yes' : 'no');
    } finally {
        await mongoose.connection.close();
    }
}

const FAILURE_MESSAGES = {
    EMAIL_REQUIRED: 'an email address is required',
    USER_NOT_FOUND: 'no user exists with that email',
    NO_MEMBERSHIPS: 'the user has no organization memberships to promote'
};

run().catch((error) => {
    // Only fixed messages are printed; the free-text error message is never logged.
    const known = error && FAILURE_MESSAGES[error.code];
    console.error('promoteOrgAdmin failed:', known || sanitizeForLog(error && error.name ? error.name : 'Error'));
    process.exit(1);
});
