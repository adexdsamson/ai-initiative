/**
 * Business-calendar due-date maths for SLAs.
 * Pure functions; calendar config is passed in (DB-backed later).
 */

const DEFAULT_TZ = 'Africa/Lagos';

/**
 * Timezones an admin may select for the business calendar. Add entries here (and the
 * matching option in the frontend CalendarSection) to support more regions.
 */
const SUPPORTED_TIMEZONES = Object.freeze([DEFAULT_TZ]);

const DEFAULT_CALENDAR = Object.freeze({
    timezone: DEFAULT_TZ,
    workingDays: [1, 2, 3, 4, 5],
    startHour: 8,
    endHour: 17,
    holidays: []
});

/**
 * All wall-clock reasoning (weekday, hour, holiday date, workday start/end) is done
 * in the calendar's IANA timezone, never the host's. Dates passed in and returned
 * are plain instants, so they are unaffected by where the server happens to run.
 */

const formatterCache = new Map();

function isValidTimezone(timezone) {
    if (typeof timezone !== 'string' || !timezone.trim()) return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: timezone });
        return true;
    } catch {
        return false;
    }
}

function resolveTimezone(timezone) {
    return isValidTimezone(timezone) ? timezone.trim() : DEFAULT_TZ;
}

function getFormatter(timezone) {
    let formatter = formatterCache.get(timezone);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat('en-US', {
            timeZone: timezone,
            hourCycle: 'h23',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        });
        formatterCache.set(timezone, formatter);
    }
    return formatter;
}

/**
 * Wall-clock parts of an instant in the given timezone.
 * weekday: 0 = Sunday … 6 = Saturday.
 */
function getZonedParts(date, timezone) {
    const tz = resolveTimezone(timezone);
    const bag = {};
    for (const part of getFormatter(tz).formatToParts(date)) {
        if (part.type !== 'literal') bag[part.type] = Number(part.value);
    }
    const hour = bag.hour === 24 ? 0 : bag.hour;
    return {
        year: bag.year,
        month: bag.month,
        day: bag.day,
        hour,
        minute: bag.minute,
        second: bag.second,
        weekday: new Date(Date.UTC(bag.year, bag.month - 1, bag.day)).getUTCDay()
    };
}

function zonedOffsetMs(instantMs, timezone) {
    const p = getZonedParts(new Date(instantMs), timezone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return asUtc - Math.floor(instantMs / 1000) * 1000;
}

/**
 * The instant at which the wall clock in `timezone` reads the given date/time.
 * Day/hour overflow is normalised (e.g. day + 1, hour 24).
 */
function zonedWallTimeToDate(year, month, day, hour, minute, timezone) {
    const tz = resolveTimezone(timezone);
    const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
    let result = wallAsUtc - zonedOffsetMs(wallAsUtc, tz);
    const corrected = wallAsUtc - zonedOffsetMs(result, tz);
    if (corrected !== result) result = corrected; // crossed a DST boundary
    return new Date(result);
}

function toDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Calendar date as YYYY-MM-DD in the org timezone.
 * Falls back to the default timezone if the configured name is invalid.
 */
function calendarDateKey(date, timezone) {
    const p = getZonedParts(date, timezone);
    return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function isHoliday(date, calendar) {
    const holidays = calendar?.holidays;
    if (!Array.isArray(holidays) || holidays.length === 0) return false;
    return holidays.includes(calendarDateKey(date, calendar.timezone));
}

function isWorkingDay(date, calendar) {
    const days = calendar.workingDays || DEFAULT_CALENDAR.workingDays;
    const { weekday } = getZonedParts(date, calendar.timezone);
    return days.includes(weekday) && !isHoliday(date, calendar);
}

/**
 * Inclusive freeze window. Both freezeFrom and freezeTo must be set.
 */
function isIntakeFrozen(calendar, now = new Date()) {
    const from = typeof calendar?.freezeFrom === 'string' ? calendar.freezeFrom.trim() : '';
    const to = typeof calendar?.freezeTo === 'string' ? calendar.freezeTo.trim() : '';
    if (!from || !to) return false;
    const today = calendarDateKey(now, calendar.timezone);
    return today >= from && today <= to;
}

/** Next calendar day, at `hour`:00 in the calendar timezone. */
function wallTimeOnDay(parts, dayOffset, hour, timezone) {
    return zonedWallTimeToDate(parts.year, parts.month, parts.day + dayOffset, hour, 0, timezone);
}

function normaliseToWorkingTime(date, calendar) {
    const startHour = calendar.startHour ?? DEFAULT_CALENDAR.startHour;
    const endHour = calendar.endHour ?? DEFAULT_CALENDAR.endHour;
    const timezone = resolveTimezone(calendar.timezone);
    let cursor = new Date(date.getTime());

    for (let guard = 0; guard < 400; guard += 1) {
        const parts = getZonedParts(cursor, timezone);
        if (!isWorkingDay(cursor, calendar)) {
            cursor = wallTimeOnDay(parts, 1, startHour, timezone);
            continue;
        }
        if (parts.hour < startHour) return wallTimeOnDay(parts, 0, startHour, timezone);
        if (parts.hour >= endHour) {
            cursor = wallTimeOnDay(parts, 1, startHour, timezone);
            continue;
        }
        return cursor;
    }
    return cursor;
}

/**
 * Adds working hours to an instant, honouring the calendar's timezone,
 * working days, working hours and holidays.
 * @param {Date} from
 * @param {number} hours
 * @param {object} [calendar]
 * @returns {Date}
 */
function addBusinessHours(from, hours, calendar = DEFAULT_CALENDAR) {
    const startHour = calendar.startHour ?? DEFAULT_CALENDAR.startHour;
    const endHour = calendar.endHour ?? DEFAULT_CALENDAR.endHour;
    const timezone = resolveTimezone(calendar.timezone);
    const resolved = { ...calendar, timezone, startHour, endHour };
    const amount = Number(hours);
    if (!Number.isFinite(amount) || amount <= 0) {
        return normaliseToWorkingTime(from, resolved);
    }

    let cursor = normaliseToWorkingTime(from, resolved);
    let remaining = amount;

    for (let guard = 0; guard < 500 && remaining > 0; guard += 1) {
        const parts = getZonedParts(cursor, timezone);
        const endOfDay = wallTimeOnDay(parts, 0, endHour, timezone);
        const availableToday = (endOfDay.getTime() - cursor.getTime()) / 3_600_000;

        if (remaining <= availableToday) {
            cursor = new Date(cursor.getTime() + remaining * 3_600_000);
            remaining = 0;
            break;
        }

        remaining -= availableToday;
        cursor = normaliseToWorkingTime(new Date(endOfDay.getTime() + 60_000), resolved);
    }

    return cursor;
}

module.exports = {
    DEFAULT_CALENDAR,
    DEFAULT_TZ,
    SUPPORTED_TIMEZONES,
    getZonedParts,
    isValidTimezone,
    resolveTimezone,
    zonedWallTimeToDate,
    addBusinessHours,
    isWorkingDay,
    isIntakeFrozen,
    calendarDateKey,
    normaliseToWorkingTime,
    toDateKey
};
