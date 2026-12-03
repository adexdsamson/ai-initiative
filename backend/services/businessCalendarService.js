/**
 * Loads and updates the per-org business calendar used for SLA maths.
 */

const BusinessCalendar = require('../models/BusinessCalendar');
const {
    DEFAULT_CALENDAR,
    DEFAULT_TZ,
    SUPPORTED_TIMEZONES,
    getZonedParts,
    isValidTimezone,
    isWorkingDay,
    isIntakeFrozen
} = require('./businessCalendar');
const { sanitizePlainText } = require('../utils/sanitizeInitiativeForm');

function toPlainCalendar(doc) {
    if (!doc) {
        return {
            ...DEFAULT_CALENDAR,
            timezone: DEFAULT_TZ,
            reminderLeadHours: 2,
            holidays: [],
            freezeFrom: '',
            freezeTo: ''
        };
    }
    const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    return {
        timezone: plain.timezone || DEFAULT_TZ,
        workingDays: Array.isArray(plain.workingDays) && plain.workingDays.length
            ? plain.workingDays
            : DEFAULT_CALENDAR.workingDays,
        startHour: plain.startHour ?? DEFAULT_CALENDAR.startHour,
        endHour: plain.endHour ?? DEFAULT_CALENDAR.endHour,
        holidays: Array.isArray(plain.holidays) ? plain.holidays : [],
        reminderLeadHours: plain.reminderLeadHours ?? 2,
        freezeFrom: typeof plain.freezeFrom === 'string' ? plain.freezeFrom : '',
        freezeTo: typeof plain.freezeTo === 'string' ? plain.freezeTo : ''
    };
}

async function ensureBusinessCalendar(organizationId, userId = null) {
    let doc = await BusinessCalendar.findOne({ organization: organizationId });
    if (doc) return doc;

    try {
        doc = await BusinessCalendar.create({
            organization: organizationId,
            timezone: DEFAULT_TZ,
            workingDays: [...DEFAULT_CALENDAR.workingDays],
            startHour: DEFAULT_CALENDAR.startHour,
            endHour: DEFAULT_CALENDAR.endHour,
            holidays: [],
            reminderLeadHours: 2,
            updatedBy: userId || undefined
        });
    } catch (err) {
        if (err?.code === 11000) {
            return BusinessCalendar.findOne({ organization: organizationId });
        }
        throw err;
    }
    return doc;
}

async function getCalendarForOrg(organizationId) {
    const doc = await ensureBusinessCalendar(organizationId);
    return toPlainCalendar(doc);
}

function sanitizeHolidays(raw) {
    if (!Array.isArray(raw)) return null;
    const out = [];
    const seen = new Set();
    for (const item of raw.slice(0, 366)) {
        const s = typeof item === 'string' ? item.trim() : '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) continue;
        if (seen.has(s)) continue;
        seen.add(s);
        out.push(s);
    }
    return out.sort();
}

function sanitizeWorkingDays(raw) {
    if (!Array.isArray(raw)) return null;
    const days = raw
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    const unique = Array.from(new Set(days)).sort((a, b) => a - b);
    return unique.length ? unique : null;
}

function sanitizeFreezeDate(raw) {
    if (raw == null) return '';
    const s = String(raw).trim();
    if (!s) return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const err = new Error('Freeze dates must be YYYY-MM-DD');
        err.status = 400;
        throw err;
    }
    return s;
}

/**
 * Apply an admin patch. Returns the saved document.
 */
async function updateBusinessCalendar(organizationId, payload, userId) {
    const doc = await ensureBusinessCalendar(organizationId, userId);
    if (typeof payload?.timezone === 'string') {
        const timezone = sanitizePlainText(payload.timezone, 64) || DEFAULT_TZ;
        // A calendar already on another valid zone may keep it while other settings are
        // edited, but a new choice must come from the supported list.
        const unchanged = timezone === doc.timezone && isValidTimezone(timezone);
        if (!unchanged && !SUPPORTED_TIMEZONES.includes(timezone)) {
            const err = new Error(`timezone must be one of: ${SUPPORTED_TIMEZONES.join(', ')}`);
            err.status = 400;
            throw err;
        }
        doc.timezone = timezone;
    }
    const days = sanitizeWorkingDays(payload?.workingDays);
    if (days) doc.workingDays = days;
    if (payload?.startHour !== undefined) {
        const h = Number(payload.startHour);
        if (!Number.isInteger(h) || h < 0 || h > 23) {
            const err = new Error('startHour must be an integer 0–23');
            err.status = 400;
            throw err;
        }
        doc.startHour = h;
    }
    if (payload?.endHour !== undefined) {
        const h = Number(payload.endHour);
        if (!Number.isInteger(h) || h < 1 || h > 24) {
            const err = new Error('endHour must be an integer 1–24');
            err.status = 400;
            throw err;
        }
        doc.endHour = h;
    }
    if (doc.endHour <= doc.startHour) {
        const err = new Error('endHour must be greater than startHour');
        err.status = 400;
        throw err;
    }
    if (payload?.holidays !== undefined) {
        const holidays = sanitizeHolidays(payload.holidays);
        if (holidays === null) {
            const err = new Error('holidays must be an array of YYYY-MM-DD strings');
            err.status = 400;
            throw err;
        }
        doc.holidays = holidays;
    }
    if (payload?.reminderLeadHours !== undefined) {
        const lead = Number(payload.reminderLeadHours);
        if (!Number.isFinite(lead) || lead < 0.5 || lead > 48) {
            const err = new Error('reminderLeadHours must be between 0.5 and 48');
            err.status = 400;
            throw err;
        }
        doc.reminderLeadHours = lead;
    }
    if (payload?.freezeFrom !== undefined || payload?.freezeTo !== undefined) {
        const freezeFrom = sanitizeFreezeDate(
            payload?.freezeFrom !== undefined ? payload.freezeFrom : doc.freezeFrom
        );
        const freezeTo = sanitizeFreezeDate(
            payload?.freezeTo !== undefined ? payload.freezeTo : doc.freezeTo
        );
        if ((freezeFrom && !freezeTo) || (!freezeFrom && freezeTo)) {
            const err = new Error('Set both freeze start and end dates, or clear both.');
            err.status = 400;
            throw err;
        }
        if (freezeFrom && freezeTo && freezeFrom > freezeTo) {
            const err = new Error('Freeze start must be on or before freeze end.');
            err.status = 400;
            throw err;
        }
        doc.freezeFrom = freezeFrom;
        doc.freezeTo = freezeTo;
        doc.markModified('freezeFrom');
        doc.markModified('freezeTo');
    }
    doc.updatedBy = userId || doc.updatedBy;
    await doc.save();
    return doc;
}

function isWithinWorkingHours(date, calendar) {
    if (!isWorkingDay(date, calendar)) return false;
    const parts = getZonedParts(date, calendar.timezone);
    const hour = parts.hour + parts.minute / 60;
    const start = calendar.startHour ?? 8;
    const end = calendar.endHour ?? 17;
    return hour >= start && hour < end;
}

/**
 * Classify SLA state from dueAt and calendar reminder lead.
 * @returns {'ok'|'due'|'overdue'}
 */
function computeSlaStatus(dueAt, now = new Date(), reminderLeadHours = 2) {
    const due = dueAt instanceof Date ? dueAt : new Date(dueAt);
    if (Number.isNaN(due.getTime())) return 'ok';
    const ms = due.getTime() - now.getTime();
    if (ms < 0) return 'overdue';
    const leadMs = Math.max(0.5, Number(reminderLeadHours) || 2) * 3_600_000;
    if (ms <= leadMs) return 'due';
    return 'ok';
}

module.exports = {
    ensureBusinessCalendar,
    getCalendarForOrg,
    updateBusinessCalendar,
    toPlainCalendar,
    isWithinWorkingHours,
    isIntakeFrozen,
    computeSlaStatus,
    sanitizeHolidays,
    sanitizeWorkingDays,
    SUPPORTED_TIMEZONES
};
